/* ═══════════════════════════════════════════════════════════════
   Hole #42 · Expand "Add space: all round, N%" (zoom out).
   A 2.05:1 logo → 16:9 grew only top/bottom; the director also needs space on EVERY side.
   1. The math (frameAllRound): equal margins on opposite sides, same shape, original centred at native size;
      grow only (0 / minus / over the max / not a number → loud refusal).
   2. The run keeps the original pixels: the mask route draws the original 1:1 at the margin offset and masks
      exactly that box; the frame route sends the untouched original + the frame.
   3. The AD door: allRound → the SAME frameAllRound; combined with ratio / sides / place → loud error, nothing runs.
   4. The editor door: imports the same frameAllRound + the same max.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'k' }) }));

import { frameAllRound, expandPicture } from '@/lib/image-tools/picture-actions';
import { EXPAND_ALL_ROUND_MAX } from '@/lib/image-tools/expand-frame';

const SRC = 'data:image/png;base64,iVBORw0KGgo=';
let bodies: Array<Record<string, any>> = [];
const answer = (json: unknown) => vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return { ok: true, status: 200, json: async () => json } as Response;
}));

describe('1 · frameAllRound: equal margins, same shape, original centred', () => {
    it('the 2.05:1 logo (544×256) at 20%: space on ALL four sides, not just top/bottom', () => {
        const f = frameAllRound(544, 256, 20);
        expect(f).toMatchObject({ width: 544 + 2 * 109, height: 256 + 2 * 51, x: 109, y: 51 });
        // equal margins on opposite sides
        expect(f.width - 544 - f.x).toBe(f.x);
        expect(f.height - 256 - f.y).toBe(f.y);
        // every side grew
        expect(f.x).toBeGreaterThan(0); expect(f.y).toBeGreaterThan(0);
        // same shape (zoom out): within a pixel of rounding
        expect(Math.abs(f.width / f.height - 544 / 256)).toBeLessThan(0.01);
    });
    it('a square picture gets the SAME margin on all four sides', () => {
        const f = frameAllRound(1000, 1000, '25%');
        expect(f).toMatchObject({ width: 1500, height: 1500, x: 250, y: 250 });
        expect(f.exact).toBeUndefined(); // no shape trim: the frame is not an asked ratio
    });
    it('accepts 20, "20" and "20%" alike; tiny pictures still get at least 1 px each side', () => {
        expect(frameAllRound(800, 600, '20')).toEqual(frameAllRound(800, 600, 20));
        expect(frameAllRound(800, 600, ' 20 % ')).toEqual(frameAllRound(800, 600, 20));
        expect(frameAllRound(3, 3, 1)).toMatchObject({ x: 1, y: 1, width: 5, height: 5 });
    });
    it('the original always fits, at native size, for many sizes and percents', () => {
        for (const [w, h] of [[544, 256], [577, 1023], [1, 1], [4000, 33]]) for (const p of [1, 7.5, 20, 50, EXPAND_ALL_ROUND_MAX]) {
            const f = frameAllRound(w, h, p);
            expect(f.x + w + f.x, `${w}x${h} ${p}`).toBe(f.width);
            expect(f.y + h + f.y, `${w}x${h} ${p}`).toBe(f.height);
        }
    });
    it('grow only: 0, a minus, over the max or a word are refused in plain words', () => {
        expect(() => frameAllRound(800, 600, 0)).toThrow(/more than 0%/);
        expect(() => frameAllRound(800, 600, '-10%')).toThrow(/only adds space/);
        expect(() => frameAllRound(800, 600, EXPAND_ALL_ROUND_MAX + 1)).toThrow(new RegExp(`up to ${EXPAND_ALL_ROUND_MAX}%`));
        expect(() => frameAllRound(800, 600, 'lots')).toThrow(/"lots" is not a percent/);
        expect(() => frameAllRound(800, 600, '')).toThrow(/is not a percent/);
    });
});

describe('2 · the run keeps the original pixels', () => {
    const ctx = { fillStyle: '', drawImage: vi.fn(), fillRect: vi.fn() };
    beforeEach(() => {
        bodies = [];
        ctx.drawImage.mockClear(); ctx.fillRect.mockClear();
        vi.stubGlobal('document', { createElement: vi.fn((tag: string) => (tag === 'canvas' ? { width: 0, height: 0, getContext: () => ctx, toDataURL: () => 'data:image/png;base64,pad' } : {})) });
        vi.stubGlobal('Image', class { naturalWidth = 544; naturalHeight = 256; onload?: () => void; set src(_v: string) { queueMicrotask(() => this.onload?.()); } });
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    it('mask route: the original is drawn 1:1 at the margin, and only the margins are masked for the engine to fill', async () => {
        answer({ outputUrl: 'https://cdn.fal/flux.png' });
        const FLUX = { providerId: 'fal-flux-fill', modelId: 'fal-ai/flux-pro/v1/fill', modelName: 'FLUX Fill', expandsByFrame: false } as never;
        const out = await expandPicture({ source: SRC, frame: (w, h) => frameAllRound(w, h, 20), engine: FLUX, engineSupportsMask: true });
        expect(out).toMatchObject({ width: 762, height: 358, fromWidth: 544, fromHeight: 256 });
        // the original at native size (544×256), placed at the 109/51 margin — never scaled
        expect(ctx.drawImage).toHaveBeenCalledWith(expect.anything(), 109, 51, 544, 256);
        // the keep box (black) is exactly the original; everything else (white) is new space
        expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 762, 358);
        expect(ctx.fillRect).toHaveBeenCalledWith(109, 51, 544, 256);
    });
    it('frame route (Bria Expand class): the ORIGINAL goes untouched + the all-round frame', async () => {
        answer({ outputUrl: 'https://cdn.fal/bria.png' });
        const BRIA = { providerId: 'fal-bria-expand', modelId: 'bria-expand', modelName: 'Bria Expand', expandsByFrame: true } as never;
        await expandPicture({ source: SRC, frame: (w, h) => frameAllRound(w, h, 20), engine: BRIA, engineSupportsMask: false });
        const req = bodies[0].request;
        expect(req.image).toBe(SRC);
        expect(req.mask).toBeUndefined();
        expect(req.providerOptions).toMatchObject({ frame: { width: 762, height: 358, x: 109, y: 51 }, sourceWidth: 544, sourceHeight: 256 });
    });
});

describe('4 · the editor door uses the same math', () => {
    it('ImageEditLightbox runs frameAllRound for "All round" and offers the same max', () => {
        const src = readFileSync(join(process.cwd(), 'src/components/ImageEditLightbox.tsx'), 'utf8');
        expect(src).toMatch(/frameAllRound\(w, h, expandPct\)/);
        expect(src).toMatch(/max=\{EXPAND_ALL_ROUND_MAX\}/);
        expect(src).toContain('>All round<');
        expect(src).toContain('>To fit shape<');
    });
});
