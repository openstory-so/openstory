/**
 * Billed likeness-vision calls on a photo or a stored clip. Upload
 * classification (`classifyUpload`) is the only caller: it decides whether
 * the media shows a real person before the rights gate.
 */

import {
  analyzeTalentClip,
  analyzeTalentMedia,
  TALENT_CLIP_MODEL,
  TALENT_VISION_MODEL,
  type TalentVisionResult,
} from '@/cast/server/talent-vision';
import {
  runBilledVision,
  type VisionBillingDb,
} from '@/billing/server/free-vision';
import {
  geminiUnavailableError,
  refuseGeminiOffRegion,
} from '@/models/google-region';
import type { TextModel } from '@/models/models';
import type { ResolvedLlmKey } from '@/models/server/db/api-keys';
import {
  deleteGeminiFile,
  uploadClipToGemini,
} from '@/models/server/gemini-files';
import { getLogger } from '@/platform/logger';

const logger = getLogger(['openstory', 'cast', 'talent-vision']);

export type AnalyzeTalentMediaForOrganizationInput = {
  scopedDb: VisionBillingDb;
  userId: string;
  imageUrls: string[];
  filenames?: string[];
  idempotencyKey: string;
};

export async function analyzeTalentMediaForOrganization(
  input: AnalyzeTalentMediaForOrganizationInput
): Promise<TalentVisionResult> {
  const resolveLlmKey = (model: TextModel) =>
    input.scopedDb.apiKeys.resolveLlmKey(model);
  return runBilledVision(input.scopedDb, {
    llmKey: await resolveLlmKey(TALENT_VISION_MODEL),
    // The region fallback swaps the model; re-resolve so the retry's via is
    // one that carries it (#1259).
    resolveLlmKey,
    media: 'still',
    label: 'Talent vision',
    chargeKey: input.idempotencyKey,
    run: (keys) =>
      analyzeTalentMedia({
        imageUrls: input.imageUrls,
        filenames: input.filenames,
        ...keys,
        observability: {
          userId: input.userId,
          tags: ['vision', 'likeness'],
        },
      }),
  });
}

/**
 * The same check on a stored clip (#1930): Gemini watches the whole clip
 * through its Files API. Needs a native Google key (the organization's or the
 * platform's); with none the clip is refused, never judged by another model.
 */
export async function analyzeTalentClipForOrganization(input: {
  scopedDb: VisionBillingDb;
  userId: string;
  /** Storage key of the clip (`<bucket>/<path>`). */
  key: string;
  mimeType: string;
  idempotencyKey: string;
}): Promise<TalentVisionResult> {
  const llmKey = await input.scopedDb.apiKeys.resolveLlmKey(TALENT_CLIP_MODEL);
  if (llmKey.via !== 'google') {
    throw geminiUnavailableError(
      'Checking a clip for a real person needs a Gemini API key. Add one in Settings → API Keys.'
    );
  }
  return runBilledVision(input.scopedDb, {
    llmKey,
    // A clip is never re-resolved: off-region it is refused, never judged by another model.
    resolveLlmKey: (model) => input.scopedDb.apiKeys.resolveLlmKey(model),
    media: 'clip',
    label: 'Talent vision',
    chargeKey: input.idempotencyKey,
    run: (keys) =>
      refuseGeminiOffRegion('talent clip check', () =>
        checkUploadedClip(input, keys.llmKey)
      ),
  });
}

async function checkUploadedClip(
  input: { userId: string; key: string; mimeType: string },
  llmKey: ResolvedLlmKey
): Promise<TalentVisionResult> {
  const file = await uploadClipToGemini(input.key, input.mimeType, llmKey.key);
  try {
    return await analyzeTalentClip({
      clip: file,
      llmKey,
      observability: { userId: input.userId, tags: ['vision', 'likeness'] },
    });
  } finally {
    await deleteGeminiFile(file.name, llmKey.key).catch((error: unknown) => {
      logger.warn('Could not delete a clip from Gemini Files', {
        name: file.name,
        error,
      });
    });
  }
}
