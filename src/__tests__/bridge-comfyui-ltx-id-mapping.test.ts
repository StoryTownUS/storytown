/* ═══════════════════════════════════════════════════════════════
   t_8afdb630 — P0: "Make it" 502'd on the rented GPU because the app's
   model id ('comfyui-ltx') had no entry in video-router's
   LEGACY_TO_BRIDGE_ID, so routeVideo forwarded 'comfyui-ltx' straight
   into the Studio Bridge's preferredProvider — no provider by that
   name exists in the bridge registry (its id is 'comfyui'), so the
   bridge router threw "can't do text to video" instead of dispatching
   to the GPU. This pins the translation so it never regresses, and
   guards against a silent paid fallback.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ── Mock the Studio Bridge route() dispatcher so routeVideo's bridge path
//    runs without touching the real registry/network, and so we can assert
//    exactly which preferredProvider it was called with. ──
const routeMock = vi.fn();
vi.mock('@/lib/studio-bridge/routing', () => ({
    route: (...args: unknown[]) => routeMock(...args),
    MissingKeyError: class MissingKeyError extends Error {},
    AllProvidersFailedError: class AllProvidersFailedError extends Error {},
}));

vi.mock('@/lib/ai/host-frame', () => ({
    hostFrame: vi.fn(async (f: string) => f),
    hostVideo: vi.fn(async () => 'https://supabase.example/temp-videos/fake-signed-url'),
    cleanupHostedFrames: vi.fn(async () => {}),
}));

beforeEach(() => {
    routeMock.mockReset();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('routeVideo: LEGACY_TO_BRIDGE_ID maps the app\'s GPU id to the bridge manifest id', () => {
    it('preferredProvider "comfyui-ltx" + text-to-video resolves to bridge "comfyui", with no paid fallback', async () => {
        const { routeVideo, KEYFRAMED_BRIDGE_PROVIDERS } = await import('@/lib/ai/video-router');

        routeMock.mockResolvedValueOnce({
            provider: 'comfyui',
            capability: 'text-to-video',
            outputUrl: 'https://tailnet.example/view?filename=out.mp4',
            cost: 0,
        });

        const result = await routeVideo(
            { capability: 'text-to-video', prompt: 'a cat', duration: 5, preferredProvider: 'comfyui-ltx' },
            { COMFYUI_URL: 'http://localhost:8188' },
        );

        // route() was called exactly once, with the translated bridge id —
        // never the raw app id, and never left to fall through to AUTO
        // (which could silently pick a paid provider instead).
        expect(routeMock).toHaveBeenCalledTimes(1);
        const [, , routeOptions] = routeMock.mock.calls[0];
        expect(routeOptions).toEqual({ preferredProvider: 'comfyui' });

        // The result is attributed to the free local engine, not a paid one.
        expect(result.provider).toBe('comfyui');
        expect(result.cost).toBe(0);

        // t_beecafca: local LTX does NOT do first+last yet (the bridge manifest reads only the
        // first frame), so it is NOT in the keyframed list; the legacy path now throws loudly on
        // a last frame instead of dropping it. Re-add only when GPU-verified (renderdev).
        expect(KEYFRAMED_BRIDGE_PROVIDERS).not.toContain('comfyui-ltx');
    });

    it('preferredProvider "comfyui-ltx" + video-to-video (reimagine/union) also resolves to bridge "comfyui"', async () => {
        const { routeVideo } = await import('@/lib/ai/video-router');

        routeMock.mockResolvedValueOnce({
            provider: 'comfyui',
            capability: 'video-to-video',
            outputUrl: 'https://tailnet.example/view?filename=out.mp4',
            cost: 0,
        });

        await routeVideo(
            {
                capability: 'video-to-video',
                prompt: 'restyle this clip',
                duration: 5,
                preferredProvider: 'comfyui-ltx',
                drivingVideo: 'https://example.com/source.mp4',
            },
            { COMFYUI_URL: 'http://localhost:8188' },
        );

        expect(routeMock).toHaveBeenCalledTimes(1);
        const [, , routeOptions] = routeMock.mock.calls[0];
        expect(routeOptions).toEqual({ preferredProvider: 'comfyui' });
    });
});
