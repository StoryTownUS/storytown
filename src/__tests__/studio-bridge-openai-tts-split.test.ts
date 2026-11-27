/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — OpenAI TTS Split Tests (t_4d00c360)

   Verifies the fix for: OpenAI's wireVerified:false (set for the unverified
   gpt-image-2 model) was also gating OpenAI text-to-speech, because both
   capabilities lived in the same `openai` manifest and
   getVerifiedProvidersForCapability() filters per-MANIFEST, not per-capability.

   Coverage:
   - keyBag with OPENAI_API_KEY → text-to-speech resolves to openai-tts
     (now wireVerified:true, split from the image manifest).
   - text-to-image stays gated with that same key, because the `openai`
     (image) manifest is still wireVerified:false — splitting TTS out must
     not accidentally flip image verification too.
   - openai-tts manifest surfaces: identity, capabilities, auth (shared
     OPENAI_API_KEY / openaiKey), request/response transform, cost.
   - MissingKeyError message distinguishes "no key" from "key present but
     provider unverified" (item 2 of t_4d00c360).
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { openaiTTSManifest } from '@/lib/studio-bridge/manifests/openai-tts';
import { openaiManifest } from '@/lib/studio-bridge/manifests/openai';
import { route, MissingKeyError, resolveManifestForCapability } from '@/lib/studio-bridge/routing';
import { getVerifiedProvidersForCapability } from '@/lib/studio-bridge/registry';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

beforeEach(() => { mockFetch.mockReset(); });
afterEach(() => { vi.restoreAllMocks(); });

const TTS_REQ: GenerationRequest = {
    type: 'audio',
    capability: 'text-to-speech',
    prompt: 'Hello from Story Town',
    text: 'Hello from Story Town',
};

const TEXT_TO_IMAGE_REQ: GenerationRequest = {
    type: 'image',
    capability: 'text-to-image',
    prompt: 'A boy in a yellow raincoat',
    aspectRatio: '16:9',
};

describe('Studio Bridge — openai-tts manifest (split from openai, t_4d00c360)', () => {
    it('has correct identity, is TTS-only, and is wireVerified', () => {
        expect(openaiTTSManifest.id).toBe('openai-tts');
        expect(openaiTTSManifest.organization).toBe('OpenAI');
        expect(openaiTTSManifest.capabilities).toEqual(['text-to-speech']);
        expect(openaiTTSManifest.wireVerified).toBe(true);
    });

    it('shares the OPENAI_API_KEY / openaiKey auth with the image manifest', () => {
        expect(openaiTTSManifest.auth.envVar).toBe('OPENAI_API_KEY');
        expect(openaiTTSManifest.auth.clientField).toBe('openaiKey');
        expect(openaiTTSManifest.auth.envVar).toBe(openaiManifest.auth.envVar);
    });

    it('injects Bearer auth', () => {
        const result = openaiTTSManifest.auth.injectAuth(
            'https://api.openai.com/v1/audio/speech',
            { 'Content-Type': 'application/json' },
            'sk-test-key',
        );
        expect(result.headers['Authorization']).toBe('Bearer sk-test-key');
        expect(result.url).toBe('https://api.openai.com/v1/audio/speech');
    });

    it('requestTransformer builds the /v1/audio/speech body', () => {
        const transformed = openaiTTSManifest.requestTransformer(TTS_REQ);
        expect(transformed.url).toBe('https://api.openai.com/v1/audio/speech');
        expect(transformed.method).toBe('POST');
        expect(transformed.body.input).toBe('Hello from Story Town');
        expect(transformed.body.model).toBe('gpt-4o-mini-tts'); // model-names-docs: TTS-1 / TTS-1 HD deprecated by OpenAI
        // a saved old pick runs the current model (sound-cell says so on the card)
        expect(openaiTTSManifest.requestTransformer({ ...TTS_REQ, providerOptions: { model: 'tts-1-hd' } }).body.model).toBe('gpt-4o-mini-tts');
        expect(transformed.body.voice).toBe('alloy');
    });

    it('responseTransformer decodes binary audio into a base64 data URI (cost unknown: token-billed)', () => {
        const fakeBuffer = Buffer.from('fake-mp3-bytes').buffer;
        const result = openaiTTSManifest.responseTransformer(fakeBuffer, TTS_REQ);
        expect(result.provider).toBe('openai-tts');
        expect(result.outputUrl.startsWith('data:audio/mpeg;base64,')).toBe(true);
        expect(result.outputBase64).toBeDefined();
        expect(result.cost).toBeNull(); // OpenAI bills tokens; the binary reply carries no count — never a guessed $
    });

    it('responseType is binary (same decode path as elevenlabs.ts)', () => {
        expect(openaiTTSManifest.responseType).toBe('binary');
    });

    it('costEstimator states no per-character price (OpenAI publishes none for GPT-4o mini TTS)', () => {
        const estimate = openaiTTSManifest.costEstimator(TTS_REQ);
        expect(estimate.min).toBe(0);
        expect(estimate.max).toBe(0);
        expect(estimate.unit).toMatch(/bills by tokens; OpenAI publishes no per-character price/);
    });

    it('maps 401 to auth_failed', () => {
        const mapped = openaiTTSManifest.errorMapper(401);
        expect(mapped.category).toBe('auth_failed');
        expect(mapped.retryable).toBe(false);
    });
});

describe('Studio Bridge — per-capability verification (t_4d00c360 fix)', () => {
    it('keyBag with ONLY OPENAI_API_KEY → text-to-speech resolves to openai-tts (verified)', async () => {
        const keyBag = { OPENAI_API_KEY: 'sk-test' };

        // getVerifiedProvidersForCapability must surface openai-tts for text-to-speech.
        const verified = getVerifiedProvidersForCapability('text-to-speech', keyBag);
        expect(verified.map(m => m.id)).toContain('openai-tts');

        const manifest = resolveManifestForCapability('text-to-speech', keyBag);
        expect(manifest.id).toBe('openai-tts');

        // route() should actually dispatch to openai-tts, not throw MissingKeyError.
        mockFetch.mockResolvedValueOnce({
            ok: true,
            arrayBuffer: () => Promise.resolve(Buffer.from('mp3-bytes').buffer),
        });
        const result = await route(TTS_REQ, keyBag);
        expect(result.provider).toBe('openai-tts');
        expect(mockFetch).toHaveBeenCalledTimes(1);
        const [fetchUrl] = mockFetch.mock.calls[0];
        expect(fetchUrl).toBe('https://api.openai.com/v1/audio/speech');
    });

    it('the OpenAI image manifest unlocks only because it was PROVEN (GPT-Image-2 real run, 2026-11-06), not because the TTS split did', async () => {
        const keyBag = { OPENAI_API_KEY: 'sk-test' };
        expect(openaiManifest.wireVerified).toBe(true);
        expect(getVerifiedProvidersForCapability('text-to-image', keyBag).map(m => m.id)).toContain('openai');
        openaiManifest.wireVerified = false;
        try {
            expect(getVerifiedProvidersForCapability('text-to-image', keyBag).map(m => m.id)).not.toContain('openai');
        } finally { openaiManifest.wireVerified = true; }
    });

    it('MissingKeyError says "not switched on yet" (not "set OPENAI_API_KEY") when a key IS present but the only matching provider is unverified', async () => {
        const keyBag = { OPENAI_API_KEY: 'sk-test' };
        openaiManifest.wireVerified = false; // simulate an unproven engine (GPT-Image-2 is proven now)
        try {
            await route(TEXT_TO_IMAGE_REQ, keyBag);
            expect.fail('Expected MissingKeyError');
        } catch (err) {
            expect(err).toBeInstanceOf(MissingKeyError);
            const msg = (err as MissingKeyError).message;
            // The misleading old behavior told the user to "Set one of these API
            // keys: ... OPENAI_API_KEY" even though they already had one set.
            // The fix must name the real problem instead.
            expect(msg).toMatch(/not switched on|not yet live-tested/i);
            expect(msg).not.toMatch(/Set one of these API keys/i);
        } finally { openaiManifest.wireVerified = true; }
    });

    it('MissingKeyError falls back to the original "set a key" message when NO provider has any usable key', async () => {
        try {
            await route(TTS_REQ, {});
            expect.fail('Expected MissingKeyError');
        } catch (err) {
            expect(err).toBeInstanceOf(MissingKeyError);
            const msg = (err as MissingKeyError).message;
            expect(msg).toMatch(/Set one of these API keys/i);
            expect((err as MissingKeyError).requiredEnvVars).toContain('OPENAI_API_KEY');
            expect((err as MissingKeyError).requiredEnvVars).toContain('ELEVENLABS_API_KEY');
        }
    });
});
