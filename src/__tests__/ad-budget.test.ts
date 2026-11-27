/* AD project-cap tests — the "spend up to a cap without asking" behaviour.
   Proves the gate reads a REAL cap and flips between:
     no cap        -> ask (unchanged)
     cap, fits     -> run silently + carry the within-budget line
     cap, over     -> needs-approval with the money prompt
   Spend comes from the ONE usage ledger, never a private tally. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import {
    estimateADToolCost, estimateADToolCostAsync, budgetVerdict, evaluateBudget,
} from '@/lib/assistant-director/ad-budget';
import { useADBudgetStore, budgetFor, formatUsd } from '@/stores/ad-budget-store';
import { useProjectStore } from '@/stores/project-store';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { useSegments } from '@/stores/segment-store';
import type { Segment } from '@/lib/segments';

// The engine list the send path resolves against normally comes from
// POST /api/capabilities (a fetch). In the node test env there is no server, so
// we feed the SAME shape getClipToolAvailability() returns — one available FLUX 3
// Max provider that can do text-to-video / image-to-video / keyframed-multi.
// MONEY-GRID: no keys in this test env — the grid gate itself is pinned in money-grid-guards.test.ts.
vi.mock('@/lib/studio-bridge/key-access', async (orig) => ({ ...(await orig<object>()), runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
// VIDEO-GRID: the video decider reads the GRID's truth for this browser (not the hand catalog) — a fal key held.
vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-11' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});
vi.mock('@/components/vpb/ltx/clip-ai', () => ({
    getClipToolAvailability: async () => ({
        videoProviders: [
            {
                id: 'fal-flux-3-max', name: 'FLUX 3 Max', desc: 'fal.ai — native audio',
                available: true,
                capabilities: ['text-to-video', 'image-to-video', 'keyframed-start-end', 'keyframed-multi'],
                resolutions: ['720p', '1080p'], durations: [5, 6, 7, 8, 9, 10, 12, 15, 20],
            },
        ],
        video: new Set<string>(['text-to-video', 'image-to-video']),
        videoUpscale: false,
        lipsync: new Set<string>(),
    }),
    // Other exports are imported by the provider-pick resolver's module graph.
    captureFrame: async () => null,
    animate: async () => ({}),
    probeMedia: async () => ({}),
    sliceAudioToWav: async () => null,
    keepResult: async () => ({}),
    loadTakeAsDataUri: async () => null,
    pickVideoProvider: () => null,
    pickReimagineProvider: () => ({ provider: null }),
    fitDuration: (_p: unknown, wanted: number) => wanted,
    readBilledCost: () => null,
    readBilledLatency: () => null,
    changeVideo: async () => ({}),
}));

// The image engine normally comes from the user's keyed pickers. In the node
// test env there are none, so we stand in the SAME shape getEditorProviderOptions
// returns — one available Google engine whose manifest carries a real costEstimator.
vi.mock('@/components/image-editor-providers', () => ({
    getEditorProviderOptions: () => [
        {
            providerId: 'nano-banana', modelId: 'gemini-3.1-flash-image',
            modelName: 'Nano Banana 2', route: 'Direct · Google', local: false,
            supportsMask: false,
        },
    ],
    resolveEnginePick: (o: unknown[]) => o[0],
    missingKeyLine: () => 'needs a key',
}));
vi.mock('@/lib/image-make', () => ({
    pickedImageEngine: () => ({
        providerId: 'nano-banana', modelId: 'gemini-3.1-flash-image',
        modelName: 'Nano Banana 2', route: 'Direct · Google', local: false, supportsMask: false,
    }),
    makePicture: async () => ({}),
    MakePictureError: class extends Error {},
    resolveEnginePick: () => undefined,
}));

// A real project id so the cap is indexed by identity, not array position.
const PROJECT_ID = 'proj-ad-budget-test';

function setProject(): void {
    const st = useProjectStore.getState() as unknown as { setProject?: (p: unknown) => void };
    // Fall back to a direct set when the store has no public setter in this build.
    if (typeof st.setProject === 'function') {
        st.setProject({ id: PROJECT_ID, name: 'Budget Test' });
        return;
    }
    useProjectStore.setState({ project: { id: PROJECT_ID, name: 'Budget Test' } } as never);
}

beforeEach(() => {
    setProject();
    // Cap on for the whole file; individual tests set the number they need.
    useADBudgetStore.setState({ byProject: {} });
});

describe('AD budget store — a tally, not a credential store', () => {
    it('keeps only a cap (no spend fields leak in)', () => {
        const entry = budgetFor(PROJECT_ID);
        expect(Object.keys(entry).sort()).toEqual(['capSince', 'capUsd']);
        expect(entry.capUsd).toBeNull();
    });

    it('indexes the cap by project id', () => {
        useADBudgetStore.getState().setCap(PROJECT_ID, 25);
        expect(budgetFor(PROJECT_ID).capUsd).toBe(25);
        expect(budgetFor('some-other-project').capUsd).toBeNull();
    });

    it('formats money for the UI', () => {
        expect(formatUsd(12.5)).toBe('$12.50');
    });

    it('keeps two projects on separate cap lines (identity, never position)', () => {
        const st = useADBudgetStore.getState();
        st.setCap('proj-a', 100, '2026-01-01T00:00:00.000Z');
        st.setCap('proj-b', 5);
        // Each project reads its OWN cap + window; neither bleeds into the other.
        expect(budgetFor('proj-a').capUsd).toBe(100);
        expect(budgetFor('proj-a').capSince).toBe('2026-01-01T00:00:00.000Z');
        expect(budgetFor('proj-b').capUsd).toBe(5);
        expect(budgetFor('proj-b').capSince).toBeNull();
        // Clearing one leaves the other untouched.
        st.setCap('proj-a', null);
        expect(budgetFor('proj-a').capUsd).toBeNull();
        expect(budgetFor('proj-b').capUsd).toBe(5);
    });
});

describe('AD budget estimator — reads the app price table, never hardcodes', () => {
    it('prices an image job', () => {
        const tool = getADTool('generateImage')!;
        const cost = estimateADToolCost(tool, { prompt: 'a sailboat at sunset' });
        expect(cost === null || cost > 0).toBe(true);
    });

    it('a quick-piece layout spends nothing — it makes no picture (MONEY-GRID: was priced N × a picture)', () => {
        const tool = getADTool('storyboardQuickPiece')!;
        expect(estimateADToolCost(tool, { plan: { shots: [{}, {}, {}] } }, { imageCostUsd: 0.04 })).toBe(0);
    });
});

/** A real shot, exactly as the card stores it: FLUX 3 Max pinned, 5 s, 1080p. */
function fluxShot(id: string, over: Partial<Segment> = {}): Segment {
    return {
        id, timelineId: 'tl-1', trackId: 'V1', start: 0, duration: 5, job: 'text-to-video',
        source: {}, prompt: 'a lighthouse in a storm',
        modelPick: 'fal-flux-3-max|flux-3-max', status: 'draft', createdAt: 0, updatedAt: 0,
        resolution: '1080p',
        ...over,
    } as Segment;
}

describe('AD budget estimator — prices the shot’s REAL engine, never a default/$0', () => {
    beforeEach(() => {
        useSegments.setState({ projectId: PROJECT_ID, segments: [] });
    });

    it('FLUX 3 Max, 5 s, 1080p → the manifest costEstimator value ($1.45), > 1', async () => {
        useSegments.setState({ segments: [fluxShot('shot-6')] });
        const tool = getADTool('makeSegment')!;
        const cost = await estimateADToolCostAsync(tool, { segmentId: 'shot-6' });
        // The real billed case: shot 6 pinned to FLUX 3 Max @1080p, 5 s = $0.29/s × 5.
        expect(cost).toBeCloseTo(1.45, 6);
        expect(cost!).toBeGreaterThan(1);
    });

    it('the estimate equals the manifest’s OWN costEstimator (one door, no hardcoding)', async () => {
        useSegments.setState({ segments: [fluxShot('shot-6')] });
        const tool = getADTool('makeSegment')!;
        const cost = await estimateADToolCostAsync(tool, { segmentId: 'shot-6' });
        // Reach the same value through the manifest directly — they must agree.
        const { getProviderById } = await import('@/lib/studio-bridge/registry');
        const est = getProviderById('fal-flux-3-max')!.costEstimator({
            capability: 'text-to-video', prompt: '', duration: 5, resolution: '1080p',
        } as never);
        expect(cost).toBeCloseTo(est.min, 6);
    });

    it('a 720p FLUX shot prices BELOW the 1080p shot (resolution reaches the price)', async () => {
        useSegments.setState({ segments: [fluxShot('shot-6', { resolution: '720p' })] });
        const tool = getADTool('makeSegment')!;
        const cost = await estimateADToolCostAsync(tool, { segmentId: 'shot-6' });
        expect(cost).toBeCloseTo(0.85, 6); // $0.17/s × 5
        expect(cost!).toBeLessThan(1.45);
    });

    it('an unknown/unpriced engine → null (the gate ASKS), never 0', async () => {
        // No such segment → the engine can't be resolved → unknown price.
        useSegments.setState({ segments: [] });
        const tool = getADTool('makeSegment')!;
        const cost = await estimateADToolCostAsync(tool, { segmentId: 'shot-does-not-exist' });
        expect(cost).toBeNull();
    });

    it('a shot with no segment in the store → null (never a hardcoded default)', async () => {
        const tool = getADTool('changeClip')!;
        const cost = await estimateADToolCostAsync(tool, { clipId: 'clip-1', how: 'restyle', prompt: 'watercolor' });
        expect(cost).toBeNull();
    });

    it('a $1 cap with $0 spent + the FLUX shot → verdict ‘over’ (asks)', async () => {
        useSegments.setState({ segments: [fluxShot('shot-6')] });
        useADBudgetStore.getState().setCap(PROJECT_ID, 1);
        const tool = getADTool('makeSegment')!;
        const verdict = await evaluateBudget(tool, { segmentId: 'shot-6' }, PROJECT_ID);
        expect(verdict.kind).toBe('over');
        expect(verdict.estimateUsd).toBeCloseTo(1.45, 6);
        expect(verdict.overPrompt).toMatch(/spending limit/i); // NO-PRICES lock (owner 2026-11-11)
        expect(verdict.overPrompt).not.toMatch(/\$\d/);
    });

    it('an unknown price under a cap → verdict ‘over’ (asks), never auto-spends', async () => {
        useSegments.setState({ segments: [] });
        useADBudgetStore.getState().setCap(PROJECT_ID, 500);
        const tool = getADTool('makeSegment')!;
        const verdict = await evaluateBudget(tool, { segmentId: 'nope' }, PROJECT_ID);
        expect(verdict.kind).toBe('over');
        expect(verdict.estimateUsd).toBeNull();
    });

    it('never returns 0 for a PAID engine — the old bug is gone', async () => {
        useSegments.setState({ segments: [fluxShot('shot-6')] });
        const tool = getADTool('makeSegment')!;
        const cost = await estimateADToolCostAsync(tool, { segmentId: 'shot-6' });
        expect(cost).not.toBe(0);
    });
});

describe('AD executor — the project cap gates costly tools', () => {
    it('with NO cap, a priced costly job ASKS on its card (owner H-RUN-80 — #55 "under $3 it just goes" is gone)', async () => {
        // H-RUN-80 (2026-11-11): a paid run never starts without the director's click on a card — only a cap may pre-approve.
        const out = await executeADTool({ tool: 'generateImage', args: { prompt: 'a sailboat at sunset' } });
        expect(out.status).toBe('needs-approval');
    });

    it('with a cap that FITS, the gate does not stop for approval', async () => {
        useADBudgetStore.getState().setCap(PROJECT_ID, 500);
        const tool = getADTool('generateImage')!;
        const verdict = await evaluateBudget(tool, { prompt: 'a sailboat at sunset' }, PROJECT_ID);
        // The cap covers it → 'fits', i.e. the executor runs it instead of asking.
        expect(verdict.kind).toBe('fits');
        expect(verdict.withinLine).toBe('Within your project spending limit'); // NO-PRICES lock (owner 2026-11-11)
    });

    it('a fitting call does NOT come back as needs-approval (the leash is lifted)', async () => {
        useADBudgetStore.getState().setCap(PROJECT_ID, 500);
        // The spend itself fails in the test env (no provider key), but the
        // point is that it got PAST the gate: it is not 'needs-approval'.
        const out = await executeADTool({ tool: 'generateImage', args: { prompt: 'a sailboat at sunset' } });
        expect(out.status).not.toBe('needs-approval');
    });

    it('with a cap that would be CROSSED, it asks with the money line', async () => {
        // A cap far below any real image price → every call goes over.
        useADBudgetStore.getState().setCap(PROJECT_ID, 0.000001);
        const out = await executeADTool({ tool: 'generateImage', args: { prompt: 'a sailboat at sunset' } });
        expect(out.status).toBe('needs-approval');
        if (out.status === 'needs-approval') {
            expect(out.budget).toBeTruthy();
            expect(out.budget).toMatch(/spending limit/i); // NO-PRICES lock (owner 2026-11-11)
        }
    });

    it('never auto-spends when the price is unknown', () => {
        // A tool with no price in the table must verdict 'over' (ask), not 'fits'.
        const tool = getADTool('generateImage')!;
        const verdict = budgetVerdict(tool, {}, { capUsd: 500, capSince: null }, null, 0);
        expect(verdict.kind).toBe('over');
    });

    it('LTX-9: a $0 job (your GPU — billed per hour, not per job) never trips the limit, even over it', () => {
        const tool = getADTool('runGpuTool')!;
        const verdict = budgetVerdict(tool, {}, { capUsd: 5, capSince: null }, 0, 7.5);
        expect(verdict.kind).toBe('fits');
        expect(verdict.overPrompt).toBe('');
    });
});

describe('AD step line — the cap’s money line is never a silent green', () => {
    it('recordStep carries the within-budget line onto the visible step', async () => {
        const { recordStep } = await import('@/lib/assistant-director/ad-loop');
        const turns: Array<{ step?: string; hidden?: boolean }> = [];
        const io = { addTurn: (t: unknown) => turns.push(t as never) };
        const call = { tool: 'generateImage', args: {} };
        const res = { ok: true, message: 'Made an image' };
        recordStep(io, call, res, 'Within your $500.00 project budget — $499.98 left');
        const visible = turns.find((t) => t.step);
        expect(visible?.step).toContain('Within your $500.00 project budget');
        expect(visible?.step).toContain('left');
    });

    it('recordStep is unchanged when no cap pre-approved the call', async () => {
        const { recordStep } = await import('@/lib/assistant-director/ad-loop');
        const turns: Array<{ step?: string }> = [];
        const io = { addTurn: (t: unknown) => turns.push(t as never) };
        recordStep(io, { tool: 'generateImage', args: {} }, { ok: true, message: 'Made an image' });
        const visible = turns.find((t) => t.step);
        expect(visible?.step).not.toContain('budget');
    });
});
