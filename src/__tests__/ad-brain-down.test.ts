/* H-RUN-100 guard (live 2026-11-11, Brain: Auto): "All providers failed for llm-chat: openai-llm 429 You have no
   credits remaining" on every turn, retried as "busy", and the changeClip failure / 4K status never reached the chat.
   Pins: (b) a credit error is the plain sentence, never retried; (c) Auto moves to another brain the keys reach and
   SAYS which (model from the tier resolver); a named brain never switches; (a) paid job results become plain app
   lines with no model call. No network, no real keys. */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [] as { prefer?: string; model?: string }[], failFirst: true }));

vi.mock('next/server', async (orig) => {
    const actual = await orig<typeof import('next/server')>();
    return { ...actual, after: () => undefined };
});
vi.mock('@/lib/studio-bridge', async (orig) => {
    const actual = await orig<typeof import('@/lib/studio-bridge')>();
    return {
        ...actual,
        route: async (req: { model?: string }, _bag: unknown, opts?: { preferredProvider?: string }) => {
            h.calls.push({ prefer: opts?.preferredProvider, model: req.model });
            if (h.failFirst && h.calls.length === 1 || opts?.preferredProvider === 'openai-llm') {
                throw new actual.AllProvidersFailedError('llm-chat', ['openai-llm: OpenAI error (429): You have no credits remaining'], { category: 'rate_limited', retryable: true });
            }
            return { provider: opts?.preferredProvider ?? 'x', cost: 0.01, metadata: { text: 'Here you go.', finishReason: 'stop' } };
        },
    };
});

import { POST } from '@/app/api/chat/open-thought/route';
import { NextRequest } from 'next/server';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { MODEL_LABELS } from '@/lib/llm/model-tiers';
import { adBrainModel } from '@/lib/llm/ad-brain-tiers';
import type { LLMProvider } from '@/lib/llm/llmTypes';
import { modelErrorFromResponse } from '@/lib/assistant-director/ad-model-retry';
import { jobResultLines, outOfCreditsLine } from '@/lib/assistant-director/ad-brain-down';
import { openaiLLMManifest } from '@/lib/studio-bridge/manifests/openai-llm';

const req = (brain?: string) => new NextRequest('http://localhost/api/chat/open-thought', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
        messages: [{ role: 'user', content: 'Make shot 1 again on LTX.' }],
        llmKeys: { openaiKey: 'sk-test-not-real', anthropicKey: 'sk-ant-test-not-real' },
        ...(brain ? { brain } : {}),
    }),
});

beforeEach(() => { h.calls = []; h.failFirst = true; });

describe('(c) Brain: Auto moves on and says which; a named brain never switches', () => {
    it('Auto: the first brain is out of credits → another brain the keys reach answers, the chat line names it', async () => {
        const res = await POST(req());
        expect(res.status).toBe(200);
        expect(h.calls.length).toBeGreaterThanOrEqual(2);
        const last = h.calls[h.calls.length - 1];
        const provider = last.prefer!.replace(/-llm$/, '') as LLMProvider;
        // The model comes from the AD brain table (same kind of work — a working turn here), never a hand id.
        expect(last.model).toBe(adBrainModel(provider, 'working'));
        const line = decodeURIComponent(res.headers.get('X-AD-Switched') ?? '');
        expect(line).toBe(`${line.split(' is out of credits')[0]} is out of credits — using ${MODEL_LABELS[last.model!] ?? last.model} via ${getProviderById(last.prefer!)!.organization} now`);
    });

    it('a named brain (openai) never switches: one call, the plain credit sentence, not retryable', async () => {
        h.failFirst = false;
        const res = await POST(req('openai:gpt-test'));
        expect(h.calls).toHaveLength(1);
        const body = await res.json();
        // ai-out-of-credits (owner 2026-11-27): the plain line + the offer of the brains the keys reach (no "add credits").
        expect(body.said).toMatch(/^OpenAI says your credits ran out(\. Use .+ \(.+\) instead\?|, and none of your other keys can .+ Add a key in Settings → AI keys\.)$/);
        expect(body.error).toBe(body.said);
        expect(body.category).toBe('insufficient_credits');
        expect(body.retryable).toBe(false);
        expect(res.headers.get('X-AD-Switched')).toBeNull();
    });
});

describe('(b) the brain error is said plainly', () => {
    it('the client shows the route\'s sentence as-is and never re-asks', () => {
        const e = modelErrorFromResponse(500, JSON.stringify({ error: outOfCreditsLine('OpenAI'), said: outOfCreditsLine('OpenAI'), category: 'insufficient_credits', retryable: false }));
        expect(e.message).toBe('OpenAI says your credits ran out — add credits at OpenAI or pick another brain in Settings');
        expect(e.retryable).toBe(false);
    });

    it('OpenAI\'s empty-account 429 is credits, a plain 429 is still busy', () => {
        const broke = openaiLLMManifest.errorMapper!(429, '{"error":{"code":"insufficient_quota","message":"You have no credits remaining"}}');
        expect(broke.category).toBe('insufficient_credits');
        expect(broke.retryable).toBe(false);
        const busy = openaiLLMManifest.errorMapper!(429, '{"error":{"message":"Rate limit reached"}}');
        expect(busy.category).toBe('rate_limited');
        expect(busy.retryable).toBe(true);
    });
});

describe('(a) paid job results reach the chat without any model call', () => {
    const paid = new Set(['changeClip', 'makeIt4k', 'makeSegment']);
    const label = (t: string) => ({ changeClip: 'Restyle a clip', makeIt4k: 'Make it 4K', makeSegment: 'Make a shot' }[t] ?? t);
    it('one plain line per paid result since the AD last spoke; look-only steps and older ones stay out', () => {
        const turns = [
            { role: 'user', content: 'Restyle clip 2 and make shot 1 4K.' },
            { role: 'user', hidden: true, content: '[studio] makeSegment done: an older take' },
            { role: 'assistant', content: 'On it.' },
            { role: 'user', hidden: true, content: '[studio] readTimeline done: 3 clips' },
            { role: 'assistant', content: '', step: 'Read the timeline' },
            { role: 'user', hidden: true, content: '[studio] changeClip FAILED: MiniMax H3 Max Camera can\'t do video to video\nwhy: …' },
            { role: 'user', hidden: true, content: '[studio] makeIt4k done: Made it 4K — new take 2 on the timeline, cost $0.99.' },
        ];
        expect(jobResultLines(turns, (t) => paid.has(t), label)).toEqual([
            { message: 'Restyle a clip failed: MiniMax H3 Max Camera can\'t do video to video', ok: false },
            { message: 'Make it 4K — done: Made it 4K — new take 2 on the timeline, cost $0.99.', ok: true },
        ]);
    });

    it('nothing twice: an app line already shown stops the walk', () => {
        const turns = [
            { role: 'user', hidden: true, content: '[studio] makeIt4k done: Made it 4K.' },
            { role: 'assistant', content: '', action: { message: 'Make it 4K — done: Made it 4K.', ok: true } },
        ];
        expect(jobResultLines(turns, (t) => paid.has(t), label)).toEqual([]);
    });
});
