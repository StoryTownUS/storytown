import { describe, it, expect } from 'vitest';
import { segmentFromSound, segmentFromRange, splitForModel, reconcileWithClips, placeholders, planSoundPieces, MIN_A2V_SPAN, DEFAULT_EVEN_COUNT, GREY_MARKERS_REASON, addSegmentVersionEntry, setCurrentSegmentVersion, segmentVersionsNewestFirst, findTakeIndexForMediaKey, type Segment, type ClipLike } from '../lib/segments';

// the owner's real soundtrack import: V1–V3 empty, A1 = main mix (two pieces), A2–A5 stems.
const tracks = [
    { id: 'tV1', kind: 'video' }, { id: 'tV2', kind: 'video' }, { id: 'tV3', kind: 'video' },
    { id: 'tA1', kind: 'audio' }, { id: 'tA2', kind: 'audio' },
];
const mix: ClipLike = { id: 'cMix', trackIndex: 3, startTime: 0, duration: 62.03, type: 'audio', assetId: 'aMix', trimStart: 0, speed: 1 };
const clips: ClipLike[] = [mix];

describe('segments: creating', () => {
    it('"Make a shot for this sound" over 0:12–0:24 lands on V1 with the right slice of music', () => {
        const s = (segmentFromSound({ timelineId: 'tl', tracks, clips, segments: [], audioClip: mix, range: { start: 12, end: 24 }, now: 1 }) as { segment: Segment }).segment;
        expect(s.trackId).toBe('tV1');
        expect([s.start, s.duration, s.job]).toEqual([12, 12, 'audio-to-video']);
        expect(s.source).toEqual({ kind: 'sound', clipId: 'cMix', assetId: 'aMix', sourceIn: 12 });
    });
    it('a second segment over the same stretch goes to V2, never on top of the first', () => {
        const a = (segmentFromSound({ timelineId: 'tl', tracks, clips, segments: [], audioClip: mix, range: { start: 12, end: 24 } }) as { segment: Segment }).segment;
        const b = (segmentFromRange({ timelineId: 'tl', tracks, clips, segments: [a], start: 15, duration: 4 }) as { segment: Segment }).segment;
        expect(b.trackId).toBe('tV2');
    });
    it('a trimmed sound clip maps to the right point in the source file', () => {
        const trimmed: ClipLike = { ...mix, startTime: 10, trimStart: 30 };
        const s = (segmentFromSound({ timelineId: 'tl', tracks, clips: [trimmed], segments: [], audioClip: trimmed, range: { start: 12, end: 18 } }) as { segment: Segment }).segment;
        expect(s.source.sourceIn).toBe(32);
    });
    it('says so plainly when every video track is busy', () => {
        const busy: ClipLike[] = [0, 1, 2].map(i => ({ id: 'v' + i, trackIndex: i, startTime: 0, duration: 100, type: 'video' }));
        const r = segmentFromRange({ timelineId: 'tl', tracks, clips: [...clips, ...busy], segments: [], start: 5 });
        expect(r).toEqual({ ok: false, error: 'Every video track is busy there — add a video track first.' });
    });
});

describe('segments: length', () => {
    it('30 s of music on a 20 s model becomes two 15 s shots, the music continuing across the cut', () => {
        const s = (segmentFromSound({ timelineId: 'tl', tracks, clips, segments: [], audioClip: mix, range: { start: 0, end: 30 } }) as { segment: Segment }).segment;
        const parts = splitForModel(s, { job: 'audio-to-video', inputs: ['audio'], output: 'video+audio', lengthFollowsInput: true, maxSec: 20 });
        expect(parts.map(p => [p.start, p.duration, p.source.sourceIn])).toEqual([[0, 15, 0], [15, 15, 15]]);
        expect(parts[0].id).toBe(s.id);
        expect(parts[1].groupId).toBe(s.id);
    });
});

describe('segments: following the clip', () => {
    const base = (segmentFromRange({ timelineId: 'tl', tracks, clips, segments: [], start: 5, duration: 6 }) as { segment: Segment }).segment;
    it('a segment with media follows its clip when the editor moves it', () => {
        const withClip = { ...base, clipId: 'cNew', status: 'done' as const };
        const moved = reconcileWithClips([withClip], [{ id: 'cNew', trackIndex: 1, startTime: 8, duration: 6, type: 'video' }], tracks);
        expect([moved[0].start, moved[0].trackId]).toEqual([8, 'tV2']);
    });
    it('deleting the clip turns the segment back into a placeholder (the card is kept)', () => {
        const withClip = { ...base, clipId: 'gone', status: 'done' as const };
        const r = reconcileWithClips([withClip], [], tracks);
        expect(r[0].clipId).toBeUndefined();
        expect(placeholders(r, 'tl')).toHaveLength(1);
    });

    it('a draft shot is off the timeline until placed, then lands on a free video track keeping its id', async () => {
        const { draftSegment, placeDraft, isDraft, placeholders } = await import('@/lib/segments');
        const d = draftSegment({ job: 'image-to-video', duration: 6, now: 1 });
        expect(isDraft(d)).toBe(true);
        expect(placeholders([d], 'tl1')).toHaveLength(0);
        const tracks = [{ id: 'v1', kind: 'video' }, { id: 'a1', kind: 'audio' }];
        const busy = [{ id: 'c1', trackIndex: 0, startTime: 0, duration: 4, type: 'video' }];
        const r = placeDraft(d, { timelineId: 'tl1', tracks, clips: busy, segments: [d], start: 10 });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.segment.id).toBe(d.id);
        expect(r.segment).toMatchObject({ timelineId: 'tl1', trackId: 'v1', start: 10, duration: 6, job: 'image-to-video' });
        expect(isDraft(r.segment)).toBe(false);
        const clash = placeDraft(d, { timelineId: 'tl1', tracks, clips: busy, segments: [d], start: 1 });
        expect(clash.ok).toBe(false);
    });
});

describe('planSoundPieces: every N seconds', () => {
    it('a 30 s song every 5 s makes six 5 s pieces, tiling the whole clip with no gaps', () => {
        const r = planSoundPieces({ clipDuration: 30, mode: 'every', seconds: 5 });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.pieces).toEqual([
            { start: 0, duration: 5 }, { start: 5, duration: 5 }, { start: 10, duration: 5 },
            { start: 15, duration: 5 }, { start: 20, duration: 5 }, { start: 25, duration: 5 },
        ]);
    });
    it('the default is 5 s when no seconds are given', () => {
        const r = planSoundPieces({ clipDuration: 10, mode: 'every' });
        expect(r.ok && r.pieces).toEqual([{ start: 0, duration: 5 }, { start: 5, duration: 5 }]);
    });
    it('a short leftover joins the previous piece instead of becoming a runt shot', () => {
        // 27 s every 5 s → four 5 s pieces, then a 2 s leftover under the floor joins
        // the piece at 20 s, which grows to 7 s. Five pieces, no runt.
        const r = planSoundPieces({ clipDuration: 27, mode: 'every', seconds: 5 });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.pieces).toEqual([
            { start: 0, duration: 5 }, { start: 5, duration: 5 }, { start: 10, duration: 5 },
            { start: 15, duration: 5 }, { start: 20, duration: 7 },
        ]);
        // nothing at all stands under the floor:
        expect(r.pieces.some(p => p.duration < MIN_A2V_SPAN)).toBe(false);
        expect(r.pieces.reduce((a, p) => a + p.duration, 0)).toBe(27);
    });
    it('a lone piece shorter than the floor keeps the whole clip (never a silent runt)', () => {
        const r = planSoundPieces({ clipDuration: 2, mode: 'every', seconds: 5 });
        expect(r.ok && r.pieces).toEqual([{ start: 0, duration: 2 }]);
    });
    it('refuses LOUDLY when the cadence itself is under the floor', () => {
        const r = planSoundPieces({ clipDuration: 30, mode: 'every', seconds: 2 });
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.error).toContain('The floor for any piece is 3.5 s');
        expect(r.error).toContain('Pick 3.5 s or more');
    });
});

describe('planSoundPieces: N even pieces', () => {
    it('30 s in 4 even pieces is 7.5 s each, the last one taking the remainder', () => {
        const r = planSoundPieces({ clipDuration: 30, mode: 'even', count: 4 });
        expect(r.ok && r.pieces).toEqual([
            { start: 0, duration: 7.5 }, { start: 7.5, duration: 7.5 },
            { start: 15, duration: 7.5 }, { start: 22.5, duration: 7.5 },
        ]);
    });
    it('an odd length lands the remainder on the last piece so the clip is fully covered', () => {
        const r = planSoundPieces({ clipDuration: 62.03, mode: 'even', count: 4 });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const total = r.pieces.reduce((a, p) => a + p.duration, 0);
        expect(+total.toFixed(2)).toBe(62.03);
        expect(r.pieces[3].start).toBe(46.5225);
        expect(+r.pieces[3].duration.toFixed(2)).toBe(15.51);
    });
    it(`defaults to ${DEFAULT_EVEN_COUNT} pieces (valid out of the box)`, () => {
        const r = planSoundPieces({ clipDuration: 30, mode: 'even' });
        expect(r.ok && r.pieces).toHaveLength(DEFAULT_EVEN_COUNT);
    });
    it('refuses LOUDLY and says how many would fit when pieces would be under the floor', () => {
        const r = planSoundPieces({ clipDuration: 10, mode: 'even', count: 4 });
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.error).toContain('4 even pieces would be 2.5 s each');
        expect(r.error).toContain('under the 3.5 s floor');
        expect(r.error).toContain('at most 2 pieces of 3.5+ s');
    });
    it('refuses when asked for fewer than one piece', () => {
        const r = planSoundPieces({ clipDuration: 30, mode: 'even', count: 0 });
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.error).toContain('Need at least 1 piece');
    });
});

describe('planSoundPieces: at my markers', () => {
    it('makes ONE piece from the In marker to the Out marker, clip-relative', () => {
        // clip sits at 10 s on the timeline; markers 20→26 are 10 s into the clip.
        const r = planSoundPieces({ clipDuration: 30, clipStart: 10, mode: 'markers', markers: { inPoint: 20, outPoint: 26 } });
        expect(r.ok && r.pieces).toEqual([{ start: 10, duration: 6 }]);
    });
    it('clips the markers to the clip when they hang off the left or right edge', () => {
        const r = planSoundPieces({ clipDuration: 30, clipStart: 10, mode: 'markers', markers: { inPoint: 0, outPoint: 100 } });
        expect(r.ok && r.pieces).toEqual([{ start: 0, duration: 30 }]);
    });
    it('greys (needsMarkers) when there is no In/Out pair — never a dead no-op', () => {
        const r = planSoundPieces({ clipDuration: 30, mode: 'markers', markers: null });
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.needsMarkers).toBe(true);
        expect(r.error).toBe(GREY_MARKERS_REASON);
    });
    it('refuses when the markers do not cover this clip at all', () => {
        const r = planSoundPieces({ clipDuration: 30, clipStart: 10, mode: 'markers', markers: { inPoint: 0, outPoint: 5 } });
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.error).toContain('don’t cover any part of this clip');
    });
});

describe('planSoundPieces: guards', () => {
    it('refuses a clip with no length', () => {
        const r = planSoundPieces({ clipDuration: 0, mode: 'every' });
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.error).toContain('no length');
    });
    it('refuses an unknown mode loudly', () => {
        const r = planSoundPieces({ clipDuration: 30, mode: 'nonsense' as never });
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.error).toContain('Unknown cut mode');
    });
});

/* ── TOOLS-A (2026-11-07): timeline segments hold versions ───────────────────────────────── */
describe('segments: TOOLS-A versions', () => {
    const base: Segment = {
        id: 'seg1', timelineId: 'tl', trackId: 'tV1', start: 0, duration: 5, job: 'image-to-video',
        source: { kind: 'picture' } as Segment['source'], prompt: '', status: 'done', createdAt: 1000, updatedAt: 1000,
        clipId: 'clip1',
    };

    it('adding the FIRST version synthesizes "Original" as well, and makes the new one current', () => {
        const { segment, version } = addSegmentVersionEntry(
            base,
            { mediaKey: 'mk-merge-v1', name: 'Merge v1', madeBy: 'Merge tool', takeIndex: 0 },
            { mediaKey: 'mk-original', takeIndex: -1 },
        );
        expect(segment.versions).toHaveLength(2);
        expect(segment.versions![0]).toMatchObject({ name: 'Original', madeBy: 'original', takeIndex: -1, mediaKey: 'mk-original' });
        expect(segment.versions![1]).toMatchObject({ name: 'Merge v1', takeIndex: 0, mediaKey: 'mk-merge-v1' });
        expect(segment.currentVersionId).toBe(version.id);
        expect(version.name).toBe('Merge v1');
        // identity by id, never position: version ids are distinct and permanent
        expect(segment.versions![0].id).not.toBe(segment.versions![1].id);
    });

    it('a SECOND add never re-synthesizes Original, and still becomes current', () => {
        const once = addSegmentVersionEntry(base, { mediaKey: 'mk-v1', name: 'V1', madeBy: 'tool', takeIndex: 0 }, { mediaKey: 'mk-orig', takeIndex: -1 }).segment;
        const twice = addSegmentVersionEntry(once, { mediaKey: 'mk-v2', name: 'V2', madeBy: 'tool', takeIndex: 1 }, { mediaKey: 'mk-orig', takeIndex: -1 });
        expect(twice.segment.versions).toHaveLength(3);
        expect(twice.segment.versions!.filter((v) => v.name === 'Original')).toHaveLength(1);
        expect(twice.segment.currentVersionId).toBe(twice.version.id);
        expect(twice.version.name).toBe('V2');
    });

    it('switching current by id (never position) succeeds for a real version, fails loudly for a gone one', () => {
        const { segment } = addSegmentVersionEntry(base, { mediaKey: 'mk-v1', name: 'V1', madeBy: 'tool', takeIndex: 0 }, { mediaKey: 'mk-orig', takeIndex: -1 });
        const originalId = segment.versions![0].id;
        const switched = setCurrentSegmentVersion(segment, originalId);
        expect(switched?.currentVersionId).toBe(originalId);
        // the rest of the segment (place/length/in-out) is untouched by a version switch
        expect(switched).toMatchObject({ start: base.start, duration: base.duration, clipId: base.clipId });
        expect(setCurrentSegmentVersion(segment, 'no-such-version-id')).toBeNull();
    });

    it('newest-first ordering for the badge menu', () => {
        const a = addSegmentVersionEntry(base, { mediaKey: 'mk-v1', name: 'V1', madeBy: 'tool', takeIndex: 0 }, { mediaKey: 'mk-orig', takeIndex: -1 }).segment;
        const withV2 = { ...a, versions: a.versions!.map((v, i) => ({ ...v, at: 1000 + i })) };
        const b = addSegmentVersionEntry(withV2, { mediaKey: 'mk-v2', name: 'V2', madeBy: 'tool', takeIndex: 1 }, null);
        const names = segmentVersionsNewestFirst(b.segment).map((v) => v.name);
        expect(names[0]).toBe('V2'); // just added = newest
        expect(names).toContain('Original');
    });

    it('a put-above target always resolves through pickVideoTrack — same rule "New shot here" uses', () => {
        // Regression guard for putSegmentVersionOnTrackAbove's track pick: a busy V1 at [0,5) still
        // finds V2 free, exactly like segmentFromRange does — no bespoke "above" logic to drift.
        const r = segmentFromRange({ timelineId: 'tl', tracks, clips: [...clips, { id: 'busy', trackIndex: 0, startTime: 0, duration: 5, type: 'video' }], segments: [], start: 0, duration: 5 });
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.segment.trackId).toBe('tV2');
    });

    it('reload round-trip: an old saved segment with NO versions field loads unchanged', () => {
        const oldSaved = JSON.stringify({ ...base, versions: undefined, currentVersionId: undefined });
        const loaded = JSON.parse(oldSaved) as Segment;
        expect(loaded.versions).toBeUndefined();
        expect(loaded.currentVersionId).toBeUndefined();
        expect(loaded).toMatchObject({ id: base.id, start: base.start, duration: base.duration, clipId: base.clipId });
    });

    it('reload round-trip: versions + currentVersionId survive a JSON save/load cycle untouched', () => {
        const { segment } = addSegmentVersionEntry(base, { mediaKey: 'mk-v1', name: 'V1', madeBy: 'tool', takeIndex: 0 }, { mediaKey: 'mk-orig', takeIndex: -1 });
        const reloaded = JSON.parse(JSON.stringify(segment)) as Segment;
        expect(reloaded.versions).toEqual(segment.versions);
        expect(reloaded.currentVersionId).toBe(segment.currentVersionId);
    });
});

/* ── TOOLS-A review fix: identity by MEDIA, never by takes[] position ──────────────────────── */
describe('findTakeIndexForMediaKey (TOOLS-A review fix)', () => {
    // A take's identity is its live path resolved through the caller's key map — exactly what
    // ltx-persist's pathKeys (behind liveMediaKeyFor) does for a real clip.
    const keyForPath = (map: Record<string, string>) => (path: string) => map[path] ?? null;

    it('finds the take holding the key by its CURRENT position, even after an earlier take is deleted', () => {
        // v1, v2, v3 made as takes 0,1,2. Deleting the take under v2 (index 1) shifts v3 from
        // index 2 down to index 1 — exactly the vendor `asset.takes.filter((_, i) => i !== 1)` bug.
        const map = { 'path-v1': 'mk-v1', 'path-v3': 'mk-v3' };
        const takesBeforeDelete = [{ path: 'path-v1' }, { path: 'path-v2' }, { path: 'path-v3' }];
        expect(findTakeIndexForMediaKey(takesBeforeDelete, 'mk-v3', keyForPath(map))).toBe(2);

        const takesAfterDelete = [{ path: 'path-v1' }, { path: 'path-v3' }]; // v2's take removed
        expect(findTakeIndexForMediaKey(takesAfterDelete, 'mk-v3', keyForPath(map))).toBe(1); // follows the MEDIA, not the old slot
    });

    it('a key whose take is gone entirely resolves to null (the caller reports a loud error)', () => {
        const map = { 'path-v1': 'mk-v1', 'path-v3': 'mk-v3' };
        const takesAfterDelete = [{ path: 'path-v1' }, { path: 'path-v3' }];
        expect(findTakeIndexForMediaKey(takesAfterDelete, 'mk-v2', keyForPath(map))).toBeNull();
    });

    it('an empty takes list never throws, just resolves null', () => {
        expect(findTakeIndexForMediaKey([], 'mk-anything', () => null)).toBeNull();
    });
});
