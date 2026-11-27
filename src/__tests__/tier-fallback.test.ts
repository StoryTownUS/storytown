/* ─── Tier Fallback — Critical Path Test ─── */
/* One test that fails if the billing-403 fallback breaks.
 * Tests: billing-403 → retry with fallback → cache tier as 'free'.
 * Plus: preferred succeeds → tier is 'paid'.
 * Plus: no fallback (Veo) → throws BillingRequiredError.
 */

import { describe, it, expect, vi } from 'vitest';
import { withTierFallback, BillingRequiredError, isBillingGate } from '@/lib/tier-fallback';

// ── Helpers ──

function mockResponse(status: number, body: string, ok?: boolean): Response {
    return new Response(body, {
        status,
        statusText: ok ?? (status >= 200 && status < 300) ? 'OK' : 'Error',
    });
}

const BILLING_403_BODY = JSON.stringify({
    error: { message: 'Your project requires a billing account to access this model. Enable billing at console.cloud.google.com/billing.' },
});

const SUCCESS_BODY = 'data: {"candidates":[{"content":{"parts":[{"text":"Hello!"}]}}]}\n\ndata: [DONE]\n';

// ── Tests ──

describe('withTierFallback', () => {
    it('retries with fallback on billing-403 and reports free tier', async () => {
        const onTierDetected = vi.fn();
        let callCount = 0;

        const callFn = async (model: string): Promise<Response> => {
            callCount++;
            if (model === 'gemini-3.5-flash') {
                // Preferred model → billing gate
                return mockResponse(403, BILLING_403_BODY, false);
            }
            if (model === 'gemini-2.5-flash') {
                // Fallback model → success
                return mockResponse(200, SUCCESS_BODY, true);
            }
            throw new Error(`Unexpected model: ${model}`);
        };

        const result = await withTierFallback(callFn, {
            provider: 'google',
            preferredModel: 'gemini-3.5-flash',
            fallbackModel: 'gemini-2.5-flash',
            onTierDetected,
        });

        // Exactly 2 calls: preferred (failed) + fallback (succeeded)
        expect(callCount).toBe(2);
        // Used the fallback model
        expect(result.model).toBe('gemini-2.5-flash');
        // Tier detected as free
        expect(result.tier).toBe('free');
        expect(onTierDetected).toHaveBeenCalledWith('free');
        // Response is ok
        expect(result.response.ok).toBe(true);
    });

    it('returns paid tier when preferred model succeeds', async () => {
        const onTierDetected = vi.fn();

        const callFn = async (_model: string): Promise<Response> => {
            return mockResponse(200, SUCCESS_BODY, true);
        };

        const result = await withTierFallback(callFn, {
            provider: 'google',
            preferredModel: 'gemini-3.5-flash',
            fallbackModel: 'gemini-2.5-flash',
            onTierDetected,
        });

        expect(result.model).toBe('gemini-3.5-flash');
        expect(result.tier).toBe('paid');
        expect(onTierDetected).toHaveBeenCalledWith('paid');
    });

    it('throws BillingRequiredError when fallback is null (Veo)', async () => {
        const callFn = async (_model: string): Promise<Response> => {
            return mockResponse(403, BILLING_403_BODY, false);
        };

        await expect(
            withTierFallback(callFn, {
                provider: 'google',
                preferredModel: 'veo-3.1-generate-preview',
                fallbackModel: null,
            }),
        ).rejects.toThrow(BillingRequiredError);
    });

    it('surfaces original error when fallback also fails', async () => {
        const callFn = async (_model: string): Promise<Response> => {
            return mockResponse(403, BILLING_403_BODY, false);
        };

        const result = await withTierFallback(callFn, {
            provider: 'google',
            preferredModel: 'gemini-3.5-flash',
            fallbackModel: 'gemini-2.5-flash',
        });

        // Should return a failed response (the original error)
        expect(result.response.ok).toBe(false);
        expect(result.response.status).toBe(403);
    });
});

describe('isBillingGate', () => {
    it('detects billing keywords in 403 body', () => {
        expect(isBillingGate(403, 'Enable billing to access this model')).toBe(true);
        expect(isBillingGate(403, 'Requires a billing account')).toBe(true);
        expect(isBillingGate(403, 'Location is not supported without a billing account')).toBe(true);
        expect(isBillingGate(402, 'Billing is not enabled for this project')).toBe(true);
        // Marie's real error — confirmed in production 2026-06-28
        expect(isBillingGate(403, '{"error":{"code":403,"message":"Your project has been denied access. Please contact support.","status":"PERMISSION_DENIED"}}')).toBe(true);
    });

    it('rejects PERMISSION_DENIED and generic access errors (bug fix)', () => {
        expect(isBillingGate(403, 'PERMISSION_DENIED: API key is invalid')).toBe(false);
        expect(isBillingGate(403, 'Access denied for this surface')).toBe(false);
        expect(isBillingGate(403, 'API not enabled for this project')).toBe(false);
    });

    it('rejects non-billing 403s', () => {
        expect(isBillingGate(403, 'Invalid API key')).toBe(false);
        expect(isBillingGate(403, 'Rate limit exceeded')).toBe(false);
    });

    it('rejects non-403 statuses', () => {
        expect(isBillingGate(401, 'Enable billing')).toBe(false);
        expect(isBillingGate(500, 'Requires a billing account')).toBe(false);
    });
});
