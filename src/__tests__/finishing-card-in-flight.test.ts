/* TOOLS-H11: the shared in-flight registry (finishing-card-run.ts) that stops a tool-card run
   started by the AD door (`makeToolCard` → `runFinishingCard` directly, no React state involved)
   from ever racing a second paid job against the card's own "Make it" button — or against
   another `makeToolCard` call. Pure, no DOM. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/studio-bridge/finishing-tool', () => ({
    runFinishingTool: vi.fn(),
    resumeFinishingTool: vi.fn(),
    FinishingJobLinkLostError: class extends Error {},
    FinishingToolBugError: class extends Error {},
}));

import { runFinishingTool } from '@/lib/studio-bridge/finishing-tool';
import {
    runFinishingCard, isCardRunning,
    type FinishingRunNode, type FinishingRunEdge, type FinishingCardRunDeps,
} from '@/components/vpb/ltx/finishing-card-run';
import { FINISH_HANDLES } from '@/components/vpb/muybridge-connect';
import { FINISHING_CARDS } from '@/components/vpb/finishing-cards';

const mockRun = runFinishingTool as unknown as ReturnType<typeof vi.fn>;
const ENGINE = { manifestId: 'fal-topaz-video-refine', modelId: 'topaz/starlight' };
const SPEC = FINISHING_CARDS.refine; // { name: 'Refine Details', job: 'refine' }

function deps(nodes: FinishingRunNode[], edges: FinishingRunEdge[], extra: Partial<FinishingCardRunDeps> = {}) {
    const updates: Array<{ cardId: string; patch: Record<string, unknown> }> = [];
    return {
        getNodes: () => nodes,
        getEdges: () => edges,
        updateCardData: (cardId: string, patch: Record<string, unknown>) => { updates.push({ cardId, patch }); },
        updates,
        clipFactsOfKey: () => ({}),
        ...extra,
    };
}

function nodesAndEdges(cardId: string) {
    const nodes: FinishingRunNode[] = [
        { id: cardId, data: { engine: ENGINE } },
        { id: 'clip-1', data: { mediaKey: 'shot-img:a' } },
    ];
    const edges: FinishingRunEdge[] = [{ source: 'clip-1', target: cardId, targetHandle: FINISH_HANDLES.clipIn }];
    return { nodes, edges };
}

/** A tool mock that resolves after a microtask tick, like a real network round-trip would —
 *  this is what lets a second call land WHILE the first is still in flight. */
function tickingResult(mediaKey: string) {
    return () => new Promise(resolve => {
        setTimeout(() => resolve({ mediaKey, priceQuoted: 0.2 }), 0);
    });
}

beforeEach(() => { mockRun.mockReset(); });

describe('runFinishingCard in-flight registry (TOOLS-H11)', () => {
    it('isCardRunning is true during the run and false after it resolves', async () => {
        mockRun.mockImplementation(tickingResult('finishing:refine:1'));
        const { nodes, edges } = nodesAndEdges('refine-1');
        const d = deps(nodes, edges);

        expect(isCardRunning('refine-1')).toBe(false);
        const promise = runFinishingCard(SPEC, 'refine-1', d);
        expect(isCardRunning('refine-1')).toBe(true);
        const res = await promise;
        expect(res).toEqual({ ok: true, mediaKey: 'finishing:refine:1' });
        expect(isCardRunning('refine-1')).toBe(false);
    });

    it('isCardRunning is false again after a thrown error (finally clears it)', async () => {
        mockRun.mockImplementation(() => new Promise((_resolve, reject) => {
            setTimeout(() => reject(new Error('boom')), 0);
        }));
        const { nodes, edges } = nodesAndEdges('refine-err');
        const d = deps(nodes, edges);

        const promise = runFinishingCard(SPEC, 'refine-err', d);
        expect(isCardRunning('refine-err')).toBe(true);
        const res = await promise;
        expect(res.ok).toBe(false);
        expect(isCardRunning('refine-err')).toBe(false);
    });

    it('a second runFinishingCard on the SAME card while the first is in flight is refused — no second charge', async () => {
        mockRun.mockImplementation(tickingResult('finishing:refine:2'));
        const { nodes, edges } = nodesAndEdges('refine-2');
        const d = deps(nodes, edges);

        const first = runFinishingCard(SPEC, 'refine-2', d);
        const second = await runFinishingCard(SPEC, 'refine-2', d);

        expect(second).toEqual({ ok: false, error: 'Refine Details: already being made — wait for it (no second charge).' });
        const firstRes = await first;
        expect(firstRes).toEqual({ ok: true, mediaKey: 'finishing:refine:2' });
        // The tool was only ever submitted ONCE — the second call never reached it.
        expect(mockRun).toHaveBeenCalledTimes(1);
    });

    it('different card ids never block each other', async () => {
        mockRun.mockImplementation(tickingResult('finishing:refine:3'));
        const a = nodesAndEdges('refine-a');
        const b = nodesAndEdges('refine-b');
        const dA = deps(a.nodes, a.edges);
        const dB = deps(b.nodes, b.edges);

        const runA = runFinishingCard(SPEC, 'refine-a', dA);
        const runB = runFinishingCard(SPEC, 'refine-b', dB);
        expect(isCardRunning('refine-a')).toBe(true);
        expect(isCardRunning('refine-b')).toBe(true);

        const [resA, resB] = await Promise.all([runA, runB]);
        expect(resA.ok).toBe(true);
        expect(resB.ok).toBe(true);
        expect(mockRun).toHaveBeenCalledTimes(2);
    });
});
