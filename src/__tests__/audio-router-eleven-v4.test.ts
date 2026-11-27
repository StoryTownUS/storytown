/* BRIDGE-E2 (t_6cf8e7fe) — Eleven v4 (via fal) must be reachable through routeVoice,
   never only through a manifest no router entry points at (bot-team rule: every
   router the model serves needs an entry). Covers:
     (a) an explicit Eleven v4 pick calls the v4 endpoint (through its manifest,
         via executeManifest — mocked fetch, no real fal call)
     (b) cost = 0.08 x chars/1000 (the ONE audio-pricing.ts table)
     (c) with no pick, a fal key still gets v3 (the default is unchanged)
     (d) a v4 failure is a loud error naming Eleven v4, never a silent fall to v3
*/
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { routeVoice } from '@/lib/ai/audio-router';

const FAL_KEY_BAG = { FAL_KEY: 'fal-test-key' };

function fakeQueueResponses(opts: { submitStatus?: number; audioUrl?: string; failStatus?: boolean }) {
    const { submitStatus = 200, audioUrl = 'https://cdn.fal/eleven-v4-result.mp3', failStatus = false } = opts;
    return vi.fn(async (url: string) => {
        const u = String(url);
        if (u.includes('/requests/') && u.includes('/status')) {
            return new Response(JSON.stringify({ status: failStatus ? 'FAILED' : 'COMPLETED', error: failStatus ? 'maker refused' : undefined }), { status: 200 });
        }
        if (u.includes('/requests/')) {
            // the result fetch
            return new Response(JSON.stringify({ audio: { url: audioUrl, file_size: 4096 } }), { status: 200 });
        }
        // submit
        return new Response(JSON.stringify({ request_id: 'req-v4-1', status_url: 'https://queue.fal.run/fal-ai/elevenlabs/tts/eleven-v4/requests/req-v4-1/status', response_url: 'https://queue.fal.run/fal-ai/elevenlabs/tts/eleven-v4/requests/req-v4-1' }), { status: submitStatus });
    });
}

describe('routeVoice — Eleven v4 (via fal), BRIDGE-E2', () => {
    const originalFetch = global.fetch;
    beforeEach(() => { vi.restoreAllMocks(); });
    afterEach(() => { global.fetch = originalFetch; });

    it('(a) an explicit Eleven v4 pick calls the v4 endpoint through its manifest', async () => {
        const calls: string[] = [];
        global.fetch = vi.fn(async (url: string, init?: RequestInit) => {
            calls.push(String(url));
            return fakeQueueResponses({})(url);
        }) as unknown as typeof fetch;

        const result = await routeVoice(
            { capability: 'text-to-speech', text: 'Hello from Eleven v4', preferredProvider: 'fal-elevenlabs-v4' },
            FAL_KEY_BAG,
        );

        expect(calls.some((c) => c.includes('fal-ai/elevenlabs/tts/eleven-v4'))).toBe(true);
        expect(result.provider).toBe('Eleven v4 voice · fal');
        expect(result.cellId).toBe('fal-elevenlabs-v4|fal-ai/elevenlabs/tts/eleven-v4');
        expect(result.audioUrl).toBe('https://cdn.fal/eleven-v4-result.mp3');
    });

    it('(b) cost = 0.08 x chars/1000, the ONE audio-pricing.ts table', async () => {
        global.fetch = fakeQueueResponses({}) as unknown as typeof fetch;
        const text = 'a'.repeat(2000);
        const result = await routeVoice(
            { capability: 'text-to-speech', text, preferredProvider: 'fal-elevenlabs-v4' },
            FAL_KEY_BAG,
        );
        expect(result.cost).not.toBeNull();
        expect(result.cost).toBeCloseTo((text.length / 1000) * 0.08, 6);
    });

    it('(c) with no pick, a fal-only key still gets v3 (default unchanged)', async () => {
        global.fetch = vi.fn(async (url: string) => {
            const u = String(url);
            // v3's submit endpoint is fal-ai/elevenlabs/tts/eleven-v3; its own router code then
            // polls status/result under the shorter base fal-ai/elevenlabs/requests/<id> — so
            // the ONLY thing this mock must forbid is ever touching the v4 endpoint.
            if (u.includes('eleven-v4')) {
                throw new Error(`unexpected fetch to ${u} — v4/studio-bridge must not run when no pick is given and v3 is available`);
            }
            if (u.includes('/requests/') && u.includes('/status')) return new Response(JSON.stringify({ status: 'COMPLETED' }), { status: 200 });
            if (u.includes('/requests/')) return new Response(JSON.stringify({ audio: { url: 'https://cdn.fal/v3-result.mp3' } }), { status: 200 });
            return new Response(JSON.stringify({ request_id: 'req-v3-1' }), { status: 200 });
        }) as unknown as typeof fetch;

        const result = await routeVoice({ capability: 'text-to-speech', text: 'No pick here' }, FAL_KEY_BAG);
        // Eleven v3 on fal is proven (step 7) so the Bridge picks it by priority — still v3, never v4.
        expect(result.cellId).toBe('fal-elevenlabs-tts|fal-ai/elevenlabs/tts/eleven-v3');
    });

    it('(d) a v4 failure is a loud error naming Eleven v4, never a silent fall to v3', async () => {
        global.fetch = fakeQueueResponses({ failStatus: true }) as unknown as typeof fetch;
        await expect(
            routeVoice({ capability: 'text-to-speech', text: 'This will fail', preferredProvider: 'fal-elevenlabs-v4' }, FAL_KEY_BAG),
        ).rejects.toThrow(/Eleven V4|Eleven v4/);
    });
});
