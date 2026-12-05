/* Bridge S2 (Axon, 2026-11-06): writing goes through the Studio Bridge's own executor.
   - generateText's wire call = executeManifest (no second fetch in llmClient)
   - key lookup comes from each manifest's auth.clientField (no hand list) → local Ollama reachable
   - errors keep their LLMError codes (RATE_LIMIT / UPSTREAM_FAILURE)
   - generateTextSync (the child-process second system) is gone. */
import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('next/server', async (orig) => ({ ...(await orig<object>()), after: (fn: () => void) => { void fn; } }));

const execSpy = vi.fn();
vi.mock('@/lib/studio-bridge/routing', async (orig) => {
    const real = await orig<typeof import('@/lib/studio-bridge/routing')>();
    return {
        ...real,
        executeManifest: (...args: Parameters<typeof real.executeManifest>) => {
            execSpy(args[0].id, args[2]);
            return real.executeManifest(...args);
        },
    };
});

import { generateText } from '@/lib/llm/llmClient';
import * as llm from '@/lib/llm';

function okChat(text = 'hello') {
    return {
        ok: true, status: 200, headers: new Headers(),
        json: async () => ({ choices: [{ message: { content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }),
        text: async () => '',
    };
}

afterEach(() => { vi.unstubAllGlobals(); execSpy.mockReset(); });

describe('Bridge S2 — writing through the Bridge executor', () => {
    it('an OpenRouter-only user runs through executeManifest with ONLY that key handed over', async () => {
        const calls: string[] = [];
        vi.stubGlobal('fetch', async (url: string) => { calls.push(url); return okChat('hi from OR'); });
        const res = await generateText({ prompt: 'x', llmKeys: { openrouterKey: 'or-k' } });
        expect(res.text).toBe('hi from OR');
        expect(execSpy).toHaveBeenCalledTimes(1);
        expect(execSpy.mock.calls[0][0]).toBe('openrouter-llm');
        expect(execSpy.mock.calls[0][1]).toEqual({ OPENROUTER_API_KEY: 'or-k' });
        expect(calls[0]).toContain('openrouter.ai');
    });

    it('local Ollama picked as the brain is reachable (the old hand list left it out) and uses the user\'s server', async () => {
        const calls: string[] = [];
        vi.stubGlobal('fetch', async (url: string) => { calls.push(url); return okChat('local'); });
        const res = await generateText({ prompt: 'x', brain: 'ollama:muse:latest', llmKeys: { ollamaBaseUrl: 'http://box:11434' } });
        expect(res.text).toBe('local');
        expect(calls[0]).toBe('http://box:11434/v1/chat/completions');
    });

    it('Auto never prefers local Ollama over a cloud key', async () => {
        vi.stubGlobal('fetch', async () => okChat());
        await generateText({ prompt: 'x', task: 'general', llmKeys: { ollamaBaseUrl: 'http://box:11434', googleKey: 'g' } }).catch(() => { /* reply shape is Gemini's; only the pick matters here */ });
        expect(execSpy.mock.calls[0][0]).toBe('google-llm');
    });

    it('a maker error stays a loud LLMError with its code', async () => {
        vi.stubGlobal('fetch', async () => ({ ok: false, status: 400, headers: new Headers(), text: async () => '{"error":{"message":"bad request shape"}}', json: async () => ({}) }));
        await expect(generateText({ prompt: 'x', llmKeys: { openaiKey: 'k' } })).rejects.toMatchObject({ code: 'UPSTREAM_FAILURE' });
    });

    it('ai-switch-offer: a bad key (one key, nothing to switch to) = the switch\'s plain line, not a code', async () => {
        vi.stubGlobal('fetch', async () => ({ ok: false, status: 401, headers: new Headers(), text: async () => '{"error":{"message":"Incorrect API key provided"}}', json: async () => ({}) }));
        await expect(generateText({ prompt: 'x', llmKeys: { openaiKey: 'bad' } })).rejects.toMatchObject({ name: 'OutOfCreditsError', reason: 'key', said: expect.stringMatching(/Add a key in Settings/) });
    });

    it('no writing key at all → MISSING_KEY', async () => {
        await expect(generateText({ prompt: 'x', llmKeys: {} })).rejects.toMatchObject({ code: 'MISSING_KEY' });
    });

    it('the child-process second system (generateTextSync) is gone', () => {
        expect((llm as Record<string, unknown>).generateTextSync).toBeUndefined();
    });
});

describe('Bridge S2 — exact-model rule for a picked writer (owner, 2026-11-06)', () => {
    const bodies: Array<{ url: string; model?: string }> = [];
    const capture = () => vi.stubGlobal('fetch', async (url: string, init?: { body?: string }) => {
        bodies.push({ url, model: init?.body ? JSON.parse(init.body).model : undefined });
        return okChat('ok');
    });
    afterEach(() => { bodies.length = 0; });

    it('Gemini picked, OpenRouter key only → the SAME Gemini on OpenRouter (used to run Llama)', async () => {
        capture();
        const res = await generateText({ prompt: 'x', brain: 'google:gemini-3.5-flash', llmKeys: { openrouterKey: 'or-k' } });
        expect(bodies[0].url).toContain('openrouter.ai');
        // RETIRED-MODELS-SWAP (2026-11-24): a saved Gemini 3.5 Flash brain runs Google's replacement, 3.6 Flash.
        expect(bodies[0].model).toBe('google/gemini-3.6-flash');
        expect(res._usage?.model).toBe('google/gemini-3.6-flash');
    });
    it('Claude picked, fal key only → the same Claude through fal', async () => {
        capture();
        await generateText({ prompt: 'x', brain: 'anthropic:claude-sonnet-5-5', llmKeys: { falKey: 'fal-k' } });
        expect(bodies[0].url).toContain('fal.run');
        expect(bodies[0].model).toBe('anthropic/claude-sonnet-5.5');
    });
    it('Gemini picked, OpenAI key only → loud MISSING_KEY, GPT never runs', async () => {
        capture();
        await expect(generateText({ prompt: 'x', brain: 'google:gemini-3.5-flash', llmKeys: { openaiKey: 'oa-k' } }))
            .rejects.toMatchObject({ code: 'MISSING_KEY' });
        expect(bodies).toHaveLength(0);
    });
    it('Llama 4 Scout on OpenRouter is not asked for response_format (OpenRouter 404s the request)', async () => {
        capture();
        let sent: Record<string, unknown> = {};
        vi.stubGlobal('fetch', async (_u: string, init?: { body?: string }) => { sent = JSON.parse(init!.body!); return okChat('{"a":1}'); });
        await generateText({ prompt: 'x', jsonMode: true, brain: 'openrouter:meta-llama/llama-4-scout', llmKeys: { openrouterKey: 'or-k' } });
        expect(sent.response_format).toBeUndefined();
    });
});
