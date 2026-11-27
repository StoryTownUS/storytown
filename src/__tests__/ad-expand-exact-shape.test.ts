/* ═══════════════════════════════════════════════════════════════
   AD-F4 · "make it 16:9" comes out EXACTLY 16:9; Bria Expand Image is the default for a shape expand.
   Live ★2 (2026-11-06): expandPicture to 16:9 made 1440×800 (1.8:1) with FLUX.1 Fill — the frame sent was
   only "about" 16:9 and the engine answered at its own rounded size. Bria Expand Image (frame-capable, cheaper)
   was never picked.
   1. The frame is exact: width × th === height × tw for every shape (frameFromPlace, both doors).
   2. The engine's answer is trimmed to the exact shape (centre crop, never a stretch) — expandPicture.
   3. No pick → the cheapest frame-capable engine the user has a key for (resolveEnginePick, both doors);
      a real pick (FLUX.1 Fill) is kept. Read from manifest flags + costEstimator, never a provider id.
   4. The AD names the model that ran (Bria Expand Image, not "Google Gemini") and prices it.
   Bridge mocked: no network, no paid call.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'k' }) }));
// Bria Expand Image is wireVerified:false today (no live run yet), so the real list hides it. Here the list is
// every keyed outpaint manifest, to prove the RULE once bridgedev verifies it.
vi.mock('@/lib/studio-bridge/registry', async (orig) => {
    const real = await orig<typeof import('@/lib/studio-bridge/registry')>();
    return { ...real, getVerifiedProvidersForCapability: (cap: never, bag: never) => real.getProvidersForCapability(cap, bag) };
});

import { expandPicture, frameFromPlace, pictureEngine, expandRoute, EXPAND_RATIOS, placeForRatio } from '@/lib/image-tools/picture-actions';
import { exactCropBox, isExactShape } from '@/lib/image-tools/expand-frame';
import { resolveEnginePick, getEditorProviderOptions, type EditorProviderOption } from '@/components/image-editor-providers';
import { useImageEngine } from '@/stores/image-engine-store';

const exact = (w: number, h: number, r: string) => { const [a, b] = r.split(':').map(Number); return w * b === h * a; };
const centred = (w: number, h: number, r: string) => frameFromPlace(w, h, r, placeForRatio(w, h, r));

describe('1 · the frame sent is exactly the asked shape', () => {
    it('1280×720 → a bigger 16:9 frame (the editor box shrunk to 80%) is exact: w*9 === h*16', () => {
        const f = frameFromPlace(1280, 720, '16:9', { fx: 0.1, fy: 0.1, fw: 0.8 });
        expect(f.width * 9).toBe(f.height * 16);
        expect(f.width).toBeGreaterThanOrEqual(1600);
        expect(f.x + 1280).toBeLessThanOrEqual(f.width);
        expect(f.y + 720).toBeLessThanOrEqual(f.height);
    });
    it('1024×1024 → 16:9 is exact, original at full size inside', () => {
        const f = centred(1024, 1024, '16:9');
        expect(f.width * 9).toBe(f.height * 16);
        expect(f).toMatchObject({ width: 1824, height: 1026 });
        expect(f.x + 1024).toBeLessThanOrEqual(f.width);
    });
    it('1024×1024 → 9:16 is exact', () => {
        const f = centred(1024, 1024, '9:16');
        expect(f.width * 16).toBe(f.height * 9);
        expect(f.y + 1024).toBeLessThanOrEqual(f.height);
    });
    it('every shape, odd sizes: exact and never crops the original', () => {
        for (const r of EXPAND_RATIOS) for (const [w, h] of [[1280, 720], [1440, 800], [577, 1023], [1001, 999], [33, 1700], [1700, 33]]) {
            const f = centred(w, h, r);
            expect(exact(f.width, f.height, r), `${w}x${h} → ${r}: ${f.width}x${f.height}`).toBe(true);
            expect(f.width).toBeGreaterThanOrEqual(w); expect(f.height).toBeGreaterThanOrEqual(h);
            expect(f.x).toBeGreaterThanOrEqual(0); expect(f.y).toBeGreaterThanOrEqual(0);
            expect(f.x + w).toBeLessThanOrEqual(f.width); expect(f.y + h).toBeLessThanOrEqual(f.height);
        }
    });
});

describe('2 · the engine\'s answer is trimmed to the exact shape (centre crop, never a stretch)', () => {
    it('exactCropBox: 1440×800 → 1408×792 centred; an exact answer is left alone', () => {
        expect(exactCropBox(1440, 800, '16:9')).toEqual({ x: 16, y: 4, width: 1408, height: 792 });
        expect(exactCropBox(1440, 810, '16:9')).toEqual({ x: 0, y: 0, width: 1440, height: 810 });
        expect(isExactShape(1440, 810, '16:9')).toBe(true);
        expect(isExactShape(1440, 800, '16:9')).toBe(false);
    });

    const sizes: Record<string, [number, number]> = {};
    const drawn: unknown[][] = [];
    let bodies: Array<Record<string, any>> = [];
    beforeEach(() => {
        bodies = []; drawn.length = 0;
        sizes['data:image/png;base64,SRC'] = [1280, 720];
        vi.stubGlobal('Image', class {
            naturalWidth = 0; naturalHeight = 0; onload?: () => void; onerror?: () => void;
            set src(v: string) { const s = sizes[v]; queueMicrotask(() => { if (!s) return this.onerror?.(); [this.naturalWidth, this.naturalHeight] = s; this.onload?.(); }); }
        });
        const ctx = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn((...a: unknown[]) => { drawn.push(a); }) };
        vi.stubGlobal('document', { createElement: vi.fn(() => { const c = { width: 0, height: 0, getContext: () => ctx, toDataURL: () => `data:image/png;base64,CANVAS${c.width}x${c.height}` }; return c; }) });
        vi.stubGlobal('URL', Object.assign(Object.create(URL), { createObjectURL: () => 'blob:answer', revokeObjectURL: vi.fn() }));
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    const bridgeAnswers = (url: string, w: number, h: number) => {
        sizes[url] = [w, h]; sizes['blob:answer'] = [w, h];
        vi.stubGlobal('fetch', vi.fn(async (u: string, init?: RequestInit) => {
            if (u === '/api/studio-bridge') { bodies.push(JSON.parse(String(init!.body))); return { ok: true, status: 200, json: async () => ({ outputUrl: url }) } as Response; }
            if (u === url) return { ok: true, status: 200, blob: async () => new Blob([new Uint8Array([1])], { type: 'image/png' }) } as Response;
            throw new Error(`unexpected fetch ${u}`);
        }));
    };
    const BRIA = { providerId: 'fal-bria-expand', modelId: 'bria-expand', modelName: 'Bria Expand Image', expandsByFrame: true, supportsMask: false } as EditorProviderOption;
    const FLUX = { providerId: 'fal-flux-fill', modelId: 'flux-pro-v1-fill', modelName: 'FLUX.1 Fill [pro]', expandsByFrame: false, supportsMask: true } as EditorProviderOption;

    it('1280×720 → 16:9 bigger frame, engine answers 1440×800 (its own rounding) → the result is exactly 16:9', async () => {
        bridgeAnswers('https://cdn.fal/flux.png', 1440, 800);
        const out = await expandPicture({ source: 'data:image/png;base64,SRC', frame: (w, h) => frameFromPlace(w, h, '16:9', { fx: 0.0555, fy: 0.0555, fw: 0.889 }), engine: FLUX, engineSupportsMask: true });
        expect(out.width * 9).toBe(out.height * 16);
        expect(out).toMatchObject({ width: 1408, height: 792, answeredWidth: 1440, answeredHeight: 800, trimmed: true });
        expect(out.url).toBe('data:image/png;base64,CANVAS1408x792');
        // a centre crop of the answer, same scale (never a stretch): source box 1408×792 at (16,4) → 1408×792
        expect(drawn.at(-1)!.slice(1)).toEqual([16, 4, 1408, 792, 0, 0, 1408, 792]);
    });
    it('an engine that answers the exact frame (Bria) → nothing trimmed, the answer kept as is', async () => {
        const f = frameFromPlace(1280, 720, '16:9', { fx: 0.1, fy: 0.1, fw: 0.8 });
        bridgeAnswers('https://cdn.fal/bria.png', f.width, f.height);
        const out = await expandPicture({ source: 'data:image/png;base64,SRC', frame: () => f, engine: BRIA, engineSupportsMask: false });
        expect(out).toMatchObject({ url: 'https://cdn.fal/bria.png', width: f.width, height: f.height, trimmed: false });
        expect(bodies[0].request.providerOptions.frame).toEqual({ width: f.width, height: f.height, x: f.x, y: f.y });
    });
    it('9:16 answered 1-px off → trimmed to exact 9:16', async () => {
        bridgeAnswers('https://cdn.fal/tall.png', 577, 1024);
        const out = await expandPicture({ source: 'data:image/png;base64,SRC', frame: (w, h) => centred(w, h, '9:16'), engine: FLUX, engineSupportsMask: true });
        expect(out.width * 16).toBe(out.height * 9);
        expect(out.trimmed).toBe(true);
    });
    it('the answer cannot be opened to trim → the picture is kept and the reason is said (never silent)', async () => {
        bridgeAnswers('https://cdn.fal/x.png', 1440, 800);
        delete sizes['https://cdn.fal/x.png']; delete sizes['blob:answer'];
        const out = await expandPicture({ source: 'data:image/png;base64,SRC', frame: (w, h) => centred(w, h, '16:9'), engine: FLUX, engineSupportsMask: true });
        expect(out.url).toBe('https://cdn.fal/x.png');
        expect(out.trimmed).toBe(false);
        expect(out.shapeNote).toMatch(/could not be trimmed to exactly 16:9/);
    });
});

describe('3 · which engine: no pick → the cheapest frame-capable one; a real pick is kept', () => {
    const opt = (o: Partial<EditorProviderOption>) => ({ reachable: true, supportsMask: false, expandsByFrame: false, isDefault: false, ...o }) as EditorProviderOption;
    const flux = opt({ providerId: 'fal-flux-fill', modelId: 'flux-pro-v1-fill', modelName: 'FLUX.1 Fill [pro]', supportsMask: true, isDefault: true });
    const bria = opt({ providerId: 'fal-bria-expand', modelId: 'bria-expand', modelName: 'Bria Expand Image', expandsByFrame: true, costMin: 0.04 });
    const pricier = opt({ providerId: 'x-frame', modelId: 'x', modelName: 'Pricier Frame', expandsByFrame: true, costMin: 0.2 });

    it('resolveEnginePick: nothing picked → Bria Expand Image, not the FLUX default; the cheaper of two frame engines', () => {
        expect(resolveEnginePick([flux, bria], undefined)).toBe(bria);
        expect(resolveEnginePick([flux, pricier, bria], '')).toBe(bria);
    });
    it('resolveEnginePick: the director picked FLUX.1 Fill → FLUX.1 Fill kept', () => {
        expect(resolveEnginePick([flux, bria], 'fal-flux-fill|flux-pro-v1-fill')).toBe(flux);
    });
    it('a frame engine that cannot be reached right now is skipped (the usable default runs)', () => {
        expect(resolveEnginePick([flux, { ...bria, reachable: false }], undefined)).toBe(flux);
    });

    beforeEach(() => { useImageEngine.setState({ byCapability: {} } as never); });
    it('the real manifests + a fal key, no pick → pictureEngine(outpaint) = Bria Expand Image, priced from its costEstimator', () => {
        const options = getEditorProviderOptions('outpaint');
        const b = options.find((o) => o.expandsByFrame)!;
        expect(b.modelName).toBe('Bria Expand Image');
        expect(b.costMin).toBe(0.04);
        const picked = pictureEngine('outpaint');
        expect(picked.engine?.modelName).toBe('Bria Expand Image');
        expect(expandRoute(picked.engine, picked.supportsMask)).toBe('frame');
    });
    it('the editor\'s pick FLUX.1 Fill → FLUX.1 Fill kept (mask route)', () => {
        useImageEngine.setState({ byCapability: { outpaint: 'fal-flux-fill|flux-pro-v1-fill' } } as never);
        const picked = pictureEngine('outpaint');
        expect(picked.engine?.providerId).toBe('fal-flux-fill');
        expect(expandRoute(picked.engine, picked.supportsMask)).toBe('mask');
    });
    it('expandRoute: no engine → the Google route', () => {
        expect(expandRoute(undefined, true)).toBe('google');
    });
});

describe('4 · hole #43: Expand must never shrink the picture', () => {
    const FLUX_CAPPED = { providerId: 'fal-flux-fill', modelId: 'flux-pro-v1-fill', modelName: 'FLUX.1 Fill [pro]', expandsByFrame: false, supportsMask: true, maxDimension: 1440 } as EditorProviderOption;
    const BRIA = { providerId: 'fal-bria-expand', modelId: 'bria-expand', modelName: 'Bria Expand Image', expandsByFrame: true, supportsMask: false } as EditorProviderOption;

    it('1798×875 → 16:9 frame is ≥ the original on every side, with the original pixels unscaled', () => {
        const f = centred(1798, 875, '16:9');
        expect(f.width * 9).toBe(f.height * 16);
        expect(f.width).toBeGreaterThanOrEqual(1798);
        expect(f.height).toBeGreaterThanOrEqual(875);
        // the original sits inside at full (unscaled) size, never cropped
        expect(f.x + 1798).toBeLessThanOrEqual(f.width);
        expect(f.y + 875).toBeLessThanOrEqual(f.height);
    });

    it('a 1798×875 Expand on an engine capped at 1440px refuses LOUDLY before paying — names the cap and Bria', async () => {
        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);
        vi.stubGlobal('Image', class {
            naturalWidth = 1798; naturalHeight = 875; onload?: () => void;
            set src(_v: string) { queueMicrotask(() => this.onload?.()); }
        });
        await expect(expandPicture({
            source: 'data:image/png;base64,SRC',
            frame: (w, h) => centred(w, h, '16:9'),
            engine: FLUX_CAPPED,
            engineSupportsMask: true,
        })).rejects.toThrow(/caps images at 1440px.*Bria Expand Image/s);
        expect(fetchSpy).not.toHaveBeenCalled(); // never pays for a call that would come back shrunk
        vi.unstubAllGlobals();
    });

    it('the same 1798×875 Expand on Bria (no declared cap) runs and the result is ≥ the original', async () => {
        vi.stubGlobal('Image', class {
            naturalWidth = 0; naturalHeight = 0; onload?: () => void;
            set src(v: string) {
                const sizes: Record<string, [number, number]> = { 'data:image/png;base64,SRC': [1798, 875], 'https://cdn.fal/bria.png': [1808, 1017] };
                const s = sizes[v] ?? [1808, 1017];
                queueMicrotask(() => { [this.naturalWidth, this.naturalHeight] = s; this.onload?.(); });
            }
        });
        vi.stubGlobal('fetch', vi.fn(async (u: string, init?: RequestInit) => {
            if (u === '/api/studio-bridge') { JSON.parse(String(init!.body)); return { ok: true, status: 200, json: async () => ({ outputUrl: 'https://cdn.fal/bria.png' }) } as Response; }
            throw new Error(`unexpected fetch ${u}`);
        }));
        const out = await expandPicture({
            source: 'data:image/png;base64,SRC',
            frame: (w, h) => centred(w, h, '16:9'),
            engine: BRIA,
            engineSupportsMask: false,
        });
        expect(out.width).toBeGreaterThanOrEqual(1798);
        expect(out.height).toBeGreaterThanOrEqual(875);
        vi.unstubAllGlobals();
    });
});
