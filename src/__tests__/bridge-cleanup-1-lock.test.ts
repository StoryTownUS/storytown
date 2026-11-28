/* LOCK bridge-cleanup-1 (owner 2026-11-05, re-said 2026-11-24): the screenplay chat (/api/chat) and the AD's brain
   (/api/chat/open-thought) go THROUGH the Studio Bridge — no direct adapter call, no hand key list, no own cost
   estimate, no own fallback map. The Usage row is the Bridge's real token numbers; an empty account on Brain: Auto
   switches with the plain line; the bridge-door baseline only went down. The client sees the same reply text
   (replayed below against the OLD path's own stream parser). No network, no real keys. */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

type Call = { prefer?: string; model?: string; messages?: unknown; system?: string };
const h = vi.hoisted(() => ({
    calls: [] as Call[],
    usage: [] as Record<string, unknown>[],
    /** What the fake brain does on each call (index = call number); default = answer. */
    plan: [] as Array<'credits' | 'busy' | 'answer'>,
    answer: { text: '', finishReason: 'stop', sentModel: undefined as string | undefined },
}));

vi.mock('next/server', async (orig) => {
    const actual = await orig<typeof import('next/server')>();
    return { ...actual, after: () => undefined };
});
vi.mock('@/lib/rate-limit', () => ({ rateLimit: async () => ({ limited: false }) }));
vi.mock('@/lib/usage-recorder', () => ({ recordTextUsage: (_r: unknown, u: Record<string, unknown>) => { h.usage.push(u); return Promise.resolve(); } }));
vi.mock('@/lib/studio-bridge', async (orig) => {
    const actual = await orig<typeof import('@/lib/studio-bridge')>();
    return {
        ...actual,
        route: async (req: Call, _bag: unknown, opts?: { preferredProvider?: string }) => {
            const step = h.plan[h.calls.length] ?? 'answer';
            h.calls.push({ prefer: opts?.preferredProvider, model: req.model, messages: req.messages, system: req.system });
            if (step === 'credits') throw new actual.AllProvidersFailedError('llm-chat', ['openai-llm: OpenAI error (429): You have no credits remaining'], { category: 'insufficient_credits', retryable: false });
            if (step === 'busy') throw new actual.AllProvidersFailedError('llm-chat', ['google-llm: model is overloaded (503)'], { category: 'model_unavailable', retryable: true });
            return {
                provider: opts?.preferredProvider ?? 'openai-llm', cost: 0.0123,
                metadata: { text: h.answer.text, finishReason: h.answer.finishReason, inputTokens: 1200, outputTokens: 340, sent: h.answer.sentModel ? { model: h.answer.sentModel } : null },
            };
        },
    };
});

import { POST } from '@/app/api/chat/route';
import { NextRequest } from 'next/server';
import { openaiAdapter } from '@/lib/llm/llm-adapters';
import { googleLLMManifest } from '@/lib/studio-bridge/manifests/google-llm';
import { outOfCreditsLine } from '@/lib/assistant-director/ad-brain-down';
// @ts-expect-error — plain .mjs script, no types
import { scanText } from '../../scripts/check-bridge-door.mjs';

const ROOT = process.cwd();
const CHAT = 'src/app/api/chat/route.ts';
const AD = 'src/app/api/chat/open-thought/route.ts';
const src = (f: string) => readFileSync(path.join(ROOT, f), 'utf8');
const code = (f: string) => src(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const ANSWER = "Here's a tighter open.\n<!-- EDIT:INSERT_AFTER:line:3 -->\n[action] The door swings open.\n<!-- /EDIT -->\nWant the cold open too?";

const chatReq = (extra: Record<string, unknown> = {}) => new NextRequest('http://localhost/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
        messages: [{ role: 'user', content: 'Tighten the opening.' }],
        systemPromptOverride: 'You are the screenplay chat.',
        openaiKey: 'sk-test-not-real',
        llmKeys: { openaiKey: 'sk-test-not-real', anthropicKey: 'sk-ant-test-not-real' },
        ...extra,
    }),
});

/** What the OLD route sent the client for the same answer: OpenAI's SSE stream → its adapter's chunk parser. */
function oldPathOutput(text: string, finish: 'stop' | 'length'): string {
    const pieces = text.match(/[\s\S]{1,7}/g) ?? [];
    const sse = [
        ...pieces.map((p) => `data: ${JSON.stringify({ choices: [{ delta: { content: p }, finish_reason: null }] })}`),
        `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: finish }] })}`,
        'data: [DONE]',
    ];
    let out = '';
    let cut = false;
    for (const line of sse) {
        const data = line.replace(/^data:\s*/, '').trim();
        if (data === '[DONE]') continue;
        out += openaiAdapter.parseStreamChunk(data) ?? '';
        if (openaiAdapter.parseStreamFinishReason(data) === 'length') cut = true;
    }
    return cut ? out + '\n\n⚠️ The AI ran out of room before finishing — try again, or ask for a smaller piece.' : out;
}

beforeEach(() => { h.calls = []; h.usage = []; h.plan = []; h.answer = { text: ANSWER, finishReason: 'stop', sentModel: undefined }; });

describe('the chat routes have no door of their own', () => {
    it('/api/chat imports no adapter / resolver / tier helper, fetches nothing, estimates nothing, meters nothing itself', () => {
        const c = code(CHAT);
        for (const bad of [/llm-resolver|llm-adapters|resolveLLM\b/, /\badapter\./, /tier-fallback|withTierFallback/, /\bfetch\s*\(/,
            /estimateChatCostUsd|\/\s*4\b/, /meterGuestCost/, /PROVIDER_FALLBACKS|\.\/fallbacks/]) {
            expect(c, `chat/route.ts matches ${bad}`).not.toMatch(bad);
        }
        expect(c).toMatch(/\bbridgeText\s*\(/);
    });

    it('neither chat route hand-picks keys (check:bridge rules all 0) and both are ROUTE_ONLY doors', () => {
        expect(scanText(src(CHAT)).counts).toEqual({});
        expect(scanText(src(AD)).counts).toEqual({});
        const checker = src('scripts/check-bridge-door.mjs');
        expect(checker).toContain(`'${CHAT}'`);
        expect(checker).toContain(`'${AD}'`);
    });

    it('the bridge-door baseline lost both files and only went down (288 before bridge-cleanup-1)', () => {
        const base = JSON.parse(src('scripts/bridge-door-baseline.json')) as Record<string, Record<string, number>>;
        expect(base[CHAT]).toBeUndefined();
        expect(base[AD]).toBeUndefined();
        const total = Object.values(base).reduce((s, r) => s + Object.values(r).reduce((a, b) => a + b, 0), 0);
        expect(total).toBeLessThanOrEqual(276);
        expect(() => execFileSync('node', ['scripts/check-bridge-door.mjs'], { cwd: ROOT, stdio: 'pipe' })).not.toThrow();
    });
});

describe('/api/chat through the Bridge — the client sees what it saw before', () => {
    it('a normal answer: the same text the old stream gave, plain text, the conversation + system sent to route()', async () => {
        const res = await POST(chatReq());
        expect(res.status).toBe(200);
        expect(res.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
        expect(await res.text()).toBe(oldPathOutput(ANSWER, 'stop'));
        expect(h.calls).toHaveLength(1);
        expect(h.calls[0].system).toBe('You are the screenplay chat.');
        expect(h.calls[0].messages).toEqual([{ role: 'user', content: 'Tighten the opening.' }]);
        expect(res.headers.get('X-AD-Switched')).toBeNull();
    });

    it('a cut-off answer ends with the same loud notice', async () => {
        h.answer.finishReason = 'length';
        h.answer.text = 'Scene 1: the door';
        const res = await POST(chatReq());
        expect(await res.text()).toBe(oldPathOutput('Scene 1: the door', 'length'));
    });

    it('the Usage row = the Bridge\'s real numbers (cost + tokens), task "chat" — never a 4-chars guess', async () => {
        await POST(chatReq());
        expect(h.usage).toHaveLength(1);
        expect(h.usage[0]).toMatchObject({ task: 'chat', cost: 0.0123, units: 1540, success: true });
        expect(String(h.usage[0].provider)).toMatch(/-llm$/);
    });

    it('Brain: Auto out of credits → the next brain answers and the reply says which, first', async () => {
        h.plan = ['credits'];
        const res = await POST(chatReq());
        expect(res.status).toBe(200);
        expect(h.calls.length).toBe(2);
        const line = decodeURIComponent(res.headers.get('X-AD-Switched') ?? '');
        expect(line).toMatch(/ is out of credits — using .+ via .+ now$/);
        expect(await res.text()).toBe(`${line}\n\n${ANSWER}`);
    });

    it('a named brain out of credits never switches: 402 + the plain sentence the client shows', async () => {
        h.plan = ['credits'];
        const res = await POST(chatReq({ brain: 'openai:gpt-test' }));
        expect(res.status).toBe(402);
        expect(h.calls).toHaveLength(1);
        const body = await res.json();
        expect(body.details).toMatch(/^OpenAI says your credits ran out(\. Use .+ \(.+\) instead\?|, and none of your other keys can .+ Add a key in Settings → AI keys\.)$/); // ai-out-of-credits (owner 2026-11-27)
        expect(body.error).toBe(body.details);
        expect(body.retryable).toBe(false);
    });

    it('busy (503) is re-asked 3 times, then answers 503 so the client says "the AI is busy"', async () => {
        const st = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void) => { fn(); return 0; }) as unknown as typeof setTimeout);
        h.plan = ['busy', 'busy', 'busy', 'busy'];
        const res = await POST(chatReq({ brain: 'openai:gpt-test' }));
        st.mockRestore();
        expect(h.calls).toHaveLength(4);
        expect(res.status).toBe(503);
        expect((await res.json()).details).toMatch(/overloaded/);
    });

    it('a free Google key: the Bridge\'s free-tier fallback ran → X-Provider-Tier: free (the client caches it)', async () => {
        h.answer.sentModel = googleLLMManifest.freeTierFallback!;
        const res = await POST(chatReq({ llmKeys: { googleKey: 'g-test-not-real' }, openaiKey: undefined, brain: 'google:gemini-3.6-flash' }));
        expect(res.status).toBe(200);
        expect(res.headers.get('X-Provider-Tier')).toBe('free');
        expect(res.headers.get('X-Fallback-Model')).toBe(googleLLMManifest.freeTierFallback);
    });
});
