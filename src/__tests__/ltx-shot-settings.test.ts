import { describe, it, expect } from 'vitest';
import { ltxDirectManifest } from '@/lib/studio-bridge/manifests/ltx-direct';

// 2026-10-18: Shot Properties settings must reach LTX (Alejandro: "where are all those settings?").
const base = { type: 'video' as const, capability: 'text-to-video' as const, prompt: 'a lighthouse at dusk', duration: 6, resolution: '1080p' as const };
const tf = (extra: Record<string, unknown>) =>
    (ltxDirectManifest.requestTransformer as (r: unknown) => { body: Record<string, unknown> })({ ...base, ...extra });

describe('ltx-direct: shot settings on the wire', () => {
    it('camera move, fps, sound off, Fast tier', () => {
        const b = tf({ cameraMotion: 'dolly_in', fps: 48, providerOptions: { tier: 'fast', generateAudio: false } }).body;
        expect(b.camera_motion).toBe('dolly_in');
        expect(b.fps).toBe(48);
        expect(b.generate_audio).toBe(false);
        expect(b.model).toBe('ltx-2-5-fast');
    });
    it('portrait and square sizes come from the aspect (docs table)', () => {
        expect(tf({ aspectRatio: '9:16' }).body.resolution).toBe('1080x1920');
        expect(tf({ aspectRatio: '1:1', resolution: '720p' }).body.resolution).toBe('720x720');
        expect(tf({ aspectRatio: '2:3', resolution: '4k' }).body.resolution).toBe('2160x3240');
    });
    it('Pro is no longer silently capped at 1080p', () => {
        expect(tf({ resolution: '4k', providerOptions: { tier: 'pro' } }).body.resolution).toBe('3840x2160');
    });
    it('4K in every shape, both tiers (docs table)', () => {
        expect(tf({ resolution: '4k', providerOptions: { tier: 'fast' } }).body.resolution).toBe('3840x2160');
        expect(tf({ resolution: '4k', aspectRatio: '9:16', providerOptions: { tier: 'pro' } }).body.resolution).toBe('2160x3840');
        expect(tf({ resolution: '1440p', aspectRatio: '3:2' }).body.resolution).toBe('2160x1440');
    });
    it('lengths follow the docs: 12–20 s only on Fast ≤1080p at 24/25 fps', () => {
        expect(tf({ duration: 15, resolution: '1080p', fps: 24, providerOptions: { tier: 'fast' } }).body.duration).toBe(16);
        expect(tf({ duration: 15, resolution: '1080p', fps: 48, providerOptions: { tier: 'fast' } }).body.duration).toBe(10);
        expect(tf({ duration: 15, resolution: '4k', providerOptions: { tier: 'fast' } }).body.duration).toBe(10);
        expect(tf({ duration: 15, resolution: '1080p', providerOptions: { tier: 'pro' } }).body.duration).toBe(10);
    });
    it('refuses a shape LTX does not make, loudly', () => {
        expect(() => tf({ aspectRatio: '21:9' })).toThrow(/16:9, 9:16, 1:1, 3:2 or 2:3/);
    });
    it('refuses a frame rate LTX does not make, loudly', () => {
        expect(() => tf({ fps: 30 })).toThrow(/24, 25, 48 or 50/);
    });
});
