import { describe, expect, it } from 'vitest';
import { presetSettings } from '@/lib/compose-brush';
import {
    accumulateDab, applyStrokeRect, bracketKey, clampPs, psDab, psFalloff, psFromSettings, setPsNumber,
    stepBrushHardness, stepBrushSize, unionRect,
} from '@/lib/compose-stroke';

const base = { ...presetSettings('hard', 10), size: 10, softness: 0, strength: 100, flow: 1, spacing: 0.1 };

describe('compose-stroke — Photoshop numbers', () => {
    it('maps stored settings ↔ Size / Hardness / Opacity / Flow', () => {
        const s = { ...base, softness: 30, strength: 70, flow: 0.4 };
        expect(psFromSettings(s)).toEqual({ size: 10, hardness: 70, opacity: 70, flow: 40 });
        const t = setPsNumber(setPsNumber(setPsNumber(s, 'hardness', 25), 'flow', 80), 'opacity', 50);
        expect(psFromSettings(t)).toEqual({ size: 10, hardness: 25, opacity: 50, flow: 80 });
        expect(t.spacing).toBe(s.spacing);
    });
    it('clamps and refuses not-a-number loudly', () => {
        expect(clampPs('hardness', 140)).toBe(100);
        expect(clampPs('flow', 0)).toBe(1);
        expect(() => clampPs('size', Number.NaN)).toThrow(/size/);
    });
    it('[ ] steps size like Photoshop, Shift+[ ] hardness by 25 %', () => {
        expect(stepBrushSize(5, 1)).toBe(6);
        expect(stepBrushSize(10, 1)).toBe(20);
        expect(stepBrushSize(10, -1)).toBe(9);
        expect(stepBrushSize(100, -1)).toBe(90);
        expect(stepBrushSize(100, 1)).toBe(125);
        expect(stepBrushHardness(60, 1)).toBe(75);
        expect(stepBrushHardness(60, -1)).toBe(50);
        expect(stepBrushHardness(100, 1)).toBe(100);
        expect(stepBrushHardness(0, -1)).toBe(0);
    });
    it('reads [ ] and Shift+{ } as brush keys', () => {
        expect(bracketKey({ key: '[', shiftKey: false })).toEqual({ k: 'size', dir: -1 });
        expect(bracketKey({ key: '}', code: 'BracketRight', shiftKey: true })).toEqual({ k: 'hardness', dir: 1 });
        expect(bracketKey({ key: 'e', shiftKey: false })).toBeNull();
    });
});

describe('compose-stroke — hardness / flow / opacity really change the pixels', () => {
    it('hardness = core then a straight fade to the rim', () => {
        const hard = psDab({ ...base, softness: 0 });
        const soft = psDab({ ...base, softness: 100 });
        expect(psFalloff(4.9, hard)).toBe(1);
        expect(psFalloff(5, hard)).toBe(0);
        expect(psFalloff(0, soft)).toBe(1);
        expect(psFalloff(2.5, soft)).toBeCloseTo(0.5);
    });
    it('flow builds up per dab; opacity caps the stroke', () => {
        const w = 20, h = 20;
        const d = psDab({ ...base, flow: 0.25, strength: 60 });
        const cov = new Float32Array(w * h);
        accumulateDab(cov, w, h, 10, 10, d);
        const c = 10 * w + 10;
        expect(cov[c]).toBeCloseTo(0.25);
        accumulateDab(cov, w, h, 10, 10, d);
        expect(cov[c]).toBeCloseTo(0.4375);
        for (let i = 0; i < 40; i++) accumulateDab(cov, w, h, 10, 10, d);
        expect(cov[c]).toBeCloseTo(1, 3);
        const start = new Uint8ClampedArray(w * h * 4).fill(255);
        const out = new Uint8ClampedArray(start);
        applyStrokeRect('eraser', { x0: 0, y0: 0, x1: w, y1: h }, w, h, cov, d.opacity, start, out);
        expect(out[c * 4 + 3]).toBe(102); // 255 · (1 − 0.6): Opacity 60 % never erases more than 60 %
        expect(out[c * 4]).toBe(255);      // eraser only touches the mask's alpha
        expect(out[3]).toBe(255);          // the corner was never reached
    });
    it('restore heads to white, clone copies from the offset, blur to its target', () => {
        const w = 4, h = 1;
        const cov = new Float32Array([1, 1, 1, 1]);
        const start = new Uint8ClampedArray([0, 0, 0, 0, 10, 10, 10, 255, 20, 20, 20, 255, 30, 30, 30, 255]);
        const r = { x0: 0, y0: 0, x1: 4, y1: 1 };
        const restored = new Uint8ClampedArray(start);
        applyStrokeRect('restore', r, w, h, cov, 0.5, start, restored);
        expect(Array.from(restored.slice(0, 4))).toEqual([128, 128, 128, 128]);
        const cloned = new Uint8ClampedArray(start);
        applyStrokeRect('clone', r, w, h, cov, 1, start, cloned, { data: start, off: { dx: 1, dy: 0 } });
        expect(cloned[0]).toBe(10);
        expect(cloned[12]).toBe(30); // last px: source off the picture → untouched
        expect(() => applyStrokeRect('clone', r, w, h, cov, 1, start, cloned)).toThrow(/copy from/);
        const blurred = new Uint8ClampedArray(start);
        applyStrokeRect('blur', r, w, h, cov, 1, start, blurred, { data: new Uint8ClampedArray(16).fill(200) });
        expect(blurred[4]).toBe(200);
    });
    it('dab boxes: off-picture is null, union grows', () => {
        const d = psDab(base);
        expect(accumulateDab(new Float32Array(100), 10, 10, -50, -50, d)).toBeNull();
        expect(() => accumulateDab(new Float32Array(5), 10, 10, 1, 1, d)).toThrow(/coverage/);
        expect(unionRect({ x0: 0, y0: 0, x1: 2, y1: 2 }, { x0: 1, y0: 3, x1: 5, y1: 4 })).toEqual({ x0: 0, y0: 0, x1: 5, y1: 4 });
        expect(unionRect(null, null)).toBeNull();
    });
});
