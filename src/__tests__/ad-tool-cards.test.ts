/**
 * TOOLS-D2 — the AD adds and makes Tool cards (Matte / Merge) with the canvas's OWN functions.
 * One action, two doors: addToolCard = the timeline menu's Tools row (getToolCardAdder),
 * makeToolCard = the card's "Make it" button (runMatteCard / resumeMatteCard / runMergeCard).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
    adder: null as null | ((kind: 'matte' | 'merge', clipId: string) => unknown),
    deps: null as null | Record<string, unknown>,
    noDoor: false,
    runMatteCard: vi.fn(),
    resumeMatteCard: vi.fn(),
    runMergeCard: vi.fn(),
    runFinishingCard: vi.fn(),
    resumeFinishingCard: vi.fn(),
}));

vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<Record<string, unknown>>()),
    getToolCardAdder: () => h.adder,
    get getToolCardRunDeps() { return h.noDoor ? undefined : () => h.deps; },
}));
vi.mock('@/components/vpb/ltx/matte-card-run', () => ({
    runMatteCard: h.runMatteCard,
    resumeMatteCard: h.resumeMatteCard,
}));
vi.mock('@/components/vpb/ltx/merge-card-run', () => ({ runMergeCard: h.runMergeCard }));
vi.mock('@/components/vpb/ltx/finishing-card-run', () => ({
    runFinishingCard: h.runFinishingCard,
    resumeFinishingCard: h.resumeFinishingCard,
}));
// The browser's key bag (Settings → Keys) — this test's browser holds a fal key unless a test says otherwise.
const keys = vi.hoisted(() => ({ names: ['fal'] as string[] }));
vi.mock('@/lib/studio-bridge/browser-truth', async () => {
    const { keyFieldSet } = await import('@/lib/studio-bridge/cell-truth');
    return { browserTruthContext: () => ({ keyBag: keyFieldSet(keys.names), gpuReachable: false, today: '2026-11-07' }) };
});

import { addToolCard, makeToolCard, TOOL_CARD_KINDS } from '@/lib/assistant-director/ad-muybridge-tools';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { MEDIA_CHECKED } from '@/lib/assistant-director/ad-change-check';
import { FINISHING_KINDS } from '@/components/vpb/finishing-cards';

type N = { id: string; type?: string; data?: Record<string, unknown> };
function canvas(nodes: N[]) {
    const update = vi.fn((id: string, patch: Record<string, unknown>) => {
        const n = nodes.find((x) => x.id === id);
        if (n) n.data = { ...(n.data ?? {}), ...patch };
    });
    h.deps = { getNodes: () => nodes, getEdges: () => [], updateCardData: update, clipKeyOfNode: () => undefined };
    return update;
}
const BRIA = { manifestId: 'fal-bria-video-matte', modelId: 'bria-video-matte' };

beforeEach(() => {
    h.adder = null; h.deps = null;
    h.runMatteCard.mockReset(); h.resumeMatteCard.mockReset(); h.runMergeCard.mockReset();
    h.runFinishingCard.mockReset(); h.resumeFinishingCard.mockReset();
});

describe('addToolCard — the timeline menu Tools row door', () => {
    it('calls the registered adder with kind + clipId and returns the card id', async () => {
        const adder = vi.fn(() => ({ ok: true as const, cardId: 'matte-1' }));
        h.adder = adder;
        const r = await addToolCard.run({ kind: 'matte', clipId: 'clip-7' });
        expect(adder).toHaveBeenCalledWith('matte', 'clip-7');
        expect(r.ok).toBe(true);
        expect((r.data as { cardId: string }).cardId).toBe('matte-1');
    });
    it('canvas not open → loud failure, never a generic error', async () => {
        const r = await addToolCard.run({ kind: 'merge', clipId: 'clip-7' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/canvas/i);
        expect(r.message).not.toMatch(/an error occurred/i);
    });
    it('adder refuses (unknown clip) → its own text, loudly', async () => {
        h.adder = () => ({ ok: false as const, error: 'There is no clip "clip-x" on the timeline.' });
        const r = await addToolCard.run({ kind: 'merge', clipId: 'clip-x' });
        expect(r.ok).toBe(false);
        expect(r.message).toContain('There is no clip "clip-x" on the timeline.');
    });
    it('adds only: reversible, no destroys question', () => {
        expect(addToolCard.classification).toBe('reversible');
        expect(addToolCard.destroys).toBeUndefined();
    });
    it('kind enum is matte, merge, grade + the finishing kinds (+ change = a Change it card, AD-CHANGE-IT) — never a hand list', () => {
        expect(TOOL_CARD_KINDS).toEqual(['matte', 'merge', 'grade', ...FINISHING_KINDS]);
        expect(addToolCard.params.find((p) => p.id === 'kind')?.options).toEqual(['matte', 'merge', 'grade', ...FINISHING_KINDS, 'change']);
    });
    it.each(['refine', 'upscale', 'decompress'] as const)('kind %s calls the adder with that kind', async (kind) => {
        const adder = vi.fn(() => ({ ok: true as const, cardId: `${kind}-1` }));
        h.adder = adder as unknown as typeof h.adder;
        const r = await addToolCard.run({ kind, clipId: 'clip-7' });
        expect(adder).toHaveBeenCalledWith(kind, 'clip-7');
        expect(r.ok).toBe(true);
        expect((r.data as { cardId: string }).cardId).toBe(`${kind}-1`);
    });
    it('a bad kind is refused loudly', async () => {
        const r = await addToolCard.run({ kind: 'reframe', clipId: 'clip-7' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/kind must be one of/i);
    });
});

describe('makeToolCard — the card\'s Make it button door', () => {
    it('is a spending tool (costly → ask-first) and its result is media-checked', () => {
        expect(makeToolCard.classification).toBe('costly');
        expect(MEDIA_CHECKED.has('makeToolCard')).toBe(true);
    });
    it('both tools are registered in AD_TOOLS', () => {
        expect(getADTool('addToolCard')).toBe(addToolCard);
        expect(getADTool('makeToolCard')).toBe(makeToolCard);
        expect(AD_TOOLS.filter((t) => t.key === 'makeToolCard')).toHaveLength(1);
    });
    it('a matte card calls the SAME runMatteCard with the canvas deps', async () => {
        canvas([{ id: 'matte-1', type: 'matteNode', data: { engine: BRIA } }]);
        h.runMatteCard.mockResolvedValue({ ok: true, mediaKey: 'vault:abc' });
        const r = await makeToolCard.run({ cardId: 'matte-1' });
        expect(h.runMatteCard).toHaveBeenCalledTimes(1);
        expect(h.runMatteCard.mock.calls[0][0]).toBe('matte-1');
        expect(h.runMatteCard.mock.calls[0][1]).toBe(h.deps);
        expect(r.ok).toBe(true);
        expect((r.data as { video: { mediaKey: string } }).video.mediaKey).toBe('vault:abc');
    });
    it('pending → "still being made", job kept, never "failed"', async () => {
        canvas([{ id: 'matte-1', type: 'matteNode', data: { engine: BRIA } }]);
        h.runMatteCard.mockResolvedValue({ ok: 'pending' });
        const r = await makeToolCard.run({ cardId: 'matte-1' });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/still being made/i);
        expect(r.message).not.toMatch(/fail/i);
        expect(r.data).not.toHaveProperty('video');
    });
    it('a card already waiting on a paid job is CHECKED (resume), never run again (no second charge)', async () => {
        canvas([{ id: 'matte-1', type: 'matteNode', data: { engine: BRIA, pending: { jobId: 'j1' } } }]);
        h.resumeMatteCard.mockResolvedValue({ ok: 'pending' });
        const r = await makeToolCard.run({ cardId: 'matte-1' });
        expect(h.runMatteCard).not.toHaveBeenCalled();
        expect(h.resumeMatteCard).toHaveBeenCalledWith('matte-1', h.deps);
        expect(r.message).toMatch(/still being made/i);
    });
    it('a merge card calls the SAME runMergeCard', async () => {
        canvas([{ id: 'merge-1', type: 'mergeNode', data: {} }]);
        h.runMergeCard.mockResolvedValue({ ok: true, mediaKey: 'vault:m', binAssetId: 'ba-1', kind: 'video' });
        const r = await makeToolCard.run({ cardId: 'merge-1' });
        expect(h.runMergeCard).toHaveBeenCalledWith('merge-1', h.deps);
        expect(r.ok).toBe(true);
        expect((r.data as { video: { mediaKey: string; binAssetId: string } }).video).toEqual({ mediaKey: 'vault:m', binAssetId: 'ba-1' });
    });
    it('the card\'s own failure text reaches the model and the director', async () => {
        canvas([{ id: 'merge-1', type: 'mergeNode', data: {} }]);
        h.runMergeCard.mockResolvedValue({ ok: false, error: 'Merge: this card needs a foreground clip — connect one to the Foreground port.' });
        const r = await makeToolCard.run({ cardId: 'merge-1' });
        expect(r.ok).toBe(false);
        expect(r.message).toContain('needs a foreground clip');
    });
    it('canvas not open → loud failure', async () => {
        const r = await makeToolCard.run({ cardId: 'matte-1' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/canvas/i);
    });
    it('canvas build without the Make-it door → the true reason (never "canvas isn\'t open"), nothing run', async () => {
        h.noDoor = true;
        try {
            const r = await makeToolCard.run({ cardId: 'matte-1' });
            expect(r.ok).toBe(false);
            expect(r.message).toMatch(/press its Make it button yourself/);
            expect(r.message).not.toMatch(/isn't open/);
            expect(h.runMatteCard).not.toHaveBeenCalled();
        } finally { h.noDoor = false; }
    });
    it('an engine named by the AD is set on the card the same way the card\'s pill does', async () => {
        const update = canvas([{ id: 'matte-1', type: 'matteNode', data: {} }]);
        h.runMatteCard.mockResolvedValue({ ok: true, mediaKey: 'vault:abc' });
        await makeToolCard.run({ cardId: 'matte-1', engine: 'fal-veed-video-matte|veed-video-matte' });
        // TOOLS-AD5: the pill's patch is engineSwitchPatch — engine + settings with Output picks cleared + error gone.
        expect(update).toHaveBeenCalledWith('matte-1', { engine: { manifestId: 'fal-veed-video-matte', modelId: 'veed-video-matte' }, settings: {}, error: undefined });
    });
    it('an engine the grid does not offer for mattes → refused, card not run', async () => {
        canvas([{ id: 'matte-1', type: 'matteNode', data: {} }]);
        const r = await makeToolCard.run({ cardId: 'matte-1', engine: 'fal-made-up|nope' });
        expect(r.ok).toBe(false);
        expect(h.runMatteCard).not.toHaveBeenCalled();
    });
    it('an engine this browser can\'t run (no key) → the grid\'s own reason, card not run', async () => {
        keys.names = [];
        try {
            canvas([{ id: 'matte-1', type: 'matteNode', data: {} }]);
            const r = await makeToolCard.run({ cardId: 'matte-1', engine: 'fal-veed-video-matte|veed-video-matte' });
            expect(r.ok).toBe(false);
            expect(r.message).toMatch(/fal key/i);
            expect(h.runMatteCard).not.toHaveBeenCalled();
        } finally { keys.names = ['fal']; }
    });
    it('the ask names the engine before a matte is paid for (the price is the gate\'s card line, H-RUN-95)', () => {
        canvas([{ id: 'matte-1', type: 'matteNode', data: { engine: BRIA } }]);
        const q = makeToolCard.ask!({ cardId: 'matte-1' });
        expect(q).toContain('Bria Remove Background');
        expect(q).toMatch(/paid job/);
    });
    it('the ask for a merge card says it costs nothing (it runs on this computer)', () => {
        canvas([{ id: 'merge-1', type: 'mergeNode', data: {} }]);
        expect(makeToolCard.ask!({ cardId: 'merge-1' })).toMatch(/no charge/i);
    });
    it('a decompress card with no engine returns the grid\'s own decompress engine list (fal-ltx-decompression)', async () => {
        canvas([{ id: 'decompress-1', type: 'decompressNode', data: {} }]);
        h.runFinishingCard.mockResolvedValue({ ok: false, error: 'Decompression: pick an engine first.' });
        const r = await makeToolCard.run({ cardId: 'decompress-1' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/pick an engine/i);
        expect(r.message).toContain('fal-ltx-decompression');
    });
    it('a refine card calls the SAME runFinishingCard with the canvas deps', async () => {
        canvas([{ id: 'refine-1', type: 'refineNode', data: { engine: { manifestId: 'fal-topaz-video-refine', modelId: 'topaz-upscale-video-generative' } } }]);
        h.runFinishingCard.mockResolvedValue({ ok: true, mediaKey: 'vault:refined' });
        const r = await makeToolCard.run({ cardId: 'refine-1' });
        expect(h.runFinishingCard).toHaveBeenCalledTimes(1);
        expect(r.ok).toBe(true);
        expect((r.data as { video: { mediaKey: string } }).video.mediaKey).toBe('vault:refined');
    });
    it('an upscale card pending → "still being made", kept on the card', async () => {
        canvas([{ id: 'upscale-1', type: 'upscaleNode', data: { engine: { manifestId: 'fal-ltx-decompression', modelId: 'ltx-2-3-quality-decompression' } } }]);
        h.runFinishingCard.mockResolvedValue({ ok: 'pending' });
        const r = await makeToolCard.run({ cardId: 'upscale-1' });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/still being made/i);
        expect(r.data).not.toHaveProperty('video');
    });
    it('a decompress card already waiting on a paid job is CHECKED (resume), never run again', async () => {
        canvas([{ id: 'decompress-1', type: 'decompressNode', data: { engine: { manifestId: 'fal-ltx-decompression', modelId: 'ltx-2-3-quality-decompression' }, pending: { jobId: 'j1' } } }]);
        h.resumeFinishingCard.mockResolvedValue({ ok: 'pending' });
        const r = await makeToolCard.run({ cardId: 'decompress-1' });
        expect(h.runFinishingCard).not.toHaveBeenCalled();
        expect(h.resumeFinishingCard).toHaveBeenCalledTimes(1);
        expect(r.message).toMatch(/still being made/i);
    });
});
