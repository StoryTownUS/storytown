import { describe, it, expect } from 'vitest';
import { cardsMissingForClips, segmentFromRange, type Segment, type ClipLike, type TrackLike } from '../lib/segments';

/* Owner, 2026-10-21: "The videos that were already made are gone from the canvas. I didn't delete
   those. They're still in the timeline. If they're in the timeline, they should be on the canvas."
   A made video on the timeline ALWAYS has its canvas card. cardsMissingForClips is the heal side. */

const tracks: TrackLike[] = [
    { id: 'tV1', kind: 'video' }, { id: 'tV2', kind: 'video' },
    { id: 'tA1', kind: 'audio' },
];

/** A clip made by a shot — the media record use-segment-runner.ts mints is `seg-asset-…`. */
const madeClip = (over: Partial<ClipLike> = {}): ClipLike => ({
    id: 'clip-1', trackIndex: 0, startTime: 5, duration: 6, type: 'video', assetId: 'seg-asset-123-abc', ...over,
});

const args = { timelineId: 'tl', tracks, makeId: (() => { let n = 0; return () => `new-${++n}`; })() };

describe('cardsMissingForClips: a made video always has its card', () => {
    it('a made clip with no card → exactly 1 new card, on its track, at its range, linked by clipId', () => {
        const r = cardsMissingForClips([madeClip()], [], { ...args, now: 7 });
        expect(r).toHaveLength(1);
        expect(r[0]).toMatchObject({
            timelineId: 'tl', trackId: 'tV1', start: 5, duration: 6,
            clipId: 'clip-1', status: 'done', source: { kind: 'video', assetId: 'seg-asset-123-abc' },
        });
        expect(r[0].id).toBeTruthy();
    });

    it('a made clip that already has a card (seg.clipId === clip.id) → 0', () => {
        const card = { id: 'seg-1', timelineId: 'tl', trackId: 'tV1', start: 5, duration: 6, job: 'text-to-video' as const, source: { kind: 'video' as const, assetId: 'seg-asset-123-abc' }, prompt: '', clipId: 'clip-1', status: 'done' as const };
        expect(cardsMissingForClips([madeClip()], [card], args)).toHaveLength(0);
    });

    it('running it twice adds 0 the second time (idempotent — run 1 adds the card, run 2 sees the link)', () => {
        const clips = [madeClip()];
        const first = cardsMissingForClips(clips, [], { ...args, now: 1 });
        expect(first).toHaveLength(1);
        const second = cardsMissingForClips(clips, first, { ...args, now: 2 });
        expect(second).toHaveLength(0);
    });

    // imported-clips-are-shots (owner 2026-12-15): the director's own imported video IS a shot now (was "left alone").
    it('a plain (imported) video clip gets its own shot too — and on the clip-change run (ownOnly) only it', () => {
        const imported = madeClip({ id: 'clip-imported', assetId: 'asset-user-file', trackIndex: 1 });
        expect(cardsMissingForClips([imported], [], args).map(s => s.clipId)).toEqual(['clip-imported']);
        expect(cardsMissingForClips([imported, madeClip()], [], { ...args, ownOnly: true }).map(s => s.clipId)).toEqual(['clip-imported']);
    });

    it('audio is never healed, even when its asset id looks made', () => {
        const sound = madeClip({ id: 'clip-a', type: 'audio', trackIndex: 2, assetId: 'seg-asset-sound' });
        expect(cardsMissingForClips([sound], [], args)).toHaveLength(0);
    });

    it('two orphan made clips → two cards, one each (never merged by range or index)', () => {
        const a = madeClip({ id: 'clip-a', trackIndex: 0, startTime: 0, assetId: 'seg-asset-a' });
        const b = madeClip({ id: 'clip-b', trackIndex: 1, startTime: 0, assetId: 'seg-asset-b' });
        const r = cardsMissingForClips([a, b], [], args);
        expect(r.map(x => x.clipId).sort()).toEqual(['clip-a', 'clip-b']);
        expect(r.map(x => x.trackId).sort()).toEqual(['tV1', 'tV2']);
    });

    it('a card that exists but points at a DIFFERENT clip does not count as this clip’s card', () => {
        // The bug: a segment for another clip occupied the canvas; this clip still had no card.
        const other = { id: 'seg-other', timelineId: 'tl', trackId: 'tV1', start: 0, duration: 4, job: 'text-to-video' as const, source: { kind: 'video' as const }, prompt: '', clipId: 'clip-somewhere-else', status: 'done' as const };
        expect(cardsMissingForClips([madeClip()], [other], args)).toHaveLength(1);
    });

    it('a real segment created by the shot-maker is not duplicated on heal', () => {
        // Segment created through the normal door carries the clipId the runner wrote (line ~326).
        const placed = { ...segmentFromRange({ timelineId: 'tl', tracks, clips: [], segments: [], start: 5, duration: 6 }) as { segment: Segment } }.segment;
        const withClip: Segment = { ...placed, clipId: 'clip-1', status: 'done' };
        expect(cardsMissingForClips([madeClip()], [withClip], args)).toHaveLength(0);
    });
});
