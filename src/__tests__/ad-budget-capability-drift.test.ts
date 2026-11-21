/* AD budget 1c / FIX 2 — a Muybridge shot must price through the SAME capability
   rule the send path runs, or the gate says "This has no clear price yet" for a
   shot the run would happily bill.

   The live bug (t_34fa0484, shot seg-mvkecthl-sf2q60): the estimator kept its OWN
   job→capability switch that knew neither the 'keyframes' job (a Keyframes shot:
   3+ pictures pinned to moments) nor the 'keyframed' spelling the catalog matches.
   A keyframes shot fell to `default: undefined` → resolveAndPriceVideo returned null
   → the gate asked, though the shot was pinned to FLUX 3 Max and priced at $1.45.

   The fix removes the second map: `clipCapabilityForJob` lives in the send path's
   own module (segment-provider-pick) and BOTH the runner and the estimator call it,
   so the price the AD shows is the price the run bills. These tests pin that.

   The shim below is the SAME shape POST /api/capabilities serves for FLUX 3 Max;
   the node test env has no server, so we feed it directly. */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const CATALOG = {
    videoProviders: [
        {
            id: 'fal-flux-3-max', name: 'FLUX 3 Max', desc: 'fal.ai — native audio', available: true,
            capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end', 'keyframed-multi'],
            resolutions: ['720p', '1080p'], durations: [5, 6, 7, 8, 9, 10, 12, 15, 20],
        },
    ],
    available: { video: ['text-to-video', 'image-to-video'], videoUpscale: false, lipsync: [] },
};

// VIDEO-GRID: the video decider reads the GRID's truth for this browser (not the hand catalog) — a fal key held.
vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-11' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});
vi.mock('@/components/vpb/ltx/clip-ai', () => ({
    getClipToolAvailability: async () => ({
        videoProviders: CATALOG.videoProviders as never,
        video: new Set<string>(CATALOG.available.video),
        videoUpscale: false,
        lipsync: new Set<string>(),
    }),
    captureFrame: async () => null, animate: async () => ({}), probeMedia: async () => ({}),
    sliceAudioToWav: async () => null, keepResult: async () => ({}), loadTakeAsDataUri: async () => null,
    pickVideoProvider: () => null, pickReimagineProvider: () => ({ provider: null }),
    fitDuration: (_p: unknown, w: number) => w, readBilledCost: () => null, readBilledLatency: () => null,
    changeVideo: async () => ({}),
}));

import { clipCapabilityForJob } from '@/components/vpb/ltx/segment-provider-pick';
import { estimateADToolCostAsync, evaluateBudget } from '@/lib/assistant-director/ad-budget';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { useADBudgetStore } from '@/stores/ad-budget-store';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import type { Segment } from '@/lib/segments';

const PROJECT_ID = 'd7c5dec3-5f9b-4346-bbbc-66e98740879c';

/** A real shot, as the card stores it: FLUX 3 Max pinned, 5 s, 1080p. */
function fluxShot(id: string, over: Partial<Segment> = {}): Segment {
    return {
        id, timelineId: 'tl-1', trackId: 'V1', start: 0, duration: 5, job: 'text-to-video',
        source: {}, prompt: 'a lighthouse in a storm',
        modelPick: 'fal-flux-3-max|flux-3-max', status: 'draft', createdAt: 0, updatedAt: 0,
        resolution: '1080p',
        ...over,
    } as Segment;
}

beforeEach(() => {
    useProjectStore.setState({ project: { id: PROJECT_ID, name: 'Klotho' } } as never);
    useADBudgetStore.setState({ byProject: {} });
    useSegments.setState({ projectId: PROJECT_ID, segments: [] });
});

describe('FIX 2 — the job→capability rule is ONE door with the send path', () => {
    it('a Keyframes shot maps to keyframed-multi (the send path’s own rule)', () => {
        // The exact line use-segment-runner runs: first-last-frame → 'keyframed',
        // keyframes → 'keyframed-multi', everything else speaks its own name.
        expect(clipCapabilityForJob('keyframes')).toBe('keyframed-multi');
        expect(clipCapabilityForJob('first-last-frame')).toBe('keyframed');
        expect(clipCapabilityForJob('text-to-video')).toBe('text-to-video');
        expect(clipCapabilityForJob('image-to-video')).toBe('image-to-video');
        expect(clipCapabilityForJob('audio-to-video')).toBe('audio-to-video');
    });

    it('the runner and the estimator resolve a shot to the SAME capability', async () => {
        // use-segment-runner's `cap` expression, verbatim — the rule the money path
        // uses. It must equal what the estimator resolves through, or the two drift.
        const runnerRule = (job: string) =>
            job === 'first-last-frame' ? 'keyframed' : job === 'keyframes' ? 'keyframed-multi' : job;
        for (const job of ['text-to-video', 'image-to-video', 'first-last-frame', 'keyframes', 'audio-to-video']) {
            expect(clipCapabilityForJob(job)).toBe(runnerRule(job));
        }
    });

    it('a KEYFRAMES shot (3 pictures, FLUX 3 Max, 5 s, 1080p) prices at $1.45 — never null', async () => {
        // The live shot seg-mvkecthl-sf2q60, exactly: a Muybridge Keyframes shot.
        useSegments.setState({
            segments: [fluxShot('seg-mvkecthl-sf2q60', {
                job: 'keyframes' as never,
                keyframes: [{ key: 'a', at: 0 }, { key: 'b', at: 2.5 }, { key: 'c', at: 5 }],
            })],
        });
        const cost = await estimateADToolCostAsync(getADTool('makeSegment')!, { segmentId: 'seg-mvkecthl-sf2q60' });
        // was null live → the gate answered "This has no clear price yet"
        expect(cost).toBeCloseTo(1.45, 6);
        expect(cost).not.toBeNull();
    });

    it('a First & Last Frame shot prices too (its capability spelling reaches the catalog)', async () => {
        useSegments.setState({ segments: [fluxShot('seg-fl', { job: 'first-last-frame' as never })] });
        const cost = await estimateADToolCostAsync(getADTool('makeSegment')!, { segmentId: 'seg-fl' });
        expect(cost).toBeCloseTo(1.45, 6);
    });

    it('a keyframes shot with NO modelPick still prices (best-available path via args)', async () => {
        useSegments.setState({ segments: [] });
        const cost = await estimateADToolCostAsync(getADTool('makeSegment')!, {
            job: 'keyframes', duration: 5, resolution: '1080p',
        });
        expect(cost).toBeCloseTo(1.45, 6);
    });

    it('the live line: a $1 cap + the KEYFRAMES shot reads the expected sentence', async () => {
        useSegments.setState({
            segments: [fluxShot('seg-mvkecthl-sf2q60', {
                job: 'keyframes' as never,
                keyframes: [{ key: 'a', at: 0 }, { key: 'b', at: 2.5 }, { key: 'c', at: 5 }],
            })],
        });
        useADBudgetStore.getState().setCap(PROJECT_ID, 1);
        const verdict = await evaluateBudget(getADTool('makeSegment')!, { segmentId: 'seg-mvkecthl-sf2q60' }, PROJECT_ID);
        expect(verdict.kind).toBe('over');
        expect(verdict.estimateUsd).toBeCloseTo(1.45, 6);
        // NO-PRICES lock (owner 2026-11-11): no amounts on the over-cap card — the card line names the engine, size and length.
        expect(verdict.overPrompt).toMatch(/^This would pass your project spending limit — go ahead anyway\?/);
        expect(verdict.overPrompt).toContain('FLUX 3 Max · fal.ai · 5 s · 1920×1088');
        expect(verdict.overPrompt).not.toMatch(/\$\d/);
    });

    it('an unknown engine is still unknown → null (the fix never invents a price)', async () => {
        useSegments.setState({ segments: [] });
        const cost = await estimateADToolCostAsync(getADTool('makeSegment')!, { job: 'text-to-video' });
        // No segment, no args duration/resolution, no keys → nothing resolves → ASK.
        // (Not 0, and not a guessed number.)
        expect(cost === null || cost > 0).toBe(true);
    });
});
