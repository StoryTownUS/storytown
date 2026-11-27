/**
 * TOOLS-D4 — `makeToolCard` can set a tool card's Settings + Output the SAME way the card's own
 * controls do: `outputFormat`/`outputQuality`/`outputTier` go through the SAME `outputPlan` /
 * `applyOutputPick` doors as the card's Output section; `settings` writes through the SAME
 * `deps.updateCardData` door the card's own Settings controls use. Picks land on the card BEFORE
 * the run function is called; an unoffered pick / unknown setting key refuses loudly and never runs.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
    deps: null as null | Record<string, unknown>,
    runFinishingCard: vi.fn(),
    resumeFinishingCard: vi.fn(),
    runMatteCard: vi.fn(),
    resumeMatteCard: vi.fn(),
    runMergeCard: vi.fn(),
}));

vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<Record<string, unknown>>()),
    get getToolCardRunDeps() { return () => h.deps; },
}));
vi.mock('@/components/vpb/ltx/finishing-card-run', () => ({
    runFinishingCard: h.runFinishingCard,
    resumeFinishingCard: h.resumeFinishingCard,
}));
vi.mock('@/components/vpb/ltx/matte-card-run', () => ({
    runMatteCard: h.runMatteCard,
    resumeMatteCard: h.resumeMatteCard,
}));
vi.mock('@/components/vpb/ltx/merge-card-run', () => ({ runMergeCard: h.runMergeCard }));
// The browser's key bag — holds a fal key, same as ad-tool-cards.test.ts.
vi.mock('@/lib/studio-bridge/browser-truth', async () => {
    const { keyFieldSet } = await import('@/lib/studio-bridge/cell-truth');
    return { browserTruthContext: () => ({ keyBag: keyFieldSet(['fal']), gpuReachable: false, today: '2026-11-07' }) };
});
// ONE fixed, documented OutputOptions block for every engine id — decouples this test from
// whatever the live grid's manifests happen to document today (GRID-OUT is bridgedev's lane).
vi.mock('@/lib/studio-bridge/output-options', () => ({
    cardSettingsFor: () => [], // TOPAZ-TRIO: no engine-own settings on the mocked engines
    cardSizeNote: () => null,
    outputOptionsFor: () => ({
        manifestId: 'x', modelId: 'y',
        formats: ['x264 (.mp4)', 'prores4444 (.mov)'],
        quality: ['low', 'medium', 'high', 'maximum'],
        tiers: ['standard', 'pro'],
    }),
}));

import { makeToolCard } from '@/lib/assistant-director/ad-muybridge-tools';

type N = { id: string; type?: string; data?: Record<string, unknown> };
function canvas(nodes: N[]) {
    const update = vi.fn((id: string, patch: Record<string, unknown>) => {
        const n = nodes.find((x) => x.id === id);
        if (n) n.data = { ...(n.data ?? {}), ...patch };
    });
    h.deps = { getNodes: () => nodes, getEdges: () => [], updateCardData: update, clipKeyOfNode: () => undefined };
    return { update, nodes };
}
const REFINE_ENGINE = { manifestId: 'fal-topaz-video-refine', modelId: 'topaz-upscale-video-generative' };
const MATTE_ENGINE = { manifestId: 'fal-bria-video-matte', modelId: 'bria-video-matte' };

beforeEach(() => {
    h.deps = null;
    h.runFinishingCard.mockReset(); h.resumeFinishingCard.mockReset();
    h.runMatteCard.mockReset(); h.resumeMatteCard.mockReset();
    h.runMergeCard.mockReset();
});

describe('makeToolCard — Settings + Output, the same doors the card\'s own controls use', () => {
    it('outputFormat the engine offers lands on the card settings BEFORE the run function is called', async () => {
        const { update, nodes } = canvas([{ id: 'refine-1', type: 'refineNode', data: { engine: REFINE_ENGINE } }]);
        let seenAtRunTime: Record<string, unknown> | undefined;
        h.runFinishingCard.mockImplementation(async (_spec: unknown, cardId: string, deps: { getNodes(): N[] }) => {
            seenAtRunTime = deps.getNodes().find((n) => n.id === cardId)?.data?.settings as Record<string, unknown>;
            return { ok: true, mediaKey: 'vault:refined' };
        });
        const r = await makeToolCard.run({ cardId: 'refine-1', outputFormat: 'x264 (.mp4)', settings: { strength: 1.4 } });
        expect(r.ok).toBe(true);
        // Written through the SAME updateCardData door the card's Output/Settings sections call.
        expect(update).toHaveBeenCalledWith('refine-1', { settings: expect.objectContaining({ outputFormat: 'x264 (.mp4)', strength: 1.4 }) });
        // Landed on the node BEFORE runFinishingCard ran — never after.
        expect(seenAtRunTime).toEqual(expect.objectContaining({ outputFormat: 'x264 (.mp4)', strength: 1.4 }));
        // The SAME settings object the run function sees — no second, divergent copy.
        expect(nodes[0].data?.settings).toEqual(seenAtRunTime);
        expect(r.message).toMatch(/strength 1\.40/);
        expect(r.message).toMatch(/MP4 H\.264/i);
    });

    it('an outputFormat the engine does NOT offer → ok:false, names what IS offered, run door NOT called', async () => {
        canvas([{ id: 'refine-1', type: 'refineNode', data: { engine: REFINE_ENGINE } }]);
        const r = await makeToolCard.run({ cardId: 'refine-1', outputFormat: 'webm' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/doesn't offer format "webm"/i);
        expect(r.message).toMatch(/MP4 H\.264/i);
        expect(h.runFinishingCard).not.toHaveBeenCalled();
    });

    it('an unknown settings key → ok:false naming the card\'s real settings, run door NOT called', async () => {
        canvas([{ id: 'refine-1', type: 'refineNode', data: { engine: REFINE_ENGINE } }]);
        const r = await makeToolCard.run({ cardId: 'refine-1', settings: { bogus: 1 } });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/"bogus" is not a setting/i);
        expect(r.message).toMatch(/strength/);
        expect(r.message).toMatch(/width/);
        expect(h.runFinishingCard).not.toHaveBeenCalled();
    });

    it('an upscale card (no strength/prompt) refuses an unknown settings key naming only width, height', async () => {
        canvas([{ id: 'upscale-1', type: 'upscaleNode', data: { engine: REFINE_ENGINE } }]);
        const r = await makeToolCard.run({ cardId: 'upscale-1', settings: { strength: 1 } });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/"strength" is not a setting/i);
        expect(r.message).toMatch(/width, height/);
    });

    it('a Merge card has no Output section — an Output pick is refused, nothing run', async () => {
        canvas([{ id: 'merge-1', type: 'mergeNode', data: {} }]);
        const r = await makeToolCard.run({ cardId: 'merge-1', outputFormat: 'x264 (.mp4)' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/no Output picks/i);
    });

    it('the AD-accepted Merge settings keys equal the controls the card itself draws (merge-graph is the ONE spec)', async () => {
        const { MERGE_SETTINGS_KEYS_FOR_TEST } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const { DEFAULT_MERGE_SETTINGS } = await import('@/lib/compose-merge/merge-graph');
        // DEFAULT_MERGE_SETTINGS is the SAME object MuybridgeMergeNode.tsx reads for its settings
        // shape (mode/opacity/edgeSoften/edgeGrow/x/y/scale) — no 'size' control on the card.
        expect(new Set(MERGE_SETTINGS_KEYS_FOR_TEST)).toEqual(new Set(Object.keys(DEFAULT_MERGE_SETTINGS)));
    });

    it('Merge opacity 150 (out of 0..1 range) is refused naming the range, nothing run', async () => {
        canvas([{ id: 'merge-1', type: 'mergeNode', data: {} }]);
        const r = await makeToolCard.run({ cardId: 'merge-1', settings: { opacity: 150 } });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/opacity must be between 0 and 1/i);
        expect(h.runMergeCard).not.toHaveBeenCalled();
    });

    it('an unknown Merge mode is refused listing the real modes, nothing run', async () => {
        canvas([{ id: 'merge-1', type: 'mergeNode', data: {} }]);
        const r = await makeToolCard.run({ cardId: 'merge-1', settings: { mode: 'glow' } });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/not a Merge mode/i);
        expect(r.message).toMatch(/Over/);
        expect(r.message).toMatch(/Screen/);
        expect(h.runMergeCard).not.toHaveBeenCalled();
    });

    it('a Merge mode given by its card name ("Soft light") is stored as the card id (soft-light)', async () => {
        const { update } = canvas([{ id: 'merge-1', type: 'mergeNode', data: {} }]);
        h.runMergeCard.mockResolvedValue({ ok: true, mediaKey: 'vault:m', binAssetId: 'ba-2', kind: 'video' });
        const r = await makeToolCard.run({ cardId: 'merge-1', settings: { mode: 'Soft light' } });
        expect(r.ok).toBe(true);
        expect(update).toHaveBeenCalledWith('merge-1', { settings: expect.objectContaining({ mode: 'soft-light' }) });
    });

    it('an unknown Merge setting key is refused naming the real Merge controls', async () => {
        canvas([{ id: 'merge-1', type: 'mergeNode', data: {} }]);
        const r = await makeToolCard.run({ cardId: 'merge-1', settings: { bogus: 1 } });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/not a Merge control/i);
        expect(r.message).toMatch(/mode/);
        expect(r.message).toMatch(/opacity/);
    });

    it('a valid Merge set patches exactly the same data keys the card\'s own onChange writes, before the run', async () => {
        const { update, nodes } = canvas([{ id: 'merge-1', type: 'mergeNode', data: {} }]);
        let seenAtRunTime: Record<string, unknown> | undefined;
        h.runMergeCard.mockImplementation(async (cardId: string, deps: { getNodes(): { id: string; data?: Record<string, unknown> }[] }) => {
            seenAtRunTime = deps.getNodes().find((n) => n.id === cardId)?.data?.settings as Record<string, unknown>;
            return { ok: true, mediaKey: 'vault:merged', binAssetId: 'ba-1', kind: 'video' };
        });
        const r = await makeToolCard.run({ cardId: 'merge-1', settings: { mode: 'screen', opacity: 0.5, scale: 2 } });
        expect(r.ok).toBe(true);
        // Written through the SAME updateCardData door MuybridgeMergeNode's patchSettings uses.
        expect(update).toHaveBeenCalledWith('merge-1', { settings: expect.objectContaining({ mode: 'screen', opacity: 0.5, scale: 2 }) });
        // Landed on the node BEFORE runMergeCard ran.
        expect(seenAtRunTime).toEqual(expect.objectContaining({ mode: 'screen', opacity: 0.5, scale: 2 }));
        expect(nodes[0].data?.settings).toEqual(seenAtRunTime);
        expect(r.message).toMatch(/screen/i);
        expect(r.message).toMatch(/opacity 50%/i);
        expect(r.message).toMatch(/scale 200%/i);
    });

    it('a Matte card: outputQuality the engine offers lands on settings BEFORE runMatteCard runs', async () => {
        const { update } = canvas([{ id: 'matte-1', type: 'matteNode', data: { engine: MATTE_ENGINE } }]);
        h.runMatteCard.mockResolvedValue({ ok: true, mediaKey: 'vault:m' });
        const r = await makeToolCard.run({ cardId: 'matte-1', outputQuality: 'maximum' });
        expect(r.ok).toBe(true);
        expect(update).toHaveBeenCalledWith('matte-1', { settings: expect.objectContaining({ outputQuality: 'maximum' }) });
        expect(h.runMatteCard).toHaveBeenCalledTimes(1);
        expect(r.message).toMatch(/maximum/i);
    });

    it('an outputQuality the engine does not offer on a Matte card refuses before billing', async () => {
        canvas([{ id: 'matte-1', type: 'matteNode', data: { engine: MATTE_ENGINE } }]);
        const r = await makeToolCard.run({ cardId: 'matte-1', outputQuality: 'ultra' });
        expect(r.ok).toBe(false);
        expect(h.runMatteCard).not.toHaveBeenCalled();
    });

    it('the ask question names the requested picks before the director approves', () => {
        canvas([{ id: 'refine-1', type: 'refineNode', data: { engine: REFINE_ENGINE } }]);
        const q = makeToolCard.ask!({ cardId: 'refine-1', outputFormat: 'prores4444 (.mov)', settings: { strength: 1.4 } });
        expect(q).toMatch(/strength 1\.4/);
        expect(q).toMatch(/prores/i);
    });
});
