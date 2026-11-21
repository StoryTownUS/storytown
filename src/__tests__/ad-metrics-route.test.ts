/* AD-O1a — the chat route writes ONE numbers-only 'model-call' row per AD model call, after the
   reply is ready, with the user's own token; the part sizes add up to the total; a failed insert
   never changes the reply. And POST /api/ad-metrics refuses text. No network, no keys. */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({
    afterTasks: [] as (() => unknown)[],
    inserts: [] as { table: string; rows: Record<string, unknown>[]; auth: string | undefined }[],
    insertError: null as null | { message: string },
    user: { id: '11111111-2222-4333-8444-555555555555' } as { id: string } | null,
    reply: 'Here is the plan for scene 2.',
}));

vi.mock('next/server', async (orig) => {
    const actual = await orig<typeof import('next/server')>();
    return { ...actual, after: (fn: () => unknown) => { h.afterTasks.push(fn); } };
});
vi.mock('@supabase/supabase-js', () => ({
    createClient: (_u: string, _k: string, opts?: { global?: { headers?: Record<string, string> } }) => ({
        auth: { getUser: async () => (h.user ? { data: { user: h.user }, error: null } : { data: { user: null }, error: { message: 'bad token' } }) },
        from: (table: string) => ({
            insert: async (rows: Record<string, unknown>[]) => {
                h.inserts.push({ table, rows, auth: opts?.global?.headers?.Authorization });
                return { error: h.insertError };
            },
        }),
    }),
}));
vi.mock('@/lib/studio-bridge', async (orig) => {
    const actual = await orig<typeof import('@/lib/studio-bridge')>();
    return {
        ...actual,
        route: async () => ({
            provider: 'anthropic-llm',
            cost: 0.0123,
            metadata: { text: h.reply, finishReason: 'end_turn', inputTokens: 9000, outputTokens: 120, cachedInputTokens: 8000, model: 'claude-opus-5-5' },
        }),
    };
});

import { POST as chatPOST } from '@/app/api/chat/open-thought/route';
import { POST as metricsPOST } from '@/app/api/ad-metrics/route';
import { buildADDirective } from '@/lib/assistant-director/ad-protocol';
import { PROMPT_PARTS } from '@/lib/assistant-director/ad-metrics';
import { NextRequest } from 'next/server';

const JOB = '0f8fad5b-d9cb-469f-a165-70867728950e';
const DIRECTOR = 'Ana opens the letter and the camera pushes in slowly toward her face';

function chatReq(page: string, token: string | null = 'user-token', extra: Record<string, unknown> = {}) {
    return new NextRequest('http://localhost/api/chat/open-thought', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
            messages: [{ role: 'user', content: DIRECTOR }, { role: 'assistant', content: 'Got it — a slow push-in.' }, { role: 'user', content: 'Yes, and keep it warm.' }],
            llmKeys: { anthropicKey: 'sk-test-not-real' },
            pageContext: `Page: ${page}\nScene 2 is open, 4 shots.`,
            projectSummary: 'The Letter',
            adDirective: buildADDirective(page, []),
            persona: { name: 'Mara', presentation: 'she', notes: 'calm and dry' },
            adPage: page,
            adLoadedAreas: [],
            adJobId: JOB,
            adStepIndex: 2,
            adProjectId: 'proj_abc123',
            ...extra,
        }),
    });
}

async function runAfter() { for (const t of h.afterTasks.splice(0)) await t(); }

/** Every string anywhere in a row (keys excluded). */
function strings(v: unknown, out: string[] = []): string[] {
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
    else if (v && typeof v === 'object') Object.values(v).forEach((x) => strings(x, out));
    return out;
}

beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';
    h.afterTasks = []; h.inserts = []; h.insertError = null; h.user = { id: '11111111-2222-4333-8444-555555555555' };
});

describe('chat route → one model-call row per call', () => {
    it('writes after the reply, with the user token, numbers only, parts summing to the total', async () => {
        const res = await chatPOST(chatReq('coverage'));
        expect(await res.text()).toBe(h.reply);
        expect(h.inserts, 'nothing is written before the reply is out').toHaveLength(0);
        await runAfter();
        expect(h.inserts).toHaveLength(1);
        const { table, rows, auth } = h.inserts[0];
        expect(table).toBe('ad_metrics');
        expect(auth).toBe('Bearer user-token');
        expect(rows).toHaveLength(1);
        const row = rows[0] as { user_id: string; kind: string; job_id: string; page: string; project_id: string; payload: Record<string, unknown> };
        expect(row).toMatchObject({ kind: 'model-call', user_id: h.user!.id, job_id: JOB, page: 'coverage', project_id: 'proj_abc123' });
        expect(row.payload).toMatchObject({
            provider: 'anthropic-llm', brain: 'direct', inputTokens: 9000, cachedInputTokens: 8000, outputTokens: 120,
            cost: 0.0123, finish: 'end_turn', stepIndex: 2,
        });
        // the part sizes add up to the total (±1%) — and the total is what was really sent
        const chars = row.payload.chars as Record<string, number>;
        for (const k of PROMPT_PARTS) expect(typeof chars[k], k).toBe('number');
        expect(chars.memory).toBe(0);
        const sum = PROMPT_PARTS.reduce((a, k) => a + chars[k], 0);
        expect(Math.abs(sum - chars.total)).toBeLessThanOrEqual(chars.total * 0.01);
        const usage = JSON.parse(res.headers.get('X-AD-Usage')!);
        expect(chars.voice + chars.character + chars.operations + chars.storyCraft + chars.language + chars.rulesAndTools).toBe(usage.systemChars);
        expect(chars.history).toBe(usage.messageChars);
        expect(chars.pageContext).toBeGreaterThan(0);
        expect(chars.character).toBeGreaterThan(0);
        expect(chars.rulesAndTools).toBeGreaterThan(1000);
        // PRIVACY: no string longer than 40 characters anywhere in the row; none of the chat's words
        const long = strings(row).filter((s) => s.length > 40);
        expect(long).toEqual([]);
        const flat = JSON.stringify(row);
        for (const w of ['Ana', 'letter', 'warm', 'Mara', 'calm', 'Scene 2', 'The Letter', 'plan']) expect(flat).not.toContain(w);
    });

    it('a failed insert never changes the reply — it is loud in the server log instead', async () => {
        h.insertError = { message: 'relation "ad_metrics" does not exist' };
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const res = await chatPOST(chatReq('welcome'));
        expect(res.status).toBe(200);
        expect(await res.text()).toBe(h.reply);
        await runAfter();
        expect(err.mock.calls.some((c) => /model-call row not saved: .*not set up/.test(String(c[0])))).toBe(true);
        err.mockRestore();
    });

    it('a sign-in that fails to check never changes the reply either', async () => {
        h.user = null;
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const res = await chatPOST(chatReq('welcome'));
        expect(await res.text()).toBe(h.reply);
        await runAfter();
        expect(h.inserts).toHaveLength(0);
        expect(err.mock.calls.some((c) => String(c[0]).includes('model-call row not saved'))).toBe(true);
        err.mockRestore();
    });

    it('signed out → no row, reply unchanged', async () => {
        const res = await chatPOST(chatReq('welcome', null));
        expect(await res.text()).toBe(h.reply);
        await runAfter();
        expect(h.inserts).toHaveLength(0);
    });

    it('a free-text job id / page / project is dropped to null, never stored', async () => {
        await chatPOST(chatReq('coverage', 'user-token', { adJobId: DIRECTOR, adPage: DIRECTOR, adProjectId: DIRECTOR }));
        await runAfter();
        const row = h.inserts[0].rows[0];
        expect(row).toMatchObject({ job_id: null, page: null, project_id: null });
    });
});

function metricsReq(events: unknown, token: string | null = 'user-token') {
    return new NextRequest('http://localhost/api/ad-metrics', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ events }),
    });
}

describe('POST /api/ad-metrics', () => {
    const jobEnd = { kind: 'job-end', jobId: JOB, projectId: 'proj_abc123', page: 'coverage', payload: { steps: 4, durationMs: 18000, outcome: 'done', approvalsAsked: 1, approvalsDeclined: 0 } };

    it('writes a job batch as the user (RLS), numbers only', async () => {
        const res = await metricsPOST(metricsReq([
            { kind: 'repeat', jobId: JOB, projectId: 'proj_abc123', page: 'coverage', payload: { match: 'ya-te-dije' } },
            { kind: 'honesty-catch', jobId: JOB, projectId: 'proj_abc123', page: 'coverage', payload: { rule: 'false-success' } },
            jobEnd,
        ]));
        expect(await res.json()).toEqual({ ok: true, written: 3 });
        const { rows, auth } = h.inserts[0];
        expect(auth).toBe('Bearer user-token');
        expect(rows.map((r) => r.kind)).toEqual(['repeat', 'honesty-catch', 'job-end']);
        expect(rows.every((r) => r.user_id === h.user!.id)).toBe(true);
        expect(strings(rows).filter((s) => s.length > 40)).toEqual([]);
    });

    it('refuses text, an unknown field, a model-call from the app, and the whole batch with it', async () => {
        for (const bad of [
            { ...jobEnd, payload: { ...jobEnd.payload, note: DIRECTOR } },
            { ...jobEnd, payload: { ...jobEnd.payload, outcome: DIRECTOR } },
            { kind: 'verdict', payload: { good: true, why: DIRECTOR } },
            { kind: 'repeat', payload: { match: DIRECTOR } },
            { kind: 'model-call', payload: { provider: 'x', brain: 'direct', inputTokens: 1, cachedInputTokens: 0, outputTokens: 1, chars: {} } },
            { ...jobEnd, message: DIRECTOR },
        ]) {
            const res = await metricsPOST(metricsReq([jobEnd, bad]));
            expect(res.status, JSON.stringify(bad).slice(0, 60)).toBe(400);
            const body = await res.json();
            expect(body.ok).toBe(false);
            expect(body.error).toMatch(/Event 2 refused: /); // the real reason, never a generic error
        }
        expect(h.inserts).toHaveLength(0);
    });

    it('signed out → 401 with the reason', async () => {
        const res = await metricsPOST(metricsReq([jobEnd], null));
        expect(res.status).toBe(401);
        expect((await res.json()).error).toMatch(/Not signed in/);
    });

    it('the table missing → the real reason back', async () => {
        h.insertError = { message: 'Could not find the table public.ad_metrics in the schema cache' };
        const res = await metricsPOST(metricsReq([jobEnd]));
        expect(res.status).toBe(502);
        expect((await res.json()).error).toMatch(/017_ad_metrics\.sql/);
    });
});

// USAGE-BRAIN (owner 2026-11-11): the AD brain turn is ONE Settings → Usage row (usage_events), empty answers too.
describe('chat route → one usage_events row per brain turn', () => {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const jwt = `${b64({ alg: 'none' })}.${b64({ sub: '11111111-2222-4333-8444-555555555555' })}.sig`;
    const usageRows = () => h.inserts.filter((i) => i.table === 'usage_events').flatMap((i) => i.rows ?? [i as unknown as Record<string, unknown>]);

    it('a paid answer writes task assistant-director:<level> (Auto), the door, the model and the real cost', async () => {
        h.reply = 'Here is the plan for scene 2.';
        const res = await chatPOST(chatReq('coverage', jwt));
        expect(res.status).toBe(200);
        await runAfter();
        const rows = usageRows();
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ channel: 'text', task: 'assistant-director:working', provider: 'anthropic-llm', est_cost: 0.0123, success: true, project_id: 'proj_abc123' });
        expect(typeof rows[0].model).toBe('string');
    });

    it('an empty (paid) answer still writes its row, marked failed, cost kept', async () => {
        h.reply = '';
        const res = await chatPOST(chatReq('coverage', jwt));
        expect(res.status).toBe(502);
        await runAfter();
        const rows = usageRows();
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ task: 'assistant-director:working', est_cost: 0.0123, success: false });
        h.reply = 'Here is the plan for scene 2.';
    });
});
