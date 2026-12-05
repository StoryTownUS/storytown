/* obs-authorship — GET /api/observability/authorship: owner-only (plain 404, nothing read), counts + times only
   (never a hash, head, sig, salt, step, project id or witness signature), a missing table is named (never a green
   empty), a failed read is a 502 with the reason. Plus the pure view's empty / missing / amber states. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const OWNER_ID = '11111111-2222-4333-8444-555555555555';
const OTHER_ID = '99999999-2222-4333-8444-555555555555';
const CHAIN = 'chainAAAAbbbbCCCC1234';
const HEAD = 'sha256:' + 'ab'.repeat(32);
const SECRET_HASH = 'sha256:' + 'cd'.repeat(32);

const h = vi.hoisted(() => ({
    users: {} as Record<string, { id: string; email: string }>,
    tables: {} as Record<string, Record<string, unknown>[]>,
    selects: [] as string[],
    reads: [] as string[],
    missing: new Set<string>(),
    fail: null as null | string,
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
            const chain = {
                select: (cols: string) => { h.selects.push(`${table}:${cols}`); return chain; },
                order: () => chain,
                range: async (a: number, b: number) => {
                    h.reads.push(table);
                    if (h.missing.has(table)) return { data: null, error: { code: 'PGRST205', message: `Could not find the table 'public.${table}' in the schema cache` } };
                    if (h.fail === table) return { data: null, error: { code: '42501', message: `permission denied for table ${table}` } };
                    return { data: (h.tables[table] ?? []).slice(a, b + 1), error: null };
                },
            };
            return chain;
        },
    }),
}));

import { GET } from '@/app/api/observability/authorship/route';
import { AuthorshipReportView, type AuthorshipAnswer } from '@/app/observability/AuthorshipView';
import { NextRequest } from 'next/server';

const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const sealLine = (seal: number, at: string, ots: { state: string }[]) =>
    JSON.stringify({ statement: { v: 'authorship/v1', chain: CHAIN, seal, seq: 3, head: HEAD, reason: 'export', at, key: 'kid' }, sig: 'SIGSECRET', witness: null, ots: ots.map((o) => ({ calendar: 'c', file: 'f', block: null, ...o })) });

function seed() {
    h.tables = {
        // the mock returns whatever is stored: a real row's secret columns must never be SELECTED or sent
        authorship_fingerprints: [
            { user_id: OTHER_ID, chain: CHAIN, received_at: ago(1), hash: SECRET_HASH, project_id: 'proj-SECRET', step: 'write.secret' },
            { user_id: OTHER_ID, chain: CHAIN, received_at: ago(30 * 24) },
        ],
        authorship_chains: [{
            chain: CHAIN, user_id: OTHER_ID, created_at: ago(30 * 24), updated_at: ago(2),
            seals: `${sealLine(0, ago(72), [{ state: 'anchored' }])}\n${sealLine(1, ago(48), [{ state: 'pending' }])}\n${sealLine(2, ago(1), [])}\nnot json\n`,
        }],
        authorship_witnesses: [{ user_id: OTHER_ID, chain: CHAIN, seal: 0, created_at: ago(70), witness: { sig: 'WITNESSSECRET' } }],
    };
}

const req = (token: string | null) => new NextRequest('http://localhost/api/observability/authorship', {
    method: 'GET', headers: token ? { authorization: `Bearer ${token}` } : {},
});

beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-SECRET';
    h.users = { 'owner-token': { id: OWNER_ID, email: 'Owner@Example.com' }, 'other-token': { id: OTHER_ID, email: 'writer@example.com' } };
    h.selects = []; h.reads = []; h.missing = new Set(); h.fail = null;
    seed();
});

describe('GET /api/observability/authorship', () => {
    it.each([['signed out', null], ['a non-owner', 'other-token'], ['a bad token', 'nope']])('%s gets the plain 404 and nothing is read', async (_, token) => {
        const res = await GET(req(token));
        expect(res.status).toBe(404);
        expect(h.reads).toEqual([]);
    });

    it('owner: counts, stamps, events — and only counting columns are selected', async () => {
        const res = await GET(req('owner-token'));
        expect(res.status).toBe(200);
        const b = await res.json();
        expect(b.totals.entries).toEqual({ day: 1, week: 1, all: 2 });
        expect(b.totals.seals).toEqual({ day: 1, week: 3, all: 3 });
        expect(b.totals.witnesses).toEqual({ day: 0, week: 1, all: 1 });
        expect(b.totals.authors.all).toBe(1);
        expect(b.totals.chains.all).toBe(1);
        expect(b.stamps).toMatchObject({ confirmed: 1, waiting: 1, notSent: 1 });
        expect(b.stamps.waitingList[0]).toMatchObject({ seal: 1, late: true, author: 'writer@example.com', chain: CHAIN.slice(0, 8) });
        expect(b.problems).toEqual([expect.stringContaining('seal line 4')]);
        expect(b.events[0]).toMatchObject({ kind: 'entry', author: 'writer@example.com' });
        expect(b.events.map((e: { kind: string }) => e.kind)).toContain('stamp confirmed');
        expect(b.missing).toEqual([]);
        expect(b.failureSource).toMatch(/keeps no log/);

        const out = JSON.stringify(b);
        for (const secret of [SECRET_HASH, HEAD, 'SIGSECRET', 'WITNESSSECRET', 'proj-SECRET', 'write.secret', CHAIN, OTHER_ID, 'salt']) {
            expect(out).not.toContain(secret);
        }
        for (const s of h.selects) expect(s).not.toMatch(/hash|lines|key_records|\bots\b|step|project_id|witness,|witness$|salt/);
    });

    it('empty tables: zeros, no events, no failures', async () => {
        h.tables = {};
        const b = await (await GET(req('owner-token'))).json();
        expect(b.totals.entries).toEqual({ day: 0, week: 0, all: 0 });
        expect(b.events).toEqual([]);
        expect(b.problems).toEqual([]);
        expect(b.missing).toEqual([]);
    });

    it('a missing table (migration not run) is named, never a silent 0', async () => {
        h.missing.add('authorship_witnesses');
        const b = await (await GET(req('owner-token'))).json();
        expect(b.ok).toBe(true);
        expect(b.missing).toEqual([{ table: 'authorship_witnesses', migration: '026_authorship_witnesses.sql' }]);
    });

    it('any other failed read → 502 with the reason', async () => {
        h.fail = 'authorship_chains';
        const res = await GET(req('owner-token'));
        expect(res.status).toBe(502);
        expect((await res.json()).error).toMatch(/authorship_chains: permission denied/);
    });
});

describe('AuthorshipReportView', () => {
    const zero = { day: 0, week: 0, all: 0 };
    const base: AuthorshipAnswer = {
        totals: { authors: zero, chains: zero, entries: zero, seals: zero, witnesses: zero },
        stamps: { confirmed: 0, waiting: 0, notSent: 0, waitingList: [] },
        events: [], problems: [], missing: [], notes: [], failureSource: 'Checked here: X.',
    };

    it('empty: says "no failures recorded" AND which source was checked', () => {
        const html = renderToStaticMarkup(<AuthorshipReportView r={base} />);
        expect(html).toContain('No failures recorded.');
        expect(html).toContain('Checked here: X.');
        expect(html).toContain('No ledger events recorded yet.');
    });

    it('missing table: says so in red and shows — for its numbers', () => {
        const html = renderToStaticMarkup(<AuthorshipReportView r={{ ...base, missing: [{ table: 'authorship_witnesses', migration: '026_authorship_witnesses.sql' }] }} />);
        expect(html).toMatch(/text-\[#f3a3a3\][^>]*>Table authorship_witnesses is not set up/);
        expect(html).toMatch(/Witnesses signed<\/td><td[^>]*>—/);
    });

    it('OBS-READ: summary tiles = the same totals (all time) and stamp counts; a missing table shows —', () => {
        const w = (all: number) => ({ day: 0, week: 0, all });
        const html = renderToStaticMarkup(<AuthorshipReportView r={{ ...base, totals: { authors: w(3), chains: w(4), entries: w(120), seals: w(9), witnesses: w(1) }, stamps: { confirmed: 7, waiting: 2, notSent: 0, waitingList: [] }, problems: ['x failed'] }} />);
        const sum = /data-testid="authorship-sum"[^>]*>([\s\S]*?)<\/div><\/div>/.exec(html)![1];
        expect([...sum.matchAll(/<b>([^<]*)<\/b>([^<]*)/g)].map((m) => `${m[1]} ${m[2]}`)).toEqual(['3 authors', '120 entries logged', '9 seals', '7 in Bitcoin', '2 still waiting', '1 failures']);
        expect(sum).toMatch(/obs-sum--bad"><b>1<\/b>failures/);
        const gone = renderToStaticMarkup(<AuthorshipReportView r={{ ...base, missing: [{ table: 'authorship_chains', migration: 'x.sql' }] }} />);
        expect(gone).toMatch(/<b>—<\/b>seals/);
    });

    it('a stamp waiting over 24 h is amber with how long', () => {
        const html = renderToStaticMarkup(<AuthorshipReportView r={{ ...base, stamps: { confirmed: 0, waiting: 1, notSent: 0, waitingList: [{ author: 'a@b.c', chain: 'abcdefgh', seal: 1, sealedAt: ago(50), waitingMs: 50 * 3_600_000, late: true }] } }} />);
        expect(html).toMatch(/color:var\(--mx-amber\)[^>]*>a@b\.c · chain abcdefgh · seal 1 · sealed .* · waiting 2 d 2 h \(over 24 h\)/);
    });
});

describe('Server Bitcoin check line (server-ots-upgrade)', () => {
    const zero = { day: 0, week: 0, all: 0 };
    const base: AuthorshipAnswer = {
        totals: { authors: zero, chains: zero, entries: zero, seals: zero, witnesses: zero },
        stamps: { confirmed: 0, waiting: 0, notSent: 0, waitingList: [] },
        events: [], problems: [], missing: [], notes: [], failureSource: 'x',
    };
    const html = (serverCheck: AuthorshipAnswer['serverCheck']) => renderToStaticMarkup(<AuthorshipReportView r={{ ...base, serverCheck }} />);
    it('no CRON_SECRET → "server check not set up"', () => expect(html({ set: false, last: null })).toContain('Server check not set up'));
    it('never ran → says so', () => expect(html({ set: true, last: null })).toContain('has never run yet'));
    it('run log table missing → names migration 030', () => expect(html({ set: true, last: null, missing: true })).toContain('030_authorship_stamp_runs.sql'));
    it('last run → time + confirmed count + errors', () => {
        const out = html({ set: true, last: { ran_at: ago(2), by: 'cron', chains: 3, checked: 40, confirmed: 38, waiting: 1, errors: 1, left_over: 0, error_notes: ['chain abcd seal 2: broken'] } });
        expect(out).toMatch(/Last server check: .* \(cron\) · 38 confirmed · 1 still waiting · 40 checked/);
        expect(out).toContain('1 calendar errors');
        expect(out).toContain('chain abcd seal 2: broken');
    });
    it('the route reports CRON_SECRET presence + the newest run', async () => {
        delete process.env.CRON_SECRET;
        h.tables.authorship_stamp_runs = [{ ran_at: ago(1), by: 'cron', chains: 1, checked: 2, confirmed: 2, waiting: 0, errors: 0, left_over: 0, error_notes: [] }];
        const b = await (await GET(req('owner-token'))).json();
        expect(b.serverCheck).toMatchObject({ set: false, last: { confirmed: 2 } });
    });
});
