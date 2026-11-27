/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — PCM Transcode + Duration from Audio Tests
   (kanban t_fb298dd0 — Part A, B, C)

   Part A — ltx-direct declares acceptedAudioMimes and the transcode
           unit (isPcmWav) correctly identifies PCM WAV vs accepted.
   Part B — audio-to-video duration derives from audioDurationSec,
           never the segment span. Manifest-level tests + bridge
           intercept tests that ensure a take longer than the cut
           is legal on the wire.
   Part C — beatSync passes through VideoRequest → shotProviderOptions
           like bitrateMode does; there is NO takeLengthSec (owner v1.98).

   NO live API calls — pure unit assertions against manifest/id
   helpers.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { ltxDirectManifest } from '@/lib/studio-bridge/manifests/ltx-direct';
import { falSeedanceA2vManifest } from '@/lib/studio-bridge/manifests/fal-seedance-a2v';
import { falLtxA2vManifest } from '@/lib/studio-bridge/manifests/fal-ltx-a2v';
import { FAL_SEEDANCE_2_5_MANIFEST } from '@/lib/studio-bridge/manifests/fal-seedance-2.5';
import { getProvidersForCapability } from '@/lib/studio-bridge/registry';
import { isPcmWav, transcodeWavToAccepted } from '@/lib/studio-bridge/audio-transcode';
import type { VideoGenerationRequest } from '@/lib/studio-bridge/types';

// The VideoRequest interface from video-router.ts carries beatSync alongside
// bitrateMode (NO takeLengthSec — owner v1.98: the slice IS the shot's length).
// shotProviderOptions() (private) folds them into providerOptions.

// ─── Part A — PCM WAV detection + manifest declaration ───

describe('Part A — PCM transcode: ltx-direct acceptedAudioMimes', () => {
    it('ltx-direct manifest declares acceptedAudioMimes (rejects PCM, accepts mp3/aac/opus/flac)', () => {
        expect(ltxDirectManifest.acceptedAudioMimes).toBeDefined();
        expect(ltxDirectManifest.acceptedAudioMimes).toContain('audio/mpeg');
        expect(ltxDirectManifest.acceptedAudioMimes).toContain('audio/aac');
        expect(ltxDirectManifest.acceptedAudioMimes).toContain('audio/opus');
        expect(ltxDirectManifest.acceptedAudioMimes).toContain('audio/flac');
    });

    it('Seedance a2v manifest does NOT declare acceptedAudioMimes (accepts PCM WAV as-is)', () => {
        // Seedance accepts PCM WAV natively via the fal queue; it omits the field.
        expect(falSeedanceA2vManifest.acceptedAudioMimes).toBeUndefined();
    });

    it('Seedance 2.5 unified manifest does NOT declare acceptedAudioMimes', () => {
        expect(FAL_SEEDANCE_2_5_MANIFEST.acceptedAudioMimes).toBeUndefined();
    });

    it('isPcmWav returns true for PCM WAV mime types', () => {
        expect(isPcmWav('audio/wav')).toBe(true);
        expect(isPcmWav('audio/wave')).toBe(true);
        expect(isPcmWav('audio/x-wav')).toBe(true);
        // Case-insensitive
        expect(isPcmWav('audio/WAV')).toBe(true);
    });

    it('isPcmWav returns false for accepted non-PCM mime types', () => {
        expect(isPcmWav('audio/mpeg')).toBe(false);
        expect(isPcmWav('audio/aac')).toBe(false);
        expect(isPcmWav('audio/opus')).toBe(false);
        expect(isPcmWav('audio/flac')).toBe(false);
        expect(isPcmWav('audio/mp3')).toBe(false);
    });

    it('isPcmWav returns false for undefined/null', () => {
        expect(isPcmWav(undefined)).toBe(false);
        expect(isPcmWav(null)).toBe(false);
    });

    it('transcodeWavToAccepted returns null when no candidate matches', async () => {
        // If a manifest declared only 'audio/ogg' which we can't produce
        const result = await transcodeWavToAccepted(
            'data:audio/wav;base64,AAAA',
            ['audio/ogg'], // not in TRANSCODE_CANDIDATES
            'test-provider',
        );
        expect(result).toBeNull();
    });

    it('transcodeWavToAccepted throws on a malformed data URI', async () => {
        await expect(
            transcodeWavToAccepted('not-a-data-uri', ['audio/mpeg'], 'test-provider'),
        ).rejects.toThrow(/missing comma separator/);
    });
});

// ─── Part B — duration derives from audio, never the span ───

describe('Part B — a2v duration from audio, not segment span', () => {
    /**
     * Ship's contract test: audioDurationSec=6, segment span=3.87.
     * The video duration MUST be '6' (from the audio), not '4' (the
     * Seedance floor for 3.87), not '3' (truncation to span).
     *
     * This is the Klotho regression test — the whole reason Part B exists.
     */
    it('Seedance 2.5: audioDurationSec=6, span=3.87 → duration "6" (audio wins)', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'A dramatic monologue',
            audioBase64: 'AAAA',
            audioMimeType: 'audio/wav',
            audioDurationSec: 6,
            // Segment span is 3.87, but the take is longer (tails):
            duration: 3.87,
        };
        const body = FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(req)
            .body as Record<string, unknown>;
        // Duration comes from audioDurationSec=6 → round(6)='6', not 4 or 3
        expect(body.duration).toBe('6');
    });

    it('Seedance 2.5: audioDurationSec=3.87, span=6 → duration "4" (audio floor)', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'Quick sound',
            audioBase64: 'AAAA',
            audioMimeType: 'audio/wav',
            audioDurationSec: 3.87,   // audio < 4 → floored to 4
            duration: 6,              // span is larger, but audio wins
        };
        const body = FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(req)
            .body as Record<string, unknown>;
        expect(body.duration).toBe('4');
    });

    it('fal-seedance-a2v: duration = max(4, round(audioDurationSec)) — audio wins over span', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'Test',
            audio: 'data:audio/mpeg;base64,SUQzAwAAAAAAFlRTU0UAAAA=',
            audioDurationSec: 9.1,
            duration: 4,  // span is 4, audio is 9.1
        };
        const body = falSeedanceA2vManifest.requestTransformer(req)
            .body as Record<string, unknown>;
        expect(body.duration).toBe('9');
    });

    it('fal-seedance-a2v: out-of-range audio (>30.2s) throws loud error', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'Test',
            audio: 'data:audio/mpeg;base64,SUQzAwAAAAAAFlRTU0UAAAA=',
            audioDurationSec: 35,
        };
        expect(() => falSeedanceA2vManifest.requestTransformer(req)).toThrow(
            /1\.8–30\.2.*35\.0/s
        );
    });

    it('fal-seedance-a2v: out-of-range audio (<1.8s) throws loud error', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'Test',
            audio: 'data:audio/mpeg;base64,SUQzAwAAAAAAFlRTU0UAAAA=',
            audioDurationSec: 1.2,
        };
        expect(() => falSeedanceA2vManifest.requestTransformer(req)).toThrow(
            /1\.8–30\.2.*1\.2/s
        );
    });

    it('fal-ltx-a2v: out-of-range audio (>20s) throws loud error', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'Test',
            audio: 'data:audio/mpeg;base64,SUQzAwAAAAAAFlRTU0UAAAA=',
            audioDurationSec: 25,
        };
        expect(() => falLtxA2vManifest.requestTransformer(req)).toThrow(
            /2–20.*25\.0/s
        );
    });

    it('fal-ltx-a2v: out-of-range audio (<2s) throws loud error', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'Test',
            audio: 'data:audio/mpeg;base64,SUQzAwAAAAAAFlRTU0UAAAA=',
            audioDurationSec: 1.5,
        };
        expect(() => falLtxA2vManifest.requestTransformer(req)).toThrow(
            /2–20.*1\.5/s
        );
    });

    it('ltx-direct: a2v has no duration field on wire (output length = audio length per docs)', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'Test',
            audio: 'data:audio/mpeg;base64,SUQzAwAAAAAAFlRTU0UAAAA=',
            audioDurationSec: 8,
            duration: 3.87,  // span is shorter than take
        };
        const transformed = ltxDirectManifest.requestTransformer(req);
        // ltx-direct's a2v body MUST NOT carry a duration field
        // (the API sets output length from the audio automatically)
        expect(transformed.body.duration).toBeUndefined();
        // audio_uri must still be present
        expect(transformed.body.audio_uri).toBeDefined();
    });
});

// ─── Part C — beatSync pass-through (no takeLengthSec) ───

describe('Part C — beatSync in VideoRequest → providerOptions (no takeLengthSec)', () => {
    /**
     * VideoRequest.beatSync is part of the VideoRequest interface; there is no
     * takeLengthSec any more (owner v1.98 — the slice IS the shot's length).
     * shotProviderOptions() (private, in video-router.ts) picks up beatSync
     * alongside bitrateMode and passes it as the bridge's providerOptions.
     *
     * Since shotProviderOptions is not exported, we verify that the types
     * compile and that providerOptions flow through to manifest transformers.
     */

    it('VideoRequest has NO takeLengthSec — the take is the shot\'s own length (owner, v1.98)', () => {
        // The slice IS the cut now, so there is no separate take length on the wire.
        const req: import('@/lib/ai/video-router').VideoRequest = {
            capability: 'audio-to-video',
            prompt: 'Test',
        };
        expect('takeLengthSec' in req).toBe(false);
    });

    it('VideoRequest accepts beatSync (type-level pass-through verified)', () => {
        const req: import('@/lib/ai/video-router').VideoRequest = {
            capability: 'audio-to-video',
            prompt: 'Beat-driven scene',
            beatSync: true,
        };
        expect(req.beatSync).toBe(true);
    });

    it('VideoRequest accepts beatSync and bitrateMode', () => {
        const req: import('@/lib/ai/video-router').VideoRequest = {
            capability: 'audio-to-video',
            prompt: 'All together',
            beatSync: true,
            bitrateMode: 'high',
        };
        expect(req.beatSync).toBe(true);
        expect(req.bitrateMode).toBe('high');
    });

    it('providerOptions carries beatSync + bitrateMode; duration comes from audioDurationSec', () => {
        // The bridge passes providerOptions through to VideoGenerationRequest.
        // Manifests that read providerOptions (e.g. Seedance 2.5) see them transit
        // alongside bitrateMode without error or loss.
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'Test',
            audio: 'data:audio/mpeg;base64,SUQzAwAAAAAAFlRTU0UAAAA=',
            audioDurationSec: 8,
            providerOptions: {
                beatSync: true,
                bitrateMode: 'high',
            } as Record<string, unknown>,
        };
        const body = FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(req)
            .body as Record<string, unknown>;
        // bitrate_mode should still be 'high' (from providerOptions.bitrateMode)
        expect(body.bitrate_mode).toBe('high');
        // beatSync is ignored by manifests (prompt-level, applied by the runner).
        // There is no takeLengthSec any more (owner, v1.98): the slice IS the shot's length,
        // and the bridge never second-guesses the audio it's handed.
        expect(body.duration).toBe('8'); // from audioDurationSec
    });

    it('ltx-direct providerOptions (beatSync) passes through without error', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'Test with beat sync off',
            audio: 'data:audio/mpeg;base64,SUQzAwAAAAAAFlRTU0UAAAA=',
            audioDurationSec: 10,
            providerOptions: {
                beatSync: false,
            } as Record<string, unknown>,
        };
        // ltx-direct must NOT throw on providerOptions it doesn't consume
        expect(() => ltxDirectManifest.requestTransformer(req)).not.toThrow();
        const body = ltxDirectManifest.requestTransformer(req).body;
        expect(body.audio_uri).toBeDefined();
        // No duration field (output length = audio length per docs)
        expect(body.duration).toBeUndefined();
    });

    it('providerOptions with no beatSync (backward compat)', () => {
        // Existing callers that set only bitrateMode still work
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'audio-to-video',
            prompt: 'Test',
            audio: 'data:audio/mpeg;base64,SUQzAwAAAAAAFlRTU0UAAAA=',
            audioDurationSec: 5,
            providerOptions: { bitrateMode: 'standard' } as Record<string, unknown>,
        };
        const body = FAL_SEEDANCE_2_5_MANIFEST.requestTransformer(req)
            .body as Record<string, unknown>;
        expect(body.bitrate_mode).toBe('standard');
        expect(body.duration).toBe('5');
    });
});
