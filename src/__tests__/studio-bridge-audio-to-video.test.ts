/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Audio-to-Video Tests (kanban t_be4b265c)

   "Make a shot for this sound" (Segments). Covers:
   - VideoCapability includes 'audio-to-video' (types.ts)
   - ltx-direct manifest: /v1/audio-to-video request body, max-length
     rejection, billing on input-audio seconds
   - fal-ltx-fast-a2v (dedicated): LTX 2.5 Fast, lightricks/ltx-2.5/audio-to-video/fast, 2-20 s
   - fal-ltx-pro-a2v (dedicated): LTX 2.5 Pro, lightricks/ltx-2.5/audio-to-video/pro, 2-10 s
   - seedance-a2v: Seedance 2.5, bytedance/seedance-2.5/reference-to-video
   - registry: audio-to-video is discoverable for all a2v providers

   NO live API calls — request/response shapes are asserted directly
   against the manifests' pure transformer functions.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { ltxDirectManifest } from '@/lib/studio-bridge/manifests/ltx-direct';
import { falLtxFastA2vManifest } from '@/lib/studio-bridge/manifests/fal-ltx-fast-a2v';
import { falLtxProA2vManifest } from '@/lib/studio-bridge/manifests/fal-ltx-pro-a2v';
import { falSeedanceA2vManifest } from '@/lib/studio-bridge/manifests/fal-seedance-a2v';
import { FAL_SEEDANCE_2_5_MANIFEST } from '@/lib/studio-bridge/manifests/fal-seedance-2.5';
import { getProvidersForCapability } from '@/lib/studio-bridge/registry';
import type { VideoGenerationRequest, GenerationResult } from '@/lib/studio-bridge/types';

// ─── Fixtures ───

const AUDIO_DATA_URI = 'data:audio/mpeg;base64,SUQzAwAAAAAAFlRTU0UAAAA=';

const AUDIO_TO_VIDEO_REQ: VideoGenerationRequest = {
    type: 'video',
    capability: 'audio-to-video',
    prompt: 'A woman whispering to the microphone',
    audio: AUDIO_DATA_URI,
    audioDurationSec: 8,
};

const AUDIO_TO_VIDEO_WITH_IMAGE_REQ: VideoGenerationRequest = {
    type: 'video',
    capability: 'audio-to-video',
    prompt: '',
    firstFrame: 'https://cdn.example.com/first-frame.png',
    audioUrl: 'https://cdn.example.com/clip.mp3',
    audioDurationSec: 6,
};

const TOO_LONG_AUDIO_REQ: VideoGenerationRequest = {
    type: 'video',
    capability: 'audio-to-video',
    prompt: 'A cat plays piano',
    audio: AUDIO_DATA_URI,
    audioDurationSec: 25, // over every tier's max
};

// ─── ltx-direct — audio-to-video ───

describe('Studio Bridge — ltx-direct audio-to-video', () => {
    it('declares audio-to-video in capabilities', () => {
        expect(ltxDirectManifest.capabilities).toContain('audio-to-video');
    });

    it('is discoverable via the registry for audio-to-video', () => {
        const providers = getProvidersForCapability('audio-to-video');
        expect(providers.map(p => p.id)).toContain('ltx-direct');
    });

    it('transforms an audio-to-video request to /v2/audio-to-video with audio_uri (updated 2026-10-17, t_4670ef5c: V1 shut off 2026-10-26, ltx-direct manifest migrated to V2 async submit→poll for every capability incl. audio-to-video)', () => {
        const transformed = ltxDirectManifest.requestTransformer(AUDIO_TO_VIDEO_REQ);

        expect(transformed.url).toBe('https://api.ltx.io/v2/audio-to-video');
        expect(transformed.method).toBe('POST');
        expect(transformed.body.audio_uri).toBe(AUDIO_DATA_URI);
        expect(transformed.body.prompt).toBe('A woman whispering to the microphone');
        // No `duration` field — output length is set by the audio (per docs).
        expect(transformed.body.duration).toBeUndefined();
        expect(transformed.body.generate_audio).toBeUndefined();
    });

    it('includes image_uri and allows an empty prompt when a first frame is supplied', () => {
        const transformed = ltxDirectManifest.requestTransformer(AUDIO_TO_VIDEO_WITH_IMAGE_REQ);

        expect(transformed.url).toBe('https://api.ltx.io/v2/audio-to-video');
        expect(transformed.body.audio_uri).toBe('https://cdn.example.com/clip.mp3');
        expect(transformed.body.image_uri).toBe('https://cdn.example.com/first-frame.png');
        expect(transformed.body.prompt).toBe('');
    });

    it('throws when neither audio nor audioUrl is present', () => {
        const badReq: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'test',
        };
        expect(() => ltxDirectManifest.requestTransformer(badReq)).toThrow(/requires an audio clip/);
    });

    it('throws when neither prompt nor first-frame image is present', () => {
        const badReq: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: '',
            audio: AUDIO_DATA_URI,
        };
        expect(() => ltxDirectManifest.requestTransformer(badReq)).toThrow(/requires either a prompt or a first-frame image/);
    });

    it('rejects audio over the model/resolution max length with a clear, actionable message', () => {
        expect(() => ltxDirectManifest.requestTransformer(TOO_LONG_AUDIO_REQ)).toThrow(
            /makes at most \d+s from a sound.*split the segment/,
        );
    });

    it('allows exactly the max length (pro: 10s @1080p default)', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'test',
            audio: AUDIO_DATA_URI,
            audioDurationSec: 10, // == pro's 10s cap
        };
        expect(() => ltxDirectManifest.requestTransformer(req)).not.toThrow();
    });

    it('fast tier at 720p/1080p allows up to 20s', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'test',
            audio: AUDIO_DATA_URI,
            audioDurationSec: 18,
            providerOptions: { tier: 'fast' },
            resolution: '1080p',
        };
        expect(() => ltxDirectManifest.requestTransformer(req)).not.toThrow();
    });

    it('fast tier at 4K caps at 10s, not 20s', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'test',
            audio: AUDIO_DATA_URI,
            audioDurationSec: 15,
            providerOptions: { tier: 'fast' },
            resolution: '4k',
        };
        expect(() => ltxDirectManifest.requestTransformer(req)).toThrow(/makes at most 10s/);
    });

    it('bills on input-audio seconds, not a fixed output duration (updated 2026-10-17, t_4670ef5c: responseTransformer now receives the V2 poll result object directly, not a raw content-type-sniffed Response)', async () => {
        const mockResult = { video_url: 'https://cdn.ltx.io/output/a2v-123.mp4' };

        const result: GenerationResult = await (ltxDirectManifest.responseTransformer(
            mockResult, AUDIO_TO_VIDEO_REQ,
        ) as unknown as Promise<GenerationResult>);

        expect(result.outputUrl).toBe('https://cdn.ltx.io/output/a2v-123.mp4');
        expect(result.capability).toBe('audio-to-video');
        expect(result.cost).toBe(8 * 0.17); // 8s audio × $0.17 (ltx-2-5-pro @1080p default)
        expect(result.metadata?.durationSec).toBe(8);
    });

    it('cost estimator uses audioDurationSec for audio-to-video', () => {
        const estimate = ltxDirectManifest.costEstimator(AUDIO_TO_VIDEO_REQ);
        expect(estimate.min).toBeCloseTo(8 * 0.17);
        expect(estimate.max).toBeCloseTo(8 * 0.17);
    });
});

// ─── fal-ltx-fast-a2v — LTX 2.5 Fast audio-to-video (dedicated) ───

describe('Studio Bridge — fal-ltx-fast-a2v audio-to-video', () => {
    it('declares audio-to-video in capabilities', () => {
        expect(falLtxFastA2vManifest.capabilities).toContain('audio-to-video');
    });

    it('is discoverable via the registry for audio-to-video', () => {
        const providers = getProvidersForCapability('audio-to-video');
        expect(providers.map(p => p.id)).toContain('fal-ltx-fast-a2v');
    });

    it('transforms an audio-to-video request to the fal queue fast endpoint', () => {
        const transformed = falLtxFastA2vManifest.requestTransformer(AUDIO_TO_VIDEO_REQ);

        expect(transformed.url).toBe('https://queue.fal.run/lightricks/ltx-2.5/audio-to-video/fast');
        expect(transformed.body.audio_url).toBe(AUDIO_DATA_URI);
        expect(transformed.body.prompt).toBe('A woman whispering to the microphone');
        // No duration/resolution/generate_audio on this endpoint.
        expect(transformed.body.duration).toBeUndefined();
        expect(transformed.body.resolution).toBeUndefined();
        expect(transformed.body.generate_audio).toBeUndefined();
        expect(transformed.body.__falEndpoint).toBe('lightricks/ltx-2.5/audio-to-video/fast');
    });

    it('includes image_url when a first frame is supplied', () => {
        const transformed = falLtxFastA2vManifest.requestTransformer(AUDIO_TO_VIDEO_WITH_IMAGE_REQ);
        expect(transformed.body.audio_url).toBe('https://cdn.example.com/clip.mp3');
        expect(transformed.body.image_url).toBe('https://cdn.example.com/first-frame.png');
    });

    it('sets aspect_ratio when provided', () => {
        const req: VideoGenerationRequest = {
            ...AUDIO_TO_VIDEO_REQ,
            aspectRatio: '16:9',
        };
        const transformed = falLtxFastA2vManifest.requestTransformer(req);
        expect(transformed.body.aspect_ratio).toBe('16:9');
    });

    it('throws when neither audio nor audioUrl nor audioBase64 is present', () => {
        const badReq: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'test',
        };
        expect(() => falLtxFastA2vManifest.requestTransformer(badReq)).toThrow(/requires an audio clip/);
    });

    it('rejects audio under 2s with a loud, provider-named error', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'test',
            audio: AUDIO_DATA_URI,
            audioDurationSec: 1.5,
        };
        expect(() => falLtxFastA2vManifest.requestTransformer(req)).toThrow(
            /LTX 2.5 Fast makes video from 2-20 s of sound.*1\.5s/,
        );
    });

    it('rejects audio over 20s with actionable split-the-segment message', () => {
        expect(() => falLtxFastA2vManifest.requestTransformer(TOO_LONG_AUDIO_REQ)).toThrow(
            /LTX 2\.5 Fast makes video from 2-20 s of sound/,
        );
    });

    it('allows exactly 20s (the max for Fast tier)', () => {
        const req: VideoGenerationRequest = {
            ...AUDIO_TO_VIDEO_REQ,
            audioDurationSec: 20,
        };
        expect(() => falLtxFastA2vManifest.requestTransformer(req)).not.toThrow();
    });

    it('allows exactly 2s (the min for both tiers)', () => {
        const req: VideoGenerationRequest = {
            ...AUDIO_TO_VIDEO_REQ,
            audioDurationSec: 2,
        };
        expect(() => falLtxFastA2vManifest.requestTransformer(req)).not.toThrow();
    });

    it('duration comes from audioDurationSec alone (no take length on the request any more)', () => {
        const req: VideoGenerationRequest = {
            ...AUDIO_TO_VIDEO_REQ,
            audioDurationSec: 12, // the slice IS the shot's length (owner v1.98)
        };
        // Should NOT throw — the duration guard uses the audio clip's own length
        const transformed = falLtxFastA2vManifest.requestTransformer(req);
        expect(transformed.body.audio_url).toBe(AUDIO_DATA_URI);
    });

    it('bills on input-audio seconds in the response transformer (Fast @1080p = $0.13/s)', () => {
        const mockResult = { video: { url: 'https://v3b.fal.media/files/out.mp4', width: 1920, height: 1080 } };
        const result = falLtxFastA2vManifest.responseTransformer(mockResult, AUDIO_TO_VIDEO_REQ);

        expect(result.outputUrl).toBe('https://v3b.fal.media/files/out.mp4');
        expect(result.capability).toBe('audio-to-video');
        expect(result.provider).toBe('fal-ltx-fast-a2v');
        expect(result.cost).toBeCloseTo(8 * 0.13); // 8s × $0.13/s
        expect(result.metadata?.billedOn).toBe('input-audio-seconds');
    });

    it('cost estimator uses audioDurationSec at the Fast rate', () => {
        const estimate = falLtxFastA2vManifest.costEstimator(AUDIO_TO_VIDEO_REQ);
        expect(estimate.min).toBeCloseTo(8 * 0.13);
    });

    it('does NOT send generate_audio on the wire', () => {
        const transformed = falLtxFastA2vManifest.requestTransformer(AUDIO_TO_VIDEO_REQ);
        expect(transformed.body.generate_audio).toBeUndefined();
    });
});

// ─── fal-ltx-pro-a2v — LTX 2.5 Pro audio-to-video (dedicated) ───

describe('Studio Bridge — fal-ltx-pro-a2v audio-to-video', () => {
    it('declares audio-to-video in capabilities', () => {
        expect(falLtxProA2vManifest.capabilities).toContain('audio-to-video');
    });

    it('is discoverable via the registry for audio-to-video', () => {
        const providers = getProvidersForCapability('audio-to-video');
        expect(providers.map(p => p.id)).toContain('fal-ltx-pro-a2v');
    });

    it('transforms an audio-to-video request to the fal queue pro endpoint', () => {
        const transformed = falLtxProA2vManifest.requestTransformer(AUDIO_TO_VIDEO_REQ);

        expect(transformed.url).toBe('https://queue.fal.run/lightricks/ltx-2.5/audio-to-video/pro');
        expect(transformed.body.audio_url).toBe(AUDIO_DATA_URI);
        expect(transformed.body.prompt).toBe('A woman whispering to the microphone');
        expect(transformed.body.duration).toBeUndefined();
        expect(transformed.body.resolution).toBeUndefined();
        expect(transformed.body.__falEndpoint).toBe('lightricks/ltx-2.5/audio-to-video/pro');
    });

    it('includes image_url when a first frame is supplied', () => {
        const transformed = falLtxProA2vManifest.requestTransformer(AUDIO_TO_VIDEO_WITH_IMAGE_REQ);
        expect(transformed.body.audio_url).toBe('https://cdn.example.com/clip.mp3');
        expect(transformed.body.image_url).toBe('https://cdn.example.com/first-frame.png');
    });

    it('rejects audio over 10s (Pro cap) with actionable message suggesting Fast tier', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'test',
            audio: AUDIO_DATA_URI,
            audioDurationSec: 12,
        };
        expect(() => falLtxProA2vManifest.requestTransformer(req)).toThrow(
            /LTX 2\.5 Pro makes video from 2-10 s of sound.*12\.0s/,
        );
        // The error should suggest switching to Fast tier (2-20 s)
        expect(() => falLtxProA2vManifest.requestTransformer(req)).toThrow(/LTX 2\.5 Fast/);
    });

    it('rejects audio under 2s on Pro tier', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'test',
            audio: AUDIO_DATA_URI,
            audioDurationSec: 1,
        };
        expect(() => falLtxProA2vManifest.requestTransformer(req)).toThrow(
            /LTX 2\.5 Pro makes video from 2-10 s of sound/,
        );
    });

    it('allows exactly 10s (the max for Pro tier)', () => {
        const req: VideoGenerationRequest = {
            ...AUDIO_TO_VIDEO_REQ,
            audioDurationSec: 10,
        };
        expect(() => falLtxProA2vManifest.requestTransformer(req)).not.toThrow();
    });

    it('bills on input-audio seconds (Pro @1080p = $0.17/s)', () => {
        const mockResult = { video: { url: 'https://v3b.fal.media/files/out.mp4', width: 1920, height: 1080 } };
        const result = falLtxProA2vManifest.responseTransformer(mockResult, AUDIO_TO_VIDEO_REQ);

        expect(result.outputUrl).toBe('https://v3b.fal.media/files/out.mp4');
        expect(result.capability).toBe('audio-to-video');
        expect(result.provider).toBe('fal-ltx-pro-a2v');
        expect(result.cost).toBeCloseTo(8 * 0.17);
        expect(result.metadata?.billedOn).toBe('input-audio-seconds');
    });

    it('cost estimator uses audioDurationSec at Pro rate ($0.17/s)', () => {
        const estimate = falLtxProA2vManifest.costEstimator(AUDIO_TO_VIDEO_REQ);
        expect(estimate.min).toBeCloseTo(8 * 0.17);
    });
});

// ─── fal-seedance-a2v — Seedance 2.5 audio-to-video (owner pick 2026-10-19) ───

describe('Studio Bridge — fal-seedance-a2v audio-to-video', () => {
    it('declares audio-to-video in capabilities', () => {
        expect(falSeedanceA2vManifest.capabilities).toContain('audio-to-video');
    });

    it('is discoverable via the registry for audio-to-video', () => {
        const providers = getProvidersForCapability('audio-to-video');
        const ids = providers.map((p) => p.id);
        expect(ids).toContain('fal-seedance-a2v');
        expect(ids).toContain('fal-ltx-fast-a2v'); // LTX 2.5 Fast a2v — dedicated manifest (t_fd04a56b)
        expect(ids).toContain('fal-ltx-pro-a2v');  // LTX 2.5 Pro a2v — dedicated manifest (t_fd04a56b)
    });

    it('transforms an audio-to-video request to the fal reference-to-video endpoint with audio_urls + [Audio1] directive', () => {
        const transformed = falSeedanceA2vManifest.requestTransformer(AUDIO_TO_VIDEO_REQ);
        expect(transformed.url).toBe('https://queue.fal.run/bytedance/seedance-2.5/reference-to-video');
        const body = transformed.body as Record<string, unknown>;
        expect(body.audio_urls).toEqual([AUDIO_DATA_URI]);
        expect(body.image_urls).toBeUndefined(); // no wire → audio-only, no fake image
        expect(String(body.prompt)).toContain('[Audio1]');
        expect(body.generate_audio).toBe(false); // film audio = the mix track
        expect(body.duration).toBe('8');
        expect(body.resolution).toBe('480p'); // owner pick: 480p default
        expect(body.__falEndpoint).toBe('bytedance/seedance-2.5/reference-to-video');
    });

    it('includes image_urls and the [Image1] directive when a first frame is supplied', () => {
        const transformed = falSeedanceA2vManifest.requestTransformer(AUDIO_TO_VIDEO_WITH_IMAGE_REQ);
        const body = transformed.body as Record<string, unknown>;
        expect(body.image_urls).toEqual(['https://cdn.example.com/first-frame.png']);
        expect(body.audio_urls).toEqual(['https://cdn.example.com/clip.mp3']);
        expect(String(body.prompt)).toContain('[Image1]');
        expect(String(body.prompt)).toContain('[Audio1]');
        expect(body.duration).toBe('6');
    });

    it('honors a 720p Properties pick over the 480p default', () => {
        const req: VideoGenerationRequest = { ...AUDIO_TO_VIDEO_REQ, resolution: '720p' };
        const body = falSeedanceA2vManifest.requestTransformer(req).body as Record<string, unknown>;
        expect(body.resolution).toBe('720p');
    });

    it('clamps duration to fal wire range 4–30s', () => {
        const short = { ...AUDIO_TO_VIDEO_REQ, audioDurationSec: 2 } as VideoGenerationRequest;
        expect((falSeedanceA2vManifest.requestTransformer(short).body as Record<string, unknown>).duration).toBe('4');
        const long = { ...AUDIO_TO_VIDEO_REQ, audioDurationSec: 40 } as VideoGenerationRequest;
        // Out of fal's 1.8–30.2 s range → loud error, never a silent clamp.
        expect(() => falSeedanceA2vManifest.requestTransformer(long)).toThrow(/1\.8–30\.2 s/);
    });

    it('throws when neither audio nor audioUrl is present (loud errors law)', () => {
        const req: VideoGenerationRequest = { type: 'video', capability: 'audio-to-video', prompt: 'test' };
        expect(() => falSeedanceA2vManifest.requestTransformer(req)).toThrow(/requires an audio clip/);
    });

    it('bills 480p at $0.2205/s on input-audio seconds in the response transformer', () => {
        const mockResult = { video: { url: 'https://v3b.fal.media/files/out.mp4' } };
        const result = falSeedanceA2vManifest.responseTransformer(mockResult, AUDIO_TO_VIDEO_REQ);
        expect(result.outputUrl).toBe('https://v3b.fal.media/files/out.mp4');
        expect(result.capability).toBe('audio-to-video');
        expect(result.cost).toBeCloseTo(8 * 0.2205);
        expect(result.metadata?.resolution).toBe('480p');
        expect(result.metadata?.billedOn).toBe('seconds');
    });

    it('bills 720p at $0.4730/s when the shot picked 720p', () => {
        const mockResult = { video: { url: 'https://v3b.fal.media/files/out.mp4' } };
        const req: VideoGenerationRequest = { ...AUDIO_TO_VIDEO_REQ, resolution: '720p' };
        const result = falSeedanceA2vManifest.responseTransformer(mockResult, req);
        expect(result.cost).toBeCloseTo(8 * 0.473);
    });

    it('cost estimator uses audioDurationSec at the 480p owner-pick rate', () => {
        const estimate = falSeedanceA2vManifest.costEstimator(AUDIO_TO_VIDEO_REQ);
        expect(estimate.min).toBeCloseTo(8 * 0.2205);
        expect(estimate.max).toBeCloseTo(8 * 0.2205);
    });
});

// ─── fal-seedance-2.5 — audio-to-video (Mode 3, unified manifest) ───

describe('Studio Bridge — fal-seedance-2.5 audio-to-video (Mode 3)', () => {
    const A2V_WITH_BASE64: VideoGenerationRequest = {
        type: 'video',
        capability: 'audio-to-video',
        prompt: 'A woman whispering to the microphone',
        firstFrame: 'data:image/png;base64,AAAA',
        audioBase64: 'AAAA',
        audioMimeType: 'audio/wav',
        audioDurationSec: 6,
    };

    const A2V_WITH_IMAGE_ONLY: VideoGenerationRequest = {
        type: 'video',
        capability: 'audio-to-video',
        prompt: '',
        firstFrame: 'https://cdn.example.com/first-frame.png',
        audio: AUDIO_DATA_URI,
        audioDurationSec: 8,
    };

    it('declares audio-to-video in capabilities', () => {
        expect(FAL_SEEDANCE_2_5_MANIFEST.capabilities).toContain('audio-to-video');
    });

    it('is discoverable via the registry for audio-to-video', () => {
        const providers = getProvidersForCapability('audio-to-video');
        expect(providers.map(p => p.id)).toContain('fal-seedance-2.5');
    });

    it('transforms an audio-to-video request to the US reference-to-video endpoint with audio_urls and [Audio1] directive', () => {
        const transformed = FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(A2V_WITH_BASE64);

        // US deployment: ByteDance's model-side likeness moderation on the primary
        // deployment 422'd our own AI-generated fictional character portraits
        // ("likeness of a real person") — fal docs say partner moderation sensitivity
        // varies per deployment. The user's exact image MUST go into motion, so a2v
        // targets the US variant.
        expect(transformed.url).toBe('https://queue.fal.run/bytedance/seedance-2.5/us/reference-to-video');
        const body = transformed.body as Record<string, unknown>;
        expect(body.audio_urls).toEqual(['data:audio/wav;base64,AAAA']);
        expect(body.image_urls).toEqual(['data:image/png;base64,AAAA']);
        expect(String(body.prompt)).toContain('[Audio1]');
        expect(String(body.prompt)).toContain('[Image1]');
        // No resolution set on A2V_WITH_BASE64 → defaults to 720p (was hardcoded 480p before t_654dd64a)
        expect(body.resolution).toBe('720p');
        expect(body.bitrate_mode).toBe('high');
        expect(body.duration).toBe('6');
        expect(body.generate_audio).toBe(false);
        expect(body.aspect_ratio).toBe('auto');
    });

    it('includes image_urls=[firstFrame] when a first frame is supplied, with [Image1] in prompt', () => {
        const transformed = FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(A2V_WITH_IMAGE_ONLY);
        const body = transformed.body as Record<string, unknown>;

        expect(body.audio_urls).toEqual([AUDIO_DATA_URI]);
        expect(body.image_urls).toEqual(['https://cdn.example.com/first-frame.png']);
        expect(String(body.prompt)).toContain('[Audio1]');
        expect(String(body.prompt)).toContain('[Image1]');
        expect(body.duration).toBe('8');
    });

    it('falls back to audio/audioUrl when audioBase64+audioMimeType are not set', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'test',
            audio: 'data:audio/mpeg;base64,FEED',
            audioDurationSec: 6,
        };
        const body = FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(req).body as Record<string, unknown>;
        expect(body.audio_urls).toEqual(['data:audio/mpeg;base64,FEED']);
    });

    it('rejects audio under fal 1.8s audio floor with a loud error (no silent clamp)', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'test',
            audioBase64: 'AAAA',
            audioMimeType: 'audio/wav',
            audioDurationSec: 1.5,
        };
        expect(() => FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(req)).toThrow(
            /1.8–30.2 s of sound/,
        );
    });

    it('rejects audio over fal 30.2s audio max with a loud error (no silent clamp)', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'test',
            audioBase64: 'AAAA',
            audioMimeType: 'audio/wav',
            audioDurationSec: 35,
        };
        expect(() => FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(req)).toThrow(
            /1.8–30.2 s of sound/,
        );
    });

    it('Klotho regression: a 3.87 s music slice is LEGAL audio and makes a 4 s take', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'test',
            audioBase64: 'AAAA',
            audioMimeType: 'audio/wav',
            audioDurationSec: 3.87,
            resolution: '720p',
        };
        const body = FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(req).body as Record<string, unknown>;
        expect(body.duration).toBe('4');          // video duration takes the 4 s floor
        expect(body.resolution).toBe('720p');
        expect(body.bitrate_mode).toBe('high');  // owner take standard
    });

    it('rejects when no audio source is provided', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'test',
            audioDurationSec: 6,
        };
        expect(() => FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(req)).toThrow(
            /requires an audio clip/,
        );
    });

    it('allows 4s exactly (fal floor)', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'test',
            audioBase64: 'AAAA',
            audioMimeType: 'audio/wav',
            audioDurationSec: 4,
        };
        expect(() => FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(req)).not.toThrow();
    });

    it('allows 30s exactly (fal ceiling)', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'test',
            audioBase64: 'AAAA',
            audioMimeType: 'audio/wav',
            audioDurationSec: 30,
        };
        expect(() => FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(req)).not.toThrow();
    });

    // ─── t_654dd64a: bitrate_mode + a2v honors resolution ───

    it('a2v body carries bitrate_mode: high by default (owner directive)', () => {
        const body = FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(A2V_WITH_BASE64).body as Record<string, unknown>;
        expect(body.bitrate_mode).toBe('high');
    });

    it('a2v body carries bitrate_mode: standard when explicitly requested', () => {
        const req: VideoGenerationRequest = {
            ...A2V_WITH_BASE64,
            providerOptions: { bitrateMode: 'standard' },
        };
        const body = FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(req).body as Record<string, unknown>;
        expect(body.bitrate_mode).toBe('standard');
    });

    it('a2v honors requested 720p resolution instead of hardcoding 480p', () => {
        const req: VideoGenerationRequest = {
            ...A2V_WITH_BASE64,
            resolution: '720p',
        };
        const body = FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(req).body as Record<string, unknown>;
        expect(body.resolution).toBe('720p');
    });

    it('a2v honors requested 1080p resolution instead of hardcoding 480p', () => {
        const req: VideoGenerationRequest = {
            ...A2V_WITH_BASE64,
            resolution: '1080p',
        };
        const body = FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(req).body as Record<string, unknown>;
        expect(body.resolution).toBe('1080p');
    });

    it('a2v defaults to 720p when no resolution is set (was hardcoded 480p before t_654dd64a)', () => {
        // A2V_WITH_BASE64 has NO resolution field → should fall back to default 720p
        const body = FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(A2V_WITH_BASE64).body as Record<string, unknown>;
        expect(body.resolution).toBe('720p');
    });

    it('i2v body (Mode 1) carries bitrate_mode: high by default', () => {
        const i2vReq: VideoGenerationRequest = {
            type: 'video',
            capability: 'image-to-video',
            prompt: 'A cinematic pan across a futuristic city',
            firstFrame: 'data:image/png;base64,AAAA',
        };
        const body = FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(i2vReq).body as Record<string, unknown>;
        expect(body.bitrate_mode).toBe('high');
    });

    it('i2v body (Mode 1) carries bitrate_mode: standard when requested', () => {
        const i2vReq: VideoGenerationRequest = {
            type: 'video',
            capability: 'image-to-video',
            prompt: 'A cinematic pan across a futuristic city',
            firstFrame: 'data:image/png;base64,AAAA',
            providerOptions: { bitrateMode: 'standard' },
        };
        const body = FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(i2vReq).body as Record<string, unknown>;
        expect(body.bitrate_mode).toBe('standard');
    });

    it('video-conditioning body carries bitrate_mode', () => {
        const vcReq: VideoGenerationRequest = {
            type: 'video',
            capability: 'video-conditioning',
            prompt: 'A neon noir driving sequence',
            providerOptions: { conditioningVideo: 'https://cdn.example.com/blocking.mp4', referenceImage: 'https://cdn.example.com/ref.png' },
        };
        const body = FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(vcReq).body as Record<string, unknown>;
        expect(body.bitrate_mode).toBe('high');
    });
});
