/* AD-R1 — the AD chat route (api/chat/open-thought) must say WHAT KIND of
   failure happened (busy / rate-limited / network / server vs. a real error),
   not just collapse everything to { error, status: 500 }.

   classifyChatError() is the pure function the route's bottom catch calls;
   testing it directly avoids spinning up the Next.js request/route machinery
   (no network, no provider keys — exactly what the CHECK gate requires). */

import { describe, it, expect } from 'vitest';
import { classifyChatError } from '@/app/api/chat/open-thought/chat-error-kind';
import { AllProvidersFailedError, MissingKeyError } from '@/lib/studio-bridge';

describe('classifyChatError (AD-R1)', () => {
    it('maps a 429 rate-limited failure to HTTP 429, retryable', () => {
        const err = new AllProvidersFailedError('llm', ['openai: 429 Too Many Requests'], {
            category: 'rate_limited',
            retryable: true,
            retryAfterMs: 2000,
        });
        const result = classifyChatError(err);
        expect(result.status).toBe(429);
        expect(result.category).toBe('rate_limited');
        expect(result.retryable).toBe(true);
        expect(result.retryAfterMs).toBe(2000);
    });

    it('maps a 529 "overloaded" (model_unavailable) failure to HTTP 503, retryable', () => {
        const err = new AllProvidersFailedError('llm', ['anthropic: 529 overloaded_error'], {
            category: 'model_unavailable',
            retryable: true,
        });
        const result = classifyChatError(err);
        expect(result.status).toBe(503);
        expect(result.category).toBe('model_unavailable');
        expect(result.retryable).toBe(true);
    });

    it('maps a network-level failure (never reached an HTTP response) to HTTP 504, retryable', () => {
        const err = new AllProvidersFailedError('llm', ['openai: fetch failed'], {
            category: 'network',
            retryable: true,
        });
        const result = classifyChatError(err);
        expect(result.status).toBe(504);
        expect(result.category).toBe('network');
        expect(result.retryable).toBe(true);
    });

    it('maps a timeout/abort failure to HTTP 504, retryable', () => {
        const err = new AllProvidersFailedError('llm', ['openai: aborted'], {
            category: 'timeout',
            retryable: true,
        });
        const result = classifyChatError(err);
        expect(result.status).toBe(504);
        expect(result.category).toBe('timeout');
        expect(result.retryable).toBe(true);
    });

    it('forces retryable=false for a content-filtered refusal even if a manifest said otherwise', () => {
        const err = new AllProvidersFailedError('llm', ['fal: content policy violation'], {
            kind: 'content-blocked',
            category: 'content_filtered',
            retryable: true, // a buggy/future manifest might get this wrong
        });
        const result = classifyChatError(err);
        expect(result.status).toBe(500);
        expect(result.category).toBe('content_filtered');
        expect(result.retryable).toBe(false);
    });

    it('maps a missing-key error to HTTP 500, auth_failed, not retryable', () => {
        const err = new MissingKeyError('llm', ['OPENAI_API_KEY']);
        const result = classifyChatError(err);
        expect(result.status).toBe(500);
        expect(result.category).toBe('auth_failed');
        expect(result.retryable).toBe(false);
    });

    it('a bad-key (auth_failed) AllProvidersFailedError is HTTP 500, not retryable', () => {
        const err = new AllProvidersFailedError('llm', ['openai: 401 invalid api key'], {
            category: 'auth_failed',
            retryable: false,
        });
        const result = classifyChatError(err);
        expect(result.status).toBe(500);
        expect(result.category).toBe('auth_failed');
        expect(result.retryable).toBe(false);
    });

    it('insufficient-credits and invalid-request categories are never retryable', () => {
        const credits = classifyChatError(new AllProvidersFailedError('llm', ['x'], { category: 'insufficient_credits' }));
        expect(credits.retryable).toBe(false);
        expect(credits.status).toBe(500);

        const invalid = classifyChatError(new AllProvidersFailedError('llm', ['x'], { category: 'invalid_request' }));
        expect(invalid.retryable).toBe(false);
        expect(invalid.status).toBe(500);
    });

    it('an unclassified plain Error falls back to today\'s unchanged 500/not-retryable', () => {
        const result = classifyChatError(new Error('boom'));
        expect(result.status).toBe(500);
        expect(result.category).toBe('unknown');
        expect(result.retryable).toBe(false);
    });

    it('omits retryAfterMs entirely when the provider sent none', () => {
        const err = new AllProvidersFailedError('llm', ['openai: 429'], { category: 'rate_limited', retryable: true });
        const result = classifyChatError(err);
        expect(result.retryAfterMs).toBeUndefined();
    });
});
