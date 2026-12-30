/**
 * Free sketches (#2390): an organization with no funds and no key gets
 * {@link FREE_SEQUENCE_LIMIT} sequences up to the dialogue cut, on our models.
 * See `docs/architecture/free-sketches.md`.
 */

import {
  TURBO_DEFAULT_ANALYSIS,
  TURBO_DEFAULT_IMAGE,
} from '@/models/generation-mode';
import { type GenerationStage, stageIndex } from '@/sequences/pipeline';

export const FREE_SEQUENCE_LIMIT = 3;
/** Vision calls on uploaded stills, per organization, across all its sequences. */
export const FREE_VISION_LIMIT = 10;
const FREE_STOP_AT: GenerationStage = 'dialogue';
export const FREE_ANALYSIS_MODEL = TURBO_DEFAULT_ANALYSIS;
export const FREE_IMAGE_MODEL = TURBO_DEFAULT_IMAGE;

/** Why this run cannot be a free sketch, or null when it can. */
export function freeSketchRefusal(run: {
  stopAt: GenerationStage;
  generateStartFrames: boolean;
}): string | null {
  if (stageIndex(run.stopAt) > stageIndex(FREE_STOP_AT)) {
    return 'Free animatics stop at dialogue. Add credits to render video or music.';
  }
  if (run.generateStartFrames) {
    return 'Free animatics have no start frames. Add credits to turn them on.';
  }
  return null;
}

/** A failed free sketch retries free only while it is still on the free terms. */
export function isFreeSketchRetry(
  sequence: {
    freeSketch: boolean;
    generateStartFrames: boolean;
    analysisModel: string;
    imageModel: string;
  },
  stopAt: GenerationStage
): boolean {
  return (
    sequence.freeSketch &&
    sequence.analysisModel === FREE_ANALYSIS_MODEL &&
    sequence.imageModel === FREE_IMAGE_MODEL &&
    freeSketchRefusal({
      stopAt,
      generateStartFrames: sequence.generateStartFrames,
    }) === null
  );
}
