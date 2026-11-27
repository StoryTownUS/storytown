/* AD-O1c — Observability → Conversations (owner only).
   - GET /api/observability/conversations: a plain 404 for signed-out / bad token / non-owner, and nothing is read.
   - The owner sees recorded sessions: "You" for his own, "Person 1234" for opted-in users (OBS-2) — never
     an e-mail, name or user id in the answer.
   - A session: the chat in order, each AD reply with its model call (job id + step index).
   - Part texts on demand by hash.
   - The view renders plain text + numbers, and the AD tab's job link list.
   No network, no keys. */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const OWNER_ID = '11111111-2222-4333-8444-555555555555';
const OTHER_ID = '99999999-2222-4333-8444-555555555555';
const SESSION_A = 'aaaaaaaa-2222-4333-8444-555555555555';
const SESSION_B = 'bbbbbbbb-2222-4333-8444-555555555555';
const JOB_A = '0f8fad5b-d9cb-469f-a165-70867728950e';
const JOB_B = '1f8fad5b-d9cb-469f-a165-70867728950e';
const HASH_V = 'a'.repeat(64);
const HASH_M = 'b'.repeat(64);

const h = vi.hoisted(() => ({
    users: {} as Record<string, { id: string; email: string }>,
    tables: {} as Record<string, Record<string, unknown>[]>,
    reads: [] as string[],
    readError: null as null | { message: string },
}));

vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        auth: {
            getUser: async (token: string) => {
                const u = h.users[token];
                return u ? { data: { user: u }, error: null } : { data: { user: null }, error: { message: 'invalid JWT' } };
            },
        },
        from: (table: string) => {
            let rows = [...(h.tables[table] ?? [])];
            const chain = {
                select: () => chain,
                gte: () => chain,
                order: () => chain,
                eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return chain; },
                in: async (c: string, vs: unknown[]) => {
                    h.reads.push(table);
                    if (h.readError) return { data: null, error: h.readError };
                    return { data: rows.filter((r) => vs.includes(r[c])), error: null };
                },
                range: async (a: number, b: number) => {
                    h.reads.push(table);
                    if (h.readError) return { data: null, error: h.readError };
                    return { data: rows.slice(a, b + 1), error: null };
                },
            };
            return chain;
        },
    }),
}));

import { GET } from '@/app/api/observability/conversations/route';
import { listConversations, conversationOf, whoLabel } from '@/lib/observability/conversations';
import { ConversationList, ConversationDetail, RecordedJobsList, when } from '@/app/observability/ConversationsView';
import { NextRequest } from 'next/server';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const sent = {
    parts: { voice: { h: HASH_V, n: 1100 }, character: null, operations: null, storyCraft: null, language: null, rulesAndTools: null, memory: null, pageContext: null },
    messages: [{ role: 'user', ref: { h: HASH_M, n: 13 } }],
    pageContextOn: null,
    tools: null,
};
const cameBack = { text: 'On it.', toolCalls: [{ tool: 'listScenes', args: {} }], usage: { provider: 'anthropic', model: 'm', inputTokens: 1200, outputTokens: 80, cachedInputTokens: 900, cost: 0.004, finish: 'stop' } };

function seed() {
    h.tables = {
        ad_model_calls: [
            { id: 'c1', user_id: OWNER_ID, created_at: '2026-11-05T10:00:05Z', session_id: SESSION_A, job_id: JOB_A, step_index: 0, project_id: 'p1', page: 'write', cost: 0.004, sent, came_back: cameBack },
            { id: 'c2', user_id: OTHER_ID, created_at: '2026-11-04T09:00:05Z', session_id: SESSION_B, job_id: JOB_B, step_index: 0, project_id: 'p9', page: 'write', cost: '0.01', sent, came_back: cameBack },
        ],
        ad_session_events: [
            { id: 'e1', user_id: OWNER_ID, session_id: SESSION_A, project_id: 'p1', seq: 1, kind: 'director-message', payload: { text: 'List my scenes' }, client_at: '2026-11-05T10:00:00Z' },
            { id: 'e2', user_id: OWNER_ID, session_id: SESSION_A, project_id: 'p1', seq: 2, kind: 'ad-reply', payload: { text: 'On it.', jobId: JOB_A, stepIndex: 0 }, client_at: '2026-11-05T10:00:06Z' },
            { id: 'e3', user_id: OWNER_ID, session_id: SESSION_A, project_id: 'p1', seq: 3, kind: 'tool-step', payload: { tool: 'listScenes', status: 'done' }, client_at: '2026-11-05T10:00:07Z' },
            { id: 'e4', user_id: OWNER_ID, session_id: SESSION_A, project_id: 'p1', seq: 4, kind: 'approval', payload: { tool: 'writeScene', decision: 'yes' }, client_at: '2026-11-05T10:00:08Z' },
            { id: 'e5', user_id: OWNER_ID, session_id: SESSION_A, project_id: 'p1', seq: 5, kind: 'verdict', payload: { verdict: 'good' }, client_at: '2026-11-05T10:00:09Z' },
        ],
        ad_prompt_parts: [{ hash: HASH_V, text: 'You are the AD.' }, { hash: HASH_M, text: 'List my scenes' }],
    };
}

const req = (token: string | null, qs = 'range=7d') => new NextRequest(`http://localhost/api/observability/conversations?${qs}`, {
    method: 'GET', headers: token ? { authorization: `Bearer ${token}` } : {},
});

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2026-11-05T12:00:00Z'));
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-SECRET';
    h.users = {
        'owner-token': { id: OWNER_ID, email: 'Owner@Example.com' },
        'other-token': { id: OTHER_ID, email: 'contributor@example.com' },
    };
    h.reads = [];
    h.readError = null;
    seed();
});

describe('GET /api/observability/conversations — owner only', () => {
    for (const [who, token] of [['signed out', null], ['a bad token', 'nope'], ['an opted-in contributor', 'other-token']] as const) {
        it(`404 for ${who}, and nothing is read`, async () => {
            for (const qs of ['range=7d', `session=${SESSION_A}`, `parts=${HASH_V}`]) {
                const res = await GET(req(token, qs));
                expect(res.status).toBe(404);
            }
            expect(h.reads).toEqual([]);
        });
    }

    it('the owner gets the list: "You" and "Person 1234", never an e-mail or user id', async () => {
        const res = await GET(req('owner-token'));
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.sessions).toHaveLength(2);
        expect(body.sessions[0]).toMatchObject({ sessionId: SESSION_A, who: 'You', jobs: 1, calls: 1, projectId: 'p1' });
        expect(body.sessions[1].who).toMatch(/^Person \d{4}$/);
        const raw = JSON.stringify(body);
        expect(raw).not.toContain(OTHER_ID);
        expect(raw).not.toContain(OWNER_ID);
        expect(raw).not.toMatch(/@/);
        expect(body.jobs.map((j: { jobId: string }) => j.jobId)).toEqual([JOB_A, JOB_B]);
    });

    it('a session: the chat in order, the AD reply carrying its model call', async () => {
        const body = await (await GET(req('owner-token', `session=${SESSION_A}`))).json();
        const c = body.conversation;
        expect(c.items.map((i: { kind: string }) => i.kind)).toEqual(['director-message', 'ad-reply', 'tool-step', 'approval', 'verdict']);
        expect(c.items[1].calls).toHaveLength(1);
        expect(c.items[1].calls[0]).toMatchObject({ jobId: JOB_A, stepIndex: 0, sent: { parts: { voice: { h: HASH_V, n: 1100 } } } });
        expect(c.unmatchedCalls).toEqual([]);
        expect(JSON.stringify(body)).not.toContain(OWNER_ID);
    });

    it('the exact part texts, by hash', async () => {
        const body = await (await GET(req('owner-token', `parts=${HASH_V},${HASH_M}`))).json();
        expect(body.parts).toEqual({ [HASH_V]: 'You are the AD.', [HASH_M]: 'List my scenes' });
        expect(body.missing).toEqual([]);
    });

    it('a deleted session (research turned off) says so plainly', async () => {
        h.tables.ad_model_calls = h.tables.ad_model_calls.filter((r) => r.user_id !== OTHER_ID);
        const res = await GET(req('owner-token', `session=${SESSION_B}`));
        expect(res.status).toBe(404);
        expect((await res.json()).error).toMatch(/turned research off/);
    });

    it('KEY-G2: ?user=<id> lists only that person (both reads filtered), and the id still never goes out', async () => {
        const res = await GET(req('owner-token', `range=7d&user=${OTHER_ID}`));
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.sessions.map((s: { sessionId: string }) => s.sessionId)).toEqual([SESSION_B]);
        expect(body.jobs.map((j: { jobId: string }) => j.jobId)).toEqual([JOB_B]);
        expect(JSON.stringify(body)).not.toContain(OTHER_ID);
        const mine = await (await GET(req('owner-token', `range=7d&user=${OWNER_ID}`))).json();
        expect(mine.sessions.map((s: { sessionId: string }) => s.sessionId)).toEqual([SESSION_A]);
        expect(mine.jobs.map((j: { jobId: string }) => j.jobId)).toEqual([JOB_A]);
    });

    it('KEY-G2: a user that is not one id is refused before anything is read', async () => {
        const res = await GET(req('owner-token', "range=7d&user=1' or 1=1"));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toBe('The person must be one user id.');
        expect(h.reads).toEqual([]);
    });

    it('bad input is refused with the real reason', async () => {
        expect((await (await GET(req('owner-token', 'session=nope'))).json()).error).toMatch(/one session id/);
        expect((await (await GET(req('owner-token', 'parts=xyz'))).json()).error).toMatch(/part hashes/);
        expect((await (await GET(req('owner-token', 'range=1y'))).json()).error).toMatch(/24h, 7d or 30d/);
    });

    it('a missing table names the migration to run, and never leaks the service key', async () => {
        h.readError = { message: "Could not find the table 'public.ad_model_calls' in the schema cache" };
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const res = await GET(req('owner-token'));
        expect(res.status).toBe(502);
        const raw = JSON.stringify(await res.json());
        expect(raw).toMatch(/018_ad_full_record\.sql/);
        expect(raw).not.toContain('service-role-SECRET');
        err.mockRestore();
    });
});

describe('the shaping (pure)', () => {
    it('the contributor label is stable, short and not the id', () => {
        const a = whoLabel(OTHER_ID, OWNER_ID);
        expect(a).toBe(whoLabel(OTHER_ID, OWNER_ID));
        expect(a).toMatch(/^Person \d{4}$/); // OBS-2: one name everywhere (was "Contributor <6 hex>")
        expect(a).not.toContain(OTHER_ID.slice(0, 6));
        expect(whoLabel(OWNER_ID, OWNER_ID)).toBe('You');
    });
    it('cost adds up per session, numbers stored as text are read', () => {
        seed();
        const { sessions } = listConversations(h.tables.ad_model_calls as never, h.tables.ad_session_events as never, OWNER_ID);
        expect(sessions.find((s) => s.sessionId === SESSION_B)!.cost).toBeCloseTo(0.01);
    });
    it('a call with no AD reply event is still shown (not lost)', () => {
        seed();
        const c = conversationOf(SESSION_B, [], h.tables.ad_model_calls as never, OWNER_ID)!;
        expect(c.items).toEqual([]);
        expect(c.unmatchedCalls).toHaveLength(1);
    });
});

describe('the view (DaVinci minimal: plain text + numbers)', () => {
    it('the list shows date, project, who, jobs, cost', () => {
        seed();
        const { sessions } = listConversations(h.tables.ad_model_calls as never, h.tables.ad_session_events as never, OWNER_ID);
        const html = renderToStaticMarkup(createElement(ConversationList, { sessions }));
        expect(html).toContain(when('2026-11-05T10:00:00Z')); // OBS-2: the viewer's own time zone
        expect(html).toContain('You');
        expect(html).toMatch(/Person \d{4}/);
        expect(html).toContain('p1');
        expect(html).toContain('Jobs');
        expect(html).toContain('Cost');
    });
    it('an empty list says who is recorded', () => {
        expect(renderToStaticMarkup(createElement(ConversationList, { sessions: [] }))).toMatch(/people who turned research on/);
    });
    it('a session shows the chat, "What was sent" with sizes, an opened part\'s exact text, and "What came back"', () => {
        seed();
        const conv = conversationOf(SESSION_A, h.tables.ad_session_events as never, h.tables.ad_model_calls as never, OWNER_ID)!;
        const html = renderToStaticMarkup(createElement(ConversationDetail, {
            conversation: conv,
            x: { texts: { [HASH_V]: 'You are the AD.' }, open: new Set([`c1:${HASH_V}`]) },
        }));
        expect(html).toContain('List my scenes');
        expect(html).toContain('What was sent');
        expect(html).toContain('1,100 chars');
        expect(html).toContain('You are the AD.');
        expect(html).toContain('What came back');
        expect(html).toContain('listScenes');
        expect(html).toMatch(/Approval/);
        expect(html).toMatch(/Verdict/);
        expect(html).not.toMatch(/<svg|<canvas/);
    });
    it('the AD tab lists jobs with a full record as links', () => {
        seed();
        const { jobs } = listConversations(h.tables.ad_model_calls as never, h.tables.ad_session_events as never, OWNER_ID);
        const html = renderToStaticMarkup(createElement(RecordedJobsList, { jobs }));
        expect(html).toContain('Jobs with a full record');
        expect(html.match(/data-testid="recorded-job-link"/g)).toHaveLength(2);
    });
    it('the page has the Conversations tab, and the AD tab links into it', () => {
        const src = readFileSync(join(process.cwd(), 'src/app/observability/ObservabilityClient.tsx'), 'utf8');
        // KEY-G2b: the triggers render from OBS_TABS (ObsTabsList); observability-layout.test renders them.
        expect(src).toMatch(/\{ id: 'conversations', label: 'People' \}/); // OBS-2
        expect(src).toMatch(/<ObsTabsList tab=\{tab\} \/>/);
        expect(src).toMatch(/<RecordedJobsLinks range=\{range\} onOpen=\{openSession\} \/>/);
    });
});
