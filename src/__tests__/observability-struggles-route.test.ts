/* OBS-3 — GET /api/observability/ad-struggles: owner-only (plain 404 for anyone else, nothing read), computed
   from the stored AD record; a failed read says why (never an empty list that reads as "no problems");
   no user id or research-off words go out. No network, no keys. */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const OWNER_ID = '11111111-2222-4333-8444-555555555555';
const OTHER_ID = '99999999-2222-4333-8444-555555555555';
const P_FILM = 'f1f1f1f1-2222-4333-8444-555555555555';
const S1 = 'a1a1a1a1-2222-4333-8444-555555555555';
const S2 = 'a2a2a2a2-2222-4333-8444-555555555555';

const h = vi.hoisted(() => ({
    users: {} as Record<string, { id: string; email: string; user_metadata?: Record<string, unknown> }>,
    tables: {} as Record<string, Record<string, unknown>[]>,
    reads: [] as string[],
    failTable: null as null | string,
}));

vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        auth: {
            getUser: async (token: string) => {
                const u = h.users[token];
                return u ? { data: { user: u }, error: null } : { data: { user: null }, error: { message: 'invalid JWT' } };
            },
            admin: {
                getUserById: async (id: string) => {
                    const u = Object.values(h.users).find((x) => x.id === id);
                    return u ? { data: { user: u }, error: null } : { data: { user: null }, error: { message: 'User not found' } };
                },
            },
        },
        from: (table: string) => {
            let rows = [...(h.tables[table] ?? [])];
            const result = () => {
                h.reads.push(table);
                return h.failTable === table
                    ? { data: null, error: { message: `permission denied for table ${table}` } }
                    : { data: rows, error: null };
            };
            const chain = {
                select: () => chain,
                gte: () => chain,
                order: () => chain,
                eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return chain; },
                in: (c: string, vs: unknown[]) => { rows = rows.filter((r) => vs.includes(r[c])); return chain; },
                range: async (a: number, b: number) => { const r = result(); return r.data ? { data: r.data.slice(a, b + 1), error: null } : r; },
                then: (ok: (v: unknown) => unknown) => Promise.resolve(result()).then(ok),
            };
            return chain;
        },
    }),
}));

import { GET } from '@/app/api/observability/ad-struggles/route';
import { personLabel } from '@/lib/observability/conversations';
import { NextRequest } from 'next/server';

const ev = (user: string, session: string, seq: number, kind: string, payload: Record<string, unknown>, at: string) =>
    ({ id: `e-${session}-${seq}`, user_id: user, session_id: session, project_id: P_FILM, seq, kind, payload, client_at: at });

function seed() {
    h.tables = {
        ad_session_events: [
            ev(OWNER_ID, S1, 1, 'director-message', { text: 'upscale shot 2' }, '2026-11-05T10:00:00Z'),
            ev(OWNER_ID, S1, 2, 'tool-step', { tool: 'makeToolCard', label: 'Make a tool card', ok: false, message: 'Needs a clip first.', errorKind: 'missing-input' }, '2026-11-05T10:00:10Z'),
            ev(OTHER_ID, S2, 1, 'ad-reply', { text: 'I cannot open their secret heist file.', jobId: 'J2', stepIndex: 0 }, '2026-11-05T09:00:00Z'),
        ],
        ad_model_calls: [],
        ad_metrics: [{ created_at: '2026-11-05T10:01:00Z', user_id: OWNER_ID, job_id: 'J1', project_id: P_FILM, kind: 'job-end', payload: { outcome: 'error', steps: 1 } }],
        projects: [{ id: P_FILM, title: 'The Long Night' }],
        user_tiers: [{ id: OWNER_ID, research_consent: false }, { id: OTHER_ID, research_consent: false }],
    };
}

const req = (token: string | null, qs = 'range=7d') => new NextRequest(`http://localhost/api/observability/ad-struggles?${qs}`, {
    method: 'GET', headers: token ? { authorization: `Bearer ${token}` } : {},
});

beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-SECRET';
    h.users = {
        'owner-token': { id: OWNER_ID, email: 'Owner@Example.com', user_metadata: { full_name: 'the owner' } },
        'other-token': { id: OTHER_ID, email: 'contributor@example.com' },
    };
    h.reads = [];
    h.failTable = null;
    seed();
});

describe('GET /api/observability/ad-struggles', () => {
    it('a non-owner gets the plain 404 and nothing is read', async () => {
        for (const token of [null, 'nope', 'other-token']) expect((await GET(req(token))).status).toBe(404);
        expect(h.reads).toEqual([]);
    });

    it('the owner gets the lines (newest first), totals and top tools; research-off words and ids never go out', async () => {
        const res = await GET(req('owner-token'));
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.lines.map((l: { kind: string }) => l.kind)).toEqual(['stopped', 'tool-failed', 'cant']);
        expect(body.lines[1]).toMatchObject({ person: 'the owner (you)', project: 'The Long Night', sessionId: S1, anchor: 'turn-2', text: 'Make a tool card failed — Needs a clip first.' });
        expect(body.lines[0]).toMatchObject({ text: 'Ended in an error', sessionId: S1, anchor: 'turn-2' });
        expect(body.lines[2].person).toBe(personLabel(OTHER_ID));
        expect(body.totals).toEqual({ 'tool-failed': 1, garbled: 0, cant: 1, 'asked-again': 0, stopped: 1 });
        expect(body.topTools).toEqual([expect.objectContaining({ label: 'Make a tool card', failures: 1 })]);
        const raw = JSON.stringify(body);
        expect(raw).not.toContain('heist');
        expect(raw).not.toContain(OWNER_ID);
        expect(raw).not.toContain(OTHER_ID);
        expect(raw).not.toContain('SECRET');
    });

    it('a failed read answers with the real reason, never an empty "no problems" list', async () => {
        for (const t of ['ad_session_events', 'ad_model_calls', 'ad_metrics']) {
            h.failTable = t;
            const res = await GET(req('owner-token'));
            expect(res.status).toBe(502);
            const body = await res.json();
            expect(body.ok).toBe(false);
            expect(body.error).toBe(`The StoryTown cloud refused the read of ${t}: permission denied for table ${t}`);
            expect(body.lines).toBeUndefined();
        }
    });

    it('a failed project-name read keeps the lines and says why', async () => {
        h.failTable = 'projects';
        const body = await (await GET(req('owner-token'))).json();
        expect(body.ok).toBe(true);
        expect(body.lines).toHaveLength(3);
        expect(body.notes).toEqual(['The project names could not be read: permission denied for table projects']);
    });

    it('a bad range is refused plainly', async () => {
        const res = await GET(req('owner-token', 'range=1y'));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toContain('24h, 7d or 30d');
    });
});
