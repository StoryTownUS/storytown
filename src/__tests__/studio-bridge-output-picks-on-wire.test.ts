/* t_acc6dcdc (TOOLS-B8 follow-up) — manifests must SEND the Output picks
   (outputFormat / outputQuality / tier) to the wire, not drop them.

   Each case: an Output pick (as the card writes it into providerOptions, verbatim —
   the maker's OWN word from that manifest's outputOptions block) → the request body
   field the maker actually reads. A stale/unknown pick must fall back to today's
   default, never throw and never silently keep a WRONG hardcoded value. */
import { describe, it, expect } from 'vitest';
import { falSeedvrManifest } from '@/lib/studio-bridge/manifests/fal-seedvr';
import { falTopazVideoRefineManifest } from '@/lib/studio-bridge/manifests/fal-topaz-video-refine';
import { falTopazUpscaleManifest } from '@/lib/studio-bridge/manifests/fal-topaz-upscale';
import { falEsrganManifest } from '@/lib/studio-bridge/manifests/fal-esrgan';
import { falBriaVideoMatteManifest } from '@/lib/studio-bridge/manifests/fal-bria-video-matte';
import { falBriaCleanPlateManifest } from '@/lib/studio-bridge/manifests/fal-bria-clean-plate';
import { falVeedVideoMatteManifest } from '@/lib/studio-bridge/manifests/fal-veed-video-matte';
import type { GenerationRequest, VideoGenerationRequest, ImageGenerationRequest } from '@/lib/studio-bridge/types';

describe('fal-seedvr — outputFormat pick reaches output_format', () => {
    const base: VideoGenerationRequest = {
        type: 'video', capability: 'video-to-video', prompt: '', sourceVideo: 'https://x/clip.mp4',
    };

    it('sends the maker word verbatim for a ProRes pick', () => {
        const req = { ...base, providerOptions: { outputFormat: 'PRORES4444 (.mov)' } } as GenerationRequest;
        const out = falSeedvrManifest.requestTransformer(req);
        expect(out.body.output_format).toBe('PRORES4444 (.mov)');
    });

    it('falls back to the maker default for a stale/unknown pick, never throws', () => {
        const req = { ...base, providerOptions: { outputFormat: 'not-a-real-format' } } as GenerationRequest;
        const out = falSeedvrManifest.requestTransformer(req);
        expect(out.body.output_format).toBe('X264 (.mp4)');
    });
});

describe('fal-topaz-video-refine — outputFormat pick maps to H264_output', () => {
    const base: VideoGenerationRequest = {
        type: 'video', capability: 'refine', prompt: '', sourceVideo: 'https://x/clip.mp4',
    };

    it('"H.264 (H264_output:true)" sets H264_output: true', () => {
        const req = { ...base, providerOptions: { outputFormat: 'H.264 (H264_output:true)' } } as GenerationRequest;
        const out = falTopazVideoRefineManifest.requestTransformer(req);
        expect(out.body.H264_output).toBe(true);
    });

    it('"H.265 (default)" omits H264_output (maker default H.265)', () => {
        const req = { ...base, providerOptions: { outputFormat: 'H.265 (default)' } } as GenerationRequest;
        const out = falTopazVideoRefineManifest.requestTransformer(req);
        expect(out.body.H264_output).toBeUndefined();
    });

    it('the Tier pick (providerOptions.model) still reaches the wire model field', () => {
        const req = { ...base, providerOptions: { model: 'Starlight Fast 2' } } as GenerationRequest;
        const out = falTopazVideoRefineManifest.requestTransformer(req);
        expect(out.body.model).toBe('Starlight Fast 2');
    });
});

describe('fal-topaz-upscale — outputFormat pick maps to output_format', () => {
    const base: ImageGenerationRequest = { type: 'image', capability: 'upscale', prompt: '', image: 'https://x/img.png' };

    it('"JPEG (.jpeg)" sends output_format: jpeg', () => {
        const req = { ...base, providerOptions: { outputFormat: 'JPEG (.jpeg)' } } as GenerationRequest;
        const out = falTopazUpscaleManifest.requestTransformer(req);
        expect(out.body.output_format).toBe('jpeg');
    });

    it('"PNG (.png)" sends output_format: png', () => {
        const req = { ...base, providerOptions: { outputFormat: 'PNG (.png)' } } as GenerationRequest;
        const out = falTopazUpscaleManifest.requestTransformer(req);
        expect(out.body.output_format).toBe('png');
    });

    it('a stale pick keeps today\'s default (png), never throws', () => {
        const req = { ...base, providerOptions: { outputFormat: 'TIFF (.tiff)' } } as GenerationRequest;
        const out = falTopazUpscaleManifest.requestTransformer(req);
        expect(out.body.output_format).toBe('png');
    });
});

describe('fal-esrgan — outputFormat pick maps to output_format', () => {
    const base: ImageGenerationRequest = { type: 'image', capability: 'upscale', prompt: '', image: 'https://x/img.png' };

    it('"PNG (.png)" sends output_format: png', () => {
        const req = { ...base, providerOptions: { outputFormat: 'PNG (.png)' } } as GenerationRequest;
        const out = falEsrganManifest.requestTransformer(req);
        expect(out.body.output_format).toBe('png');
    });

    it('"JPEG (.jpeg)" sends output_format: jpeg', () => {
        const req = { ...base, providerOptions: { outputFormat: 'JPEG (.jpeg)' } } as GenerationRequest;
        const out = falEsrganManifest.requestTransformer(req);
        expect(out.body.output_format).toBe('jpeg');
    });

    it('no pick omits output_format (maker default)', () => {
        const req = { ...base, providerOptions: {} } as GenerationRequest;
        const out = falEsrganManifest.requestTransformer(req);
        expect(out.body.output_format).toBeUndefined();
    });
});

describe('fal-bria-video-matte — outputFormat pick maps to output_container_and_codec', () => {
    const base: VideoGenerationRequest = {
        type: 'video', capability: 'video-matte', prompt: '', sourceVideo: 'https://x/clip.mp4',
    };

    it('"mov (ProRes, alpha)" maps to mov_proresks', () => {
        const req = { ...base, providerOptions: { outputFormat: 'mov (ProRes, alpha)' } } as GenerationRequest;
        const out = falBriaVideoMatteManifest.requestTransformer(req);
        expect(out.body.output_container_and_codec).toBe('mov_proresks');
    });

    it('a stale pick falls back to the maker default (webm_vp9)', () => {
        const req = { ...base, providerOptions: { outputFormat: 'not-a-real-format' } } as GenerationRequest;
        const out = falBriaVideoMatteManifest.requestTransformer(req);
        expect(out.body.output_container_and_codec).toBe('webm_vp9');
    });
});

describe('fal-bria-clean-plate — outputFormat pick maps to output_container_and_codec', () => {
    const base: VideoGenerationRequest = {
        type: 'video', capability: 'clean-plate', prompt: '', sourceVideo: 'https://x/clip.mp4',
        providerOptions: { maskVideoUrl: 'https://x/mask.mp4' },
    };

    it('"mkv (MPEG-4)" maps to mkv_mpeg4', () => {
        const req = { ...base, providerOptions: { ...base.providerOptions, outputFormat: 'mkv (MPEG-4)' } } as GenerationRequest;
        const out = falBriaCleanPlateManifest.requestTransformer(req);
        expect(out.body.output_container_and_codec).toBe('mkv_mpeg4');
    });

    it('a stale pick falls back to the maker default (mp4_h264)', () => {
        const req = { ...base, providerOptions: { ...base.providerOptions, outputFormat: 'not-a-real-format' } } as GenerationRequest;
        const out = falBriaCleanPlateManifest.requestTransformer(req);
        expect(out.body.output_container_and_codec).toBe('mp4_h264');
    });
});

describe('fal-veed-video-matte — outputFormat pick is the only word offered', () => {
    const base: VideoGenerationRequest = {
        type: 'video', capability: 'video-matte', prompt: '', sourceVideo: 'https://x/clip.mp4',
    };

    it('the one offered word sends output_codec: vp9', () => {
        const req = { ...base, providerOptions: { outputFormat: 'vp9 (single alpha file, default)' } } as GenerationRequest;
        const out = falVeedVideoMatteManifest.requestTransformer(req);
        expect(out.body.output_codec).toBe('vp9');
    });

    it('an unoffered pick is refused loudly, never silently dropped', () => {
        const req = { ...base, providerOptions: { outputFormat: 'h264 (two-file)' } } as GenerationRequest;
        expect(() => falVeedVideoMatteManifest.requestTransformer(req)).toThrow(/only offers/);
    });
});
