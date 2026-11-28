/* ai-fallback-honest (owner GO 2026-11-23, live v2.15.1): the Prompt Composer said "HTTP 502" ×3 on an empty OpenAI
   account (the AD called it a network hiccup and retried), Cloudflare's HTML 502 page landed in the chat, and the
   "out of credits — using X" line was said on every AD step. Pins:
   A. one shared credit switch: enhance-shot-prompt on Auto moves on; a named brain returns the plain credit line (402).
   B. an HTML 502 / a fetch TypeError = "the connection to Story Town dropped", retried ONCE with its own step line.
   C. the switch line is said once per chat — again only when it changes or after a normal turn.
   No network, no real keys. */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [] as { prefer?: string; model?: string }[] }));

vi.mock('next/server', async (orig) => {
    const actual = await orig<typeof import('next/server')>();
    return { ...actual, after: () => undefined };
});
vi.mock('@/lib/rate-limit', () => ({ rateLimit: async () => ({ limited: false }) }));
vi.mock('@/lib/usage-recorder', () => ({ recordTextUsage: () => undefined }));
vi.mock('@/lib/studio-bridge', async (orig) => {
    const actual = await orig<typeof import('@/lib/studio-bridge')>();
    return {
        ...actual,
        route: async (req: { model?: string }, _bag: unknown, opts?: { preferredProvider?: string }) => {
            h.calls.push({ prefer: opts?.preferredProvider, model: req.model });
            if (opts?.preferredProvider === 'openai-llm') {
                throw new actual.AllProvidersFailedError('llm-chat', ['openai-llm: OpenAI error (429) You have no credits remaining'], { category: 'rate_limited', retryable: true });
            }
            return { provider: opts?.preferredProvider ?? 'x', cost: 0.001, metadata: { text: 'A medium shot on a 50mm lens of Ana pouring coffee.', finishReason: 'stop' } };
        },
    };
});

import { NextRequest } from 'next/server';
import { POST as enhance } from '@/app/api/enhance-shot-prompt/route';
import { _forgetDeadDoorsForTests } from '@/lib/studio-bridge/credit-switch';
import { pickWriter } from '@/lib/llm/llmClient';
import { modelErrorFromResponse, askWithBusyRetry, retryLine, droppedConnectionError, ADModelError } from '@/lib/assistant-director/ad-model-retry';
import { switchLineToSay, switchedBrainLine } from '@/lib/assistant-director/ad-brain-down';

const keys = { openaiKey: 'sk-test-not-real', anthropicKey: 'sk-ant-test-not-real' };
const composer = (brain?: string) => enhance(new NextRequest('http://localhost/api/enhance-shot-prompt', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode: 'shot-description', facts: 'Ana, left, pours coffee.', llmKeys: keys, ...(brain ? { brain } : {}) }),
}));

beforeEach(() => { h.calls = []; _forgetDeadDoorsForTests(); });

describe('A. one credit switch for every text call (enhance-shot-prompt)', () => {
    it('Brain: Auto — OpenAI out of credits → the next brain answers with this task\'s tier model', async () => {
        const first = pickWriter(keys, { task: 'cinematographer' });
        expect(first.providerId).toBe('openai-llm'); // the precondition the live failure had
        const res = await composer();
        expect(res.status).toBe(200);
        expect((await res.json()).description).toMatch(/Ana pouring coffee/);
        const last = h.calls[h.calls.length - 1];
        expect(last.prefer).not.toBe('openai-llm');
        expect(last.model).toBe(pickWriter(keys, { task: 'cinematographer', brain: last.prefer!.replace(/-llm$/, '') }).model);
    });

    it('a second Auto call skips the remembered-empty door (no wasted call)', async () => {
        await composer();
        h.calls = [];
        await composer();
        expect(h.calls.map((c) => c.prefer)).not.toContain('openai-llm');
    });

    it('a named brain never switches: the plain credit line reaches the client, kind = out of credits, not retryable, not 502', async () => {
        const res = await composer('openai:gpt-5.6-terra');
        expect(h.calls.every((c) => c.prefer === 'openai-llm')).toBe(true);
        expect(res.status).toBe(402);
        const j = await res.json();
        expect(j.error).toMatch(/^OpenAI says your credits ran out(\. Use .+ \(.+\) instead\?|, and none of your other keys can .+ Add a key in Settings → AI keys\.)$/); // ai-out-of-credits (owner 2026-11-27)
        expect(j.category).toBe('insufficient_credits');
        expect(j.retryable).toBe(false);
        expect(j.detail).toMatch(/no credits remaining/);
    });
});

describe('B. a dropped connection is named and retried once', () => {
    const html = '<!DOCTYPE html><!--[if lt IE 7]> <html class="no-js ie6 oldie" lang="en-US"> <![endif]--> 502 Bad gateway';

    it('Cloudflare\'s HTML 502 page → plain words, never the HTML; our own JSON 502 keeps its words', () => {
        const e = modelErrorFromResponse(502, html);
        expect(e.message).toBe('the connection to Story Town dropped (502)');
        expect(e.category).toBe('connection');
        expect(e.retryable).toBe(true);
        expect(modelErrorFromResponse(502, JSON.stringify({ error: 'The AI sent back an empty answer — try again.' })).message)
            .toBe('The AI sent back an empty answer — try again.');
        expect(droppedConnectionError(new TypeError('Failed to fetch'))?.category).toBe('connection');
    });

    it('retries ONCE with "Connection dropped — trying again", then says it plainly', async () => {
        const lines: string[] = [];
        let asks = 0;
        await expect(askWithBusyRetry(async () => { asks++; throw modelErrorFromResponse(502, html); }, {
            wait: async () => undefined,
            onRetry: (n, err) => lines.push(retryLine(n, err)),
        })).rejects.toThrow(/the connection to Story Town dropped \(502\) \(tried 2 times\)/);
        expect(asks).toBe(2);
        expect(lines).toEqual(['Connection dropped — trying again']);
    });

    it('an out-of-credits answer is never retried', async () => {
        let asks = 0;
        await expect(askWithBusyRetry(async () => {
            asks++;
            throw new ADModelError({ reason: 'x', category: 'insufficient_credits', retryable: false });
        }, { wait: async () => undefined, onRetry: () => undefined })).rejects.toThrow();
        expect(asks).toBe(1);
    });
});

describe('C. the switch line is said once per chat', () => {
    const line = switchedBrainLine('OpenAI', 'Gemini 3.5 Flash', 'Google');
    it('first time said; same line again silent; another brain or after a normal turn said again; a reload reads the chat', () => {
        expect(switchLineToSay(line, undefined, [])).toBe(line);
        expect(switchLineToSay(line, line, [])).toBeUndefined();
        expect(switchLineToSay(switchedBrainLine('OpenAI', 'Claude Sonnet 5.5', 'Anthropic'), line, [])).toBeDefined();
        expect(switchLineToSay(line, '', [])).toBe(line); // a turn ran on OpenAI again (credit back), then empty again
        expect(switchLineToSay(null, line, [])).toBeUndefined();
        expect(switchLineToSay(line, undefined, [{ role: 'assistant', content: '', action: { message: line, ok: true } }])).toBeUndefined();
    });
});
