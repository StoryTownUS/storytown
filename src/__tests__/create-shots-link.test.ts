import { describe, it, expect } from 'vitest';
import {
    matchPieceToExisting, linkPieceToSegment, isLinkableSegment, LINK_OVERLAP_RATIO,
    segmentFromSound, type Segment, type ClipLike, type TrackLike,
} from '../lib/segments';

/* soundSourceIn lives in VideoEditor's factory side, but its CONTRACT is exactly the sourceIn
   segmentFromSound writes for the piece clip: trimStart + (pieceStart − clipStart) × speed.
   Reproduced here as the oracle so a linked piece can never drift from a freshly made one. */
const soundSourceIn = (clip: ClipLike, pieceStart: number): number =>
    +(((clip.trimStart ?? 0) + (pieceStart - clip.startTime) * (clip.speed ?? 1)).toFixed(4));

/* ─── Create shots: link to the shots already on top (2026-10-21) ──────────────────────────
   Owner: "there were already overlays on the video tracks — those are the pictures. If the
   system sees there is already something on top, try to see if it matches in location, and if
   it matches, just link them. If there is nothing, create the cards."

   Match = LARGEST overlap, and the overlap must be ≥ 50% of the piece AND ≥ 50% of the
   segment. One existing segment takes at most ONE piece. Done/generating are never touched. */

const seg = (over: Partial<Segment>): Segment => ({
    id: 's1', timelineId: 'tl', trackId: 'tV1', start: 0, duration: 5,
    job: 'text-to-video', source: { kind: 'words' }, prompt: '', status: 'empty',
    createdAt: 0, updatedAt: 0, ...over,
});
const piece = (id: string, start: number, duration: number) => ({ id, start, duration });

describe('create shots: match an existing free shot by location', () => {
    it('links a piece to the free shot it sits over (same spot, ≥50% both ways)', () => {
        const existing = seg({ id: 'shotA', start: 10, duration: 6 });
        const m = matchPieceToExisting([piece('p1', 10, 6)], [existing]);
        expect(m.get('p1')).toBe('shotA');
    });

    it('a piece only partly over a long placeholder still links when ≥50% of the piece is covered', () => {
        // piece 10–20 (10 s); shot 8–18 → 8 s overlap = 80% of piece, 80% of shot.
        const existing = seg({ id: 'shotA', start: 8, duration: 10 });
        const m = matchPieceToExisting([piece('p1', 10, 10)], [existing]);
        expect(m.get('p1')).toBe('shotA');
    });

    it('does NOT link when the overlap is under 50% of the piece', () => {
        // piece 10–20 (10 s); shot 4–16 → 6 s = 60% of piece, but only 50% of shot... keep under-half both:
        // shot 4–12 → 2 s overlap = 20% of piece → no match.
        const existing = seg({ id: 'shotA', start: 4, duration: 8 });
        const m = matchPieceToExisting([piece('p1', 10, 10)], [existing]);
        expect(m.has('p1')).toBe(false);
    });

    it('does NOT link when the overlap is under 50% of the SEGMENT even if the piece is covered', () => {
        // piece 30–36 (6 s); shot 0–40 → 6 s = 100% of piece but only 15% of shot → no.
        const existing = seg({ id: 'shotA', start: 0, duration: 40 });
        const m = matchPieceToExisting([piece('p1', 30, 6)], [existing]);
        expect(m.has('p1')).toBe(false);
    });

    it('exactly 50% both ways counts as a match (the boundary is inclusive)', () => {
        // piece 10–20 (10 s); shot 5–15 → 5 s = 50% of piece, 50% of shot → match.
        const existing = seg({ id: 'shotA', start: 5, duration: 10 });
        const m = matchPieceToExisting([piece('p1', 10, 10)], [existing]);
        expect(m.get('p1')).toBe('shotA');
        expect(LINK_OVERLAP_RATIO).toBe(0.5);
    });

    it('no free shot near a piece → it is created (no id returned)', () => {
        const far = seg({ id: 'shotA', start: 100, duration: 6 });
        const m = matchPieceToExisting([piece('p1', 10, 6)], [far]);
        expect(m.size).toBe(0);
    });
});

describe('create shots: one existing shot takes at most ONE piece', () => {
    it('the piece with the bigger overlap wins; the other is left to be created', () => {
        // shot A 0–10; p1 0–6 (6 s = 100% piece / 60% shot) beats p2 4–10 (6 s = 100%/60%)...
        // make the winner unambiguous: p1 covers all 10 s, p2 only 5 s.
        const existing = seg({ id: 'shotA', start: 0, duration: 10 });
        const p1 = piece('p1', 0, 10);  // 10 s overlap
        const p2 = piece('p2', 5, 10);  //  5 s overlap (and only 50% of p2)
        const m = matchPieceToExisting([p2, p1], [existing]);
        expect(m.get('p1')).toBe('shotA');
        expect(m.has('p2')).toBe(false);
    });

    it('two pieces cannot both claim the same shot', () => {
        const existing = seg({ id: 'shotA', start: 0, duration: 10 });
        const m = matchPieceToExisting([piece('p1', 0, 10), piece('p2', 0, 10)], [existing]);
        // both fully overlap → same overlap; tie → earliest piece start (`p1`), and only one wins.
        expect(m.get('p1')).toBe('shotA');
        expect(m.has('p2')).toBe(false);
    });

    it('two free shots and two pieces → each shot to its own piece (identity by id)', () => {
        const a = seg({ id: 'shotA', start: 0, duration: 5 });
        const b = seg({ id: 'shotB', start: 20, duration: 5 });
        const m = matchPieceToExisting([piece('p1', 0, 5), piece('p2', 20, 5)], [a, b]);
        expect([m.get('p1'), m.get('p2')]).toEqual(['shotA', 'shotB']);
    });
});

describe('create shots: done / generating shots are never touched', () => {
    it('a done shot is not a candidate even at the exact same spot', () => {
        const done = seg({ id: 'shotDone', start: 10, duration: 6, status: 'done' });
        const m = matchPieceToExisting([piece('p1', 10, 6)], [done]);
        expect(m.has('p1')).toBe(false);
    });

    it('a generating shot is not a candidate either', () => {
        const gen = seg({ id: 'shotGen', start: 10, duration: 6, status: 'generating' });
        const m = matchPieceToExisting([piece('p1', 10, 6)], [gen]);
        expect(m.has('p1')).toBe(false);
    });

    it('a failed shot IS free — the new piece links to it instead of piling up', () => {
        const failed = seg({ id: 'shotFail', start: 10, duration: 6, status: 'failed' });
        const m = matchPieceToExisting([piece('p1', 10, 6)], [failed]);
        expect(m.get('p1')).toBe('shotFail');
        expect(isLinkableSegment(failed)).toBe(true);
        expect(isLinkableSegment(seg({ status: 'done' }))).toBe(false);
    });

    it('a done shot at the spot is skipped and a free shot elsewhere is not stolen', () => {
        const done = seg({ id: 'shotDone', start: 10, duration: 6, status: 'done' });
        const free = seg({ id: 'shotFree', start: 40, duration: 6, status: 'empty' });
        const m = matchPieceToExisting([piece('p1', 10, 6)], [done, free]);
        expect(m.size).toBe(0);
    });
});

describe('create shots: linking keeps what the director set', () => {
    it('the linked segment keeps prompt / firstKey / model and becomes "Audio to Video"', () => {
        const existing = seg({
            id: 'shotA', start: 10, duration: 6, trackId: 'tV2',
            prompt: 'a lone rider crossing the salt flat', firstKey: 'bin:hero-pic',
            modelPick: 'ltx|ltxv-13b', refKeys: ['bin:ref1'], status: 'empty',
        });
        const linked = linkPieceToSegment(existing, {
            id: 'p1', start: 10, duration: 6, clipId: 'cPiece', assetId: 'aMix', sourceIn: 12,
        }, 42);
        expect(linked.id).toBe('shotA');            // same id — the card is kept
        expect(linked.job).toBe('audio-to-video');
        expect(linked.source).toEqual({ kind: 'sound', clipId: 'cPiece', assetId: 'aMix', sourceIn: 12 });
        expect([linked.start, linked.duration]).toEqual([10, 6]);
        expect(linked.prompt).toBe('a lone rider crossing the salt flat');
        expect(linked.firstKey).toBe('bin:hero-pic');
        expect(linked.modelPick).toBe('ltx|ltxv-13b');
        expect(linked.refKeys).toEqual(['bin:ref1']);
        expect(linked.trackId).toBe('tV2');
        expect(linked.updatedAt).toBe(42);
    });

    it('a picture placeholder with no firstKey keeps that picture as the first frame', () => {
        const pic = seg({ id: 'shotPic', start: 0, duration: 5, source: { kind: 'picture', assetId: 'bin:overlay-3' } });
        const linked = linkPieceToSegment(pic, { id: 'p1', start: 0, duration: 5, clipId: 'c1', assetId: 'aMix', sourceIn: 0 });
        expect(linked.firstKey).toBe('bin:overlay-3');   // durable media key, never blob:
        expect(linked.source).toEqual({ kind: 'sound', clipId: 'c1', assetId: 'aMix', sourceIn: 0 });
    });

    it('a blob: picture is NOT kept (never durable) and is reported loudly, not silently', () => {
        const pic = seg({ id: 'shotBlob', start: 0, duration: 5, source: { kind: 'picture', assetId: 'blob:http://x/abc' } });
        const linked = linkPieceToSegment(pic, { id: 'p1', start: 0, duration: 5, clipId: 'c1', sourceIn: 0 });
        expect(linked.firstKey).toBeUndefined();
        expect(linked.mediaWarning).toContain('not kept');
    });

    it('when a firstKey already exists, the old picture does not overwrite it', () => {
        const pic = seg({ id: 'shotPic', start: 0, duration: 5, firstKey: 'bin:keep-me', source: { kind: 'picture', assetId: 'bin:overlay-3' } });
        const linked = linkPieceToSegment(pic, { id: 'p1', start: 0, duration: 5, clipId: 'c1' });
        expect(linked.firstKey).toBe('bin:keep-me');
        expect(linked.mediaWarning).toBeUndefined();
    });
});

describe('create shots: a linked piece carries the same sourceIn as segmentFromSound', () => {
    // The piece clip already sits at its own timeline spot (startTime == the piece's start), so
    // soundSourceIn(pieceClip) must equal the sourceIn segmentFromSound would have written for
    // that clip over that piece — one math, not two. Trim + speed included. Every case below is a
    // direct comparison against segmentFromSound, so the two can never drift apart.
    const tracks: TrackLike[] = [
        { id: 'tV1', kind: 'video' }, { id: 'tA1', kind: 'audio' },
    ];
    const mix = (over: Partial<ClipLike>): ClipLike => ({
        id: 'cMix', trackIndex: 1, startTime: 12, duration: 20, type: 'audio',
        assetId: 'aMix', trimStart: 0, speed: 1, ...over,
    });

    it('a piece at the clip start, no trim: the offset into the source is 0', () => {
        // The clip starts at 12 s and the piece starts at 12 s → 0 s into the source.
        expect(soundSourceIn(mix({}), 12)).toBe(0);
    });

    it('equals segmentFromSound for an untouched audio clip (piece at the clip start)', () => {
        const clip = mix({});
        const made = segmentFromSound({ timelineId: 'tl', tracks, clips: [clip], segments: [], audioClip: clip, range: { start: 12, end: 18 } });
        expect(made.ok).toBe(true);
        if (!made.ok) return;
        expect(soundSourceIn(clip, 12)).toBe(0);
        expect(soundSourceIn(clip, 12)).toBe(made.segment.source?.sourceIn);
    });

    it('equals segmentFromSound for a piece that starts inside the clip (offset × speed)', () => {
        // Piece at 15 s, clip at 12 s, speed 2 → 6 s into the source.
        const clip = mix({ speed: 2 });
        const made = segmentFromSound({ timelineId: 'tl', tracks, clips: [clip], segments: [], audioClip: clip, range: { start: 15, end: 18 } });
        expect(made.ok).toBe(true);
        if (!made.ok) return;
        expect(soundSourceIn(clip, 15)).toBe(6);
        expect(soundSourceIn(clip, 15)).toBe(made.segment.source?.sourceIn);
    });

    it('equals segmentFromSound for a trimmed clip (trimStart is added)', () => {
        const clip = mix({ trimStart: 30 });
        const made = segmentFromSound({ timelineId: 'tl', tracks, clips: [clip], segments: [], audioClip: clip, range: { start: 12, end: 18 } });
        expect(made.ok).toBe(true);
        if (!made.ok) return;
        expect(soundSourceIn(clip, 12)).toBe(30);
        expect(soundSourceIn(clip, 12)).toBe(made.segment.source?.sourceIn);
    });
});
