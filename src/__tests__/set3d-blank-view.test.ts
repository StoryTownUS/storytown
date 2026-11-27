// t_e80f0915 — a 3D set view that came out blank (WebGL off in the browser → all black) is NEVER saved:
// the renderer checks a 32×32 sample of the pixels and throws plain words. No WebGL context → thrown too.
import { describe, it, expect } from 'vitest';
import { BLANK_SET_VIEW_WORDS, NO_WEBGL_WORDS, assertSetViewNotBlank, pictureIsBlank, BLANK_SAMPLE } from '@/lib/set3d/render-set-view';

const N = BLANK_SAMPLE * BLANK_SAMPLE;
function rgba(f: (i: number) => [number, number, number]): Uint8ClampedArray {
    const a = new Uint8ClampedArray(N * 4);
    for (let i = 0; i < N; i++) { const [r, g, b] = f(i); a[i * 4] = r; a[i * 4 + 1] = g; a[i * 4 + 2] = b; a[i * 4 + 3] = 255; }
    return a;
}

describe('blank set view', () => {
    it('sample is 32×32', () => { expect(BLANK_SAMPLE).toBe(32); });
    it('all black → blank', () => { expect(pictureIsBlank(rgba(() => [0, 0, 0]))).toBe(true); });
    it('near black with a little noise (mean < 3/255) → blank', () => {
        expect(pictureIsBlank(rgba((i) => (i % 7 === 0 ? [9, 9, 9] : [1, 1, 1])))).toBe(true);
    });
    it('one flat colour (std-dev < 2) → blank, even when bright', () => {
        expect(pictureIsBlank(rgba(() => [120, 130, 140]))).toBe(true);
        expect(pictureIsBlank(rgba((i) => (i % 2 ? [121, 130, 140] : [120, 130, 140])))).toBe(true);
    });
    it('a real picture → not blank (bright, and a dim but varied room)', () => {
        expect(pictureIsBlank(rgba((i) => { const v = (i * 37) % 200; return [v, v * 0.8, v * 0.6]; }))).toBe(false);
        expect(pictureIsBlank(rgba((i) => { const v = 5 + ((i * 13) % 30); return [v, v, v]; }))).toBe(false);
    });
    it('assertSetViewNotBlank throws the plain words; passes a real picture', () => {
        expect(BLANK_SET_VIEW_WORDS).toBe('The 3D set view came out blank — 3D graphics may be off in this browser.');
        expect(() => assertSetViewNotBlank(rgba(() => [0, 0, 0]))).toThrow(BLANK_SET_VIEW_WORDS);
        expect(() => assertSetViewNotBlank(rgba((i) => { const v = (i * 37) % 200; return [v, v, v]; }))).not.toThrow();
    });
    it('no sample at all → blank (never a silent pass)', () => {
        expect(pictureIsBlank(new Uint8ClampedArray(0))).toBe(true);
    });
    it('no WebGL words are plain', () => {
        expect(NO_WEBGL_WORDS).toMatch(/3D graphics/);
    });
});
