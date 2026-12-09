/**
 * Pure assembly of the exact BytePlus Ark request for a motion generation
 * (#1157) — the Ark analogue of `build-model-input.ts`.
 *
 * Ark is not fal-shaped, so none of the fal codegen (`bun motion:codegen`,
 * `MOTION_TRANSFORMS`) applies: there is no endpoint id, `size` is a
 * `ratio_resolution` template rather than an `aspect_ratio` field (and
 * first-frame / first-last-frame jobs may only send `adaptive`), and images
 * ride as roled prompt parts instead of `image_url` / `image_urls[]`.
 *
 * The one constraint that shapes this file: **Ark rejects frame roles and
 * reference roles in the same request.** So a shot with cast/element
 * references cannot also pin its rendered still as `first_frame` — the still
 * becomes the first `reference` image and the prompt declares it as the
 * opening frame, which is exactly what fal's `reference-to-video` endpoint
 * does for the same underlying model. That keeps one prompt-binding
 * implementation (`buildReferenceVideoPrompt`) across both routes. Seedance
 * 2.5 tags are `@Image1`/`@Image2` on fal and Ark. Ark does not want a
 * trailing "Reference images:" legend.
 *
 * `size` is `adaptive` when a `start_frame` role is actually sent, and when
 * Seedance 2.5 is editing a video, which also requires `duration: -1`
 * (`arkSendsSeedanceEdit`, #2036). Otherwise reference mode states the
 * sequence's own ratio (nothing is left for `adaptive` to adapt to — see the
 * comment at the `size` assignment, #1809).
 *
 * Client-safe: no env, no adapters.
 */

import {
  ARK_AUTO_DURATION,
  arkSendsSeedanceEdit,
} from '@/motion/seedance-edit';
import {
  getMotionReferenceEndpoint,
  IMAGE_TO_VIDEO_MODELS,
  type ImageToVideoModel,
} from '@/models/models';
import type { AspectRatio } from '@/models/aspect-ratios';
import type { ReferenceImageDescription } from '@/stills/reference-image-prompt';
import {
  inlineReferenceDescription,
  substituteReferenceTags,
} from '@/stills/reference-legend';
import { pickVideoResolution, type Resolution } from '@/models/resolutions';
import { DRAFT_RESOLUTION } from '@/motion/draft-mode';
import { buildReferenceVideoPrompt } from './build-reference-video-prompt';
import { warnLongPrompt } from '@/models/prompt-length';

/**
 * Resolution tokens Ark serves for Seedance. Matches the fal route's enum, so
 * switching route doesn't silently change what a shot costs or how it looks.
 * A missing tier falls back to 720p — the old fixed value (#1449).
 */
const BYTEPLUS_RESOLUTIONS = ['480p', '720p', '1080p', '4k'] as const;

/** Flash rejects 1080p and 4k. The shared list stays, so 2.5 can still ask for 4k. */
function byteplusResolutions(model: ImageToVideoModel): readonly string[] {
  if (model === 'seedance_v2_5_flash') return ['480p', '720p'];
  return BYTEPLUS_RESOLUTIONS;
}

/** One entry of the Ark prompt-parts array. */
type BytePlusPromptPart =
  | { type: 'text'; content: string }
  | {
      type: 'image';
      source: { type: 'url'; value: string };
      metadata?: { role: 'start_frame' | 'reference' };
    }
  // Reference clips and audio (#1559). The adapter maps these to Ark's
  // `video_url` / `audio_url` content parts with the `reference_video` /
  // `reference_audio` roles — the same reference side of the mix-ban the
  // stills are on, so a shot carrying either can never also pin a frame.
  | { type: 'video'; source: { type: 'url'; value: string } }
  | { type: 'audio'; source: { type: 'url'; value: string } };

export type BytePlusVideoRequest = {
  /** BytePlus Ark model id (not a fal endpoint). */
  modelId: string;
  prompt: BytePlusPromptPart[];
  /** `ratio_resolution` template. Frame jobs are `adaptive_720p`. */
  size: string;
  /** Whole seconds; the adapter snaps it into the model's range. */
  duration?: number;
  modelOptions: Record<string, unknown>;
};

export type BytePlusVideoRequestOptions = {
  /** The rendered still, or undefined in reference-only mode. */
  imageUrl?: string;
  prompt: string;
  aspectRatio?: AspectRatio;
  duration?: number;
  resolution?: Resolution;
  generateAudio?: boolean;
  referenceImages?: ReferenceImageDescription[];
  /** Ark draft mode (#1756): 480p preview, `draft: true` on the wire. */
  draft?: boolean;
  /**
   * `MotionWorkflowInput.seedanceEditSeconds`: the clip seconds the trigger
   * held credits for as a Seedance 2.5 edit, or null. The job goes out as an
   * edit only when this covers the longest clip attached here.
   */
  heldSeedanceEditSeconds: number | null;
};

/**
 * Build the Ark request for a motion run.
 *
 * @throws Error when the model has no BytePlus via — callers claim the via
 * first (`isNativeBytePlusVideoModel` + `claimBytePlusVia`), so reaching
 * here without one is a bug rather than a silent fallback.
 */
export function buildBytePlusVideoRequest(
  options: BytePlusVideoRequestOptions,
  modelKey: ImageToVideoModel
): BytePlusVideoRequest {
  const config = IMAGE_TO_VIDEO_MODELS[modelKey];
  const modelId = 'byteplusId' in config ? config.byteplusId : undefined;
  if (!modelId) {
    throw new Error(`No BytePlus model id for motion model "${modelKey}"`);
  }

  // Never truncated (#1754): Ark documents no prompt limit for Seedance —
  // only a style recommendation — so the catalog number only earns a log.
  warnLongPrompt(options.prompt, config, {
    model: modelKey,
    via: 'byteplus',
  });

  const references = (options.referenceImages ?? []).filter(
    (ref) => ref.referenceImageUrl
  );
  // Seedance 2.5 first-frame / first-last-frame rejects a concrete ratio
  // (`9:16`, `16:9`, …). Output follows the first-frame still; `adaptive`
  // is the only accepted value there. Sequence motion normally sends a still.
  //
  // With no frame role in the request there is nothing for `adaptive` to
  // adapt TO, and Ark would size the clip from the first reference — a
  // portrait character sheet would silently render a 9:16 clip into a 16:9
  // sequence, or a 3:4 clip into a 9:16 one (#1809). So the sequence's own
  // ratio is stated. That covers reference-only AND a still demoted into the
  // reference list by the mix-ban (below): `adaptive` follows the roles the
  // request actually emits, never the mere presence of a still.
  // A draft is 480p or Ark rejects it (#1756); the tier is for the final.
  const resolution = options.draft
    ? DRAFT_RESOLUTION
    : ((options.resolution &&
        pickVideoResolution(
          byteplusResolutions(modelKey),
          options.resolution
        )) ??
      '720p');
  const startFrameUrl = options.imageUrl;
  const pinsStartFrame = Boolean(startFrameUrl) && references.length === 0;
  const size = pinsStartFrame
    ? `adaptive_${resolution}`
    : `${options.aspectRatio ?? '16:9'}_${resolution}`;

  const modelOptions: Record<string, unknown> = {
    // Ark defaults `watermark` to false for video, but state it: the flag is
    // per-request and a provider-side default change would burn a mark into
    // every clip we have already sold.
    watermark: false,
    ...(options.draft && { draft: true }),
    ...(options.generateAudio !== undefined && {
      generate_audio: options.generateAudio,
    }),
  };

  if (references.length === 0) {
    return {
      modelId,
      prompt: [
        {
          type: 'text',
          content: options.prompt,
        },
        // Reference-only with no matched sheets is pure text-to-video: a
        // prompt part and nothing else. Ark serves that on the same model id.
        ...(startFrameUrl
          ? [
              {
                type: 'image' as const,
                source: { type: 'url' as const, value: startFrameUrl },
                metadata: { role: 'start_frame' as const },
              },
            ]
          : []),
      ],
      size,
      duration: options.duration,
      modelOptions,
    };
  }

  // Reference mode. The still cannot be a frame role here (see file header),
  // so it leads the reference list and the prompt names it as the opening
  // frame — the binding `buildReferenceVideoPrompt` already writes for fal.
  const referenceConfig = getMotionReferenceEndpoint(modelKey);
  const { prompt, imageUrls, videoUrls, audioUrls } = referenceConfig
    ? buildReferenceVideoPrompt(
        referenceConfig,
        options.prompt,
        startFrameUrl ?? null,
        references,
        { skipLegend: true }
      )
    : // A model with a BytePlus route but no reference-tag convention can't
      // bind media to prompt positions; inline the descriptions instead so
      // the prompt stays self-contained and send the still alone.
      {
        prompt: substituteReferenceTags(
          options.prompt,
          references.map((ref) => ({
            token: ref.token,
            render: inlineReferenceDescription(ref),
          }))
        ).prompt,
        imageUrls: startFrameUrl ? [startFrameUrl] : [],
        videoUrls: [],
        audioUrls: [],
      };

  const followsClip =
    videoUrls.length > 0 &&
    arkSendsSeedanceEdit(options.heldSeedanceEditSeconds, {
      model: modelKey,
      prompt: options.prompt,
      references: options.referenceImages ?? [],
    });
  return {
    modelId,
    prompt: [
      { type: 'text', content: prompt },
      ...imageUrls.map((url): BytePlusPromptPart => ({
        type: 'image',
        source: { type: 'url', value: url },
        metadata: { role: 'reference' },
      })),
      ...videoUrls.map((url): BytePlusPromptPart => ({
        type: 'video',
        source: { type: 'url', value: url },
      })),
      ...audioUrls.map((url): BytePlusPromptPart => ({
        type: 'audio',
        source: { type: 'url', value: url },
      })),
    ],
    size: followsClip ? `adaptive_${resolution}` : size,
    duration: options.duration,
    modelOptions: followsClip
      ? { ...modelOptions, duration: ARK_AUTO_DURATION }
      : modelOptions,
  };
}
