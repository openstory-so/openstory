import { describe, expect, it } from 'vitest';
import {
  availableResolutions,
  resolutionCeilingNote,
} from './resolution-support';

describe('availableResolutions', () => {
  it('offers only what a video model can render', () => {
    // Seedance 2.0 and 2.5 serve all three; Grok stops at 1080p.
    expect(availableResolutions({ videoModels: ['seedance_v2'] })).toEqual([
      '720p',
      '1080p',
      '4k',
    ]);
    expect(availableResolutions({ videoModels: ['seedance_v2_5'] })).toEqual([
      '720p',
      '1080p',
      '4k',
    ]);
    expect(
      availableResolutions({ videoModels: ['grok_imagine_video_1_5'] })
    ).toEqual(['720p', '1080p']);
    // H3 Max is the Turbo default; fal added 1080P (latent refinement from a
    // native 768P source) alongside 480P/768P.
    expect(availableResolutions({ videoModels: ['minimax_h3_max'] })).toEqual([
      '720p',
      '1080p',
    ]);
  });

  it('offers nothing for a model with a fixed output', () => {
    // Kling v3 Pro's schema has no resolution field at all.
    expect(availableResolutions({ videoModels: ['kling_v3_pro'] })).toEqual([]);
    // Nano Banana 2 Lite is fixed 1K.
    expect(
      availableResolutions({ imageModels: ['nano_banana_2_lite'] })
    ).toEqual([]);
  });

  it('does not offer 4K on an image model that cannot reach it', () => {
    // FLUX.2 stops at 2048 per edge — a 4K pill would promise a size it
    // never returns.
    expect(availableResolutions({ imageModels: ['flux_2_dev'] })).toEqual([
      '720p',
      '1080p',
    ]);
    expect(availableResolutions({ imageModels: ['gpt_image_2'] })).toEqual([
      '720p',
      '1080p',
      '4k',
    ]);
  });

  it('unions the selection — a capped video model keeps 4K stills available', () => {
    expect(
      availableResolutions({
        imageModels: ['gpt_image_2'],
        videoModels: ['grok_imagine_video_1_5'],
      })
    ).toEqual(['720p', '1080p', '4k']);
  });
});

describe('resolutionCeilingNote', () => {
  it('is silent when every model serves the tier', () => {
    expect(
      resolutionCeilingNote('1080p', { videoModels: ['seedance_v2'] })
    ).toBeNull();
  });

  it('names the model that will render below the tier', () => {
    expect(
      resolutionCeilingNote('4k', {
        imageModels: ['gpt_image_2'],
        videoModels: ['grok_imagine_video_1_5'],
      })
    ).toBe('Grok Imagine Video 1.5 renders below 4K');
  });

  it('keeps fixed-size models apart from lower — 1K is not "below 720p"', () => {
    expect(
      resolutionCeilingNote('720p', {
        imageModels: ['nano_banana_2_lite'],
        videoModels: ['seedance_v2'],
      })
    ).toBe('Nano Banana 2 Lite renders at a fixed size');
    expect(
      resolutionCeilingNote('4k', {
        imageModels: ['gpt_image_2', 'nano_banana_2_lite'],
        videoModels: ['grok_imagine_video_1_5'],
      })
    ).toBe(
      'Grok Imagine Video 1.5 renders below 4K · Nano Banana 2 Lite renders at a fixed size'
    );
  });

  it('calls a one-tier model fixed, even when the ask matches that tier', () => {
    // Seedance 2.0 Mini advertises 480p and 720p, which both land in the 720p
    // band — so the tier never moves it. Staying silent because 720p "matches"
    // left the picker showing a lone 720p pill that did nothing.
    expect(
      resolutionCeilingNote('720p', { videoModels: ['seedance_v2_mini'] })
    ).toBe('Seedance 2.0 Mini renders at a fixed size');
    // The screenshot case: a fixed image model plus a one-tier video model
    // leaves nothing to choose, so the caption has to carry the whole row.
    expect(
      resolutionCeilingNote('720p', {
        imageModels: ['nano_banana_2_lite'],
        videoModels: ['seedance_v2_mini'],
      })
    ).toBe('Nano Banana 2 Lite and Seedance 2.0 Mini render at a fixed size');
  });

  // No catalog model currently has a floor above 720p, so the "renders above"
  // branch has no live case to pin (LTX 2.3 Pro, 1080p floor, was retired in #1511).

  it('reads the aspect ratio — a tier can be out of reach at one shape only', () => {
    // Seedream's documented pixel range puts 720p out of reach when square,
    // and 4K within it. Dropping the ratio offers a pill it cannot render.
    expect(
      availableResolutions({ imageModels: ['seedream_v5'], aspectRatio: '1:1' })
    ).toEqual(['1080p', '4k']);
    expect(
      availableResolutions({
        imageModels: ['seedream_v5'],
        aspectRatio: '16:9',
      })
    ).toEqual(['720p', '1080p']);
  });

  it('collapses a long selection rather than wrapping the caption', () => {
    // GPT Image 2 keeps 4K on offer; the other three can't reach it.
    const note = resolutionCeilingNote('4k', {
      imageModels: [
        'gpt_image_2',
        'flux_2_dev',
        'flux_2_flash',
        'flux_2_turbo',
      ],
    });
    expect(note).toMatch(/and 1 more render below 4K/);
  });
});
