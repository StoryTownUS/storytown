/**
 * TOOLS-AD2 — the AD sets the Merge card's OWN controls (Mode, Opacity, Edge soften, Edge grow,
 * Position x/y, Scale) through the SAME `updateCardData` door the card's `patchSettings` uses
 * (`MuybridgeMergeNode.tsx`: `updateNodeData(id, { settings: { ...settings, ...p } })` where
 * `settings = { ...DEFAULT_MERGE_SETTINGS, ...data.settings }`), validated by the card's own spec
 * (`validateMergeSettings` in `@/lib/compose-merge/merge-graph`). Each control lands exactly like
 * the card's write; a bad value is refused naming the allowed range and nothing runs; the ask
 * question names the controls being set; the help text names Merge's controls.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
    deps: null as null | Record<string, unknown>,
    runMergeCard: vi.fn(),
}));

vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<Record<string, unknown>>()),
    get getToolCardRunDeps() { return () => h.deps; },
}));
vi.mock('@/components/vpb/ltx/merge-card-run', () => ({ runMergeCard: h.runMergeCard }));

import { makeToolCard, addToolCard } from '@/lib/assistant-director/ad-muybridge-tools';
import { readToolEngines } from '@/lib/assistant-director/ad-model-tools';
import {
    DEFAULT_MERGE_SETTINGS, MAX_EDGE_GROW, MAX_EDGE_SOFTEN, type MergeSettings,
} from '@/lib/compose-merge/merge-graph';

type N = { id: string; type?: string; data?: Record<string, unknown> };
function canvas(nodes: N[]) {
    const update = vi.fn((id: string, patch: Record<string, unknown>) => {
        const n = nodes.find((x) => x.id === id);
        if (n) n.data = { ...(n.data ?? {}), ...patch };
    });
    h.deps = { getNodes: () => nodes, getEdges: () => [], updateCardData: update, clipKeyOfNode: () => undefined };
    return { update, nodes };
}

/** The card's own write, in the card's words: `patchSettings(p)` →
 *  `updateNodeData(id, { settings: { ...settings, ...p } })`, settings = defaults + stored. */
function cardWrite(stored: Partial<MergeSettings>, p: Partial<MergeSettings>) {
    const settings: MergeSettings = { ...DEFAULT_MERGE_SETTINGS, ...stored };
    return { settings: { ...settings, ...p } };
}

beforeEach(() => {
    h.deps = null;
    h.runMergeCard.mockReset();
    h.runMergeCard.mockResolvedValue({ ok: true, mediaKey: 'vault:merged', binAssetId: 'ba-1', kind: 'video' });
});

// A card that already has a non-default pick + an output size, so we prove the AD keeps them
// exactly like the card's own spread does.
const STORED: Partial<MergeSettings> = { opacity: 0.3, size: { width: 1920, height: 1080 } };

describe('TOOLS-AD2 — each Merge control set by the AD lands like the card\'s own write', () => {
    const cases: Array<[string, Record<string, unknown>, Partial<MergeSettings>]> = [
        ['Mode (card id)', { mode: 'multiply' }, { mode: 'multiply' }],
        ['Mode (card name)', { mode: 'Color dodge' }, { mode: 'color-dodge' }],
        ['Opacity', { opacity: 0.75 }, { opacity: 0.75 }],
        ['Edge soften', { edgeSoften: 12.5 }, { edgeSoften: 12.5 }],
        ['Edge grow', { edgeGrow: -8 }, { edgeGrow: -8 }],
        ['Position x', { x: 240 }, { x: 240 }],
        ['Position y', { y: -60 }, { y: -60 }],
        ['Scale', { scale: 0.5 }, { scale: 0.5 }],
    ];
    for (const [name, adSettings, cardPatch] of cases) {
        it(`${name}: AD write === card write`, async () => {
            const { update } = canvas([{ id: 'merge-1', type: 'mergeNode', data: { settings: { ...STORED } } }]);
            const r = await makeToolCard.run({ cardId: 'merge-1', settings: adSettings });
            expect(r.ok, r.message).toBe(true);
            expect(update).toHaveBeenCalledTimes(1);
            expect(update).toHaveBeenCalledWith('merge-1', cardWrite(STORED, cardPatch));
            expect(h.runMergeCard).toHaveBeenCalledTimes(1);
        });
    }

    it('all seven controls at once land like the card writing them one after another', async () => {
        const { nodes } = canvas([{ id: 'merge-1', type: 'mergeNode', data: { settings: { ...STORED } } }]);
        const all = { mode: 'screen' as const, opacity: 0.4, edgeSoften: 3, edgeGrow: 2, x: 10, y: 20, scale: 1.5 };
        const r = await makeToolCard.run({ cardId: 'merge-1', settings: all });
        expect(r.ok, r.message).toBe(true);
        let stored: Partial<MergeSettings> = { ...STORED };
        for (const [k, v] of Object.entries(all)) stored = cardWrite(stored, { [k]: v } as Partial<MergeSettings>).settings;
        expect(nodes[0].data?.settings).toEqual(stored);
        expect(r.message).toMatch(/Screen, opacity 40%, edge soften 3px, edge grow 2px, position 10x20, scale 150%/);
    });
});

describe('TOOLS-AD2 — a bad value is refused naming the allowed range; nothing written, nothing run', () => {
    const bad: Array<[string, Record<string, unknown>, RegExp]> = [
        ['opacity above 1', { opacity: 1.5 }, /opacity must be between 0 and 1/],
        ['opacity as a percent', { opacity: 50 }, /opacity must be between 0 and 1/],
        ['opacity below 0', { opacity: -0.1 }, /opacity must be between 0 and 1/],
        ['edge soften too big', { edgeSoften: MAX_EDGE_SOFTEN + 1 }, new RegExp(`edge soften must be 0 to ${MAX_EDGE_SOFTEN} pixels`)],
        ['edge soften negative', { edgeSoften: -1 }, new RegExp(`edge soften must be 0 to ${MAX_EDGE_SOFTEN} pixels`)],
        ['edge grow too big', { edgeGrow: MAX_EDGE_GROW + 1 }, new RegExp(`whole number from −${MAX_EDGE_GROW} to ${MAX_EDGE_GROW} pixels`)],
        ['edge grow not whole', { edgeGrow: 2.5 }, new RegExp(`whole number from −${MAX_EDGE_GROW} to ${MAX_EDGE_GROW} pixels`)],
        ['position not a number', { x: 'left' }, /position must be numbers/],
        ['scale zero', { scale: 0 }, /scale must be above 0 and at most 16/],
        ['scale too big', { scale: 17 }, /scale must be above 0 and at most 16/],
        ['unknown mode', { mode: 'glow' }, /not a Merge mode\. Use one of: Over, Screen, Multiply/],
        ['unknown control', { feather: 3 }, /not a Merge control\. Merge's controls: mode, opacity, edgeSoften, edgeGrow, x, y, scale/],
    ];
    for (const [name, settings, why] of bad) {
        it(name, async () => {
            const { update, nodes } = canvas([{ id: 'merge-1', type: 'mergeNode', data: { settings: { ...STORED } } }]);
            const r = await makeToolCard.run({ cardId: 'merge-1', settings });
            expect(r.ok).toBe(false);
            expect(r.message).toMatch(why);
            expect(r.message).not.toMatch(/an error occurred|try again/i);
            expect(update).not.toHaveBeenCalled();
            expect(nodes[0].data?.settings).toEqual(STORED);
            expect(h.runMergeCard).not.toHaveBeenCalled();
        });
    }
});

describe('TOOLS-AD2 — the ask question and the help text name the Merge controls', () => {
    it('the ask names the controls being set, in the card\'s words', () => {
        canvas([{ id: 'merge-1', type: 'mergeNode', data: { settings: {} } }]);
        const q = makeToolCard.ask!({ cardId: 'merge-1', settings: { mode: 'soft-light', opacity: 0.5, scale: 2 } });
        expect(q).toMatch(/Merge card/);
        expect(q).toMatch(/Soft light, opacity 50%, scale 200%/);
        expect(q).toMatch(/no charge/);
    });

    it('the ask with no settings stays the plain question', () => {
        canvas([{ id: 'merge-1', type: 'mergeNode', data: {} }]);
        expect(makeToolCard.ask!({ cardId: 'merge-1' })).toBe('Make the Merge card (foreground over background)? It runs on this computer — no charge.');
    });

    it('makeToolCard help names every Merge control and its range; never says Merge has no settings', () => {
        const d = makeToolCard.description + JSON.stringify(makeToolCard.params);
        for (const w of ['mode', 'opacity', 'edgeSoften', 'edgeGrow', 'x, y', 'scale']) expect(d).toContain(w);
        expect(d).toMatch(/opacity 0\.\.1/);
        expect(d).toMatch(/Merge:/);
        expect(d).not.toMatch(/Merge has no settings|Merge has none/i);
    });

    it('addToolCard help says the Merge card\'s controls are set through makeToolCard', () => {
        expect(addToolCard.description).toMatch(/Merge[^.]*controls[^.]*makeToolCard/);
    });

    it('readToolEngines for Merge: no engine to pick, but its own controls are named (not "nothing to set")', async () => {
        const r = await readToolEngines.run({ tool: 'merge' });
        expect(r.message).toMatch(/no engine to pick/);
        expect(r.message).toMatch(/Mode, Opacity, Edge soften, Edge grow, Position, Scale/);
        expect(r.message).toMatch(/makeToolCard/);
    });
});
