import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    DEPTH_MODEL, DEPTH_BLUR_DEFAULTS, blurAmountAt, depthBlur, depthInput, depthInputSize, depthMapKey, depthReadyLine,
    depthSelection, depthSplit, depthToMap, depthToRgba, focusDepth, maskShare, maxBlurRadius,
} from '@/lib/depth';
import { depthMapKeyForHash } from '@/lib/depth-vault';
import { CREDITS } from '@/lib/credits';

describe('Depth (Job 46) — model pin + licence', () => {
    it('is Depth Anything V2 SMALL (Apache-2.0), one pinned 8-bit file with size + sha', () => {
        expect(DEPTH_MODEL.id).toBe('onnx-community/depth-anything-v2-small');
        expect(DEPTH_MODEL.licence).toBe('Apache-2.0');
        expect(DEPTH_MODEL.revision).toMatch(/^[0-9a-f]{40}$/);
        expect(DEPTH_MODEL.files).toHaveLength(1);
        const f = DEPTH_MODEL.files[0];
        expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(f.bytes).toBeGreaterThan(15e6);
        expect(f.bytes).toBeLessThan(30e6);
        // Base / Large are non-commercial — never.
        expect(DEPTH_MODEL.id).not.toMatch(/base|large/i);
    });
    it('the fetch script reads depth.ts, and Credits lists it', () => {
        const src = readFileSync(join(process.cwd(), 'scripts/local-ai/fetch-browser-models.mjs'), 'utf8');
        expect(src).toContain("'src/lib/depth.ts'");
        const c = CREDITS.find(x => x.what.includes('Depth Anything V2 Small'));
        expect(c?.licence).toBe('Apache-2.0');
    });
    it('plain progress line', () => {
        expect(depthReadyLine(40.4)).toBe('Getting depth ready… 40%');
        expect(depthReadyLine(-3)).toBe('Getting depth ready… 0%');
        expect(depthReadyLine(130)).toBe('Getting depth ready… 100%');
    });
});

describe('Depth — model input / output', () => {
    it('shorter side 518, both sides a multiple of 14', () => {
        expect(depthInputSize(1920, 1080)).toEqual({ tw: 924, th: 518 });
        const p = depthInputSize(1080, 1920);
        expect(p.tw).toBe(518);
        expect(p.th % 14).toBe(0);
        expect(() => depthInputSize(0, 10)).toThrow(/0×10/);
    });
    it('normalises with ImageNet mean / std, planar', () => {
        const w = 28, h = 28;
        const rgba = new Uint8ClampedArray(w * h * 4).fill(255);
        const { data, tw, th } = depthInput(rgba, w, h);
        expect(data.length).toBe(3 * tw * th);
        expect(data[0]).toBeCloseTo((1 - 0.485) / 0.229, 3);
        expect(data[tw * th]).toBeCloseTo((1 - 0.456) / 0.224, 3);
    });
    it('depthToMap stretches to 0–255 and scales up to the FULL picture size', () => {
        const tw = 4, th = 2;
        const pred = [0, 1, 2, 3, 4, 5, 6, 7];
        const m = depthToMap(pred, tw, th, 40, 20);
        expect(m.length).toBe(800);
        expect(m[0]).toBeLessThan(20);
        expect(m[799]).toBeGreaterThan(235);
        expect(() => depthToMap([1, 2], 4, 2, 4, 2)).toThrow(/expected 8/);
        expect(() => depthToMap([NaN, NaN, NaN, NaN], 2, 2, 2, 2)).toThrow(/not finite/);
    });
    it('a flat answer is a flat mid-grey map (no divide by zero)', () => {
        expect([...depthToMap([5, 5, 5, 5], 2, 2, 2, 2)]).toEqual([128, 128, 128, 128]);
    });
    it('depth map → grey opaque RGBA', () => {
        expect([...depthToRgba([0, 200])]).toEqual([0, 0, 0, 255, 200, 200, 200, 255]);
    });
});

describe('Depth — vault key (next to the picture)', () => {
    it('follows the picture FILE fingerprint, no project id (the Bin never adopts it)', () => {
        const h = 'a'.repeat(64);
        expect(depthMapKeyForHash(h)).toBe(`depth-map:sha256:${h}`);
        expect(depthMapKey('shot-img:x')).toBe('depth-map:shot-img:x');
    });
});

/** A 2-plane scene: left half far (depth 40), right half near (depth 220); a checker so blur is visible. */
function scene(w: number, h: number) {
    const rgba = new Uint8ClampedArray(w * h * 4);
    const depth = new Uint8ClampedArray(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const v = ((x >> 1) + (y >> 1)) % 2 ? 255 : 0;
        rgba.set([v, v, v, 255], i * 4);
        depth[i] = x < w / 2 ? 40 : 220;
    }
    return { rgba, depth };
}
const contrast = (rgba: Uint8ClampedArray, w: number, x0: number, x1: number, y0: number, y1: number) => {
    let lo = 255, hi = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const v = rgba[(y * w + x) * 4]; lo = Math.min(lo, v); hi = Math.max(hi, v); }
    return hi - lo;
};

describe('Depth blur', () => {
    it('focus depth = median round the click; outside the picture is loud', () => {
        const { depth } = scene(40, 20);
        expect(focusDepth(depth, 40, 20, { x: 35, y: 10 })).toBe(220);
        expect(focusDepth(depth, 40, 20, { x: 3, y: 10 })).toBe(40);
        expect(() => focusDepth(depth, 40, 20, { x: 500, y: 500 })).toThrow(/outside/);
    });
    it('blur grows with depth distance, honours near / far falloff (0 = stays sharp)', () => {
        expect(blurAmountAt(128, 128, DEPTH_BLUR_DEFAULTS)).toBe(0);
        expect(blurAmountAt(20, 200, { near: 50, far: 50 })).toBe(1);
        expect(blurAmountAt(20, 200, { near: 50, far: 0 })).toBe(0); // farther, far falloff off
        expect(blurAmountAt(250, 20, { near: 0, far: 100 })).toBe(0); // nearer, near falloff off
        const soft = blurAmountAt(150, 128, { near: 10, far: 10 }), hard = blurAmountAt(150, 128, { near: 90, far: 90 });
        expect(hard).toBeGreaterThan(soft);
    });
    it('focus on the near half: near stays pixel-sharp, far goes soft; full-size opaque out', () => {
        const w = 120, h = 60;
        const { rgba, depth } = scene(w, h);
        const out = depthBlur(rgba, w, h, depth, { x: 100, y: 30 }, { amount: 100, near: 50, far: 80 });
        expect(out.length).toBe(w * h * 4);
        expect(out[3]).toBe(255);
        // sharp side untouched (well inside it)
        for (let y = 10; y < 50; y++) for (let x = 80; x < 115; x++) expect(out[(y * w + x) * 4]).toBe(rgba[(y * w + x) * 4]);
        expect(contrast(out, w, 5, 50, 10, 50)).toBeLessThan(60);
        expect(contrast(rgba, w, 5, 50, 10, 50)).toBe(255);
    });
    it('Blur amount 0 = the picture unchanged', () => {
        const { rgba, depth } = scene(20, 10);
        expect(maxBlurRadius(0, 20, 10)).toBe(0);
        expect([...depthBlur(rgba, 20, 10, depth, { x: 2, y: 2 }, { amount: 0, near: 100, far: 100 })]).toEqual([...rgba]);
    });
    it('wrong sizes are a loud error', () => {
        expect(() => depthBlur(new Uint8ClampedArray(16), 4, 4, new Uint8ClampedArray(16), { x: 0, y: 0 }, DEPTH_BLUR_DEFAULTS)).toThrow(/expected 16/);
    });
});

describe('Depth → selection', () => {
    it('Otsu split lands between the two planes; near / far are each other’s inverse', () => {
        const { depth } = scene(40, 20);
        const t = depthSplit(depth);
        expect(t).toBeGreaterThan(40);
        expect(t).toBeLessThan(220);
        const near = depthSelection(depth, 'near', t), far = depthSelection(depth, 'far', t);
        expect(maskShare(near)).toBeCloseTo(0.5, 5);
        expect(near[39]).toBe(255);
        expect(near[0]).toBe(0);
        for (let i = 0; i < near.length; i++) expect(near[i] + far[i]).toBe(255);
    });
});
