/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Routing Layer Tests
   
   Tests the generic route() dispatcher logic independently
   from any specific manifest. Mocks fetch to avoid network calls.
   
   Coverage:
   - Single provider, matching capability → correct transformer chain
   - Preferred provider override → respects even if not highest priority
   - No available keys → throws MissingKeyError with helpful message
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { route, MissingKeyError, AllProvidersFailedError } from '@/lib/studio-bridge/routing';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

// ── Mock fetch globally ──
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

beforeEach(() => {
    mockFetch.mockReset();
});

afterEach(() => {
    vi.restoreAllMocks();
});

// ── Test fixture ──
const TEXT_TO_IMAGE_REQ: GenerationRequest = {
    type: 'image',
    capability: 'text-to-image',
    prompt: 'A boy in a yellow raincoat',
    aspectRatio: '16:9',
};

const MOCK_FAL_RESPONSE = {
    images: [{ url: 'https://fal.media/files/test/output.png' }],
};

// ═══════════════════════════════════════════════
// Routing Tests
// ═══════════════════════════════════════════════

describe('Studio Bridge — route()', () => {
    it('routes text-to-image through fal-nano-banana when FAL_KEY is available', async () => {
        // Mock a successful fal.ai response
        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: () => Promise.resolve(MOCK_FAL_RESPONSE),
        });

        const result = await route(
            TEXT_TO_IMAGE_REQ,
            { FAL_KEY: 'fal_test_key' },
        );

        // Verify the result came through the manifest's response transformer
        expect(result.provider).toBe('fal-nano-banana');
        expect(result.capability).toBe('text-to-image');
        expect(result.outputUrl).toBe('https://fal.media/files/test/output.png');
        expect(result.cost).toBe(0.15);

        // Verify fetch was called with the correct fal.ai URL and auth
        expect(mockFetch).toHaveBeenCalledTimes(1);
        const [fetchUrl, fetchOptions] = mockFetch.mock.calls[0];
        expect(fetchUrl).toBe('https://fal.run/fal-ai/nano-banana-pro');
        expect(fetchOptions.headers['Authorization']).toBe('Key fal_test_key');
        expect(fetchOptions.method).toBe('POST');

        // Verify the body was transformed correctly
        const body = JSON.parse(fetchOptions.body);
        expect(body.prompt).toContain('boy');
        expect(body.aspect_ratio).toBe('16:9');
    });

    it('respects preferredProvider override', async () => {
        // With only one provider registered (fal-nano-banana), preferred should still work
        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: () => Promise.resolve(MOCK_FAL_RESPONSE),
        });

        const result = await route(
            TEXT_TO_IMAGE_REQ,
            { FAL_KEY: 'fal_test_key' },
            { preferredProvider: 'fal-nano-banana' },
        );

        expect(result.provider).toBe('fal-nano-banana');
        expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('throws MissingKeyError when no keys are available', async () => {
        try {
            await route(TEXT_TO_IMAGE_REQ, {});
            expect.fail('Expected MissingKeyError');
        } catch (err) {
            expect(err).toBeInstanceOf(MissingKeyError);
            const missingErr = err as MissingKeyError;
            expect(missingErr.message).toContain('No provider available');
            expect(missingErr.message).toContain('text-to-image');
            expect(missingErr.message).toContain('Settings');
            expect(missingErr.requiredEnvVars).toContain('FAL_KEY');
        }
    });

    it('throws AllProvidersFailedError when provider returns HTTP error', async () => {
        // Mock a 500 error from fal.ai
        mockFetch.mockResolvedValueOnce({
            ok: false,
            status: 500,
            text: () => Promise.resolve('Internal server error'),
        });

        try {
            await route(
                TEXT_TO_IMAGE_REQ,
                { FAL_KEY: 'fal_test_key' },
            );
            expect.fail('Expected AllProvidersFailedError');
        } catch (err) {
            expect(err).toBeInstanceOf(AllProvidersFailedError);
            const aggErr = err as AllProvidersFailedError;
            expect(aggErr.errors.length).toBeGreaterThanOrEqual(1);
            expect(aggErr.errors[0]).toContain('fal-nano-banana');
        }
    });

    it('includes auth header in fetch calls', async () => {
        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: () => Promise.resolve(MOCK_FAL_RESPONSE),
        });

        await route(
            TEXT_TO_IMAGE_REQ,
            { FAL_KEY: 'fal_secret_123' },
        );

        const [, fetchOptions] = mockFetch.mock.calls[0];
        expect(fetchOptions.headers['Authorization']).toBe('Key fal_secret_123');
    });

    it('propagates AbortSignal to fetch', async () => {
        const controller = new AbortController();

        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: () => Promise.resolve(MOCK_FAL_RESPONSE),
        });

        await route(
            TEXT_TO_IMAGE_REQ,
            { FAL_KEY: 'fal_test_key' },
            { signal: controller.signal },
        );

        // Verify the signal was passed through to fetch
        const [, fetchOptions] = mockFetch.mock.calls[0];
        expect(fetchOptions.signal).toBe(controller.signal);
    });

    it('aborts fetch when signal is already aborted', async () => {
        const controller = new AbortController();
        controller.abort();

        // fetch should reject with AbortError when given an already-aborted signal
        mockFetch.mockRejectedValueOnce(new DOMException('The operation was aborted.', 'AbortError'));

        try {
            await route(
                TEXT_TO_IMAGE_REQ,
                { FAL_KEY: 'fal_test_key' },
                { signal: controller.signal },
            );
            expect.fail('Expected error from aborted signal');
        } catch (err) {
            // All providers fail — the abort error bubbles through AllProvidersFailedError
            expect(err).toBeInstanceOf(AllProvidersFailedError);
        }
    });
});
