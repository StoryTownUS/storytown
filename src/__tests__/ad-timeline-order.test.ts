// t_40cabfd0 — the AD's timeline-order door is the SAME function the canvas runs.
//
// Owner's #1 rule for this job: "the AD must be able to do EVERYTHING this job
// adds, through the SAME function the button/menu calls — no AD-only copy."
//
// The gold cables on the canvas ARE the timeline's order. Drawing one calls the
// canvas's `onSequenceChange`; the AD's `setTimelineOrder` tool calls the SAME
// order function through the handle the panel registers
// (`registerTimelineOrderSetter` → `getTimelineOrderSetter`). This proves:
//   · the tool is in the AD registry (so the model can call it, and it shows in
//     the "+" capabilities menu);
//   · a `put`/`off`/`move` all land through the registered setter — never a
//     local reorder;
//   · Muybridge closed → a LOUD "open it first", never a silent success.
import { describe, it, expect, beforeEach } from 'vitest';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import {
    registerTimelineOrderSetter, getTimelineOrderSetter,
    registerMuybridgeReader, registerPlayOrderReader,
} from '@/components/vpb/ltx/muybridge-handle';
import { applyTimelineRequest } from '@/components/vpb/muybridge-wiring';

// LIVE BUG 2026-10-25: the tool numbered time-placed shots 0,1,2 and the door read those as storyboard
// shot numbers, so "the first timeline shot" moved storyboard Shot 1. The old tests used shotIndex ===
// position, which hid it. Here the storyboard numbers deliberately DON'T match the positions.
type P = { shotIndex: number; shotRowId?: string; shotLabel: string };
const SB: P[] = [
    { shotIndex: 4, shotRowId: 'sr-e', shotLabel: '5' },
    { shotIndex: 7, shotRowId: 'sr-h', shotLabel: '8' },
    { shotIndex: 9, shotRowId: 'sr-j', shotLabel: 'The conductor freezes mid-gesture.' },
];
/** The panel's door, played honestly: the reader reflects every applied change. */
function registerPanel(start: P[]) {
    const calls: unknown[] = [];
    let order = [...start];
    registerPlayOrderReader(() => order);
    registerTimelineOrderSetter((req) => {
        calls.push(req);
        const res = applyTimelineRequest(order, req);
        if (res.ok) order = res.order as P[];
        return res;
    });
    return { calls, current: () => order.map((p) => p.shotIndex) };
}
/** A timeline full of time-placed shots that must NEVER be confused with the play order. */
const decoyTimeline = () => registerMuybridgeReader((() => ({
    timeline: { id: 'tl', name: 'film' }, tracks: [], clips: [], length: 30, drafts: 0, playhead: 0,
    inPoint: null, outPoint: null, selectedClipIds: [], pictures: [], shots: [],
    segments: ['seg-a', 'seg-b', 'seg-c'].map((id, i) => ({ id, job: 'text-to-video', trackId: 't', start: i * 5, end: i * 5 + 5, status: 'done', prompt: '', engine: null, clipId: null })),
})) as never);

describe('setTimelineOrder — storyboard shots by id, through the SAME door the gold cable uses', () => {
    beforeEach(() => {
        registerTimelineOrderSetter(null);
        registerPlayOrderReader(null);
        registerMuybridgeReader(null);
    });

    it('both tools are registered; readPlayOrder is look-only', () => {
        const tool = getADTool('setTimelineOrder');
        expect(tool?.classification).toBe('reversible');
        expect(tool?.menu?.group).toBe('Direct');
        expect(getADTool('readPlayOrder')).toBeTruthy();
    });

    it('Muybridge closed → a LOUD "open it first", never a silent success', async () => {
        const res = await getADTool('setTimelineOrder')!.run({ mode: 'put', shotId: 'sr-h', goesRightAfter: 'sr-e' });
        expect(res.ok).toBe(false);
        expect(res.message).toMatch(/not open/i);
        expect(getTimelineOrderSetter()).toBeNull();
    });

    it('readPlayOrder names storyboard shots with their ids', async () => {
        registerPanel(SB);
        const res = await getADTool('readPlayOrder')!.run({});
        expect(res.ok).toBe(true);
        expect(res.message).toMatch(/1\. Storyboard Shot 5 \[sr-e\]/);
        expect(res.message).toMatch(/3\. Storyboard Shot 10 \(“The conductor freezes mid-gesture\.”\) \[sr-j\]/);
    });

    it('"put" sends the STORYBOARD numbers, never positions (the live bug)', async () => {
        const p = registerPanel(SB);
        const res = await getADTool('setTimelineOrder')!.run({ mode: 'put', shotId: 'sr-j', goesRightAfter: 'sr-e' });
        expect(res.ok).toBe(true);
        expect(p.calls).toEqual([{ mode: 'putAfter', from: 4, to: 9 }]);   // not {from:0,to:2}
        expect(p.current()).toEqual([4, 9, 7]);
        expect(res.message).toMatch(/Moved Storyboard Shot 10 \(“The conductor.*it now plays right after Storyboard Shot 5 \(checked\)/);
    });

    it('time-placed timeline shot ids are REFUSED — a different list (the live mix-up)', async () => {
        decoyTimeline();
        const p = registerPanel(SB);
        const res = await getADTool('setTimelineOrder')!.run({ mode: 'put', shotId: 'seg-b', goesRightAfter: 'seg-a' });
        expect(res.ok).toBe(false);
        expect(res.message).toMatch(/not a storyboard shot in the play order/);
        expect(res.message).toMatch(/Storyboard Shot 5 \[sr-e\]/);   // shows what IS there
        expect(p.calls).toEqual([]);                                   // nothing was asked of the door
    });

    it('"off" takes a storyboard shot out by its number', async () => {
        const p = registerPanel(SB);
        const res = await getADTool('setTimelineOrder')!.run({ mode: 'off', shotId: 'sr-h' });
        expect(res.ok).toBe(true);
        expect(p.calls).toEqual([{ mode: 'takeOff', shot: 7 }]);
        expect(p.current()).toEqual([4, 9]);
        expect(res.message).toMatch(/Storyboard Shot 8 is out/);
    });

    it('"move" sends a shot to a place (1 = first)', async () => {
        const p = registerPanel(SB);
        const res = await getADTool('setTimelineOrder')!.run({ mode: 'move', shotId: 'sr-j', position: 1 });
        expect(res.ok).toBe(true);
        expect(p.calls).toEqual([{ mode: 'move', fromIndex: 2, toIndex: 0 }]);
        expect(p.current()).toEqual([9, 4, 7]);
        expect(res.message).toMatch(/Storyboard Shot 10 .* is now number 1 of 3/);
    });

    it('a card id ("shot-7") also works when a shot has no row id', async () => {
        const p = registerPanel([{ shotIndex: 4, shotLabel: '5' }, { shotIndex: 7, shotLabel: '8' }]);
        const res = await getADTool('setTimelineOrder')!.run({ mode: 'put', shotId: 'shot-4', goesRightAfter: 'shot-7' });
        expect(res.ok).toBe(true);
        expect(p.calls).toEqual([{ mode: 'putAfter', from: 7, to: 4 }]);
    });

    it('empty play order → says so plainly', async () => {
        registerPanel([]);
        const res = await getADTool('setTimelineOrder')!.run({ mode: 'move', shotId: 'sr-e', position: 1 });
        expect(res.ok).toBe(false);
        expect(res.message).toMatch(/play order is empty/i);
    });

    it('the AD request replays identically through the canvas function', async () => {
        const p = registerPanel(SB);
        await getADTool('setTimelineOrder')!.run({ mode: 'put', shotId: 'sr-e', goesRightAfter: 'sr-h' });
        const canvas = applyTimelineRequest(SB, p.calls[0] as Parameters<typeof applyTimelineRequest>[1]);
        expect(canvas.ok).toBe(true);
        expect((canvas.order as P[]).map((x) => x.shotIndex)).toEqual(p.current());
    });

    it('"put Shot 10 after Shot 5": the MOVER is shotId, the one that stays is goesRightAfter (live flip bug)', async () => {
        const p = registerPanel(SB);                       // order 5, 8, 10
        const res = await getADTool('setTimelineOrder')!.run({ mode: 'put', shotId: 'sr-j', goesRightAfter: 'sr-e' });
        expect(res.ok).toBe(true);
        expect(p.current()).toEqual([4, 9, 7]);            // 10 lands right after 5 — not 5 after 10
    });

    it('the old backwards-prone afterShotId is REFUSED loudly, nothing sent', async () => {
        const p = registerPanel(SB);
        const res = await getADTool('setTimelineOrder')!.run({ mode: 'put', shotId: 'sr-e', afterShotId: 'sr-j' });
        expect(res.ok).toBe(false);
        expect(res.message).toMatch(/goesRightAfter/);
        expect(p.calls).toEqual([]);
    });

    it('change check: a door that reports ok but did not land the move → ok:false, never success', async () => {
        const p = registerPanel(SB);
        registerTimelineOrderSetter(() => ({ ok: true, order: SB }));   // claims success, changes nothing
        const res = await getADTool('setTimelineOrder')!.run({ mode: 'put', shotId: 'sr-e', goesRightAfter: 'sr-j' });
        expect(res.ok).toBe(false);
        expect(res.message).toMatch(/order now reads differently/);
        void p;
    });
});
