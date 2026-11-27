// Premiere writes start/end = -1 for a clip edge inside a transition. Numbers from the owner's real
// export (temp-soundtrack.xml, 2026-10-16): A1 = [in 0 out 1907, start 0 end -1] then
// [in 6132 out 6851, start -1 end 2530] with a 96-frame "Cross Fade (+3dB)" at 1811–1907, 30 fps.
import { describe, it, expect } from 'vitest';
import { resolveTransitionOverlaps, type ParsedClip } from '../vendor/ltx-editor/frontend/lib/timeline-import';

const fps = 30;
const clip = (name: string, start: number, end: number, inF: number, outF: number): ParsedClip => ({
    name, mediaRefId: 'f1', trackIndex: 3, trackType: 'audio',
    startTime: start / fps, duration: (end - start) / fps, sourceIn: inF / fps, sourceOut: outF / fps,
});

describe('XML import: clips joined by a cross-fade', () => {
    it('both clips survive, butt together at the middle of the fade, and the fade becomes a dissolve', () => {
        // what the parser now derives for the -1 edges: end = 0 + (1907-0); start = 2530 - (6851-6132)
        const a = clip('A', 0, 1907, 0, 1907);
        const b = clip('B', 1811, 2530, 6132, 6851);
        const [l, r] = resolveTransitionOverlaps([a, b]);
        expect(l.startTime).toBe(0);
        expect(l.startTime + l.duration).toBeCloseTo(1859 / fps, 6); // cut in the middle of 1811..1907
        expect(r.startTime).toBeCloseTo(1859 / fps, 6);
        expect(r.startTime + r.duration).toBeCloseTo(2530 / fps, 6); // right edge unchanged
        expect(r.sourceIn).toBeCloseTo((6132 + 48) / fps, 6); // same picture/sound still at the same time
        expect(r.transitionIn).toBeCloseTo(96 / fps, 6);
        expect(l.transitionIn).toBeUndefined();
    });

    it('clips that only touch are left alone', () => {
        const a = clip('A', 0, 100, 0, 100);
        const b = clip('B', 100, 200, 0, 100);
        resolveTransitionOverlaps([a, b]);
        expect(a.duration).toBeCloseTo(100 / fps, 6);
        expect(b.transitionIn).toBeUndefined();
    });

    it('clips on different tracks never affect each other', () => {
        const a = clip('A', 0, 200, 0, 200);
        const b = { ...clip('B', 100, 300, 0, 200), trackIndex: 4 };
        resolveTransitionOverlaps([a, b]);
        expect(a.duration).toBeCloseTo(200 / fps, 6);
        expect(b.startTime).toBeCloseTo(100 / fps, 6);
    });
});
