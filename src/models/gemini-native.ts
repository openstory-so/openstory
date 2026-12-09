/**
 * Native Google (Gemini) routing — registry id → Gemini model name, and
 * pricing. The Google analogue of `grok-native.ts` (#1167's pattern): Gemini
 * models go to `generativelanguage.googleapis.com` when a Google key
 * resolves, and fall back to OpenRouter/fal unchanged when none does.
 *
 * Client-safe: no env access, no adapters.
 */

import type { ImageToVideoModel, TextToImageModel } from './models';
import type { AnalysisModelId } from './models.config';
import { usdToMicros, type Microdollars } from '@/billing/money';
import { typedEntries } from '@/platform/typed-object';
import type { TokenUsage } from '@tanstack/ai';

const NATIVE_TEXT_MODELS = {
  'google/gemini-4-argon': 'gemini-4-argon',
  'google/gemini-3.8-flash': 'gemini-3.8-flash',
  'google/gemini-3.1-pro-preview': 'gemini-3.1-pro-preview',
  'google/gemini-3-flash-preview': 'gemini-3-flash-preview',
} as const satisfies Partial<Record<AnalysisModelId, string>>;

export type NativeGeminiTextModel =
  (typeof NATIVE_TEXT_MODELS)[keyof typeof NATIVE_TEXT_MODELS];

const NATIVE_TEXT_MODEL_BY_ID = new Map<string, NativeGeminiTextModel>(
  typedEntries(NATIVE_TEXT_MODELS)
);

export function nativeGeminiTextModel(
  model: string
): NativeGeminiTextModel | undefined {
  return NATIVE_TEXT_MODEL_BY_ID.get(model);
}

/**
 * Gemini Omni Flash on Google's Interactions API. One model name covers
 * image-to-video AND reference-to-video — the task is inferred from the
 * content (or pinned via `generation_config.video_config.task`), unlike fal
 * where each task is its own endpoint.
 */
export const NATIVE_GEMINI_VIDEO_MODEL = 'gemini-omni-1.2-flash';

export function isNativeGeminiVideoModel(model: ImageToVideoModel): boolean {
  return model === 'gemini_omni_flash';
}

/**
 * Registry key → Gemini native image model. Fal ids in `IMAGE_MODELS` stay
 * the no-key fallback; native generateContent uses these GA names.
 *
 * @see https://ai.google.dev/gemini-api/docs/models/gemini-nano-banana-3
 * @see https://ai.google.dev/gemini-api/docs/models/gemini-nano-banana-2.1
 * @see https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-image
 * @see https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite-image
 * @see https://ai.google.dev/gemini-api/docs/models/gemini-3-pro-image
 */
const NATIVE_IMAGE_MODELS = {
  nano_banana_3: 'gemini-nano-banana-3',
  nano_banana_2_1: 'gemini-nano-banana-2.1',
  nano_banana_2: 'gemini-3.1-flash-image',
  nano_banana_2_lite: 'gemini-3.1-flash-lite-image',
  nano_banana_pro: 'gemini-3-pro-image',
} as const satisfies Partial<Record<TextToImageModel, string>>;

export type NativeGeminiImageModel =
  (typeof NATIVE_IMAGE_MODELS)[keyof typeof NATIVE_IMAGE_MODELS];

const NATIVE_IMAGE_MODEL_BY_KEY = new Map<string, NativeGeminiImageModel>(
  typedEntries(NATIVE_IMAGE_MODELS)
);

const NATIVE_IMAGE_ENDPOINT_IDS = new Set<string>(
  Object.values(NATIVE_IMAGE_MODELS)
);

export function nativeGeminiImageModel(
  model: TextToImageModel
): NativeGeminiImageModel | undefined {
  return NATIVE_IMAGE_MODEL_BY_KEY.get(model);
}

export function isNativeGeminiImageModel(model: TextToImageModel): boolean {
  return NATIVE_IMAGE_MODEL_BY_KEY.has(model);
}

/** True when this endpoint id is a Gemini native image model, not a fal id. */
export function isNativeGeminiImageEndpoint(endpointId: string): boolean {
  return NATIVE_IMAGE_ENDPOINT_IDS.has(endpointId);
}

/**
 * Published Google rates (ai.google.dev/gemini-api/docs/pricing, read
 * 2026-09-11). Transcribed provider rates, not estimates: the Gemini adapter
 * reports token counts but no cost, so without these a native call bills $0.
 *
 * `highTierFrom` is the prompt-token count at which Google's long-context
 * tier kicks in (3.1 Pro only — Flash has a single tier, expressed here as
 * identical rates with an unreachable threshold).
 */
const TEXT_RATES: Record<
  NativeGeminiTextModel,
  {
    input: number;
    output: number;
    inputHigh: number;
    outputHigh: number;
    highTierFrom: number;
  }
> = {
  'gemini-3.1-pro-preview': {
    input: 2,
    output: 12,
    inputHigh: 4,
    outputHigh: 18,
    highTierFrom: 200_000,
  },
  'gemini-3-flash-preview': {
    input: 0.5,
    output: 3,
    inputHigh: 0.5,
    outputHigh: 3,
    highTierFrom: Number.POSITIVE_INFINITY,
  },
  // gemini-4-argon intro $2/$10 through 2026-11-30; Google lists $4/$20
  // from 2026-12-01 (read 2026-10-25).
  'gemini-4-argon': {
    input: 2,
    output: 10,
    inputHigh: 2,
    outputHigh: 10,
    highTierFrom: Number.POSITIVE_INFINITY,
  },
  // gemini-3.8-flash intro $0.75/$3.75 through 2026-12-31; Google lists
  // $1.50/$7.50 from 2027-01-01.
  'gemini-3.8-flash': {
    input: 0.75,
    output: 3.75,
    inputHigh: 0.75,
    outputHigh: 3.75,
    highTierFrom: Number.POSITIVE_INFINITY,
  },
};

/**
 * Omni Flash 1.2 bills video output as tokens: 5,792 tokens per second of
 * 720p video at $12 per 1M tokens (≈$0.07/s; 1.1 was $17.50, ≈$0.101/s).
 * Rate from the @tanstack/ai-gemini 1.2.0 model-meta, read 2026-11-06; the
 * Google pricing page was not reachable to confirm. Input (text / image /
 * video / audio) is carried over from 1.1 at $1.50 per 1M tokens.
 *
 * The adapter surfaces video-output tokens as `usage.completionTokens`. Text
 * / thinking output ($9/1M) is not split out of that field, so it is priced
 * at the video rate when present.
 */
const OMNI_VIDEO_TOKENS_PER_SECOND = 5_792;
const OMNI_VIDEO_USD_PER_1M_TOKENS = 12;
const OMNI_VIDEO_INPUT_USD_PER_1M_TOKENS = 1.5;

/** Standard-tier token rates for the /pricing page; undefined when the
 *  registry id has no native Gemini model. */
export function nativeGeminiTextPricing(
  modelId: string
):
  | { promptPerMillionTokens: number; completionPerMillionTokens: number }
  | undefined {
  const native = nativeGeminiTextModel(modelId);
  if (!native) return undefined;
  const rates = TEXT_RATES[native];
  return {
    promptPerMillionTokens: rates.input,
    completionPerMillionTokens: rates.output,
  };
}

/** Undefined when the adapter reported no usage — the caller reports that as a
 *  missing cost rather than inventing one. */
export function geminiTextCostFromUsage(
  usage: TokenUsage | undefined,
  model: NativeGeminiTextModel
): Microdollars | undefined {
  if (!usage) return undefined;

  const rates = TEXT_RATES[model];
  const longContext = usage.promptTokens >= rates.highTierFrom;
  const inputRate = longContext ? rates.inputHigh : rates.input;
  const outputRate = longContext ? rates.outputHigh : rates.output;

  const usd =
    (usage.promptTokens / 1_000_000) * inputRate +
    (usage.completionTokens / 1_000_000) * outputRate;
  return usdToMicros(usd);
}

/**
 * Settled charge for an Omni Flash video, from the interaction's reported
 * tokens. Undefined when the adapter reported no usage (or zero output
 * tokens — a completed video always bills some), so the caller reports a
 * missing cost instead of recording $0 owed.
 */
export function geminiVideoCostFromUsage(
  usage: TokenUsage | undefined
): Microdollars | undefined {
  if (!usage || !Number.isFinite(usage.completionTokens)) return undefined;
  if (usage.completionTokens <= 0) return undefined;
  const inputTokens = Number.isFinite(usage.promptTokens)
    ? Math.max(0, usage.promptTokens)
    : 0;
  return usdToMicros(
    (inputTokens / 1_000_000) * OMNI_VIDEO_INPUT_USD_PER_1M_TOKENS +
      (usage.completionTokens / 1_000_000) * OMNI_VIDEO_USD_PER_1M_TOKENS
  );
}

/**
 * Published per-image equivalents (ai.google.dev/gemini-api/docs/pricing,
 * read 2026-09-02; Nano Banana 2.1 read 2026-10-25; Nano Banana 3 read
 * 2026-12-10). Google bills image output as tokens; these ARE the
 * advertised 1K/2K/4K conversions, not bill-verified. 3 matches 2.1's
 * 1K price ($0.034 announced; token math is $0.0336). 8K exists on 3
 * and we never request it. Lite is 1K-only so every tier maps to the
 * 1K rate. Native spend is unaudited by #1069.
 */
const IMAGE_USD_PER_IMAGE: Record<
  NativeGeminiImageModel,
  Record<'1K' | '2K' | '4K', number>
> = {
  'gemini-nano-banana-3': { '1K': 0.0336, '2K': 0.0504, '4K': 0.113 },
  'gemini-nano-banana-2.1': { '1K': 0.0336, '2K': 0.0504, '4K': 0.113 },
  'gemini-3.1-flash-image': { '1K': 0.067, '2K': 0.101, '4K': 0.151 },
  'gemini-3.1-flash-lite-image': { '1K': 0.0336, '2K': 0.0336, '4K': 0.0336 },
  'gemini-3-pro-image': { '1K': 0.134, '2K': 0.134, '4K': 0.24 },
};

export type GeminiImageResolution = '1K' | '2K' | '4K';

/** Exact advertised rate for the images returned, at the requested tier. */
export function geminiImageCost(
  numImages: number,
  model: NativeGeminiImageModel,
  resolution: GeminiImageResolution = '1K'
): Microdollars {
  return usdToMicros(numImages * IMAGE_USD_PER_IMAGE[model][resolution]);
}

/** Pre-flight estimate; the charge that lands comes from
 *  {@link geminiVideoCostFromUsage}. */
export function geminiVideoDurationCost(seconds: number): Microdollars {
  return usdToMicros(
    ((seconds * OMNI_VIDEO_TOKENS_PER_SECOND) / 1_000_000) *
      OMNI_VIDEO_USD_PER_1M_TOKENS
  );
}
