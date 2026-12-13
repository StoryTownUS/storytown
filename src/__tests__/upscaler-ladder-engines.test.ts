/* UPRES LADDER (2026-12-08) — the Upscale card's new engines, FlashVSR → FlashVSR+, and per-engine max size.
   Maker docs: boards/cc-jobs/prompts/upres-maker-docs/*.llms.txt (fal). No network: requestTransformer/costEstimator
   are pure. */
import { describe, it, expect } from 'vitest';
import { PROVIDERS, getProviderById } from '@/lib/studio-bridge/registry';
import { GRID, gridCellByMenuId } from '@/lib/studio-bridge/grid';
import { retiredPick, currentEngine } from '@/lib/studio-bridge/retired-models';
import { upscaleMaxShortEdgeOf } from '@/lib/studio-bridge/upres-ladder';
import { upscaleShortEdgesFor } from '@/components/vpb/finishing-cards';

const NEW = ['fal-flux-video-upscale|flux-video-upscale', 'fal-ltx-25-upscale|ltx-2.5-upscale', 'fal-flashvsr-plus|flashvsr-plus'];
const send = (manifestId: string, opts: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    (getProviderById(manifestId)!.requestTransformer({ type: 'video', capability: 'video-to-video', prompt: '', sourceVideo: 'https://x/c.mp4', providerOptions: opts, ...extra } as never) as unknown as { url: string; body: Record<string, unknown> });
const price = (manifestId: string, opts: Record<string, unknown>, duration = 10) =>
    getProviderById(manifestId)!.costEstimator!({ type: 'video', capability: 'video-to-video', prompt: '', duration, providerOptions: opts } as never).min;

describe('the three new upscalers are GRID cells under upscale-video', () => {
    const cells = GRID.flatMap((r) => r.cells).filter((c) => c.jobs.includes('upscale-video'));
    it.each(NEW)('%s', (id) => {
        expect(cells.some((c) => c.menuId === id), id).toBe(true);
        const [m] = id.split('|');
        expect(getProviderById(m)?.wireVerified).toBe(false);
    });
});

describe('FlashVSR is retired → FlashVSR+, said out loud', () => {
    it('is not registered and its saved id resolves to FlashVSR+ with the note', () => {
        expect(PROVIDERS.some((p) => p.id === 'fal-flashvsr')).toBe(false);
        expect(retiredPick('fal-flashvsr|flashvsr')?.to).toBe('fal-flashvsr-plus|flashvsr-plus');
        const e = currentEngine({ manifestId: 'fal-flashvsr', modelId: 'flashvsr' });
        expect(e).toMatchObject({ manifestId: 'fal-flashvsr-plus', modelId: 'flashvsr-plus' });
        expect(e.retiredNote).toMatch(/FlashVSR was deprecated by fal\.ai.*now using FlashVSR\+/);
        expect(currentEngine({ manifestId: 'fal-seedvr', modelId: 'seedvr2' }).retiredNote).toBeUndefined();
    });
});

describe('wire bodies use the maker field names', () => {
    const src = { sourceWidth: 1280, sourceHeight: 720, durationSec: 5, fps: 24 };
    it('Flux Video Upscale: video_url, upscale_factor (1.5–3), creativity', () => {
        const b = send('fal-flux-video-upscale', { ...src, width: 2560, height: 1440, creativity: 0 }).body;
        expect(b).toMatchObject({ video_url: 'https://x/c.mp4', upscale_factor: 2, creativity: 0 });
        expect(price('fal-flux-video-upscale', { ...src, width: 2560, height: 1440, creativity: 0 }, 10)).toBeCloseTo(1.5, 4); // 10 s × $0.15 (2K precise)
    });
    it('LTX 2.5 Upscale: resolution "8k" for a 4320 short side, $1.20/s of input', () => {
        const b = send('fal-ltx-25-upscale', { ...src, width: 7680, height: 4320 }).body;
        expect(b).toMatchObject({ video_url: 'https://x/c.mp4', resolution: '8k' });
        expect(price('fal-ltx-25-upscale', { width: 7680, height: 4320 }, 5)).toBeCloseTo(6, 4); // page: "5-second input … $6.00"
    });
    it('FlashVSR+: video_output_type / video_quality / video_write_mode / upscale_factor', () => {
        const b = send('fal-flashvsr-plus', { ...src, width: 2560, height: 1440, outputFormat: 'PRORES4444 (.mov)' }).body;
        expect(b).toMatchObject({ upscale_factor: 2, model: 'turbo', temporal_compression: 4, video_output_type: 'PRORES4444 (.mov)', video_quality: 'high', video_write_mode: 'balanced', preserve_audio: true });
        // page: "a 1920×1080 output with 121 frames costs $0.13"
        expect(price('fal-flashvsr-plus', { sourceWidth: 960, sourceHeight: 540, width: 1920, height: 1080, fps: 24.2 }, 5)).toBeCloseTo(1920 * 1080 * 121 / 1e6 * 0.0005, 4);
    });
});

describe('plain refusals before anything is sent', () => {
    it('Flux: a clip past 20 s', () => {
        expect(() => send('fal-flux-video-upscale', { sourceWidth: 1280, sourceHeight: 720, durationSec: 31 }))
            .toThrow('Flux Video Upscale takes clips up to 20 s — this one is 31 s. Trim it or pick another engine.');
    });
    it('a size above the engine max (Flux / FlashVSR+ at 8K; LTX past 8K)', () => {
        const big = { sourceWidth: 1920, sourceHeight: 1080, width: 7680, height: 4320 };
        expect(() => send('fal-flux-video-upscale', big)).toThrow(/makes up to 4K .* 7680 × 4320 is bigger than that/);
        expect(() => send('fal-flashvsr-plus', big)).toThrow(/makes up to about 4K/);
        expect(() => send('fal-ltx-25-upscale', { ...big, width: 15360, height: 8640 })).toThrow(/makes up to 8K/);
    });
    it('LTX: a clip under 480 px short side, too many frames at 8K', () => {
        expect(() => send('fal-ltx-25-upscale', { sourceWidth: 640, sourceHeight: 360, width: 3840, height: 2160 })).toThrow(/at least 480 px .* 360 px/);
        expect(() => send('fal-ltx-25-upscale', { sourceWidth: 1920, sourceHeight: 1080, width: 7680, height: 4320, durationSec: 12, fps: 24 })).toThrow(/takes up to 241 frames — this clip is about 288/);
    });
});

describe('per-engine max size → the Upscale card sizes', () => {
    const max = (id: string) => upscaleMaxShortEdgeOf(gridCellByMenuId(id)!);
    it('8K only where the maker says so', () => {
        expect(max('fal-ltx-25-upscale|ltx-2.5-upscale')).toBe(4320);
        expect(max('fal-bria-video-upscale|bria-video-upscale')).toBe(4320);
        for (const id of ['fal-flux-video-upscale|flux-video-upscale', 'fal-flashvsr-plus|flashvsr-plus', 'fal-seedvr|seedvr2']) expect(max(id), id).toBe(2160);
    });
    it('upscaleShortEdgesFor lists 4320 only for an engine declaring it', () => {
        expect(upscaleShortEdgesFor(4320)).toEqual([4320, 2160, 1440, 1080, 720]);
        expect(upscaleShortEdgesFor(2160)).toEqual([2160, 1440, 1080, 720]);
        expect(upscaleShortEdgesFor()).toEqual([2160, 1440, 1080, 720]);
    });
});
