import { createShotSpecVersionsMethods } from '@/shots/server/db/shot-spec-versions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { generateId } from '@/platform/id';
import { micros } from '@/billing/money';
import { createTestDb } from '@/platform/server/db/test-d1';
import type { Database } from '@/platform/server/db/client';
import {
  renderSegments,
  scenes,
  sequenceElements,
  sequences,
  shots,
  styles,
  organization,
  user,
  videoVariants,
} from '@/platform/server/db/schema';
import { dbSceneId } from '@/shots/scene-id';
import { createCharactersMethods } from '@/cast/server/db/characters';
import { createCharacterSheetVariantsMethods } from '@/cast/server/db/character-sheet-variants';
import { createLocationsMethods } from '@/cast/server/db/locations';
import { createLocationSheetVariantsMethods } from '@/cast/server/db/location-sheet-variants';
import { createSequenceElementsMethods } from '@/cast/server/db/sequence-elements';
import { createStylesMethods } from '@/look/server/db/styles';
import { createRenderSegmentsMethods } from '@/motion/server/db/render-segments';
import { createVideoVariantsMethods } from '@/motion/server/db/video-variants';
import { createSequenceVariantsMethods } from '@/audio/server/db/sequence-variants';
import { createFramesMethods } from '@/shots/server/db/frames';
import { createScenesMethods } from '@/shots/server/db/scenes';
import { createShotDialogueMethods } from '@/shots/server/db/shot-dialogue';
import { createShotPromptVersionsMethods } from '@/shots/server/db/shot-prompt-versions';
import { createShotsMethods } from '@/shots/server/db/shots';
import { createFrameVariantsMethods } from '@/stills/server/db/frame-variants';
import { createSequenceExportsMethods } from './db/sequence-exports';
import { createSequencesMethods } from './db/sequences';
import { listSequenceAssets, type SequenceAssetDb } from './sequence-assets';
import { createApiKeysReadMethods } from '@/models/server/db/api-keys';
import { createBillingMethods } from '@/billing/server/db/billing';

let closeDb: () => Promise<void>;
let db: Database;

beforeAll(async () => {
  ({ db, close: closeDb } = await createTestDb());
});

afterAll(async () => {
  await closeDb();
});

function reads(organizationId: string): SequenceAssetDb {
  return {
    apiKeys: createApiKeysReadMethods(db, organizationId),
    billing: createBillingMethods(db, organizationId, 'user-1'),
    sequences: createSequencesMethods(db, organizationId, 'user-1'),
    scenes: createScenesMethods(db),
    shots: createShotsMethods(db),
    shotSpecVersions: createShotSpecVersionsMethods(db),
    frames: createFramesMethods(db),
    frameVariants: createFrameVariantsMethods(db),
    renderSegments: createRenderSegmentsMethods(db),
    videoVariants: createVideoVariantsMethods(db),
    characters: createCharactersMethods(db, organizationId),
    characterSheetVariants: createCharacterSheetVariantsMethods(
      db,
      organizationId
    ),
    locations: createLocationsMethods(db, organizationId),
    locationSheetVariants: createLocationSheetVariantsMethods(
      db,
      organizationId
    ),
    sequenceElements: createSequenceElementsMethods(db),
    shotDialogue: createShotDialogueMethods(db),
    sequenceVariants: createSequenceVariantsMethods(db),
    shotPromptVersions: createShotPromptVersionsMethods(db),
    styles: createStylesMethods(db, organizationId, 'user-1'),
    sequenceExports: createSequenceExportsMethods(db),
  };
}

describe('listSequenceAssets', () => {
  it('lists the script, a stored clip and an element, and skips a provider-only url', async () => {
    const organizationId = generateId();
    const sequenceId = generateId();
    const sceneId = generateId();
    const shotId = generateId();
    const segmentId = generateId();
    const videoId = generateId();
    await db
      .insert(user)
      .values({ id: 'user-1', name: 'U', email: `${organizationId}@e.com` });
    await db
      .insert(organization)
      .values({ id: organizationId, name: 'T', slug: organizationId });
    const [style] = await db
      .insert(styles)
      .values({
        organizationId,
        name: 'default',
        config: {
          mood: 'neutral',
          artStyle: 'cinematic',
          lighting: 'natural',
          colorPalette: ['#000'],
          cameraWork: 'static',
          referenceFilms: [],
          colorGrading: 'neutral',
        },
        previewUrl: 'https://cdn.example/preview.png',
      })
      .returning();
    if (!style) throw new Error('style');
    await db.insert(sequences).values({
      id: sequenceId,
      organizationId,
      title: 'Pilot',
      styleId: style.id,
      script: 'INT. ROOM',
    });
    await db.insert(scenes).values({
      id: dbSceneId(sceneId),
      sequenceId,
      orderIndex: 0,
    });
    await db.insert(renderSegments).values({
      id: segmentId,
      sceneId: dbSceneId(sceneId),
      sequenceId,
      selectedVideoVersionId: videoId,
    });
    await db.insert(shots).values({
      id: shotId,
      sequenceId,
      sceneId: dbSceneId(sceneId),
      shotNumber: 1,
      renderSegmentId: segmentId,
    });
    await db.insert(videoVariants).values({
      id: videoId,
      renderSegmentId: segmentId,
      sequenceId,
      model: 'veo3_1',
      manifest: [
        {
          shotId,
          motionPromptVersionId: null,
          frameVersionId: null,
          usesStartFrame: true,
          durationMs: 3000,
          audioClipIds: [],
          audioSourceKey: null,
          dialogueKey: null,
          referenceKeys: [],
        },
      ],
      status: 'completed',
      url: 'https://r2/v.mp4',
      storagePath: `organization/${sequenceId}/v.mp4`,
    });
    await db.insert(sequenceElements).values({
      sequenceId,
      uploadedFilename: 'logo.png',
      token: 'LOGO',
      imageUrl: '/r2/organization/logo.png',
      imagePath: 'organization/logo.png',
    });
    await db.insert(videoVariants).values({
      renderSegmentId: segmentId,
      sequenceId,
      model: 'veo3_1',
      manifest: [
        {
          shotId,
          motionPromptVersionId: null,
          frameVersionId: null,
          usesStartFrame: true,
          durationMs: 1000,
          audioClipIds: [],
          audioSourceKey: null,
          dialogueKey: null,
          referenceKeys: [],
        },
      ],
      status: 'failed',
      url: null,
      storagePath: null,
    });

    const selected = await listSequenceAssets(
      reads(organizationId),
      sequenceId,
      {
        scope: 'selected',
        includeExports: false,
      }
    );
    expect(selected.assets.map((asset) => asset.relativePath).sort()).toEqual([
      'elements/LOGO.png',
      'script.txt',
      `segments/01-01.mp4`,
    ]);
    expect(selected.assets.find((asset) => asset.kind === 'video')?.url).toBe(
      `/r2/organization/${sequenceId}/v.mp4?download`
    );
    expect(selected.assets.some((asset) => asset.kind === 'style')).toBe(false);

    await db
      .update(videoVariants)
      .set({ discardedAt: new Date() })
      .where(eq(videoVariants.id, videoId));
    const history = await listSequenceAssets(
      reads(organizationId),
      sequenceId,
      {
        scope: 'history',
        includeExports: false,
      }
    );
    expect(history.assets.some((asset) => asset.versionId === videoId)).toBe(
      true
    );
    const current = await listSequenceAssets(
      reads(organizationId),
      sequenceId,
      {
        scope: 'selected',
        includeExports: false,
      }
    );
    expect(current.assets.some((asset) => asset.kind === 'video')).toBe(false);
  });

  it('refuses a free sketch until the organization has funds (#2390)', async () => {
    const organizationId = generateId();
    const sequenceId = generateId();
    await db
      .insert(organization)
      .values({ id: organizationId, name: 'F', slug: organizationId });
    const [style] = await db
      .insert(styles)
      .values({
        organizationId,
        name: 'default',
        config: {
          mood: 'neutral',
          artStyle: 'cinematic',
          lighting: 'natural',
          colorPalette: ['#000'],
          cameraWork: 'static',
          referenceFilms: [],
          colorGrading: 'neutral',
        },
      })
      .returning();
    if (!style) throw new Error('style');
    await db.insert(sequences).values({
      id: sequenceId,
      organizationId,
      title: 'Sketch',
      styleId: style.id,
      script: 'INT. ROOM',
      freeSketch: true,
    });
    const options = { scope: 'selected', includeExports: false } as const;

    await expect(
      listSequenceAssets(reads(organizationId), sequenceId, options)
    ).rejects.toThrow('Add credits or a key to download a free animatic.');

    await createBillingMethods(db, organizationId, 'user-1').addCredits(
      micros(1_000_000),
      {
        idempotencyKey: `test-${organizationId}`,
      }
    );
    const listed = await listSequenceAssets(
      reads(organizationId),
      sequenceId,
      options
    );
    expect(listed.assets.map((asset) => asset.relativePath)).toContain(
      'script.txt'
    );
  });
});
