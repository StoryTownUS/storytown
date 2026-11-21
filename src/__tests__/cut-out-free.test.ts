import { describe, expect, it, beforeEach } from 'vitest';
import {
    CUTOUT_MODEL, CUTOUT_SIZE, CUT_OUT_ENGINE_KEY, applyCutOutMask, cutOutInput, cutOutReadyLine, freeCutOutMask,
    getCutOutEngine, FREE_CUT_OUT_AVAILABLE, maskCoverage, maskFromLogits, resetCutOutEngineMemo, setCutOutEngine, subscribeCutOutEngine,
} from '@/lib/cut-out-free';
import { cutOutAction } from '@/lib/compose-actions';
import { addImageLayerDoc, cutOutLayerDoc } from '@/lib/compose-add-layer';
import { createComposeDoc, type ComposeDoc } from '@/lib/compose-doc';
import { CREDITS } from '@/lib/credits';
import { readFileSync } from 'node:fs';

const S = CUTOUT_SIZE;

describe('Job 45 free Cut out — pinned model', () => {
    it('is BiRefNet lite, MIT, fp16, pinned rev, one hosted file with size + sha', () => {
        expect(CUTOUT_MODEL.id).toBe('onnx-community/BiRefNet_lite-ONNX');
        expect(CUTOUT_MODEL.licence).toBe('MIT');
        expect(CUTOUT_MODEL.revision).toMatch(/^[0-9a-f]{40}$/);
        expect(CUTOUT_MODEL.files).toHaveLength(1);
        expect(CUTOUT_MODEL.files[0].path).toBe('onnx/model_fp16.onnx');
        expect(CUTOUT_MODEL.files[0].bytes).toBeGreaterThan(100e6);
        expect(CUTOUT_MODEL.files[0].bytes).toBeLessThan(130e6);
        expect(CUTOUT_MODEL.files[0].sha256).toMatch(/^[0-9a-f]{64}$/);
    });
    it('never names a non-commercial model', () => {
        const src = readFileSync('src/lib/cut-out-free.ts', 'utf8') + readFileSync('src/services/cut-out-free/worker.ts', 'utf8');
        expect(src).not.toMatch(/RMBG|briaai|depth-anything/i);
        expect(src).not.toMatch(/huggingface\.co/);
    });
    it('the fetch script reads this lib (one source of truth)', () => {
        expect(readFileSync('scripts/local-ai/fetch-browser-models.mjs', 'utf8')).toContain("'src/lib/cut-out-free.ts'");
    });
    it('is credited', () => {
        const c = CREDITS.find(x => /BiRefNet/.test(x.what));
        expect(c?.licence).toBe('MIT');
    });
    it('plain progress line', () => {
        expect(cutOutReadyLine(40)).toBe('Getting cut out ready… 40%');
        expect(cutOutReadyLine(140)).toBe('Getting cut out ready… 100%');
    });
});

describe('engine choice', () => {
    const store = new Map<string, string>();
    beforeEach(() => {
        store.clear();
        (globalThis as { localStorage?: unknown }).localStorage = {
            getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); },
        };
        resetCutOutEngineMemo();
    });
    it('free is greyed out (coming soon, owner 2026-11-02): always paid until Job 49', () => {
        setCutOutEngine('free');
        expect(getCutOutEngine()).toBe(FREE_CUT_OUT_AVAILABLE ? 'free' : 'paid');
    });
    it.skipIf(!FREE_CUT_OUT_AVAILABLE)('defaults to free, remembers paid, tells listeners', () => {
        resetCutOutEngineMemo(); store.clear?.();
        expect(getCutOutEngine()).toBe('free');
        let n = 0;
        const off = subscribeCutOutEngine(() => n++);
        setCutOutEngine('paid');
        expect(getCutOutEngine()).toBe('paid');
        expect(store.get(CUT_OUT_ENGINE_KEY)).toBe('paid');
        resetCutOutEngineMemo();
        expect(getCutOutEngine()).toBe('paid');
        off();
        setCutOutEngine('free');
        expect(n).toBe(1);
    });
});

function solid(w: number, h: number, rgb: [number, number, number]) {
    const a = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) { a[i * 4] = rgb[0]; a[i * 4 + 1] = rgb[1]; a[i * 4 + 2] = rgb[2]; a[i * 4 + 3] = 255; }
    return a;
}

describe('pixels', () => {
    it('input is 1024² planar, ImageNet-normalised', () => {
        const x = cutOutInput(solid(30, 20, [255, 0, 128]), 30, 20);
        expect(x.length).toBe(3 * S * S);
        expect(x[0]).toBeCloseTo((1 - 0.485) / 0.229, 3);
        expect(x[S * S + 5]).toBeCloseTo((0 - 0.456) / 0.224, 3);
        expect(x[2 * S * S + 9]).toBeCloseTo((128 / 255 - 0.406) / 0.225, 2);
    });
    it('mask is at the picture FULL size, sharp and smooth (logits scaled, then squashed)', () => {
        // left half subject (+10), right half background (-10)
        const logits = new Float32Array(S * S);
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) logits[y * S + x] = x < S / 2 ? 10 : -10;
        const W = 3000, H = 2000;
        const m = maskFromLogits(logits, W, H);
        expect(m.length).toBe(W * H);
        expect(m[1000 * W + 100]).toBe(255);
        expect(m[1000 * W + 2900]).toBe(0);
        // the edge is only a few pixels wide even though the model saw 1024 px (3000/1024 ≈ 3×)
        let soft = 0;
        for (let x = 0; x < W; x++) { const v = m[1000 * W + x]; if (v > 5 && v < 250) soft++; }
        expect(soft).toBeGreaterThan(0);
        expect(soft).toBeLessThan(8);
    });
    it('apply keeps RGB, alpha = min(alpha, mask)', () => {
        const px = solid(2, 1, [10, 20, 30]);
        px[7] = 100;
        const out = applyCutOutMask(px, new Uint8ClampedArray([200, 255]));
        expect(Array.from(out)).toEqual([10, 20, 30, 200, 10, 20, 30, 100]);
    });
    it('coverage', () => {
        expect(maskCoverage(new Uint8ClampedArray([0, 0, 255, 255]))).toBe(0.5);
        expect(maskCoverage(new Uint8ClampedArray(0))).toBe(0);
    });
    it('freeCutOutMask: model gets the 1024² input, the answer comes back at w×h; a wrong answer is loud', async () => {
        let seen = 0;
        const m = await freeCutOutMask(solid(50, 40, [1, 2, 3]), 50, 40, async inp => { seen = inp.length; return new Float32Array(S * S).fill(8); });
        expect(seen).toBe(3 * S * S);
        expect(m.length).toBe(50 * 40);
        expect(m[0]).toBe(255);
        await expect(freeCutOutMask(solid(4, 4, [0, 0, 0]), 4, 4, async () => new Float32Array(10))).rejects.toThrow(/expected 1024/);
        await expect(freeCutOutMask(new Uint8ClampedArray(0), 0, 0, async () => new Float32Array(S * S))).rejects.toThrow(/empty/);
    });
    it('the free result goes through THE Cut out action (new layer by id, source hidden), mask = the free mask at full size', () => {
        const W = 8, H = 6;
        let d: ComposeDoc = createComposeDoc('shot-img:p:s:a', 2000, 1000, 'doc1');
        d = addImageLayerDoc(d, { id: 'L1', name: 'Maya', mediaKey: 'compose-pic:doc1:L1', width: W, height: H });
        const px = solid(W, H, [9, 9, 9]);
        const mask = new Uint8ClampedArray(W * H).map((_, i) => (i % W < 4 ? 255 : 0));
        const cut = cutOutAction(d, 'L1', 'L2', 'compose-pic:doc1:L2', { data: applyCutOutMask(px, mask), width: W, height: H }, { W, H });
        expect(cut.doc).toEqual(cutOutLayerDoc(d, 'L1', 'L2', 'compose-pic:doc1:L2'));
        expect(cut.mask.length).toBe(W * H * 4);
        for (let i = 0; i < W * H; i++) expect(cut.mask[i * 4 + 3]).toBe(mask[i]); // same size = 1:1, alpha = the free mask
        const layers = cut.doc.layers.map(l => [l.id, l.visible]);
        expect(layers).toContainEqual(['L2', true]);
        expect(layers).toContainEqual(['L1', false]);
    });
});
