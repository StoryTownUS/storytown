/* Card KF-4 — the keyframe MARKERS on the timeline shot box.
 *
 * The markers are drawn from two pure functions, and this file pins those two (the card asks
 * for "the pure px<->seconds mapping + snapping"). Everything else the gesture does — the
 * neighbour clamp, the 10-picture cap — is the KF-3 helper layer, already tested in
 * segment-keyframes.test.ts; these tests only prove the box geometry agrees with it.
 *
 *   − `keyframePx(at, pps)`              a picture's time → px from the box's left edge.
 *   − `keyframeAtFromPx(px, pps, dur)`   a px offset inside the box → a time, snapped to the
 *                                        models' frame (1/24 s) and clamped to the shot.
 * The pair must round-trip: a drag out and back leaves the picture where it was.
 */
import { describe, it, expect } from 'vitest';
import { keyframePx, keyframeAtFromPx, setKeyframe, KEYFRAME_FPS, type Keyframe } from '@/lib/segments';

const K = (n: number) => `shot:p1:pic-${n}`;
const keyframes = (...ats: Array<[string, number]>): Keyframe[] => ats.map(([key, at]) => ({ key, at }));
/** The finest time the models use — one frame at 24 fps. */
const FRAME = 1 / KEYFRAME_FPS;

describe('keyframe markers — px ↔ seconds', () => {
    it('a time becomes px from the box edge at the timeline zoom', () => {
        // 10 s shot, 100 px/s → 5 s sits at the middle of the box.
        expect(keyframePx(5, 100)).toBe(500);
        expect(keyframePx(0, 100)).toBe(0);
        expect(keyframePx(10, 100)).toBe(1000);
    });

    it('a px offset becomes a time again (round trip)', () => {
        expect(keyframeAtFromPx(500, 100, 10)).toBe(5);
        expect(keyframeAtFromPx(0, 100, 10)).toBe(0);
        expect(keyframeAtFromPx(1000, 100, 10)).toBe(10);
    });

    it('px → time → px is the same pixel (the marker does not drift)', () => {
        // Within a frame: the time is snapped to 1/24 s (and 6-dp rounded) on the way through,
        // so a marker may come back under a pixel away — never visibly off its own frame.
        const pps = 37;
        for (const at of [0, 0.5, 1.25, 3.3, 7.75, 10]) {
            const back = keyframePx(keyframeAtFromPx(keyframePx(at, pps), pps, 10), pps);
            expect(Math.abs(back - keyframePx(at, pps))).toBeLessThan(keyframePx(FRAME, pps));
        }
    });
});

describe('keyframe markers — snapping to the models’ frame', () => {
    it('a time is snapped to the nearest 1/24 s', () => {
        // 0.02 s is less than half a frame (0.0208…) → 0.
        expect(keyframeAtFromPx(0.02 * 100, 100, 10)).toBe(0);
        expect(keyframeAtFromPx(FRAME * 100, 100, 10)).toBeCloseTo(FRAME, 6);
        // 3.3 s snaps to the nearest frame — the frame NUMBER is exact, never a raw float.
        const frames = keyframeAtFromPx(3.3 * 100, 100, 10) * KEYFRAME_FPS;
        expect(Math.round(frames)).toBe(Math.round(3.3 * KEYFRAME_FPS));
        expect(Math.abs(frames - Math.round(frames))).toBeLessThan(1e-4);
    });

    it('two drop points less than half a frame apart become the SAME time', () => {
        const a = keyframeAtFromPx(2.0 * 100, 100, 10);
        const b = keyframeAtFromPx((2.0 + FRAME / 4) * 100, 100, 10);
        expect(a).toBe(b);
    });

    it('a drag is clamped to the shot — never before 0, never past its end', () => {
        expect(keyframeAtFromPx(-40, 100, 10)).toBe(0);
        expect(keyframeAtFromPx(99999, 100, 10)).toBe(10);
    });

    it('a nonsense zoom never divides by zero', () => {
        expect(Number.isFinite(keyframeAtFromPx(120, 0, 10))).toBe(true);
        expect(keyframeAtFromPx(0, 0, 10)).toBe(0);
    });
});

describe('keyframe markers — the drag feeds the KF-3 helper unchanged', () => {
    it('a snapped drag lands EXACTLY where the helper would put it', () => {
        // A marker at 2 s dragged 30 px right on a 10 s / 100 px/s box → 2.3 s, snapped.
        const want = keyframeAtFromPx(keyframePx(2, 100) + 30, 100, 10);
        const list = setKeyframe(keyframes([K(1), 0], [K(2), 2], [K(3), 10]), K(2), want, 10);
        expect(list.find(k => k.key === K(2))!.at).toBe(want);
    });

    it('a marker dragged past its neighbour stops one frame short of it', () => {
        // K2 between K1 (0) and K3 (10); the drop point lands past K3's time.
        const want = keyframeAtFromPx(keyframePx(99, 100), 100, 10);   // px past the end
        const list = setKeyframe(keyframes([K(1), 0], [K(2), 5], [K(3), 10]), K(2), want, 10);
        expect(list.find(k => k.key === K(2))!.at).toBeCloseTo(10 - FRAME, 5);
        expect(list.map(k => k.key)).toEqual([K(1), K(2), K(3)]);      // the film keeps its order
    });

    it('every marker still maps to a unique frame index after a drag', () => {
        const dragged = setKeyframe(keyframes([K(1), 0], [K(2), 5], [K(3), 10]), K(2), keyframeAtFromPx(330, 100, 10), 10);
        const frames = dragged.map(k => Math.round(k.at * KEYFRAME_FPS));
        expect(new Set(frames).size).toBe(frames.length);
    });
});
