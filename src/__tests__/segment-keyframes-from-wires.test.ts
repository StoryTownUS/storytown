import { describe, it, expect } from 'vitest';
import { DERIVED_VIDEO_JOBS, inputFactsOf, jobFromInputs, keyframesFromWires, type Segment } from '@/lib/segments';

/* Card KF-3a: a 3rd picture wire turns the shot into a Keyframes shot, and the pictures are
   spread evenly over it. Two pictures is still First & Last. */

const shot = (over: Partial<Segment> = {}): Segment => ({
    id: 'seg-1', kind: 'segment', job: 'image-to-video',
    start: 0, duration: 8, source: 'storyboard', ...over,
} as Segment);

describe('KF-3a — 3+ wired pictures = Keyframes', () => {
    it("'keyframes' is a derived video job (so the wiring pass re-derives it)", () => {
        expect(DERIVED_VIDEO_JOBS.has('keyframes')).toBe(true);
    });

    it('three wired pictures derive the keyframes job, not first-last-frame', () => {
        const seg = shot();
        const facts = inputFactsOf(seg, { wiredStart: 'wired', wiredEnd: 'wired', pictureCount: 3 });
        expect(jobFromInputs(seg, facts)).toBe('keyframes');
    });

    it('two wired pictures stay First & Last', () => {
        const seg = shot();
        const facts = inputFactsOf(seg, { wiredStart: 'wired', wiredEnd: 'wired', pictureCount: 2 });
        expect(jobFromInputs(seg, facts)).toBe('first-last-frame');
    });

    it('spreads 3 keys evenly over the shot and clears back to none at 2', () => {
        const dur = 6;
        const three = keyframesFromWires(['a', 'b', 'c'], undefined, dur);
        expect(three.map(k => k.key)).toEqual(['a', 'b', 'c']);
        expect(three[0].at).toBe(0);
        expect(three[three.length - 1].at).toBe(dur);
        // Evenly spaced: the middle one sits at the midpoint of the shot.
        const gaps = three.slice(1).map((k, i) => k.at - three[i].at);
        expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1e-6);

        // Dropping to 2 pictures is First & Last again — no keyframes left over.
        expect(keyframesFromWires(['a', 'b'], three, dur)).toEqual([]);
    });

    it('keys already placed on the shot keep their time when a 3rd is wired', () => {
        const dur = 10;
        const kept = keyframesFromWires(['a', 'b', 'c'], [{ key: 'a', at: 2 }], dur);
        expect(kept.find(k => k.key === 'a')!.at).toBe(2);
    });
});
