import { describe, it, expect } from 'vitest';
import {
    dilate, fillPatch, lamaInputs, LAMA_SIZE, maskBounds, outputScale, patchToLayer, REMOVE_MODEL, removeCrop,
    removeEdges, removeFill, removeReadyLine, resample, soften, strokeMask,
} from '@/lib/remove-fill';
import { CREDITS } from '@/lib/credits';
import { LOCAL_TOOL_KEYS, LOCAL_TOOLS } from '@/components/image-editor/ComposeLayers';
import { nextRemoveName } from '@/components/image-editor/ComposeRemove';
import { createComposeDoc, addLayer } from '@/lib/compose-doc';

const S = LAMA_SIZE;

describe('remove-fill — the model is pinned, permissive and ours to host', () => {
    it('LaMa ONNX, Apache-2.0, exact revision + one checked file', () => {
        expect(REMOVE_MODEL.licence).toBe('Apache-2.0');
        expect(REMOVE_MODEL.revision).toMatch(/^[0-9a-f]{40}$/);
        expect(REMOVE_MODEL.files).toHaveLength(1);
        expect(REMOVE_MODEL.files[0].bytes).toBe(208044816);
        expect(REMOVE_MODEL.files[0].sha256).toMatch(/^[0-9a-f]{64}$/);
    });
    it('credits list LaMa', () => {
        expect(CREDITS.some(c => /LaMa/.test(c.what) && c.licence === 'Apache-2.0')).toBe(true);
    });
    it('progress line in plain words', () => {
        expect(removeReadyLine(40.4)).toBe('Getting remove ready… 40%');
        expect(removeReadyLine(140)).toBe('Getting remove ready… 100%');
    });
});

describe('remove-fill — tool strip', () => {
    it('Remove is in the strip on J', () => {
        expect(LOCAL_TOOLS.find(t => t.id === 'remove')?.key).toBe('J');
        expect(LOCAL_TOOL_KEYS.j).toBe('remove');
    });
    it('layer names count up', () => {
        let d = createComposeDoc('k', 100, 100, 'doc');
        expect(nextRemoveName(d)).toBe('Remove 1');
        d = addLayer(d, { id: 'a', mediaKey: 'm', name: 'Remove 1' });
        expect(nextRemoveName(d)).toBe('Remove 2');
    });
});

describe('remove-fill — maths', () => {
    it('maskBounds: tight box, null when empty', () => {
        const a = new Uint8ClampedArray(10 * 8);
        expect(maskBounds(a, 10, 8)).toBeNull();
        a[3 * 10 + 2] = 255; a[5 * 10 + 6] = 200;
        expect(maskBounds(a, 10, 8)).toEqual({ x0: 2, y0: 3, x1: 7, y1: 6 });
    });
    it('removeCrop: small hole → 512 square at 1:1, centred, inside the picture', () => {
        const c = removeCrop({ x0: 1000, y0: 600, x1: 1060, y1: 660 }, 2752, 1536);
        expect(c.x1 - c.x0).toBe(512); expect(c.y1 - c.y0).toBe(512);
        expect(c.x0).toBe(774); expect(c.y0).toBe(374);
        const edge = removeCrop({ x0: 0, y0: 0, x1: 20, y1: 20 }, 2752, 1536);
        expect(edge).toEqual({ x0: 0, y0: 0, x1: 512, y1: 512 });
    });
    it('removeCrop: a big hole gets ~2.2× room; never bigger than the picture', () => {
        const c = removeCrop({ x0: 1100, y0: 100, x1: 1500, y1: 1450 }, 2752, 1536);
        expect(c.y1 - c.y0).toBe(1536); expect(c.x1 - c.x0).toBe(2970 > 2752 ? 2752 : 2970);
        const small = removeCrop({ x0: 10, y0: 10, x1: 50, y1: 50 }, 300, 200);
        expect(small).toEqual({ x0: 0, y0: 0, x1: 300, y1: 200 });
    });
    it('removeEdges: softer brush = wider blend', () => {
        const hard = removeEdges(2752, 1536, 1), soft = removeEdges(2752, 1536, 0);
        expect(hard.grow).toBe(11);
        expect(soft.feather).toBeGreaterThan(hard.feather);
    });
    it('dilate grows by r in each direction (square)', () => {
        const a = new Uint8ClampedArray(9 * 9); a[4 * 9 + 4] = 255;
        const d = dilate(a, 9, 9, 2);
        expect(maskBounds(d, 9, 9)).toEqual({ x0: 2, y0: 2, x1: 7, y1: 7 });
        expect(d[2 * 9 + 2]).toBe(255); expect(d[1 * 9 + 4]).toBe(0);
    });
    it('soften keeps the inside solid and the far outside clear', () => {
        const w = 40, a = new Uint8ClampedArray(w * w);
        for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) a[y * w + x] = 255;
        const s = soften(a, w, w, 4);
        expect(s[20 * w + 20]).toBe(255); expect(s[0]).toBe(0);
        expect(s[20 * w + 10]).toBeGreaterThan(60); expect(s[20 * w + 10]).toBeLessThan(200);
    });
    it('resample: same size = identity; shrink averages; grow interpolates', () => {
        const src = Float32Array.from([0, 10, 20, 30]);
        expect(Array.from(resample(src, 2, 2, 1, { x0: 0, y0: 0, x1: 2, y1: 2 }, 2, 2))).toEqual([0, 10, 20, 30]);
        expect(Array.from(resample(src, 2, 2, 1, { x0: 0, y0: 0, x1: 2, y1: 2 }, 1, 1))).toEqual([15]);
        const up = resample(Float32Array.from([0, 100]), 2, 1, 1, { x0: 0, y0: 0, x1: 2, y1: 1 }, 4, 1);
        expect(up[0]).toBe(0); expect(up[3]).toBe(100); expect(up[1]).toBeGreaterThan(0); expect(up[1]).toBeLessThan(up[2]);
    });
    it('strokeMask: hard dab is a solid disc; soft dab fades; a line joins the dabs', () => {
        const hard = strokeMask([{ x: 10, y: 10 }], 10, 1, 20, 20);
        expect(hard[10 * 20 + 10]).toBe(255); expect(hard[10 * 20 + 14]).toBe(255); expect(hard[10 * 20 + 16]).toBe(0);
        const soft = strokeMask([{ x: 10, y: 10 }], 10, 0, 20, 20);
        expect(soft[10 * 20 + 13]).toBeLessThan(255); expect(soft[10 * 20 + 13]).toBeGreaterThan(0);
        const line = strokeMask([{ x: 2, y: 10 }, { x: 18, y: 10 }], 4, 1, 20, 20);
        for (let x = 2; x <= 18; x++) expect(line[10 * 20 + x]).toBe(255);
    });
    it('lamaInputs: planar RGB 0..1 and a 0/1 hole, both 512²', () => {
        const w = 64, h = 64, rgba = new Uint8ClampedArray(w * h * 4).fill(255);
        for (let i = 0; i < w * h; i++) { rgba[i * 4] = 255; rgba[i * 4 + 1] = 0; rgba[i * 4 + 2] = 51; }
        const hole = new Uint8ClampedArray(w * h); hole[0] = 255;
        const { image, mask } = lamaInputs(rgba, w, h, hole, { x0: 0, y0: 0, x1: w, y1: h });
        expect(image.length).toBe(3 * S * S); expect(mask.length).toBe(S * S);
        expect(image[0]).toBeCloseTo(1); expect(image[S * S]).toBeCloseTo(0); expect(image[2 * S * S]).toBeCloseTo(0.2);
        expect(mask[0]).toBe(1); expect(mask[S * S - 1]).toBe(0);
    });
    it('outputScale reads 0..255 vs 0..1 off the numbers', () => {
        expect(outputScale(Float32Array.from([0, 0.5, 0.99]))).toBe(255);
        expect(outputScale(Float32Array.from([0, 128, 250]))).toBe(1);
    });
});

describe('remove-fill — the whole fill (fake model) touches only the hole + its soft edge', () => {
    const w = 900, h = 600;
    const picture = () => {
        const rgba = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < w * h; i++) { rgba[i * 4] = 40; rgba[i * 4 + 1] = 80; rgba[i * 4 + 2] = 120; rgba[i * 4 + 3] = 255; }
        return rgba;
    };
    const greenModel = async () => { const o = new Float32Array(3 * S * S); o.fill(1, S * S, 2 * S * S); return o; }; // 0..1, pure green

    it('patch = crop round the grown hole; green inside, see-through outside the soft edge', async () => {
        const hole = new Uint8ClampedArray(w * h);
        for (let y = 280; y < 320; y++) for (let x = 430; x < 470; x++) hole[y * w + x] = 255;
        let seen: { image: Float32Array; mask: Float32Array } | null = null;
        const p = await removeFill(picture(), w, h, hole, 1, async (image, mask) => { seen = { image, mask }; return greenModel(); });
        expect(p).not.toBeNull();
        expect(p!.w).toBe(512); expect(p!.h).toBe(512);
        expect(seen!.mask.reduce((s, v) => s + v, 0)).toBeGreaterThan(40 * 40);
        const layer = patchToLayer(p!, w, h);
        const at = (x: number, y: number) => Array.from(layer.subarray((y * w + x) * 4, (y * w + x) * 4 + 4));
        expect(at(450, 300)).toEqual([0, 255, 0, 255]);
        expect(at(450, 323)[3]).toBe(255); // last row of the grown hole (hole ends at 319, grow 4 px on 900×600)
        expect(at(450, 326)[3]).toBeLessThan(255); // the soft edge starts right after
        expect(at(450, 300 + 60)[3]).toBe(0); // well outside → picture untouched
        expect(at(5, 5)[3]).toBe(0); // outside the crop
    });
    it('nothing marked → null, the model is never called', async () => {
        let called = false;
        const p = await removeFill(picture(), w, h, new Uint8ClampedArray(w * h), 1, async () => { called = true; return greenModel(); });
        expect(p).toBeNull(); expect(called).toBe(false);
    });
    it('loud on wrong sizes and a wrong model answer', async () => {
        await expect(removeFill(picture(), w, h, new Uint8ClampedArray(10), 1, greenModel)).rejects.toThrow(/hole/);
        const hole = new Uint8ClampedArray(w * h); hole[300 * w + 450] = 255;
        await expect(removeFill(picture(), w, h, hole, 1, async () => new Float32Array(10))).rejects.toThrow(/answered 10 values/);
    });
    it('fillPatch keeps the grown hole fully opaque even with a wide feather', () => {
        const out = new Float32Array(3 * S * S).fill(128);
        const hole = new Uint8ClampedArray(600 * 600);
        for (let y = 200; y < 300; y++) for (let x = 200; x < 300; x++) hole[y * 600 + x] = 255;
        const p = fillPatch(out, 1, { x0: 0, y0: 0, x1: 600, y1: 600 }, hole, 600, 30);
        expect(p.rgba[(200 * 600 + 200) * 4 + 3]).toBe(255);
        expect(p.rgba[(250 * 600 + 196) * 4 + 3]).toBeGreaterThan(0);
        expect(p.rgba[(250 * 600 + 196) * 4 + 3]).toBeLessThan(255);
    });
});
