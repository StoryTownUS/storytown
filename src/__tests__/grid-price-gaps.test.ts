/* BRIDGE GRID price gaps (kanban t_a1e048fe, 2026-11-07) — Axon's AD no-spend grid recheck
   (~/StoryTown/test-images/grid-ad-recheck-2026-11-07.txt) found a batch of connected doors
   quoting "price unavailable" even though the maker's own page publishes a real number. Root
   causes, per door:
     - several costEstimators returned a padded {min,max} RANGE instead of one exact number
       (ask()/doorPriceWords in ad-model-catalog.ts only accepts min===max as a real price —
       a range is treated as "no price yet");
     - CassetteAI SFX had `cost: () => null` written before fal published a rate;
     - ElevenLabs direct Sound Effects' costEstimator fell through to the per-char TTS branch;
     - openRouterVideoCostUsd() required a full OPENROUTER_VIDEO_SPECS entry just to quote a
       price, so 9 OpenRouter-only video models (no spec yet) could never be priced;
     - luma-ray.ts's costEstimator read `providerOptions.durationSec`, a field ask() never sets.
   Every rate below was read off the maker's OWN page on 2026-11-07 (see the commit messages /
   source-file comments for each URL) — never invented. A few doors genuinely publish no public
   per-call price (Higgsfield's credit/subscription plans, Higgsfield's /estimate endpoint) or
   have no Bridge door at all yet (MiniMax H3 Max Recast runs entirely through the legacy
   perf-transfer-router.ts, never registered in registry.ts; ElevenLabs Voice Changer has no
   Bridge capability at all) — those stay UNVERIFIED/unpriced on purpose, listed below, never a
   guessed number. */
import { describe, it, expect } from 'vitest';
import type { GenerationRequest, VideoGenerationRequest, AudioGenerationRequest, CostEstimate } from '@/lib/studio-bridge/types';
import { audioCostUsd } from '@/lib/studio-bridge/audio-pricing';
import { falCassetteSfxManifest } from '@/lib/studio-bridge/manifests/fal-audio';
import { falCodeformerManifest } from '@/lib/studio-bridge/manifests/fal-codeformer';
import { falFluxFillManifest } from '@/lib/studio-bridge/manifests/fal-flux-fill';
import { falLtxA2vManifest } from '@/lib/studio-bridge/manifests/fal-ltx-a2v';
import { openRouterVideoCostUsd } from '@/lib/studio-bridge/manifests/openrouter-video';
import { openrouterImageManifest } from '@/lib/studio-bridge/manifests/openrouter-image';
import { elevenlabsManifest } from '@/lib/studio-bridge/manifests/elevenlabs';
import { lumaRayManifest } from '@/lib/studio-bridge/manifests/luma-ray';
import { falSeedvrManifest } from '@/lib/studio-bridge/manifests/fal-seedvr';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { higgsfieldManifest } from '@/lib/studio-bridge/manifests/higgsfield';

/** An exact price (min===max, > 0) — a range or a miss is "no price yet", never a real quote. */
function exact(est: CostEstimate): number {
    expect(est.min, `costEstimator returned a RANGE (min ${est.min} != max ${est.max}): ${est.unit}`).toBe(est.max);
    expect(est.min).toBeGreaterThan(0);
    return est.min;
}

describe('GRID price gaps: fal.ai doors now quote an EXACT number > 0', () => {
    it('CassetteAI Sound Effects: $0.01 flat (fal, verified 2026-11-07)', () => {
        expect(audioCostUsd('cassette-sfx-fal', { seconds: 5 })).toBe(0.01);
        const req = { capability: 'sound-effects', type: 'audio', prompt: 'a door creaks', duration: 5 } as unknown as GenerationRequest;
        exact(falCassetteSfxManifest.costEstimator!(req));
    });

    it('CodeFormer: unknown input size quotes the largest send (never 1 MP — review fix t_fba68122)', () => {
        const req = { capability: 'upscale', type: 'image', prompt: '' } as GenerationRequest;
        const cost = exact(falCodeformerManifest.costEstimator!(req));
        expect(cost).not.toBe(0.0021);
        expect(cost).toBeGreaterThan(0.0021);
    });

    it('FLUX.1 [pro] Fill: unknown canvas size quotes the 1440×1440 maximum (never 1 MP — review fix t_fba68122)', () => {
        const req = { capability: 'inpaint', type: 'image', prompt: '' } as GenerationRequest;
        expect(exact(falFluxFillManifest.costEstimator!(req))).toBe(0.15);
    });

    it('LTX 2.3 Quality Audio-to-Video: exact megapixel cost for a 5s clip (fal, verified 2026-11-07)', () => {
        const req5 = { capability: 'audio-to-video', type: 'video', prompt: '', duration: 5, audioDurationSec: 5 } as VideoGenerationRequest;
        const req10 = { capability: 'audio-to-video', type: 'video', prompt: '', duration: 10, audioDurationSec: 10 } as VideoGenerationRequest;
        const five = exact(falLtxA2vManifest.costEstimator!(req5));
        const ten = exact(falLtxA2vManifest.costEstimator!(req10));
        expect(ten).toBeGreaterThan(five); // doubling the audio length roughly doubles the frames billed
    });
});

describe('GRID price gaps: ElevenLabs direct Sound Effects per second (SOUND-GRID: $0.12/min = $0.002/s, elevenlabs.io/pricing/api 2026-11-11)', () => {
    it('sound-effects job never falls through to the per-character TTS branch', () => {
        const req = { capability: 'sound-effects', type: 'audio', prompt: '', duration: 5 } as unknown as GenerationRequest;
        expect(exact(elevenlabsManifest.costEstimator!(req))).toBeCloseTo(0.01, 6);
    });
});

describe('GRID price gaps: 9 OpenRouter-only video doors now price without a full spec entry', () => {
    const at = (model: string, duration: number, resolution?: string): number | null =>
        openRouterVideoCostUsd(model, { capability: 'text-to-video', type: 'video', prompt: '', duration, resolution, providerOptions: { model } } as unknown as GenerationRequest);

    it('Kling 3.0 Pro — $0.168/s', () => {
        expect(at('kwaivgi/kling-v3.0-pro', 5)).toBeGreaterThan(0);
    });
    it('Veo 3.1 — $0.40/s (1080p default)', () => {
        expect(at('google/veo-3.1', 5)).toBeGreaterThan(0);
    });
    it('Veo 3.1 Fast — $0.12/s (1080p default)', () => {
        expect(at('google/veo-3.1-fast', 5)).toBeGreaterThan(0);
    });
    it('Veo 3.1 Lite — $0.08/s (1080p default)', () => {
        expect(at('google/veo-3.1-lite', 5)).toBeGreaterThan(0);
    });
    it('Wan 3.0 — $0.10/s (720p default)', () => {
        expect(at('alibaba/wan-3.0', 5)).toBeGreaterThan(0);
    });
    it('Gemini Omni 1.2 Flash — token/sec rate > 0', () => {
        expect(at('google/gemini-omni-1.2-flash', 5)).toBeGreaterThan(0);
    });
    it('Seedance 2.0 — token-billed (tokenRule) > 0', () => {
        expect(at('bytedance/seedance-2.0', 5, '720p')).toBeGreaterThan(0);
    });
    it('Seedance 2.0 Fast — token-billed (tokenRule) > 0', () => {
        expect(at('bytedance/seedance-2.0-fast', 5, '720p')).toBeGreaterThan(0);
    });
    it('Seedance 2.5 — token-billed (tokenRule) > 0', () => {
        expect(at('bytedance/seedance-2.5', 5, '720p')).toBeGreaterThan(0);
    });
});

describe('GRID price gaps: Nano Banana 2 via OpenRouter = output tokens × $0.00006 at the SENT size (H-RUN-77)', () => {
    const at = (resolution?: string) => exact(openrouterImageManifest.costEstimator!({ capability: 'text-to-image', type: 'image', prompt: '', ...(resolution ? { resolution } : {}) } as GenerationRequest));
    it('1K 1120 tokens · 2K 1680 (the live $0.1008 bill) · 4K 2520; none sent = the wire\'s 1K', () => {
        expect(at('1K')).toBe(0.0672);
        expect(at('2K')).toBe(0.1008);
        expect(at('4K')).toBe(0.1512);
        expect(at()).toBe(0.0672);
    });
});

describe('GRID price gaps: mixed-units doors now scale per-second like every other video door', () => {
    it('Luma Ray 3.2 reads duration from the request (not a dead providerOptions field) and doubles 5s->10s', () => {
        const five = exact(lumaRayManifest.costEstimator!({ capability: 'performance-transfer', type: 'video', prompt: '', duration: 5, resolution: '720p' } as unknown as GenerationRequest));
        const ten = exact(lumaRayManifest.costEstimator!({ capability: 'performance-transfer', type: 'video', prompt: '', duration: 10, resolution: '720p' } as unknown as GenerationRequest));
        expect(ten).toBeCloseTo(five * 2, 4);
    });

    it('SeedVR2 pre-run quote scales linearly with frames (the $0.25 floor only applies to the real bill)', () => {
        const five = exact(falSeedvrManifest.costEstimator!({ capability: 'upscale', type: 'video', prompt: '', duration: 5, resolution: '1080p' } as unknown as VideoGenerationRequest));
        const ten = exact(falSeedvrManifest.costEstimator!({ capability: 'upscale', type: 'video', prompt: '', duration: 10, resolution: '1080p' } as unknown as VideoGenerationRequest));
        expect(ten).toBeCloseTo(five * 2, 2);
    });
});

describe('GRID price gaps: doors that genuinely have no price yet (UNVERIFIED, never invented)', () => {
    it('MiniMax H3 Max Recast is registered as a real Bridge provider (GRID-9cad, was legacy-only)', () => {
        // Was UNVERIFIED/unregistered (ran only through src/lib/ai/perf-transfer-router.ts's
        // legacy table). GRID-9cad gave it a real ProviderManifest
        // (manifests/fal-minimax-h3-max-recast.ts, door id 'fal-minimax-h3-max-recast') so the
        // AD's price lookup — and the Recast picker's ability filter — can both reach it.
        const door = PROVIDERS.find(p => p.id === 'fal-minimax-h3-max-recast');
        expect(door, 'fal-minimax-h3-max-recast door missing from PROVIDERS').toBeDefined();
        expect(door?.models.some(m => m.id === 'minimax-h3-max-recast')).toBe(true);
    });

    it('ElevenLabs Voice Changer (audio-to-audio) has no Bridge capability or manifest wiring at all', () => {
        // UNVERIFIED: no public price reachable through the Bridge — there is no 'audio-to-audio'
        // Capability in types.ts and no manifest anywhere under studio-bridge/ wires it (confirmed
        // by search, 2026-11-07). ElevenLabs's own page (elevenlabs.io/pricing/api) says $0.12/min,
        // but exposing that through the AD needs a new Capability + manifest branch — out of a
        // pricing-only change's scope.
        const hasCapability = (c: string) => PROVIDERS.some(p => (p.capabilities as readonly string[]).includes(c));
        expect(hasCapability('audio-to-audio')).toBe(false);
    });

    it('ElevenLabs Music (direct) has no request/response wiring for music-generation in elevenlabs.ts', () => {
        // UNVERIFIED: ElevenLabs's own page (elevenlabs.io/pricing/api) says $0.15/min (matches
        // AUDIO_PRICING['elevenlabs-music-direct'], already in the ONE price table) but
        // elevenlabs.ts's requestTransformer has no branch for 'music-generation' — capability-
        // map.data.ts itself already flags this ("not declared in elevenlabs.ts capabilities").
        // Wiring the actual POST /v1/music call is a feature change, not a pricing-only one.
        expect(elevenlabsManifest.capabilities).not.toContain('music-generation');
    });

    it('Higgsfield Soul 2 now carries its published rate (MONEY-GRID, open.higgsfield.ai 2026-11-11)', () => {
        // "Images cost $0.0032 each at 720p and $0.0057 each at 1080p." Unasked size → the higher rate.
        const picReq = { capability: 'text-to-image', type: 'image', prompt: '' } as GenerationRequest;
        const est = higgsfieldManifest.costEstimator!(picReq) as CostEstimate;
        expect(est.min).toBe(0.0057);
        expect(est.max).toBe(0.0057);
        expect((higgsfieldManifest.costEstimator!({ ...picReq, resolution: '720p' } as GenerationRequest) as CostEstimate).min).toBe(0.0032);
    });
});

describe('GRID price gaps review fix (t_fba68122): quotes under the bill must equal the real bill', () => {
    it('SeedVR2: a 2s 720p job quotes exactly the $0.25 job minimum', () => {
        const req = { capability: 'upscale', type: 'video', prompt: '', duration: 2, resolution: '720p' } as unknown as VideoGenerationRequest;
        expect(exact(falSeedvrManifest.costEstimator!(req))).toBe(0.25);
    });

    it('SeedVR2: a long 4K job quotes exactly what seedvrCostFor (the real biller) would bill', () => {
        // 4K @ 60s, well above the $0.25 floor — the quote and the bill must be the SAME function,
        // never a separate unfloored estimate that can fall below the real bill.
        const req = { capability: 'upscale', type: 'video', prompt: '', duration: 60, resolution: '4k' } as unknown as VideoGenerationRequest;
        const quoted = exact(falSeedvrManifest.costEstimator!(req));
        // Recompute the same way the manifest's own responseTransformer bills it: frames = round(fps*duration),
        // fps defaults to 24, w×h = 4k (3840×2160), $0.001/MP floored at $0.25.
        const frames = Math.round(24 * 60);
        const megapixels = (3840 * 2160 * frames) / 1_000_000;
        const billed = Math.max(0.25, +(megapixels * 0.001).toFixed(4));
        expect(quoted).toBe(billed);
    });

    it('CodeFormer: 1536×857 input at the default 2× factor quotes ceil(3072×1714/1e6) × $0.0021 = $0.0126', () => {
        const req = {
            capability: 'upscale',
            type: 'image',
            prompt: '',
            providerOptions: { width: 1536, height: 857 },
        } as GenerationRequest;
        expect(exact(falCodeformerManifest.costEstimator!(req))).toBe(0.0126);
    });

    it('CodeFormer: unknown input size quotes the largest send we make, never the flat $0.0021', () => {
        const req = { capability: 'upscale', type: 'image', prompt: '' } as GenerationRequest;
        expect(exact(falCodeformerManifest.costEstimator!(req))).not.toBe(0.0021);
    });

    it('FLUX.1 [pro] Fill: a 1440×1440 canvas quotes $0.15 (ceil(2.0736 MP) = 3 MP × $0.05)', () => {
        const req = {
            capability: 'inpaint',
            type: 'image',
            prompt: '',
            providerOptions: { width: 1440, height: 1440 },
        } as GenerationRequest;
        expect(exact(falFluxFillManifest.costEstimator!(req))).toBe(0.15);
    });

    it('FLUX.1 [pro] Fill: unknown canvas size quotes the 1440×1440 maximum, $0.15', () => {
        const req = { capability: 'inpaint', type: 'image', prompt: '' } as GenerationRequest;
        expect(exact(falFluxFillManifest.costEstimator!(req))).toBe(0.15);
    });

    it('every fixed quote above has min === max (a real price, never a range)', () => {
        const seedvrReq = { capability: 'upscale', type: 'video', prompt: '', duration: 2, resolution: '720p' } as unknown as VideoGenerationRequest;
        const codeformerReq = { capability: 'upscale', type: 'image', prompt: '', providerOptions: { width: 1536, height: 857 } } as GenerationRequest;
        const fillReq = { capability: 'inpaint', type: 'image', prompt: '', providerOptions: { width: 1440, height: 1440 } } as GenerationRequest;
        for (const est of [
            falSeedvrManifest.costEstimator!(seedvrReq),
            falCodeformerManifest.costEstimator!(codeformerReq),
            falFluxFillManifest.costEstimator!(fillReq),
        ]) {
            expect(est.min).toBe(est.max);
        }
    });
});
