/**
 * TOPAZ-TRIO (owner GO 2026-11-23) — the three new fal Topaz finishing doors:
 * exact body sent for a pick, exact price vs the maker's own page lines, where each sits on the grid,
 * and the size rule (real pixels → upscale_factor, said plainly when it can't hit them).
 * Page lines: src/__tests__/fixtures/output-options/topaz-*.txt (fal llms.txt, 2026-11-23).
 */
import { describe, it, expect } from 'vitest';
import { falTopazVideoPrecisionManifest as precision } from '@/lib/studio-bridge/manifests/fal-topaz-video-precision';
import { falTopazVideoCreativeManifest as creative } from '@/lib/studio-bridge/manifests/fal-topaz-video-creative';
import { falTopazSdrToHdrManifest as hdr } from '@/lib/studio-bridge/manifests/fal-topaz-sdr-to-hdr';
import { topazJobUsd, topazUpscalePlan } from '@/lib/studio-bridge/manifests/fal-topaz-video-door';
import { toolEngines } from '@/lib/studio-bridge/tool-engines';
import { cardSettingsFor, cardSizeNote } from '@/lib/studio-bridge/output-options';
import { outputPlan } from '@/components/vpb/tool-output';
import { applyCardSettingsAndOutput } from '@/lib/assistant-director/ad-tool-card-picks';
import type { GenerationRequest, ProviderManifest } from '@/lib/studio-bridge/types';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';

const req = (capability: string, providerOptions: Record<string, unknown>): GenerationRequest =>
    ({ type: 'video', capability, prompt: '', sourceVideo: 'https://x/clip.mp4', providerOptions }) as unknown as GenerationRequest;
const usd = (m: ProviderManifest, r: GenerationRequest) => m.costEstimator!(r).min;
const HD = { sourceWidth: 1920, sourceHeight: 1080 };
const QHD = { sourceWidth: 960, sourceHeight: 540 };
const K4 = { width: 3840, height: 2160 };
const FHD = { width: 1920, height: 1080 };

describe('Topaz Precision — topaz/upscale/video/precision', () => {
    it('sends exactly the pick: model tier, real pixels → factor, own settings, H.264 untouched', () => {
        const out = precision.requestTransformer(req('video-to-video', { ...HD, ...K4, model: 'Iris', recoverDetail: 0.3, grain: 0.05, durationSec: 10 }));
        expect(out.url).toBe('https://queue.fal.run/topaz/upscale/video/precision');
        expect(out.body).toEqual({
            video_url: 'https://x/clip.mp4', model: 'Iris', upscale_factor: 2, enable_safety_checker: true,
            recover_detail: 0.3, grain: 0.05, H264_output: true, _endpoint: 'topaz/upscale/video/precision',
        });
    });
    it('"H.265 (default)" keeps the maker default (no H264_output)', () => {
        expect(precision.requestTransformer(req('video-to-video', { ...HD, ...K4, outputFormat: 'H.265 (default)' })).body.H264_output).toBeUndefined();
    });
    it('prices from the page: 10 s $0.10 720p / $0.20 1080p / $0.60 4K; 1 min $0.40 / $0.80 / $3.10', () => {
        expect(usd(precision, req('v', { sourceWidth: 640, sourceHeight: 360, width: 1280, height: 720, durationSec: 10 }))).toBe(0.10);
        expect(usd(precision, req('v', { ...QHD, ...FHD, durationSec: 10 }))).toBe(0.20);
        expect(usd(precision, req('v', { ...HD, ...K4, durationSec: 10 }))).toBe(0.60);
        expect(usd(precision, req('v', { sourceWidth: 640, sourceHeight: 360, width: 1280, height: 720, durationSec: 60 }))).toBe(0.40);
        expect(usd(precision, req('v', { ...QHD, ...FHD, durationSec: 60 }))).toBe(0.80);
        expect(usd(precision, req('v', { ...HD, ...K4, durationSec: 60 }))).toBe(3.10);
    });
    it('Proteus Natural 4K $0.50, Gaia 2 1080p $0.10 / 4K $0.30 (10 s)', () => {
        expect(usd(precision, req('v', { ...HD, ...K4, durationSec: 10, model: 'Proteus Natural' }))).toBe(0.50);
        expect(usd(precision, req('v', { ...QHD, ...FHD, durationSec: 10, model: 'Gaia 2' }))).toBe(0.10);
        expect(usd(precision, req('v', { ...HD, ...K4, durationSec: 10, model: 'Gaia 2' }))).toBe(0.30);
    });
    it('a value outside the maker range is refused loudly, never clamped', () => {
        expect(() => precision.requestTransformer(req('v', { ...HD, ...K4, grain: 0.5 }))).toThrow(/Grain goes from 0 to 0.1/);
    });
    it('a size asked on a clip of unknown size refuses (no silent factor)', () => {
        expect(() => precision.requestTransformer(req('v', { ...K4 }))).toThrow(/couldn't be read/);
    });
});

describe('Topaz Creative (Astra 2) — topaz/upscale/video/creative', () => {
    it('sends Prompt + Creativity as its own settings', () => {
        const out = creative.requestTransformer(req('video-to-video', { ...HD, ...K4, prompt: 'fine grain', creativity: 0.7 }));
        expect(out.body).toEqual({
            video_url: 'https://x/clip.mp4', upscale_factor: 2, enable_safety_checker: true,
            prompt: 'fine grain', creativity: 0.7, H264_output: true, _endpoint: 'topaz/upscale/video/creative',
        });
    });
    it('prices from the page: 10 s $3.00 up to 1080p / $5.00 at 4K, 60 fps double', () => {
        expect(usd(creative, req('v', { ...HD, ...K4, durationSec: 10 }))).toBe(5.00);
        expect(usd(creative, req('v', { ...HD, ...K4, durationSec: 10, targetFps: 60 }))).toBe(10.00);
        expect(usd(creative, req('v', { ...HD, upscaleFactor: 1, durationSec: 10 }))).toBe(3.00);
        expect(usd(creative, req('v', { ...HD, upscaleFactor: 1, durationSec: 10, sourceFps: 60 }))).toBe(6.00);
    });
    it('Creativity sits centred on the maker default 0.5', () => {
        const c = cardSettingsFor('fal-topaz-video-creative', 'topaz-upscale-video-creative').find((f) => f.key === 'creativity');
        expect(c).toMatchObject({ kind: 'slider', min: 0, max: 1, def: 0.5 });
    });
    it('the card always says Astra 2 may pick its own size', () => {
        expect(cardSizeNote('fal-topaz-video-creative', 'topaz-upscale-video-creative', { ...HD, ...K4 })).toMatch(/picks its own output size/);
    });
});

describe('Topaz SDR to HDR (Hyperion 2.5) — topaz/sdr-to-hdr/video', () => {
    it('mp4 untouched; the ProRes pick sends output_format "prores"', () => {
        expect(hdr.requestTransformer(req('hdr-look', {})).body).toEqual({ video_url: 'https://x/clip.mp4', output_format: 'mp4', enable_safety_checker: true, _endpoint: 'topaz/sdr-to-hdr/video' });
        expect(hdr.requestTransformer(req('hdr-look', { outputFormat: 'prores (10-bit ProRes 422 HQ .mov)' })).body.output_format).toBe('prores');
    });
    it('prices from the page: 10 s $2.40 up to 1080p / $5.10 at 4K; 1 min $13.90 / $30.60', () => {
        expect(usd(hdr, req('hdr-look', { ...HD, durationSec: 10 }))).toBe(2.40);
        expect(usd(hdr, req('hdr-look', { sourceWidth: 3840, sourceHeight: 2160, durationSec: 10 }))).toBe(5.10);
        expect(usd(hdr, req('hdr-look', { ...HD, durationSec: 60 }))).toBe(13.90);
        expect(usd(hdr, req('hdr-look', { sourceWidth: 3840, sourceHeight: 2160, durationSec: 60 }))).toBe(30.60);
    });
    it('the Output section lists ProRes under its own words (422 HQ), never as ProRes 4444', () => {
        const plan = outputPlan({ manifestId: 'fal-topaz-sdr-to-hdr', modelId: 'topaz-sdr-to-hdr-video', name: 'Topaz SDR to HDR (Hyperion 2.5)' });
        expect(plan.formats.find((f) => f.id === 'prores-4444')?.offered).toBe(false);
        expect(plan.formats.find((f) => f.id === 'prores (10-bit ProRes 422 HQ .mov)')?.offered).toBe(true);
    });
});

describe('where they sit + the size rule', () => {
    const ctx: TruthContext = { keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-23' };
    it('Precision + Creative on the Upscale card, SDR to HDR on the Grade card beside LTX 2.3 HDR — all usable (supported = ON)', () => {
        const up = toolEngines('upscale-video', ctx).map((e) => `${e.manifestId}|${e.modelId}`);
        expect(up).toContain('fal-topaz-video-precision|topaz-upscale-video-precision');
        expect(up).toContain('fal-topaz-video-creative|topaz-upscale-video-creative');
        expect(toolEngines('refine', ctx).map((e) => e.manifestId)).not.toContain('fal-topaz-video-precision');
        const grade = toolEngines('grade', ctx, { medium: 'video' });
        const ids = grade.map((e) => e.manifestId);
        expect(ids).toContain('fal-topaz-sdr-to-hdr');
        expect(ids).toContain('fal-ltx-hdr');
        for (const e of [...toolEngines('upscale-video', ctx), ...grade].filter((x) => x.manifestId.startsWith('fal-topaz-'))) expect(e.truth.usable, e.manifestId).toBe(true);
    });
    it('exact pixels → exact factor; another shape → the plain note', () => {
        expect(topazUpscalePlan({ ...HD, ...K4 }, 'Topaz Precision')).toMatchObject({ factor: 2, makes: { w: 3840, h: 2160 } });
        expect(topazUpscalePlan({ ...HD, ...K4 }, 'Topaz Precision').note).toBeUndefined();
        expect(topazUpscalePlan({ sourceWidth: 1280, sourceHeight: 544, ...K4 }, 'Topaz Precision').note)
            .toBe('Topaz Precision makes 3840 × 1632, not 3840 × 2160 — Topaz Precision keeps the clip\'s own shape (1280 × 544).');
        expect(topazUpscalePlan({ sourceWidth: 640, sourceHeight: 360, ...K4 }, 'Topaz Precision').note).toMatch(/goes up to ×4/);
    });
    it('rounding once per job to the next $0.10', () => {
        expect(topazJobUsd(0.80 / 60, 10, 30)).toBe(0.2);
        expect(topazJobUsd(0.80 / 60, 60, 30)).toBe(0.8);
    });
    it('the AD sets the engine-own settings through the same door, range-checked', () => {
        const info = { manifestId: 'fal-topaz-video-precision', modelId: 'topaz-upscale-video-precision', name: 'Topaz Precision' };
        expect(applyCardSettingsAndOutput('upscale', info, {}, { settings: { recoverDetail: 0.4 }, outputTier: 'Rhea' }))
            .toEqual({ ok: true, settings: { recoverDetail: 0.4, model: 'Rhea' }, changed: true });
        const bad = applyCardSettingsAndOutput('upscale', info, {}, { settings: { grain: 2 } });
        expect(bad.ok).toBe(false);
    });
});
