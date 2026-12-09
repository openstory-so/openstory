/**
 * Seed Audio 1.5 on BytePlus ModelArk (#1765, #2467) — one call:
 * a text prompt, up to three reference clips (`@Audio1`…), one WAV back.
 *
 * `POST /api/v3/contents/generations` with the Ark key. The speaker stem is
 * downloaded; Scribe finds each line (`take-check.ts`). Seed subtitles are
 * not requested: they run adjacent lines together (#1803).
 *
 * Product limits stay at 3 references, 120 s and a 3,000-character prompt.
 * The account QPS cap is paced by `acquireSeedSpeechToken`. Billing is
 * `usage.duration_ms`, the original length before speech-rate.
 */

import { SEED_AUDIO_MODEL } from '@/cast/seed-voice';
import { acquireSeedSpeechToken } from '@/models/server/byteplus-governor';
import { getSeedSpeechBaseUrl } from '@/models/server/seed-speech-config';
import { bytesToBase64 } from '@/platform/base64';
import { honestDataSize } from '@/motion/server/pad-dialogue-audio';
import { transcribeSpeech } from './elevenlabs-voice';
import { checkParts, type PartsCheck } from './take-check';

export const SEED_AUDIO_MAX_REFERENCES = 3;
export const SEED_AUDIO_MAX_PROMPT_CHARS = 3000;

/** What `cutAudioSection` and `trimmedEndSeconds` expect. */
const SAMPLE_RATE = 44_100;
const QUOTA_RETRIES = 6;

/** A booth, said plainly: Seed is a full-scene model with no speech-only switch. */
export const SEED_BOOTH_PROMPT =
  "Voice-over recording in a silent, treated vocal booth. A single close microphone captures only the speaker's voice. There is nothing else in the recording: no music, no ambience, no room tone, no sound effects, no foley.";

type SeedAudioResult = {
  wav: Uint8Array<ArrayBuffer>;
  /** Seconds billed (`usage.duration_ms`). */
  billedSeconds: number;
};

type SeedAudioTrack = { url?: string; type?: string };

type SeedResponse = {
  message?: string;
  error?: { message?: string; code?: string };
  content?: { audios?: SeedAudioTrack[] };
  usage?: { duration_ms?: number };
};

function referenceDataUrl(bytes: Uint8Array): string {
  const wav =
    bytes.length >= 4 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46;
  const mime = wav ? 'audio/wav' : 'audio/mpeg';
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

function speakerUrl(audios: readonly SeedAudioTrack[]): string | undefined {
  const speaker = audios.find((track) => track.type === 'speaker' && track.url);
  if (speaker?.url) return speaker.url;
  return audios.find((track) => track.url)?.url;
}

async function seedAudio(input: {
  apiKey: string;
  prompt: string;
  /** Reference clips as bytes, `@Audio1` first. */
  references: readonly Uint8Array[];
}): Promise<SeedAudioResult> {
  const body = JSON.stringify({
    model: SEED_AUDIO_MODEL,
    content: [
      { type: 'text', text: input.prompt },
      ...input.references.map((bytes) => ({
        type: 'audio_url',
        audio_url: { url: referenceDataUrl(bytes) },
        role: 'reference_audio',
      })),
    ],
    output_format: 'wav',
    watermark: false,
    audio_config: {
      sample_rate: SAMPLE_RATE,
      speech_rate: 0,
      loudness_rate: 0,
      pitch_rate: 0,
    },
  });
  for (let attempt = 0; ; attempt++) {
    await acquireSeedSpeechToken();
    const res = await fetch(
      `${getSeedSpeechBaseUrl()}/api/v3/contents/generations`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${input.apiKey}`,
          'Content-Type': 'application/json',
        },
        body,
        signal: AbortSignal.timeout(240_000),
      }
    );
    const json: SeedResponse = await res.json<SeedResponse>().catch(() => ({}));
    if (res.status === 429 && attempt < QUOTA_RETRIES) {
      await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)));
      continue;
    }
    const url = speakerUrl(json.content?.audios ?? []);
    if (!res.ok || !url) {
      const detail = json.error?.message ?? json.message ?? 'no audio returned';
      const code = json.error?.code ? ` ${json.error.code}` : '';
      throw new Error(`Seed Audio ${res.status}${code}: ${detail}`);
    }
    const audio = await fetch(url, { signal: AbortSignal.timeout(240_000) });
    if (!audio.ok) {
      throw new Error(`Seed Audio download ${audio.status}`);
    }
    const wav = new Uint8Array(await audio.arrayBuffer());
    honestDataSize(wav);
    const ms = json.usage?.duration_ms;
    return {
      wav,
      billedSeconds: typeof ms === 'number' ? ms / 1000 : 0,
    };
  }
}

export type CheckedTake = SeedAudioResult & {
  /** Seconds Scribe transcribed, for billing. */
  heardSeconds: number;
  check: PartsCheck;
};

/**
 * One Seed take, transcribed, with where each of the parts it was asked to
 * say was spoken, in order.
 */
export async function recordCheckedTake(input: {
  seedKey: string;
  elevenLabsKey: string;
  prompt: string;
  references: readonly Uint8Array[];
  parts: readonly string[];
}): Promise<CheckedTake> {
  const take = await seedAudio({
    apiKey: input.seedKey,
    prompt: input.prompt,
    references: input.references,
  });
  const heard = await transcribeSpeech(
    input.elevenLabsKey,
    take.wav,
    'audio/wav'
  );
  return {
    ...take,
    heardSeconds: heard.seconds,
    check: checkParts(heard.words, input.parts),
  };
}
