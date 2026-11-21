import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Job 20 — the AD's door to the hand tools: brush (Eraser / Restore / Blur / Clone) + the Local tab's Crop / Adjust.
// Same functions as the hand: THE brush engine (compose-brush) and image-local-ops cropImage / adjustImage.

const STORE = new Map<string, Blob>();
const putMediaToBin = vi.fn(async (blob: Blob, meta: { mediaKey: string }) => { STORE.set(meta.mediaKey, blob); return 'asset-1'; });
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: (b: Blob, m: { mediaKey: string }) => putMediaToBin(b, m) }));
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<object>()), getMedia: async (k: string) => STORE.get(k) ?? null }));

const ROWS: Array<{ id: string; media?: Record<string, unknown> }> = [];
vi.mock('@/stores/project-store', () => ({
    useProjectStore: { getState: () => ({ project: { id: 'p1', shotRows: ROWS }, updateShotRow: (id: string, patch: Record<string, unknown>) => { const r = ROWS.find(x => x.id === id); if (r) Object.assign(r, patch); } }) },
}));

// Spy on THE Local-tab functions (node has no canvas): the AD step must call these very exports.
const cropSpy = vi.fn(async (_url: string, _rect: unknown, _turns?: number) => ({ url: 'data:image/png;base64,CROP', w: 30, h: 30 }));
const adjustSpy = vi.fn(async (_url: string, _a: unknown) => 'data:image/png;base64,ADJ');
vi.mock('@/lib/image-local-ops', async (orig) => ({
    ...(await orig<object>()),
    cropImage: (u: string, r: unknown, t?: number) => cropSpy(u, r, t),
    adjustImage: (u: string, a: unknown) => adjustSpy(u, a),
}));

import { runComposeShotPicture, composeShotPicture, type ComposeShotDeps } from '@/lib/assistant-director/ad-compose';
import { applyComposeSteps, planPictureSteps, type ComposeStepsIO, type BrushStrokeJob } from '@/lib/compose-actions';
import { applyBrushDab, areaStrokePath, pathDabs, type PicturePixels } from '@/lib/compose-brush';
import { BASE_LAYER_ID } from '@/lib/compose-add-layer';
import { createComposeDoc } from '@/lib/compose-doc';
import { resolveShotTakeRef, saveShotPictureTake } from '@/lib/shot-picture-edit';
import { estimateADToolCost } from '@/lib/assistant-director/ad-budget';

// ── real pixels (pure — the same maths the canvases do) ──
type Img = { width: number; height: number; tag: string; data: Uint8ClampedArray };
const W = 40, H = 30;
/** Every pixel unique: R = x, G = y, B = 7, A = 255. */
const ramp = (tag = 'A'): Img => {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; data[i] = x; data[i + 1] = y; data[i + 2] = 7; data[i + 3] = 255; }
    return { tag, width: W, height: H, data };
};
const at = (im: Img, x: number, y: number) => Array.from(im.data.slice((y * im.width + x) * 4, (y * im.width + x) * 4 + 4));
const copy = (i: Img): Img => ({ ...i, data: new Uint8ClampedArray(i.data) });

/** The test's paintStroke: THE pure twin of the canvas dab (applyBrushDab), on copies. */
const paintStroke = vi.fn(({ tool, pic, mask, dabs, p, off }: BrushStrokeJob<Img>) => {
    const outPic = tool === 'clone' ? copy(pic) : pic;
    const outMask = mask ? copy(mask) : undefined;
    for (const d of dabs) applyBrushDab(tool, { pic: outPic as PicturePixels, mask: outMask as PicturePixels | undefined, src: pic as PicturePixels, off }, d, p);
    return { pic: outPic, mask: outMask };
});

function io(over: Partial<ComposeStepsIO<Img>> = {}): ComposeStepsIO<Img> {
    return {
        load: async (k) => (k === 'shot-img:p1:s1:a' ? ramp('A') : k === 'shot-img:p1:s1:b' || k === 'bin:prop' ? ramp('B') : null),
        takeKey: (t) => resolveShotTakeRef(ROWS[0].media!, t),
        fullMask: (w, h) => ({ tag: 'mask', width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) }),
        rgba: (i) => i.data,
        fromRgba: (data, w, h) => ({ tag: 'mask', width: w, height: h, data }),
        removeBackground: async () => { throw new Error('no paid remover in these tests'); },
        newId: (() => { let n = 0; return () => `L${++n}`; })(),
        paintStroke,
        ...over,
    };
}
const start = () => ({ doc: createComposeDoc('shot-img:p1:s1:a', W, H, 'doc'), base: ramp('A') });
const inBox = (x: number, y: number, b: { x: number; y: number; w: number; h: number }) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;

function fakeCanvas(w: number, h: number) {
    const noop = () => {};
    const ctx = new Proxy({ globalAlpha: 1, filter: 'none', globalCompositeOperation: 'source-over' } as Record<string, unknown>, {
        get: (t, k) => (k in t ? t[k as string] : noop),
        set: (t, k, v) => { t[k as string] = v; return true; },
    });
    return { width: w, height: h, tag: 'canvas', getContext: () => ctx };
}
function deps(over: Partial<ComposeShotDeps<Img>> = {}) {
    const saved: Array<{ shotId: string; how: string; recipe: unknown }> = [];
    const saveTake = vi.fn(async (shotId: string, _b: Blob, how: string, recipe?: unknown) => { saved.push({ shotId, how, recipe }); return 'shot-img:p1:s1:c'; });
    const locate = vi.fn(async (_shot: string, thing: string) => (thing.includes('sign')
        ? { box: { left: 0.25, top: 0, right: 0.75, bottom: 0.4 }, note: 'two shop signs' }
        : { box: null, seen: 'a plain brick wall and a door' }));
    const d: ComposeShotDeps<Img> = {
        io: io(),
        toBlob: async (i) => new Blob([i.tag]),
        createCanvas: (w, h) => fakeCanvas(w, h) as never,
        saveTake,
        resolveTake: resolveShotTakeRef,
        locate,
        toDataUrl: () => 'data:image/png;base64,BASE',
        dataUrlToBlob: async (u) => new Blob([u]),
        ...over,
    };
    return { d, saved, saveTake, locate };
}

beforeEach(() => {
    STORE.clear(); putMediaToBin.mockClear(); paintStroke.mockClear(); cropSpy.mockClear(); adjustSpy.mockClear();
    ROWS.length = 0;
    ROWS.push({ id: 's1', media: { imageRef: 'shot-img:p1:s1:a', imageVersions: ['shot-img:p1:s1:a', 'shot-img:p1:s1:b'], imageVersionMeta: [{ ref: 'shot-img:p1:s1:a', label: 'Take A' }, { ref: 'shot-img:p1:s1:b', label: 'Take B' }] } });
});

describe('areaStrokePath — the AD\'s "paint this box" as one hand-like stroke', () => {
    it('every dab sits a full radius inside the box; a brush bigger than the box throws', () => {
        const box = { x: 5, y: 4, w: 20, h: 12 };
        const dabs = pathDabs(areaStrokePath(box, 6), 1);
        expect(dabs.length).toBeGreaterThan(10);
        for (const d of dabs) {
            expect(d.x).toBeGreaterThanOrEqual(box.x + 3 - 1e-9); expect(d.x).toBeLessThanOrEqual(box.x + box.w - 3 + 1e-9);
            expect(d.y).toBeGreaterThanOrEqual(box.y + 3 - 1e-9); expect(d.y).toBeLessThanOrEqual(box.y + box.h - 3 + 1e-9);
        }
        expect(() => areaStrokePath(box, 13)).toThrow(/doesn't fit/);
        expect(() => areaStrokePath({ x: 0, y: 0, w: 0, h: 5 }, 2)).toThrow(/empty/);
    });
});

describe('brush step — THE brush engine, only inside the area', () => {
    it('eraser on a layer: mask changes ONLY inside the box (and is erased there); picture untouched', async () => {
        const box = { x: 10, y: 8, w: 14, h: 12 };
        const r = await applyComposeSteps(start(), [
            { op: 'addLayer', mediaKey: 'bin:prop', name: 'sign' },
            { op: 'brush', layer: 'sign', tool: 'eraser', preset: 'hard', area: box },
        ], io());
        expect(paintStroke).toHaveBeenCalledTimes(1);
        expect(paintStroke.mock.calls[0][0].tool).toBe('eraser');
        const m = r.masks.get('L1')!;
        let changedInside = 0;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            const a = m.data[(y * W + x) * 4 + 3];
            if (!inBox(x, y, box)) expect(a, `outside ${x},${y}`).toBe(255);
            else if (a < 255) changedInside++;
        }
        expect(changedInside).toBeGreaterThan(box.w * box.h * 0.6);
        expect(at(r.masks.get('L1')!, 17, 14)[3]).toBe(0); // the middle is gone
        expect(r.done.at(-1)).toMatch(/eraser \(hard, \d+px\) on “sign” over 14×12 at 10,8/);
    });

    it('0–1 boxes are fractions of the picture', async () => {
        const r = await applyComposeSteps(start(), [
            { op: 'addLayer', mediaKey: 'bin:prop', name: 'sign' },
            { op: 'brush', layer: 'sign', tool: 'eraser', area: { x: 0.5, y: 0.5, w: 0.25, h: 0.5 } },
        ], io());
        expect(r.done.at(-1)).toMatch(/over 10×15 at 20,15/);
    });

    it('clone: picture pixels in the box = the source at the offset; outside untouched', async () => {
        const box = { x: 2, y: 4, w: 12, h: 12 };
        const r = await applyComposeSteps(start(), [
            { op: 'brush', layer: 'picture', tool: 'clone', preset: 'hard', area: box, source: { dx: 20, dy: 3 } },
        ], io());
        const out = r.pics.get(BASE_LAYER_ID)!, orig = ramp();
        expect(paintStroke.mock.calls[0][0].off).toEqual({ dx: 20, dy: 3 });
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            if (!inBox(x, y, box)) expect(at(out, x, y), `outside ${x},${y}`).toEqual(at(orig, x, y));
        }
        expect(at(out, 8, 10)).toEqual(at(orig, 28, 13)); // the centre = the source pixel exactly (hard brush)
        expect(at(out, 5, 7)).toEqual([25, 10, 7, 255]);
        expect(r.done[0]).toMatch(/clone .* from offset 20,3/);
    });

    it('clone source as a box: offset = source box corner − area corner', async () => {
        const r = await applyComposeSteps(start(), [
            { op: 'brush', layer: 'base', tool: 'clone', preset: 'hard', area: { x: 2, y: 2, w: 10, h: 10 }, source: { x: 22, y: 12, w: 10, h: 10 } },
        ], io());
        expect(paintStroke.mock.calls[0][0].off).toEqual({ dx: 20, dy: 10 });
        expect(at(r.pics.get(BASE_LAYER_ID)!, 7, 7)).toEqual(at(ramp(), 27, 17));
    });

    it('refuses like the hand does: no source, eraser on the picture itself, a hidden layer, bad tool / preset', async () => {
        await expect(applyComposeSteps(start(), [{ op: 'brush', layer: 'picture', tool: 'clone', area: { x: 1, y: 1, w: 9, h: 9 } }], io())).rejects.toThrow(/Step 1 \(brush\): clone needs a source/);
        await expect(applyComposeSteps(start(), [{ op: 'brush', layer: 'picture', tool: 'eraser', area: { x: 1, y: 1, w: 9, h: 9 } }], io())).rejects.toThrow(/can’t be erased — add it as a layer/);
        await expect(applyComposeSteps(start(), [{ op: 'addLayer', mediaKey: 'bin:prop', name: 's' }, { op: 'hide', layer: 's' }, { op: 'brush', layer: 's', tool: 'restore', area: { x: 1, y: 1, w: 9, h: 9 } }], io())).rejects.toThrow(/Step 3.*hidden — show it/);
        await expect(applyComposeSteps(start(), [{ op: 'brush', layer: 'picture', tool: 'smudge', area: { x: 1, y: 1, w: 9, h: 9 } }], io())).rejects.toThrow(/tool must be one of eraser, restore, blur, clone/);
        await expect(applyComposeSteps(start(), [{ op: 'brush', layer: 'picture', tool: 'blur', preset: 'wet', area: { x: 1, y: 1, w: 9, h: 9 } }], io())).rejects.toThrow(/preset must be one of hard, soft, airbrush/);
        await expect(applyComposeSteps(start(), [{ op: 'brush', layer: 'picture', tool: 'blur', area: { x: 1, y: 1, w: 9, h: 9 } }], io({ paintStroke: undefined }))).rejects.toThrow(/no canvas/);
        expect(paintStroke).not.toHaveBeenCalled();
    });

    it('{ find } → the eye; the box it gives is where the brush paints', async () => {
        const locate = vi.fn(async () => ({ box: { left: 0.25, top: 0, right: 0.75, bottom: 0.4 } }));
        const r = await applyComposeSteps(start(), [{ op: 'brush', layer: 'picture', tool: 'clone', area: { find: 'the fake signs' }, source: { dx: 0, dy: 14 } }], io({ locate }));
        expect(locate).toHaveBeenCalledWith('the fake signs');
        expect(r.done[0]).toMatch(/over 20×12 at 10,0/);
    });
});

describe('composeShotPicture — brush / crop / adjust through the AD door', () => {
    it('find not there → loud "I don\'t see", NOTHING painted or saved', async () => {
        const { d, saved, saveTake } = deps();
        const r = await runComposeShotPicture({ shotId: 's1', steps: [{ op: 'brush', layer: 'picture', tool: 'blur', area: { find: 'a neon light' } }] }, d);
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/Step 1 \(brush\): I don't see “a neon light” in the shot — I see: a plain brick wall and a door\. Nothing was changed.*Nothing was saved/);
        expect(paintStroke).not.toHaveBeenCalled();
        expect(saveTake).not.toHaveBeenCalled();
        expect(saved).toHaveLength(0);
        expect(putMediaToBin).not.toHaveBeenCalled();
    });

    it('clone the plain wall over the signs → ONE new take; the eye was asked about THIS shot', async () => {
        const { d, saved, locate } = deps();
        const r = await runComposeShotPicture({ shotId: 's1', steps: [{ op: 'brush', layer: 'picture', tool: 'clone', area: { find: 'the fake signs at the top' }, source: { dx: 0, dy: 14 } }] }, d);
        expect(r.ok, r.message).toBe(true);
        expect(locate).toHaveBeenCalledWith('s1', 'the fake signs at the top');
        expect(paintStroke).toHaveBeenCalledTimes(1);
        expect(saved).toHaveLength(1);
        const recipe = saved[0].recipe as { compose: { steps: Array<{ op: string }> } };
        expect(recipe.compose.steps.map(s => s.op)).toEqual(['brush']);
        expect(r.message).toMatch(/clone .* \(two shop signs\).*The old takes are kept/);
    });

    it('crop + adjust = THE Local-tab cropImage / adjustImage (the same imports the buttons use), recipe recorded', async () => {
        const { d, saved } = deps();
        const r = await runComposeShotPicture({ shotId: 's1', steps: [{ op: 'crop', aspect: '1:1' }, { op: 'adjust', exposure: 20, warmth: -10 }] }, d);
        expect(r.ok, r.message).toBe(true);
        expect(cropSpy).toHaveBeenCalledTimes(1);
        expect(cropSpy.mock.calls[0][0]).toBe('data:image/png;base64,BASE');
        expect(cropSpy.mock.calls[0][1]).toMatchObject({ y: 0, h: 1 });
        expect((cropSpy.mock.calls[0][1] as { w: number }).w).toBeCloseTo(0.75);
        expect(adjustSpy).toHaveBeenCalledTimes(1);
        expect(adjustSpy.mock.calls[0]).toEqual(['data:image/png;base64,CROP', { exposure: 20, contrast: 0, highlights: 0, shadows: 0, saturation: 0, warmth: -10 }]);
        expect(saved[0]).toMatchObject({ how: 'crop + adjust', recipe: { provider: 'local', local: { steps: [{ op: 'crop', aspect: '1:1' }, { op: 'adjust', exposure: 20, warmth: -10 }], width: 30, height: 30 } } });
        expect(r.data).toMatchObject({ width: 30, height: 30, layers: 0 });

        // The button door: the Local tab imports these very functions from image-local-ops.
        const lightbox = readFileSync(join(process.cwd(), 'src/components/ImageEditLightbox.tsx'), 'utf8');
        expect(lightbox).toMatch(/cropImage, adjustImage[^}]*\}\s*from\s*['"]@\/lib\/image-local-ops['"]/);
        expect(lightbox).toMatch(/await cropImage\(currentUrl, cropRect, cropTurns\)/);
        expect(lightbox).toMatch(/await adjustImage\(currentUrl, adjust\)/);
    });

    it('brush then crop: layers flatten first, crop finishes; a picture step before a layer step is refused, nothing saved', async () => {
        const { d, saved } = deps();
        const ok = await runComposeShotPicture({ shotId: 's1', steps: [{ op: 'brush', layer: 'picture', tool: 'clone', preset: 'hard', area: { x: 0, y: 0, w: 10, h: 10 }, source: { dx: 20, dy: 0 } }, { op: 'crop', rect: { x: 0, y: 0, w: 30, h: 30 }, turns: 1 }] }, d);
        expect(ok.ok, ok.message).toBe(true);
        expect(cropSpy.mock.calls[0][2]).toBe(1);
        expect(saved[0]).toMatchObject({ how: 'compose', recipe: { provider: 'compose', compose: { steps: [{ op: 'brush' }] }, local: { steps: [{ op: 'crop' }] } } });

        const bad = deps();
        const r = await runComposeShotPicture({ shotId: 's1', steps: [{ op: 'crop', aspect: '16:9' }, { op: 'brush', layer: 'picture', tool: 'blur', area: { x: 0, y: 0, w: 9, h: 9 } }] }, bad.d);
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/Step 2 \(brush\): crop \/ adjust finish the picture.*Nothing was saved/);
        expect(bad.saved).toHaveLength(0);
    });

    it('bad crop / adjust settings are caught before anything runs', () => {
        expect(() => planPictureSteps([{ op: 'adjust', glow: 3 }], W, H)).toThrow(/unknown setting glow/);
        expect(() => planPictureSteps([{ op: 'adjust', exposure: 300 }], W, H)).toThrow(/-100 to 100/);
        expect(() => planPictureSteps([{ op: 'adjust' }], W, H)).toThrow(/nothing to adjust/);
        expect(() => planPictureSteps([{ op: 'crop', rect: { x: 30, y: 0, w: 20, h: 10 } }], W, H)).toThrow(/goes off/);
        expect(() => planPictureSteps([{ op: 'crop', aspect: 'wide' }], W, H)).toThrow(/aspect must be like/);
        expect(planPictureSteps([{ op: 'crop', turns: 1 }], W, H)[0]).toMatchObject({ w: H, h: W });
    });

    it('with the REAL saveShotPictureTake: a NEW take is appended, the old ones kept', async () => {
        const { d } = deps({ saveTake: saveShotPictureTake });
        const r = await runComposeShotPicture({ shotId: 's1', steps: [{ op: 'adjust', contrast: 15 }] }, d);
        expect(r.ok, r.message).toBe(true);
        const media = ROWS[0].media as { imageVersions: string[]; imageVersionMeta: Array<{ ref: string; label: string; local?: unknown }> };
        expect(media.imageVersions).toHaveLength(3);
        expect(media.imageVersions.slice(0, 2)).toEqual(['shot-img:p1:s1:a', 'shot-img:p1:s1:b']);
        const meta = media.imageVersionMeta.find(m => m.ref === media.imageVersions[2])!;
        expect(meta).toMatchObject({ label: 'Take C (adjust)', local: { steps: [{ op: 'adjust', contrast: 15 }] } });
        expect(r.message).toMatch(/saved as Take C.*old takes are kept/);
    });

    it('the description lists brush / crop / adjust and no longer says brushes are hand-only; brush / crop / adjust are free', () => {
        expect(composeShotPicture.description).toMatch(/brush \{layer, tool: eraser\|restore\|blur\|clone/);
        expect(composeShotPicture.description).toMatch(/crop \{rect/);
        expect(composeShotPicture.description).toMatch(/adjust \{exposure/);
        expect(composeShotPicture.description).not.toMatch(/NOT available here|need a hand/);
        expect(estimateADToolCost(composeShotPicture, { shotId: 's1', steps: [{ op: 'brush' }, { op: 'crop' }, { op: 'adjust' }] })).toBe(0);
    });
});
