/* fal-veo31 — registration + request/response shape (t_af9cdb30, BRIDGE-E1 item 3)
   Veo 3.1 on fal.ai (native audio, 4K) was missing from the registry. Verifies
   registration for all three capabilities (text-to-video, image-to-video,
   keyframed-start-end), the per-mode request fields match fal's schema, and
   price matches fal's own rate card ($0.20/s no-audio, $0.40/s with-audio
   at 720p/1080p; $0.40/$0.60 at 4K). */
import { describe, it, expect } from 'vitest';
import { getProviderById, getProvidersForCapability } from '@/lib/studio-bridge/registry';
import { falVeo31Manifest } from '@/lib/studio-bridge/manifests/fal-veo31';
import type { VideoGenerationRequest } from '@/lib/studio-bridge/types';

describe('fal-veo31 — registration', () => {
    it('is registered under its stable id', () => {
        expect(getProviderById('fal-veo31')).toBe(falVeo31Manifest);
    });

    it('is offered for all three Veo 3.1 modes', () => {
        for (const cap of ['text-to-video', 'image-to-video', 'keyframed-start-end'] as const) {
            expect(getProvidersForCapability(cap).map((p) => p.id)).toContain('fal-veo31');
        }
    });
});

describe('fal-veo31 — request shape', () => {
    it('text-to-video posts to fal-ai/veo3.1 with the prompt', () => {
        const req: VideoGenerationRequest = { type: 'video', capability: 'text-to-video', prompt: 'a cat', duration: 8 };
        const out = falVeo31Manifest.requestTransformer(req);
        expect(out.url).toBe('https://queue.fal.run/fal-ai/veo3.1');
        expect(out.body.prompt).toBe('a cat');
        expect(out.body.duration).toBe('8s');
        expect(out.body.generate_audio).toBe(true); // fal default
        expect(out.body.image_url).toBeUndefined();
    });

    it('image-to-video posts to fal-ai/veo3.1/image-to-video with image_url', () => {
        const req: VideoGenerationRequest = { type: 'video', capability: 'image-to-video', prompt: 'animate it', firstFrame: 'https://x/img.jpg' };
        const out = falVeo31Manifest.requestTransformer(req);
        expect(out.url).toBe('https://queue.fal.run/fal-ai/veo3.1/image-to-video');
        expect(out.body.image_url).toBe('https://x/img.jpg');
    });

    it('image-to-video throws loudly with no image', () => {
        const req: VideoGenerationRequest = { type: 'video', capability: 'image-to-video', prompt: 'animate it' };
        expect(() => falVeo31Manifest.requestTransformer(req)).toThrow(/requires an image/);
    });

    it('keyframed-start-end posts first_frame_url + last_frame_url', () => {
        const req: VideoGenerationRequest = {
            type: 'video', capability: 'keyframed-start-end', prompt: 'morph',
            firstFrame: 'https://x/a.jpg', lastFrame: 'https://x/b.jpg',
        };
        const out = falVeo31Manifest.requestTransformer(req);
        expect(out.url).toBe('https://queue.fal.run/fal-ai/veo3.1/first-last-frame-to-video');
        expect(out.body.first_frame_url).toBe('https://x/a.jpg');
        expect(out.body.last_frame_url).toBe('https://x/b.jpg');
    });

    it('keyframed-start-end throws loudly with only one frame', () => {
        const req: VideoGenerationRequest = { type: 'video', capability: 'keyframed-start-end', prompt: 'morph', firstFrame: 'https://x/a.jpg' };
        expect(() => falVeo31Manifest.requestTransformer(req)).toThrow(/requires both/);
    });
});

describe('fal-veo31 — price (fal\'s own rate card, verified 2026-11-06)', () => {
    it('8s @ 720p with audio = $3.20 (8 × $0.40)', () => {
        const req: VideoGenerationRequest = { type: 'video', capability: 'text-to-video', prompt: 'x', duration: 8 };
        expect(falVeo31Manifest.costEstimator(req).min).toBeCloseTo(3.20, 6);
    });

    it('8s @ 720p no audio = $1.60 (8 × $0.20)', () => {
        const req: VideoGenerationRequest = {
            type: 'video', capability: 'text-to-video', prompt: 'x', duration: 8,
            providerOptions: { generateAudio: false },
        };
        expect(falVeo31Manifest.costEstimator(req).min).toBeCloseTo(1.60, 6);
    });

    it('5s @ 4k with audio = $3.00 (5 × $0.60)', () => {
        const req: VideoGenerationRequest = {
            type: 'video', capability: 'text-to-video', prompt: 'x', duration: 5,
            providerOptions: { resolution: '4k' },
        };
        expect(falVeo31Manifest.costEstimator(req).min).toBeCloseTo(3.00, 6);
    });
});
