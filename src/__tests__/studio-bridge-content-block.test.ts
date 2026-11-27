/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — fal content-check refusal (card AD-13).

   A fal content check refusing a shot must reach the user/AD as ONE plain
   sentence (+ kind:'content-blocked'), never the raw JSON body. These tests
   lock that contract on the shared helper, the manifest mappers, and the
   async route() path where the raw body actually surfaced.

   No network, no keys — pure string/shape work on the real fal body shape:
     HTTP 422 {"detail":[{"type":"content_policy_violation", …}]}
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
    parseFalContentBlock,
    contentBlockMessage,
    falContentBlockMapping,
    extractHttpFromMessage,
} from '@/lib/studio-bridge/fal-content-block';
import { FAL_FLUX3_MANIFEST } from '@/lib/studio-bridge/manifests/fal-flux3';
import { toFriendlyError } from '@/lib/studio-bridge/friendly-error';
import { AllProvidersFailedError } from '@/lib/studio-bridge/routing';

// The exact shape fal returned in the AD-13 report (model_moderated category).
const CONTENT_POLICY_BODY = JSON.stringify({
    detail: [
        {
            loc: ['body'],
            msg: 'Request blocked by content policy',
            type: 'content_policy_violation',
            categories: ['model_moderated'],
        },
    ],
});

const OTHER_422_BODY = JSON.stringify({
    detail: [{ loc: ['body', 'duration'], msg: 'not a valid duration', type: 'value_error' }],
});

describe('parseFalContentBlock — 422 + content_policy_violation only', () => {
    it('detects a 422 whose detail[].type is content_policy_violation', () => {
        const r = parseFalContentBlock(422, CONTENT_POLICY_BODY);
        expect(r.blocked).toBe(true);
        // The raw detail is preserved verbatim for the Bell detail line.
        expect(r.detail).toContain('content_policy_violation');
        expect(r.detail).toContain('model_moderated');
    });

    it('ignores a 422 that is NOT a content policy violation (old mapping stands)', () => {
        expect(parseFalContentBlock(422, OTHER_422_BODY).blocked).toBe(false);
    });

    it('ignores non-422 statuses even with a content-policy body', () => {
        expect(parseFalContentBlock(500, CONTENT_POLICY_BODY).blocked).toBe(false);
        expect(parseFalContentBlock(401, CONTENT_POLICY_BODY).blocked).toBe(false);
    });

    it('handles detail as a single object and as a bare non-JSON string', () => {
        expect(parseFalContentBlock(422, JSON.stringify({ detail: { type: 'content_policy_violation' } })).blocked).toBe(true);
        expect(parseFalContentBlock(422, 'content_policy_violation: nope').blocked).toBe(true);
        expect(parseFalContentBlock(422, undefined).blocked).toBe(false);
    });
});

describe('contentBlockMessage — the one plain sentence', () => {
    it('names the model, disclaims StoryTown, says nothing landed, offers the fix', () => {
        const msg = contentBlockMessage('Flux 3');
        expect(msg).toContain("Flux 3's content check blocked this shot");
        expect(msg).toContain("the maker's filter, not StoryTown");
        expect(msg).toContain('Nothing landed.');
        expect(msg).toContain('Try another model or change the pictures/words.');
        // Never the raw JSON.
        expect(msg).not.toContain('{');
    });
});

describe('falContentBlockMapping — the shared classifier', () => {
    it('returns a full mapping (category + kind + plain message + detail) on a refusal', () => {
        const m = falContentBlockMapping(422, CONTENT_POLICY_BODY, 'Flux 3');
        expect(m).not.toBeNull();
        expect(m!.category).toBe('content_filtered');
        expect(m!.kind).toBe('content-blocked');
        expect(m!.retryable).toBe(false);
        expect(m!.userMessage).toBe(contentBlockMessage('Flux 3'));
        expect(m!.detail).toContain('content_policy_violation');
    });

    it('returns null for every non-refusal so the caller keeps its own mapping', () => {
        expect(falContentBlockMapping(422, OTHER_422_BODY, 'Flux 3')).toBeNull();
        expect(falContentBlockMapping(401, undefined, 'Flux 3')).toBeNull();
    });
});

describe('manifest errorMapper — Flux 3 uses the shared helper', () => {
    it('a 422 content_policy_violation → plain message, category content_filtered, kind content-blocked', () => {
        const mapped = FAL_FLUX3_MANIFEST.errorMapper(422, CONTENT_POLICY_BODY);
        expect(mapped.category).toBe('content_filtered');
        expect(mapped.kind).toBe('content-blocked');
        expect(mapped.retryable).toBe(false);
        expect(mapped.userMessage).toMatch(/FLUX 3 Video's content check blocked this shot|Flux 3's content check blocked this shot/);
        expect(mapped.userMessage).not.toContain('{');
        expect(mapped.detail).toContain('content_policy_violation');
    });

    it('other 422s are unchanged (generic unknown with the raw body sliced in)', () => {
        const mapped = FAL_FLUX3_MANIFEST.errorMapper(422, OTHER_422_BODY);
        expect(mapped.category).toBe('unknown');
        expect(mapped.kind).toBeUndefined();
    });

    it('401 still maps to auth_failed (not misread as a content block)', () => {
        const mapped = FAL_FLUX3_MANIFEST.errorMapper(401, undefined);
        expect(mapped.category).toBe('auth_failed');
    });
});

describe('extractHttpFromMessage — async-path sniffer', () => {
    it('pulls status + body out of the exact message async fal manifests throw', () => {
        const msg = `Flux 3 result fetch failed: HTTP 422: ${CONTENT_POLICY_BODY} (url: https://queue.fal.run/x/response)`;
        const got = extractHttpFromMessage(msg);
        expect(got).not.toBeNull();
        expect(got!.status).toBe(422);
        expect(parseFalContentBlock(got!.status, got!.body).blocked).toBe(true);
        // The trailing "(url: …)" is stripped so the body parses as JSON.
        expect(() => JSON.parse(got!.body)).not.toThrow();
    });

    it('returns null when there is no HTTP status in the message', () => {
        expect(extractHttpFromMessage('Flux 3 returned no video URL.')).toBeNull();
    });
});

// ── End-to-end through the async route() path (the reported bug) ──
describe('route() async path — a content refusal reads plainly', () => {
    const mockFetch = vi.fn();
    vi.stubGlobal('fetch', mockFetch);

    beforeEach(() => { mockFetch.mockReset(); });
    afterEach(() => { vi.restoreAllMocks(); });

    // The result-fetch retry backs off 0s + 2s + 4s (3 attempts) before it gives
    // up, so this end-to-end test needs more than the 5s default.
    it('AllProvidersFailedError carries the plain message + kind + detail, not raw JSON', { timeout: 20000 }, async () => {
        // Drive the real fal-flux3 async lifecycle: submit OK → poll COMPLETED →
        // result fetch 422 content_policy_violation (the AD-13 report verbatim).
        mockFetch.mockImplementation(async (url: string, init?: { method?: string }) => {
            const u = String(url);
            if (u.endsWith('/keyframes-to-video') && init?.method === 'POST') {
                return new Response(JSON.stringify({ request_id: 'req-1', response_url: `${u}/requests/req-1/response` }), { status: 200 });
            }
            if (u.includes('/requests/req-1/status')) {
                return new Response(JSON.stringify({ status: 'COMPLETED', response_url: `${u.replace('/status', '/response')}` }), { status: 200 });
            }
            if (u.includes('/requests/req-1/response')) {
                return new Response(CONTENT_POLICY_BODY, { status: 422 });
            }
            return new Response('{}', { status: 200 });
        });

        const { route } = await import('@/lib/studio-bridge/routing');
        // KeyBag maps ENV VAR names → values (resolveKey reads manifest.auth.envVar = FAL_KEY).
        const keyBag = { FAL_KEY: 'fal-user-bag-key-1234567890' } as never;
        const req = {
            type: 'video',
            capability: 'keyframed-multi',
            prompt: 'a shot',
            keyframes: [{ image_url: 'https://x/a.png', frame_index: 0 }],
            duration: 5,
        } as never;

        let caught: unknown;
        try {
            await route(req, keyBag, { preferredProvider: 'fal-flux3' });
        } catch (e) {
            caught = e;
        }

        expect(caught).toBeInstanceOf(AllProvidersFailedError);
        const err = caught as AllProvidersFailedError;
        expect(err.kind).toBe('content-blocked');
        expect(err.detail).toContain('content_policy_violation');
        // The headline message must NOT be raw JSON.
        expect(err.errors[0]).toContain("FLUX 3 Video's content check blocked this shot");
        expect(err.errors[0]).not.toContain('{"detail"');

        // …and the plain-English mapper keeps that sentence, classified BLOCKED.
        const friendly = toFriendlyError(err, 'keyframed-multi');
        expect(friendly.code).toBe('BLOCKED');
        expect(friendly.friendly).toContain("FLUX 3 Video's content check blocked this shot");
    });
});
