import { describe, it, expect, beforeEach } from 'vitest';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { registerCanvasDisconnector, registerCanvasEdgeReader } from '@/components/vpb/ltx/muybridge-handle';
import { confirmChange } from '@/lib/assistant-director/ad-change-check';

/* disconnectNodes = the SAME cut as Shift/Alt-click (getCanvasDisconnector → handleEdgesChange).
   The gold question lives in that path, so the tool never asks on its own and never calls a "No" a cut. */
const tool = AD_TOOLS.find((t) => t.key === 'disconnectNodes')!;

describe('AD disconnectNodes — one door with Shift-click', () => {
    beforeEach(() => { registerCanvasDisconnector(null); registerCanvasEdgeReader(null); });

    it('is registered and has no second question of its own', () => {
        expect(tool).toBeTruthy();
        expect(tool.destroys).toBeUndefined();
    });
    it('loud when Muybridge is closed or a card is missing', async () => {
        expect((await tool.run({ sourceNodeId: 'a', targetNodeId: 'b' })).message).toMatch(/Muybridge is not open/);
        expect((await tool.run({ sourceNodeId: 'a' })).ok).toBe(false);
    });
    it('passes both ids to the door and reports its answer', async () => {
        const seen: string[][] = [];
        registerCanvasDisconnector(async (a, b) => { seen.push([a, b]); return { ok: true, message: 'Cut the picture cable. Ctrl+Z puts it back.', meaning: 'picture' }; });
        const r = await tool.run({ sourceNodeId: 'img1', targetNodeId: 'segment-s1' });
        expect(seen).toEqual([['img1', 'segment-s1']]);
        expect(r).toMatchObject({ ok: true, data: { meaning: 'picture' } });
    });
    it('a "No" on the gold box is a fail, word for word', async () => {
        registerCanvasDisconnector(async () => ({ ok: false, message: 'Nothing cut — you said no.' }));
        expect(await tool.run({ sourceNodeId: 'segment-a', targetNodeId: 'segment-b' })).toMatchObject({ ok: false, message: 'Nothing cut — you said no.' });
    });
    it('the change check fails while the cable is still there', async () => {
        const res = { ok: true, message: 'x' };
        registerCanvasEdgeReader(() => true);
        expect((await confirmChange('disconnectNodes', { sourceNodeId: 'a', targetNodeId: 'b' }, res)).ok).toBe(false);
        registerCanvasEdgeReader(() => false);
        expect((await confirmChange('disconnectNodes', { sourceNodeId: 'a', targetNodeId: 'b' }, res)).ok).toBe(true);
    });
});
