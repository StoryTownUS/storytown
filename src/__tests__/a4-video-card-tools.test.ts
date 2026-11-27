/* A4 (2026-11-08): a loose VIDEO card on the canvas takes the SAME tool cards a shot does
   (Upscale, Matte, Merge, Grade, Refine Details, Decompression) — from its own + menu and the AD. */
import { describe, it, expect } from 'vitest';
import { planToolCardForCard, planToolCardForClip } from '@/components/vpb/ltx/tool-card-door';
import { clipKeyOfToolInput } from '@/components/vpb/ltx/tool-card-clip-key';
import { FINISH_HANDLES, MATTE_HANDLES, MERGE_HANDLES } from '@/components/vpb/muybridge-connect';

const video = { id: 'card-v1', type: 'cardNode', position: { x: 100, y: 50 }, measured: { width: 300, height: 200 }, data: { motionState: { videoUrl: 'blob:x' } } };
const binVideo = { id: 'import-bin-1', type: 'importNode', position: { x: 0, y: 600 }, data: { mediaType: 'video', mediaKey: 'media:abc' } };
const binPicture = { id: 'import-bin-2', type: 'importNode', position: { x: 0, y: 900 }, data: { mediaType: 'image' } };

describe('A4 · tool cards on a loose video card', () => {
    it('Upscale lands beside the video card, wired from it into the clip input', () => {
        const r = planToolCardForCard('upscale', 'card-v1', [video]);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.node.type).toBe('upscaleNode');
        expect(r.node.position.x).toBeGreaterThan(400);
        expect(r.edge.source).toBe('card-v1');
        expect(r.edge.target).toBe(r.node.id);
        expect(r.edge.targetHandle).toBe(FINISH_HANDLES.clipIn);
    });
    it('Matte and Merge wire to their own clip inputs', () => {
        const m = planToolCardForCard('matte', 'card-v1', [video]);
        const g = planToolCardForCard('merge', 'card-v1', [video]);
        expect(m.ok && m.edge.targetHandle).toBe(MATTE_HANDLES.clipIn);
        expect(g.ok && g.edge.targetHandle).toBe(MERGE_HANDLES.fgIn);
    });
    it('a second card steps down instead of stacking', () => {
        const a = planToolCardForCard('upscale', 'card-v1', [video]);
        if (!a.ok) throw new Error(a.error);
        const b = planToolCardForCard('grade', 'card-v1', [video, { ...a.node, measured: { width: 300, height: 280 } }]);
        expect(b.ok && b.node.position.y).toBeGreaterThan(a.node.position.y);
    });
    it('refuses plainly: missing card, or a card that is not a video card', () => {
        const gone = planToolCardForCard('upscale', 'nope', [video]);
        expect(gone.ok).toBe(false);
        const notCard = planToolCardForCard('upscale', 'prompt-1', [{ id: 'prompt-1', type: 'promptNode', position: { x: 0, y: 0 } }]);
        expect(notCard.ok).toBe(false);
    });
    it('a loose Bin video (import card) takes it too; a Bin picture is refused plainly', () => {
        const v = planToolCardForCard('upscale', 'import-bin-1', [binVideo]);
        expect(v.ok && v.edge.source).toBe('import-bin-1');
        const p = planToolCardForCard('upscale', 'import-bin-2', [binPicture]);
        expect(p.ok).toBe(false);
        if (!p.ok) expect(p.error).toMatch(/Edit picture/);
    });
    it('the tool card can read the Bin video it is wired to (durable key, never a blob)', () => {
        expect(clipKeyOfToolInput('import-bin-1', [binVideo], { segments: [], getClipKey: () => undefined, shotRows: [] } as never)).toBe('media:abc');
        expect(clipKeyOfToolInput('import-bin-2', [binPicture], { segments: [], getClipKey: () => undefined, shotRows: [] } as never)).toBeUndefined();
    });
    it('a Bin video with no saved mediaType still counts as a video (live bug: it read as a picture)', () => {
        const placed = { id: 'import-bin-3', type: 'importNode', position: { x: 0, y: 0 }, data: { mediaKey: 'edit-take-video:p:1-x' } };
        expect(planToolCardForCard('upscale', 'import-bin-3', [placed]).ok).toBe(true);
    });
    it('the shot door still works the same', () => {
        const shot = { id: 'segment-s1', type: 'segmentNode', position: { x: 0, y: 0 } };
        const r = planToolCardForClip('upscale', 'clip-1', [shot], [{ id: 's1', clipId: 'clip-1' }]);
        expect(r.ok && r.edge.source).toBe('segment-s1');
    });
});
