/* AD-O1b — the owner-only Observability page, AD report tab.
   - GET /api/observability/ad answers a plain 404 to a signed-out caller, a bad token and any account
     that isn't the owner (the server decides; nothing is read from the cloud for them).
   - The owner gets aggregates only (numbers, no user ids), computed from the ad_metrics rows.
   - The service key never appears in a response body (not on success, not on a failure).
   - The aggregation math, checked on fixture rows.
   - The view renders every section, with "No memory yet" in the memory slot.
   No network, no keys. */

import { describe, it, expect, beforeEach, vi } from 'vitest';


const SERVICE_KEY = 'service-role-SECRET-abc123-do-not-leak';
const OWNER_ID = '11111111-2222-4333-8444-555555555555';
const OTHER_ID = '99999999-2222-4333-8444-555555555555';

const h = vi.hoisted(() => ({
    users: {} as Record<string, { id: string; email: string }>,
    rows: [] as Record<string, unknown>[],
    readError: null as null | { message: string },
    clients: [] as { key: string }[],
    selects: [] as { table: string; since: string | null; range: [number, number] | null }[],
}));

vi.mock('@supabase/supabase-js', () => ({
    createClient: (_u: string, key: string) => {
        h.clients.push({ key });
        return {
            auth: {
                getUser: async (token: string) => {
                    const u = h.users[token];
                    return u ? { data: { user: u }, error: null } : { data: { user: null }, error: { message: 'invalid JWT' } };
                },
            },
            from: (table: string) => {
                const q = { table, since: null as string | null, range: null as [number, number] | null };
                const chain = {
                    select: () => chain,
                    gte: (_c: string, v: string) => { q.since = v; return chain; },
                    order: () => chain,
                    range: async (a: number, b: number) => {
                        q.range = [a, b];
                        h.selects.push(q);
                        if (h.readError) return { data: null, error: h.readError };
                        return { data: h.rows.slice(a, b + 1), error: null };
                    },
                };
                return chain;
            },
        };
    },
}));

import { GET } from '@/app/api/observability/ad/route';
import { aggregateADReport, fullPriceOf, type ADMetricRowIn } from '@/lib/observability/ad-report';
import { OBSERVABILITY_OWNERS } from '@/lib/observability/owner';
import { ADReportView, PART_LABEL } from '@/app/observability/ADReportView';
import { NextRequest } from 'next/server';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const NOW = Date.parse('2026-11-05T12:00:00Z');
const JOB_A = '0f8fad5b-d9cb-469f-a165-70867728950e';
const JOB_B = '1f8fad5b-d9cb-469f-a165-70867728950e';

function chars(c: Partial<Record<string, number>>) {
    const base = { voice: 0, character: 0, operations: 0, storyCraft: 0, language: 0, rulesAndTools: 0, memory: 0, history: 0, pageContext: 0 };
    const all = { ...base, ...c } as Record<string, number>;
    return { ...all, total: Object.values(all).reduce((a, b) => a + b, 0) };
}

/** Fixture rows (what the table holds). Two people, two pages, two jobs. */
function fixture(): ADMetricRowIn[] {
    return [
        // coverage, owner, job A: Anthropic direct (cached is NOT part of inputTokens → prompt = 1000 + 9000)
        { created_at: '2026-11-05T10:00:00Z', user_id: OWNER_ID, job_id: JOB_A, kind: 'model-call', page: 'coverage', payload: {
            provider: 'anthropic-llm', model: 'claude-opus-5-5', brain: 'direct', inputTokens: 1000, cachedInputTokens: 9000, outputTokens: 100, cost: 0.01, finish: 'end_turn', stepIndex: 0,
            chars: chars({ voice: 1000, rulesAndTools: 8000, history: 1000 }) } },
        { created_at: '2026-11-05T10:01:00Z', user_id: OWNER_ID, job_id: JOB_A, kind: 'model-call', page: 'coverage', payload: {
            provider: 'anthropic-llm', model: 'claude-opus-5-5', brain: 'direct', inputTokens: 3000, cachedInputTokens: 7000, outputTokens: 300, cost: 0.03, finish: 'end_turn', stepIndex: 1,
            chars: chars({ voice: 1000, rulesAndTools: 8000, history: 1000 }) } },
        // welcome, other user, job B: OpenRouter (cached IS part of inputTokens → prompt = 4000), unknown model price
        { created_at: '2026-11-04T20:00:00Z', user_id: OTHER_ID, job_id: JOB_B, kind: 'model-call', page: 'welcome', payload: {
            provider: 'openrouter-llm', model: 'mystery/model-x', brain: 'direct', inputTokens: 4000, cachedInputTokens: 2000, outputTokens: 50, cost: 0.02, finish: 'stop', stepIndex: 0,
            chars: chars({ voice: 2000, rulesAndTools: 2000 }) } },
        { created_at: '2026-11-05T10:02:00Z', user_id: OWNER_ID, job_id: JOB_A, kind: 'job-end', page: 'coverage', payload: { steps: 2, durationMs: 20000, outcome: 'done', approvalsAsked: 1, approvalsDeclined: 0 } },
        { created_at: '2026-11-04T20:01:00Z', user_id: OTHER_ID, job_id: JOB_B, kind: 'job-end', page: 'welcome', payload: { steps: 4, durationMs: 40000, outcome: 'brake', approvalsAsked: 0, approvalsDeclined: 0, leftWaiting: true } },
        { created_at: '2026-11-05T10:01:30Z', user_id: OWNER_ID, job_id: JOB_A, kind: 'honesty-catch', page: 'coverage', payload: { rule: 'false-success' } },
        { created_at: '2026-11-05T10:01:40Z', user_id: OWNER_ID, job_id: JOB_A, kind: 'honesty-catch', page: 'coverage', payload: { rule: 'false-success' } },
        { created_at: '2026-11-04T20:00:30Z', user_id: OTHER_ID, job_id: JOB_B, kind: 'honesty-catch', page: 'welcome', payload: { rule: 'same-failure' } },
        { created_at: '2026-11-05T10:03:00Z', user_id: OWNER_ID, job_id: JOB_A, kind: 'verdict', page: 'coverage', payload: { good: true } },
        { created_at: '2026-11-04T20:02:00Z', user_id: OTHER_ID, job_id: JOB_B, kind: 'verdict', page: 'welcome', payload: { good: false } },
        { created_at: '2026-11-05T09:59:00Z', user_id: OWNER_ID, job_id: JOB_A, kind: 'repeat', page: 'coverage', payload: { match: 'ya-te-dije' } },
    ];
}

function req(token: string | null, qs = 'range=7d&page=all') {
    return new NextRequest(`http://localhost/api/observability/ad?${qs}`, {
        method: 'GET',
        headers: token ? { authorization: `Bearer ${token}` } : {},
    });
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_KEY;
    h.users = {
        'owner-token': { id: OWNER_ID, email: 'Owner@Example.com' },
        'other-token': { id: OTHER_ID, email: 'someone@example.com' },
    };
    h.rows = fixture() as unknown as Record<string, unknown>[];
    h.readError = null;
    h.clients = [];
    h.selects = [];
});

describe('GET /api/observability/ad — who may read it', () => {
    it('the allow-list is the admin list (owner + named admins)', () => {
        expect([...OBSERVABILITY_OWNERS]).toEqual(['owner@example.com']);
    });

    for (const [label, token] of [['signed out', null], ['a bad token', 'forged-token'], ['another account', 'other-token']] as const) {
        it(`${label} → a plain 404, and the cloud is never read`, async () => {
            const res = await GET(req(token));
            expect(res.status).toBe(404);
            const body = await res.text();
            expect(body).toBe('Not Found');
            expect(body).not.toContain(SERVICE_KEY);
            // No service-role client was ever made; no table was read.
            expect(h.clients.some((c) => c.key === SERVICE_KEY)).toBe(false);
            expect(h.selects).toHaveLength(0);
        });
    }

    it('the owner gets the report, read with the service key, aggregates only', async () => {
        const res = await GET(req('owner-token'));
        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toMatch(/no-store/);
        const text = await res.text();
        expect(text).not.toContain(SERVICE_KEY);
        // No user ids, no job ids leave the server: only the count of people.
        expect(text).not.toContain(OWNER_ID);
        expect(text).not.toContain(OTHER_ID);
        expect(text).not.toContain(JOB_A);
        const body = JSON.parse(text);
        expect(body.ok).toBe(true);
        expect(body.report.people).toBe(2);
        expect(body.report.size.calls).toBe(3);
        expect(h.clients.some((c) => c.key === SERVICE_KEY)).toBe(true);
        expect(h.selects[0].table).toBe('ad_metrics');
        // 7d range → read since 7 days back
        expect(Date.now() - Date.parse(h.selects[0].since!)).toBeGreaterThan(7 * 86400_000 - 60_000);
    });

    it('a bad range or page from the owner → 400 with the reason', async () => {
        let res = await GET(req('owner-token', 'range=1y&page=all'));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toMatch(/24h, 7d or 30d/);
        res = await GET(req('owner-token', 'range=24h&page=Robert%27);DROP'));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toMatch(/page/i);
    });

    it('the owner, with the service key missing → the real reason, never the key', async () => {
        delete process.env.SUPABASE_SERVICE_ROLE_KEY;
        const res = await GET(req('owner-token'));
        expect(res.status).toBe(500);
        const body = await res.json();
        expect(body.error).toMatch(/service key/i);
    });

    it('the owner, cloud read fails → the real reason, no key in the body', async () => {
        h.readError = { message: 'Could not find the table public.ad_metrics in the schema cache' };
        const res = await GET(req('owner-token'));
        expect(res.status).toBe(502);
        const text = await res.text();
        expect(text).toMatch(/017_ad_metrics\.sql/);
        expect(text).not.toContain(SERVICE_KEY);
        h.readError = { message: 'permission denied for table ad_metrics' };
        const res2 = await GET(req('owner-token'));
        expect(res2.status).toBe(502);
        const t2 = await res2.text();
        expect(t2).toMatch(/permission denied/);
        expect(t2).not.toContain(SERVICE_KEY);
    });

    it('reads every page of rows (more than one cloud page)', async () => {
        const one = fixture()[0];
        h.rows = Array.from({ length: 2500 }, () => one) as unknown as Record<string, unknown>[];
        const res = await GET(req('owner-token', 'range=30d&page=all'));
        const body = await res.json();
        expect(body.report.size.calls).toBe(2500);
        expect(h.selects.length).toBe(3);
        expect(body.report.truncated).toBe(false);
    });
});

describe('aggregateADReport — the math on fixture rows', () => {
    const r = aggregateADReport(fixture(), { range: '7d', page: 'all', now: NOW });

    it('headline counts', () => {
        expect(r.people).toBe(2);
        expect(r.pages).toEqual(['coverage', 'welcome']);
        expect(r.memory.rows).toBe(0);
    });

    it('size: prompt tokens per call (Anthropic adds cached; others already include it), by part', () => {
        // prompts: 10000, 10000, 4000 → avg 8000
        expect(r.size.calls).toBe(3);
        expect(r.size.avgPromptTokens).toBeCloseTo(8000);
        expect(r.size.avgCachedTokens).toBeCloseTo(6000);
        expect(r.size.avgOutputTokens).toBeCloseTo(150);
        const part = (k: string) => r.size.parts.find((p) => p.part === k)!;
        // voice: 1000/10000 × 10000 = 1000, twice; 2000/4000 × 4000 = 2000 → avg 4000/3
        expect(part('voice').avgTokens).toBeCloseTo(4000 / 3);
        expect(part('rulesAndTools').avgTokens).toBeCloseTo((8000 + 8000 + 2000) / 3);
        expect(part('history').avgTokens).toBeCloseTo(2000 / 3);
        expect(part('memory').avgTokens).toBe(0);
        expect(part('voice').avgChars).toBeCloseTo(4000 / 3);
        // parts add up to the prompt
        expect(r.size.parts.reduce((a, p) => a + p.avgTokens, 0)).toBeCloseTo(8000);
        expect(r.size.parts.map((p) => p.part)).toEqual(['voice', 'character', 'operations', 'storyCraft', 'language', 'rulesAndTools', 'memory', 'summary', 'history', 'pageContext']);
    });

    it('size per page', () => {
        const cov = r.size.byPage.find((p) => p.page === 'coverage')!;
        expect(cov.calls).toBe(2);
        expect(cov.avgPromptTokens).toBeCloseTo(10000);
        expect(cov.parts.rulesAndTools).toBeCloseTo(8000);
        const wel = r.size.byPage.find((p) => p.page === 'welcome')!;
        expect(wel.parts.voice).toBeCloseTo(2000);
    });

    it('cost: per call, per job, per day, full price vs after cache, by model', () => {
        expect(r.cost.afterCache).toBeCloseTo(0.06);
        expect(r.cost.perCall).toBeCloseTo(0.02);
        expect(r.cost.jobs).toBe(2);
        expect(r.cost.perJob).toBeCloseTo(0.03);
        expect(r.cost.perDay).toBeCloseTo(0.06 / 7);
        // full price = after cache + cached × input price × 0.9 (the bridge bills cached reads at 10%).
        // opus input $4/M: 9000 → +0.0324, 7000 → +0.0252; model-x has no price → not counted in full.
        expect(r.cost.unpricedCalls).toBe(1);
        expect(r.cost.fullPrice).toBeCloseTo(0.01 + 0.0324 + 0.03 + 0.0252);
        expect(r.cost.fullPriceAfterCache).toBeCloseTo(0.04); // the same calls, after cache
        const opus = r.cost.byModel.find((m) => m.model === 'claude-opus-5-5')!;
        expect(opus.calls).toBe(2);
        expect(opus.afterCache).toBeCloseTo(0.04);
        expect(opus.fullPrice).toBeCloseTo(0.0976);
        expect(r.cost.byModel.find((m) => m.model === 'mystery/model-x')!.fullPrice).toBeNull();
        expect(r.cost.days).toEqual([
            { day: '2026-11-04', calls: 1, afterCache: expect.closeTo(0.02, 6) },
            { day: '2026-11-05', calls: 2, afterCache: expect.closeTo(0.04, 6) },
        ]);
    });

    it('fullPriceOf: maker prefix stripped, no cached → the cost itself, unknown model → null', () => {
        expect(fullPriceOf({ model: 'anthropic/claude-opus-5-5', cost: 0.01, cachedInputTokens: 1_000_000 })).toBeCloseTo(0.01 + 3.6);
        expect(fullPriceOf({ model: 'mystery/model-x', cost: 0.01, cachedInputTokens: 0 })).toBeCloseTo(0.01);
        expect(fullPriceOf({ model: 'mystery/model-x', cost: 0.01, cachedInputTokens: 5 })).toBeNull();
        expect(fullPriceOf({ model: 'claude-opus-5-5', cost: null, cachedInputTokens: 5 })).toBeNull();
    });

    it('jobs: count, steps, duration, outcomes, approvals', () => {
        expect(r.jobs.count).toBe(2);
        expect(r.jobs.avgSteps).toBeCloseTo(3);
        expect(r.jobs.avgDurationMs).toBeCloseTo(30000);
        expect(r.jobs.outcomes).toEqual({ done: 1, stopped: 0, error: 0, brake: 1 });
        expect(r.jobs.approvalsAsked).toBe(1);
        expect(r.jobs.approvalsDeclined).toBe(0);
        expect(r.jobs.leftWaiting).toBe(1);
    });

    it('quality: catches per 100 jobs by rule, verdicts, repeats per 100 director messages', () => {
        expect(r.quality.catches).toBe(3);
        expect(r.quality.catchesPer100Jobs).toBeCloseTo(150);
        expect(r.quality.byRule).toEqual([
            { rule: 'false-success', count: 2, per100Jobs: 100 },
            { rule: 'same-failure', count: 1, per100Jobs: 50 },
        ]);
        expect(r.quality.verdicts).toEqual({ good: 1, notRight: 1 });
        expect(r.quality.repeats).toBe(1);
        expect(r.quality.repeatsPer100Messages).toBeCloseTo(50);
        expect(r.quality.repeatsByMatch).toEqual([{ match: 'ya-te-dije', count: 1 }]);
    });

    it('page filter keeps only that page (pages list still shows every page)', () => {
        const c = aggregateADReport(fixture(), { range: '7d', page: 'welcome', now: NOW });
        expect(c.pages).toEqual(['coverage', 'welcome']);
        expect(c.people).toBe(1);
        expect(c.size.calls).toBe(1);
        expect(c.jobs.count).toBe(1);
        expect(c.quality.byRule).toEqual([{ rule: 'same-failure', count: 1, per100Jobs: 100 }]);
    });

    it('rows outside the range are left out; no rows → zeros, never NaN', () => {
        const old = aggregateADReport(fixture(), { range: '24h', page: 'all', now: Date.parse('2026-11-06T09:30:00Z') });
        expect(old.size.calls).toBe(2); // only the 2026-11-05 10:00 rows are within 24h
        const none = aggregateADReport([], { range: '30d', page: 'all', now: NOW });
        expect(JSON.stringify(none)).not.toMatch(/NaN/);
        expect(none.cost.perCall).toBeNull();
        expect(none.size.avgPromptTokens).toBe(0);
        expect(none.quality.catchesPer100Jobs).toBeNull();
        expect(none.cost.perJob).toBeNull();
    });

    it('rows that break the allow-list are skipped and counted, never trusted', () => {
        const bad = [...fixture(), { created_at: '2026-11-05T10:00:00Z', user_id: OWNER_ID, job_id: null, kind: 'model-call', page: 'coverage', payload: { provider: 'x', note: 'a sentence that should never be here' } }];
        const x = aggregateADReport(bad as ADMetricRowIn[], { range: '7d', page: 'all', now: NOW });
        expect(x.size.calls).toBe(3);
        expect(x.skippedRows).toBe(1);
    });
});

describe('ADReportView', () => {
    it('renders every section as plain text + numbers, memory says "No memory yet"', () => {
        const report = aggregateADReport(fixture(), { range: '7d', page: 'all', now: NOW });
        const html = renderToStaticMarkup(createElement(ADReportView, { report }));
        for (const heading of ['Size', 'Cost', 'Jobs', 'Quality', 'Memory']) expect(html).toContain(`>${heading}<`);
        expect(html).toContain('No memory yet');
        expect(html).toContain('Rules + tools');
        expect(html).toContain('Story craft');
        expect(html).toContain('Chat history');
        expect(html).toContain('Page context');
        expect(html).toContain('claude-opus-5-5');
        expect(html).toContain('false-success');
        expect(html).toContain('Not right');
        expect(html).not.toMatch(/<svg|<canvas|role="switch"|<progress/);
        expect(html).not.toContain(OWNER_ID);
    });

    it('OBS-READ: the summary tiles carry the numbers the old top line had; the biggest part stands out', () => {
        const report = aggregateADReport(fixture(), { range: '7d', page: 'all', now: NOW });
        const html = renderToStaticMarkup(createElement(ADReportView, { report }));
        const sum = /data-testid="ad-report-sum"[^>]*>([\s\S]*?)<\/div><\/div>/.exec(html)![1];
        const tiles = [...sum.matchAll(/<b>([^<]*)<\/b>([^<]*)/g)].map((m) => [m[1], m[2]]);
        expect(tiles.slice(0, 3)).toEqual([
            [report.people.toLocaleString('en-US'), report.people === 1 ? 'person' : 'people'],
            [report.size.calls.toLocaleString('en-US'), report.size.calls === 1 ? 'model call' : 'model calls'],
            [report.jobs.count.toLocaleString('en-US'), report.jobs.count === 1 ? 'job' : 'jobs'],
        ]);
        // Section titles are readable card titles (not 10px caps) with one plain line under them.
        expect(html).toMatch(/<h2 class="obs-card-title">Size<\/h2><p class="obs-card-sub">/);
        expect(html).not.toMatch(/uppercase/);
        // The parts table: the biggest share is the gold row with the gold bar; the Total row is set apart.
        const top = [...report.size.parts].sort((a, b) => b.share - a.share)[0];
        expect(html).toMatch(new RegExp(`<tr[^>]*class="[^"]*obs-top"[^>]*><td[^>]*>${PART_LABEL[top.part].replace('+', '\\+')}<`));
        expect(html).toContain('obs-bar obs-bar--top');
        expect(html).toMatch(/<tr[^>]*class="[^"]*obs-total[^"]*"[^>]*><td[^>]*>Total</);
        expect(html).toContain('obs-t w-auto obs-t--wide');
    });

    it('an empty range still shows every section, with zeros', () => {
        const report = aggregateADReport([], { range: '24h', page: 'all', now: NOW });
        const html = renderToStaticMarkup(createElement(ADReportView, { report }));
        for (const heading of ['Size', 'Cost', 'Jobs', 'Quality', 'Memory']) expect(html).toContain(`>${heading}<`);
        expect(html).toContain('No memory yet');
    });
});
