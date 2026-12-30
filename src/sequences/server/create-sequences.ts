/**
 * Core sequence-creation logic, shared by the `createSequenceFn` server
 * function (dashboard) and the public API's one-shot endpoint. Both arrive here
 * with a fully-resolved `CreateSequenceInput` (style id, model keys, element
 * uploads), so credit pre-flight, per-analysis-model fan-out, element promotion,
 * and the `/storyboard` trigger live in exactly one place.
 *
 * Returns the created sequences alongside their workflow run ids — the public
 * API surfaces the run ids to callers; the dashboard server fn ignores them.
 */

import {
  DEFAULT_MUSIC_MODEL,
  DEFAULT_VIDEO_MODEL,
  IMAGE_TO_VIDEO_MODELS,
  isValidAudioModel,
  safeAudioModel,
  safeImageToVideoModel,
  safeTextToImageModel,
} from '@/models/models';
import { canRenderReferenceOnly } from '@/motion/server/motion-generation';
import {
  DEFAULT_ANALYSIS_MODEL,
  getAnalysisModelById,
} from '@/models/models.config';
import { resolveModelForCountry } from '@/models/region-policy';
import { resolveAudioModels } from '@/models/resolve-audio-models';
import { resolveImageModels } from '@/models/resolve-image-models';
import { resolveVideoModels } from '@/models/resolve-video-models';
import { getEffectiveFalPricing } from '@/billing/server/fal-pricing-live';
import {
  releaseReservationOnThrow,
  reserveRunCredits,
} from '@/billing/server/preflight';
import { estimateStoryboardPreflightCost } from '@/billing/storyboard-preflight-cost';
import {
  FREE_ANALYSIS_MODEL,
  FREE_IMAGE_MODEL,
  FREE_SEQUENCE_LIMIT,
  freeSketchRefusal,
} from '@/billing/free-sketch';
import { freeSequencesLeft } from '@/billing/server/free-sketch';
import { generateId } from '@/platform/id';
import type { ScopedDb } from '@/platform/server/db/scoped';
import { toWorkflowScopedDb } from '@/platform/server/db/scoped-workflow';
import {
  ConflictError,
  InsufficientCreditsError,
  NotFoundError,
  ValidationError,
} from '@/platform/errors';
import { allowsUnfundedGeneration } from '@/sequences/pipeline';
import { DEFAULT_RESOLUTION } from '@/models/resolutions';
import { resolveStyleSource } from './resolve-style-source';
import type { Sequence } from '@/platform/server/db/schema';
import {
  REFERENCE_ONLY_MODEL_ERROR,
  type CreateSequenceInput,
} from './sequence.schemas';
import { UNTITLED_SEQUENCE_TITLE } from '@/sequences/untitled-sequence-title';
import { attachLibraryCharacter } from '@/cast/server/cast-edit';
import { copySequenceElements } from '@/cast/server/sequence-elements/copy-sequence-elements';
import {
  assertDraftElementUploadsAttachable,
  attachDraftElementUploads,
} from '@/cast/server/sequence-elements/attach-element-upload';
import { captureProductEvent } from '@/platform/server/observability/product-events';
import { bumpStylePopularity } from '@/look/server/bump-style-popularity';
import { triggerStoryboard } from './launchers';
import { isElevenLabsConfigured } from '@/models/server/elevenlabs-config';
import type { StoryboardTriggerInput } from '@/platform/server/workflow/types';
import { createServerOnlyFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';

export type CreateSequencesContext = {
  scopedDb: ScopedDb;
  user: { id: string };
  organizationId: string;
  /**
   * When false, the storyboard run skips the ready email (#1276). `/api/v1`
   * callers poll; dashboard creates leave this undefined (send).
   */
  notify?: boolean;
};

export type CreateSequencesResult = {
  sequences: Sequence[];
  /** Aligned 1:1 with `sequences` — the `/storyboard` run id for each. */
  workflowRunIds: string[];
  /** Paired view, convenient for callers that need both together. */
  entries: Array<{ sequence: Sequence; workflowRunId: string }>;
};

export const createSequences = createServerOnlyFn(
  async (
    data: CreateSequenceInput,
    context: CreateSequencesContext
  ): Promise<CreateSequencesResult> => {
    // The scoped DB IS the authorization boundary: middleware resolved the
    // caller's organization and built `context.scopedDb`/`context.organizationId` for it, so
    // every write below is already organization-authorized. (The old `data.organizationId`
    // override was vestigial — writes always went through the scoped db anyway.)
    const organizationId = context.organizationId;

    // Free sketch (#2390): an unfunded organization with a slot left runs on our models, unheld.
    const free =
      data.stopAt !== 'script' &&
      (await freeSequencesLeft(context.scopedDb)) > 0;
    if (free) {
      const refusal = freeSketchRefusal({
        stopAt: data.stopAt,
        generateStartFrames: data.generateStartFrames ?? false,
        script: data.script,
      });
      if (refusal) throw new InsufficientCreditsError(refusal);
    }
    const input: CreateSequenceInput = free
      ? {
          ...data,
          analysisModels: [FREE_ANALYSIS_MODEL],
          imageModel: undefined,
          imageModels: [FREE_IMAGE_MODEL],
        }
      : data;

    const {
      script,
      styleId,
      aspectRatio,
      resolution = DEFAULT_RESOLUTION,
      analysisModels: requestedAnalysisModels,
      imageModel: imageModelLegacy,
      imageModels: imageModelsInput,
      videoModel,
      videoModels: videoModelsInput,
      stopAt,
      autoGenerateMotion,
      autoGenerateMusic,
      generateStartFrames = false,
      // Unsaid = on wherever voice design is configured (#2004).
      generateVoices = isElevenLabsConfigured(),
      draftMotion = false,
      musicModel,
      audioModels: audioModelsInput,
      targetDurationSeconds,
      suggestedLocationIds,
      castCharacterIds,
      elementUploads,
      sourceSequenceId,
    } = input;

    // Anthropic geo-blocks some countries and our LLM calls egress from the
    // Cloudflare colo nearest the user (#1259) — never persist an Anthropic
    // model for a request from a blocked country. Set-dedup in case several
    // picks collapse onto the same fallback.
    const country = getRequest().headers.get('cf-ipcountry');
    const analysisModels = [
      ...new Set(
        requestedAnalysisModels.map((m) => resolveModelForCountry(m, country))
      ),
    ];

    // Retry-click guard (#1259): a user who sees no feedback resubmits the
    // identical script — each click used to spawn a full pipeline. If every
    // requested model already has a fresh live run of this exact script,
    // reject with a visible error instead.
    if (analysisModels.length > 0) {
      const recent = await context.scopedDb.sequences.listPage({
        limit: 10,
        cursor: null,
      });
      const liveDuplicates = recent.filter(
        (s) =>
          s.status === 'processing' &&
          s.script === script &&
          Date.now() - s.createdAt.getTime() < 2 * 60_000
      );
      if (
        analysisModels.every((m) =>
          liveDuplicates.some((d) => d.analysisModel === m)
        )
      ) {
        throw new ValidationError(
          'Already generating this script — open the existing sequence.'
        );
      }
    }

    // Verify source sequence access (scoped read returns null for other organizations)
    if (sourceSequenceId) {
      const source = await context.scopedDb.sequences.getById(sourceSequenceId);
      if (!source) {
        throw new Error('Source sequence not found');
      }
    }

    // Validate and resolve image models
    const validatedModels = imageModelsInput.map((m) =>
      safeTextToImageModel(m)
    );
    const imageModels = resolveImageModels(
      validatedModels,
      imageModelLegacy ? safeTextToImageModel(imageModelLegacy) : undefined
    );
    const [primaryImageModel] = imageModels;
    if (!primaryImageModel) {
      throw new Error(
        'Expected resolveImageModels to return at least one model'
      );
    }

    // Validate and resolve video models (mirrors the image-model handling).
    const validatedVideoModels = videoModelsInput.map((m) =>
      safeImageToVideoModel(m, DEFAULT_VIDEO_MODEL)
    );
    const videoModels = resolveVideoModels(
      validatedVideoModels,
      videoModel
        ? safeImageToVideoModel(videoModel, DEFAULT_VIDEO_MODEL)
        : undefined
    );
    const [primaryVideoModel] = videoModels;
    if (!primaryVideoModel) {
      throw new Error(
        'Expected resolveVideoModels to return at least one model'
      );
    }

    // Reference-only, re-asked against THIS organization's real keys. `createSequenceSchema`
    // is isomorphic so it could only ask the widest question (capable on some
    // via) — which lets Grok Imagine through. Grok renders reference-only shots
    // on the native xAI route only; without an xAI key it falls back to a fal
    // image-to-video endpoint that requires `image_url`, and every shot would
    // fail at submit. Reject here instead, before a single credit is reserved.
    if (!generateStartFrames) {
      // `credentials` is the flattened key-resolver surface these helpers take
      // — the same one the workflows get, so create-time and submit-time ask
      // the identical question.
      const { credentials } = toWorkflowScopedDb(context.scopedDb);
      const incapable: string[] = [];
      for (const model of videoModels) {
        if (!(await canRenderReferenceOnly(model, credentials))) {
          incapable.push(IMAGE_TO_VIDEO_MODELS[model].name);
        }
      }
      if (incapable.length > 0) {
        throw new ValidationError(
          `${REFERENCE_ONLY_MODEL_ERROR} (${incapable.join(', ')} needs an xAI key on this organization.)`
        );
      }
    }

    // Validate and resolve audio models (sequence-level, mirrors the pattern).
    const validatedAudioModels = audioModelsInput?.map((m) =>
      safeAudioModel(m, DEFAULT_MUSIC_MODEL)
    );
    const audioModels = resolveAudioModels(
      validatedAudioModels,
      musicModel && isValidAudioModel(musicModel)
        ? safeAudioModel(musicModel, DEFAULT_MUSIC_MODEL)
        : undefined
    );
    const [primaryAudioModel] = audioModels;
    if (!primaryAudioModel) {
      throw new Error(
        'Expected resolveAudioModels to return at least one model'
      );
    }

    if (!styleId || !aspectRatio) {
      throw new Error('Style ID and aspect ratio are required');
    }

    // Fail on a bad draft upload here, before any credit reservation or
    // sequence row exists — a throw inside the fan-out below would strand a
    // sequence with no workflow behind it.
    if (elementUploads && elementUploads.length > 0) {
      await assertDraftElementUploadsAttachable({
        scopedDb: context.scopedDb,
        organizationId,
        uploads: elementUploads,
      });
    }

    const envelopeCost = estimateStoryboardPreflightCost({
      script,
      imageModel: primaryImageModel,
      imageModelCount: imageModels.length,
      aspectRatio,
      resolution,
      autoGenerateMotion,
      stopAt,
      videoModels,
      autoGenerateMusic,
      audioModels,
      referenceOnly: !generateStartFrames,
      generateVoices,
      draftMotion,
      // Align with Generate ActionCost (Enhance target when set; otherwise
      // the script's own length).
      targetDurationSeconds,
      pricing: await getEffectiveFalPricing(),
    });

    // Organization characters the script references (#2050) are checked before any
    // row is written: every pick must be the organization's, and no two may share
    // a name, or the attach after the insert would leave an empty sequence.
    if (castCharacterIds?.length) {
      const library = await context.scopedDb.characters.listOrganization();
      const names = new Map<string, string>();
      for (const id of new Set(castCharacterIds)) {
        const character = library.find((c) => c.id === id);
        if (!character) throw new NotFoundError('Character not found');
        const key = character.name.trim().toLowerCase();
        const other = names.get(key);
        if (other) {
          throw new ConflictError(
            `${character.name} is picked twice. Rename one first.`
          );
        }
        names.set(key, character.id);
      }
    }

    // Automatic style (#1213). `'auto'` asks for a fresh script-derived style;
    // a style already bound to another sequence (regenerate / copy of an auto
    // sequence) is cloned rather than shared, so each sequence owns its row.
    const styleSource = await resolveStyleSource(context.scopedDb, styleId);

    const created = await Promise.all(
      analysisModels.map(async (modelId) => {
        const sequenceId = generateId();
        const freeSketch =
          free &&
          (await context.scopedDb.billing.claimFreeSequence(
            FREE_SEQUENCE_LIMIT
          ));
        // Lost the last slot to a concurrent create.
        if (free && !freeSketch) {
          throw new InsufficientCreditsError(
            'No free animatics left. Add credits to keep going.'
          );
        }
        const reservationId =
          allowsUnfundedGeneration(stopAt) || freeSketch
            ? undefined
            : await reserveRunCredits(context.scopedDb, envelopeCost, {
                providers: ['fal', 'openrouter'],
                errorMessage: 'Insufficient credits to generate storyboard',
                sequenceId,
              });

        // A slot goes back only if no free-sketch row was written.
        let rowWritten = false;
        const run = releaseReservationOnThrow(
          context.scopedDb,
          reservationId,
          async () => {
            const boundStyle =
              styleSource.kind === 'library'
                ? null
                : await context.scopedDb.styles.createForSequence({
                    sequenceId,
                    draft: styleSource.draft,
                  });

            const sequence = await context.scopedDb.sequences.create({
              id: sequenceId,
              title: data.title || UNTITLED_SEQUENCE_TITLE,
              script: data.script,
              styleId: boundStyle?.id ?? styleId,
              deferStyleSnapshot: styleSource.kind === 'pending',
              aspectRatio,
              resolution,
              draftMotion,
              analysisModel:
                getAnalysisModelById(modelId)?.id ||
                resolveModelForCountry(DEFAULT_ANALYSIS_MODEL, country),
              imageModel: primaryImageModel,
              // Persisted even when this run stops before motion/music —
              // continue-from-DAG uses them on the next stage.
              videoModel: primaryVideoModel,
              musicModel: primaryAudioModel,
              generationStopAt: stopAt,
              freeSketch,
              generateStartFrames,
              generateVoices,
              targetDurationSeconds,
              suggestedLocationIds: suggestedLocationIds?.length
                ? suggestedLocationIds
                : undefined,
            });
            rowWritten = true;

            // Organization characters the script references (#2050) are cast
            // before the trigger, so the launcher's cast snapshot has them.
            for (const characterId of castCharacterIds ?? []) {
              await attachLibraryCharacter(
                context.scopedDb,
                { userId: context.user.id },
                sequence.id,
                characterId
              );
            }

            // Point rows at any draft element uploads (insert + vision; the
            // R2 object is not moved — see attachElementUpload). Runs before
            // the workflow trigger so analyze-script can wait for vision.
            if (elementUploads && elementUploads.length > 0) {
              await attachDraftElementUploads({
                scopedDb: context.scopedDb,
                organizationId,
                userId: context.user.id,
                sequenceId: sequence.id,
                uploads: elementUploads,
              });
            }

            // Carry forward elements from the source sequence when regenerating.
            if (sourceSequenceId) {
              await copySequenceElements({
                scopedDb: context.scopedDb,
                organizationId,
                userId: context.user.id,
                sourceSequenceId,
                targetSequenceId: sequence.id,
              });
            }

            const workflowInput: StoryboardTriggerInput = {
              userId: context.user.id,
              organizationId,
              sequenceId: sequence.id,
              reservationId,
              freeSketch: freeSketch || undefined,
              notify: context.notify,
              imageModels,
              videoModels,
              options: {
                shotsPerScene: 3,
                generateThumbnails: true,
                generateDescriptions: true,
                aiProvider: 'openrouter',
                regenerateAll: true,
              },
              autoGenerateMotion,
              autoGenerateMusic,
              stopAt,
              musicModel: primaryAudioModel,
              audioModels,
              suggestedLocationIds,
            };

            const { workflowRunId } = await triggerStoryboard(
              context.scopedDb,
              workflowInput
            );

            return { sequence, workflowRunId };
          }
        );
        if (!freeSketch) return run;
        try {
          return await run;
        } catch (error) {
          if (!rowWritten) await context.scopedDb.billing.releaseFreeSequence();
          throw error;
        }
      })
    );

    // One click = one popularity bump + one analytics event, regardless of how
    // many analysis models the caller picked. Fire-and-forget — never block.
    const sequenceIds = created.map((c) => c.sequence.id);
    if (styleSource.kind === 'library') {
      bumpStylePopularity({
        scopedDb: context.scopedDb,
        styleId,
        sequenceIds,
        organizationId,
        userId: context.user.id,
      });
    }

    // Server-side so dashboard + public API both feed #product-alerts (#1088).
    captureProductEvent({
      distinctId: context.user.id,
      event: 'sequence_generated',
      properties: {
        team_id: organizationId,
        organization_id: organizationId,
        style_id: styleId,
        automatic_style: styleSource.kind !== 'library',
        aspect_ratio: aspectRatio,
        resolution,
        sequence_ids: sequenceIds,
        sequence_count: sequenceIds.length,
        analysis_model_count: analysisModels.length,
        image_models: imageModels,
        video_models: videoModels,
        audio_models: audioModels,
        auto_generate_motion: autoGenerateMotion,
        auto_generate_music: autoGenerateMusic,
        stop_at: stopAt,
        script_length: data.script.length,
        source: sourceSequenceId ? 'regenerate' : 'create',
      },
    });

    return {
      sequences: created.map((c) => c.sequence),
      workflowRunIds: created.map((c) => c.workflowRunId),
      entries: created,
    };
  }
);
