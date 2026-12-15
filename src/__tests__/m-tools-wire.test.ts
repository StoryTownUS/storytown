/* M-TOOLS-WIRE (2026-11-08): the tool cards are one list in clip-tools.ts and every clip menu
   (timeline clip right-click, shot card right-click, shot Properties grid) adds the card through the
   ONE adder — never "not working yet" for a tool that works. */
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { readFileSync } from 'fs';
import { CLIP_TOOLS, RUNS_HINT } from '@/lib/clip-tools';

const toast = vi.fn();
vi.mock('@/stores/toast-store', () => ({ useToastStore: { getState: () => ({ showToast: toast }) } }));
const red = vi.fn();
vi.mock('@/hooks/use-app-toast', () => ({ appToast: { error: (...a: unknown[]) => red(...a), warning: vi.fn(), success: vi.fn(), info: vi.fn() } }));
const adder = vi.fn();
const landed = vi.fn();
vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<object>()),
    getToolCardAdder: () => adder,
    landCardAndShow: (id: string) => landed(id),
}));

const byId = (id: string) => CLIP_TOOLS.find((t) => t.id === id)!;

describe('clip tools that are tool cards', () => {
    it('Upscale, Refine Details, Matte, Fix Compression, Merge and Grade are wired card tools', () => {
        const cards = Object.fromEntries(CLIP_TOOLS.filter((t) => t.card).map((t) => [t.id, t.card]));
        expect(cards).toEqual({ upscale: 'upscale', refine: 'refine', matte: 'matte', merge: 'merge', grade: 'grade', decompress: 'decompress' });
        for (const t of CLIP_TOOLS.filter((x) => x.card)) {
            expect(t.wired).toBe(true);
            expect(t.runs).toBe('card');
            expect(RUNS_HINT[t.runs]).toMatch(/tool card/);
        }
    });
});

describe('addToolCardToClip', () => {
    beforeEach(() => { toast.mockReset(); adder.mockReset(); red.mockReset(); landed.mockReset(); });
    // the menu module's cold import alone takes ~4.6 s — under a loaded machine the first test timed out at 5 s (2026-12-15)
    beforeAll(() => import('@/components/vpb/ltx/StoryTownMenuItems'), 30_000);

    it('adds the card wired to the clip through the one adder', async () => {
        const { addToolCardToClip } = await import('@/components/vpb/ltx/StoryTownMenuItems');
        adder.mockReturnValue({ ok: true, cardId: 'upscale-1' });
        expect(addToolCardToClip(byId('upscale'), 'clip-9')).toBe(true);
        expect(adder).toHaveBeenCalledWith('upscale', 'clip-9');
        expect(toast.mock.calls[0][0]).toMatch(/Added a Upscale card|Added an? Upscale card/);
        expect(toast.mock.calls[0][1]).toBe('success');
        expect(landed).toHaveBeenCalledWith('upscale-1');   // owner 2026-12-08: the Canvas comes forward with the card
    });

    it('a shot not made yet is a loud red line (the Bell logs it), nothing added', async () => {
        const { addToolCardToClip } = await import('@/components/vpb/ltx/StoryTownMenuItems');
        expect(addToolCardToClip(byId('matte'), undefined)).toBe(true);
        expect(adder).not.toHaveBeenCalled();
        expect(red.mock.calls[0][0]).toBe('Matte: Make the shot first — a tool changes a finished clip.');
        expect(landed).not.toHaveBeenCalled();
    });

    it('the adder refusing is shown loud, never a success', async () => {
        const { addToolCardToClip } = await import('@/components/vpb/ltx/StoryTownMenuItems');
        adder.mockReturnValue({ ok: false, error: 'This shot isn’t open on the canvas — open Muybridge to add a tool to it.' });
        addToolCardToClip(byId('grade'), 'clip-1');
        expect(red).toHaveBeenCalledTimes(1);
        expect(toast).not.toHaveBeenCalled();
    });

    it('a tool that is not a card is left to the caller', async () => {
        const { addToolCardToClip } = await import('@/components/vpb/ltx/StoryTownMenuItems');
        expect(addToolCardToClip(byId('new-take'), 'clip-1')).toBe(false);
        expect(adder).not.toHaveBeenCalled();
    });

    it('a working tool reached where it has no runner says where it runs, never "not working yet"', async () => {
        const { notConnectedYet } = await import('@/components/vpb/ltx/StoryTownMenuItems');
        notConnectedYet(byId('restyle'));
        expect(toast.mock.calls[0][0]).not.toMatch(/not working yet/);
        expect(toast.mock.calls[0][0]).toMatch(/timeline/);
    });
});

describe('all three clip menus use the one door', () => {
    const src = (p: string) => readFileSync(`src/components/vpb/${p}`, 'utf8');
    it.each(['ltx/StoryTownMenuItems.tsx', 'GraphContextMenu.tsx', 'SegmentSettings.tsx'])('%s calls addToolCardToClip', (p) => {
        expect(src(p)).toMatch(/addToolCardToClip\(t, /);
    });
    it('the timeline menu has no second "Tools" list of the same cards', () => {
        expect(src('ltx/StoryTownMenuItems.tsx')).not.toMatch(/<Label>Tools<\/Label>/);
    });
});

describe('a second tool card on the same shot does not land on top of the first', () => {
    it('steps down past an existing card at the spot', async () => {
        const { planToolCardForClip } = await import('@/components/vpb/ltx/tool-card-door');
        const shot = { id: 'segment-s1', type: 'segmentNode', position: { x: 0, y: 0 }, measured: { width: 300, height: 200 }, data: {} };
        const segs = [{ id: 's1', clipId: 'c1' }];
        const first = planToolCardForClip('upscale', 'c1', [shot] as never, segs as never);
        if (!first.ok) throw new Error(first.error);
        const placed = { ...first.node, measured: { width: 300, height: 260 } };
        const second = planToolCardForClip('upscale', 'c1', [shot, placed] as never, segs as never);
        if (!second.ok) throw new Error(second.error);
        expect(second.node.position.x).toBe(first.node.position.x);
        expect(second.node.position.y).toBe(first.node.position.y + 260 + 24);
    });
});
