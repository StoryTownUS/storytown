/* AD audio prices — the cost math for the sound engines, and the PRE-RUN estimate.

   The live bug (t_2ee95bd9): the AD made a 10 s ElevenLabs Music (fal) cue on project
   d7c5dec3 → the usage event's estimatedCost was 0, and before running the AD said
   "This has no clear price yet". Cause: audio-router.ts returned `cost: null` for the
   fal providers, and the AD budget had no sound path at all.

   These tests pin the ONE shared audio price table (audio-pricing.ts) and the AD's
   pre-run resolution (ad-budget.ts) so the price the AD SHOWS is the price the run
   BILLS. Every rate carries its own source URL + verified date; unknown engines stay
   UNKNOWN (null → the gate asks), never a guessed number. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AUDIO_PRICING, audioCostUsd, soundShotCostUsd, audioProviderCostUsd } from '@/lib/studio-bridge/audio-pricing';

// The user's key bag is read from the provider config (BYOK). The node test env has no
// localStorage, so we hand `getProviderConfig` a bag we can set per test. Default = NO keys
// (so the existing "unknown engine → null" cases stay null); a test sets `mockKeys` to give
// the router a key to pick a provider with.
let mockKeys: Record<string, string> = {};
// The browser asks /api/audio-provider-pick; in tests, answer with the router's OWN pick
// (the same function that route calls), so the priority + key-bag rule is still exercised.
vi.mock('@/lib/ai/audio-provider-pick-client', async () => {
    const { bestAudioProviderFor } = await import('@/lib/ai/audio-router');
    return {
        fetchBestAudioProvider: async (job: string) => {
            const { getProviderConfig } = await import('@/lib/providerStore');
            const { buildKeyBag } = await import('@/lib/ai/key-bag');
            return bestAudioProviderFor(job as never, buildKeyBag(getProviderConfig() as never));
        },
    };
});
vi.mock('@/lib/providerStore', () => ({
    getProviderConfig: () => ({ ...mockKeys }),
}));
// SOUND-GRID: the sound decider reads THIS browser's key fields (browser-truth); the node env has no window.
vi.mock('@/lib/studio-bridge/browser-truth', async (orig) => {
    const real = await orig<typeof import('@/lib/studio-bridge/browser-truth')>();
    const ctx = () => ({ keyBag: real.heldKeyFields(mockKeys), gpuReachable: false, today: '2026-11-11' });
    return { ...real, browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});

import { bestAudioProviderFor } from '@/lib/ai/audio-router';
import { estimateADToolCostAsync } from '@/lib/assistant-director/ad-budget';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import type { Segment } from '@/lib/segments';

const PROJECT_ID = 'd7c5dec3-5f9b-4346-bbbc-66e98740879c';

/** A real sound shot, as the card stores it (modelPick is `manifestId|modelId`). */
function soundShot(id: string, job: string, modelPick: string, prompt: string, duration: number): Segment {
    return {
        id, timelineId: 'tl-1', trackId: 'A1', start: 0, duration, job,
        source: {}, prompt, modelPick, status: 'draft', createdAt: 0, updatedAt: 0,
    } as Segment;
}

beforeEach(() => {
    mockKeys = {}; // no keys by default — the "unknown → null" cases stay null
    useProjectStore.setState({ project: { id: PROJECT_ID, name: 'Klotho' } } as never);
    useSegments.setState({ projectId: PROJECT_ID, segments: [] });
});

describe('AUDIO_PRICING — every rate is real, sourced, and verified', () => {
    it('each entry cites an official pricing URL and a verified date', () => {
        for (const [id, rate] of Object.entries(AUDIO_PRICING)) {
            expect(rate.pricingUrl, `${id} needs a source URL`).toMatch(/^https:\/\//);
            expect(rate.verifiedDate, `${id} needs a verified date`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
            expect(rate.verified, `${id} must be marked verified`).toBe(true);
            expect(Number.isFinite(rate.rate) && rate.rate >= 0, `${id} rate must be a number`).toBe(true);
        }
    });

    it('no price is invented for a model that is not in the table', () => {
        expect(audioCostUsd('does-not-exist', { seconds: 10 })).toBeNull();
    });
});

describe('audioCostUsd — the metering bases', () => {
    it('per-minute-up (fal ElevenLabs Music): a 10 s cue bills as 1 whole minute = $0.60', () => {
        // fal's own page: $0.6 per output audio minute, rounded UP to the closest minute.
        expect(audioCostUsd('elevenlabs-music-fal', { seconds: 10 })).toBeCloseTo(0.6, 6);
        // A 61 s cue rounds up to 2 minutes = $1.20.
        expect(audioCostUsd('elevenlabs-music-fal', { seconds: 61 })).toBeCloseTo(1.2, 6);
    });

    it('per-minute-up (direct ElevenLabs Music): $0.15 / minute, rounded up', () => {
        expect(audioCostUsd('elevenlabs-music-direct', { seconds: 10 })).toBeCloseTo(0.15, 6);
        expect(audioCostUsd('elevenlabs-music-direct', { seconds: 120 })).toBeCloseTo(0.3, 6);
    });

    it('per-request (Stable Audio 2.5 on fal): $0.20 flat, any length', () => {
        expect(audioCostUsd('stable-audio-25-fal', { seconds: 2 })).toBeCloseTo(0.2, 6);
        expect(audioCostUsd('stable-audio-25-fal', { seconds: 190 })).toBeCloseTo(0.2, 6);
    });

    it('per-second (ElevenLabs SFX v2): $0.002 × the requested seconds', () => {
        expect(audioCostUsd('elevenlabs-sfx-v2-fal', { seconds: 5 })).toBeCloseTo(0.01, 6);
        expect(audioCostUsd('elevenlabs-sfx-v2-direct', { seconds: 22 })).toBeCloseTo(0.044, 6);
    });

    it('per-1k-chars (TTS): the rate on the words actually requested', () => {
        // 500 chars: Eleven v3 direct $0.08/1k (elevenlabs.io/pricing/api, 2026-11-11) → $0.04; fal mirror $0.10/1k → $0.05.
        expect(audioCostUsd('elevenlabs-v3-direct', { characters: 500 })).toBeCloseTo(0.04, 6);
        expect(audioCostUsd('elevenlabs-v3-fal', { characters: 500 })).toBeCloseTo(0.05, 6);
        // OpenAI tts-1 = $0.015/1k, tts-1-hd = $0.03/1k.
        expect(audioCostUsd('openai-tts-1', { characters: 1000 })).toBeCloseTo(0.015, 6);
        expect(audioCostUsd('openai-tts-1-hd', { characters: 1000 })).toBeCloseTo(0.03, 6);
    });

    it('the local GPU is a real $0 (not "unknown")', () => {
        expect(audioCostUsd('local-comfyui', { seconds: 10 })).toBe(0);
    });

    it('missing quantity → null (unknown → the AD asks), never a silent $0', () => {
        expect(audioCostUsd('elevenlabs-v3-direct', {})).toBeNull();
        expect(audioCostUsd('elevenlabs-music-fal', { seconds: 0 })).toBeNull();
    });
});

describe('soundShotCostUsd — a shot’s own modelPick resolves to a price', () => {
    it('the live case: a 10 s ElevenLabs Music (fal) shot = $0.60 (not $0)', () => {
        const cost = soundShotCostUsd({
            modelPick: 'fal-elevenlabs-music|fal-ai/elevenlabs/music', seconds: 10,
        });
        expect(cost).toBeCloseTo(0.6, 6);
        expect(cost).not.toBe(0);
    });

    it('Stable Audio 2.5 (fal) shot = $0.20 flat', () => {
        expect(soundShotCostUsd({
            modelPick: 'fal-stable-audio|fal-ai/stable-audio-25/text-to-audio', seconds: 45,
        })).toBeCloseTo(0.2, 6);
    });

    it('ElevenLabs SFX v2 (fal) shot = $0.002/s', () => {
        expect(soundShotCostUsd({
            modelPick: 'fal-elevenlabs-sfx|fal-ai/elevenlabs/sound-effects/v2', seconds: 5,
        })).toBeCloseTo(0.01, 6);
    });

    it('a voice shot bills on the words it will speak', () => {
        expect(soundShotCostUsd({
            modelPick: 'minimax-tts|speech-2.8-hd', characters: 1000,
        })).toBeGreaterThan(0);
        // model-names-docs (2026-11-24): a saved TTS-1 HD pick runs GPT-4o mini TTS, token-billed with no per-character
        // rate → unknown (the AD asks), never the deprecated model's old $0.03.
        expect(soundShotCostUsd({ modelPick: 'openai|tts-1-hd', characters: 1000 })).toBeNull();
    });

    it('a GPU-prefixed pick is unwrapped to the bare id', () => {
        expect(soundShotCostUsd({
            modelPick: 'gpu:local|comfyui|ltx-2.5-t2a-v1', seconds: 8,
        })).toBe(0);
    });

    it('an unknown engine → null (the AD asks), never a guessed number', () => {
        expect(soundShotCostUsd({ modelPick: 'some-unknown|thing', seconds: 10 })).toBeNull();
        expect(soundShotCostUsd({ modelPick: '', seconds: 10 })).toBeNull();
    });
});

describe('AD budget — a sound shot is priced BEFORE it runs', () => {
    it('the live bug: a makeSegment on a 10 s ElevenLabs Music cue estimates $0.60, not null', async () => {
        mockKeys = { falKey: 'test-fal' };
        useSegments.setState({
            segments: [soundShot('seg-music', 'text-to-music',
                'fal-elevenlabs-music|fal-ai/elevenlabs/music', 'a warm string score', 10)],
        });
        const cost = await estimateADToolCostAsync(getADTool('makeSegment')!, { segmentId: 'seg-music' });
        expect(cost).toBeCloseTo(0.6, 6);
        expect(cost).not.toBeNull();
    });

    it('a music SFX shot prices too (its own length)', async () => {
        mockKeys = { falKey: 'test-fal' };
        useSegments.setState({
            segments: [soundShot('seg-sfx', 'text-to-sfx',
                'fal-elevenlabs-sfx|fal-ai/elevenlabs/sound-effects/v2', 'footsteps on gravel', 5)],
        });
        const cost = await estimateADToolCostAsync(getADTool('makeSegment')!, { segmentId: 'seg-sfx' });
        expect(cost).toBeCloseTo(0.01, 6);
    });

    it('the AD’s generateMusic tool prices the NEW shot it makes, on the engine it names (SOUND-GRID: it never runs a named segment)', async () => {
        mockKeys = { falKey: 'test-fal' };
        const cost = await estimateADToolCostAsync(getADTool('generateMusic')!, { prompt: 'a low drone', durationSec: 30, engine: 'Stable Audio 2.5' });
        expect(cost).toBeCloseTo(0.2, 6);
    });

    it('a picked engine the keys can\'t reach → null (the gate asks), never the pick\'s price as if it could run', async () => {
        mockKeys = {};
        useSegments.setState({ segments: [soundShot('seg-m', 'text-to-music', 'fal-elevenlabs-music|fal-ai/elevenlabs/music', 'x', 10)] });
        expect(await estimateADToolCostAsync(getADTool('makeSegment')!, { segmentId: 'seg-m' })).toBeNull();
    });

    it('an unknown sound engine → null (the gate asks), never 0', async () => {
        useSegments.setState({
            segments: [soundShot('seg-x', 'text-to-music', 'unknown-engine|v1', 'music', 10)],
        });
        const cost = await estimateADToolCostAsync(getADTool('makeSegment')!, { segmentId: 'seg-x' });
        expect(cost).toBeNull();
    });

    it('a sound shot with no segment in the store → null (never a hardcoded default)', async () => {
        useSegments.setState({ segments: [] });
        const cost = await estimateADToolCostAsync(getADTool('makeSegment')!, { segmentId: 'nope' });
        expect(cost).toBeNull();
    });
});

/* ═══════════════════════════════════════════════════════════════════════════
   PART 2 (t_8adfd53c) — "Best available" + BRAND-NEW sound shots.

   Live gap: sound shots are usually on "Best available" → `seg.modelPick` is EMPTY,
   and generateMusic/Sfx/Voice make a NEW shot (makeShotAtEnd) so args carry no
   segmentId at all. The old resolver returned null at `if (!modelPick)` → the AD
   said "This has no clear price yet" for a priced path.

   Fix: when there is no pick, price the provider the audio router WOULD actually
   choose for the job — `bestAudioProviderFor(job, keyBag)` (the router's OWN
   selection, ONE ACTION TWO DOORS; no copied priority list) → `audioProviderCostUsd`.
   ═══════════════════════════════════════════════════════════════════════════ */

describe('bestAudioProviderFor — the sound decider\'s best-available cell (SOUND-GRID)', () => {
    it('music with only a FAL key → ElevenLabs Music via fal', () => {
        expect(bestAudioProviderFor('text-to-music', { FAL_KEY: 'k' })).toBe('fal-elevenlabs-music|fal-ai/elevenlabs/music');
    });

    it('GRID-GAPS: Stability is a grid cell again — a Stability key alone runs Stable Audio 2.5 (proven fal engines still first)', () => {
        expect(bestAudioProviderFor('text-to-music', { STABILITY_API_KEY: 'k', FAL_KEY: 'k' })).toBe('fal-elevenlabs-music|fal-ai/elevenlabs/music');
        expect(bestAudioProviderFor('text-to-music', { STABILITY_API_KEY: 'k' })).toBe('stability-audio|stable-audio-2.5');
    });

    it('speech with only an OPENAI key → none on its own (GPT-4o mini TTS has no per-character price: name it); SFX with ELEVENLABS → ElevenLabs Sound Effects', () => {
        expect(bestAudioProviderFor('text-to-speech', { OPENAI_API_KEY: 'k' })).toBeNull();
        expect(bestAudioProviderFor('text-to-sfx', { ELEVENLABS_API_KEY: 'k' })).toBe('elevenlabs|eleven_text_to_sound_v3');
    });

    it('no key for any engine → null (unknown, never a guess)', () => {
        expect(bestAudioProviderFor('text-to-music', {})).toBeNull();
        expect(bestAudioProviderFor('text-to-music', undefined)).toBeNull();
    });
});

describe('audioProviderCostUsd — a router provider key resolves to a real price', () => {
    it('the router’s music pick (fal ElevenLabs Music) prices from the ONE table', () => {
        expect(audioProviderCostUsd('fal-elevenlabs-music', { seconds: 10 })).toBeCloseTo(0.6, 6);
    });
    it('Stability (Stable Audio 2.5) is $0.08 flat any length (docs.stability.ai/pricing: 8 credits)', () => {
        expect(audioProviderCostUsd('stability-music', { seconds: 3 })).toBeCloseTo(0.08, 6);
        expect(audioProviderCostUsd('stability-audio', { seconds: 190 })).toBeCloseTo(0.08, 6);
    });
    it('a provider with no verified rate → null (the AD asks), never a guess', () => {
        expect(audioProviderCostUsd('suno-wrapper', { seconds: 30 })).toBeNull();
        expect(audioProviderCostUsd('fal-sfx', { seconds: 5 })).toBeNull();
    });
});

describe('AD budget — “Best available” and brand-new sound shots are priced', () => {
    it('NO-PICK music shot, 10 s, with a FAL key → $0.60 (the live case)', async () => {
        mockKeys = { falKey: 'test-fal' };
        // The live shape: a music shot on "Best available" (empty modelPick), 10 s.
        useSegments.setState({
            segments: [{
                id: 'seg-mvllt5b5-lkpl0x', timelineId: 'tl-1', trackId: 'A2', start: 0, duration: 10,
                job: 'text-to-music', source: {}, prompt: 'a warm string score',
                modelPick: '', status: 'draft', createdAt: 0, updatedAt: 0,
            } as Segment],
        });
        const cost = await estimateADToolCostAsync(getADTool('makeSegment')!, { segmentId: 'seg-mvllt5b5-lkpl0x' });
        expect(cost).toBeCloseTo(0.6, 6);
    });

    it('GRID-GAPS: NO-PICK music 10 s with only a Stability key → Stable Audio 2.5 at $0.08 (named on the card)', async () => {
        mockKeys = { stabilityKey: 'test-stability' };
        useSegments.setState({
            segments: [{
                id: 'seg-nopick-music', timelineId: 'tl-1', trackId: 'A2', start: 0, duration: 10,
                job: 'text-to-music', source: {}, prompt: 'a low drone',
                modelPick: '', status: 'draft', createdAt: 0, updatedAt: 0,
            } as Segment],
        });
        const cost = await estimateADToolCostAsync(getADTool('makeSegment')!, { segmentId: 'seg-nopick-music' });
        expect(cost).toBeCloseTo(0.08, 6);
    });

    it('a BRAND-NEW music shot (generateMusic, no segmentId) prices via args.durationSec', async () => {
        mockKeys = { falKey: 'test-fal' };
        useSegments.setState({ segments: [] }); // no shot exists yet — the tool makes it
        const cost = await estimateADToolCostAsync(getADTool('generateMusic')!, { prompt: 'a tense score', durationSec: 10 });
        expect(cost).toBeCloseTo(0.6, 6);
    });

    it('a BRAND-NEW music shot with no durationSec → the tool default (5 s) → $0.60', async () => {
        mockKeys = { falKey: 'test-fal' };
        useSegments.setState({ segments: [] });
        const cost = await estimateADToolCostAsync(getADTool('generateMusic')!, { prompt: 'a tense score' });
        expect(cost).toBeCloseTo(0.6, 6); // 5 s rounds up to 1 min on the fal music basis
    });

    it('a BRAND-NEW voice shot (generateVoice) prices on the words it will speak', async () => {
        mockKeys = { openaiKey: 'test-openai' };
        useSegments.setState({ segments: [] });
        // model-names-docs: OpenAI's only voice cell (GPT-4o mini TTS) publishes no per-character price → unknown, never a guess.
        const cost = await estimateADToolCostAsync(getADTool('generateVoice')!, { text: 'x'.repeat(1000) });
        expect(cost).toBeNull();
    });

    it('a NO-PICK sound shot with no key anywhere → null (the AD asks), never 0', async () => {
        mockKeys = {}; // no keys
        useSegments.setState({
            segments: [{
                id: 'seg-nokeys', timelineId: 'tl-1', trackId: 'A2', start: 0, duration: 10,
                job: 'text-to-music', source: {}, prompt: 'music',
                modelPick: '', status: 'draft', createdAt: 0, updatedAt: 0,
            } as Segment],
        });
        const cost = await estimateADToolCostAsync(getADTool('makeSegment')!, { segmentId: 'seg-nokeys' });
        expect(cost).toBeNull();
    });

    it('a shot whose OWN pick IS priced still uses the pick (door 1 wins)', async () => {
        // A pick must not be overridden by the router’s choice, even with other keys present.
        mockKeys = { falKey: 'test-fal' };
        useSegments.setState({
            segments: [soundShot('seg-stable', 'text-to-music',
                'fal-stable-audio|fal-ai/stable-audio-25/text-to-audio', 'a drone', 45)],
        });
        const cost = await estimateADToolCostAsync(getADTool('makeSegment')!, { segmentId: 'seg-stable' });
        expect(cost).toBeCloseTo(0.2, 6); // Stable Audio flat, NOT the fal music $0.60
    });
});
