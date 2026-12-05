/* The continuity check goes THROUGH THE STUDIO BRIDGE (the owner, 2026-10-15):
   it declares the job (llm-vision, task continuity-eye) and hands pictures over in one
   shape; the bridge picks the provider. No provider URLs or model ids in the feature. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';

const routeSpy = vi.fn();
// ai-switch-offer: the route goes through the ONE switch (credit-switch.ts), which needs the real AllProvidersFailedError.
vi.mock('@/lib/studio-bridge', async (orig) => ({ ...(await orig<typeof import('@/lib/studio-bridge')>()), route: (...a: unknown[]) => routeSpy(...a) }));
vi.mock('@/lib/studio-bridge/registry', async (orig) => ({
    ...(await orig<typeof import('@/lib/studio-bridge/registry')>()),
    getVerifiedProvidersForCapability: (cap: string, keys: Record<string, string>) =>
        cap === 'llm-vision' ? [...(keys.OPENAI_API_KEY ? [{ id: 'openai-llm' }] : []), ...(keys.GOOGLE_AI_API_KEY ? [{ id: 'google-llm' }] : [])] : [],
    getProviderById: (id: string) => ({ organization: id === 'openai-llm' ? 'OpenAI' : 'Google', auth: { envVar: id === 'openai-llm' ? 'OPENAI_API_KEY' : 'GOOGLE_AI_API_KEY' } }),
}));
const usage = vi.fn();
vi.mock('@/lib/usage-recorder', () => ({ recordTextUsage: (...a: unknown[]) => usage(...a) }));

const PIC = 'data:image/jpeg;base64,AAAA';
const req = (body: unknown) => ({ json: async () => body }) as never;

describe('/api/continuity-check rides the Studio Bridge', () => {
    beforeEach(() => {
        usage.mockReset();
        routeSpy.mockReset();
        routeSpy.mockResolvedValue({ provider: 'google-llm', cost: 0.01, metadata: { text: '{"issues":[{"cards":["Café","Croissant"],"what":"Marble vs wood.","fix":"Redo the croissant on marble."}]}' } });
    });

    it('declares llm-vision + the flagship continuity task, sends the pictures as parts, and parses issues', async () => {
        const { POST } = await import('@/app/api/continuity-check/route');
        const res = await POST(req({ mode: 'bible', pictures: [{ label: 'Café', dataUrl: PIC }, { label: 'Croissant', dataUrl: PIC }], llmKeys: { googleKey: 'g-key' } }));
        const j = await (res as Response).json();
        expect(j.issues[0].what).toBe('Marble vs wood.');
        const [llmReq, keyBag, opts] = routeSpy.mock.calls[0];
        expect(llmReq.capability).toBe('llm-vision');
        expect(llmReq.jsonMode).toBe(true);
        const parts = llmReq.messages[0].content as Array<{ type: string }>;
        expect(parts.filter((p) => p.type === 'image_url')).toHaveLength(2);
        expect(keyBag).toEqual({ GOOGLE_AI_API_KEY: 'g-key' });   // BYOK: only the user's key
        expect(opts).toEqual({ preferredProvider: 'google-llm' });
    }, 30_000); // first load of the real Studio Bridge package (the switch's errors)

    it('with no key that can see pictures, says so plainly (no call)', async () => {
        const { POST } = await import('@/app/api/continuity-check/route');
        const res = await POST(req({ mode: 'bible', pictures: [{ label: 'a', dataUrl: PIC }, { label: 'b', dataUrl: PIC }], llmKeys: {} }));
        expect((res as Response).status).toBe(400);
        expect(routeSpy).not.toHaveBeenCalled();
    });

    it('H-RUN-107: an empty OpenAI account moves to the next key that can see (the brain\'s Auto fallback), says so, and both tries are Usage rows', async () => {
        routeSpy.mockReset();
        routeSpy.mockRejectedValueOnce(Object.assign(new Error('openai-llm 429 You have no credits remaining'), { category: 'insufficient_credits' }));
        routeSpy.mockResolvedValueOnce({ provider: 'google-llm', cost: 0.01, metadata: { text: '{"issues":[]}' } });
        const { POST } = await import('@/app/api/continuity-check/route');
        const res = await POST(req({ mode: 'bible', pictures: [{ label: 'a', dataUrl: PIC }, { label: 'b', dataUrl: PIC }], llmKeys: { openaiKey: 'k', googleKey: 'g' } }));
        const j = await (res as Response).json();
        expect(routeSpy.mock.calls.map((c) => c[2].preferredProvider)).toEqual(['openai-llm', 'google-llm']);
        expect(j.switched).toMatch(/^OpenAI is out of credits — using Gemini/); // the ONE switch's line (ai-switch-offer)
        expect(usage.mock.calls.map((c) => [c[1].provider, c[1].success])).toEqual([['openai-llm', false], ['google-llm', true]]);
    });

    it('H-RUN-107: every key out of credits → one plain "no key can run it" answer (noKey), nothing else tried', async () => {
        routeSpy.mockReset();
        routeSpy.mockRejectedValue(new Error('429 You have no credits remaining'));
        const { POST } = await import('@/app/api/continuity-check/route');
        const res = await POST(req({ mode: 'bible', pictures: [{ label: 'a', dataUrl: PIC }, { label: 'b', dataUrl: PIC }], llmKeys: { openaiKey: 'k' } }));
        const j = await (res as Response).json();
        expect(j.noKey).toBe(true);
        expect(j.error).toMatch(/OpenAI says your credits ran out, and none of your other keys can look at pictures\. Add a key in Settings/);
    });

    it('the AD says it once: a second automatic check with no key stays quiet (autoLine), and says "Story Bible"', async () => {
        const { askContinuityEye, autoLine } = await import('@/lib/assistant-director/ad-continuity');
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'no key', noKey: true }), { status: 400 })));
        vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({}) }));
        const a = await askContinuityEye('card', [{ label: 'x', dataUrl: PIC }], 'c');
        const b = await askContinuityEye('card', [{ label: 'x', dataUrl: PIC }], 'c');
        expect(autoLine(a)).toMatch(/The continuity check didn't run/);
        expect(autoLine(b)).toBe('');
        vi.unstubAllGlobals();
        const src = readFileSync('src/lib/assistant-director/ad-continuity.ts', 'utf8') + readFileSync('src/lib/bible-picture.ts', 'utf8');
        expect(src).not.toMatch(/Bible check/i);
        expect(src).toMatch(/Story Bible entry/);
    });

    it('the feature names no provider address and no model id', () => {
        const src = readFileSync('src/app/api/continuity-check/route.ts', 'utf8');
        expect(src).not.toMatch(/api\.openai\.com|api\.anthropic\.com|generativelanguage\.googleapis/);
        expect(src).not.toMatch(/['"](gpt-|claude-|gemini-)/);
    });
});
