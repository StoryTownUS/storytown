/* ═══════════════════════════════════════════════════════════════
   t_22926c81 — Gemini Omni Flash (google-omni) manifest tests.

   NO network. The Interactions API returns the video as inline base64
   inside `steps[].content[]`; these tests drive the transformer with a
   fake interaction JSON and pin the wire shape, the inline-base64 output
   path, the loud failure paths, and the token-billed cost.

   Axon ruling (2026-10-22): async background create → GET poll; output
   base64 → bytes (putMediaToBin path); loud errors, no silent success;
   cost from response usage else $0.10/s pre-flight; paid tier only.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { googleOmniManifest } from '@/lib/studio-bridge/manifests/google-omni';
import type { GenerationRequest, VideoGenerationRequest } from '@/lib/studio-bridge/types';

const req = (over: Partial<VideoGenerationRequest> = {}): GenerationRequest => ({
    type: 'video',
    capability: 'text-to-video',
    prompt: 'a marble rolling fast on a chain-reaction track, continuous smooth shot',
    ...over,
} as GenerationRequest);

/** A fake completed interaction with one inline base64 video part in steps[]. */
const fakeInteraction = (b64 = 'AAAAIGZ0eXBpc29t') => ({
    id: 'int_123',
    object: 'interaction',
    status: 'completed',
    steps: [
        { type: 'reasoning', content: [{ type: 'text', text: 'planning' }] },
        {
            type: 'model_output',
            content: [
                { type: 'video', mime_type: 'video/mp4', data: b64 },
            ],
        },
    ],
    usage: { output_tokens: 5792 }, // 1 s of 720p per Google's own rate
});

describe('google-omni manifest — wire shape', () => {
    it('is the ONE live Google video manifest (id google-omni)', () => {
        expect(googleOmniManifest.id).toBe('google-omni');
        expect(googleOmniManifest.models[0].id).toBe('gemini-omni-1.2-flash');
        expect(googleOmniManifest.models[0].name).toBe('Gemini Omni 1.2 Flash');
    });

    it('builds an Interactions POST (NOT Veo :predictLongRunning)', () => {
        const out = googleOmniManifest.requestTransformer!(req()) as {
            url: string; method: string; body: Record<string, unknown>;
        };
        expect(out.url).toContain('/v1beta/interactions');
        expect(out.url).not.toContain('predictLongRunning');
        expect(out.method).toBe('POST');
        expect(out.body._model).toBe('gemini-omni-1.2-flash');
        const rf = out.body.response_format as Record<string, unknown>;
        expect(rf.type).toBe('video');
    });

    it('only carries a resolution the API documents (720p default)', () => {
        const out = googleOmniManifest.requestTransformer!(req()) as { body: { response_format: { resolution: string; aspect_ratio: string } } };
        expect(out.body.response_format.resolution).toBe('720p');
        expect(out.body.response_format.aspect_ratio).toBe('16:9');
    });

    it('maps 9:16 through, and anything else to 16:9 (API has no 1:1)', () => {
        const v = googleOmniManifest.requestTransformer!(req({ aspectRatio: '9:16' })) as { body: { response_format: { aspect_ratio: string } } };
        expect(v.body.response_format.aspect_ratio).toBe('9:16');
        const sq = googleOmniManifest.requestTransformer!(req({ aspectRatio: '1:1' })) as { body: { response_format: { aspect_ratio: string } } };
        expect(sq.body.response_format.aspect_ratio).toBe('16:9');
    });

    it('injects auth as x-goog-api-key (never in the URL) — BYOK', () => {
        const injected = googleOmniManifest.auth.injectAuth('https://x/y', { 'Content-Type': 'application/json' }, 'AIzaSECRET');
        expect(injected.headers['x-goog-api-key']).toBe('AIzaSECRET');
        expect(injected.url).not.toContain('AIzaSECRET');
    });
});

describe('google-omni manifest — inline base64 response (no network)', () => {
    it('extracts the video part from steps[] and exposes base64 (not a blob:)', () => {
        const out = googleOmniManifest.responseTransformer!(fakeInteraction('ZZZZ'), req());
        expect(out.provider).toBe('google-omni');
        expect(out.outputBase64).toBe('ZZZZ');
        expect(out.outputUrl).toBe('data:video/mp4;base64,ZZZZ');
        // house law: durable media never a blob:/createObjectURL as the saved value
        expect(out.outputUrl.startsWith('blob:')).toBe(false);
        expect(out.metadata?.responseMode).toBe('inline-base64');
        expect(out.metadata?.mimeType).toBe('video/mp4');
    });

    it('computes real cost from response usage (output tokens × $12/1M — Omni 1.2)', () => {
        const out = googleOmniManifest.responseTransformer!(fakeInteraction(), req());
        // 5,792 tokens × 12/1e6 = 0.069504 → 0.0695 (toFixed(4))
        expect(out.cost).toBeCloseTo(0.0695, 4);
    });

    it('records the TRUE length from usage (never the request wish)', () => {
        const out = googleOmniManifest.responseTransformer!(fakeInteraction(), req({ duration: 4 }));
        // 5,792 output tokens / 5,792 tokens-per-sec-720p = 1.0 s
        expect(out.metadata?.durationSec).toBe(1);
    });

    it('falls back to the $0.10/s pre-flight estimate when usage is absent', () => {
        const noUsage = { id: 'i', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', data: 'AAAA' }] }] };
        const out = googleOmniManifest.responseTransformer!(noUsage, req());
        expect(out.cost).toBeGreaterThan(0);
        expect(out.metadata?.durationSec).toBeUndefined();
    });
});

describe('google-omni manifest — loud failure paths', () => {
    it('throws when the interaction completed with no video part', () => {
        const none = { id: 'i', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: 'blocked' }] }] };
        expect(() => googleOmniManifest.responseTransformer!(none, req())).toThrow(/no video data/);
    });

    it('surfaces a refusal/error message rather than a silent green', () => {
        const refused = { id: 'i', status: 'failed', error: { message: 'safety: prohibited content' } };
        expect(() => googleOmniManifest.responseTransformer!(refused, req())).toThrow(/safety: prohibited content/);
    });

    it('maps a billing gate to a loud billing_required error (paid tier only, no free)', () => {
        const mapped = googleOmniManifest.errorMapper(403, 'billing account required');
        expect(mapped.category).toBe('billing_required');
        expect(mapped.userMessage).toMatch(/no free/i);
    });

    it('has an async background lifecycle (create → poll → cancel)', () => {
        const lc = googleOmniManifest.asyncLifecycle!;
        expect(typeof lc.submit).toBe('function');
        expect(typeof lc.poll).toBe('function');
        expect(typeof lc.cancel).toBe('function');
    });
});

describe('google-omni manifest — duration is NOT faked', () => {
    it('offers no invented duration menu (API has no duration param)', () => {
        expect(googleOmniManifest.videoControls?.durationsSec).toEqual(['auto']);
    });

    it('carries no durationSeconds in the request body', () => {
        const out = googleOmniManifest.requestTransformer!(req({ duration: 8 })) as { body: Record<string, unknown> };
        expect(out.body.durationSeconds).toBeUndefined();
    });
});
