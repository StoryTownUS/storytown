import { describe, it, expect, vi, beforeEach } from 'vitest';

// Job 12 — the AD's composeShotPicture: same compose-actions as the Layers buttons, a NEW take, priced Cut out.

const STORE = new Map<string, Blob>();
const putMediaToBin = vi.fn(async (blob: Blob, meta: { mediaKey: string }) => { STORE.set(meta.mediaKey, blob); return 'asset-1'; });
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: (b: Blob, m: { mediaKey: string }) => putMediaToBin(b, m) }));
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<object>()), getMedia: async (k: string) => STORE.get(k) ?? null }));

const ROWS: Array<{ id: string; media?: Record<string, unknown> }> = [];
vi.mock('@/stores/project-store', () => ({
    useProjectStore: { getState: () => ({ project: { id: 'p1', shotRows: ROWS }, updateShotRow: (id: string, patch: Record<string, unknown>) => { const r = ROWS.find(x => x.id === id); if (r) Object.assign(r, patch); } }) },
}));

import { runComposeShotPicture, composeShotPicture, type ComposeShotDeps } from '@/lib/assistant-director/ad-compose';
import { applyComposeSteps, cutOutAction, cutOutSendSize, resolveLayerRef, saveAndFlattenCompose, countCutOuts } from '@/lib/compose-actions';
import { addImageLayerDoc, BASE_LAYER_ID, cutOutLayerDoc, alphaToMask } from '@/lib/compose-add-layer';
import { createComposeDoc, type ComposeDoc } from '@/lib/compose-doc';
import { resolveShotTakeRef, saveShotPictureTake } from '@/lib/shot-picture-edit';
import { estimateADToolCost } from '@/lib/assistant-director/ad-budget';
import { MEDIA_CHECKED } from '@/lib/assistant-director/ad-change-check';

// ── fake pixels (node has no canvas) ──
type Img = { width: number; height: number; tag: string; data?: Uint8ClampedArray };
function fakeCanvas(w: number, h: number) {
    const noop = () => {};
    const ctx = new Proxy({ globalAlpha: 1, filter: 'none', globalCompositeOperation: 'source-over' } as Record<string, unknown>, {
        get: (t, k) => (k in t ? t[k as string] : noop),
        set: (t, k, v) => { t[k as string] = v; return true; },
    });
    return { width: w, height: h, tag: 'canvas', getContext: () => ctx };
}
const img = (tag: string, width: number, height: number): Img => ({ tag, width, height });

function deps(over: Partial<ComposeShotDeps<Img>> = {}) {
    const saved: Array<{ shotId: string; how: string; recipe: unknown }> = [];
    const removeBackground = vi.fn(async (i: Img) => {
        const s = cutOutSendSize(i.width, i.height);
        return { width: s.w, height: s.h, data: new Uint8ClampedArray(s.w * s.h * 4).fill(255) };
    });
    const d: ComposeShotDeps<Img> = {
        io: {
            load: async (k) => (k === 'shot-img:p1:s1:a' ? img('A', 4096, 2304) : k === 'shot-img:p1:s1:b' ? img('B', 1024, 1024) : k === 'bin:prop' ? img('prop', 640, 480) : null),
            fullMask: (w, h) => img('mask', w, h),
            rgba: (i) => i.data ?? new Uint8ClampedArray(i.width * i.height * 4).fill(255),
            fromRgba: (data, w, h) => ({ tag: 'mask', width: w, height: h, data }),
            removeBackground,
            newId: (() => { let n = 0; return () => `L${++n}`; })(),
        },
        toBlob: async (i) => new Blob([i.tag]),
        createCanvas: (w, h) => fakeCanvas(w, h) as never,
        saveTake: vi.fn(async (shotId: string, _b: Blob, how: string, recipe?: unknown) => { saved.push({ shotId, how, recipe }); return 'shot-img:p1:s1:c'; }),
        resolveTake: resolveShotTakeRef,
        ...over,
    };
    return { d, saved, removeBackground };
}

beforeEach(() => {
    STORE.clear(); putMediaToBin.mockClear();
    ROWS.length = 0;
    ROWS.push({ id: 's1', media: { imageRef: 'shot-img:p1:s1:a', imageVersions: ['shot-img:p1:s1:a', 'shot-img:p1:s1:b'], imageVersionMeta: [{ ref: 'shot-img:p1:s1:a', label: 'Take A' }, { ref: 'shot-img:p1:s1:b', label: 'Take B' }] } });
});

describe('compose-actions — the same functions the buttons call', () => {
    it('cutOutAction = cutOutLayerDoc + alphaToMask (the panel’s old inline code)', () => {
        let d: ComposeDoc = createComposeDoc('shot-img:p:s:a', 2000, 1000, 'doc');
        d = addImageLayerDoc(d, { id: 'x', name: 'Hero', mediaKey: 'compose-pic:doc:x', width: 30, height: 15 });
        const cut = { width: 4, height: 2, data: new Uint8ClampedArray(4 * 2 * 4).fill(200) };
        const r = cutOutAction(d, 'x', 'y', 'compose-pic:doc:y', cut, { W: 30, H: 15 });
        expect(r.doc).toEqual(cutOutLayerDoc(d, 'x', 'y', 'compose-pic:doc:y'));
        expect(r.mask.length).toBe(30 * 15 * 4);
        expect(r.mask).toEqual(alphaToMask(cut.data, 4, 2, 30, 15, {}));
        expect(() => cutOutAction(d, BASE_LAYER_ID, 'z', 'compose-pic:doc:z', cut, { W: 1, H: 1 })).toThrow();
    });

    it('cutOutSendSize caps the long side at 2048, never upscales', () => {
        expect(cutOutSendSize(4096, 2304)).toMatchObject({ w: 2048, h: 1152 });
        expect(cutOutSendSize(800, 600)).toMatchObject({ w: 800, h: 600, k: 1 });
    });

    it('resolveLayerRef: id or name, never position; loud on unknown / ambiguous', () => {
        let d: ComposeDoc = createComposeDoc('shot-img:p:s:a', 100, 100, 'doc');
        d = addImageLayerDoc(d, { id: 'x', name: 'Hero', mediaKey: 'compose-pic:doc:x', width: 10, height: 10 });
        expect(resolveLayerRef(d, 'hero')).toBe('x');
        expect(resolveLayerRef(d, 'x')).toBe('x');
        expect(resolveLayerRef(d, 'base')).toBe(BASE_LAYER_ID);
        expect(() => resolveLayerRef(d, '0')).toThrow(/no layer “0”/);
        d = addImageLayerDoc(d, { id: 'y', name: 'Hero', mediaKey: 'compose-pic:doc:y', width: 10, height: 10 });
        expect(() => resolveLayerRef(d, 'Hero')).toThrow(/Two layers/);
    });

    it('saveAndFlattenCompose: every piece → the Bin, doc saved, full-size flatten; missing pixels throw before any write', async () => {
        let d: ComposeDoc = createComposeDoc('shot-img:p:s:a', 4096, 2304, 'doc');
        d = addImageLayerDoc(d, { id: 'x', name: 'Hero', mediaKey: 'compose-pic:doc:x', width: 640, height: 480 });
        await expect(saveAndFlattenCompose<Img>(d, { pic: (id) => (id === BASE_LAYER_ID ? img('A', 4096, 2304) : undefined), mask: () => undefined },
            { toBlob: async () => new Blob(['x']), createCanvas: (w, h) => fakeCanvas(w, h) as never })).rejects.toThrow(/no pixels/);
        expect(putMediaToBin).not.toHaveBeenCalled();
        const r = await saveAndFlattenCompose<Img>(d, { pic: (id) => (id === BASE_LAYER_ID ? img('A', 4096, 2304) : img('x', 640, 480)), mask: () => img('m', 640, 480) },
            { toBlob: async () => new Blob(['x']), createCanvas: (w, h) => fakeCanvas(w, h) as never, stamp: 7 });
        expect(r).toMatchObject({ width: 4096, height: 2304, layers: 1 });
        expect(r.doc.layers[0]).toMatchObject({ mediaKey: 'compose-pic:doc:x:7', maskMediaKey: 'compose-mask:doc:x:7' });
        expect(putMediaToBin.mock.calls.map(c => c[1].mediaKey)).toEqual(['compose-pic:doc:base:7', 'compose-pic:doc:x:7', 'compose-mask:doc:x:7', r.docKey]);
    });

    it('applyComposeSteps: refuses the base, unknown ops, brush strokes; reports "Step N"', async () => {
        const { d } = deps();
        const start = { doc: createComposeDoc('shot-img:p1:s1:a', 4096, 2304, 'doc'), base: img('A', 4096, 2304) };
        const io = { ...d.io, takeKey: (t: string) => resolveShotTakeRef(ROWS[0].media!, t) };
        await expect(applyComposeSteps(start, [{ op: 'opacity', layer: 'base', value: 0.5 }], io)).rejects.toThrow(/Step 1 \(opacity\).*base/);
        await expect(applyComposeSteps(start, [{ op: 'addLayer', take: 'B' }, { op: 'paint', layer: 'Take B' }], io)).rejects.toThrow(/Step 2 \(paint\).*unknown op.*brush/);
        await expect(applyComposeSteps(start, [{ op: 'addLayer', take: 'Z' }], io)).rejects.toThrow(/Step 1.*Take A, Take B/);
        await expect(applyComposeSteps(start, [{ op: 'addLayer', mediaKey: 'bin:prop', take: 'B' }], io)).rejects.toThrow(/exactly one/);
    });
});

describe('composeShotPicture — the AD door', () => {
    it('add a take + Bin picture, cut out, move, fade → ONE new take with the compose recipe; old takes kept', async () => {
        const { d, saved, removeBackground } = deps();
        const r = await runComposeShotPicture({
            shotId: 's1',
            steps: [
                { op: 'addLayer', take: 'B', name: 'hero' },
                { op: 'addLayer', mediaKey: 'bin:prop' },
                { op: 'cutOut', layer: 'hero' },
                { op: 'setTransform', layer: 'L3', x: 200, scale: 0.6 },
                { op: 'opacity', layer: 'Bin picture', value: 0.5 },
                { op: 'moveLayer', layer: 'Bin picture', to: 'top' },
            ],
        }, d);
        expect(r.ok, r.message).toBe(true);
        expect(removeBackground).toHaveBeenCalledTimes(1);
        expect(removeBackground.mock.calls[0][0]).toMatchObject({ tag: 'B', width: 1024 }); // the ORIGINAL full-res layer
        expect(saved).toHaveLength(1);
        expect(saved[0]).toMatchObject({ shotId: 's1', how: 'compose' });
        const recipe = saved[0].recipe as { compose: { docKey: string; layerCount: number; width: number; height: number; steps: unknown[] } };
        expect(recipe.compose).toMatchObject({ layerCount: 3, width: 4096, height: 2304 });
        expect(recipe.compose.steps).toHaveLength(6);
        expect(STORE.has(recipe.compose.docKey)).toBe(true); // the doc is in the Bin → reopenable
        expect(r.data).toMatchObject({ takeRef: 'shot-img:p1:s1:c', width: 4096, height: 2304, layers: 3, cutOuts: 1 });
        expect(ROWS[0].media!.imageVersions).toEqual(['shot-img:p1:s1:a', 'shot-img:p1:s1:b']); // untouched by the tool itself
    });

    it('a bad step → ok:false and NOTHING saved (no Bin pieces, no take)', async () => {
        const { d, saved } = deps();
        const r = await runComposeShotPicture({ shotId: 's1', steps: [{ op: 'addLayer', take: 'B' }, { op: 'blur', layer: 'nope', value: 3 }] }, d);
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/Step 2 \(blur\).*no layer “nope”.*Nothing was saved/);
        expect(saved).toHaveLength(0);
        expect(putMediaToBin).not.toHaveBeenCalled();
    });

    it('a failing remover → loud, nothing saved', async () => {
        const { d, saved } = deps();
        d.io.removeBackground = async () => { throw new Error('No Remove BG engine connected'); };
        const r = await runComposeShotPicture({ shotId: 's1', steps: [{ op: 'addLayer', take: 'B' }, { op: 'cutOut', layer: 'Take B' }] }, d);
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/No Remove BG engine/);
        expect(saved).toHaveLength(0);
    });

    it('no shot / no picture / no steps → plain refusals', async () => {
        const { d } = deps();
        expect((await runComposeShotPicture({ shotId: 'zz', steps: [{ op: 'hide', layer: 'x' }] }, d)).message).toMatch(/isn't on the storyboard/);
        ROWS.push({ id: 's2', media: {} });
        expect((await runComposeShotPicture({ shotId: 's2', steps: [{ op: 'hide', layer: 'x' }] }, d)).message).toMatch(/no picture/);
        expect((await runComposeShotPicture({ shotId: 's1', steps: [] }, d)).message).toMatch(/Give the steps/);
    });
});

describe('composeShotPicture — wiring + price', () => {
    it('is costly, sits in a change-check list', () => {
        expect(composeShotPicture.classification).toBe('costly');
        expect(MEDIA_CHECKED.has('composeShotPicture')).toBe(true);
    });

    it('no cutOut = free; cutOut × price; unknown price → asks (null), never guessed', () => {
        const free = estimateADToolCost(composeShotPicture, { shotId: 's1', steps: [{ op: 'addLayer', take: 'B' }] });
        expect(free).toBe(0);
        const two = estimateADToolCost(composeShotPicture, { steps: [{ op: 'cutOut', layer: 'a' }, { op: 'cutOut', layer: 'b' }] }, { imageCostUsd: 0.01 });
        expect(two).toBeCloseTo(0.02);
        const unknown = estimateADToolCost(composeShotPicture, { steps: [{ op: 'cutOut', layer: 'a' }] });
        expect(unknown).toBeNull();
        expect(countCutOuts([{ op: 'cutOut' }, { op: 'blur' }])).toBe(1);
    });
});

describe('saveShotPictureTake with a compose recipe — reopenable like a Layers-panel flatten', () => {
    it('appends a NEW take (old kept) and puts the Compose recipe (options.composeDocKey) on its Bin lineage', async () => {
        const ref = await saveShotPictureTake('s1', new Blob(['png']), 'compose', {
            provider: 'compose',
            compose: { docKey: 'compose-doc:d1:5', layerCount: 2, width: 4096, height: 2304 },
        });
        const media = ROWS[0].media as { imageVersions: string[]; imageRef: string; imageVersionMeta: Array<{ ref: string; label: string; compose?: unknown }> };
        expect(media.imageVersions).toEqual(['shot-img:p1:s1:a', 'shot-img:p1:s1:b', ref]);
        expect(media.imageVersionMeta.find(m => m.ref === ref)).toMatchObject({ label: 'Take C (compose)', compose: { docKey: 'compose-doc:d1:5' } });
        const meta = putMediaToBin.mock.calls.at(-1)![1] as unknown as { lineage: { recipe: { tool: string; params: { options: Record<string, unknown> } }; recipeLine: string } };
        const { savedComposeDocKey } = await import('@/lib/compose-reopen');
        expect(meta.lineage.recipe.tool).toBe('Compose');
        expect(savedComposeDocKey(meta.lineage.recipe.params as never)).toBe('compose-doc:d1:5');
        expect(meta.lineage.recipeLine).toMatch(/Compose/);
    });
});
