import { describe, it, expect, beforeEach } from 'vitest';
import { useSegments } from '../stores/segment-store';
import { boxClickSelection, boxesInRange, resolveShotDeletion, type Segment } from '../lib/segments';

/* ─── Shot boxes are not clips: their group selection + deletion (t_134bc6b6) ───────────
   The owner: "I cannot select them all and delete — that's a glitch."
   These tests cover BOTH halves of the fix: the store's selection (replace/add/toggle/
   clear, by id) and the pure rules the timeline uses for a click, a marquee and Delete. */

const mk = (id: string, over: Partial<Segment> = {}): Segment => ({
    id, timelineId: 'tl', trackId: 'tV1', start: 0, duration: 5, job: 'text-to-video',
    source: { kind: 'words' }, prompt: '', status: 'empty', createdAt: 1, updatedAt: 1, ...over,
});

describe('segment-store: selecting shot boxes', () => {
    beforeEach(() => {
        // A store with no persistence and no leftover selection.
        useSegments.setState({ projectId: 'p1', segments: [mk('s1'), mk('s2'), mk('s3')], selectedIds: [], openId: null });
    });

    it('select(ids, replace) holds exactly those ids', () => {
        useSegments.getState().select(['s1', 's2']);
        expect(useSegments.getState().selectedIds).toEqual(['s1', 's2']);
        useSegments.getState().select(['s3']);
        expect(useSegments.getState().selectedIds).toEqual(['s3']);
    });

    it('add keeps what was already selected; toggle flips one id and keeps the rest', () => {
        const st = () => useSegments.getState();
        st().select(['s1']);
        st().select(['s2'], 'add');
        expect(st().selectedIds.sort()).toEqual(['s1', 's2']);
        st().select(['s1'], 'toggle');   // was selected → off
        expect(st().selectedIds).toEqual(['s2']);
        st().select(['s1'], 'toggle');   // was off → on
        expect(st().selectedIds.sort()).toEqual(['s1', 's2']);
    });

    it('an id selected twice never appears twice (identity by id)', () => {
        useSegments.getState().select(['s1', 's1', 's2'], 'add');
        expect(useSegments.getState().selectedIds).toEqual(['s1', 's2']);
    });

    it('clearSelection empties it; removing a segment drops it from the selection', () => {
        const st = () => useSegments.getState();
        st().select(['s1', 's2']);
        st().remove('s1');
        expect(st().selectedIds).toEqual(['s2']);
        st().clearSelection();
        expect(st().selectedIds).toEqual([]);
    });

    it('the selection is never written to disk (a selection is not part of the film)', () => {
        const writes: string[] = [];
        const orig = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k: string, v: string) { writes.push(k); return orig.call(this, k, v); };
        try {
            useSegments.getState().select(['s1', 's2']);
            useSegments.getState().clearSelection();
        } finally {
            Storage.prototype.setItem = orig;
        }
        expect(writes.some((k) => k.includes('selected'))).toBe(false);
    });
});

describe('click / marquee / delete rules for shot boxes', () => {
    it('a plain click replaces the selection with the clicked box (empty ids = clear)', () => {
        expect(boxClickSelection(['s1', 's2'], ['s3'], false)).toEqual(['s3']);
        expect(boxClickSelection(['s1', 's2'], [], false)).toEqual([]);
    });

    it('Shift/Ctrl-click (additive) toggles the clicked box and keeps the rest', () => {
        expect(boxClickSelection(['s1'], ['s2'], true).sort()).toEqual(['s1', 's2']);
        expect(boxClickSelection(['s1', 's2'], ['s1'], true)).toEqual(['s2']);
    });

    const segs = [
        mk('a', { start: 0, duration: 4, trackId: 'V1' }),
        mk('b', { start: 6, duration: 4, trackId: 'V1' }),
        mk('c', { start: 6, duration: 4, trackId: 'V2' }),
        mk('done', { start: 6, duration: 4, trackId: 'V1', clipId: 'clip1', status: 'done' }),  // not a box
    ];
    const rows: Record<string, { top: number; bottom: number }> = { V1: { top: 0, bottom: 40 }, V2: { top: 40, bottom: 80 } };
    const rowOf = (id: string) => rows[id] ?? null;

    it('a marquee takes only the boxes over its time range AND its row band', () => {
        expect(boxesInRange(segs, 'tl', 5, 12, 0, 40, rowOf)).toEqual(['b']);       // V1 only
        expect(boxesInRange(segs, 'tl', 5, 12, 0, 80, rowOf).sort()).toEqual(['b', 'c']); // both rows
        expect(boxesInRange(segs, 'tl', 0, 3, 0, 40, rowOf)).toEqual(['a']);
        expect(boxesInRange(segs, 'tl', 0, 12, 200, 300, rowOf)).toEqual([]);      // below every row
    });

    it('a box that already became a clip is never marquee-selected (placeholders only)', () => {
        expect(boxesInRange(segs, 'tl', 0, 12, 0, 80, rowOf)).not.toContain('done');
    });

    it('Delete skips a box on a LOCKED track and a box that is still MAKING (loud, not silent)', () => {
        const list = [mk('ok'), mk('locked', { trackId: 'LOCKED' }), mk('busy', { status: 'generating' })];
        const r = resolveShotDeletion(list, ['ok', 'locked', 'busy', 'ghost'], { isTrackLocked: (t) => t === 'LOCKED' });
        expect(r.toDelete).toEqual(['ok']);       // 'ghost' is gone, 'locked' is skipped, 'busy' is skipped
        expect(r.locked).toEqual(['locked']);
        expect(r.generating).toEqual(['busy']);
    });

    it('a locked track only shields its own boxes (the rest of the selection still goes)', () => {
        const list = [mk('a', { trackId: 'V1' }), mk('b', { trackId: 'V1' }), mk('c', { trackId: 'V2' })];
        const r = resolveShotDeletion(list, ['a', 'b', 'c'], { isTrackLocked: (t) => t === 'V2' });
        expect(r.toDelete.sort()).toEqual(['a', 'b']);
        expect(r.locked).toEqual(['c']);
    });

    it('a box that is already gone is ignored, never counted as deleted', () => {
        const r = resolveShotDeletion([mk('a')], ['a', 'nope']);
        expect(r.toDelete).toEqual(['a']);
    });
});
