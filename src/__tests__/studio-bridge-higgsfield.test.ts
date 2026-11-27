/* ═══════════════════════════════════════════════════════════════
   t_ac988d43 — Higgsfield provider manifest.

   Pins the facts verified against docs.higgsfield.ai (2026-10-24):
     • ONE pasted key, always sent as `Authorization: Key <value>` (the value
       may or may not contain ':' — KEY_ID:SECRET — and the header is the same);
     • exactly 3 models: Genjutsu motion transfer (video-to-video),
       Cinema Studio 4.0 (video), Soul 2 (text→image);
     • async submit → poll(status_url) → terminal (completed/failed/nsfw/canceled);
       Soul 2 → images[].url; the video models → video.url (HTTPS CDN → cdnUrl);
     • 401/403 map LOUDLY (auth_failed / insufficient_credits) — never silent.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { higgsfieldManifest } from '@/lib/studio-bridge/manifests/higgsfield';
import { getProviderById, PROVIDERS } from '@/lib/studio-bridge/registry';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

afterEach(() => vi.restoreAllMocks());

describe('higgsfield manifest — registry + identity', () => {
    it('is registered as a real (not coming-soon) provider', () => {
        const m = getProviderById('higgsfield');
        expect(m, 'higgsfield must be in the registry').toBeTruthy();
        expect(m!.comingSoon).toBeFalsy();
        expect(PROVIDERS.filter(p => p.id === 'higgsfield')).toHaveLength(1);
    });

    it('is still wireVerified:false until a live run on the user key', () => {
        expect(higgsfieldManifest.wireVerified).toBe(false);
    });

    it('declares exactly the 3 official models', () => {
        expect(higgsfieldManifest.models.map(m => m.id).sort()).toEqual([
            'higgsfield-ai/soul/v2/standard',
            'higgsfield/cinema-studio/4.0',
            'higgsfield/genjutsu/motion-transfer/v1.0',
        ]);
        const names = higgsfieldManifest.models.map(m => m.name);
        expect(names).toContain('Higgsfield Genjutsu');
        expect(names).toContain('Higgsfield Cinema Studio 4.0');
        expect(names).toContain('Higgsfield Soul 2.0');
    });

    it('has an async lifecycle (submit → poll → cancel)', () => {
        expect(higgsfieldManifest.asyncLifecycle).toBeTruthy();
        expect(typeof higgsfieldManifest.asyncLifecycle!.submit).toBe('function');
        expect(typeof higgsfieldManifest.asyncLifecycle!.poll).toBe('function');
        expect(typeof higgsfieldManifest.asyncLifecycle!.cancel).toBe('function');
    });
});

describe('higgsfield — auth header (ONE pasted key)', () => {
    it('injects `Authorization: Key <value>` for a plain key', () => {
        const out = higgsfieldManifest.auth.injectAuth('https://api.higgsfield.ai/x', {}, 'abcdef12345678');
        expect(out.headers['Authorization']).toBe('Key abcdef12345678');
    });

    it('injects the same header, as-is, for a KEY_ID:SECRET value', () => {
        const out = higgsfieldManifest.auth.injectAuth('https://api.higgsfield.ai/x', {}, 'id-123:secret-456');
        expect(out.headers['Authorization']).toBe('Key id-123:secret-456');
    });

    it('never sends the key anywhere but the Authorization header', () => {
        const out = higgsfieldManifest.auth.injectAuth('https://api.higgsfield.ai/x?q=1', {}, 'topsecret');
        expect(out.url).not.toContain('topsecret');
        expect(JSON.stringify(out.headers)).not.toContain('http');
    });
});

describe('higgsfield — request transformer', () => {
    it('Genjutsu (video-to-video): builds video_url + image_urls, marks the endpoint', () => {
        const req = {
            type: 'video', capability: 'video-to-video', prompt: 'transfer the dance',
            sourceVideo: 'https://example.com/input.mp4',
            providerOptions: { imageUrls: ['https://example.com/a.jpg', 'https://example.com/b.jpg'] },
        } as unknown as GenerationRequest;
        const t = higgsfieldManifest.requestTransformer(req);
        expect(t.url).toBe('https://api.higgsfield.ai/higgsfield/genjutsu/motion-transfer/v1.0');
        expect(t.body._endpoint).toBe('higgsfield/genjutsu/motion-transfer/v1.0');
        expect(t.body.video_url).toBe('https://example.com/input.mp4');
        expect(t.body.image_urls).toEqual(['https://example.com/a.jpg', 'https://example.com/b.jpg']);
        expect(t.body.prompt).toBe('transfer the dance');
    });

    it('Genjutsu: throws loudly when the source video or the refs are missing', () => {
        const noVideo = { type: 'video', capability: 'video-to-video', prompt: 'x', providerOptions: { imageUrls: ['a'] } } as unknown as GenerationRequest;
        expect(() => higgsfieldManifest.requestTransformer(noVideo)).toThrow(/source video/i);
        const noRefs = { type: 'video', capability: 'video-to-video', prompt: 'x', sourceVideo: 'https://e/v.mp4' } as unknown as GenerationRequest;
        expect(() => higgsfieldManifest.requestTransformer(noRefs)).toThrow(/reference images/i);
    });

    it('Cinema Studio 4.0 (text-to-video): builds prompt + duration, never "auto" enums', () => {
        const req = {
            type: 'video', capability: 'text-to-video', prompt: 'a noir alley', duration: 10,
            aspectRatio: '16:9', resolution: '720p',
            providerOptions: { era: 'auto', genre: 'noir' },
        } as unknown as GenerationRequest;
        const t = higgsfieldManifest.requestTransformer(req);
        expect(t.url).toBe('https://api.higgsfield.ai/higgsfield/cinema-studio/4.0');
        expect(t.body._endpoint).toBe('higgsfield/cinema-studio/4.0');
        expect(t.body.prompt).toBe('a noir alley');
        expect(t.body.duration).toBe(10);
        expect(t.body.genre).toBe('noir');
        expect(t.body.era, 'the literal "auto" must NOT be sent').toBeUndefined();
    });

    it('Cinema Studio 4.0: rejects a duration outside 4–30s loudly (no silent clamp)', () => {
        const req = { type: 'video', capability: 'text-to-video', prompt: 'x', duration: 45 } as unknown as GenerationRequest;
        expect(() => higgsfieldManifest.requestTransformer(req)).toThrow(/4–30s|4-30s/);
    });

    it('Soul 2 (text-to-image): builds prompt + aspect/resolution, marks the endpoint', () => {
        const req = {
            type: 'image', capability: 'text-to-image', prompt: 'editorial portrait',
            aspectRatio: '4:3', resolution: '1080p',
        } as unknown as GenerationRequest;
        const t = higgsfieldManifest.requestTransformer(req);
        expect(t.url).toBe('https://api.higgsfield.ai/higgsfield-ai/soul/v2/standard');
        expect(t.body._endpoint).toBe('higgsfield-ai/soul/v2/standard');
        expect(t.body.prompt).toBe('editorial portrait');
        expect(t.body.aspect_ratio).toBe('4:3');
        expect(t.body.resolution).toBe('1080p');
    });
});

describe('higgsfield — async lifecycle (submit → poll)', () => {
    it('submit posts to the marked endpoint and returns jobId/pollUrl from the accepted body', async () => {
        const fetchMock = vi.fn(async () => new Response(JSON.stringify({
            status: 'queued', request_id: 'REQ1',
            status_url: 'https://api.higgsfield.ai/requests/REQ1/status',
            cancel_url: 'https://api.higgsfield.ai/requests/REQ1/cancel',
        }), { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);

        const out = await higgsfieldManifest.asyncLifecycle!.submit(
            { video_url: 'https://e/v.mp4', image_urls: ['https://e/i.jpg'], _endpoint: 'higgsfield/genjutsu/motion-transfer/v1.0' },
            'test-key-12345',
        );
        expect(out.jobId).toBe('REQ1');
        expect(out.pollUrl).toBe('https://api.higgsfield.ai/requests/REQ1/status');

        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe('https://api.higgsfield.ai/higgsfield/genjutsu/motion-transfer/v1.0');
        expect((init.headers as Record<string, string>)['Authorization']).toBe('Key test-key-12345');
        expect(JSON.stringify(init.body)).not.toContain('_endpoint');
    });

    it('submit surfaces a 401 as a loud auth error (never silent)', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ detail: 'Invalid credentials' }), { status: 401 })));
        await expect(
            higgsfieldManifest.asyncLifecycle!.submit({ _endpoint: 'higgsfield/cinema-studio/4.0' }, 'bad'),
        ).rejects.toThrow(/API key/i);
    });

    it('poll: completed video → done with the body', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
            status: 'completed', request_id: 'REQ1', video: { url: 'https://cdn.example.com/out.mp4' },
        }), { status: 200 })));
        const out = await higgsfieldManifest.asyncLifecycle!.poll('https://api.higgsfield.ai/requests/REQ1/status', 'k');
        expect(out.done).toBe(true);
    });

    it('poll: in_progress → not done; failed/nsfw → throws loudly', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'in_progress' }), { status: 200 })));
        expect((await higgsfieldManifest.asyncLifecycle!.poll('u', 'k')).done).toBe(false);

        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'failed', error: 'Generation failed' }), { status: 200 })));
        await expect(higgsfieldManifest.asyncLifecycle!.poll('u', 'k')).rejects.toThrow(/failed/i);

        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'nsfw' }), { status: 200 })));
        await expect(higgsfieldManifest.asyncLifecycle!.poll('u', 'k')).rejects.toThrow(/moderation|refus/i);
    });

    it('poll: a 401 is fatal (thrown), a 5xx is a transient retry', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 401 })));
        await expect(higgsfieldManifest.asyncLifecycle!.poll('u', 'k')).rejects.toThrow(/API key|rejected/i);

        vi.stubGlobal('fetch', vi.fn(async () => new Response('boom', { status: 503 })));
        expect((await higgsfieldManifest.asyncLifecycle!.poll('u', 'k')).done).toBe(false);
    });
});

describe('higgsfield — response transformer + error mapping', () => {
    it('Soul 2 output: images[0].url becomes outputUrl + http cdnUrl', () => {
        const req = { type: 'image', capability: 'text-to-image', prompt: 'x' } as unknown as GenerationRequest;
        const res = higgsfieldManifest.responseTransformer(
            { status: 'completed', request_id: 'R', images: [{ url: 'https://cdn.example.com/a.png' }] },
            req,
        );
        expect(res.provider).toBe('higgsfield');
        expect(res.outputUrl).toBe('https://cdn.example.com/a.png');
        expect(res.cdnUrl).toBe('https://cdn.example.com/a.png');
    });

    it('video output: video.url becomes outputUrl + cdnUrl', () => {
        const req = { type: 'video', capability: 'text-to-video', prompt: 'x' } as unknown as GenerationRequest;
        const res = higgsfieldManifest.responseTransformer(
            { status: 'completed', request_id: 'R', video: { url: 'https://cdn.example.com/v.mp4' } },
            req,
        );
        expect(res.outputUrl).toBe('https://cdn.example.com/v.mp4');
        expect(res.cdnUrl).toBe('https://cdn.example.com/v.mp4');
    });

    it('a completed body with no media URL throws loudly', () => {
        const req = { type: 'video', capability: 'text-to-video', prompt: 'x' } as unknown as GenerationRequest;
        expect(() => higgsfieldManifest.responseTransformer({ status: 'completed', request_id: 'R' }, req)).toThrow(/no video URL/i);
    });

    it('errorMapper: 401 → auth_failed, 403 → insufficient_credits, 429 → rate_limited retryable', () => {
        expect(higgsfieldManifest.errorMapper(401, '{"detail":"Invalid credentials"}').category).toBe('auth_failed');
        expect(higgsfieldManifest.errorMapper(403, '{"detail":"Insufficient balance"}').category).toBe('insufficient_credits');
        const rl = higgsfieldManifest.errorMapper(429, 'account_queue_full');
        expect(rl.category).toBe('rate_limited');
        expect(rl.retryable).toBe(true);
        expect(higgsfieldManifest.errorMapper(422, '{"detail":"bad"}').category).toBe('invalid_request');
    });

    it('costEstimator: Soul 2 and Cinema Studio 4.0 both price from Higgsfield\'s published rates', () => {
        const soul = higgsfieldManifest.costEstimator({ type: 'image', capability: 'text-to-image', prompt: 'x' } as unknown as GenerationRequest);
        expect(soul.min).toBe(0.0057);
        const cinema = higgsfieldManifest.costEstimator({ type: 'video', capability: 'text-to-video', prompt: 'x', duration: 5, resolution: '480p' } as unknown as GenerationRequest);
        expect(cinema.min).toBeCloseTo(0.2057 * 5, 2);
        expect(cinema.unit).toMatch(/0\.0214 per 1,000 video tokens/);
    });
});
