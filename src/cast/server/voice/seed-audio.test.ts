import { afterEach, describe, expect, it, vi } from 'vitest';
import { SEED_AUDIO_MODEL } from '@/cast/seed-voice';
import { getSeedSpeechBaseUrl } from '@/models/server/seed-speech-config';

vi.mock('@/models/server/byteplus-governor', () => ({
  acquireSeedSpeechToken: async () => {},
}));

vi.mock('./elevenlabs-voice', () => ({
  transcribeSpeech: async () => ({ seconds: 1.2, words: [] }),
}));

const { recordCheckedTake } = await import('./seed-audio');

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('recordCheckedTake', () => {
  it('posts Seed Audio 1.5 on Ark and bills usage.duration_ms', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        if (calls.length === 1) {
          return new Response(
            JSON.stringify({
              content: {
                audios: [
                  { type: 'bgm', url: 'https://cdn.example/bgm.wav' },
                  { type: 'speaker', url: 'https://cdn.example/speaker.wav' },
                ],
              },
              usage: { duration_ms: 2500 },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(Uint8Array.from([9, 8, 7]), { status: 200 });
      })
    );

    const take = await recordCheckedTake({
      seedKey: 'ark-key',
      elevenLabsKey: 'el-key',
      prompt: 'Hello @Audio1',
      references: [Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1])],
      parts: ['Hello'],
    });

    expect(calls[0]?.url).toBe(
      `${getSeedSpeechBaseUrl()}/api/v3/contents/generations`
    );
    expect(calls[1]?.url).toBe('https://cdn.example/speaker.wav');
    const headers = new Headers(calls[0]?.init?.headers);
    expect(headers.get('Authorization')).toBe('Bearer ark-key');
    expect(headers.has('X-Api-Key')).toBe(false);
    const raw = calls[0]?.init?.body;
    if (typeof raw !== 'string') throw new Error('expected a string body');
    const body = JSON.parse(raw);
    expect(body.model).toBe(SEED_AUDIO_MODEL);
    expect(body.watermark).toBe(false);
    expect(body.output_format).toBe('wav');
    expect(body.content[1]).toMatchObject({
      type: 'audio_url',
      role: 'reference_audio',
    });
    expect(body.content[1].audio_url.url).toMatch(/^data:audio\/wav;base64,/);
    expect(take.billedSeconds).toBe(2.5);
    expect(take.heardSeconds).toBe(1.2);
    expect([...take.wav]).toEqual([9, 8, 7]);
  });

  it('labels MP3 reference clips audio/mp3 and refuses other formats', async () => {
    const bodies: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (typeof init?.body === 'string') {
          bodies.push(init.body);
          return new Response(
            JSON.stringify({
              content: {
                audios: [{ type: 'speaker', url: 'https://cdn.example/s.wav' }],
              },
              usage: { duration_ms: 1000 },
            }),
            { status: 200 }
          );
        }
        return new Response(Uint8Array.from([1]), { status: 200 });
      })
    );
    const take = (references: Uint8Array[]) =>
      recordCheckedTake({
        seedKey: 'ark-key',
        elevenLabsKey: 'el-key',
        prompt: 'Hello @Audio1 @Audio2',
        references,
        parts: ['Hello'],
      });

    await take([
      Uint8Array.from([0x49, 0x44, 0x33, 4]),
      Uint8Array.from([0xff, 0xfb, 0x90, 0]),
    ]);
    const content = JSON.parse(bodies[0] ?? '{}').content;
    expect(content[1].audio_url.url).toMatch(/^data:audio\/mp3;base64,/);
    expect(content[2].audio_url.url).toMatch(/^data:audio\/mp3;base64,/);

    await expect(
      take([Uint8Array.from([0x4f, 0x67, 0x67, 0x53])])
    ).rejects.toThrow('neither WAV nor MP3');
    expect(bodies).toHaveLength(1);
  });
});
