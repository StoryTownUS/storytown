/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Canary Test (Manifest Interface)
   
   Verifies that the fal-nano-banana manifest has all 8 surfaces
   correctly defined and produces valid outputs.
   
   Sprint 1 closure criterion: this test goes green.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { falNanoBananaManifest } from '@/lib/studio-bridge/manifests/fal-nano-banana';
import {
    getProviderById,
    getProvidersForCapability,
    computeCoverage,
} from '@/lib/studio-bridge/registry';
import { estimateCost } from '@/lib/studio-bridge/cost';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

// ── Test fixtures ──

const TEXT_TO_IMAGE_REQ: GenerationRequest = {
    type: 'image',
    capability: 'text-to-image',
    prompt: 'A boy in a yellow raincoat standing at a bus stop in the rain',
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

const MOCK_FAL_KEY_BAG = { FAL_KEY: 'fal_test_key_123' };

// ═══════════════════════════════════════════════
// Surface Tests
// ═══════════════════════════════════════════════

describe('Studio Bridge — fal-nano-banana manifest', () => {
    // ── Surface 1: Identity + Capabilities ──
    it('has a stable id, name, and correct capabilities', () => {
        expect(falNanoBananaManifest.id).toBe('fal-nano-banana');
        expect(falNanoBananaManifest.name).toBeTruthy();
        expect(falNanoBananaManifest.organization).toBe('fal.ai');
        expect(falNanoBananaManifest.capabilities).toContain('text-to-image');
        expect(falNanoBananaManifest.capabilities).toContain('character-composite');
        expect(falNanoBananaManifest.priority).toBeGreaterThan(0);
    });

    // ── Surface 2: Auth ──
    it('defines auth with envVar, clientField, signupUrl, and validate', () => {
        const { auth } = falNanoBananaManifest;
        expect(auth.type).toBe('apiKey');
        expect(auth.envVar).toBe('FAL_KEY');
        expect(auth.clientField).toBe('falKey');
        expect(auth.signupUrl).toContain('fal.ai');
        expect(typeof auth.validate).toBe('function');
    });

    // ── Surface 3: Models ──
    it('defines at least one model with cost and unit', () => {
        expect(falNanoBananaManifest.models.length).toBeGreaterThanOrEqual(1);
        for (const model of falNanoBananaManifest.models) {
            expect(model.id).toBeTruthy();
            expect(model.name).toBeTruthy();
            expect(model.costPerUnit).toBeGreaterThan(0);
            expect(model.unit).toBeTruthy();
        }
    });

    // ── Surface 4: Request Transformer — text-to-image ──
    it('transforms text-to-image request into fal.ai shape', () => {
        const transformed = falNanoBananaManifest.requestTransformer(TEXT_TO_IMAGE_REQ);
        expect(transformed.url).toBe('https://fal.run/fal-ai/nano-banana-pro');
        expect(transformed.method).toBe('POST');
        expect(transformed.headers['Content-Type']).toBe('application/json');
        expect(transformed.body.prompt).toContain('boy');
        expect(transformed.body.aspect_ratio).toBe('16:9');
        expect(transformed.body.num_images).toBe(1);
    });

    // ── Surface 4b: Request Transformer — composite ──
    it('transforms composite request into fal.ai /edit shape', () => {
        const transformed = falNanoBananaManifest.requestTransformer(COMPOSITE_REQ);
        expect(transformed.url).toBe('https://fal.run/fal-ai/nano-banana-pro/edit');
        expect(transformed.body.image_urls).toBeDefined();
        expect(Array.isArray(transformed.body.image_urls)).toBe(true);
        expect((transformed.body.image_urls as string[]).length).toBeGreaterThanOrEqual(1);
    });

    // ── Surface 5: Response Transformer ──
    it('transforms fal.ai response into normalized GenerationResult', () => {
        const mockResponse = {
            images: [{ url: 'https://fal.media/files/test/output.png' }],
        };
        const result = falNanoBananaManifest.responseTransformer(mockResponse, TEXT_TO_IMAGE_REQ);
        expect(result.provider).toBe('fal-nano-banana');
        expect(result.capability).toBe('text-to-image');
        expect(result.outputUrl).toBe('https://fal.media/files/test/output.png');
        expect(result.cost).toBe(0.15);
    });

    // ── Surface 6: Async Lifecycle ──
    it('omits asyncLifecycle (fal.run is synchronous)', () => {
        expect(falNanoBananaManifest.asyncLifecycle).toBeUndefined();
    });

    // ── Surface 7: Cost Estimator ──
    it('estimates $0.15 for standard text-to-image', () => {
        const estimate = estimateCost(falNanoBananaManifest, TEXT_TO_IMAGE_REQ);
        expect(estimate.min).toBe(0.15);
        expect(estimate.max).toBe(0.15);
        expect(estimate.unit).toContain('image');
    });

    it('estimates $0.30 for 4K text-to-image', () => {
        const req4K = { ...TEXT_TO_IMAGE_REQ, resolution: '4K' };
        const estimate = estimateCost(falNanoBananaManifest, req4K);
        expect(estimate.min).toBe(0.30);
        expect(estimate.max).toBe(0.30);
    });

    // ── Surface 8: Error Mapper ──
    it('maps 401 to auth_failed', () => {
        const mapped = falNanoBananaManifest.errorMapper(401);
        expect(mapped.category).toBe('auth_failed');
        expect(mapped.retryable).toBe(false);
    });

    it('maps 429 to rate_limited (retryable)', () => {
        const mapped = falNanoBananaManifest.errorMapper(429);
        expect(mapped.category).toBe('rate_limited');
        expect(mapped.retryable).toBe(true);
    });

    it('maps 402 to insufficient_credits', () => {
        const mapped = falNanoBananaManifest.errorMapper(402);
        expect(mapped.category).toBe('insufficient_credits');
        expect(mapped.retryable).toBe(false);
    });
});

// ═══════════════════════════════════════════════
// Registry Integration
// ═══════════════════════════════════════════════

describe('Studio Bridge — Registry', () => {
    it('finds fal-nano-banana by ID', () => {
        const found = getProviderById('fal-nano-banana');
        expect(found).toBeDefined();
        expect(found!.id).toBe('fal-nano-banana');
    });

    it('returns fal-nano-banana for text-to-image with FAL_KEY', () => {
        const providers = getProvidersForCapability('text-to-image', MOCK_FAL_KEY_BAG);
        expect(providers.length).toBeGreaterThanOrEqual(1);
        expect(providers.some(p => p.id === 'fal-nano-banana')).toBe(true);
    });

    it('returns empty for text-to-image without FAL_KEY', () => {
        const providers = getProvidersForCapability('text-to-image', {});
        const falProvider = providers.find(p => p.id === 'fal-nano-banana');
        expect(falProvider).toBeUndefined();
    });

    it('computeCoverage shows image category covered with FAL_KEY', () => {
        const coverage = computeCoverage(MOCK_FAL_KEY_BAG);
        const imageCoverage = coverage.find(c => c.category === 'image');
        expect(imageCoverage).toBeDefined();
        expect(imageCoverage!.available).toBe(true);
        expect(imageCoverage!.providers).toContain('fal-nano-banana');
    });

    it('computeCoverage shows image category uncovered without keys', () => {
        const coverage = computeCoverage({});
        const imageCoverage = coverage.find(c => c.category === 'image');
        expect(imageCoverage).toBeDefined();
        expect(imageCoverage!.available).toBe(false);
        expect(imageCoverage!.providers).toHaveLength(0);
    });
});
