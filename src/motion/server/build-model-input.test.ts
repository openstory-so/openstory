import { describe, expect, it } from 'vitest';
import {
  IMAGE_TO_VIDEO_MODELS,
  safeImageToVideoModel,
  videoPromptHardLimit,
  type ImageToVideoModel,
} from '@/models/models';
import { typedEntries } from '@/platform/typed-object';
import { buildModelInput, buildMotionRequest } from './build-model-input';
import { klingWireInput } from './kling-wire-body';
import {
  buildPackedMotionPrompt,
  packedPromptFitsLimit,
} from './build-motion-prompts';
import type { GenerateMotionOptions } from './motion-generation';

const baseOptions: GenerateMotionOptions = {
  prompt: 'Camera dolly forward slowly',
  imageUrl: 'https://example.com/shot.jpg',
  duration: 5,
  aspectRatio: '16:9',
};

function build<T extends ImageToVideoModel>(
  modelKey: T,
  overrides: Partial<GenerateMotionOptions> = {}
) {
  return buildModelInput<T>(
    { ...baseOptions, ...overrides },
    IMAGE_TO_VIDEO_MODELS[modelKey],
    modelKey
  );
}

describe('buildModelInput', () => {
  describe('Kling v3 Pro (audio)', () => {
    it('uses start_image_url (not image_url)', () => {
      const result = build('kling_v3_pro');
      expect(result).toHaveProperty('start_image_url', baseOptions.imageUrl);
      expect(result).not.toHaveProperty('image_url');
    });

    it('applies the schema default for cfg_scale', () => {
      const result = build('kling_v3_pro');
      expect(result.cfg_scale).toBe(0.5);
    });

    // Supplying a negative prompt replaces fal's default rather than extending
    // it, so the quality terms have to be carried over alongside the music
    // suppression (#1165).
    it('suppresses music via negative_prompt, keeping the default quality terms', () => {
      const result = build('kling_v3_pro');
      expect(result.negative_prompt).toBe(
        'blur, distort, and low quality, background music, musical score, soundtrack'
      );
    });

    it('sets generate_audio to true from schema default', () => {
      const result = build('kling_v3_pro');
      expect(result.generate_audio).toBe(true);
    });

    it('forwards generate_audio=false when caller suppresses audio', () => {
      const result = build('kling_v3_pro', { generateAudio: false });
      expect(result.generate_audio).toBe(false);
    });

    it('keeps the longest shot as prompt for a packed clip (#1510, #2271)', () => {
      const result = build('kling_v3_pro', {
        multiPrompt: [
          { prompt: 'opens the door', duration: '4' },
          { prompt: 'the hallway', duration: '6' },
        ],
        duration: 10,
      });
      expect(result.multi_prompt).toEqual([
        { prompt: 'opens the door', duration: '4' },
        { prompt: 'the hallway', duration: '6' },
      ]);
      expect(result.shot_type).toBe('customize');
      expect(result.prompt).toBe('opens the door');
      expect(klingWireInput(result)).not.toHaveProperty('prompt');
    });

    // The combined text is over Kling's 2500, but it is never sent: each
    // multi_prompt element is what fal length-checks (#1754).
    it('measures the packed elements, not the dropped combined prompt', () => {
      const element = 'x'.repeat(2000);
      expect(() =>
        build('kling_v3_pro', {
          prompt: `${element}\n\n${element}`,
          multiPrompt: [
            { prompt: element, duration: '4' },
            { prompt: element, duration: '6' },
          ],
          duration: 10,
        })
      ).not.toThrow();
    });

    it('still refuses a single element past the schema limit', () => {
      expect(() =>
        build('kling_v3_pro', {
          multiPrompt: [{ prompt: 'x'.repeat(2501), duration: '5' }],
        })
      ).toThrow(/2500/);
    });
  });

  describe('Kling 4.0 (#2177)', () => {
    it('asks for 720p and sends no audio, aspect or shot_type fields', () => {
      const result = build('kling_v4', { generateAudio: true });
      expect(result).toMatchObject({
        start_image_url: baseOptions.imageUrl,
        resolution: '720p',
        duration: 5,
      });
      expect(result).not.toHaveProperty('generate_audio');
      expect(result).not.toHaveProperty('aspect_ratio');
      expect(result).not.toHaveProperty('shot_type');
    });

    it('honours a picked tier over the 720p default', () => {
      expect(build('kling_v4', { resolution: '1080p' }).resolution).toBe(
        '1080p'
      );
    });

    it('packs multi_prompt with integer durations and keeps the longest shot', () => {
      const result = build('kling_v4', {
        multiPrompt: [
          { prompt: 'Shot one', duration: 4 },
          { prompt: 'Shot two is longer', duration: 6 },
        ],
      });
      expect(result.multi_prompt).toEqual([
        { prompt: 'Shot one', duration: 4 },
        { prompt: 'Shot two is longer', duration: 6 },
      ]);
      expect(result.prompt).toBe('Shot two is longer');
      expect(klingWireInput(result)).not.toHaveProperty('prompt');
      expect(result).not.toHaveProperty('shot_type');
    });

    it('packs to the 512-char shot cap, not the 26000 prompt cap', () => {
      const shots = [
        { durationSeconds: 4, prompt: 'x'.repeat(400) },
        { durationSeconds: 6, prompt: 'y'.repeat(600) },
      ];
      const v4 = buildPackedMotionPrompt({ shots, model: 'kling_v4' });
      expect(v4.multiPrompt?.map((s) => s.duration)).toEqual([4, 6]);
      expect(packedPromptFitsLimit(v4, videoPromptHardLimit('kling_v4'))).toBe(
        false
      );
      const v3 = buildPackedMotionPrompt({ shots, model: 'kling_v3_pro' });
      expect(v3.multiPrompt?.map((s) => s.duration)).toEqual(['4', '6']);
    });
  });

  describe('Grok Imagine Video 1.5 (default)', () => {
    it('uses image_url and strips aspect_ratio (schema has none)', () => {
      // v1.5's fal schema dropped aspect_ratio; the output ratio is driven by
      // the input image instead. The transform must strip the aspect_ratio we
      // pass so no unsupported param reaches the API.
      const result = build('grok_imagine_video_1_5');
      expect(result).toHaveProperty('image_url', baseOptions.imageUrl);
      expect(result).not.toHaveProperty('start_image_url');
      expect(result).not.toHaveProperty('aspect_ratio');
      expect(result.resolution).toBe('720p'); // schema default
    });
  });

  describe('resolution tiers', () => {
    it('falls back to the schema default with no tier asked for', () => {
      const result = build('seedance_v2');
      expect(result.resolution).toBe('720p');
    });

    it('resolves the requested tier against the endpoint enum (#1449)', () => {
      expect(build('seedance_v2', { resolution: '1080p' }).resolution).toBe(
        '1080p'
      );
      expect(build('seedance_v2', { resolution: '4k' }).resolution).toBe('4k');
      expect(build('seedance_v2_5', { resolution: '4k' }).resolution).toBe(
        '4k'
      );
      // Flash stops at 720p — a higher ask lands there, not on a 422.
      expect(
        build('seedance_v2_5_flash', { resolution: '4k' }).resolution
      ).toBe('720p');
      expect(
        build('seedance_v2_5_flash', { resolution: '1080p' }).resolution
      ).toBe('720p');
      // H3 Max spells its only HD tier '768P'.
      expect(build('minimax_h3_max', { resolution: '720p' }).resolution).toBe(
        '768P'
      );
    });

    it('leaves a model with no resolution field alone', () => {
      expect(build('kling_v3_pro', { resolution: '4k' })).not.toHaveProperty(
        'resolution'
      );
    });
  });

  describe('MiniMax H3 Max', () => {
    it('uses image_url and keeps fal defaults (768P, balanced expansion)', () => {
      const result = build('minimax_h3_max');
      expect(result).toHaveProperty('image_url', baseOptions.imageUrl);
      expect(result.prompt).toBe(baseOptions.prompt);
      expect(result).toMatchObject({
        resolution: '768P',
        prompt_expansion_mode: 'balanced',
      });
    });
  });

  describe.each(['seedance_v2', 'seedance_v2_5'] as const)(
    '%s (audio)',
    (model) => {
      it('uses image_url', () => {
        const result = build(model);
        expect(result).toHaveProperty('image_url', baseOptions.imageUrl);
      });

      it('sets generate_audio to true from schema default', () => {
        const result = build(model);
        expect(result.generate_audio).toBe(true);
      });

      // Seedance has no negative_prompt field — its only music lever is the
      // in-prompt constraint from buildMotionShotPrompt (#1165).
      it('sends no negative_prompt', () => {
        expect(build(model)).not.toHaveProperty('negative_prompt');
      });

      it('forwards generate_audio=false when caller suppresses audio', () => {
        const result = build(model, { generateAudio: false });
        expect(result.generate_audio).toBe(false);
      });
    }
  );

  describe('duration snapping (1–30s)', () => {
    const valid: Record<ImageToVideoModel, readonly (string | number)[]> = {
      kling_v3_pro: [
        '3',
        '4',
        '5',
        '6',
        '7',
        '8',
        '9',
        '10',
        '11',
        '12',
        '13',
        '14',
        '15',
      ],
      kling_v4: Array.from({ length: 28 }, (_, i) => i + 3),
      grok_imagine_video_1_5: [
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
      ],
      seedance_v2: Array.from({ length: 12 }, (_, i) => String(i + 4)),
      seedance_v2_5: Array.from({ length: 27 }, (_, i) => String(i + 4)),
      seedance_v2_5_flash: Array.from({ length: 27 }, (_, i) => String(i + 4)),
      seedance_v2_mini: Array.from({ length: 12 }, (_, i) => String(i + 4)),
      minimax_h3_max: Array.from({ length: 15 }, (_, i) => i + 1),
      gemini_omni_flash: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    };

    for (const [model, allowed] of typedEntries(valid)) {
      it(model, () => {
        for (let d = 1; d <= 30; d++) {
          const modelInputResult = build(model, { duration: d });
          const duration =
            'duration' in modelInputResult
              ? modelInputResult.duration
              : undefined;

          if (typeof duration === 'undefined') {
            expect(allowed).toHaveLength(0);
          } else {
            expect(allowed).toContain(duration);
          }
        }
      });
    }
  });

  describe('reference images (#873)', () => {
    const referenceImages = [
      {
        referenceImageUrl: 'https://example.com/jack-sheet.png',
        description: 'Jack - tall man with a scar',
        role: 'character' as const,
      },
      {
        referenceImageUrl: 'https://example.com/logo.png',
        description: 'ACME_LOGO - red circular badge',
        role: 'element' as const,
      },
    ];

    it('image-to-video builder never emits an elements key', () => {
      for (const key of Object.keys(IMAGE_TO_VIDEO_MODELS)) {
        const result = build(safeImageToVideoModel(key), { referenceImages });
        expect(result).not.toHaveProperty('elements');
        expect(result.prompt).toBe(baseOptions.prompt);
      }
    });

    it('substitutes mentioned tokens with descriptions on the i2v path', () => {
      const tokenRefs = [
        {
          referenceImageUrl: 'https://example.com/jack-sheet.png',
          description: 'Jack - tall man with a scar',
          role: 'character' as const,
          token: 'Jack',
        },
        {
          referenceImageUrl: 'https://example.com/logo.png',
          description: 'ACME_LOGO - red circular badge',
          role: 'element' as const,
          token: 'ACME_LOGO',
        },
      ];
      const result = build('grok_imagine_video_1_5', {
        prompt: 'JACK holds up the ACME_LOGO to the camera',
        referenceImages: tokenRefs,
      });
      expect(result).not.toHaveProperty('elements');
      expect(result.prompt).toBe(
        'Jack (tall man with a scar) holds up the ACME_LOGO (red circular badge) to the camera'
      );
    });
  });

  describe.each(['seedance_v2', 'seedance_v2_5'] as const)(
    'buildMotionRequest reference-to-video (#873 %s)',
    (model) => {
      const referenceImages = [
        {
          referenceImageUrl: 'https://example.com/jack-sheet.png',
          description: 'Jack - tall man with a scar',
          role: 'character' as const,
        },
        {
          referenceImageUrl: 'https://example.com/logo.png',
          description: 'ACME_LOGO - red circular badge',
          role: 'element' as const,
        },
      ];

      const buildRef = (overrides: Partial<GenerateMotionOptions> = {}) => {
        const { input } = buildMotionRequest(
          { ...baseOptions, referenceImages, ...overrides },
          model
        );
        if (!('image_urls' in input)) {
          throw new Error('expected Seedance reference-to-video input');
        }
        return input;
      };

      it('puts the still as @Image1 in image_urls and omits image_url', () => {
        const result = buildRef();
        expect(result).not.toHaveProperty('image_url');
        expect(result.image_urls).toEqual([
          baseOptions.imageUrl,
          'https://example.com/jack-sheet.png',
          'https://example.com/logo.png',
        ]);
      });

      it('declares the still as the starting frame and legends unmentioned refs', () => {
        const result = buildRef();
        expect(result.prompt).toContain(baseOptions.prompt);
        expect(
          typeof result.prompt === 'string' &&
            result.prompt.startsWith('Use @Image1 as the starting frame.')
        ).toBe(true);
        expect(result.prompt).toContain('@Image2: Jack - tall man with a scar');
        expect(result.prompt).toContain(
          '@Image3: ACME_LOGO - red circular badge'
        );
      });

      it('applies the seedance resolution quality override', () => {
        expect(buildRef()).toMatchObject({ resolution: '720p' });
      });

      it('forwards generate_audio=false when caller suppresses audio', () => {
        expect(buildRef({ generateAudio: false })).toMatchObject({
          generate_audio: false,
        });
      });
    }
  );

  describe('buildMotionRequest reference-to-video (kling_v3_pro)', () => {
    const referenceImages = [
      {
        referenceImageUrl: 'https://example.com/jack-sheet.png',
        description: 'Jack - tall man with a scar',
        role: 'character' as const,
      },
      {
        referenceImageUrl: 'https://example.com/logo.png',
        description: 'ACME_LOGO - red circular badge',
        role: 'element' as const,
      },
    ];

    const buildRef = (overrides: Partial<GenerateMotionOptions> = {}) => {
      const { endpointId, input } = buildMotionRequest(
        { ...baseOptions, referenceImages, ...overrides },
        'kling_v3_pro'
      );
      if (!('image_urls' in input) || !('generate_audio' in input)) {
        throw new Error('expected Kling O3 reference-to-video input');
      }
      return { endpointId, input };
    };

    // Unlike Seedance and H3 Max, O3 has a real start-frame field, so the
    // still is pinned rather than spending an image slot and being asked for
    // in prose. The whole 4-image list stays available for sheets (#1498).
    it('pins the still in start_image_url, leaving image_urls to the sheets', () => {
      const { endpointId, input } = buildRef();
      expect(endpointId).toBe('fal-ai/kling-video/o3/pro/reference-to-video');
      expect(input).not.toHaveProperty('image_url');
      expect(
        'start_image_url' in input ? input.start_image_url : undefined
      ).toBe(baseOptions.imageUrl);
      expect(input.image_urls).toEqual([
        'https://example.com/jack-sheet.png',
        'https://example.com/logo.png',
      ]);
    });

    it('numbers the sheets from @Image1 with no starting-frame line', () => {
      const { input } = buildRef();
      expect(input.prompt).not.toContain('starting frame');
      expect(input.prompt).toContain('@Image1: Jack - tall man with a scar');
      expect(input.prompt).toContain('@Image2: ACME_LOGO - red circular badge');
    });

    // O3's schema defaults `generate_audio` to false where Kling's v3
    // image-to-video defaults it to true, so inheriting the default would make
    // a shot silent purely because it matched a cast sheet (#1498).
    it('keeps native audio on, matching the start-frame route', () => {
      expect(buildRef().input.generate_audio).toBe(true);
    });

    it('forwards generate_audio=false when caller suppresses audio', () => {
      expect(buildRef({ generateAudio: false }).input.generate_audio).toBe(
        false
      );
    });
  });

  describe('buildMotionRequest reference-to-video (minimax_h3_max)', () => {
    const referenceImages = [
      {
        referenceImageUrl: 'https://example.com/jack-sheet.png',
        description: 'Jack - tall man with a scar',
        role: 'character' as const,
      },
      {
        referenceImageUrl: 'https://example.com/logo.png',
        description: 'ACME_LOGO - red circular badge',
        role: 'element' as const,
      },
    ];

    const buildRef = (overrides: Partial<GenerateMotionOptions> = {}) => {
      const { endpointId, input } = buildMotionRequest(
        { ...baseOptions, referenceImages, ...overrides },
        'minimax_h3_max'
      );
      if (!('reference_image_urls' in input)) {
        throw new Error('expected H3 Max reference-to-video input');
      }
      return { endpointId, input };
    };

    it('routes to the r2v sibling and puts stills in reference_image_urls', () => {
      const { endpointId, input } = buildRef();
      expect(endpointId).toBe('minimax/h3-max/reference-to-video');
      expect(input).not.toHaveProperty('image_url');
      expect(input).not.toHaveProperty('image_urls');
      expect(input.reference_image_urls).toEqual([
        baseOptions.imageUrl,
        'https://example.com/jack-sheet.png',
        'https://example.com/logo.png',
      ]);
    });

    it('declares the still as Image 1 and legends unmentioned refs', () => {
      const { input } = buildRef();
      expect(
        typeof input.prompt === 'string' &&
          input.prompt.startsWith('Use Image 1 as the starting frame.')
      ).toBe(true);
      expect(input.prompt).toContain('Image 2: Jack - tall man with a scar');
      expect(input.prompt).toContain('Image 3: ACME_LOGO - red circular badge');
    });

    it('keeps 768P and balanced prompt expansion', () => {
      const { input } = buildRef();
      expect(input).toMatchObject({
        resolution: '768P',
        prompt_expansion_mode: 'balanced',
      });
    });
  });

  describe('common behavior', () => {
    it('always includes prompt', () => {
      for (const key of Object.keys(IMAGE_TO_VIDEO_MODELS)) {
        const result = build(safeImageToVideoModel(key));
        expect(result.prompt).toBe(baseOptions.prompt);
      }
    });

    it.each(['seedance_v2', 'seedance_v2_5'] as const)(
      'passes aspect_ratio from options (%s)',
      (model) => {
        const result = build(model, { aspectRatio: '9:16' });
        expect(result.aspect_ratio).toBe('9:16');
      }
    );

    it.each(['seedance_v2', 'seedance_v2_5'] as const)(
      'falls back to the schema default for aspect_ratio when not provided (%s)',
      (model) => {
        const result = build(model, { aspectRatio: undefined });
        expect(result.aspect_ratio).toBe('auto');
      }
    );
  });
});

describe('buildMotionRequest — reference-only', () => {
  const referenceOnlyOptions: GenerateMotionOptions = {
    prompt: 'A slow dolly toward SCARLETT at the window',
    duration: 5,
    aspectRatio: '16:9',
    referenceOnly: true,
    referenceImages: [
      {
        referenceImageUrl: 'https://example.com/scarlett.png',
        description: 'Scarlett, red hair',
        token: 'SCARLETT',
        role: 'character',
      },
    ],
  };

  it('routes to reference-to-video and sends no start frame', () => {
    const { endpointId, input } = buildMotionRequest(
      referenceOnlyOptions,
      'seedance_v2_5'
    );

    expect(endpointId).toBe('bytedance/seedance-2.5/reference-to-video');
    expect(input).not.toHaveProperty('image_url');
    expect('image_urls' in input ? input.image_urls : undefined).toEqual([
      'https://example.com/scarlett.png',
    ]);
    expect(input.prompt).not.toContain('starting frame');
    expect(input.prompt).toContain('@Image1');
  });

  it('binds refs from slot 1 on H3 Max, whose image field is its own', () => {
    const { endpointId, input } = buildMotionRequest(
      referenceOnlyOptions,
      'minimax_h3_max'
    );

    expect(endpointId).toBe('minimax/h3-max/reference-to-video');
    expect(input).not.toHaveProperty('image_url');
    expect(input).not.toHaveProperty('image_urls');
    expect(
      'reference_image_urls' in input ? input.reference_image_urls : undefined
    ).toEqual(['https://example.com/scarlett.png']);
    expect(input.prompt).not.toContain('starting frame');
    expect(input.prompt).toContain('Image 1');
  });

  // Every fal reference-to-video endpoint rejects an empty image list ("At
  // least one reference image, video, or audio must be provided"), so a shot
  // that matched no sheets must go to the text-to-video sibling (#1521).
  it.each([
    ['seedance_v2', 'bytedance/seedance-2.0/enterprise/v2/text-to-video'],
    ['seedance_v2_5', 'bytedance/seedance-2.5/text-to-video'],
    ['minimax_h3_max', 'minimax/h3-max/text-to-video'],
    ['gemini_omni_flash', 'google/gemini-omni-flash/v1.2/text-to-video'],
  ] as const)(
    'routes %s to text-to-video with no image field when nothing matched',
    (model, expectedEndpoint) => {
      const { endpointId, input } = buildMotionRequest(
        { ...referenceOnlyOptions, referenceImages: [] },
        model
      );

      expect(endpointId).toBe(expectedEndpoint);
      expect(input).not.toHaveProperty('image_url');
      expect(input).not.toHaveProperty('image_urls');
      expect(input).not.toHaveProperty('reference_image_urls');
      expect(input).toMatchObject({
        prompt: referenceOnlyOptions.prompt,
        aspect_ratio: '16:9',
      });
    }
  );

  it('refuses to drop a start frame on the text-to-video route', () => {
    expect(() =>
      buildMotionRequest(
        {
          ...referenceOnlyOptions,
          referenceImages: [],
          imageUrl: 'https://example.com/shot.jpg',
        },
        'seedance_v2_5'
      )
    ).toThrow(/start frame in reference-only mode/);
  });

  it('keeps H3 Max quality overrides on the text-to-video route', () => {
    const { input } = buildMotionRequest(
      { ...referenceOnlyOptions, referenceImages: [], resolution: '720p' },
      'minimax_h3_max'
    );
    expect(input).toMatchObject({
      prompt_expansion_mode: 'balanced',
      resolution: '768P',
      duration: 5,
    });
  });

  it('carries the sequence aspect ratio rather than adapting to a still', () => {
    const { input } = buildMotionRequest(
      { ...referenceOnlyOptions, aspectRatio: '9:16' },
      'seedance_v2_5'
    );
    expect(input).toMatchObject({ aspect_ratio: '9:16' });
  });

  it('routes Kling reference-only to O3 Pro with no start frame', () => {
    const { endpointId, input } = buildMotionRequest(
      referenceOnlyOptions,
      'kling_v3_pro'
    );

    expect(endpointId).toBe('fal-ai/kling-video/o3/pro/reference-to-video');
    expect(input).not.toHaveProperty('image_url');
    expect(input).not.toHaveProperty('start_image_url');
    expect('image_urls' in input ? input.image_urls : undefined).toEqual([
      'https://example.com/scarlett.png',
    ]);
    expect(input.prompt).not.toContain('starting frame');
    expect(input.prompt).toContain('@Image1');
  });

  it('routes Kling 4 reference-only to its reference endpoint at 720p in the sequence ratio', () => {
    const { endpointId, input } = buildMotionRequest(
      { ...referenceOnlyOptions, aspectRatio: '9:16' },
      'kling_v4'
    );

    expect(endpointId).toBe('kling/v4/reference-to-video');
    expect(input).not.toHaveProperty('start_image_url');
    expect(input).toMatchObject({
      image_urls: ['https://example.com/scarlett.png'],
      aspect_ratio: '9:16',
      resolution: '720p',
    });
    expect(input).not.toHaveProperty('generate_audio');
    expect(input.prompt).toContain('@Image1');
  });

  it('pins a Kling 4 still in start_image_url when the shot has references', () => {
    const { endpointId, input } = buildMotionRequest(
      {
        ...referenceOnlyOptions,
        referenceOnly: false,
        imageUrl: 'https://example.com/still.png',
      },
      'kling_v4'
    );

    expect(endpointId).toBe('kling/v4/reference-to-video');
    expect(input).toMatchObject({
      start_image_url: 'https://example.com/still.png',
      image_urls: ['https://example.com/scarlett.png'],
    });
  });

  it('sends a Kling 4 reference-only shot with no sheets to text-to-video', () => {
    const { endpointId, input } = buildMotionRequest(
      { ...referenceOnlyOptions, referenceImages: [] },
      'kling_v4'
    );

    expect(endpointId).toBe('kling/v4/text-to-video');
    expect(input).toMatchObject({ aspect_ratio: '16:9', resolution: '720p' });
  });

  it('refuses a start-frame model asked to render without one', () => {
    expect(() =>
      buildMotionRequest(
        { ...referenceOnlyOptions, referenceOnly: false },
        'grok_imagine_video_1_5'
      )
    ).toThrow(/requires a start frame/);
  });

  it('refuses to silently degrade a failed still into a reference-only clip', () => {
    // Seedance with refs already routes to reference-to-video, whose still is
    // optional — so a missing one must be rejected rather than rendered.
    expect(() =>
      buildMotionRequest(
        { ...referenceOnlyOptions, referenceOnly: false },
        'seedance_v2_5'
      )
    ).toThrow(/outside reference-only mode/);
  });
});
