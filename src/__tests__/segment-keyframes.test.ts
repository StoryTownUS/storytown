/* Card KF-3 — Keyframes shot: 3+ pictures wired into one shot.
 *
 * Owner (2026-10-22): "if you attach at least three pictures, now you know that this is a
 * keyframe because there is no other way you can put three pictures into the same shot."
 *
 * Data layer only (the canvas/runner hang off this):
 *   − `Segment.keyframes` is an optional list of `{ key, at }` — durable media keys, `at` =
 *     seconds from the shot's own start.
 *   − add / move / remove, always in time order, clamped to the shot, ≤ 10 pictures, and
 *     never two at the same time (the models reject a duplicate).
 *   − a move can't pass a neighbour.
 *   − 3+ pictures spread EVENLY: 3 on a 10 s shot → 0, 5, 10.
 *   − the request wants a FRAME INDEX at 24 fps, unique and never past the shot's end.
 */
import { describe, it, expect } from 'vitest';
import {
    MAX_KEYFRAMES, KEYFRAMES_MIN_SEC, KEYFRAMES_MAX_SEC, KEYFRAME_FPS,
    sortKeyframes, setKeyframe, removeKeyframe, spreadKeyframes, keyframesFromWires,
    keyframesToFrames, clampKeyframesDuration, canonicalLength, jobFromInputs, inputFactsOf,
    segmentFromRange,
} from '@/lib/segments';
import type { Segment } from '@/lib/segments';

const K = (n: number) => `shot:p1:pic-${n}`;

/** The smallest shot the helpers need: three durable keys, a 10 s length. */
const keyframes = (...ats: Array<[string, number]>) => ats.map(([key, at]) => ({ key, at }));

describe('keyframes — even spread', () => {
    it('3 pictures on a 10 s shot → 0, 5, 10', () => {
        expect(spreadKeyframes([K(1), K(2), K(3)], 10)).toEqual([
            { key: K(1), at: 0 }, { key: K(2), at: 5 }, { key: K(3), at: 10 },
        ]);
    });

    it('4 pictures on a 12 s shot → every 4 s', () => {
        expect(spreadKeyframes([K(1), K(2), K(3), K(4)], 12).map(k => k.at)).toEqual([0, 4, 8, 12]);
    });

    it('the first picture is at 0 and the last at the shot’s end', () => {
        const list = spreadKeyframes([K(1), K(2), K(3), K(4), K(5)], 7.5);
        expect(list[0].at).toBe(0);
        expect(list[list.length - 1].at).toBe(7.5);
    });

    it('the SAME picture wired twice is one entry, not two', () => {
        expect(spreadKeyframes([K(1), K(2), K(1)], 10).map(k => k.key)).toEqual([K(1), K(2)]);
    });
});

describe('keyframes — add / move / remove by key', () => {
    it('adds in time order, never by array position', () => {
        const list = setKeyframe(setKeyframe([], K(1), 5, 10), K(2), 0, 10);
        expect(list).toEqual([{ key: K(2), at: 0 }, { key: K(1), at: 5 }]);
    });

    it('moving keeps the key and only changes its time', () => {
        const list = setKeyframe(keyframes([K(1), 0], [K(2), 5], [K(3), 10]), K(2), 7, 10);
        expect(list.find(k => k.key === K(2))!.at).toBe(7);
        expect(list.map(k => k.key)).toEqual([K(1), K(2), K(3)]);
    });

    it('a move cannot pass a neighbour — it stops one frame short', () => {
        // K2 sits between K1 (0) and K3 (10); dragging it past K1 would reorder the film.
        const list = setKeyframe(keyframes([K(1), 0], [K(2), 5], [K(3), 10]), K(2), -4, 10);
        expect(list.find(k => k.key === K(2))!.at).toBeCloseTo(0 + 1 / KEYFRAME_FPS, 5);
        // Dragging it past K3 stops one frame short of the end.
        const back = setKeyframe(keyframes([K(1), 0], [K(2), 5], [K(3), 10]), K(2), 99, 10);
        expect(back.find(k => k.key === K(2))!.at).toBeCloseTo(10 - 1 / KEYFRAME_FPS, 5);
    });

    it('a move that stays between its neighbours is allowed', () => {
        const list = setKeyframe(keyframes([K(1), 0], [K(2), 5], [K(3), 10]), K(2), 0.5, 10);
        expect(list.find(k => k.key === K(2))!.at).toBe(0.5);
    });

    it('removes by key, leaving the rest alone', () => {
        expect(removeKeyframe(keyframes([K(1), 0], [K(2), 5], [K(3), 10]), K(2)))
            .toEqual([{ key: K(1), at: 0 }, { key: K(3), at: 10 }]);
    });

    it('removing a key that is not there changes nothing', () => {
        expect(removeKeyframe(keyframes([K(1), 0]), K(9))).toEqual([{ key: K(1), at: 0 }]);
    });
});

describe('keyframes — the rules the models impose', () => {
    it('clamps a time to the shot: before 0 and past the end', () => {
        expect(setKeyframe([], K(1), -3, 10)[0].at).toBe(0);
        expect(setKeyframe([], K(1), 40, 10)[0].at).toBe(10);
    });

    it('never holds two pictures at the same time', () => {
        const list = sortKeyframes(keyframes([K(1), 5], [K(2), 5], [K(3), 9]), 10);
        expect(list.map(k => k.at)).toEqual([5, 9]);
    });

    it('tops out at 10 pictures', () => {
        const eleven = Array.from({ length: 11 }, (_, i) => K(i));
        const list = spreadKeyframes(eleven, 20);
        expect(list.length).toBe(MAX_KEYFRAMES);
        expect(setKeyframe(list, K(99), 3, 20).length).toBe(MAX_KEYFRAMES);
    });

    it('a keyframes shot is 5–20 s', () => {
        expect(clampKeyframesDuration(2)).toBe(KEYFRAMES_MIN_SEC);
        expect(clampKeyframesDuration(60)).toBe(KEYFRAMES_MAX_SEC);
        expect(clampKeyframesDuration(12)).toBe(12);
    });
});

describe('keyframes — the job length rule is ENFORCED (KF-3b)', () => {
    it('canonicalLength clamps a keyframes shot to 5–20 s', () => {
        expect(canonicalLength('keyframes', 2)).toBe(KEYFRAMES_MIN_SEC);
        expect(canonicalLength('keyframes', 60)).toBe(KEYFRAMES_MAX_SEC);
        expect(canonicalLength('keyframes', 12)).toBe(12);
    });

    it('every other job passes through untouched (only keyframes has its own rule)', () => {
        for (const job of ['text-to-video', 'image-to-video', 'first-last-frame', 'audio-to-video'] as const) {
            expect(canonicalLength(job, 2)).toBe(2);
            expect(canonicalLength(job, 60)).toBe(60);
        }
    });

    it('the length a keyframes shot is CREATED at is clamped', () => {
        const r = segmentFromRange({
            timelineId: 'tl1', tracks: [{ id: 'V1', kind: 'video' }], clips: [], segments: [],
            start: 0, duration: 30, job: 'keyframes',
        });
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.segment.duration).toBe(KEYFRAMES_MAX_SEC);
    });

    it('a too-short keyframes range comes back the minimum length, not an error', () => {
        const r = segmentFromRange({
            timelineId: 'tl1', tracks: [{ id: 'V1', kind: 'video' }], clips: [], segments: [],
            start: 0, duration: 1, job: 'keyframes',
        });
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.segment.duration).toBe(KEYFRAMES_MIN_SEC);
    });
});

describe('keyframes — the job follows the pictures', () => {
    const shot = (over: Partial<Segment> = {}): Segment => ({
        id: 'seg-1', timelineId: 'tl1', trackId: 'V1', start: 0, duration: 10, job: 'text-to-video',
        source: { kind: 'prompt' }, prompt: '', status: 'empty', createdAt: 1, updatedAt: 1, ...over,
    } as Segment);

    it('3 pictures wired → keyframes; 2 wired → First & Last; 1 → Image to Video', () => {
        const facts = (n: number) => ({ hasFirst: n >= 1, hasLast: n >= 2, hasKeyframes: n >= 3 });
        expect(jobFromInputs(shot(), facts(3))).toBe('keyframes');
        expect(jobFromInputs(shot(), facts(2))).toBe('first-last-frame');
        expect(jobFromInputs(shot(), facts(1))).toBe('image-to-video');
    });

    it('a shot carrying 3 keyframes of its own is a keyframes shot with no wires at all', () => {
        expect(jobFromInputs(shot({ keyframes: keyframes([K(1), 0], [K(2), 5], [K(3), 10]) }))).toBe('keyframes');
    });

    it('a stale 2-entry list does NOT make a keyframes shot', () => {
        expect(jobFromInputs(shot({ keyframes: keyframes([K(1), 0], [K(2), 10]), firstKey: K(1), lastKey: K(2) })))
            .toBe('first-last-frame');
    });

    it('sound still wins — an un-linked sound shot is not a keyframes shot', () => {
        const seg = shot({ source: { kind: 'sound', clipId: 'c1' }, keyframes: keyframes([K(1), 0], [K(2), 5], [K(3), 10]) });
        expect(jobFromInputs(seg)).toBe('audio-to-video');
    });

    it('inputFactsOf counts the wires: 3 → keyframes', () => {
        expect(inputFactsOf({}, { wiredStart: K(1), wiredEnd: K(2), pictureCount: 3 }).hasKeyframes).toBe(true);
        expect(inputFactsOf({}, { wiredStart: K(1), wiredEnd: K(2), pictureCount: 2 }).hasKeyframes).toBe(false);
        expect(inputFactsOf({}, { pictureCount: 2 }).hasKeyframes).toBe(false);
    });

    it('only 3+ wires spread; 2 leaves keyframes empty (that is First & Last)', () => {
        expect(keyframesFromWires([K(1), K(2)], undefined, 10)).toEqual([]);
        expect(keyframesFromWires([K(1), K(2), K(3)], undefined, 10).map(k => k.at)).toEqual([0, 5, 10]);
    });

    it('a picture already placed keeps its time when a third is wired', () => {
        const list = keyframesFromWires([K(1), K(2), K(3)], keyframes([K(1), 0], [K(2), 4]), 10);
        expect(list.find(k => k.key === K(1))!.at).toBe(0);
        expect(list.find(k => k.key === K(2))!.at).toBe(4);
        expect(list.find(k => k.key === K(3))!.at).toBe(10);
    });
});

describe('keyframes — the request', () => {
    it('a time becomes a frame index at 24 fps', () => {
        const out = keyframesToFrames(keyframes([K(1), 0], [K(2), 5], [K(3), 10]), 10);
        expect(out).toEqual([
            { key: K(1), frameIndex: 0 }, { key: K(2), frameIndex: 120 }, { key: K(3), frameIndex: 240 },
        ]);
    });

    it('frame indexes are unique, in order, and never past the end', () => {
        const out = keyframesToFrames(keyframes([K(1), 0], [K(2), 0.01], [K(3), 99]), 10);
        const idx = out.map(o => o.frameIndex);
        expect(new Set(idx).size).toBe(idx.length);
        expect([...idx].sort((a, b) => a - b)).toEqual(idx);
        expect(Math.max(...idx)).toBeLessThanOrEqual(Math.round(10 * KEYFRAME_FPS));
    });
});
