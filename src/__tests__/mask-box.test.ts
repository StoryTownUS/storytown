import { describe, expect, it } from 'vitest';
import { BOX_MIN, boxToPixels, boxWords, maskEngine, parseBox, snapRatio, unionBoxes } from '@/lib/coverage/mask-box';

describe('mask-box — the AD draws the section, the app makes the mask (owner 2026-10-30)', () => {
    it('reads a tight box, pads it, keeps it inside the picture', () => {
        const b = parseBox([0.7, 0.1, 0.9, 0.3])!;
        expect(b).toEqual({ left: 0.66, top: 0.06, right: 0.94, bottom: 0.34 });
        expect(parseBox([0, 0, 0.1, 0.1])!.left).toBe(0);
    });
    it('takes percent, a 0–1000 grid, strings and objects the same way', () => {
        const want = parseBox([0.2, 0.2, 0.4, 0.5]);
        expect(parseBox([20, 20, 40, 50])).toEqual(want);
        expect(parseBox([200, 200, 400, 500])).toEqual(want);
        expect(parseBox('0.2, 0.2, 0.4, 0.5')).toEqual(want);
        expect(parseBox({ left: 0.2, top: 0.2, right: 0.4, bottom: 0.5 })).toEqual(want);
        expect(parseBox([0.4, 0.5, 0.2, 0.2])).toEqual(want); // corners in any order
    });
    it('never a speck: grows to the smallest edit area', () => {
        const b = parseBox([0.5, 0.5, 0.5001, 0.5001])!;
        expect(b.right - b.left).toBeGreaterThanOrEqual(BOX_MIN - 1e-9);
        expect(b.bottom - b.top).toBeGreaterThanOrEqual(BOX_MIN - 1e-9);
    });
    it('the whole picture, junk or nothing → not a section edit (a redo, asked as such)', () => {
        expect(parseBox([0, 0, 1, 1])).toBeNull();
        expect(parseBox(undefined)).toBeNull();
        expect(parseBox([0.1, 0.2])).toBeNull();
        expect(parseBox(['a', 0, 1, 1])).toBeNull();
        expect(parseBox([0.3, 0.3, 0.3, 0.6])).toBeNull(); // zero width
    });
    it('several problems on one wall → one box around them', () => {
        const u = unionBoxes([parseBox([0.1, 0.1, 0.2, 0.2]), parseBox([0.6, 0.5, 0.7, 0.6])])!;
        expect(u).toEqual({ left: 0.06, top: 0.06, right: 0.74, bottom: 0.64 });
        expect(unionBoxes([null, undefined])).toBeNull();
    });
    it('the box in the picture’s exact pixels', () => {
        expect(boxToPixels({ left: 0.5, top: 0.25, right: 0.75, bottom: 0.5 }, 1920, 1080)).toEqual({ x: 960, y: 270, w: 480, h: 270 });
    });
    it('plain words for where it is', () => {
        expect(boxWords({ left: 0.7, top: 0.05, right: 0.95, bottom: 0.25 })).toBe('the top right (about 5% of the picture)');
        expect(boxWords({ left: 0.05, top: 0.5, right: 0.3, bottom: 0.9 })).toBe('the bottom left (about 10% of the picture)');
    });
    it('uses the Inpaint pick when it takes a mask, else the first that does; none → none', () => {
        const nb = { id: 'nb', supportsMask: false }, fill = { id: 'fill', supportsMask: true }, gpt = { id: 'gpt', supportsMask: true };
        expect(maskEngine([nb, fill, gpt], gpt)).toBe(gpt);
        expect(maskEngine([nb, fill, gpt], nb)).toBe(fill);
        expect(maskEngine([nb], nb)).toBeUndefined();
    });
    it('keeps the wall picture’s shape', () => {
        expect(snapRatio(1920, 1080)).toBe('16:9');
        expect(snapRatio(1024, 1024)).toBe('1:1');
    });
});
