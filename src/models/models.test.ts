import { describe, expect, it } from 'vitest';
import {
  DEFAULT_IMAGE_MODEL,
  DEFAULT_VIDEO_MODEL,
  IMAGE_MODELS,
  IMAGE_TO_VIDEO_MODELS,
  MOTION_REFERENCE_ENDPOINTS,
  capReferenceImages,
  getEditEndpoint,
  getMotionReferenceEndpoint,
  isNativeBytePlusVideoModel,
  isOfferedVideoModel,
  isValidImageToVideoModel,
  isValidTextToImageModel,
  referenceOnlyMotionModels,
  safeImageToVideoModel,
  safeTextToImageModel,
  supportsDraftMode,
  supportsReferenceImages,
  supportsReferenceOnlyMotion,
  videoModelSupportsAudio,
  videoModelSupportsInClipMultiShot,
} from './models';
import { MOTION_TRANSFORMS } from '@/motion/server/endpoint-map';
import { typedEntries } from '@/platform/typed-object';

describe('turbo image models (#1390)', () => {
  it('exposes Nano Banana 2 Lite, FLUX.2 Flash, and FLUX.2 Turbo in the picker', () => {
    expect('hidden' in IMAGE_MODELS.nano_banana_2_lite).toBe(false);
    expect('hidden' in IMAGE_MODELS.flux_2_flash).toBe(false);
    expect('hidden' in IMAGE_MODELS.flux_2_turbo).toBe(false);
    // Preview-only: no edit endpoint, stays off the picker.
    expect('hidden' in IMAGE_MODELS.krea_2_turbo).toBe(true);
  });

  it('routes every turbo picker model through an edit endpoint that takes refs', () => {
    expect(supportsReferenceImages('nano_banana_2_lite')).toBe(true);
    expect(getEditEndpoint('nano_banana_2_lite')).toBe(
      'google/nano-banana-lite/edit'
    );
    expect(supportsReferenceImages('flux_2_flash')).toBe(true);
    expect(getEditEndpoint('flux_2_flash')).toBe('fal-ai/flux-2/flash/edit');
    expect(supportsReferenceImages('flux_2_turbo')).toBe(true);
    expect(getEditEndpoint('flux_2_turbo')).toBe('fal-ai/flux-2/turbo/edit');
    expect(supportsReferenceImages('krea_2_turbo')).toBe(false);
  });

  it('caps Flash/Turbo refs at 4 and leaves Lite uncapped', () => {
    const many = Array.from({ length: 8 }, (_, i) => i);
    expect(capReferenceImages('flux_2_flash', many)).toHaveLength(4);
    expect(capReferenceImages('flux_2_turbo', many)).toHaveLength(4);
    expect(capReferenceImages('nano_banana_2_lite', many)).toHaveLength(8);
  });
});

describe('Seedance catalog split', () => {
  it('sends 2.5 to 2.5 and 2.0 to 2.0 enterprise', () => {
    expect(IMAGE_TO_VIDEO_MODELS.seedance_v2_5.id).toBe(
      'bytedance/seedance-2.5/image-to-video'
    );
    expect(MOTION_REFERENCE_ENDPOINTS.seedance_v2_5?.endpointId).toBe(
      'bytedance/seedance-2.5/reference-to-video'
    );
    expect(IMAGE_TO_VIDEO_MODELS.seedance_v2.id).toBe(
      'bytedance/seedance-2.0/enterprise/v2/image-to-video'
    );
    expect(MOTION_REFERENCE_ENDPOINTS.seedance_v2?.endpointId).toBe(
      'bytedance/seedance-2.0/enterprise/v2/reference-to-video'
    );
    expect(MOTION_REFERENCE_ENDPOINTS.minimax_h3_max?.endpointId).toBe(
      'minimax/h3-max/reference-to-video'
    );
    expect(MOTION_REFERENCE_ENDPOINTS.minimax_h3_max?.imageField).toBe(
      'reference_image_urls'
    );
    expect(MOTION_REFERENCE_ENDPOINTS.kling_v3_pro?.endpointId).toBe(
      'fal-ai/kling-video/o3/pro/reference-to-video'
    );
    expect(MOTION_REFERENCE_ENDPOINTS.kling_v3_pro?.maxImages).toBe(4);
    expect(IMAGE_TO_VIDEO_MODELS.kling_v3_pro.name).toBe('Kling 3.0 Omni');
    for (const config of Object.values(MOTION_REFERENCE_ENDPOINTS)) {
      expect(MOTION_TRANSFORMS).toHaveProperty(config.endpointId);
    }
    expect(isNativeBytePlusVideoModel('seedance_v2_5')).toBe(true);
    expect(isNativeBytePlusVideoModel('seedance_v2')).toBe(true);
    expect(isNativeBytePlusVideoModel('seedance_v2_mini')).toBe(true);
    expect(IMAGE_TO_VIDEO_MODELS.seedance_v2_5_flash.id).toBe(
      'bytedance/seedance-2.5/flash/image-to-video'
    );
    expect(IMAGE_TO_VIDEO_MODELS.seedance_v2_5_flash.byteplusId).toBe(
      'dreamina-seedance-2-5-flash-261115'
    );
    expect(supportsDraftMode('seedance_v2_5_flash')).toBe(false);
    expect(isOfferedVideoModel('seedance_v2_5_flash')).toBe(false);
    expect(isOfferedVideoModel('seedance_v2_5_flash', { byteplus: true })).toBe(
      true
    );
    // fal enterprise 2.0 takes photoreal faces, so 2.0 is offered everywhere;
    // Mini has no enterprise endpoint and is BytePlus-only like 2.5.
    expect(isOfferedVideoModel('seedance_v2_mini')).toBe(false);
    expect(isOfferedVideoModel('seedance_v2_mini', { byteplus: true })).toBe(
      true
    );
    expect(DEFAULT_VIDEO_MODEL).toBe('seedance_v2');
    expect(isOfferedVideoModel('seedance_v2_5')).toBe(false);
    expect(isOfferedVideoModel('seedance_v2_5', { byteplus: true })).toBe(true);
    expect(isOfferedVideoModel('seedance_v2')).toBe(true);
  });
});

describe('videoModelSupportsAudio', () => {
  it('returns true for audio-capable video models', () => {
    expect(videoModelSupportsAudio('seedance_v2')).toBe(true);
    expect(videoModelSupportsAudio('seedance_v2_5')).toBe(true);
    expect(videoModelSupportsAudio('kling_v3_pro')).toBe(true);
    expect(videoModelSupportsAudio('kling_v4')).toBe(true);
    expect(videoModelSupportsAudio('minimax_h3_max')).toBe(true);
    expect(videoModelSupportsAudio('grok_imagine_video_1_5')).toBe(true);
    expect(videoModelSupportsAudio('gemini_omni_flash')).toBe(true);
  });
});

describe('videoModelSupportsInClipMultiShot', () => {
  it('is true for Seedance, H3 Max, Kling, and Omni Flash', () => {
    expect(videoModelSupportsInClipMultiShot('seedance_v2')).toBe(true);
    expect(videoModelSupportsInClipMultiShot('seedance_v2_5')).toBe(true);
    expect(videoModelSupportsInClipMultiShot('seedance_v2_mini')).toBe(true);
    expect(videoModelSupportsInClipMultiShot('minimax_h3_max')).toBe(true);
    expect(videoModelSupportsInClipMultiShot('kling_v3_pro')).toBe(true);
    expect(videoModelSupportsInClipMultiShot('gemini_omni_flash')).toBe(true);
  });

  it('is false for Grok Imagine (one take per clip)', () => {
    expect(videoModelSupportsInClipMultiShot('grok_imagine_video_1_5')).toBe(
      false
    );
  });
});

describe('Model Validation', () => {
  describe('isValidTextToImageModel', () => {
    it('returns true for valid model keys', () => {
      expect(isValidTextToImageModel('nano_banana_2')).toBe(true);
      expect(isValidTextToImageModel('nano_banana_pro')).toBe(true);
      expect(isValidTextToImageModel('flux_2_dev')).toBe(true);
    });

    it('returns false for invalid model keys', () => {
      expect(isValidTextToImageModel('invalid_model')).toBe(false);
      expect(isValidTextToImageModel('flux_pro_invalid')).toBe(false);
      expect(isValidTextToImageModel('')).toBe(false);
    });

    it('returns false for null/undefined', () => {
      expect(isValidTextToImageModel(null)).toBe(false);
      expect(isValidTextToImageModel(undefined)).toBe(false);
    });
  });

  describe('isValidImageToVideoModel', () => {
    it('returns true for valid model keys', () => {
      expect(isValidImageToVideoModel('kling_v3_pro')).toBe(true);
      expect(isValidImageToVideoModel('minimax_h3_max')).toBe(true);
      expect(isValidImageToVideoModel('seedance_v2')).toBe(true);
      expect(isValidImageToVideoModel('seedance_v2_5')).toBe(true);
    });

    it('returns false for invalid model keys', () => {
      expect(isValidImageToVideoModel('invalid_model')).toBe(false);
      expect(isValidImageToVideoModel('wan_invalid')).toBe(false);
      expect(isValidImageToVideoModel('')).toBe(false);
    });

    it('returns false for null/undefined', () => {
      expect(isValidImageToVideoModel(null)).toBe(false);
      expect(isValidImageToVideoModel(undefined)).toBe(false);
    });
  });

  describe('safeTextToImageModel', () => {
    it('returns the model key when valid', () => {
      expect(safeTextToImageModel('nano_banana_2')).toBe('nano_banana_2');
      expect(safeTextToImageModel('nano_banana_pro')).toBe('nano_banana_pro');
    });

    it('returns default when invalid', () => {
      expect(safeTextToImageModel('invalid_model')).toBe(DEFAULT_IMAGE_MODEL);
      expect(safeTextToImageModel('')).toBe(DEFAULT_IMAGE_MODEL);
      expect(safeTextToImageModel(null)).toBe(DEFAULT_IMAGE_MODEL);
      expect(safeTextToImageModel(undefined)).toBe(DEFAULT_IMAGE_MODEL);
    });

    it('uses custom fallback when provided', () => {
      const customFallback = 'flux_2_dev';
      expect(safeTextToImageModel('invalid_model', customFallback)).toBe(
        customFallback
      );
    });

    it('validates all IMAGE_MODELS keys', () => {
      for (const key of Object.keys(IMAGE_MODELS)) {
        expect(safeTextToImageModel(key) as string).toBe(key);
      }
    });
  });

  describe('safeImageToVideoModel', () => {
    it('returns the model key when valid', () => {
      expect(safeImageToVideoModel('kling_v3_pro')).toBe('kling_v3_pro');
      expect(safeImageToVideoModel('minimax_h3_max')).toBe('minimax_h3_max');
    });

    it('returns default when invalid', () => {
      expect(safeImageToVideoModel('invalid_model')).toBe(DEFAULT_VIDEO_MODEL);
      expect(safeImageToVideoModel('')).toBe(DEFAULT_VIDEO_MODEL);
      expect(safeImageToVideoModel(null)).toBe(DEFAULT_VIDEO_MODEL);
      expect(safeImageToVideoModel(undefined)).toBe(DEFAULT_VIDEO_MODEL);
    });

    it('uses custom fallback when provided', () => {
      const customFallback = 'kling_v3_pro';
      expect(safeImageToVideoModel('invalid_model', customFallback)).toBe(
        customFallback
      );
    });

    it('validates all IMAGE_TO_VIDEO_MODELS keys', () => {
      for (const key of Object.keys(IMAGE_TO_VIDEO_MODELS)) {
        expect(safeImageToVideoModel(key) as string).toBe(key);
      }
    });
  });

  describe('Type Guards', () => {
    it('isValidTextToImageModel acts as a type guard', () => {
      const maybeModel: string = 'nano_banana_2';
      if (isValidTextToImageModel(maybeModel)) {
        // TypeScript should infer maybeModel as TextToImageModel here
        const model = maybeModel;
        expect(IMAGE_MODELS[model]).toBeDefined();
      }
    });

    it('isValidImageToVideoModel acts as a type guard', () => {
      const maybeModel: string = 'kling_v3_pro';
      if (isValidImageToVideoModel(maybeModel)) {
        // TypeScript should infer maybeModel as ImageToVideoModel here
        const model = maybeModel;
        expect(IMAGE_TO_VIDEO_MODELS[model]).toBeDefined();
      }
    });
  });
});

describe('supportsReferenceOnlyMotion', () => {
  it('is exactly the set of models with a reference-to-video endpoint', () => {
    for (const [model] of typedEntries(IMAGE_TO_VIDEO_MODELS)) {
      expect(supportsReferenceOnlyMotion(model)).toBe(
        getMotionReferenceEndpoint(model) !== null
      );
    }
  });

  it('excludes models whose only route needs a start frame', () => {
    // Grok's fal route rides image-to-video, which requires `image_url` — a
    // reference-only shot has nowhere to go there. Kling qualifies via O3.
    expect(supportsReferenceOnlyMotion('grok_imagine_video_1_5')).toBe(false);
  });

  it('includes both Seedance tiers, H3 Max, Omni Flash, Kling O3 and Kling 4', () => {
    expect(supportsReferenceOnlyMotion('seedance_v2')).toBe(true);
    expect(supportsReferenceOnlyMotion('seedance_v2_5')).toBe(true);
    // H3 Max's reference-to-video route requires only `prompt` — no still.
    expect(supportsReferenceOnlyMotion('minimax_h3_max')).toBe(true);
    // Omni Flash qualifies on its fal reference-to-video route, so it needs no
    // Google key — unlike Grok, which is reference-only ONLY on the native via.
    expect(supportsReferenceOnlyMotion('gemini_omni_flash')).toBe(true);
    // Kling v3 Pro's start-frame shots stay on i2v; refs and reference-only
    // route to Kling O3 Pro, whose start frame is optional.
    expect(supportsReferenceOnlyMotion('kling_v3_pro')).toBe(true);
    // Kling 4.0's references and reference-only shots go to its own
    // reference-to-video sibling.
    expect(supportsReferenceOnlyMotion('kling_v4')).toBe(true);
    expect(referenceOnlyMotionModels().sort()).toEqual([
      'gemini_omni_flash',
      'kling_v3_pro',
      'kling_v4',
      'minimax_h3_max',
      'seedance_v2',
      'seedance_v2_5',
      'seedance_v2_5_flash',
      'seedance_v2_mini',
    ]);
  });
});
