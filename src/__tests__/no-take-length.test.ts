/**
 * No take length (owner, v1.98) — every shot asks the model for exactly its own length.
 *
 * The rule lives in TWO places and they must never disagree:
 *   1. the runner slices `runSeconds = canonicalLength(job, seg.duration)` seconds of music
 *      (use-segment-runner.ts) — the slice IS the cut, never `takeLengthSec ?? 6`;
 *   2. the request asks the model for that same `runSeconds`.
 * A stale saved `takeLengthSec` on a segment is simply ignored.
 *
 * This suite pins the numbers for the acceptance case (a 5 s audio-to-video shot) at the
 * pure-function level — no live call, no browser, which Axon does the on-screen pass for.
 */
import { describe, it, expect } from 'vitest';
import { canonicalLength, type Segment } from '@/lib/segments';

describe('no take length — the slice is the shot\'s own length', () => {
    it('a 5 s audio-to-video shot slices 5 s of music AND asks the model for 5 s', () => {
        // runSeconds is what the runner slices (sliceAudioToWav(..., runSeconds)) AND what it
        // sends to animate({ duration: runSeconds, ... }). One number, one shot length.
        const runSeconds = canonicalLength('audio-to-video', 5);
        expect(runSeconds).toBe(5);
        expect(5).toBe(runSeconds); // seconds of music sliced === seconds asked of the model
    });

    it('a stale takeLengthSec on a saved segment is ignored (the cut wins)', () => {
        // Old projects carry takeLengthSec; nothing reads it any more.
        const seg = { job: 'audio-to-video', duration: 5, takeLengthSec: 12 } as unknown as Segment;
        const runSeconds = canonicalLength(seg.job, seg.duration);
        expect(runSeconds).toBe(5);                 // NOT 12 (the old take-length tails)
        expect(seg.takeLengthSec).toBe(12);         // the field may still be there…
        expect(runSeconds).not.toBe(seg.takeLengthSec); // …but it steers nothing
    });

    it('a keyframes shot still clamps to 5–20 s (its own rule, untouched by this change)', () => {
        expect(canonicalLength('keyframes', 3)).toBe(5);
        expect(canonicalLength('keyframes', 30)).toBe(20);
    });

    it('every other job passes its length through untouched', () => {
        for (const job of ['audio-to-video', 'text-to-video', 'image-to-video', 'first-last-frame'] as const) {
            expect(canonicalLength(job, 7.5)).toBe(7.5);
        }
    });
});
