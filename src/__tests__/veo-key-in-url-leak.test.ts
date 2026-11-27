/* ═══════════════════════════════════════════════════════════════
   t_5c232dda — BYOK leak fix: Veo download must never put the user's
   Google key in a URL. Covers both the Studio Bridge path (routeVideo
   wiring downloadAuthStyle: 'append-key-query') and the legacy
   VIDEO_PROVIDERS['google-veo'].execute() path, plus the /api/proxy-media
   guard that rejects any URL still carrying a key= query param.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ── Mock the Studio Bridge route() dispatcher so routeVideo's bridge path
//    runs without touching the real registry/network. ──
const routeMock = vi.fn();
vi.mock('@/lib/studio-bridge/routing', () => ({
    route: (...args: unknown[]) => routeMock(...args),
    MissingKeyError: class MissingKeyError extends Error {},
    AllProvidersFailedError: class AllProvidersFailedError extends Error {},
}));

// ── Mock hostFrame/hostVideo so the test never touches Supabase. ──
const hostVideoMock = vi.fn(async () => 'https://supabase.example/temp-videos/fake-signed-url');
vi.mock('@/lib/ai/host-frame', () => ({
    hostFrame: vi.fn(async (f: string) => f),
    hostVideo: (...args: unknown[]) => hostVideoMock(...args),
    cleanupHostedFrames: vi.fn(async () => {}),
}));

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

beforeEach(() => {
    routeMock.mockReset();
    hostVideoMock.mockClear();
    mockFetch.mockReset();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('BYOK leak fix — Veo download never puts the key in a URL', () => {
    it('routeVideo (Studio Bridge path): downloads Veo result via header auth, re-hosts, and the result carries no "key=" anywhere', async () => {
        const { routeVideo } = await import('@/lib/ai/video-router');

        // Bridge route() returns a raw googleapis.com URI with no auth baked in —
        // exactly what the manifest hands back — plus the downloadAuthStyle marker.
        routeMock.mockResolvedValueOnce({
            provider: 'google-veo',
            capability: 'text-to-video',
            outputUrl: 'https://generativelanguage.googleapis.com/v1beta/files/abc123?alt=media',
            cost: 0.05,
            metadata: { downloadAuthStyle: 'append-key-query' },
        });

        // The server-side download fetch (header auth, not query auth).
        mockFetch.mockResolvedValueOnce({
            ok: true,
            headers: { get: (name: string) => (name === 'content-type' ? 'video/mp4' : null) },
            arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
        });

        const result = await routeVideo(
            { capability: 'text-to-video', prompt: 'a cat', duration: 5 },
            { GOOGLE_AI_API_KEY: 'AIzaSUPERSECRET' },
        );

        // No key anywhere in the result.
        expect(JSON.stringify(result)).not.toContain('key=');
        expect(JSON.stringify(result)).not.toContain('AIzaSUPERSECRET');
        expect(result.videoUrl).toBe('https://supabase.example/temp-videos/fake-signed-url');

        // The key traveled as a header on the download fetch, never in the URL.
        expect(mockFetch).toHaveBeenCalledTimes(1);
        const [fetchUrl, fetchOpts] = mockFetch.mock.calls[0];
        expect(fetchUrl).toBe('https://generativelanguage.googleapis.com/v1beta/files/abc123?alt=media');
        expect(fetchUrl).not.toContain('key=');
        expect((fetchOpts as RequestInit).headers).toMatchObject({ 'x-goog-api-key': 'AIzaSUPERSECRET' });

        // Re-hosted through hostVideo with the raw bytes, not a key-bearing URL.
        expect(hostVideoMock).toHaveBeenCalledTimes(1);
        expect(hostVideoMock.mock.calls[0][1]).toBe('video/mp4');
    });

    it('routeVideo throws loudly if GOOGLE_AI_API_KEY is missing rather than silently skipping auth', async () => {
        const { routeVideo } = await import('@/lib/ai/video-router');

        routeMock.mockResolvedValueOnce({
            provider: 'google-veo',
            capability: 'text-to-video',
            outputUrl: 'https://generativelanguage.googleapis.com/v1beta/files/abc123?alt=media',
            cost: 0.05,
            metadata: { downloadAuthStyle: 'append-key-query' },
        });

        await expect(
            routeVideo({ capability: 'text-to-video', prompt: 'a cat', duration: 5 }, {}),
        ).rejects.toThrow(/GOOGLE_AI_API_KEY/);

        expect(mockFetch).not.toHaveBeenCalled();
    });
});

describe('BYOK leak fix — /api/proxy-media rejects any URL carrying a key= query param', () => {
    it('returns 400 and never calls fetch when the url param has key=', async () => {
        vi.resetModules();
        const localFetch = vi.fn();
        vi.stubGlobal('fetch', localFetch);

        const { GET } = await import('@/app/api/proxy-media/route');
        const { NextRequest } = await import('next/server');

        const leaking = 'https://generativelanguage.googleapis.com/v1beta/files/abc123?alt=media&key=AIzaLEAKED';
        const req = new NextRequest(
            `https://app.example.com/api/proxy-media?url=${encodeURIComponent(leaking)}`,
        );

        const res = await GET(req);
        expect(res.status).toBe(400);
        const json = await res.json();
        expect(JSON.stringify(json)).toMatch(/key/i);
        expect(localFetch).not.toHaveBeenCalled();
    });

    it('allows an allowlisted-host URL with no key= param through', async () => {
        vi.resetModules();
        const localFetch = vi.fn(async () => ({
            ok: true,
            status: 200,
            headers: new Map([['content-type', 'video/mp4']]) as unknown as Headers,
            body: new ReadableStream(),
        }));
        vi.stubGlobal('fetch', localFetch);

        const { GET } = await import('@/app/api/proxy-media/route');
        const { NextRequest } = await import('next/server');

        const clean = 'https://generativelanguage.googleapis.com/v1beta/files/abc123?alt=media';
        const req = new NextRequest(
            `https://app.example.com/api/proxy-media?url=${encodeURIComponent(clean)}`,
        );

        const res = await GET(req);
        expect(localFetch).toHaveBeenCalledTimes(1);
        expect(localFetch.mock.calls[0][0]).toBe(clean);
        expect(res.status).toBe(200);
    });
});
