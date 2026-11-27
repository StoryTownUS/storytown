// t_40cabfd0 — GOLD = the timeline, drawn on the canvas, BOTH DOORS.
//
// Owner rule (the owner): the gold 'sequence' cables on the Muybridge canvas ARE
// the timeline's order — the same data, drawn. They are DERIVED, never stored:
//   · Shots ON the timeline get gold cables in timeline order (video track 1,
//     by start time).
//   · Shots NOT on the timeline have NO gold. A STORYBOARD INGREDIENT (an
//     imported picture, a shot nobody has made yet) is not on the timeline, so
//     it draws nothing — importing pictures must produce NO auto-made cables.
//   · Reorder/remove a clip → gold redraws at once (it only reads the order).
//
// Both doors run the SAME function (`applyTimelineRequest`):
//   · the canvas/timeline UI (draw a gold cable, drag a clip, delete a cable)
//   · the 1st AD (the `setTimelineOrder` tool → the registered setter)
//
// Identity is the shot index, NEVER array position. A refused request is
// `ok:false` with a plain reason — never a silent no-op.
import { describe, it, expect } from 'vitest';
import {
    applyTimelineRequest, applyPutAfter, applyTakeOff, applyTimelineMove,
    onTimelineShotIndexes,
} from '@/components/vpb/muybridge-wiring';

/** A timeline row: identity is `shotIndex`, `label` is only for readable asserts. */
const row = (shotIndex: number, label: string) => ({ shotIndex, label });

describe('applyTimelineRequest — the ONE order door (both doors, one function)', () => {
    it('putAfter (a gold cable A→B) places B right after A', () => {
        const prev = [row(0, 'A'), row(1, 'B'), row(2, 'C')];
        const res = applyTimelineRequest(prev, { mode: 'putAfter', from: 0, to: 2 });
        expect(res.ok).toBe(true);
        expect(res.order.map(r => r.label)).toEqual(['A', 'C', 'B']);
    });

    it('the SAME function serves a number[] order (the canvas speaks indices)', () => {
        const res = applyTimelineRequest([0, 1, 2], { mode: 'putAfter', from: 0, to: 2 });
        expect(res.ok).toBe(true);
        expect(res.order).toEqual([0, 2, 1]);
    });

    it('takeOff removes a shot (only ever called after the user confirms)', () => {
        const prev = [row(0, 'A'), row(1, 'B'), row(2, 'C')];
        const res = applyTimelineRequest(prev, { mode: 'takeOff', shot: 1 });
        expect(res.ok).toBe(true);
        expect(res.order.map(r => r.label)).toEqual(['A', 'C']);
    });

    it('move sends a shot to a place (the timeline drag door)', () => {
        const prev = [row(0, 'A'), row(1, 'B'), row(2, 'C')];
        const res = applyTimelineRequest(prev, { mode: 'move', fromIndex: 2, toIndex: 0 });
        expect(res.ok).toBe(true);
        expect(res.order.map(r => r.label)).toEqual(['C', 'A', 'B']);
    });

    it('a request that changes nothing is REFUSED loudly, never a silent no-op', () => {
        const prev = [row(0, 'A'), row(1, 'B')];
        expect(applyTimelineRequest(prev, { mode: 'putAfter', from: 1, to: 0 }).ok).toBe(true);
        const self = applyTimelineRequest(prev, { mode: 'putAfter', from: 0, to: 0 });
        expect(self.ok).toBe(false);
        expect(self.reason).toMatch(/cannot follow itself/i);
        expect(self.order).toBe(prev);   // untouched

        const missing = applyTimelineRequest(prev, { mode: 'takeOff', shot: 9 });
        expect(missing.ok).toBe(false);
        expect(missing.reason).toMatch(/not on the timeline/i);

        const trailing = applyTimelineRequest(prev, { mode: 'move', fromIndex: 0, toIndex: 0 });
        expect(trailing.ok).toBe(false);
    });

    it('an unknown mode is refused, never treated as a no-op', () => {
        const prev = [row(0, 'A')];
        const res = applyTimelineRequest(prev, { mode: 'nonsense' } as never);
        expect(res.ok).toBe(false);
        expect(res.order).toBe(prev);
    });

    it('identity is shotIndex, never array position — the same order comes back reshuffled', () => {
        // Same three shots, different array order: the RESULT depends only on the
        // shot they name, so `putAfter 0 → 2` always yields the same cut.
        const prev = [row(2, 'C'), row(0, 'A'), row(1, 'B')];
        const res = applyTimelineRequest(prev, { mode: 'putAfter', from: 0, to: 2 });
        expect(res.ok).toBe(true);
        // A then C then B (regardless of where they sat in the array)
        expect(res.order.map(r => r.shotIndex)).toEqual([0, 2, 1]);
    });
});

describe('the pure helpers the door is built from agree with it', () => {
    it('applyPutAfter / applyTakeOff / applyTimelineMove are the single source', () => {
        const a = [row(0, 'A'), row(1, 'B'), row(2, 'C')];
        expect(applyPutAfter(a, 0, 2).map(r => r.label)).toEqual(['A', 'C', 'B']);
        expect(applyTakeOff(a, 0).map(r => r.label)).toEqual(['B', 'C']);
        expect(applyTimelineMove(a, 0, 2).map(r => r.label)).toEqual(['B', 'C', 'A']);
    });
});

describe('which shots are ON the timeline → which draw gold (storyboard import = none)', () => {
    // `keyByShotRowId` is the shot's picture key (shotRows[].media.imageRef),
    // the canvas's own shot↔segment path.
    const keyByShotRowId = new Map([
        ['row-0', 'shot-img:A'],
        ['row-1', 'shot-img:B'],
        ['row-2', 'shot-img:C'],
    ]);
    const ordered = [
        { shotIndex: 0, shotRowId: 'row-0' },
        { shotIndex: 1, shotRowId: 'row-1' },
        { shotIndex: 2, shotRowId: 'row-2' },
    ];

    it('a STORYBOARD IMPORT (pictures, no clips) yields NO gold — the owner rule', () => {
        // Imported ingredients: segments exist but nobody has made them (no clipId).
        const imported = [
            { clipId: undefined, firstKey: 'shot-img:A' },
            { clipId: undefined, firstKey: 'shot-img:B' },
            { clipId: undefined, firstKey: 'shot-img:C' },
        ];
        expect(onTimelineShotIndexes(ordered, imported, keyByShotRowId)).toEqual([]);
    });

    it('only shots that have a CLIP on the timeline get gold — in timeline order', () => {
        const segs = [
            { clipId: 'clip-a', firstKey: 'shot-img:A' },   // shot 0 is made
            { clipId: undefined, firstKey: 'shot-img:B' },  // shot 1 is NOT
            { clipId: 'clip-c', firstKey: 'shot-img:C' },   // shot 2 is made
        ];
        expect(onTimelineShotIndexes(ordered, segs, keyByShotRowId)).toEqual([0, 2]);
    });

    it('a segment with a clip but no picture key is not a shot on the timeline', () => {
        const segs = [{ clipId: 'clip-x', firstKey: null }];
        expect(onTimelineShotIndexes(ordered, segs, keyByShotRowId)).toEqual([]);
    });

    it('a shot with no shotRowId (or no picture) is never gold', () => {
        const noRow = [{ shotIndex: 0 }, { shotIndex: 1, shotRowId: 'row-1' }];
        const segs = [{ clipId: 'clip-a', firstKey: 'shot-img:A' }, { clipId: 'clip-b', firstKey: 'shot-img:B' }];
        expect(onTimelineShotIndexes(noRow, segs, keyByShotRowId)).toEqual([1]);
    });
});
