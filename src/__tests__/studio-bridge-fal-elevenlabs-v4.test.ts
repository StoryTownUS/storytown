/* fal-elevenlabs-v4 — registration + request/response shape (t_af9cdb30, BRIDGE-E1 item 4)
   Eleven V4 via fal.ai was missing from the registry (the AD's model list recommends
   it as a 'text-to-speech' option for users with a fal key but no direct ElevenLabs
   key). Verifies registration, the fal queue request shape, and the price against
   fal's own rate ($0.08/1000 chars). */
import { describe, it, expect } from 'vitest';
import { getProviderById, getProvidersForCapability } from '@/lib/studio-bridge/registry';
import { falElevenlabsV4Manifest } from '@/lib/studio-bridge/manifests/fal-elevenlabs-v4';
import type { AudioGenerationRequest } from '@/lib/studio-bridge/types';

describe('fal-elevenlabs-v4 — registration', () => {
    it('is registered under its stable id', () => {
        expect(getProviderById('fal-elevenlabs-v4')).toBe(falElevenlabsV4Manifest);
    });

    it('is offered for text-to-speech, behind the direct ElevenLabs manifest', () => {
        const providers = getProvidersForCapability('text-to-speech');
        expect(providers.map((p) => p.id)).toContain('fal-elevenlabs-v4');
        const direct = providers.find((p) => p.id === 'elevenlabs');
        const viaFal = providers.find((p) => p.id === 'fal-elevenlabs-v4');
        expect(direct!.priority).toBeLessThan(viaFal!.priority);
    });
});

describe('fal-elevenlabs-v4 — request shape', () => {
    const req: AudioGenerationRequest = {
        type: 'audio',
        capability: 'text-to-speech',
        prompt: '',
        text: 'Hello from the bridge',
    };

    it('posts to the fal queue endpoint with fal\'s own field names', () => {
        const out = falElevenlabsV4Manifest.requestTransformer(req);
        expect(out.url).toBe('https://queue.fal.run/fal-ai/elevenlabs/tts/eleven-v4');
        expect(out.body.text).toBe('Hello from the bridge');
        expect(out.body.voice).toBe('Rachel'); // fal default
        expect(out.body.stability).toBe(0.5);
        expect(out.body.similarity_boost).toBe(0.75);
        expect(out.body.output_format).toBe('mp3_44100_128');
    });

    it('throws loudly with no text — never a silent empty request', () => {
        expect(() => falElevenlabsV4Manifest.requestTransformer({ ...req, text: '', prompt: '' }))
            .toThrow(/requires text/);
    });

    it('response transformer reads the maker\'s { audio: { url } } shape and prices by length', () => {
        const result = falElevenlabsV4Manifest.responseTransformer({ audio: { url: 'https://cdn.fal/x.mp3', file_size: 1000 } }, req);
        expect(result.outputUrl).toBe('https://cdn.fal/x.mp3');
        // "Hello from the bridge" = 21 chars → 21/1000 * 0.08
        expect(result.cost).toBeCloseTo((21 / 1000) * 0.08, 6);
    });
});

describe('fal-elevenlabs-v4 — price', () => {
    it('costEstimator matches fal\'s own rate ($0.08/1000 chars, verified 2026-11-06)', () => {
        const est = falElevenlabsV4Manifest.costEstimator({ type: 'audio', capability: 'text-to-speech', prompt: '', text: 'a'.repeat(1000) } as AudioGenerationRequest);
        expect(est.min).toBeCloseTo(0.08, 6);
    });
});
