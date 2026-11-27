/* ═══════════════════════════════════════════════════════════════
   BRIDGE-S1a — per-bug regression tests. Each of the 4 named bugs:
   a route handler, called with ONLY a non-OpenAI key (openrouterKey or
   falKey), must still reach the provider call with that key — mocking
   the AI call so no network/provider is ever touched.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ONE vi.mock per module path per file — vi.mock calls are hoisted, so a second
// mock('@/lib/llm', ...) elsewhere in this file would silently clobber this one.
const generateTextMock = vi.fn();
const importScreenplayGenerateTextMock = vi.fn();
const visionRunMock = vi.fn();
vi.mock('@/lib/llm', () => ({
    generateText: (...args: unknown[]) => generateTextMock(...args),
}));
vi.mock('@/lib/llm/llmClient', () => ({ generateText: (...args: unknown[]) => importScreenplayGenerateTextMock(...args) }));
// leftovers-bridge (2026-11-26): generate-identity goes through route() via bridgeText — the body's key bag reaches it.
const bridgeTextMock = vi.fn();
vi.mock('@/lib/llm/bridge-text', () => ({
    bridgeText: (...args: unknown[]) => bridgeTextMock(...args),
    bridgeTextFailure: (err: unknown) => new Response(JSON.stringify({ error: String(err) }), { status: 500 }),
}));
vi.mock('@/lib/agents/story-vision-agent', () => ({ storyVisionAgent: { run: (...args: unknown[]) => visionRunMock(...args) } }));

function fakeReq(body: unknown) {
    return {
        headers: { get: () => null }, // no Authorization → resolveLLMKeyBag returns clientBag as-is (non-guest)
        json: async () => body,
    } as any;
}

describe('BRIDGE-S1a bug #3 — /api/generate-identity called generateText with NO keys at all', () => {
    beforeEach(() => { bridgeTextMock.mockReset(); });

    it('reaches the writer (bridgeText → route()) with an openrouter-only key bag', async () => {
        bridgeTextMock.mockResolvedValue({ text: JSON.stringify({ logline: 'L', narrative: 'N' }) });
        const { POST } = await import('@/app/api/generate-identity/route');
        const res = await POST(fakeReq({ screenplay: 'INT. ROOM - DAY', llmKeys: { openrouterKey: 'or-only-key' } }));
        expect(res.status).toBe(200);
        expect(bridgeTextMock).toHaveBeenCalledTimes(1);
        expect(bridgeTextMock.mock.calls[0][1].llmKeys).toEqual({ openrouterKey: 'or-only-key' });
        expect(bridgeTextMock.mock.calls[0][2].task).toBe('import-summary');
    });

    it('reaches the writer (bridgeText → route()) with a fal-only key bag', async () => {
        bridgeTextMock.mockResolvedValue({ text: JSON.stringify({ logline: 'L', narrative: 'N' }) });
        const { POST } = await import('@/app/api/generate-identity/route');
        const res = await POST(fakeReq({ screenplay: 'INT. ROOM - DAY', llmKeys: { falKey: 'fal-only-key' } }));
        expect(res.status).toBe(200);
        expect(bridgeTextMock.mock.calls[0][1].llmKeys).toEqual({ falKey: 'fal-only-key' });
    });
});

describe('BRIDGE-S1a bug #4 — /api/extract-document only read openai/google/anthropic off formData', () => {
    beforeEach(() => { generateTextMock.mockReset(); });

    function fakeFormDataReq(fields: Record<string, string>, file?: File) {
        const fd = new FormData();
        for (const [k, v] of Object.entries(fields)) fd.set(k, v);
        if (file) fd.set('file', file);
        return {
            headers: { get: () => null },
            formData: async () => fd,
        } as any;
    }

    it('reaches generateText (was generateTextSync) with an openrouter-only key sent as a flat formData field', async () => {
        generateTextMock.mockResolvedValue({ text: JSON.stringify({ confidence: 'raw', rawText: 'hi' }) });
        const { POST } = await import('@/app/api/extract-document/route');
        const file = new File(['hello world'], 'doc.txt', { type: 'text/plain' });
        const res = await POST(fakeFormDataReq({ openrouterKey: 'or-only-key' }, file));
        expect(res.status).toBe(200);
        expect(generateTextMock.mock.calls[0][0].llmKeys).toEqual({ openrouterKey: 'or-only-key' });
    });

    it('reaches generateText (was generateTextSync) with a fal-only key sent as a JSON llmKeys formData field', async () => {
        generateTextMock.mockResolvedValue({ text: JSON.stringify({ confidence: 'raw', rawText: 'hi' }) });
        const { POST } = await import('@/app/api/extract-document/route');
        const file = new File(['hello world'], 'doc.txt', { type: 'text/plain' });
        const res = await POST(fakeFormDataReq({ llmKeys: JSON.stringify({ falKey: 'fal-only-key' }) }, file));
        expect(res.status).toBe(200);
        expect(generateTextMock.mock.calls[0][0].llmKeys).toEqual({ falKey: 'fal-only-key' });
    });
});

describe('BRIDGE-S1a bug #5 — /api/import-screenplay refused anything but an OpenAI key', () => {
    beforeEach(() => { importScreenplayGenerateTextMock.mockReset(); });

    it('does NOT reject an openrouter-only key bag at the guard check', async () => {
        const { POST } = await import('@/app/api/import-screenplay/route');
        // Minimal screenplay — exercise only the top-of-handler key guard, not the full pipeline.
        const res = await POST(fakeReq({ screenplayText: '', llmKeys: { openrouterKey: 'or-only-key' } }));
        const data = await res.json();
        // Empty screenplay fails validation further down — NOT on "No writing key configured".
        expect(data.error).not.toMatch(/writing key|OpenAI API key/i);
    });

    it('still rejects when no writing key is present at all', async () => {
        const { POST } = await import('@/app/api/import-screenplay/route');
        const res = await POST(fakeReq({ screenplayText: 'INT. ROOM - DAY\nHello.' }));
        const data = await res.json();
        expect(res.status).toBe(400);
        expect(data.error).toMatch(/No writing key configured/i);
    });
});

describe('BRIDGE-S1a bug #6 — /api/check-vision forwarded only input.openaiKey', () => {
    beforeEach(() => { visionRunMock.mockReset(); });

    it('forwards the WHOLE llmKeys bag (not just openaiKey) to storyVisionAgent.run', async () => {
        visionRunMock.mockResolvedValue({ issues: [] });
        const { POST } = await import('@/app/api/check-vision/route');
        const res = await POST(fakeReq({ concept: { title: 'T' }, shots: [], bibles: {}, llmKeys: { openrouterKey: 'or-only-key' } }));
        expect(res.status).toBe(200);
        expect(visionRunMock).toHaveBeenCalledTimes(1);
        expect(visionRunMock.mock.calls[0][0].llmKeys).toEqual({ openrouterKey: 'or-only-key' });
    });
});
