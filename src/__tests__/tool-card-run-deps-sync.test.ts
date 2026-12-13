/**
 * TOOLS-H6 — the AD's "pick engine + output on a tool card, then run" loses the pick because
 * `makeToolCard` writes the engine via `deps.updateCardData` then IMMEDIATELY re-reads the card via
 * `deps.getNodes()` in the same call. Before the fix, `updateCardData` only called `setNodes(prev =>
 * ...)` (React state) with no synchronous write to the ref `getNodes()` actually reads — so a
 * `setNodes` that does not apply synchronously (exactly what React does outside of a batched event,
 * which is how an async AD tool call runs) left `getNodes()` reading the node from BEFORE the patch.
 * For FlashVSR + ProRes 4444 this surfaced as a false "this engine doesn't offer any format picks."
 *
 * This test drives `makeToolCard.run({cardId, engine, outputFormat})` end to end (mocking only the
 * run door, `runFinishingCard`) against deps built by the real `makeToolCardRunDeps` with a
 * DEFERRED `setNodes` (queues instead of applying) — the exact shape of the bug. It must FAIL before
 * the `tool-card-run-deps.ts` fix (false "doesn't offer any format picks") and PASS after.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
    deps: null as null | Record<string, unknown>,
    runFinishingCard: vi.fn(),
    resumeFinishingCard: vi.fn(),
}));

vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<Record<string, unknown>>()),
    getToolCardRunDeps: () => h.deps,
}));
vi.mock('@/components/vpb/ltx/finishing-card-run', () => ({
    runFinishingCard: h.runFinishingCard,
    resumeFinishingCard: h.resumeFinishingCard,
}));
// Browser holds a fal key, so the FlashVSR grid cell resolves usable:true (same pattern as
// ad-tool-cards.test.ts) — never gate this test on a real key bag.
vi.mock('@/lib/studio-bridge/browser-truth', async () => {
    const { keyFieldSet } = await import('@/lib/studio-bridge/cell-truth');
    return { browserTruthContext: () => ({ keyBag: keyFieldSet(['fal']), gpuReachable: false, today: '2026-11-08' }) };
});

import { makeToolCard } from '@/lib/assistant-director/ad-muybridge-tools';
import { makeToolCardRunDeps } from '@/components/vpb/ltx/tool-card-run-deps';

type N = { id: string; type?: string; data?: Record<string, unknown> };

/** Builds a deferred `setNodes`: it does NOT apply to `nodesRef.current` itself (that is the whole
 *  point — it stands in for React's real, non-synchronous `setNodes`). Only `makeToolCardRunDeps`'s
 *  own ref write may update `nodesRef.current` before this ever runs. */
function deferredSetNodes(queued: { calls: N[][] }) {
    return (next: N[]) => { queued.calls.push(next); };
}

const FLASHVSR_ENGINE_ID = 'fal-flashvsr-plus|flashvsr-plus';
const PRORES_WIRE_ID = 'PRORES4444 (.mov)'; // FlashVSR's own wire word for ProRes 4444 (fal-upres-upscalers.ts FlashVSR+ outputOptions.formats)

describe('TOOLS-H6: makeToolCard engine + output pick survives the stale nodesRef read', () => {
    let nodesRef: { current: N[] };
    let edgesRef: { current: never[] };
    let queued: { calls: N[][] };

    beforeEach(() => {
        h.runFinishingCard.mockReset();
        h.resumeFinishingCard.mockReset();
        nodesRef = { current: [{ id: 'c1', type: 'upscaleNode', data: {} }] };
        edgesRef = { current: [] };
        queued = { calls: [] };
        const deps = makeToolCardRunDeps(nodesRef, edgesRef, deferredSetNodes(queued), () => undefined);
        h.deps = deps;
    });

    it('updateCardData writes nodesRef.current synchronously, even though setNodes is deferred', () => {
        const deps = h.deps as unknown as { getNodes(): N[]; updateCardData(id: string, patch: Record<string, unknown>): void };
        deps.updateCardData('c1', { engine: { manifestId: 'fal-flashvsr-plus', modelId: 'flashvsr-plus' } });
        // getNodes() must see the patch RIGHT NOW — before setNodes (queued, never applied here) lands.
        const nodeNow = deps.getNodes().find((n) => n.id === 'c1');
        expect(nodeNow?.data?.engine).toEqual({ manifestId: 'fal-flashvsr-plus', modelId: 'flashvsr-plus' });
        expect(queued.calls.length).toBe(1); // setNodes was still called — just not relied on for the read-back
    });

    it('makeToolCard({cardId, engine, outputFormat}) does NOT say "doesn\'t offer any format picks"', async () => {
        h.runFinishingCard.mockResolvedValue({ ok: true, mediaKey: 'mk-1' });
        const r = await makeToolCard.run({ cardId: 'c1', kind: 'upscale', engine: FLASHVSR_ENGINE_ID, outputFormat: PRORES_WIRE_ID });
        expect(r.message).not.toMatch(/doesn't offer any format picks/);
        expect(r.ok).toBe(true);
    });

    it('the ProRes pick reaches the run door (card settings carry it BEFORE runFinishingCard is called)', async () => {
        h.runFinishingCard.mockImplementation(async (_spec, cardId: string, deps: { getNodes(): N[] }) => {
            // The run door reads the card through the SAME deps.getNodes() — the settings patch
            // (written by the engine-pick + output-pick branches, both via updateCardData) must
            // already be visible here, in the SAME call, not just after a later re-render.
            const node = deps.getNodes().find((n) => n.id === cardId);
            expect(node?.data?.settings).toMatchObject({ outputFormat: PRORES_WIRE_ID });
            return { ok: true, mediaKey: 'mk-1' };
        });
        const r = await makeToolCard.run({ cardId: 'c1', kind: 'upscale', engine: FLASHVSR_ENGINE_ID, outputFormat: PRORES_WIRE_ID });
        expect(r.ok).toBe(true);
        expect(h.runFinishingCard).toHaveBeenCalledTimes(1);
    });
});
