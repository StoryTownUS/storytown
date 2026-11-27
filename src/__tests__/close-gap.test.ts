/* ═══════════════════════════════════════════════════════════════
   Delete gap closes on ITS track only, and moves the shot boxes with
   their clips (t_c11f8c70; plan `muybridge-send-to-timeline.md` rules 11–13).

   These are the PURE rules of `planCloseGap` — no editor, no store, no DOM:
   (a) only the gap's track slides
   (b) a linked sound on A1 slides with its V1 clip
   (c) free music (not linked) does not move
   (d) the shot box moves with its clip
   (e) a slide that would land on a clip that does not move → refused, with a reason
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect } from 'vitest';
import {
    planCloseGap,
    type GapClip,
    type GapSegment,
    type GapRange,
    type LinkedOf,
} from '@/vendor/ltx-editor/frontend/views/editor/close-gap';

// V1 = trackIndex 0, A1 = trackIndex 1.
const clip = (over: Partial<GapClip> & { id: string }): GapClip => ({
    trackIndex: 0, startTime: 0, duration: 4, ...over,
});

// The selected hole: a 2 s hole on V1, [4, 6).
const GAP: GapRange = { trackIndex: 0, startTime: 4, endTime: 6 };

// No links at all — the default for the plain cases.
const NO_LINKS: LinkedOf = () => [];

// A linkedOf that pairs the ids inside each group (symmetric).
const pairs = (...groups: string[][]): LinkedOf => (id) => {
    const out: string[] = [];
    for (const g of groups) if (g.includes(id)) for (const other of g) if (other !== id) out.push(other);
    return out;
};

const startOf = (r: { ok: true; clips: GapClip[] }, id: string): number =>
    r.clips.find((c) => c.id === id)!.startTime;

describe('planCloseGap', () => {
    it('(a) slides only the clips on the gap\'s track, never the other tracks', () => {
        const clips: GapClip[] = [
            clip({ id: 'v1-a', trackIndex: 0, startTime: 0 }),              // before the gap — stays
            clip({ id: 'v1-b', trackIndex: 0, startTime: 6, duration: 3 }), // after — slides 2 s
            clip({ id: 'a1-a', trackIndex: 1, startTime: 0 }),              // other track — must NOT move
            clip({ id: 'a1-b', trackIndex: 1, startTime: 6, duration: 3 }), // other track — must NOT move
        ];
        const r = planCloseGap(clips, [], GAP, NO_LINKS);
        expect(r.ok).toBe(true);
        if (!r.ok) return;

        expect(startOf(r, 'v1-a')).toBe(0);
        expect(startOf(r, 'v1-b')).toBe(4);  // 6 − 2
        expect(startOf(r, 'a1-a')).toBe(0);
        expect(startOf(r, 'a1-b')).toBe(6);  // untouched — this was the bug that shipped
    });

    it('(b) a linked sound on A1 slides with its V1 clip', () => {
        const clips: GapClip[] = [
            clip({ id: 'v1-x', trackIndex: 0, startTime: 6, duration: 4 }),
            clip({ id: 'a1-x', trackIndex: 1, startTime: 6, duration: 4 }), // the shot's own sound
        ];
        const r = planCloseGap(clips, [], GAP, pairs(['v1-x', 'a1-x']));
        expect(r.ok).toBe(true);
        if (!r.ok) return;

        expect(startOf(r, 'v1-x')).toBe(4); // the clip on the gap's track
        expect(startOf(r, 'a1-x')).toBe(4); // its linked partner came along, even on A1
    });

    it('(c) free music on another track does NOT move', () => {
        const clips: GapClip[] = [
            clip({ id: 'v1-x', trackIndex: 0, startTime: 6, duration: 4 }),
            clip({ id: 'score', trackIndex: 1, startTime: 6, duration: 20 }), // unlinked music
        ];
        const r = planCloseGap(clips, [], GAP, pairs(['v1-x', 'a1-x'])); // 'score' is in no pair
        expect(r.ok).toBe(true);
        if (!r.ok) return;

        expect(startOf(r, 'v1-x')).toBe(4);
        expect(startOf(r, 'score')).toBe(6); // music stays where it is
    });

    it('(d) the shot box moves with its clip, by id', () => {
        const clips: GapClip[] = [
            clip({ id: 'v1-x', trackIndex: 0, startTime: 6, duration: 4 }),
        ];
        const segments: GapSegment[] = [
            { id: 'shot-1', clipId: 'v1-x', start: 6, duration: 4 }, // the box over that clip
            { id: 'shot-2', clipId: 'other', start: 6, duration: 2 }, // a box on a clip that did not slide
            { id: 'shot-3', start: 6, duration: 2 },                  // a draft box (no clip)
        ];
        const r = planCloseGap(clips, segments, GAP, NO_LINKS);
        expect(r.ok).toBe(true);
        if (!r.ok) return;

        expect(r.segmentMoves).toEqual([{ id: 'shot-1', start: 4, end: 8 }]);
    });

    it('(e) refuses — with a reason — when a slide would land on a clip that does not move', () => {
        // V1 keeps a clip at [2, 5): it starts before gap.end (6) so it does NOT slide, but the
        // clip after the gap slides 6 → 4 and would sit on top of it.
        const clips: GapClip[] = [
            clip({ id: 'v1-keep', trackIndex: 0, startTime: 2, duration: 3 }),
            clip({ id: 'v1-slide', trackIndex: 0, startTime: 6, duration: 4 }),
        ];
        const r = planCloseGap(clips, [], GAP, NO_LINKS);
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.reason.toLowerCase()).toContain('overlap');
    });

    it('(e2) a linked partner dragged onto a clip that stays put is also refused', () => {
        // The V1 clip after the gap slides 6 → 4 and drags its A1 partner with it; that partner
        // would land on A1 clip 'a1-keep' which does not move.
        const clips: GapClip[] = [
            clip({ id: 'v1-x', trackIndex: 0, startTime: 6, duration: 4 }),
            clip({ id: 'a1-x', trackIndex: 1, startTime: 6, duration: 4 }),
            clip({ id: 'a1-keep', trackIndex: 1, startTime: 0, duration: 5 }), // [0,5) — in the way
        ];
        const r = planCloseGap(clips, [], GAP, pairs(['v1-x', 'a1-x']));
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.reason.toLowerCase()).toContain('overlap');
    });

    it('is a valid no-op when nothing sits after the gap', () => {
        const clips: GapClip[] = [clip({ id: 'v1-a', trackIndex: 0, startTime: 0, duration: 4 })];
        const r = planCloseGap(clips, [], GAP, NO_LINKS);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.clips).toEqual(clips);
        expect(r.segmentMoves).toEqual([]);
    });

    it('keeps identity by id — clips are matched by id, never array position', () => {
        const clips: GapClip[] = [
            clip({ id: 'a1-b', trackIndex: 1, startTime: 6, duration: 3 }),
            clip({ id: 'v1-b', trackIndex: 0, startTime: 6, duration: 3 }),
        ];
        const r = planCloseGap(clips, [], GAP, NO_LINKS);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        // Array order is untouched; only the id's value changed.
        expect(r.clips.map((c) => c.id)).toEqual(['a1-b', 'v1-b']);
        expect(startOf(r, 'a1-b')).toBe(6);
        expect(startOf(r, 'v1-b')).toBe(4);
    });

    it('never mutates its arguments', () => {
        const clips: GapClip[] = [clip({ id: 'v1-b', trackIndex: 0, startTime: 6, duration: 3 })];
        const snapshot = JSON.parse(JSON.stringify(clips));
        planCloseGap(clips, [], GAP, NO_LINKS);
        expect(clips).toEqual(snapshot);
    });
});
