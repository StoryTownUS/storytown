/* MORE UPSCALERS (owner GO 2026-12-08) — six more Upscale-card engines on fal + Kling O3 4K Reference (Finish).
   Maker docs: boards/cc-jobs/prompts/upres-maker-docs/*.llms.txt. No network: requestTransformer/costEstimator are pure. */
import { describe, it, expect } from 'vitest';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { GRID } from '@/lib/studio-bridge/grid';
import { upscaleMaxShortEdgeOf } from '@/lib/studio-bridge/upres-ladder';
import { klingFinishRefusal, KLING_FINISH_MANIFEST, KLING_FINISH_MODELS } from '@/lib/studio-bridge/manifests/fal-kling-o3-edit';
import { MODEL_PROOFS } from '@/lib/studio-bridge/proofs';

const NEW: Record<string, number> = {
    'fal-gemini-omni-upscale|gemini-omni-flash-1.2-upscale': 2160,
    'fal-crystal-video-upscaler|crystal-video-upscaler': 2880,
    'fal-topaz-video-generative-upscale|topaz-starlight-upscale': 2160,
    'fal-bytedance-upscaler|bytedance-upscaler': 4320,
    'fal-kandinsky-video-sr|kandinsky-video-sr-2': 2160,
    'fal-video-upscaler|video-upscaler': 2160,
};
const send = (manifestId: string, opts: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    (getProviderById(manifestId)!.requestTransformer({ type: 'video', capability: 'video-to-video', prompt: 'p', sourceVideo: 'https://x/c.mp4', providerOptions: opts, ...extra } as never) as unknown as { url: string; body: Record<string, unknown> });
const price = (manifestId: string, opts: Record<string, unknown>, duration = 10) =>
    getProviderById(manifestId)!.costEstimator!({ type: 'video', capability: 'video-to-video', prompt: '', duration, providerOptions: opts } as never).min;

describe('the six new upscalers are GRID cells under upscale-video, with their real top size', () => {
    const cells = GRID.flatMap((r) => r.cells).filter((c) => c.jobs.includes('upscale-video'));
    it.each(Object.entries(NEW))('%s', (id, max) => {
        const cell = cells.find((c) => c.menuId === id);
        expect(cell, id).toBeTruthy();
        expect(upscaleMaxShortEdgeOf(cell!)).toBe(max);
        // Crystal, Topaz Generative, ByteDance + Kandinsky ran live 2026-12-08 through this wire (proofs.ts) → wireVerified; the rest are unproven.
        const ran = ['fal-crystal-video-upscaler', 'fal-topaz-video-generative-upscale', 'fal-bytedance-upscaler', 'fal-kandinsky-video-sr'].includes(id.split('|')[0]);
        expect(getProviderById(id.split('|')[0])?.wireVerified).toBe(ran);
    });
});

describe('wire bodies + prices from the maker pages', () => {
    const p720 = { sourceWidth: 1280, sourceHeight: 720, durationSec: 10, fps: 30 };
    it('Gemini: resolution enum; 720p → 1080p $0.041/s (page: 10 s ≈ $0.41), → 4K $0.1638/s; never smaller than the clip', () => {
        expect(send('fal-gemini-omni-upscale', { ...p720, width: 1920, height: 1080 }).body).toMatchObject({ resolution: '1080p', video_url: 'https://x/c.mp4' });
        expect(price('fal-gemini-omni-upscale', { ...p720, width: 1920, height: 1080 })).toBeCloseTo(0.41, 4);
        expect(price('fal-gemini-omni-upscale', { ...p720, width: 3840, height: 2160 })).toBeCloseTo(1.638, 4);
        expect(() => send('fal-gemini-omni-upscale', { sourceWidth: 1920, sourceHeight: 1080, width: 1920, height: 1080 })).toThrow(/only makes a clip bigger/);
        expect(() => send('fal-gemini-omni-upscale', { ...p720, durationSec: 20 })).toThrow(/up to 15 s/);
    });
    it('Crystal: scale_factor; page example 2440 × 1440 · 30 fps · 4 s = $1.40544', () => {
        const o = { sourceWidth: 1220, sourceHeight: 720, width: 2440, height: 1440, fps: 30 };
        expect(send('fal-crystal-video-upscaler', o).body).toMatchObject({ scale_factor: 2 });
        expect(price('fal-crystal-video-upscaler', o, 4)).toBeCloseTo(1.40544, 3);
        expect(() => send('fal-crystal-video-upscaler', { ...o, width: 7680, height: 4320 })).toThrow(/up to 5K/);
    });
    it('Topaz Starlight: model + upscale_factor; 10 s at 4K = $2.60, Fast 2 = $1.30', () => {
        const o = { ...p720, width: 3840, height: 2160 };
        expect(send('fal-topaz-video-generative-upscale', o).body).toMatchObject({ model: 'Starlight Precise 2.6', upscale_factor: 3 });
        expect(price('fal-topaz-video-generative-upscale', o)).toBeCloseTo(2.6, 4);
        expect(price('fal-topaz-video-generative-upscale', { ...o, model: 'Starlight Fast 2' })).toBeCloseTo(1.3, 4);
    });
    it('ByteDance: target_resolution 8k; $0.1148/s at 30 fps, ×2 at 60 fps, ×10 on pro', () => {
        const o = { ...p720, width: 7680, height: 4320 };
        expect(send('fal-bytedance-upscaler', o).body).toMatchObject({ target_resolution: '8k', target_fps: 30, enhancement_tier: 'standard' });
        expect(price('fal-bytedance-upscaler', o)).toBeCloseTo(1.148, 4);
        expect(price('fal-bytedance-upscaler', { ...o, fps: 60 })).toBeCloseTo(2.296, 4);
        expect(price('fal-bytedance-upscaler', { ...o, width: 1920, height: 1080, enhancementTier: 'pro' })).toBeCloseTo(0.72, 4);
    });
    it('Kandinsky: upscale_factor enum; page example 1920 × 1080 × 121 frames ≈ $0.075', () => {
        const o = { sourceWidth: 960, sourceHeight: 540, width: 1920, height: 1080 };
        expect(send('fal-kandinsky-video-sr', o).body).toMatchObject({ upscale_factor: 2 });
        expect(price('fal-kandinsky-video-sr', o, 121 / 24)).toBeCloseTo(1920 * 1080 * 121 / 1e6 * 0.0003, 3);
        expect(() => send('fal-kandinsky-video-sr', { ...o, durationSec: 20 })).toThrow(/up to 15 s/);
    });
    it('Video Upscaler: scale; $0.0008 per output megapixel × frames', () => {
        const o = { sourceWidth: 960, sourceHeight: 540, width: 1920, height: 1080, fps: 24 };
        expect(send('fal-video-upscaler', o).body).toMatchObject({ scale: 2 });
        expect(price('fal-video-upscaler', o, 5)).toBeCloseTo(1920 * 1080 * 120 / 1e6 * 0.0008, 3);
    });
});

describe('Kling O3 4K Reference — a Finish door, not a Reimagine engine', () => {
    it('sends the reference endpoint and is only on job finish-draft', () => {
        const r = send(KLING_FINISH_MANIFEST, { model: KLING_FINISH_MODELS.reference });
        expect(r.url).toBe('https://queue.fal.run/fal-ai/kling-video/o3/4k/video-to-video/reference');
        expect(r.body).toMatchObject({ prompt: 'p', video_url: 'https://x/c.mp4', keep_audio: true, shot_type: 'customize' });
        const cell = GRID.flatMap((g) => g.cells).find((c) => c.menuId === `${KLING_FINISH_MANIFEST}|${KLING_FINISH_MODELS.reference}`);
        expect(cell?.jobs).toEqual(['finish-draft']);
        expect(price(KLING_FINISH_MANIFEST, { model: KLING_FINISH_MODELS.reference }, 5)).toBeCloseTo(2.1, 4);
    });
    it('refuses outside 3–15 s and under 720 px, in plain words', () => {
        expect(klingFinishRefusal({ seconds: 2, width: 1280, height: 720 })).toBe('Kling needs a clip 3–15 s long — this one is 2 s.');
        // The maker's "720-3840px" = the LONG side (live 2026-12-08: fal took 1472 × 624 and made 4420 × 1872).
        expect(klingFinishRefusal({ seconds: 5, width: 1472, height: 624 })).toBeNull();
        expect(klingFinishRefusal({ seconds: 5, width: 640, height: 360 })).toBe('Kling needs the long side between 720 and 3840 px — this one is 640 px.');
        expect(klingFinishRefusal({ seconds: 5, width: 4420, height: 1872 })).toBe('Kling needs the long side between 720 and 3840 px — this one is 4420 px.');
        expect(klingFinishRefusal({ seconds: 5, width: 3840, height: 2160 })).toBeNull();
        expect(klingFinishRefusal({ seconds: 5, width: 1280, height: 720 })).toBeNull();
    });
});

it('SeedVR2 carries its 2026-10-26 proof', () => {
    expect(MODEL_PROOFS.some((p) => p.manifestId === 'fal-seedvr' && p.modelId === 'seedvr2' && p.date === '2026-10-26')).toBe(true);
});
