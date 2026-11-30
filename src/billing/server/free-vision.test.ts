import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FREE_VISION_LIMIT } from '@/billing/free-sketch';
import { micros } from '@/billing/money';
import { createBillingMethods } from '@/billing/server/db/billing';
import { createApiKeysReadMethods } from '@/models/server/db/api-keys';
import type { ResolvedLlmKey } from '@/models/server/db/api-keys';
import { InsufficientCreditsError } from '@/platform/errors';
import { generateId } from '@/platform/id';
import type { Database } from '@/platform/server/db/client';
import { organization, user } from '@/platform/server/db/schema';
import { createTestDb } from '@/platform/server/db/test-d1';
import { runBilledVision } from './free-vision';

let db: Database;
let closeDb: () => Promise<void>;

beforeAll(async () => {
  ({ db, close: closeDb } = await createTestDb());
});

afterAll(async () => {
  await closeDb();
});

async function newOrganization() {
  const organizationId = generateId();
  const userId = generateId();
  await db
    .insert(user)
    .values({ id: userId, name: 'U', email: `${userId}@e.com` });
  await db
    .insert(organization)
    .values({ id: organizationId, name: 'V', slug: organizationId });
  return {
    organizationId,
    apiKeys: createApiKeysReadMethods(db, organizationId),
    billing: createBillingMethods(db, organizationId, userId),
  };
}

type Org = Awaited<ReturnType<typeof newOrganization>>;

const COST = micros(5_000);

function call(
  org: Org,
  opts: {
    media?: 'still' | 'clip';
    source?: ResolvedLlmKey['source'];
    run?: () => Promise<{
      costMicros: typeof COST;
      usedOwnKey: boolean;
      model: string;
    }>;
  } = {}
) {
  const source = opts.source ?? 'platform';
  return runBilledVision(org, {
    llmKey: { key: 'k', source, via: 'openrouter' },
    media: opts.media ?? 'still',
    label: 'Talent vision',
    source: 'talent-vision',
    idempotencyKey: generateId(),
    metadata: {},
    run:
      opts.run ??
      (async () => ({
        costMicros: COST,
        usedOwnKey: source === 'organization',
        model: 'm',
      })),
  });
}

const used = async (org: Org) =>
  (await org.billing.getBillingSettings()).freeVisionUsed;

describe('runBilledVision (#2390)', () => {
  it('gives an unfunded organization the limit, even at once, and no debt', async () => {
    const org = await newOrganization();
    const results = await Promise.allSettled(
      Array.from({ length: FREE_VISION_LIMIT + 2 }, () => call(org))
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(
      FREE_VISION_LIMIT
    );
    const run = vi.fn();
    await expect(call(org, { run })).rejects.toBeInstanceOf(
      InsufficientCreditsError
    );
    expect(run).not.toHaveBeenCalled();
    expect(await used(org)).toBe(FREE_VISION_LIMIT);
    expect(await org.billing.getBalance()).toBe(0);
  });

  it('spends the allowance on failed calls, so failing on purpose is capped', async () => {
    const org = await newOrganization();
    const run = vi.fn(() => Promise.reject(new Error('empty reply')));
    for (let i = 0; i < FREE_VISION_LIMIT; i++) {
      await expect(call(org, { run })).rejects.toThrow('empty reply');
    }
    await expect(call(org, { run })).rejects.toBeInstanceOf(
      InsufficientCreditsError
    );
    expect(run).toHaveBeenCalledTimes(FREE_VISION_LIMIT);
    expect(await used(org)).toBe(FREE_VISION_LIMIT);
  });

  it('never uses a free call on a clip', async () => {
    const org = await newOrganization();
    await expect(call(org, { media: 'clip' })).rejects.toBeInstanceOf(
      InsufficientCreditsError
    );
    expect(await used(org)).toBe(0);
  });

  it('charges a funded organization', async () => {
    const org = await newOrganization();
    await org.billing.addCredits(micros(1_000_000), {
      idempotencyKey: generateId(),
    });
    await call(org);
    expect(await org.billing.getBalance()).toBe(1_000_000 - COST);
    expect(await used(org)).toBe(0);
  });

  it('neither charges nor counts a call on the organization key', async () => {
    const org = await newOrganization();
    await call(org, { source: 'organization' });
    expect(await org.billing.getBalance()).toBe(0);
    expect(await used(org)).toBe(0);
  });
});
