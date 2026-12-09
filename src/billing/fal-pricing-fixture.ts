/**
 * Test stand-in for the live `model_pricing` map, with realistic prices for
 * the endpoints unit tests exercise. Grok Imagine deliberately carries no
 * unit-count signal so the unknown-estimate (null → floor) path stays
 * covered.
 */
import type { EffectiveFalPricing } from '@/billing/server/fal-pricing-live';
import { micros } from './money';

export const TEST_FAL_PRICING: Record<string, EffectiveFalPricing> = {
  // Image models
  'fal-ai/nano-banana-2': {
    unitPrice: micros(80_000),
    unit: 'images',
    typicalUnitsPerCall: 1.5,
  },
  'google/nano-banana-3': {
    unitPrice: micros(1_000_000),
    unit: 'units',
    typicalUnitsPerCall: 0.06,
  },
  'google/nano-banana-2.1': {
    unitPrice: micros(1_000_000),
    unit: 'units',
    typicalUnitsPerCall: 0.06,
  },
  'google/nano-banana-2-lite': {
    unitPrice: micros(40_000),
    unit: 'images',
    typicalUnitsPerCall: 1,
  },
  'google/nano-banana-lite/edit': {
    unitPrice: micros(40_000),
    unit: 'images',
    typicalUnitsPerCall: 1,
  },
  'openai/gpt-image-2.6/flare/text-to-image': {
    unitPrice: micros(1_000_000),
    unit: 'units',
    typicalUnitsPerCall: 0.22,
  },
  'xai/grok-imagine-image/v2.0/text-to-image': {
    unitPrice: micros(170),
    unit: 'compute seconds',
  },
  'fal-ai/flux-2-max': { unitPrice: micros(70_000), unit: 'megapixels' },
  'fal-ai/krea-2/turbo': { unitPrice: micros(8_000), unit: 'megapixels' },
  'krea/v3/text-to-image': { unitPrice: micros(25_000), unit: 'megapixels' },
  'krea/v3/edit': { unitPrice: micros(25_000), unit: 'megapixels' },
  // Video models
  'fal-ai/kling-video/v3/pro/image-to-video': {
    unitPrice: micros(70_000),
    unit: 'seconds',
  },
  'kling/v4/image-to-video': { unitPrice: micros(157_000), unit: 'seconds' },
  'kling/v4/reference-to-video': {
    unitPrice: micros(157_000),
    unit: 'seconds',
  },
  'kling/v4/text-to-video': { unitPrice: micros(157_000), unit: 'seconds' },
  'fal-ai/kling-video/o3/pro/reference-to-video': {
    unitPrice: micros(140_000),
    unit: 'seconds',
  },
  'minimax/h3-max/image-to-video': {
    unitPrice: micros(25_000),
    unit: 'seconds',
    typicalUnitsPerCall: 8,
  },
  'minimax/h3-max/text-to-video': {
    unitPrice: micros(25_000),
    unit: 'seconds',
    typicalUnitsPerCall: 8,
  },
  'minimax/h3-max/reference-to-video': {
    unitPrice: micros(80_000),
    unit: 'seconds',
  },
  'bytedance/seedance-2.5/image-to-video': {
    unitPrice: micros(14_000),
    unit: 'units',
  },
  // Same unit rate as i2v today; listed so reference-route estimates resolve.
  'bytedance/seedance-2.5/reference-to-video': {
    unitPrice: micros(14_000),
    unit: 'units',
  },
  'bytedance/seedance-2.5/text-to-video': {
    unitPrice: micros(14_000),
    unit: 'units',
  },
  'bytedance/seedance-2.5/flash/image-to-video': {
    unitPrice: micros(14_000),
    unit: 'units',
  },
  'bytedance/seedance-2.5/flash/reference-to-video': {
    unitPrice: micros(14_000),
    unit: 'units',
  },
  'bytedance/seedance-2.5/flash/text-to-video': {
    unitPrice: micros(14_000),
    unit: 'units',
  },
  'bytedance/seedance-2.0/enterprise/v2/image-to-video': {
    unitPrice: micros(14_000),
    unit: 'units',
  },
  'bytedance/seedance-2.0/enterprise/v2/reference-to-video': {
    unitPrice: micros(14_000),
    unit: 'units',
  },
  'bytedance/seedance-2.0/enterprise/v2/text-to-video': {
    unitPrice: micros(14_000),
    unit: 'units',
  },
  'xai/grok-imagine-video/v1.5/image-to-video': {
    unitPrice: micros(50_000),
    unit: 'videos',
    typicalUnitsPerCall: 1,
  },
  // Audio models
  'elevenlabs-music': { unitPrice: micros(150_000), unit: 'minutes' },
  'fal-ai/ace-step-1.5': { unitPrice: micros(500), unit: 'units' },
};
