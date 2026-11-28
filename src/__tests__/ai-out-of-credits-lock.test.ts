/* ai-out-of-credits (owner 2026-11-27, live: the script read said "the script-reading service answered 502"; the real
   reason was "openai-llm: OpenAI error (429): You have no credits remaining"). "It should tell me plainly. I don't want
   to add credits. The app should pick another AI or offer the user to change it." Pins, on the REAL /api/technical-script
   route (only the Studio Bridge's route() mocked) + the ONE switch (studio-bridge/credit-switch.ts):
   1. Brain: Auto + OpenAI out of credits / bad key → the next brain the keys reach answers; `switched` says which;
      the dead maker is asked once.
   2. A NAMED brain never switches: 402 + the plain line + offers = ONLY the brains the keys reach.
   3. None reachable: "…and none of your other keys can read scripts. Add a key in Settings → AI keys."
   4. Busy 429 (not credits) = one short wait + one retry, then "OpenAI is busy" (never a credits line).
   5. The client shows the server's words, never a status number ("answered 502"); the offers reach the AD chat too.
   No network, no real keys. */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [] as Array<{ prefer?: string; model?: string }>, plan: {} as Record<string, Array<'credits' | 'key' | 'access' | 'busy' | 'ok'>> }));

vi.mock('@/lib/usage-recorder', () => ({ recordTextUsage: () => undefined }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'content-type': 'application/json' }) }));
vi.mock('@/lib/studio-bridge', async (orig) => {
    const actual = await orig<typeof import('@/lib/studio-bridge')>();
    const { readFileSync } = await import('node:fs');
    return {
        ...actual,
        route: async (req: { model?: string }, _bag: unknown, opts?: { preferredProvider?: string }) => {
            const door = opts?.preferredProvider ?? '?';
            h.calls.push({ prefer: door, model: req.model });
            const next = (h.plan[door] ?? ['ok']).shift() ?? 'ok';
            const fail = (words: string, category: string) => { throw new actual.AllProvidersFailedError('llm-chat', [`${door}: ${words}`], { category, retryable: category === 'rate_limited', retryAfterMs: 1 }); };
            if (next === 'credits') fail('OpenAI error (429): You have no credits remaining', 'rate_limited');
            if (next === 'key') fail('OpenAI error (401): Incorrect API key provided', 'auth_failed');
            if (next === 'access') fail('OpenAI error (404): The model `gpt-x` does not exist or you do not have access to it.', 'unknown');
            if (next === 'busy') fail('OpenAI error (429): Rate limit reached for requests', 'rate_limited');
            const text = readFileSync('src/__tests__/script-coherence/standin-quarter.techscript.json', 'utf8');
            return { provider: door, cost: 0.01, metadata: { text, model: req.model } };
        },
    };
});

import { NextRequest } from 'next/server';
import { readFileSync } from 'node:fs';
import { POST } from '@/app/api/technical-script/route';
import { _forgetDeadDoorsForTests } from '@/lib/studio-bridge/credit-switch';
import { postTechScript, techFailureWords, TechPostError } from '@/lib/technical-script/run';
import { modelErrorFromResponse } from '@/lib/assistant-director/ad-model-retry';
import { parseScreenplayTextToLines, cleanImportedLines } from '@/lib/screenplay-model';

const lines = () => cleanImportedLines(parseScreenplayTextToLines(readFileSync('src/__tests__/script-coherence/standin-quarter.fountain', 'utf8')))
    .map((l) => ({ id: l.id, type: l.type, text: l.text }));
const read = (llmKeys: Record<string, string>, brain?: string) => POST(new NextRequest('http://localhost/api/technical-script', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ lines: lines(), entities: [], llmKeys, ...(brain ? { brain } : {}) }),
}));
const both = { openaiKey: 'sk-test-not-real', anthropicKey: 'sk-ant-test-not-real' };

beforeEach(() => { h.calls = []; h.plan = {}; _forgetDeadDoorsForTests(); });

describe('1. Brain: Auto moves to the next brain the keys reach and says which', () => {
    it('OpenAI out of credits → Anthropic reads the script; the line names both; OpenAI asked once', async () => {
        h.plan['openai-llm'] = ['credits'];
        const res = await read(both);
        expect(res.status).toBe(200);
        const j = await res.json();
        expect(j.switched).toMatch(/^OpenAI is out of credits — using .+ via Anthropic now$/);
        expect(h.calls.filter((c) => c.prefer === 'openai-llm')).toHaveLength(1);
        expect(h.calls[h.calls.length - 1].prefer).toBe('anthropic-llm');
    });
    it('a bad key and no model access switch the same way, each in its own words', async () => {
        h.plan['openai-llm'] = ['key'];
        expect((await (await read(both)).json()).switched).toMatch(/^OpenAI says this key isn't valid — using .+ via Anthropic now$/);
        _forgetDeadDoorsForTests();
        h.plan['openai-llm'] = ['access'];
        expect((await (await read(both)).json()).switched).toMatch(/^Your OpenAI account can't use .+ — using .+ via Anthropic now$/);
    });
});

describe('2–3. A named brain never switches: the plain line + an offer of ONLY the brains the keys reach', () => {
    it('named OpenAI out of credits → 402, one call, offers = Anthropic only (no Google key → no Google)', async () => {
        h.plan['openai-llm'] = ['credits'];
        const res = await read(both, 'openai:gpt-5.5');
        expect(res.status).toBe(402);
        expect(h.calls).toHaveLength(1);
        const j = await res.json();
        expect(j.said).toMatch(/^OpenAI says your credits ran out\. Use .+ \(Anthropic\) instead\?$/);
        expect(j.offers.map((o: { brain: string }) => o.brain.split(':')[0])).toEqual(['anthropic']);
        expect(j.offers[0].brain).toMatch(/^anthropic:\S+$/);
        expect(j.retryable).toBe(false);
    });
    it('no other key → "none of your other keys can read scripts", no offers', async () => {
        h.plan['openai-llm'] = ['credits'];
        const j = await (await read({ openaiKey: 'sk-test-not-real' }, 'openai:gpt-5.5')).json();
        expect(j.said).toBe('OpenAI says your credits ran out, and none of your other keys can read scripts. Add a key in Settings → AI keys.');
        expect(j.offers).toEqual([]);
    });
    it('Auto with every brain dead → the same plain "none" line (never "add credits")', async () => {
        h.plan['openai-llm'] = ['credits'];
        h.plan['anthropic-llm'] = ['key'];
        const j = await (await read(both)).json();
        expect(j.said).toMatch(/^OpenAI says your credits ran out, and none of your other keys can read scripts\./);
    });
});

describe('4. Busy (a 429 that is not credits) = one short retry, then plain "busy"', () => {
    it('busy once → the same door answers on the retry (no switch)', async () => {
        h.plan['openai-llm'] = ['busy', 'ok'];
        const res = await read(both);
        expect(res.status).toBe(200);
        expect(h.calls.map((c) => c.prefer)).toEqual(['openai-llm', 'openai-llm']);
        expect((await res.json()).switched).toBeUndefined();
    });
    it('busy twice → 429 "OpenAI is busy", only two calls, not a credits line', async () => {
        h.plan['openai-llm'] = ['busy', 'busy'];
        const res = await read(both);
        expect(res.status).toBe(429);
        expect((await res.json()).error).toBe('OpenAI is busy right now — try again in a minute');
        expect(h.calls).toHaveLength(2);
    });
});

describe('5. The client shows the real reason, never a status number', () => {
    const answer = (status: number, body: string) => vi.stubGlobal('fetch', async () => new Response(body, { status }));
    it('a gateway HTML 502 → plain words without "502" or "answered"', async () => {
        answer(502, '<!DOCTYPE html><html>Bad gateway</html>');
        const e = await postTechScript({ lines: [], entities: [], projectId: 'p' }).catch((x) => x);
        expect(e).toBeInstanceOf(TechPostError);
        expect(e.message).not.toMatch(/502|answered/);
        expect(e.message).toMatch(/sent no reason/);
    });
    it('the server\'s plain line + offers come through as-is (script read and AD chat)', async () => {
        const body = { error: 'x', said: 'OpenAI says your credits ran out. Use Claude Opus 5.5 (Anthropic) instead?', offers: [{ brain: 'anthropic:claude-opus-5-5', label: 'Claude Opus 5.5', maker: 'Anthropic' }] };
        answer(402, JSON.stringify(body));
        const e = await postTechScript({ lines: [], entities: [], projectId: 'p' }).catch((x) => x);
        expect(e.message).toBe(body.said);
        expect(e.offers).toEqual(body.offers);
        const ad = modelErrorFromResponse(402, JSON.stringify(body));
        expect(ad.said).toBe(body.said);
        expect(ad.offers).toEqual(body.offers);
        expect(techFailureWords({ error: 'plain' })).toBe('plain');
    });
    it('the old status-number message is gone from the client', () => {
        expect(readFileSync('src/lib/technical-script/run.ts', 'utf8')).not.toMatch(/service answered \$\{res\.status\}/);
        expect(readFileSync('src/app/api/technical-script/route.ts', 'utf8')).not.toMatch(/status: 502|\? 422 : 502/);
    });
});
