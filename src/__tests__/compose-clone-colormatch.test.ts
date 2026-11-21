import { describe, it, expect, vi } from 'vitest';

// Job 13 — Clone brush (pure pixel helper on the ONE brush engine) + Colour match (layer setting, flatten, AD step).

vi.mock('@/lib/bin-media', () => ({ putMediaToBin: async () => 'asset-1' }));

import { applyCloneDab, cloneOffset, presetSettings, strokeParams, type PicturePixels } from '@/lib/compose-brush';
import { channelStats, clampColorMatch, colorMatchPixels, colorMatchToBase } from '@/lib/compose-color-match';
import { addLayer, createComposeDoc, flattenComposeDoc, setColorMatch, validateComposeDoc, type ComposeDoc } from '@/lib/compose-doc';
import { applyComposeSteps, colorMatchAction, COMPOSE_AD_OPS } from '@/lib/compose-actions';
import { BASE_LAYER_ID } from '@/lib/compose-add-layer';

// ── pixels ──
function pic(w: number, h: number, f: (x: number, y: number) => [number, number, number, number]): PicturePixels {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(f(x, y), (y * w + x) * 4);
    return { width: w, height: h, data };
}
const at = (p: PicturePixels, x: number, y: number) => Array.from(p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 4));

describe('Clone brush — pure pixel helper', () => {
    // A unique colour per pixel so we can tell exactly where each one came from.
    const src = pic(40, 40, (x, y) => [x * 5, y * 5, 7, 255]);

    it('cloneOffset = source − stroke start (rounded)', () => {
        expect(cloneOffset({ x: 30.4, y: 12 }, { x: 10, y: 20.6 })).toEqual({ dx: 20, dy: -9 });
        expect(() => cloneOffset({ x: NaN, y: 0 }, { x: 0, y: 0 })).toThrow(/Clone/);
    });

    it('a Hard dab copies the pixels at the source offset (inside the dab only)', () => {
        const dst = pic(40, 40, () => [0, 0, 0, 255]);
        const p = strokeParams(presetSettings('hard', 8)); // radius 4, full strength, no fade
        const off = cloneOffset({ x: 25, y: 22 }, { x: 10, y: 10 }); // dx 15, dy 12
        applyCloneDab(dst, src, 10, 10, off, p);
        expect(at(dst, 10, 10)).toEqual(at(src, 25, 22));
        expect(at(dst, 11, 9)).toEqual(at(src, 26, 21));
        expect(at(dst, 8, 12)).toEqual(at(src, 23, 24));
        expect(at(dst, 20, 20)).toEqual([0, 0, 0, 255]); // outside the dab: untouched
        expect(at(dst, 10, 15)).toEqual([0, 0, 0, 255]);
    });

    it('a soft / weak dab mixes by the same falloff as every brush; off-picture source is skipped', () => {
        const dst = pic(40, 40, () => [0, 0, 0, 255]);
        const s = { ...presetSettings('hard', 8), strength: 50 };
        applyCloneDab(dst, src, 10, 10, { dx: 15, dy: 12 }, strokeParams(s));
        expect(at(dst, 10, 10)[0]).toBe(Math.round(at(src, 25, 22)[0] * 0.5));
        const edge = pic(40, 40, () => [9, 9, 9, 255]);
        applyCloneDab(edge, src, 2, 2, { dx: -10, dy: -10 }, strokeParams(presetSettings('hard', 8)));
        expect(at(edge, 2, 2)).toEqual([9, 9, 9, 255]); // source at (−8, −8) is off the picture
    });
});

describe('Colour match — pure', () => {
    const base = pic(4, 4, (x, y) => [120 + x * 10, 60 + y * 8, 200 - x * 5, 255]);
    const layer = pic(4, 4, (x, y) => [20 + x * 3, 200 - y * 2, 40 + (x + y) * 4, 255]);

    it('moves the layer mean + spread to the base at 100', () => {
        const b = channelStats(base.data), before = channelStats(layer.data);
        const after = channelStats(colorMatchToBase(layer.data, base.data, 100));
        for (let c = 0; c < 3; c++) {
            expect(Math.abs(after.mean[c] - b.mean[c])).toBeLessThan(1);
            expect(Math.abs(after.spread[c] - b.spread[c])).toBeLessThan(1);
            expect(Math.abs(after.mean[c] - b.mean[c])).toBeLessThan(Math.abs(before.mean[c] - b.mean[c]) + 1e-9);
        }
    });

    it('50 lands half way; strength 0 = unchanged; alpha untouched', () => {
        const b = channelStats(base.data), l = channelStats(layer.data);
        const half = channelStats(colorMatchPixels(layer.data, l, b, 50));
        for (let c = 0; c < 3; c++) expect(Math.abs(half.mean[c] - (l.mean[c] + b.mean[c]) / 2)).toBeLessThan(1);
        expect(Array.from(colorMatchPixels(layer.data, l, b, 0))).toEqual(Array.from(layer.data));
        const out = colorMatchPixels(layer.data, l, b, 100);
        for (let i = 3; i < out.length; i += 4) expect(out[i]).toBe(255);
    });

    it('only pixels the layer shows count (alpha × mask)', () => {
        const half = pic(2, 1, (x) => (x === 0 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
        const mask = pic(2, 1, (x) => (x === 0 ? [255, 255, 255, 255] : [255, 255, 255, 0]));
        expect(channelStats(half.data, mask.data)).toMatchObject({ mean: [255, 0, 0], count: 1 });
        expect(() => channelStats(half.data, new Uint8ClampedArray(4))).toThrow(/mask/);
    });

    it('strength is 0–100, loud on junk', () => {
        expect(clampColorMatch(140)).toBe(100);
        expect(clampColorMatch('35')).toBe(35);
        expect(() => clampColorMatch('lots')).toThrow(/0–100/);
    });
});

// ── a tiny pixel canvas (node has no canvas): enough for flatten's colour-match path ──
type Px = { width: number; height: number; data: Uint8ClampedArray };
function pxCanvas(w: number, h: number, data?: Uint8ClampedArray) {
    const c = { width: w, height: h, data: data ?? new Uint8ClampedArray(w * h * 4), drawn: [] as Px[] };
    const state: Record<string, unknown> = { globalAlpha: 1, filter: 'none', globalCompositeOperation: 'source-over' };
    const ctx = new Proxy(state, {
        get: (t, k) => {
            if (k === 'drawImage') return (src: Px) => {
                c.drawn.push({ width: src.width, height: src.height, data: new Uint8ClampedArray(src.data) });
                if (src.width !== c.width || src.height !== c.height) return;
                if (t.globalCompositeOperation === 'destination-in') {
                    for (let i = 3; i < c.data.length; i += 4) c.data[i] = Math.round((c.data[i] * src.data[i]) / 255);
                } else c.data.set(src.data);
            };
            if (k === 'getImageData') return () => ({ width: c.width, height: c.height, data: new Uint8ClampedArray(c.data) });
            if (k === 'putImageData') return (img: Px) => c.data.set(img.data);
            return k in t ? t[k as string] : () => {};
        },
        set: (t, k, v) => { t[k as string] = v; return true; },
    });
    return Object.assign(c, { getContext: () => ctx });
}

describe('Colour match — a re-editable layer setting, applied in flattenComposeDoc', () => {
    const base = pic(3, 3, (x, y) => [150 + x * 20, 90 + y * 15, 30 + x * 10, 255]);
    const layer = pic(3, 3, (x, y) => [10 + y * 4, 220 - x * 6, 120 + x * y, 255]);
    const doc0 = () => addLayer(createComposeDoc('shot-img:p:s:a', 3, 3, 'doc'), { id: 'L', name: 'Hero', mediaKey: 'compose-pic:doc:L', transform: { scale: 1 } });
    const load = async (k: string) => pxCanvas(3, 3, new Uint8ClampedArray(k === 'shot-img:p:s:a' ? base.data : layer.data)) as never;

    it('setColorMatch saves 0–100 on the layer; 0 removes it; validate checks it', () => {
        let d = setColorMatch(doc0(), 'L', 60);
        expect(d.layers[0].colorMatch).toBe(60);
        expect(() => validateComposeDoc(d)).not.toThrow();
        d = setColorMatch(d, 'L', 0);
        expect('colorMatch' in d.layers[0]).toBe(false);
        expect(() => validateComposeDoc({ ...d, layers: [{ ...d.layers[0], colorMatch: 300 }] })).toThrow(/colorMatch/);
    });

    it('flatten draws the colour-matched layer (pixels in the store unchanged)', async () => {
        const d = setColorMatch(doc0(), 'L', 100);
        const out = await flattenComposeDoc(d, load, (w, h) => pxCanvas(w, h) as never) as unknown as ReturnType<typeof pxCanvas>;
        const drawnLayer = out.drawn[out.drawn.length - 1];
        const got = channelStats(drawnLayer.data), want = channelStats(base.data);
        for (let c = 0; c < 3; c++) expect(Math.abs(got.mean[c] - want.mean[c])).toBeLessThan(1);
        expect(Array.from(drawnLayer.data)).toEqual(Array.from(colorMatchToBase(layer.data, base.data, 100)));
    });

    it('flatten without the setting draws the layer as it is', async () => {
        const out = await flattenComposeDoc(doc0(), load, (w, h) => pxCanvas(w, h) as never) as unknown as ReturnType<typeof pxCanvas>;
        expect(Array.from(out.drawn[out.drawn.length - 1].data)).toEqual(Array.from(layer.data));
    });
});

describe('Colour match — one action, two doors', () => {
    const doc0 = (): ComposeDoc => addLayer(createComposeDoc('shot-img:p:s:a', 10, 10, 'doc'), { id: 'L', name: 'Hero', mediaKey: 'compose-pic:doc:L' });
    type Img = { width: number; height: number };
    const io = {
        load: async () => null, takeKey: () => { throw new Error('no'); },
        fullMask: (w: number, h: number) => ({ width: w, height: h }), rgba: () => new Uint8ClampedArray(0),
        fromRgba: (_d: Uint8ClampedArray<ArrayBuffer>, w: number, h: number) => ({ width: w, height: h }),
        removeBackground: async () => { throw new Error('not paid here'); },
    };

    it('the AD colorMatch step = colorMatchAction (the panel button)', async () => {
        const r = await applyComposeSteps<Img>({ doc: doc0(), base: { width: 10, height: 10 } }, [{ op: 'colorMatch', layer: 'Hero', strength: 70 }], io);
        expect(r.doc).toEqual(colorMatchAction(doc0(), 'L', 70));
        expect(r.doc.layers[0].colorMatch).toBe(70);
        expect(r.done[0]).toMatch(/colour matched/);
        expect(COMPOSE_AD_OPS).toContain('colorMatch');
        const dflt = await applyComposeSteps<Img>({ doc: doc0(), base: { width: 10, height: 10 } }, [{ op: 'colorMatch', layer: 'L' }], io);
        expect(dflt.doc.layers[0].colorMatch).toBe(100);
    });

    it('refuses the base and bad strength loudly; clone is a brush step, not its own op', async () => {
        expect(() => colorMatchAction(doc0(), BASE_LAYER_ID, 50)).toThrow(/picture/);
        await expect(applyComposeSteps<Img>({ doc: doc0(), base: { width: 10, height: 10 } }, [{ op: 'colorMatch', layer: 'base' }], io)).rejects.toThrow(/Step 1 \(colorMatch\)/);
        await expect(applyComposeSteps<Img>({ doc: doc0(), base: { width: 10, height: 10 } }, [{ op: 'colorMatch', layer: 'L', strength: 400 }], io)).rejects.toThrow(/0–100/);
        await expect(applyComposeSteps<Img>({ doc: doc0(), base: { width: 10, height: 10 } }, [{ op: 'clone', layer: 'L' }], io)).rejects.toThrow(/unknown op.*brush/); // Job 20: clone = a `brush` step (tool: clone)
    });
});
