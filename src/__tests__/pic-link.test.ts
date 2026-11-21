import { describe, it, expect } from 'vitest';
import { pairPiecesWithPictures, unlinkPictureFromSegment, linkPictureToSegment, type Segment } from '../lib/segments';

/* ─── Picture link (t_cfaee312, 2026-10-21) ────────────────────────────────────────────────
   THE owner rule: "Create shots" gives piece 1 storyboard picture 1, piece 2 picture 2… in
   STORY order. That picture becomes the shot's FIRST FRAME (seg.firstKey — a durable MediaKey,
   never blob:). More pieces than pictures → the extra boxes stay empty. More pictures → the
   leftovers stay on the canvas. A picture already used as some shot's first frame is skipped.
   Pairing is by id only, never array position. */

const piece = (id: string, start: number) => ({ id, start });
const pic = (id: string, key: string) => ({ id, key });

const pairs = (m: Map<string, { pictureId: string; key: string }>) =>
    [...m.entries()].map(([pieceId, v]) => `${pieceId}→${v.pictureId}`);

describe('pairPiecesWithPictures', () => {
    it('3 pieces / 5 pictures → piece 1,2,3 get pictures 1,2,3 (leftovers stay on the canvas)', () => {
        const m = pairPiecesWithPictures(
            [piece('p1', 0), piece('p2', 5), piece('p3', 10)],
            [pic('shot-0', 'k0'), pic('shot-1', 'k1'), pic('shot-2', 'k2'), pic('shot-3', 'k3'), pic('shot-4', 'k4')],
            new Set(),
        );
        expect(m.size).toBe(3);
        expect(pairs(m)).toEqual(['p1→shot-0', 'p2→shot-1', 'p3→shot-2']);
        expect(m.get('p1')).toEqual({ pictureId: 'shot-0', key: 'k0' });
        expect(m.get('p3')).toEqual({ pictureId: 'shot-2', key: 'k2' });
    });

    it('5 pieces / 2 pictures → 2 linked, 3 boxes stay empty', () => {
        const m = pairPiecesWithPictures(
            [piece('p1', 0), piece('p2', 5), piece('p3', 10), piece('p4', 15), piece('p5', 20)],
            [pic('shot-0', 'k0'), pic('shot-1', 'k1')],
            new Set(),
        );
        expect(m.size).toBe(2);
        expect(pairs(m)).toEqual(['p1→shot-0', 'p2→shot-1']);
        expect(m.has('p3')).toBe(false);
        expect(m.has('p4')).toBe(false);
        expect(m.has('p5')).toBe(false);
    });

    it('skips a picture already used as some shot\'s first frame', () => {
        const m = pairPiecesWithPictures(
            [piece('p1', 0), piece('p2', 5)],
            [pic('shot-0', 'k0'), pic('shot-1', 'k1'), pic('shot-2', 'k2')],
            new Set(['k0']),
        );
        expect(pairs(m)).toEqual(['p1→shot-1', 'p2→shot-2']);
    });

    it('pairs unsorted pieces by start (story order), never array position', () => {
        const m = pairPiecesWithPictures(
            [piece('late', 20), piece('first', 0), piece('mid', 10)],
            [pic('shot-0', 'k0'), pic('shot-1', 'k1'), pic('shot-2', 'k2')],
            new Set(),
        );
        expect(pairs(m)).toEqual(['first→shot-0', 'mid→shot-1', 'late→shot-2']);
    });

    it('skips pictures with no saved key (a blob:/empty key is not durable)', () => {
        const m = pairPiecesWithPictures(
            [piece('p1', 0), piece('p2', 5)],
            [pic('shot-0', ''), pic('shot-1', 'k1')],
            new Set(),
        );
        expect(pairs(m)).toEqual(['p1→shot-1']);
    });
});

/* ─── Unlink picture (t_1e3e9718, 2026-10-21 — Picture link part B) ────────────────────────
   ONE action, TWO doors (the shot box's right-click menu, and the AD handle): the picture stops
   driving the shot. firstKey + pictureId go; everything else about the shot stays exactly as it
   was — identity, position, length, status, its clip. Nothing to unlink = null, so the caller
   can say "no picture" instead of claiming a change it didn't make. */
describe('unlinkPictureFromSegment', () => {
    const shot = (over: Partial<Segment> = {}): Segment => ({
        id: 'shot-3', timelineId: 'tl', trackId: 'trk', start: 2, duration: 4,
        job: 'text-to-video', source: { kind: 'words' }, prompt: 'a lighthouse',
        status: 'ready', createdAt: 1, updatedAt: 1, ...over,
    });

    it('clears firstKey AND pictureId, and touches nothing else', () => {
        const next = unlinkPictureFromSegment(shot({ firstKey: 'shot-img:p:s', pictureId: 'shot-3' }), 999);
        expect(next).not.toBeNull();
        expect('firstKey' in (next as Segment)).toBe(false);
        expect('pictureId' in (next as Segment)).toBe(false);
        expect(next).toMatchObject({
            id: 'shot-3', timelineId: 'tl', trackId: 'trk', start: 2, duration: 4,
            job: 'text-to-video', prompt: 'a lighthouse', status: 'ready', updatedAt: 999,
        });
    });

    it('returns null when the shot has no picture at all (nothing to unlink)', () => {
        expect(unlinkPictureFromSegment(shot(), 999)).toBeNull();
    });

    it('clears a firstKey that was set by hand (no pictureId) — the frame still stops driving', () => {
        const next = unlinkPictureFromSegment(shot({ firstKey: 'shot-img:p:s' }), 999);
        expect(next).not.toBeNull();
        expect('firstKey' in (next as Segment)).toBe(false);
    });

    it('is pure — the shot it was given is not mutated', () => {
        const before = shot({ firstKey: 'k', pictureId: 'shot-3' });
        unlinkPictureFromSegment(before, 999);
        expect(before.firstKey).toBe('k');
        expect(before.pictureId).toBe('shot-3');
    });

    it('unlinking twice: the second call is a no-op (null)', () => {
        const once = unlinkPictureFromSegment(shot({ firstKey: 'k', pictureId: 'shot-3' }), 999) as Segment;
        expect(unlinkPictureFromSegment(once, 1000)).toBeNull();
    });
});

/* ─── Swap: drag a picture onto a shot box (t_a173c42f, 2026-10-21 — Picture link part C) ────
   THE owner rule: a storyboard PICTURE card dropped on a shot box becomes that box's FIRST FRAME,
   replacing any picture it had. firstKey + pictureId both move to the new picture; nothing else
   about the shot changes. A blob: key is not durable media (house law) — it must THROW, loudly,
   so nothing can quietly persist a dead URL as a shot's first frame. */
describe('linkPictureToSegment', () => {
    const shot = (over: Partial<Segment> = {}): Segment => ({
        id: 'shot-3', timelineId: 'tl', trackId: 'trk', start: 2, duration: 4,
        job: 'text-to-video', source: { kind: 'words' }, prompt: 'a lighthouse',
        status: 'ready', createdAt: 1, updatedAt: 1, ...over,
    });

    it('sets BOTH fields (firstKey + pictureId) and touches nothing else', () => {
        const next = linkPictureToSegment(shot(), { id: 'shot-9', key: 'shot-img:p:s' }, 999);
        expect(next).toMatchObject({
            firstKey: 'shot-img:p:s', pictureId: 'shot-9', updatedAt: 999,
            id: 'shot-3', timelineId: 'tl', trackId: 'trk', start: 2, duration: 4,
            job: 'text-to-video', prompt: 'a lighthouse', status: 'ready',
        });
        // pure — the shot handed in is not mutated
        const before = shot();
        linkPictureToSegment(before, { id: 'shot-9', key: 'shot-img:p:s' }, 999);
        expect(before.firstKey).toBeUndefined();
        expect(before.pictureId).toBeUndefined();
    });

    it('replaces the picture the shot already had (swap, not add)', () => {
        const next = linkPictureToSegment(shot({ firstKey: 'old-key', pictureId: 'shot-old' }), { id: 'shot-new', key: 'new-key' }, 1000);
        expect(next.firstKey).toBe('new-key');
        expect(next.pictureId).toBe('shot-new');
    });

    it('throws on a blob: key (not durable media — house law) and on an empty key', () => {
        expect(() => linkPictureToSegment(shot(), { id: 'shot-9', key: 'blob:http://x/abc' })).toThrow();
        expect(() => linkPictureToSegment(shot(), { id: 'shot-9', key: '' })).toThrow();
    });
});
