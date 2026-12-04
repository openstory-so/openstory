import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FREE_VISION_LIMIT } from '@/billing/free-sketch';
import { micros } from '@/billing/money';
import { createBillingMethods } from '@/billing/server/db/billing';
import { createApiKeysReadMethods } from '@/models/server/db/api-keys';
import type { ResolvedLlmKey } from '@/models/server/db/api-keys';
import { OWN_KEY } from '@/models/server/create-adapter';
import { openstoryText } from '@/gateway/server/text';
import { DEFAULT_VISION_MODEL } from '@/models/models.config';
import type { TextModel } from '@/models/models';
import { EventType, type AnyTextAdapter } from '@tanstack/ai';
import { resolveDebugOption } from '@tanstack/ai/adapter-internals';
import { eq } from 'drizzle-orm';
import { InsufficientCreditsError } from '@/platform/errors';
import { generateId } from '@/platform/id';
import type { Database } from '@/platform/server/db/client';
import { organization, transactions, user } from '@/platform/server/db/schema';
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

// Direct route: the provider's reported cost, $0.0015.
const COST = 1500;

/** A platform key whose meter charges this organization, as a request's does. */
const platformKey = (org: Org): ResolvedLlmKey => ({
  key: 'k',
  via: 'openrouter',
  source: 'platform',
  meter: {
    via: 'openrouter',
    card: null,
    organizationId: org.organizationId,
    billing: org.billing,
    run: null,
    oauthClientId: null,
    chargeKey: null,
    whenShort: 'refuse',
    describe: null,
    resolve: () => Promise.reject(new Error('no re-run')),
  },
});
const ownKey: ResolvedLlmKey = {
  key: 'k',
  via: 'openrouter',
  source: 'organization',
  meter: OWN_KEY,
};

function fakeAdapter(): AnyTextAdapter {
  return {
    kind: 'text',
    name: 'fake',
    model: 'vendor/model',
    '~types': {
      providerOptions: {},
      inputModalities: ['text'],
      messageMetadataByModality: {},
      toolCapabilities: {},
      toolCallMetadata: {},
      systemPromptMetadata: {},
    },
    async *chatStream() {
      yield {
        type: EventType.RUN_STARTED,
        runId: 'r',
        threadId: 't',
        timestamp: 0,
      };
      yield {
        type: EventType.RUN_FINISHED,
        runId: 'r',
        threadId: 't',
        timestamp: 0,
        finishReason: 'stop',
        usage: {
          promptTokens: 10,
          completionTokens: 10,
          totalTokens: 20,
          cost: COST / 1e6,
        },
      };
    },
    structuredOutput: () => Promise.reject(new Error('unused')),
  };
}

/** The vision call itself: one provider call on whatever key it is handed. */
async function answer(llmKey: ResolvedLlmKey) {
  const inner = fakeAdapter();
  const adapter =
    'uncharged' in llmKey.meter
      ? inner
      : openstoryText(inner, llmKey.meter, 'vendor/model');
  for await (const _ of adapter.chatStream({
    model: 'vendor/model',
    messages: [{ role: 'user', content: 'hi' }],
    modelOptions: { maxTokens: 100 },
    threadId: 't',
    logger: resolveDebugOption(false),
  })) {
    // drain
  }
  return 'described';
}

function call(
  org: Org,
  opts: {
    media?: 'still' | 'clip';
    llmKey?: ResolvedLlmKey;
    resolveLlmKey?: () => Promise<ResolvedLlmKey>;
    run?: (keys: {
      llmKey: ResolvedLlmKey;
      resolveLlmKey: (model: TextModel) => Promise<ResolvedLlmKey>;
    }) => Promise<string>;
  } = {}
) {
  return runBilledVision(org, {
    llmKey: opts.llmKey ?? platformKey(org),
    resolveLlmKey: opts.resolveLlmKey ?? (async () => platformKey(org)),
    media: opts.media ?? 'still',
    label: 'Talent vision',
    chargeKey: generateId(),
    run: opts.run ?? ((keys) => answer(keys.llmKey)),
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

  it('charges a funded organization once, through the meter, with the label', async () => {
    const org = await newOrganization();
    await org.billing.addCredits(micros(1_000_000), {
      idempotencyKey: generateId(),
    });
    await call(org);
    expect(await org.billing.getBalance()).toBe(1_000_000 - COST);
    expect(await used(org)).toBe(0);
    const rows = await db
      .select({ description: transactions.description })
      .from(transactions)
      .where(eq(transactions.organizationId, org.organizationId));
    expect(rows.map((r) => r.description)).toContain(
      'Talent vision (vendor/model)'
    );
  });

  it('neither charges nor counts a call on the organization key', async () => {
    const org = await newOrganization();
    await call(org, { llmKey: ownKey });
    expect(await org.billing.getBalance()).toBe(0);
    expect(await used(org)).toBe(0);
  });

  it('gives the free call back when the re-run lands on the organization key', async () => {
    const org = await newOrganization();
    await call(org, {
      resolveLlmKey: async () => ownKey,
      // The region fallback re-resolves and answers on the new key.
      run: async (keys) =>
        answer(await keys.resolveLlmKey(DEFAULT_VISION_MODEL)),
    });
    expect(await used(org)).toBe(0);
    expect(await org.billing.getBalance()).toBe(0);
  });
});
