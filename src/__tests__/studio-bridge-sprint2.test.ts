/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Sprint 2 Tests (nano-banana + openai manifests)
   
   Verifies the new manifests and the updated auth injection system.
   
   Sprint 2 closure criteria:
   - All 8 surfaces tested for nano-banana and openai
   - Auth injection (injectAuth) tested for all 3 providers
   - Registry returns correct priority ordering

   STALE-TEST FIX (2026-10-16, Axon diagnosis): openai manifest moved to
   gpt-image-2 (single model, text-to-image + text-to-speech, wireVerified:false),
   nano-banana dropped 'character-angle' (owned by fal-qwen-angles now), the
   registry grew more text-to-image/character-composite providers, and
   routing.ts's owner rule changed to NO silent cross-provider fallback. Tests
   below assert what the manifests/registry/router declare TODAY, reading
   prices from the manifest rather than hard-coding new guesses.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { nanoBananaManifest } from '@/lib/studio-bridge/manifests/nano-banana';
import { openaiManifest } from '@/lib/studio-bridge/manifests/openai';
import { falNanoBananaManifest } from '@/lib/studio-bridge/manifests/fal-nano-banana';
import {
    getProviderById,
    getProvidersForCapability,
    computeCoverage,
    PROVIDERS,
} from '@/lib/studio-bridge/registry';
import { estimateCost, formatCost, formatCostEstimate } from '@/lib/studio-bridge/cost';
import { route, MissingKeyError, AllProvidersFailedError } from '@/lib/studio-bridge/routing';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

// ── Mock fetch globally ──
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

beforeEach(() => { mockFetch.mockReset(); });
afterEach(() => { vi.restoreAllMocks(); });

// ── Test fixtures ──

const TEXT_TO_IMAGE_REQ: GenerationRequest = {
    type: 'image',
    capability: 'text-to-image',
    prompt: 'A boy in a yellow raincoat standing at a bus stop',
    aspectRatio: '16:9',
};

const COMPOSITE_REQ: GenerationRequest = {
    type: 'image',
    capability: 'character-composite',
    prompt: 'The boy walks through the market',
    image: 'data:image/png;base64,iVBORw0KGgo=',
    locationImage: 'data:image/png;base64,iVBORw0KGgo=',
    characterDescription: 'Boy in yellow raincoat',
    aspectRatio: '16:9',
};

// ═══════════════════════════════════════════════
// nano-banana (Google AI / Gemini)
// ═══════════════════════════════════════════════

describe('Studio Bridge — nano-banana manifest', () => {
    it('has correct identity and is priority 1', () => {
        expect(nanoBananaManifest.id).toBe('nano-banana');
        expect(nanoBananaManifest.organization).toBe('Google');
        expect(nanoBananaManifest.priority).toBe(1);
    });

    it('supports its current capability set (no character-angle — owned by fal-qwen-angles)', () => {
        // 'character-angle' was moved to the fal-qwen-angles specialist manifest; asserting
        // the manifest's OWN declared list (not a fixed count) keeps this honest if it changes again.
        expect(nanoBananaManifest.capabilities).toEqual(
            expect.arrayContaining(['text-to-image', 'character-composite', 'inpaint', 'relight', 'instruct-edit'])
        );
        expect(nanoBananaManifest.capabilities).not.toContain('character-angle');
    });

    it('defines auth with GOOGLE_AI_API_KEY and injectAuth via x-goog-api-key header (updated 2026-11-02, t_c1b4d0eb: security — the Google key moved from ?key= in the URL to the x-goog-api-key header so it cannot leak in logged URLs)', () => {
        const { auth } = nanoBananaManifest;
        expect(auth.envVar).toBe('GOOGLE_AI_API_KEY');
        expect(auth.clientField).toBe('googleKey');
        expect(auth.signupUrl).toContain('aistudio.google.com');

        // Test injectAuth — Google key in the x-goog-api-key header, never in the URL
        const result = auth.injectAuth(
            'https://generativelanguage.googleapis.com/v1beta/models/gemini:generateContent',
            { 'Content-Type': 'application/json' },
            'AIzaTestKey123',
        );
        expect(result.url).not.toContain('key=');
        expect(result.headers['x-goog-api-key']).toBe('AIzaTestKey123');
        expect(result.headers['Authorization']).toBeUndefined();
    });

    it('transforms text-to-image into Gemini generateContent shape', () => {
        const transformed = nanoBananaManifest.requestTransformer(TEXT_TO_IMAGE_REQ);
        expect(transformed.url).toContain('generativelanguage.googleapis.com');
        expect(transformed.url).toContain('generateContent');
        expect(transformed.body).toHaveProperty('contents');
        expect(transformed.body).toHaveProperty('generationConfig');

        const genConfig = transformed.body.generationConfig as Record<string, unknown>;
        expect(genConfig.responseModalities).toContain('IMAGE');
    });

    it('transforms composite request with inline_data parts', () => {
        const transformed = nanoBananaManifest.requestTransformer(COMPOSITE_REQ);
        const contents = transformed.body.contents as Array<{ parts: Array<Record<string, unknown>> }>;
        const parts = contents[0].parts;
        // Should have image inline_data parts + text prompt
        const imageParts = parts.filter(p => 'inline_data' in p);
        const textParts = parts.filter(p => 'text' in p);
        expect(imageParts.length).toBeGreaterThanOrEqual(1);
        expect(textParts.length).toBe(1);
    });

    it('transforms Gemini response into normalized result', () => {
        const mockResponse = {
            candidates: [{
                content: {
                    parts: [{
                        inlineData: {
                            mimeType: 'image/png',
                            data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVQI12NgAAIABQABNjN9GQAAAABJRUEFTkSuQmCC',
                        },
                    }],
                },
            }],
        };
        const result = nanoBananaManifest.responseTransformer(mockResponse, TEXT_TO_IMAGE_REQ);
        expect(result.provider).toBe('nano-banana');
        expect(result.outputUrl).toMatch(/^data:image\/png;base64,/);
        expect(result.outputBase64).toBeTruthy();
        // No providerOptions.model and no explicit resolution on TEXT_TO_IMAGE_REQ → THE one default
        // (model-names-1: Nano Banana Pro, gemini-3-pro-image) at the 2K tier. Standard/paid interactive
        // price = $0.134/image (https://ai.google.dev/gemini-api/docs/pricing, retrieved 2026-10-22).
        expect(result.cost).toBe(0.134);
        expect(result.metadata?.model).toBe('gemini-3-pro-image');
        expect(result.metadata?.modelDisplayName).toBe('Nano Banana Pro');
    });

    it('omits asyncLifecycle (Gemini generateContent is synchronous)', () => {
        expect(nanoBananaManifest.asyncLifecycle).toBeUndefined();
    });

    it('estimates $0.134/image for the Pro default at 2K (fresh text-to-image, model-names-1)', () => {
        const estimate = estimateCost(nanoBananaManifest, TEXT_TO_IMAGE_REQ);
        expect(estimate.min).toBe(0.134);
        expect(estimate.max).toBe(0.134);
    });

    it('reports Nano Banana Pro pricing ($0.134 at 1K/2K, $0.24 at 4K) when explicitly selected', () => {
        const proReq = { ...TEXT_TO_IMAGE_REQ, providerOptions: { model: 'gemini-3-pro-image' } };
        const est2k = estimateCost(nanoBananaManifest, { ...proReq, resolution: '2K' } as GenerationRequest);
        expect(est2k.min).toBe(0.134);
        const est4k = estimateCost(nanoBananaManifest, { ...proReq, resolution: '4K' } as GenerationRequest);
        expect(est4k.min).toBe(0.24);
    });

    it('maps 503 to retryable rate_limited', () => {
        const mapped = nanoBananaManifest.errorMapper(503);
        expect(mapped.category).toBe('rate_limited');
        expect(mapped.retryable).toBe(true);
    });

    it('maps safety-related errors to content_filtered', () => {
        const mapped = nanoBananaManifest.errorMapper(400, 'Response blocked due to safety settings');
        expect(mapped.category).toBe('content_filtered');
        expect(mapped.retryable).toBe(false);
    });
});

// ═══════════════════════════════════════════════
// openai (now GPT Image 2 — gpt-image-1/-mini retired)
// ═══════════════════════════════════════════════

describe('Studio Bridge — openai manifest', () => {
    it('has correct identity and is priority 3', () => {
        expect(openaiManifest.id).toBe('openai');
        expect(openaiManifest.organization).toBe('OpenAI');
        expect(openaiManifest.priority).toBe(3);
    });

    it('supports text-to-image only (text-to-speech split to openai-tts.ts, t_4d00c360)', () => {
        expect(openaiManifest.capabilities).toEqual(['text-to-image']);
    });

    it('defines auth with OPENAI_API_KEY and injectAuth via Bearer header', () => {
        const { auth } = openaiManifest;
        expect(auth.envVar).toBe('OPENAI_API_KEY');
        expect(auth.clientField).toBe('openaiKey');

        // Test injectAuth — OpenAI uses Bearer header
        const result = auth.injectAuth(
            'https://api.openai.com/v1/images/generations',
            { 'Content-Type': 'application/json' },
            'sk-test-key',
        );
        expect(result.url).toBe('https://api.openai.com/v1/images/generations');
        expect(result.headers['Authorization']).toBe('Bearer sk-test-key');
    });

    it('lists GPT Image 2.5/2.6 Flare/Sunburst (S5b) — gpt-image-2 (deprecated, RETIRED-MODELS-SWAP) / gpt-image-1 / -1-mini / dall-e retired', () => {
        expect(openaiManifest.models.map(m => m.id)).toEqual([
            'gpt-image-2.6-sunburst', 'gpt-image-2.5-flare', 'gpt-image-2.5-sunburst', 'gpt-image-2.6-flare',
        ]);
        expect(openaiManifest.models.some(m => m.id === 'gpt-image-2')).toBe(false);
        expect(openaiManifest.models.some(m => m.id === 'gpt-image-1')).toBe(false);
        expect(openaiManifest.models.some(m => m.id === 'gpt-image-1-mini')).toBe(false);
        expect(openaiManifest.models.some(m => m.id.startsWith('dall-e'))).toBe(false);
    });

    it('is wireVerified — GPT Image 2 proven by a real OpenAI-key run (Axon, step 7, 2026-11-06)', () => {
        expect(openaiManifest.wireVerified).toBe(true);
    });

    it('transforms text-to-image for gpt-image-2.6-sunburst (default; replaced gpt-image-2) at high quality', () => {
        const transformed = openaiManifest.requestTransformer(TEXT_TO_IMAGE_REQ);
        expect(transformed.url).toBe('https://api.openai.com/v1/images/generations');
        expect(transformed.body.model).toBe('gpt-image-2.6-sunburst');
        expect(transformed.body.prompt).toContain('boy');
        expect(transformed.body.quality).toBe('high');
        expect(transformed.body.output_format).toBe('png');
        expect(transformed.body.size).toBe('1536x1024'); // 16:9 → 1536x1024
    });

    it('transforms gpt-image-2 response into normalized result at high-tier price', () => {
        const mockResponse = {
            data: [{
                b64_json: 'iVBORw0KGgoAAAANSUhEUg==',
                revised_prompt: 'A boy wearing a yellow raincoat...',
            }],
        };
        const result = openaiManifest.responseTransformer(mockResponse, TEXT_TO_IMAGE_REQ);
        expect(result.provider).toBe('openai');
        expect(result.outputUrl).toMatch(/^data:image\/png;base64,/);
        // Read the price straight from the manifest's own model entry (high tier, the
        // default quality) instead of hard-coding a new guess.
        expect(result.cost).toBe(openaiManifest.models[0].costPerUnit);
        expect(result.cost).toBe(0.211);
        expect(result.metadata?.revisedPrompt).toBeTruthy();
    });

    it('omits asyncLifecycle', () => {
        expect(openaiManifest.asyncLifecycle).toBeUndefined();
    });

    it('estimates $0.211/image for gpt-image-2 high (default)', () => {
        const estimate = estimateCost(openaiManifest, TEXT_TO_IMAGE_REQ);
        expect(estimate.min).toBe(openaiManifest.models[0].costPerUnit);
        expect(estimate.min).toBe(0.211);
        expect(estimate.max).toBe(0.211);
    });

    it('estimates $0.053/image for gpt-image-2 medium', () => {
        const req = { ...TEXT_TO_IMAGE_REQ, providerOptions: { quality: 'medium' } };
        const estimate = estimateCost(openaiManifest, req);
        expect(estimate.min).toBe(0.053);
        expect(estimate.max).toBe(0.053);
    });

    it('maps 401 to auth_failed', () => {
        const mapped = openaiManifest.errorMapper(401);
        expect(mapped.category).toBe('auth_failed');
        expect(mapped.retryable).toBe(false);
    });

    it('maps billing errors to insufficient_credits', () => {
        const mapped = openaiManifest.errorMapper(402, 'billing hard limit reached');
        expect(mapped.category).toBe('insufficient_credits');
    });
});

// ═══════════════════════════════════════════════
// Auth Injection (all providers)
// ═══════════════════════════════════════════════

describe('Studio Bridge — injectAuth', () => {
    it('fal.ai uses Authorization: Key ***', () => {
        const result = falNanoBananaManifest.auth.injectAuth(
            'https://fal.run/fal-ai/nano-banana-pro',
            { 'Content-Type': 'application/json' },
            'fal_test_123',
        );
        expect(result.headers['Authorization']).toBe('Key fal_test_123');
        expect(result.url).toBe('https://fal.run/fal-ai/nano-banana-pro');
    });

    it('Google AI uses the x-goog-api-key header (updated 2026-11-02, t_c1b4d0eb: security — the Google key moved from ?key= in the URL to the x-goog-api-key header so it cannot leak in logged URLs)', () => {
        const result = nanoBananaManifest.auth.injectAuth(
            'https://generativelanguage.googleapis.com/v1beta/models/gemini:generateContent',
            { 'Content-Type': 'application/json' },
            'AIzaKey',
        );
        expect(result.url).not.toContain('key=');
        expect(result.headers['x-goog-api-key']).toBe('AIzaKey');
        expect(result.headers['Authorization']).toBeUndefined();
    });

    it('OpenAI uses Authorization: Bearer ***', () => {
        const result = openaiManifest.auth.injectAuth(
            'https://api.openai.com/v1/images/generations',
            {},
            'sk-key',
        );
        expect(result.headers['Authorization']).toBe('Bearer sk-key');
        expect(result.url).toBe('https://api.openai.com/v1/images/generations');
    });
});

// ═══════════════════════════════════════════════
// Registry (Sprint 2 — now more than 3 providers)
// ═══════════════════════════════════════════════

describe('Studio Bridge — Registry (Sprint 2)', () => {
    it('includes the Sprint 2 image providers in the registry', () => {
        // Future-proof: assert presence of known providers, not total count.
        // Adding new manifests to the registry should never break this test.
        expect(PROVIDERS.map(p => p.id)).toEqual(
            expect.arrayContaining(['nano-banana', 'fal-nano-banana', 'openai'])
        );
    });

    it('finds all three by ID', () => {
        expect(getProviderById('nano-banana')).toBeDefined();
        expect(getProviderById('fal-nano-banana')).toBeDefined();
        expect(getProviderById('openai')).toBeDefined();
    });

    it('returns text-to-image providers in priority order (now 4: nano-banana, fal-nano-banana, openai, fal-recraft-v4)', () => {
        const keyBag = {
            GOOGLE_AI_API_KEY: 'key1',
            FAL_KEY: 'key2',
            OPENAI_API_KEY: 'key3',
        };
        // Assert against the registry's actual ordered id list rather than a magic count,
        // so a future manifest addition fails loudly here instead of silently drifting.
        const expectedOrder = PROVIDERS
            .filter(m => !m.comingSoon && m.capabilities.includes('text-to-image'))
            .filter(m => ['GOOGLE_AI_API_KEY', 'FAL_KEY', 'OPENAI_API_KEY'].includes(m.auth.envVar))
            .sort((a, b) => a.priority - b.priority)
            .map(m => m.id);
        const providers = getProvidersForCapability('text-to-image', keyBag);
        expect(providers.map(p => p.id)).toEqual(expectedOrder);
        // t_a2242a6f added google-nano-banana-21 (priority 2, same Google key).
        expect(providers.map(p => p.id)).toEqual(['nano-banana', 'google-nano-banana-21', 'fal-nano-banana', 'openai', 'fal-gpt-image', 'fal-recraft-v4']); // 2026-12-11: GPT Image on fal (priority 4)
    });

    it('returns nano-banana, fal-nano-banana, fal-seedream-edit for character-composite when all keys present', () => {
        const keyBag = {
            GOOGLE_AI_API_KEY: 'key1',
            FAL_KEY: 'key2',
            OPENAI_API_KEY: 'key3',
        };
        const providers = getProvidersForCapability('character-composite', keyBag);
        // t_a2242a6f added google-nano-banana-21 (priority 2, same Google key).
        expect(providers.map(p => p.id)).toEqual(['nano-banana', 'google-nano-banana-21', 'fal-nano-banana', 'fal-seedream-edit']);
        // OpenAI should NOT be in composite list
        expect(providers.some(p => p.id === 'openai')).toBe(false);
    });

    it('computeCoverage shows image available with any one key', () => {
        const coverage = computeCoverage({ OPENAI_API_KEY: 'sk-test' });
        const img = coverage.find(c => c.category === 'image');
        expect(img!.available).toBe(true);
        expect(img!.providers).toContain('openai');
    });
});

// ═══════════════════════════════════════════════
// Routing — auth injection through dispatch
// ═══════════════════════════════════════════════

describe('Studio Bridge — route() with auth injection', () => {
    it('routes nano-banana with header auth (updated 2026-11-02, t_c1b4d0eb: security — the Google key moved from ?key= in the URL to the x-goog-api-key header so it cannot leak in logged URLs)', async () => {
        const geminiResponse = {
            candidates: [{
                content: {
                    parts: [{
                        inlineData: { mimeType: 'image/png', data: 'base64data' },
                    }],
                },
            }],
        };
        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: () => Promise.resolve(geminiResponse),
        });

        const result = await route(
            TEXT_TO_IMAGE_REQ,
            { GOOGLE_AI_API_KEY: 'AIzaTestKey' },
        );

        expect(result.provider).toBe('nano-banana');
        const [fetchUrl, fetchInit] = mockFetch.mock.calls[0];
        // Google AI auth is via the x-goog-api-key header, never the URL
        expect(fetchUrl).not.toContain('key=');
        expect(JSON.stringify(fetchInit?.headers ?? {})).toContain('AIzaTestKey');
    });

    it('verified-only rule: an UNPROVEN openai manifest is refused with only OPENAI_API_KEY', async () => {
        // GPT Image 2 is proven now (2026-11-06) — simulate the unproven state to keep the rule tested.
        openaiManifest.wireVerified = false;
        try {
            await expect(
                route(TEXT_TO_IMAGE_REQ, { OPENAI_API_KEY: 'sk-test' }),
            ).rejects.toThrow(MissingKeyError);
            expect(mockFetch).not.toHaveBeenCalled();
        } finally { openaiManifest.wireVerified = true; }
    });

    it("openai's requestTransformer + injectAuth still correctly build a Bearer-authed request (even though route() won't dispatch it yet)", () => {
        const transformed = openaiManifest.requestTransformer(TEXT_TO_IMAGE_REQ);
        const authed = openaiManifest.auth.injectAuth(transformed.url, transformed.headers, 'sk-test');
        expect(authed.headers['Authorization']).toBe('Bearer sk-test');
        expect(authed.url).toBe('https://api.openai.com/v1/images/generations');
    });

    it('throws AllProvidersFailedError naming nano-banana on failure — NO silent fallback to fal-nano-banana', async () => {
        // Owner rule (routing.ts): route() picks the best/forced provider and runs it;
        // on failure it surfaces THAT error rather than quietly trying a different
        // provider (which would bill a provider the user never chose).
        mockFetch.mockResolvedValueOnce({
            ok: false,
            status: 500,
            text: () => Promise.resolve('Internal error'),
        });

        let thrown: unknown;
        try {
            await route(TEXT_TO_IMAGE_REQ, { GOOGLE_AI_API_KEY: 'key1', FAL_KEY: 'fal_key1' });
        } catch (err) {
            thrown = err;
        }
        expect(thrown).toBeInstanceOf(AllProvidersFailedError);
        expect((thrown as AllProvidersFailedError).message).toContain('nano-banana');

        // Only nano-banana was called — fal-nano-banana (the second provider) was never
        // billed/invoked for this failure (fetch was called exactly once).
        expect(mockFetch).toHaveBeenCalledTimes(1);
    });
});

// ═══════════════════════════════════════════════
// Cost formatting
// ═══════════════════════════════════════════════

describe('Studio Bridge — cost formatting', () => {
    it('formats $0.134 correctly', () => {
        expect(formatCost(0.134)).toBe('$0.13');
    });
    it('formats $0.04 correctly', () => {
        expect(formatCost(0.04)).toBe('$0.04');
    });
    it('formats $0 as Free', () => {
        expect(formatCost(0)).toBe('Free');
    });
    it('formats tiny costs with 4 decimal places', () => {
        expect(formatCost(0.001)).toBe('$0.0010');
    });
    it('formats cost estimate range', () => {
        const estimate = { min: 0.04, max: 0.04, unit: 'per image' };
        expect(formatCostEstimate(estimate)).toBe('$0.04 per image');
    });
});
