import { describe, it, expect, vi, beforeEach } from 'vitest';

// In-memory media store: saved blobs come back on getMedia. No real IDB / no project store.
const STORE = new Map<string, Blob>();
const putMediaToBin = vi.fn(async (blob: Blob, meta: { mediaKey: string }) => { STORE.set(meta.mediaKey, blob); return 'asset-1'; });
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: (b: Blob, m: { mediaKey: string }) => putMediaToBin(b, m) }));
vi.mock('@/lib/media-store', () => ({ getMedia: async (k: string) => STORE.get(k) ?? null }));

import {
    addLayer, clearCornerPin, createComposeDoc, docToLayerPoint, flattenComposeDoc, flipLayer, getLayer, loadComposeDoc, moveLayer,
    moveLayerTo, removeLayer, renameLayer, rotateLayer, saveComposeDoc, scaleLayer, setBlur, setCornerPin, setOpacity, setTransform,
    setVisible, setMask, startCornerPin, validateComposeDoc,
    type ComposeDoc, type ComposeImage,
} from '@/lib/compose-doc';

const ids = (d: ComposeDoc) => d.layers.map(l => l.id);
const doc3 = () => {
    let d = createComposeDoc('shot-img:p:s:t1', 4096, 2304, 'doc-1');
    d = addLayer(d, { id: 'a', mediaKey: 'shot-img:p:s:a' });
    d = addLayer(d, { id: 'b', mediaKey: 'shot-img:p:s:b' });
    d = addLayer(d, { id: 'c', mediaKey: 'shot-img:p:s:c' });
    return d;
};

// ── A recording fake canvas (node env has no canvas) ──
type Call = { op: string; args: unknown[]; alpha: number; filter: string };
function fakeCanvas(w: number, h: number) {
    const calls: Call[] = [];
    const ctx = {
        globalAlpha: 1, filter: 'none', globalCompositeOperation: 'source-over',
        save() { calls.push({ op: 'save', args: [], alpha: this.globalAlpha, filter: this.filter }); },
        restore() { this.globalAlpha = 1; this.filter = 'none'; calls.push({ op: 'restore', args: [], alpha: 1, filter: 'none' }); },
        translate(...a: unknown[]) { calls.push({ op: 'translate', args: a, alpha: this.globalAlpha, filter: this.filter }); },
        rotate(...a: unknown[]) { calls.push({ op: 'rotate', args: a, alpha: this.globalAlpha, filter: this.filter }); },
        scale(...a: unknown[]) { calls.push({ op: 'scale', args: a, alpha: this.globalAlpha, filter: this.filter }); },
        drawImage(...a: unknown[]) { calls.push({ op: 'drawImage', args: a, alpha: this.globalAlpha, filter: this.filter }); },
    };
    return { width: w, height: h, getContext: () => ctx, calls };
}
const img = (name: string, w = 1000, h = 500) => ({ name, width: w, height: h }) as unknown as ComposeImage;

describe('compose-doc ops — by id, new doc each time', () => {
    it('adds on top, by id', () => {
        expect(ids(doc3())).toEqual(['a', 'b', 'c']);
    });

    it('reorders by id: up / down / top / bottom', () => {
        const d = doc3();
        expect(ids(moveLayer(d, 'a', 'up'))).toEqual(['b', 'a', 'c']);
        expect(ids(moveLayer(d, 'c', 'down'))).toEqual(['a', 'c', 'b']);
        expect(ids(moveLayer(d, 'a', 'top'))).toEqual(['b', 'c', 'a']);
        expect(ids(moveLayer(d, 'c', 'bottom'))).toEqual(['c', 'a', 'b']);
        expect(ids(moveLayer(d, 'c', 'up'))).toEqual(['a', 'b', 'c']); // already top
        expect(ids(moveLayer(d, 'a', 'down'))).toEqual(['a', 'b', 'c']); // already bottom
    });

    it('edits the right layer after a reorder (identity by id, not position)', () => {
        let d = moveLayer(doc3(), 'a', 'top');
        d = renameLayer(d, 'a', 'Deke');
        d = setOpacity(d, 'a', 0.4);
        d = setBlur(d, 'a', 3);
        d = setVisible(d, 'b', false);
        d = setTransform(d, 'a', { x: 10, rotate: 15, flipX: true });
        expect(getLayer(d, 'a')).toMatchObject({ name: 'Deke', opacity: 0.4, blur: 3, visible: true });
        expect(getLayer(d, 'a').transform).toMatchObject({ x: 10, y: 0, scale: 1, rotate: 15, flipX: true, flipY: false });
        expect(getLayer(d, 'b').visible).toBe(false);
        expect(ids(removeLayer(d, 'b'))).toEqual(['c', 'a']);
    });

    it('stores corner pin points and can clear them', () => {
        const corners = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }] as const;
        let d = setTransform(doc3(), 'b', { corners: [...corners] as never });
        expect(getLayer(d, 'b').transform.corners).toEqual(corners);
        d = setTransform(d, 'b', { corners: undefined });
        expect('corners' in getLayer(d, 'b').transform).toBe(false);
    });

    it('unknown id → plain loud error, for every op', () => {
        const d = doc3();
        const ops: Array<() => unknown> = [
            () => removeLayer(d, 'zz'), () => renameLayer(d, 'zz', 'x'), () => setVisible(d, 'zz', true),
            () => setOpacity(d, 'zz', 1), () => setBlur(d, 'zz', 1), () => setTransform(d, 'zz', {}),
            () => moveLayer(d, 'zz', 'up'), () => setMask(d, 'zz', undefined),
        ];
        for (const op of ops) expect(op).toThrow(/no layer with id "zz"/);
        expect(() => addLayer(d, { id: 'a', mediaKey: 'shot-img:x' })).toThrow(/already exists/);
    });

    it('never mutates the old doc (undo-friendly)', () => {
        const d = doc3();
        const snapshot = JSON.stringify(d);
        const layersRef = d.layers;
        const aRef = d.layers[0];
        moveLayer(d, 'a', 'top'); renameLayer(d, 'a', 'x'); setOpacity(d, 'a', 0.1); setBlur(d, 'a', 9);
        setVisible(d, 'a', false); setTransform(d, 'a', { x: 99 }); removeLayer(d, 'b');
        addLayer(d, { mediaKey: 'shot-img:new' });
        expect(JSON.stringify(d)).toBe(snapshot);
        expect(d.layers).toBe(layersRef);
        expect(d.layers[0]).toBe(aRef);
        const d2 = setOpacity(d, 'a', 0.5);
        expect(d2).not.toBe(d);
        expect(d2.layers[1]).toBe(d.layers[1]); // untouched layers are shared, not copied
    });
});

describe('blob: URLs are refused (vanishing-image law)', () => {
    it('on create / add / mask', () => {
        expect(() => createComposeDoc('blob:http://localhost/abc', 10, 10)).toThrow(/not a MediaKey/);
        expect(() => addLayer(doc3(), { mediaKey: 'blob:http://localhost/abc' })).toThrow(/not a MediaKey/);
        expect(() => addLayer(doc3(), { mediaKey: 'shot-img:ok', maskMediaKey: 'blob:x' })).toThrow(/not a MediaKey/);
        expect(() => setMask(doc3(), 'a', 'data:image/png;base64,AAA')).toThrow(/not a MediaKey/);
    });

    it('on save (doc edited by hand) and on load (bad JSON in the store)', async () => {
        const d = doc3();
        const hacked = { ...d, layers: [{ ...d.layers[0], mediaKey: 'blob:http://localhost/x' }] };
        await expect(saveComposeDoc(hacked)).rejects.toThrow(/not a MediaKey/);
        expect(putMediaToBin).not.toHaveBeenCalled();
        STORE.set('compose-doc:evil:1', new Blob([JSON.stringify(hacked)]));
        await expect(loadComposeDoc('compose-doc:evil:1')).rejects.toThrow(/not a MediaKey/);
    });
});

describe('save → load round trip through the Bin', () => {
    beforeEach(() => { STORE.clear(); putMediaToBin.mockClear(); });

    it('saves JSON via putMediaToBin and loads the same doc back', async () => {
        let d = setTransform(setOpacity(doc3(), 'b', 0.25), 'c', { scale: 2, flipY: true });
        d = setMask(d, 'a', 'mask-img:p:a');
        const key = await saveComposeDoc(d, { label: 'Deke over plate' });
        expect(key).toMatch(/^compose-doc:doc-1:\d+$/);
        expect(putMediaToBin).toHaveBeenCalledTimes(1);
        const [blob, meta] = putMediaToBin.mock.calls[0] as unknown as [Blob, Record<string, unknown>];
        expect(blob.type).toBe('application/json');
        expect(meta).toMatchObject({ mediaKey: key, type: 'edit', label: 'Deke over plate' });
        expect(await blob.text()).not.toMatch(/blob:/);
        expect(await loadComposeDoc(key)).toEqual(d);
    });

    it('loud errors on bad data', async () => {
        await expect(loadComposeDoc('shot-img:x')).rejects.toThrow(/not a compose document key/);
        await expect(loadComposeDoc('compose-doc:none:1')).rejects.toThrow(/not in the media store/);
        STORE.set('compose-doc:j:1', new Blob(['{not json']));
        await expect(loadComposeDoc('compose-doc:j:1')).rejects.toThrow(/not valid JSON/);
        STORE.set('compose-doc:j:2', new Blob([JSON.stringify({ ...doc3(), width: 0 })]));
        await expect(loadComposeDoc('compose-doc:j:2')).rejects.toThrow(/width/);
        const d = doc3();
        STORE.set('compose-doc:j:3', new Blob([JSON.stringify({ ...d, layers: [d.layers[0], d.layers[0]] })]));
        await expect(loadComposeDoc('compose-doc:j:3')).rejects.toThrow(/duplicate layer id/);
        STORE.set('compose-doc:j:4', new Blob([JSON.stringify({ ...d, layers: [{ ...d.layers[0], opacity: 2 }] })]));
        await expect(loadComposeDoc('compose-doc:j:4')).rejects.toThrow(/opacity/);
        expect(() => validateComposeDoc(null)).toThrow(/bad document/);
    });
});

describe('flattenComposeDoc — full size, layers in order', () => {
    const loader = vi.fn(async (k: string) => img(k));

    it('4096×2304 stays 4096×2304 (never downscaled)', async () => {
        const made: Array<[number, number]> = [];
        const out = await flattenComposeDoc(doc3(), loader, (w, h) => { made.push([w, h]); return fakeCanvas(w, h) as never; });
        expect([out.width, out.height]).toEqual([4096, 2304]);
        expect(made[0]).toEqual([4096, 2304]);
        const draws = (out as unknown as ReturnType<typeof fakeCanvas>).calls.filter(c => c.op === 'drawImage');
        expect(draws[0].args).toEqual([expect.objectContaining({ name: 'shot-img:p:s:t1' }), 0, 0, 4096, 2304]);
        expect(draws.slice(1).map(c => (c.args[0] as { name: string }).name)).toEqual(['shot-img:p:s:a', 'shot-img:p:s:b', 'shot-img:p:s:c']);
    });

    it('skips hidden layers, honours opacity / blur / transform', async () => {
        let d = setVisible(doc3(), 'b', false);
        d = setOpacity(d, 'c', 0.5);
        d = setBlur(d, 'c', 4);
        d = setTransform(d, 'c', { x: 100, y: -50, scale: 2, rotate: 90, flipX: true });
        loader.mockClear();
        const out = await flattenComposeDoc(d, loader, (w, h) => fakeCanvas(w, h) as never) as unknown as ReturnType<typeof fakeCanvas>;
        expect(loader.mock.calls.map(c => c[0])).not.toContain('shot-img:p:s:b');
        const draws = out.calls.filter(c => c.op === 'drawImage');
        expect(draws).toHaveLength(3);
        const cDraw = draws[2];
        expect(cDraw.alpha).toBe(0.5);
        expect(cDraw.filter).toBe('blur(4px)');
        expect(cDraw.args.slice(1)).toEqual([-500, -250, 1000, 500]);
        expect(out.calls.filter(c => c.op === 'translate').at(-1)!.args).toEqual([2048 + 100, 1152 - 50]);
        expect(out.calls.filter(c => c.op === 'rotate').at(-1)!.args[0]).toBeCloseTo(Math.PI / 2);
        expect(out.calls.filter(c => c.op === 'scale').at(-1)!.args).toEqual([-2, 2]);
    });

    it('applies a mask on a layer-sized scratch canvas (destination-in)', async () => {
        const d = setMask(doc3(), 'a', 'mask-img:p:a');
        const canvases: Array<ReturnType<typeof fakeCanvas>> = [];
        await flattenComposeDoc(d, loader, (w, h) => { const c = fakeCanvas(w, h); canvases.push(c); return c as never; });
        expect(canvases).toHaveLength(2);
        expect([canvases[1].width, canvases[1].height]).toEqual([1000, 500]);
        const maskDraw = canvases[1].calls.filter(c => c.op === 'drawImage')[1];
        expect((maskDraw.args[0] as { name: string }).name).toBe('mask-img:p:a');
        expect((canvases[1].getContext() as { globalCompositeOperation: string }).globalCompositeOperation).toBe('destination-in');
        expect(canvases[0].calls.filter(c => c.op === 'drawImage')[1].args[0]).toBe(canvases[1]);
    });

    it('corner pin draws through the homography on a doc-size scratch (mesh fallback), output stays full size', async () => {
        const pin: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] =
            [{ x: 100, y: 200 }, { x: 1300, y: 150 }, { x: 1250, y: 900 }, { x: 150, y: 800 }];
        let d = setTransform(doc3(), 'a', { corners: pin });
        d = setOpacity(d, 'a', 0.7);
        const canvases: Array<ReturnType<typeof meshCanvas>> = [];
        const out = await flattenComposeDoc(d, loader, (w, h) => { const c = meshCanvas(w, h); canvases.push(c); return c as never; }, { warp: 'mesh' });
        expect([out.width, out.height]).toEqual([4096, 2304]);
        expect(canvases).toHaveLength(2);
        expect([canvases[1].width, canvases[1].height]).toEqual([4096, 2304]); // scratch = doc size
        const meshDraws = canvases[1].calls.filter(c => c.op === 'drawImage');
        expect(meshDraws.length).toBeGreaterThanOrEqual(2 * 8 * 8); // ≥ 8×8 cells × 2 triangles
        const pinDraw = canvases[0].calls.filter(c => c.op === 'drawImage')[1];
        expect(pinDraw.args).toEqual([canvases[1], 0, 0, 4096, 2304]);
        expect(pinDraw.alpha).toBe(0.7);
    });
});

/** fakeCanvas + the path / clip / setTransform calls the mesh painter needs. */
function meshCanvas(w: number, h: number) {
    const c = fakeCanvas(w, h);
    const ctx = c.getContext() as Record<string, unknown>;
    for (const op of ['beginPath', 'moveTo', 'lineTo', 'closePath', 'clip', 'setTransform']) {
        ctx[op] = (...a: unknown[]) => { c.calls.push({ op, args: a, alpha: 1, filter: 'none' }); };
    }
    return c;
}

describe('transform ops (step 4) — by id, undo-friendly (new doc each time)', () => {
    it('flip toggles only the named layer, after a reorder', () => {
        const d0 = moveLayer(doc3(), 'a', 'top');
        const d1 = flipLayer(d0, 'a', 'x');
        expect(getLayer(d1, 'a').transform.flipX).toBe(true);
        expect(getLayer(d1, 'b').transform.flipX).toBe(false);
        expect(getLayer(d0, 'a').transform.flipX).toBe(false); // old doc untouched
        expect(getLayer(flipLayer(d1, 'a', 'x'), 'a').transform.flipX).toBe(false);
        expect(getLayer(flipLayer(d1, 'c', 'y'), 'c').transform.flipY).toBe(true);
    });

    it('rotate by id, normalised to (-180, 180]', () => {
        const d = rotateLayer(doc3(), 'b', 270);
        expect(getLayer(d, 'b').transform.rotate).toBe(-90);
        expect(getLayer(d, 'a').transform.rotate).toBe(0);
        expect(getLayer(rotateLayer(d, 'b', -540), 'b').transform.rotate).toBe(180);
        expect(() => rotateLayer(d, 'nope', 10)).toThrow();
    });

    it('scale / move by id; scale must be > 0', () => {
        const d = scaleLayer(moveLayerTo(doc3(), 'c', 40, -12), 'c', 1.5);
        expect(getLayer(d, 'c').transform).toMatchObject({ x: 40, y: -12, scale: 1.5 });
        expect(() => scaleLayer(d, 'c', 0)).toThrow(/above 0/);
    });

    it('Perspective starts where the layer is (no jump); moving a pinned layer shifts all 4 corners', () => {
        let d = setTransform(doc3(), 'a', { x: 10, y: 20, scale: 0.5 });
        d = startCornerPin(d, 'a', 1000, 500);
        const c = getLayer(d, 'a').transform.corners!;
        expect(c[0]).toEqual({ x: 2048 + 10 - 250, y: 1152 + 20 - 125 });
        expect(c[2]).toEqual({ x: 2048 + 10 + 250, y: 1152 + 20 + 125 });
        const moved = getLayer(moveLayerTo(d, 'a', 110, 20), 'a').transform.corners!;
        moved.forEach((p, i) => { expect(p.x).toBeCloseTo(c[i].x + 100); expect(p.y).toBeCloseTo(c[i].y); });
        expect(getLayer(clearCornerPin(d, 'a'), 'a').transform.corners).toBeUndefined();
    });

    it('refuses a crossed (bow-tie) corner pin loudly', () => {
        const bow = [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 100, y: 0 }, { x: 0, y: 100 }] as const;
        expect(() => setCornerPin(doc3(), 'a', [...bow] as never)).toThrow(/Corner pin/);
    });

    it('docToLayerPoint inverts the draw (brushes land under the pointer)', () => {
        const t = { x: 100, y: -50, scale: 2, rotate: 90, flipX: true, flipY: false };
        // Layer pixel (0,0) of a 1000×500 layer: local (-500,-250) → flip (500,-250) → scale (1000,-500) → rot90 (500,1000) → + centre.
        const p = docToLayerPoint(t, 1000, 500, 4096, 2304, { x: 2048 + 100 + 500, y: 1152 - 50 + 1000 });
        expect(p.x).toBeCloseTo(0); expect(p.y).toBeCloseTo(0);
    });
});
