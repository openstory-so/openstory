/**
 * Local/test `model_pricing` seed. Production stays cron-only (#1069);
 * `bun dev` and Playwright never run `scheduled()`, so without this the
 * table is empty: estimates floor at $0.10 and completed fal calls bill $0
 * (`reportMissingBillingCost`).
 *
 * Called from `scripts/seed.ts --local` / `--test`, the e2e worker fetch
 * self-seed, and workflow start when `E2E_TEST=true`. Never `--d1` / prod.
 */

import { getFalEndpointIds } from '@/models/fal-endpoints';
import {
  FAL_ADVERTISED_CALL_USD,
  FAL_TYPICAL_UNITS_PER_DEFAULT_CLIP,
} from '@/billing/fal-typical-units';
import { usdToMicros } from '@/billing/money';
import { modelPricing } from '@/platform/server/db/schema';
import { getDb } from '#db-client';
import { getEnv } from '#env';
import { and, eq, inArray } from 'drizzle-orm';
import type { SeedDb } from '@/platform/server/db/seed-system-templates';

type SeedPrice = {
  unit: string;
  unitPriceUsd: number;
  typicalUnitsPerCall?: number;
};

const img = (unitPriceUsd: number, typicalUnitsPerCall = 1): SeedPrice => ({
  unit: 'images',
  unitPriceUsd,
  typicalUnitsPerCall,
});

const units = (unitPriceUsd: number, typicalUnitsPerCall = 1): SeedPrice => ({
  unit: 'units',
  unitPriceUsd,
  typicalUnitsPerCall,
});

/**
 * Indicative rates for every endpoint `getFalEndpointIds()` returns.
 * Grok Imagine is billed in `units` at $0.01 (2.0 ≈ 4 → $0.04; Quality 2K ≈ 7)
 * — not the pricing-API "compute seconds" lie (#1069). Edit endpoints share
 * the sibling t2i unit/price so a reference-image still has a row.
 */
export const LOCAL_FAL_PRICING_SEED: Record<string, SeedPrice> = {
  // Token-billed: fal reports `units` at $1 like GPT Image. ~$0.06 is a 2K
  // image (1680 tokens × $35.294/1M) plus minimal thinking.
  'google/nano-banana-3': units(1, 0.06),
  'google/nano-banana-3/edit': units(1, 0.06),
  'google/nano-banana-2.1': units(1, 0.06),
  'google/nano-banana-2.1/edit': units(1, 0.06),
  'fal-ai/nano-banana-2': img(0.08, 1.5),
  'fal-ai/nano-banana-2/edit': img(0.08, 1.5),
  'google/nano-banana-2-lite': img(
    FAL_ADVERTISED_CALL_USD['google/nano-banana-2-lite']
  ),
  'google/nano-banana-lite/edit': img(
    FAL_ADVERTISED_CALL_USD['google/nano-banana-lite/edit']
  ),
  'fal-ai/nano-banana-pro': img(0.14, 1.5),
  'fal-ai/nano-banana-pro/edit': img(0.14, 1.5),
  'openai/gpt-image-2.6/flare/text-to-image': units(1, 0.22),
  'openai/gpt-image-2.6/flare/edit': units(1, 0.22),
  'xai/grok-imagine-image/v2.0/text-to-image': units(0.01, 4),
  'xai/grok-imagine-image/v2.0/edit': units(0.01, 4),
  'xai/grok-imagine-image/quality/text-to-image': units(0.01, 7),
  'xai/grok-imagine-image/quality/edit': units(0.01, 7),
  'fal-ai/flux-2-max': { unit: 'megapixels', unitPriceUsd: 0.07 },
  'fal-ai/flux-2-max/edit': { unit: 'megapixels', unitPriceUsd: 0.07 },
  'fal-ai/phota': img(0.05),
  'fal-ai/phota/edit': img(0.05),
  'fal-ai/hunyuan-image/v3/text-to-image': img(0.04),
  'fal-ai/hunyuan-image/v3/instruct/edit': img(0.04),
  'fal-ai/flux-2': { unit: 'megapixels', unitPriceUsd: 0.03 },
  'fal-ai/flux-2/edit': { unit: 'megapixels', unitPriceUsd: 0.03 },
  'fal-ai/qwen-image-2/pro/text-to-image': img(0.04),
  'fal-ai/qwen-image-2/pro/edit': img(0.04),
  'fal-ai/hidream-i1-full': img(0.04),
  'bytedance/seedream/v5/pro/text-to-image': img(0.135),
  'bytedance/seedream/v5/pro/edit': img(0.135),
  'fal-ai/flux-2/flash': { unit: 'megapixels', unitPriceUsd: 0.005 },
  'fal-ai/flux-2/flash/edit': { unit: 'megapixels', unitPriceUsd: 0.005 },
  'fal-ai/flux-2/turbo': { unit: 'megapixels', unitPriceUsd: 0.01 },
  'fal-ai/flux-2/turbo/edit': { unit: 'megapixels', unitPriceUsd: 0.01 },
  'fal-ai/krea-2/turbo': { unit: 'megapixels', unitPriceUsd: 0.008 },
  'krea/v3/text-to-image': { unit: 'megapixels', unitPriceUsd: 0.025 },
  'krea/v3/edit': { unit: 'megapixels', unitPriceUsd: 0.025 },
  'xai/grok-imagine-video/v1.5/image-to-video': {
    unit: 'videos',
    unitPriceUsd: 0.05,
    typicalUnitsPerCall: 1,
  },
  'xai/grok-imagine-video/v1.5/text-to-video': {
    unit: 'seconds',
    unitPriceUsd: 0.14,
  },
  'xai/grok-imagine-video/v1.5/reference-to-video': {
    unit: 'seconds',
    unitPriceUsd: 0.14,
  },
  // fal 1.2 bills per second by resolution: 360p $0.0273, 720p $0.0819 (schema
  // default), 1080p $0.1229, 4K $0.2457 (llms.txt, 2026-11-06). Seed 720p.
  'google/gemini-omni-flash/v1.2/image-to-video': {
    unit: 'seconds',
    unitPriceUsd: 0.0819,
  },
  'google/gemini-omni-flash/v1.2/text-to-video': {
    unit: 'seconds',
    unitPriceUsd: 0.0819,
  },
  'google/gemini-omni-flash/v1.2/reference-to-video': {
    unit: 'seconds',
    unitPriceUsd: 0.0819,
  },
  'fal-ai/kling-video/v3/pro/image-to-video': {
    unit: 'seconds',
    unitPriceUsd: 0.07,
  },
  'fal-ai/kling-video/v3/pro/text-to-video': {
    unit: 'seconds',
    unitPriceUsd: 0.168,
  },
  // fal llms.txt: $0.157/s at 720p (what we request), $0.235/s at 1080p
  // (schema default). Advertised, not yet checked against the bill (#2177).
  'kling/v4/image-to-video': { unit: 'seconds', unitPriceUsd: 0.157 },
  'kling/v4/text-to-video': { unit: 'seconds', unitPriceUsd: 0.157 },
  // Image refs only; video refs bill $0.094/s on input plus output length,
  // and are not sent.
  'kling/v4/reference-to-video': { unit: 'seconds', unitPriceUsd: 0.157 },
  // Both O3 rows are the audio-on rate; fal quotes $0.112/s with audio off,
  // and motion always asks Kling for native audio (#1498).
  'fal-ai/kling-video/o3/pro/reference-to-video': {
    unit: 'seconds',
    unitPriceUsd: 0.14,
  },
  'fal-ai/kling-video/o3/pro/text-to-video': {
    unit: 'seconds',
    unitPriceUsd: 0.14,
  },
  // Bill-verified unit is the 480p second ($0.025). 768P (our default) bills
  // 8 units for a 5s clip — not 5 (#1382). Same advertised rates on t2v.
  'minimax/h3-max/image-to-video': {
    unit: 'seconds',
    unitPriceUsd: 0.025,
    typicalUnitsPerCall:
      FAL_TYPICAL_UNITS_PER_DEFAULT_CLIP['minimax/h3-max/image-to-video'] ?? 8,
  },
  'minimax/h3-max/text-to-video': {
    unit: 'seconds',
    unitPriceUsd: 0.025,
    typicalUnitsPerCall:
      FAL_TYPICAL_UNITS_PER_DEFAULT_CLIP['minimax/h3-max/text-to-video'] ?? 8,
  },
  // fal llms.txt (768P default, our H3 Max pick): $0.05/s 480p, $0.08/s 768p
  // ($4.80/min), $0.16/s 1080p. A 5s 768p clip is $0.40. Extra ref tokens
  // after the included 4096 (four 1024² images) are $0.02/1K — not seeded;
  // billing uses fal's unitsBilled, and we do not invent a per-ref surcharge.
  'minimax/h3-max/reference-to-video': {
    unit: 'seconds',
    unitPriceUsd: 0.08,
  },
  // Seedance 2.5 (sequences + studio). Advertised fal unit is ~$0.014–0.021
  // per 1000 tokens; local seed is a floor until the pricing cron runs.
  'bytedance/seedance-2.5/image-to-video': units(0.014),
  'bytedance/seedance-2.5/reference-to-video': units(0.014),
  'bytedance/seedance-2.5/text-to-video': units(0.014),
  // Seedance 2.5 Flash. fal advertises about $0.014 per 1000 tokens.
  'bytedance/seedance-2.5/flash/image-to-video': units(0.014),
  'bytedance/seedance-2.5/flash/reference-to-video': units(0.014),
  'bytedance/seedance-2.5/flash/text-to-video': units(0.014),
  // Seedance 2.0 enterprise (fal via; Ark serves the same model natively).
  'bytedance/seedance-2.0/enterprise/v2/image-to-video': units(0.014),
  'bytedance/seedance-2.0/enterprise/v2/text-to-video': units(0.014),
  'bytedance/seedance-2.0/enterprise/v2/reference-to-video': units(0.014),
  // Seedance 2.0 Mini — fal advertises $0.007 per 1000 tokens.
  'bytedance/seedance-2.0/mini/image-to-video': units(0.007),
  'bytedance/seedance-2.0/mini/text-to-video': units(0.007),
  'bytedance/seedance-2.0/mini/reference-to-video': units(0.007),
  'fal-ai/ace-step-1.5': units(0.0005),
  'fal-ai/ace-step/prompt-to-audio': units(0.0005),
};

/** D1 100-bind cap; 10 columns × 9 rows. */
const INSERT_CHUNK = 9;

/**
 * A refreshed row that can never price a call: fal's $1/unit catalog stub, or
 * advertised "compute seconds" (H3 Max reference-to-video) — no typical, no
 * observed. ActionCost hides and `estimateFalCost` logs "No unit-count signal".
 */
export function isCatalogStub(row: {
  unit: string;
  unitPriceMicros: number;
  typicalUnitsPerCall: number | null;
  observedSampleCount: number;
}): boolean {
  return (
    ((row.unit === 'units' && row.unitPriceMicros === 1_000_000) ||
      row.unit === 'compute seconds') &&
    row.typicalUnitsPerCall == null &&
    row.observedSampleCount === 0
  );
}

/**
 * Insert seed rows for fal endpoints that have no `model_pricing` row yet.
 * Also replaces no-signal stubs (`isCatalogStub`) for seeded endpoints — a
 * live `refresh-fal-pricing` snapshot writes those stubs and would otherwise
 * hide Generate's cost on Turbo (Lite). Never overwrites a real rate.
 */
export async function ensureLocalModelPricingSeeded(
  db: SeedDb,
  log: (message: string) => void = () => {}
): Promise<number> {
  const existing = await db
    .select({
      endpointId: modelPricing.endpointId,
      unit: modelPricing.unit,
      unitPriceMicros: modelPricing.unitPriceMicros,
      typicalUnitsPerCall: modelPricing.typicalUnitsPerCall,
      observedSampleCount: modelPricing.observedSampleCount,
    })
    .from(modelPricing)
    .where(eq(modelPricing.provider, 'fal'));

  const stubIds = [
    ...new Set(
      existing
        .filter(
          (row) =>
            isCatalogStub(row) && row.endpointId in LOCAL_FAL_PRICING_SEED
        )
        .map((row) => row.endpointId)
    ),
  ];
  if (stubIds.length > 0) {
    await db
      .delete(modelPricing)
      .where(
        and(
          eq(modelPricing.provider, 'fal'),
          inArray(modelPricing.endpointId, stubIds)
        )
      );
    log(
      `💰 Replaced ${stubIds.length} catalog-stub model_pricing row(s) with local seed rates`
    );
  }

  const have = new Set(
    existing.map((row) => row.endpointId).filter((id) => !stubIds.includes(id))
  );

  const now = new Date();
  const rows = Object.entries(LOCAL_FAL_PRICING_SEED)
    .filter(([endpointId]) => !have.has(endpointId))
    .map(([endpointId, seed]) => ({
      provider: 'fal' as const,
      endpointId,
      unit: seed.unit,
      unitPriceMicros: usdToMicros(seed.unitPriceUsd),
      typicalUnitsPerCall: seed.typicalUnitsPerCall ?? null,
      observedMedianUnits: null,
      observedSampleCount: 0,
      fetchedAt: now,
      updatedAt: now,
    }));

  for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
    await db.insert(modelPricing).values(rows.slice(i, i + INSERT_CHUNK));
  }

  if (rows.length > 0) {
    log(`💰 Seeded ${rows.length} model_pricing row(s) for local/test`);
  }
  return rows.length;
}

/** Endpoints we expose that have no seed row — empty means the catalog is complete. */
export function unseededFalEndpoints(): string[] {
  return getFalEndpointIds().filter((id) => !(id in LOCAL_FAL_PRICING_SEED));
}

let e2ePricingSeed: Promise<unknown> | null = null;

/**
 * Workflow isolates never run the fetch handler's self-seed (`src/server.ts`),
 * so under Playwright a replay still would bill $0 and spam
 * `reportMissingBillingCost` until this insert-if-missing pass runs. No-op
 * outside `E2E_TEST`; memoised so per-invocation calls stay cheap.
 */
export async function ensureE2eModelPricing(): Promise<void> {
  if (getEnv().E2E_TEST !== 'true') return;
  e2ePricingSeed ??= ensureLocalModelPricingSeeded(getDb());
  await e2ePricingSeed;
}
