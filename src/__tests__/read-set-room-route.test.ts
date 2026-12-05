/* t_6e5c9cf8 /api/read-set-room: two pictures + the measured room → the room reader's checked answer.
   The bridge is mocked — no paid call. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import ROSIES from './fixtures/read-room-rosies.json';

const routeSpy = vi.fn();
// ai-switch-offer: the route goes through the ONE switch (credit-switch.ts), which needs the real AllProvidersFailedError.
vi.mock('@/lib/studio-bridge', async (orig) => ({ ...(await orig<typeof import('@/lib/studio-bridge')>()), route: (...a: unknown[]) => routeSpy(...a) }));
vi.mock('@/lib/studio-bridge/registry', async (orig) => ({
    ...(await orig<typeof import('@/lib/studio-bridge/registry')>()),
    getVerifiedProvidersForCapability: (cap: string, keys: Record<string, string>) =>
        cap !== 'llm-vision' ? [] : [...(keys.OPENAI_API_KEY ? [{ id: 'openai-llm' }] : []), ...(keys.GOOGLE_AI_API_KEY ? [{ id: 'google-llm' }] : [])],
}));

const PIC = 'data:image/jpeg;base64,AAAA';
const ROOM = { w: 7.7, d: 20.2, camX: 3, camY: 15.2 };
const req = (body: unknown) => ({ json: async () => body }) as never;
const post = async (body: unknown) => {
    const { POST } = await import('@/app/api/read-set-room/route');
    const res = (await POST(req(body))) as Response;
    return { status: res.status, j: await res.json() };
};

describe('/api/read-set-room', () => {
    beforeEach(() => {
        // The env this test was written in (no Supabase): the usage recorder then skips, and the fake request has no
        // cookies to read. vitest.config.ts sets placeholder Supabase vars for everything else (the live-SaaS world).
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
        routeSpy.mockReset();
        routeSpy.mockResolvedValue({ provider: 'google-llm', cost: 0.05, metadata: { text: '```json\n' + JSON.stringify(ROSIES) + '\n```' } });
    });

    it('sends the prompt with the room\'s numbers + both pictures through llm-vision; Google first; BYOK only', async () => {
        const { status, j } = await post({ panorama: PIC, heightMap: PIC, room: ROOM, llmKeys: { openaiKey: 'o', googleKey: 'g' } });
        expect(status).toBe(200);
        expect(j.answer.pieces).toHaveLength(33);
        expect(j.answer.openings).toHaveLength(8);
        const [llmReq, keyBag, opts] = routeSpy.mock.calls[0];
        expect(llmReq.capability).toBe('llm-vision');
        expect(llmReq.jsonMode).toBe(true);
        const parts = llmReq.messages[0].content as Array<{ type: string; text?: string }>;
        expect(parts.filter((p) => p.type === 'image_url')).toHaveLength(2);
        expect(parts[0].text).toContain('The blue dot is the panorama camera at x=3, y=15.2');
        expect(keyBag).toEqual({ OPENAI_API_KEY: 'o', GOOGLE_AI_API_KEY: 'g' });
        expect(opts).toEqual({ preferredProvider: 'google-llm' });
    });

    it('missing pictures / room / keys → 400 with plain words, no call', async () => {
        expect((await post({ heightMap: PIC, room: ROOM, llmKeys: { googleKey: 'g' } })).j.error).toMatch(/panorama/);
        expect((await post({ panorama: PIC, room: ROOM, llmKeys: { googleKey: 'g' } })).j.error).toMatch(/height map/);
        const noRoom = await post({ panorama: PIC, heightMap: PIC, room: { w: 5 }, llmKeys: { googleKey: 'g' } });
        expect(noRoom.status).toBe(400);
        expect(noRoom.j.error).toMatch(/measured room/);
        const noKey = await post({ panorama: PIC, heightMap: PIC, room: ROOM, llmKeys: {} });
        expect(noKey.status).toBe(400);
        expect(noKey.j.error).toMatch(/key/);
        expect(routeSpy).not.toHaveBeenCalled();
    });

    it('a reply that is not JSON, or has no walls → 502 with plain words', async () => {
        routeSpy.mockResolvedValueOnce({ provider: 'google-llm', metadata: { text: 'I see a diner!' } });
        const a = await post({ panorama: PIC, heightMap: PIC, room: ROOM, llmKeys: { googleKey: 'g' } });
        expect(a.status).toBe(500);
        expect(a.j.error).toMatch(/not JSON/);
        routeSpy.mockResolvedValueOnce({ provider: 'google-llm', metadata: { text: '{"pieces":[],"openings":[]}' } });
        const b = await post({ panorama: PIC, heightMap: PIC, room: ROOM, llmKeys: { googleKey: 'g' } });
        expect(b.status).toBe(500);
        expect(b.j.error).toMatch(/no walls/);
    });

    it('the reader failing → 502 that says so', async () => {
        routeSpy.mockRejectedValueOnce(new Error('quota exceeded'));
        const r = await post({ panorama: PIC, heightMap: PIC, room: ROOM, llmKeys: { googleKey: 'g' } });
        expect(r.status).toBe(500);
        expect(r.j.error).toBe('The room reader didn\'t answer: quota exceeded');
    });

    it('names no provider address, no model id, never reads env', () => {
        const src = readFileSync('src/app/api/read-set-room/route.ts', 'utf8');
        expect(src).not.toMatch(/api\.openai\.com|api\.anthropic\.com|generativelanguage\.googleapis/);
        expect(src).not.toMatch(/['"](gpt-|claude-|gemini-)/);
        expect(src).not.toMatch(/process\.env/);
    });
});
