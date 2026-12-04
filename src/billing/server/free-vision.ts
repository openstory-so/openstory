import { FREE_VISION_LIMIT } from '@/billing/free-sketch';
import { estimateLLMCost } from '@/billing/cost-estimation';
import { forCall } from '@/gateway/server/text';
import type { TextModel } from '@/models/models';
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
      'hasEnoughCredits' | 'claimFreeVision' | 'releaseFreeVision'
    >;
};

type VisionKeys = {
  llmKey: ResolvedLlmKey;
  resolveLlmKey: (model: TextModel) => Promise<ResolvedLlmKey>;
};

type VisionCall<T> = VisionKeys & {
  /** A still may use the free allowance (#2390); a clip may not. */
  media: 'still' | 'clip';
  /** Names the call in the refusal and the ledger, e.g. `Talent vision`. */
  label: string;
  /** Charged once per key; null charges every call. */
  chargeKey: string | null;
  run: (keys: VisionKeys) => Promise<T>;
};

/** Run one vision call: own key, credits, or a free call (#2390); else refuse. The key's meter charges it. */
export async function runBilledVision<T>(
  scopedDb: VisionBillingDb,
  call: VisionCall<T>
): Promise<T> {
  const free = await claimsFreeCall(scopedDb, call);
  // A free call runs on a balance of nothing, so the meter takes nothing.
  const site = {
    describe: (model: string) => `${call.label} (${model})`,
    ...(call.chargeKey !== null && { chargeKey: call.chargeKey }),
    ...(free && { whenShort: 'run free' as const }),
  };
  let answeredOn = call.llmKey.source;
  // A throw keeps the free call spent: an unusable reply still cost us.
  const result = await call.run({
    llmKey: forCall(call.llmKey, site),
    resolveLlmKey: async (model) => {
      const key = forCall(await call.resolveLlmKey(model), site);
      answeredOn = key.source;
      return key;
    },
  });
  if (free && answeredOn === 'organization') {
    await scopedDb.billing.releaseFreeVision();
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
