import { FREE_VISION_LIMIT } from '@/billing/free-sketch';
import {
  reportMissingBillingCost,
  reportSkippedDeduction,
} from '@/billing/billing-observability';
import { estimateLLMCost } from '@/billing/cost-estimation';
import type { Microdollars } from '@/billing/money';
import type { ResolvedLlmKey } from '@/models/server/db/api-keys';
import { InsufficientCreditsError } from '@/platform/errors';
import type { ScopedDb } from '@/platform/server/db/scoped';
import { type FundsDb, isUnfunded } from './free-sketch';

/**
 * What a billed vision call reads and writes. Narrow so a request and a
 * workflow (`UploadCheckWorkflow`, through its named hatches) both satisfy it.
 */
export type VisionBillingDb = Pick<ScopedDb, 'organizationId'> & {
  apiKeys: FundsDb['apiKeys'] & Pick<ScopedDb['apiKeys'], 'resolveLlmKey'>;
  billing: FundsDb['billing'] &
    Pick<
      ScopedDb['billing'],
      | 'hasEnoughCredits'
      | 'deductCredits'
      | 'claimFreeVision'
      | 'releaseFreeVision'
    >;
};

type VisionCall<T> = {
  llmKey: ResolvedLlmKey;
  /** A still may use the free allowance (#2390); a clip may not. */
  media: 'still' | 'clip';
  /** Names the call in the refusal and the ledger, e.g. `Talent vision`. */
  label: string;
  /** Names the call when its cost is missing, e.g. `talent-vision`. */
  source: string;
  idempotencyKey: string;
  metadata: Record<string, unknown>;
  run: () => Promise<T>;
};

/** Run one vision call: own key, credits, or a free call (#2390); else refuse. */
export async function runBilledVision<
  T extends { costMicros: Microdollars; usedOwnKey: boolean; model: string },
>(scopedDb: VisionBillingDb, call: VisionCall<T>): Promise<T> {
  const free = await claimsFreeCall(scopedDb, call);
  let result: T;
  try {
    result = await call.run();
  } catch (error) {
    if (free) await scopedDb.billing.releaseFreeVision();
    throw error;
  }

  if (result.usedOwnKey) {
    if (free) await scopedDb.billing.releaseFreeVision();
    return result;
  }
  const description = `${call.label} (${result.model})`;
  const metadata = { ...call.metadata, model: result.model };
  if (result.costMicros <= 0) {
    reportMissingBillingCost({
      source: call.source,
      modelId: result.model,
      metadata: call.metadata,
    });
  } else if (free) {
    // Never `deductCredits` here: it takes the balance below zero.
    reportSkippedDeduction({
      organizationId: scopedDb.organizationId,
      description,
      costMicros: result.costMicros,
      idempotencyKey: call.idempotencyKey,
      metadata,
    });
  } else {
    await scopedDb.billing.deductCredits(result.costMicros, {
      description,
      metadata,
      idempotencyKey: call.idempotencyKey,
    });
  }
  return result;
}

/** True when a free call was taken, false when the call is paid for. */
async function claimsFreeCall(
  scopedDb: VisionBillingDb,
  call: Pick<VisionCall<unknown>, 'llmKey' | 'media' | 'label'>
): Promise<boolean> {
  if (call.llmKey.source === 'organization') return false;
  if (await scopedDb.billing.hasEnoughCredits(estimateLLMCost(1))) return false;
  if (
    call.media === 'still' &&
    (await isUnfunded(scopedDb)) &&
    (await scopedDb.billing.claimFreeVision(FREE_VISION_LIMIT))
  ) {
    return true;
  }
  throw new InsufficientCreditsError(
    `Insufficient credits for ${call.label.toLowerCase()}`
  );
}
