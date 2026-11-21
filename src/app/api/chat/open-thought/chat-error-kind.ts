/* AD-R1 error kinds for the AD chat route. Its own file (not route.ts) because Next's build only allows
   route exports from a route file — see build-route-exports-lock.test.ts. */
import { AllProvidersFailedError, MissingKeyError } from '@/lib/studio-bridge';
import type { ErrorCategory } from '@/lib/studio-bridge';
import { isOutOfCredits } from '@/lib/assistant-director/ad-brain-down';

/**
 * AD-R1: what the route tells the AD about a failed generation call — the KIND of
 * failure (busy / rate-limited / network / server vs. a real error) plus whether
 * it is safe to retry, so a follow-up AD-side card can retry the safe ones with a
 * visible "The AI was busy, trying again" line. This route does NOT retry anything
 * itself — it only tells the truth about the kind.
 *
 * Reuses the bridge's OWN classification (`MappedError.category`/`retryable`, set by
 * each manifest's `errorMapper` and carried through `AllProvidersFailedError` by
 * routing.ts) — never a second, parallel classifier. `MissingKeyError` (no key at
 * all) is treated as `auth_failed`/not-retryable, matching "missing key" in the
 * house rule below. Anything else (a plain thrown Error, e.g. the preferredProvider
 * mismatch message) falls through to today's unchanged 500/not-retryable.
 */
export function classifyChatError(err: unknown): { status: number; category: ErrorCategory; retryable: boolean; retryAfterMs?: number } {
    let category: ErrorCategory | undefined;
    let retryable: boolean | undefined;
    let retryAfterMs: number | undefined;

    if (err instanceof AllProvidersFailedError) {
        category = err.category as ErrorCategory | undefined;
        retryable = err.retryable;
        retryAfterMs = err.retryAfterMs;
    } else if (err instanceof MissingKeyError) {
        category = 'auth_failed';
        retryable = false;
    }

    // House rule (card body, point 3): these categories are NEVER retryable, no
    // matter what a manifest's errorMapper said — content filtered, insufficient
    // credits, invalid request, and missing/bad key (auth_failed) are real errors,
    // not transient busy states.
    const NEVER_RETRYABLE: ErrorCategory[] = ['content_filtered', 'insufficient_credits', 'invalid_request', 'auth_failed', 'billing_required', 'payload_too_large'];
    // H-RUN-100: an empty account (any maker's words, e.g. OpenAI's 429 "You have no credits remaining") is never busy.
    if (isOutOfCredits(category, err instanceof Error ? err.message : String(err))) category = 'insufficient_credits';
    if (category && NEVER_RETRYABLE.includes(category)) retryable = false;

    switch (category) {
        case 'rate_limited':
            return { status: 429, category, retryable: retryable ?? true, retryAfterMs };
        case 'network':
        case 'timeout':
            return { status: 504, category, retryable: retryable ?? true, retryAfterMs };
        case 'model_unavailable':
            return { status: 503, category, retryable: retryable ?? true, retryAfterMs };
        case undefined:
            // Unclassified — today's behaviour, unchanged: a real error, not retryable.
            return { status: 500, category: 'unknown', retryable: false };
        default:
            // content_filtered / insufficient_credits / invalid_request / auth_failed /
            // billing_required / payload_too_large / unknown — today's status, never retryable.
            return { status: 500, category, retryable: false };
    }
}
