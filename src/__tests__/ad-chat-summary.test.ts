/* AD-M1 — the written summary of the older AD chat (ad-chat-summary.ts + /api/ad-chat-summary).
   Covers: due every 20 dropped entries; ≤500 words enforced; a tool call and its result never split;
   goes through the Studio Bridge route() (mocked) with the cheapest model on the user's own key;
   Usage + the 'memory' metric row; failure → loud bell + droppedNote (the chat goes on);
   sent as "SUMMARY OF EARLIER CHAT (written by the app): …" in place of droppedNote. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import type { ADTurn, ADChatSummary } from '@/stores/ad-conversation-store';

const h = vi.hoisted(() => ({
    afterTasks: [] as (() => unknown)[],
    route: vi.fn(),
    providers: [] as { id: string }[],
    usage: vi.fn(),
    metric: vi.fn(),
}));
vi.mock('next/server', async (orig) => {
    const actual = await orig<typeof import('next/server')>();
    return { ...actual, after: (fn: () => unknown) => { h.afterTasks.push(fn); } };
});
vi.mock('@/lib/studio-bridge', () => ({ route: h.route, AllProvidersFailedError: class AllProvidersFailedError extends Error {} }));
vi.mock('@/lib/studio-bridge/registry', () => ({
    getVerifiedProvidersForCapability: () => h.providers,
    // the shared out-of-credits switch (credit-switch.ts) names the maker + hashes the door's key
    getProviderById: (id: string) => (id === 'openai-llm' ? { id, organization: 'OpenAI', auth: { envVar: 'OPENAI_API_KEY' } } : undefined),
}));
// USAGE-BRAIN: the route writes through recordTextUsage (the one text door) — seen here in the ledger's own words.
vi.mock('@/lib/usage-recorder', () => ({
    recordUsageToSupabase: h.usage,
    recordTextUsage: (req: unknown, u: { task: string; provider: string; model?: string | null; cost?: number | null; success: boolean; projectId?: string }) =>
        h.usage(req, { channel: 'text', task: u.task, provider: u.provider, model: u.model ?? undefined, estimatedCost: u.cost ?? 0, success: u.success, projectId: u.projectId }),
}));
vi.mock('@/lib/assistant-director/ad-metrics-server', () => ({
    bearerOf: (req: Request) => (req.headers.get('authorization') ?? '').replace(/^Bearer /, ''),
    recordADMetricRow: h.metric,
}));

import {
    SUMMARY_EVERY, SUMMARY_MAX_WORDS, summaryDue, wholeExchanges, transcriptOf, clampWords, wordCount,
    ensureSummary, usableSummary, SUMMARY_SYSTEM, _resetSummaryFailuresForTests, type SummaryDeps,
} from '@/lib/assistant-director/ad-chat-summary';
import { sendWindow, summaryNote, droppedNote, SUMMARY_PREFIX } from '@/lib/assistant-director/ad-send-order';
import { cheapestSummaryModel, keyBagOf } from '@/lib/assistant-director/ad-chat-summary-server';
import { POST } from '@/app/api/ad-chat-summary/route';
import { checkMetricPayload, checkMetricEvent } from '@/lib/assistant-director/ad-metrics';

const dir = (seq: number, content: string): ADTurn => ({ role: 'user', content, seq });
const ad = (seq: number, content: string, action?: ADTurn['action']): ADTurn => ({ role: 'assistant', content, seq, ...(action ? { action } : {}) });
const result = (seq: number, content: string): ADTurn => ({ role: 'user', content, seq, hidden: true });

/** A fixture chat: the director asks, the AD runs a step, the studio answers, the AD reports. */
function fixtureChat(exchanges: number): ADTurn[] {
    const out: ADTurn[] = [];
    let s = 0;
    for (let i = 0; i < exchanges; i++) {
        out.push(dir(s++, i === 0 ? 'Make the rain scene darker, I like low-key light.' : `Next: shot ${i + 1}, keep it handheld.`));
        out.push(ad(s++, `Setting shot ${i + 1} to handheld.`, { ok: true, message: `Shot ${i + 1} updated` } as ADTurn['action']));
        out.push(result(s++, `STUDIO RESULT: shot ${i + 1} saved.`));
        out.push(ad(s++, `Done — shot ${i + 1} is handheld. Want a picture?`));
    }
    return out;
}

beforeEach(() => {
    _resetSummaryFailuresForTests();
    h.afterTasks.length = 0;
    h.route.mockReset(); h.usage.mockReset(); h.metric.mockReset();
    h.providers = [];
});

describe('when a summary is due: every 20 dropped entries', () => {
    it('not before 20 uncovered dropped entries; then every 20 more', () => {
        expect(summaryDue(null, null, 0)).toBe(false);
        expect(summaryDue(18, null, 0)).toBe(false);          // 19 dropped (0..18)
        expect(summaryDue(19, null, 0)).toBe(true);           // 20 dropped
        const s: ADChatSummary = { text: 'x', coversThroughSeq: 19, words: 1 };
        expect(summaryDue(38, s, 0)).toBe(false);
        expect(summaryDue(39, s, 0)).toBe(true);
        expect(SUMMARY_EVERY).toBe(20);
    });

    it('after Clear the numbering starts at the new chat (an old chat\'s summary is not used)', () => {
        const old: ADChatSummary = { text: 'old chat', coversThroughSeq: 30, words: 2 };
        expect(usableSummary(old, 50)).toBeNull();
        expect(summaryDue(68, null, 50)).toBe(false);
        expect(summaryDue(69, null, 50)).toBe(true);
    });

    it('sendWindow reports the last dropped number, counting older entries that live only in the cloud', () => {
        const turns = fixtureChat(15).map((t) => ({ ...t, seq: (t.seq as number) + 100 }));
        const w = sendWindow(turns, 100);
        expect(w.dropped).toBeGreaterThanOrEqual(100);
        expect(w.droppedThroughSeq).toBe((w.kept[0].seq as number) - 1);
        expect(w.kept[0].role).toBe('user');
        expect(w.kept[0].hidden).toBeFalsy();
    });
});

describe('the rules', () => {
    it('≤500 words enforced, cut at a full sentence when one is near', () => {
        const long = Array.from({ length: 120 }, (_, i) => `Sentence number ${i} has six words.`).join(' ');
        expect(wordCount(long)).toBe(720);
        const c = clampWords(long);
        expect(wordCount(c)).toBeLessThanOrEqual(SUMMARY_MAX_WORDS);
        expect(c.endsWith('.')).toBe(true);
        expect(clampWords('short one.')).toBe('short one.');
        expect(SUMMARY_SYSTEM).toMatch(/at most 500 words/);
        expect(SUMMARY_SYSTEM).toMatch(/never invent/);
        expect(SUMMARY_SYSTEM).toMatch(/decisions/i);
        expect(SUMMARY_SYSTEM).toMatch(/preferences/i);
        expect(SUMMARY_SYSTEM).toMatch(/open questions/i);
        expect(SUMMARY_SYSTEM).toMatch(/built or changed/i);
    });

    it('a tool call is never split from its result: the input ends before a director message', () => {
        const chat = fixtureChat(3); // 0..11, director at 0,4,8
        // dropped through 9 (mid-exchange: 8 dir, 9 AD call; result 10 would be cut off) → back to 7
        const safe = wholeExchanges(chat.slice(0, 10), chat[10]);
        expect(safe.map((t) => t.seq)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
        // the next entry is a director message → the whole slice is safe
        expect(wholeExchanges(chat.slice(0, 8), chat[8])).toHaveLength(8);
        // the transcript keeps a step and its result in ONE paragraph
        const paragraphs = transcriptOf(safe).split('\n\n');
        expect(paragraphs).toHaveLength(2);
        expect(paragraphs[0]).toMatch(/AD: Setting shot 1.*\[done: Shot 1 updated\][\s\S]*Studio \(result of the AD's step\): STUDIO RESULT: shot 1 saved/);
    });
});

/* ─── The client step ─── */
function deps(chat: ADTurn[], over: Partial<SummaryDeps> = {}) {
    const bell = vi.fn();
    const saved: ADChatSummary[] = [];
    const post = vi.fn(async (b: { previous: string | null; transcript: string }) => ({
        text: `Decisions: low-key light for the rain scene. (${b.transcript.split('\n\n').length} exchanges)`,
        words: 9, inputTokens: 800, outputTokens: 40, cost: 0.0002, model: 'm', provider: 'p',
    }));
    const d: SummaryDeps = {
        post,
        entries: async (_p, from, to) => chat.filter((t) => (t.seq as number) >= from && (t.seq as number) <= to),
        entryAfter: (_p, seq) => chat.find((t) => (t.seq as number) > seq) ?? null,
        save: async (_p, s) => { saved.push(s); },
        llmKeys: () => ({ openaiKey: 'sk-user' }),
        bell,
        ...over,
    };
    return { d, bell, saved, post };
}

describe('ensureSummary', () => {
    it('due → one call with the previous summary + only the newly dropped exchanges; saved; sent in place of droppedNote', async () => {
        const chat = fixtureChat(15); // 60 entries
        const prev: ADChatSummary = { text: 'Earlier: the director wants a moody thriller.', coversThroughSeq: 19, words: 7 };
        const { d, saved, post } = deps(chat);
        const s = await ensureSummary({ projectId: 'p1', droppedThroughSeq: 39, summary: prev, panelStart: 0 }, d);
        expect(post).toHaveBeenCalledTimes(1);
        const body = post.mock.calls[0][0];
        expect(body.previous).toBe(prev.text);
        expect(body.transcript).toMatch(/^Director: Next: shot 6/);     // starts at seq 20
        expect(body.transcript).not.toMatch(/shot 5,/);
        expect(s?.coversThroughSeq).toBe(39);
        expect(saved).toEqual([s]);
        const note = summaryNote(s!.text, 0);
        expect(note.startsWith('SUMMARY OF EARLIER CHAT (written by the app): ')).toBe(true);
        expect(SUMMARY_PREFIX).toBe('SUMMARY OF EARLIER CHAT (written by the app): ');
        expect(note).not.toContain(droppedNote(40));
    });

    it('not due → no call, the existing summary is reused', async () => {
        const { d, post } = deps(fixtureChat(10));
        const prev: ADChatSummary = { text: 'x', coversThroughSeq: 19, words: 1 };
        expect(await ensureSummary({ projectId: 'p1', droppedThroughSeq: 25, summary: prev, panelStart: 0 }, d)).toBe(prev);
        expect(post).not.toHaveBeenCalled();
    });

    it('failure (no key / model error) → a loud bell with the real reason; null → droppedNote; the chat goes on; no retry storm', async () => {
        const { d, bell, post } = deps(fixtureChat(10), {
            post: vi.fn(async () => { throw new Error('no AI key is set up for writing text (add one in Settings → Keys)'); }),
        });
        const s = await ensureSummary({ projectId: 'p1', droppedThroughSeq: 19, summary: null, panelStart: 0 }, d);
        expect(s).toBeNull();
        expect(bell).toHaveBeenCalledWith(expect.stringContaining('no AI key is set up'), 'error');
        expect(bell.mock.calls[0][0]).not.toMatch(/an error occurred|try again/i);
        // the next message does not call again at once (it waits for 20 more dropped entries)
        await ensureSummary({ projectId: 'p1', droppedThroughSeq: 21, summary: null, panelStart: 0 }, d);
        expect((d.post as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(1);
        void post;
    });

    it('an overlong answer is cut to 500 words before it is kept', async () => {
        const huge = Array.from({ length: 900 }, () => 'word').join(' ');
        const { d } = deps(fixtureChat(10), { post: vi.fn(async () => ({ text: huge, words: 900, inputTokens: 1, outputTokens: 1, cost: 0, model: 'm', provider: 'p' })) });
        const s = await ensureSummary({ projectId: 'p1', droppedThroughSeq: 19, summary: null, panelStart: 0 }, d);
        expect(s!.words).toBeLessThanOrEqual(500);
        expect(wordCount(s!.text)).toBeLessThanOrEqual(500);
    });
});

/* ─── The route: through route(), cheapest model, BYOK, Usage + metric ─── */
const req = (body: unknown, token = 'tok') => new NextRequest('http://localhost/api/ad-chat-summary', {
    method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
});

describe('/api/ad-chat-summary', () => {
    it('picks the cheapest text model the user\'s keys reach (a local model only when nothing else)', () => {
        h.providers = [{ id: 'anthropic-llm' }, { id: 'openai-llm' }, { id: 'ollama-llm' }];
        const pick = cheapestSummaryModel(keyBagOf({ anthropicKey: 'a', openaiKey: 'o', ollamaBaseUrl: 'http://x' }))!;
        expect(pick.providerId).not.toBe('ollama-llm');
        h.providers = [{ id: 'ollama-llm' }];
        expect(cheapestSummaryModel({})!.providerId).toBe('ollama-llm');
        h.providers = [];
        expect(cheapestSummaryModel({})).toBeNull();
    });

    it('goes THROUGH route() with the user\'s own key bag; records Usage and a memory metric row', async () => {
        h.providers = [{ id: 'openai-llm' }];
        h.route.mockResolvedValue({ provider: 'openai-llm', cost: 0.00031, metadata: { text: 'Decisions: low-key light.', model: 'gpt-x', inputTokens: 1200, outputTokens: 30 } });
        const res = await POST(req({ previous: null, transcript: 'Director: darker please', projectId: 'p1', llmKeys: { openaiKey: 'sk-user' } }));
        expect(res.status).toBe(200);
        const j = await res.json();
        expect(j).toMatchObject({ text: 'Decisions: low-key light.', words: 3, inputTokens: 1200, cost: 0.00031 });
        expect(h.route).toHaveBeenCalledTimes(1);
        const [llmReq, keyBag, opts] = h.route.mock.calls[0];
        expect(llmReq).toMatchObject({ type: 'llm', capability: 'llm-chat' });
        expect(llmReq.system).toBe(SUMMARY_SYSTEM);
        expect(keyBag).toEqual({ OPENAI_API_KEY: 'sk-user' });   // the user's key, from the request
        expect(opts).toEqual({ preferredProvider: 'openai-llm' });
        for (const t of h.afterTasks) await t();
        expect(h.usage).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ task: 'ad-chat-summary', estimatedCost: 0.00031, success: true }));
        expect(h.metric).toHaveBeenCalledWith('tok', expect.objectContaining({ kind: 'memory', payload: expect.objectContaining({ event: 'summary', words: 3, inputTokens: 1200, cost: 0.00031 }) }));
    });

    it('no key → 400 with the real reason, route() never called', async () => {
        const res = await POST(req({ transcript: 'Director: hi', llmKeys: {} }));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toMatch(/no AI key/);
        expect(h.route).not.toHaveBeenCalled();
    });

    it('a model error comes back with its real words (500, never 502)', async () => {
        h.providers = [{ id: 'openai-llm' }];
        h.route.mockRejectedValue(new Error('OpenAI: the model is overloaded'));
        const res = await POST(req({ transcript: 'Director: hi', llmKeys: { openaiKey: 'sk' } }));
        expect(res.status).toBe(500);
        expect((await res.json()).error).toBe('OpenAI: the model is overloaded');
    });

    it('out of credits goes through the SHARED switch: nothing else to try → 402, plain line, the maker\'s words in detail', async () => {
        const { _forgetDeadDoorsForTests } = await import('@/lib/studio-bridge/credit-switch');
        _forgetDeadDoorsForTests();
        h.providers = [{ id: 'openai-llm' }];
        h.route.mockRejectedValue(new Error('OpenAI: insufficient_quota'));
        const res = await POST(req({ transcript: 'Director: hi', llmKeys: { openaiKey: 'sk' } }));
        expect(res.status).toBe(402);
        const j = await res.json();
        expect(j).toMatchObject({ category: 'insufficient_credits', retryable: false, detail: 'OpenAI: insufficient_quota' });
        expect(j.error).toMatch(/OpenAI/);
    });

    it('the route file reads no env keys', async () => {
        const fs = await import('node:fs');
        for (const f of ['src/app/api/ad-chat-summary/route.ts', 'src/lib/assistant-director/ad-chat-summary-server.ts', 'src/lib/assistant-director/ad-chat-summary.ts']) {
            expect(fs.readFileSync(f, 'utf8')).not.toMatch(/process\.env/);
        }
    });

    it('the memory metric payload passes the O1a allow-list', () => {
        expect(checkMetricPayload('memory', { event: 'summary', words: 120, inputTokens: 900, outputTokens: 150, cost: 0.0004, model: 'gpt-x', provider: 'openai-llm' }).ok).toBe(true);
        expect(checkMetricPayload('memory', { event: 'summary', words: 120, inputTokens: 900, cost: null }).ok).toBe(true);
        expect(checkMetricPayload('memory', { event: 'gossip', words: 1, inputTokens: 1, cost: 0 }).ok).toBe(false);
        expect(checkMetricPayload('memory', { event: 'summary', words: 1, inputTokens: 1, cost: 0, text: 'leak' }).ok).toBe(false);
        // the app can't send a 'memory' row itself (the cost is written by the server, after the real call)
        expect(checkMetricEvent({ kind: 'memory', payload: { event: 'summary', words: 1, inputTokens: 1, cost: 0 } }).ok).toBe(false);
    });
});
