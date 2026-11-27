/* AD-T4 · lib/image-tools/picture-actions — the picture editor's runs as plain functions (both doors use them).
   The real functions, with fetch / Image stubbed (no network, no paid call): the request is the one the editor
   sent before the move, and a failed answer keeps the provider's raw reason. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'k' }) }));

import { upscalePicture, anglePicture, expandPicture, ANGLE_PRESETS, frameFromSides, frameFromPlace, resultUrl, EXPAND_INSTRUCTION, PICTURE_ACTION_CAPS } from '@/lib/image-tools/picture-actions';
import { BridgeError } from '@/components/image-editor/bridge-error';

const ENGINE = { providerId: 'fal', modelId: 'fal-ai/esrgan', modelName: 'ESRGAN' } as never;
const SRC = 'data:image/png;base64,iVBORw0KGgo=';
let bodies: Array<Record<string, any>> = [];

beforeEach(() => {
    bodies = [];
    // a 1000×600 picture: under the 3072px input cap, so it is sent as is
    vi.stubGlobal('Image', class { naturalWidth = 1000; naturalHeight = 600; onload?: () => void; set src(_v: string) { queueMicrotask(() => this.onload?.()); } });
});
afterEach(() => { vi.unstubAllGlobals(); });

const answer = (status: number, json: unknown) => vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return { ok: status < 400, status, json: async () => json } as Response;
}));

describe('the shared runs send what the editor sent', () => {
    it('upscale: capability upscale, the scale + face switch, the picked engine as preferredProvider, the user\'s keys', async () => {
        answer(200, { outputBase64: 'QUJD' });
        const out = await upscalePicture({ source: SRC, scale: 4, face: true, engine: ENGINE });
        expect(out.url).toBe('data:image/jpeg;base64,QUJD') // ensureDataUrl's default (unchanged);
        expect(bodies[0].request).toMatchObject({ type: 'image', capability: 'upscale', image: SRC, providerOptions: { scale: 4, face: true } });
        expect(bodies[0].preferredProvider).toBe('fal');
        expect(bodies[0].providerKeys).toEqual({ falKey: 'k' });
    });

    it('angle: the editor\'s preset degrees', async () => {
        answer(200, { cdnUrl: 'https://cdn.example/a.png' });
        const p = ANGLE_PRESETS.find((x) => x.id === 'back')!;
        const out = await anglePicture({ source: SRC, angle: p, engine: ENGINE });
        expect(out.url).toBe('https://cdn.example/a.png');
        expect(bodies[0].request).toMatchObject({ capability: 'character-angle', providerOptions: { horizontal_angle: 180, vertical_angle: 0, zoom: 6 } });
    });

    it('a failed answer throws the BridgeError with the provider\'s raw words kept in .detail', async () => {
        answer(402, { error: 'fal.ai: Insufficient balance' });
        const err = await upscalePicture({ source: SRC, scale: 2, engine: ENGINE }).catch((e) => e);
        expect(err).toBeInstanceOf(BridgeError);
        expect(err.message).toBe('Upscale failed. Details are in the error log (bell icon).');
        expect(err.detail).toBe('fal.ai: Insufficient balance');
    });

    it('no picture in the answer is loud, not an empty success', async () => {
        answer(200, {});
        await expect(upscalePicture({ source: SRC, scale: 2, engine: ENGINE })).rejects.toThrow('Upscale returned no image data');
        expect(resultUrl({ base64: 'QUJD' })).toBe('data:image/jpeg;base64,QUJD') // ensureDataUrl's default (unchanged);
    });
});

describe('Expand frames (the original keeps its native pixels)', () => {
    it('px and % per side → a bigger canvas with the original at its full size', () => {
        expect(frameFromSides(1000, 600, { left: '10%', right: 100, top: '50%', bottom: 0 })).toMatchObject({ width: 1200, height: 900, x: 100, y: 300 });
        expect(frameFromSides(1000, 600, { left: '25px' })).toMatchObject({ width: 1025, height: 600, x: 25, y: 0 });
    });
    it('nothing to add, a shrink or a non-size is refused in plain words', () => {
        expect(() => frameFromSides(1000, 600, {})).toThrow(/at least one side/);
        expect(() => frameFromSides(1000, 600, { top: -10 })).toThrow(/can't shrink/);
        expect(() => frameFromSides(1000, 600, { left: 'lots' })).toThrow(/"lots" is not a size for the left side/);
    });
    it('the editor\'s ratio + placement math (no downscale: width ≥ the original; AD-F4: exact shape, marked exact)', () => {
        expect(frameFromPlace(1000, 1000, '16:9', { fx: 0.2, fy: 0, fw: 0.5 })).toEqual({ width: 2000, height: 1125, x: 400, y: 0, ratio: '16:9', exact: true });
        expect(frameFromPlace(3000, 1000, '1:1', { fx: 0, fy: 0, fw: 1 }).width).toBe(3000);
    });
    it('one instruction text and one capability table for both doors', () => {
        expect(EXPAND_INSTRUCTION).toMatch(/^Extend this image naturally/);
        expect(PICTURE_ACTION_CAPS).toEqual({ expand: 'outpaint', upscale: 'upscale', change: 'instruct-edit', relight: 'relight', angle: 'character-angle' });
    });
});

describe('Expand dispatch (frame-geometry vs mask vs Google) — t_af9cdb30', () => {
    const mockCanvasContext = { fillStyle: '', drawImage: vi.fn(), fillRect: vi.fn() };
    const mockCanvas = { width: 0, height: 0, getContext: vi.fn(() => mockCanvasContext), toDataURL: vi.fn(() => 'data:image/png;base64,mask') };

    beforeEach(() => {
        vi.stubGlobal('document', { createElement: vi.fn((tag: string) => (tag === 'canvas' ? { ...mockCanvas } : {})) });
        // a 1000×1000 picture, matching Axon's own test case
        vi.stubGlobal('Image', class { naturalWidth = 1000; naturalHeight = 1000; onload?: () => void; set src(_v: string) { queueMicrotask(() => this.onload?.()); } });
    });

    it('a frame-geometry engine (Bria Expand class) sends the ORIGINAL image + providerOptions.frame — no mask, no padded canvas', async () => {
        answer(200, { outputUrl: 'https://cdn.fal/bria.png' });
        const BRIA = { providerId: 'fal-bria-expand', modelId: 'bria-expand', modelName: 'Bria Expand', expandsByFrame: true } as never;
        const out = await expandPicture({
            source: SRC,
            frame: (w, h) => frameFromPlace(w, h, '16:9', { fx: 0.21875, fy: 0, fw: 0.5625 }),
            prompt: 'match the lighting',
            engine: BRIA,
            engineSupportsMask: false,
        });
        expect(out.url).toBe('https://cdn.fal/bria.png');
        // Axon's own numbers were 1000×1000 → [1778,1000] @ [389,0] — 1778×1000 is NOT exactly 16:9 (AD-F4).
        // Exact now: the smallest 16:9 size holding the box = 1792×1008, original centred at [396,4].
        expect(out.width).toBe(1792);
        expect(out.height).toBe(1008);
        const req = bodies[0].request;
        expect(req.capability).toBe('outpaint');
        expect(req.image).toBe(SRC); // the ORIGINAL, not a padded canvas
        expect(req.mask).toBeUndefined();
        expect(req.providerOptions).toMatchObject({ frame: { width: 1792, height: 1008, x: 396, y: 4 }, sourceWidth: 1000, sourceHeight: 1000 });
        expect(bodies[0].preferredProvider).toBe('fal-bria-expand');
    });

    it('a mask engine (FLUX.1 Fill class) is UNCHANGED: a padded canvas + a generated mask, no providerOptions.frame', async () => {
        answer(200, { outputUrl: 'https://cdn.fal/flux.png' });
        const FLUX = { providerId: 'fal-flux-fill', modelId: 'fal-ai/flux-pro/v1/fill', modelName: 'FLUX Fill', expandsByFrame: false } as never;
        await expandPicture({
            source: SRC,
            frame: (w, h) => frameFromPlace(w, h, '16:9', { fx: 0.21875, fy: 0, fw: 0.5625 }),
            engine: FLUX,
            engineSupportsMask: true,
        });
        const req = bodies[0].request;
        expect(req.capability).toBe('outpaint');
        expect(req.image).toBe('data:image/png;base64,mask'); // the padded canvas, not the raw original
        expect(req.mask).toBe('data:image/png;base64,mask');
        expect((req.providerOptions as Record<string, unknown> | undefined)?.frame).toBeUndefined();
        expect(bodies[0].preferredProvider).toBe('fal-flux-fill');
    });
});
