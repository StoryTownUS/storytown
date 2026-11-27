/* GIVE PRO locks (owner 2026-11-18) — see LOCKS.md:
 *  - Only the owner gives Pro — no AD door (nothing under assistant-director/ names the gift actions).
 *  - A Pro gift never deletes anything (gift server code, the route's gift block and migration 029 touch only
 *    tier + gift columns).
 *  - A payment takes over a gift (the webhook clears it in the same write; Stripe alone decides after).
 *  - Gift = 10 GB, from ONE constant (PRO_GIFT_STORAGE_GB).
 * Plus the gift server's behaviour against a fake service client (give / refuse / re-date / end / search). */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { PRO_GIFT_STORAGE_GB } from '@/lib/plans';
import { giftEndOfDay, giftDateWords, giftStatusWords, toProGiftRow, toProAccount, type GiftTierRow } from '@/lib/pro-gift';
import { applyBillingEvent, type WebhookDeps, type WebhookSubscription } from '@/lib/billing/webhook-apply';
import { giveProGift, endProGift, searchAccounts, listGifts } from '@/lib/observability/pro-gift-server';

const ROOT = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
});

describe('LOCK: only the owner gives Pro — no AD door', () => {
    it('no file under src/lib/assistant-director/ imports or names the gift actions', () => {
        const hits = walk(join(ROOT, 'src/lib/assistant-director'))
            .filter((f) => /\.(ts|tsx)$/.test(f))
            .filter((f) => /giveProGift|endProGift|searchAccounts|pro-gift/.test(readFileSync(f, 'utf8')));
        expect(hits).toEqual([]);
    });
});

describe('LOCK: a Pro gift never deletes anything', () => {
    it('the gift server code never deletes, never touches projects / files / Stripe columns; study off ONLY in End Pro', () => {
        const src = read('src/lib/observability/pro-gift-server.ts').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        expect(src).not.toMatch(/\.delete\(|\.remove\(|\.storage\b|['"]projects['"]|deleteUser/);
        expect(src).not.toMatch(/stripe_\w+\s*:/); // never written
        // Owner 2026-11-18: End Pro turns the study off too (the study was the deal). Only there.
        expect(src.match(/research_consent\s*:\s*false/g) ?? []).toHaveLength(1);
        const end = src.slice(src.indexOf('export async function endProGift'));
        expect(end).toMatch(/research_consent\s*:\s*false/);
    });
    it("the route's gift block only calls the gift server", () => {
        const route = read('src/app/api/observability/guests/route.ts');
        const block = route.slice(route.indexOf('// ── GIVE PRO'), route.indexOf('// ── KEY-G1d Part C'));
        expect(block.length).toBeGreaterThan(100);
        expect(block).not.toMatch(/\.delete\(|\.remove\(|storage|projects|deleteUser|\.from\(/);
    });
    it('migration 029 deletes nothing and writes only tier + gift columns', () => {
        const sql = read('supabase/migrations/029_pro_gift.sql').replace(/--.*$/gm, '');
        expect(sql).not.toMatch(/\bdelete\b|\bdrop\s+table\b|\btruncate\b|\bprojects\b|storage\./i);
        // Every UPDATE … SET list and every trigger NEW.x := writes only tier / pro_gift_* columns.
        const sets = [...sql.matchAll(/UPDATE\s+public\.\w+\s+SET\s+([\s\S]*?)\s+WHERE/gi)]
            .flatMap((m) => [...m[1].matchAll(/(\w+)\s*=/g)].map((c) => c[1]));
        const newAssigns = [...sql.matchAll(/NEW\.(\w+)\s*:=/g)].map((m) => m[1]);
        expect(sets.length + newAssigns.length).toBeGreaterThan(5);
        for (const c of [...sets, ...newAssigns]) expect(c).toMatch(/^(tier|pro_gift_\w+)$/);
        expect(sql).toMatch(/BEGIN;[\s\S]*COMMIT;/);
    });
});

// ── webhook ─────────────────────────────────────────────────────────────
const USER = '11111111-2222-3333-4444-555555555555';
const wsub = (status: string, key: string): WebhookSubscription => ({
    id: 'sub_1', status, customer: 'cus_1', metadata: { user_id: USER },
    items: { data: [{ price: { lookup_key: key } }] },
} as unknown as WebhookSubscription);
function harness(s: WebhookSubscription, stored: { stripe_subscription_id: string | null; pro_gift_until?: string | null }) {
    const rows: Record<string, Record<string, unknown>> = {};
    const deps: WebhookDeps = {
        retrieveSubscription: vi.fn(async () => s),
        userIdForCustomer: vi.fn(async () => USER),
        readRow: vi.fn(async () => stored),
        writeRow: vi.fn(async (id, cols) => { rows[id] = { ...(rows[id] ?? {}), ...cols }; }),
    };
    return { deps, rows };
}
const ev = (type: string, object: Record<string, unknown>) => ({ id: 'evt_1', type, data: { object } });
const future = new Date(Date.now() + 30 * 864e5).toISOString();

describe('LOCK: a payment takes over a gift', () => {
    it('buying Pro during a live gift clears the gift in the SAME write (reason paid)', async () => {
        const { deps, rows } = harness(wsub('active', 'pro_50gb_yearly'), { stripe_subscription_id: null, pro_gift_until: future });
        const out = await applyBillingEvent(ev('checkout.session.completed', { id: 'cs', mode: 'subscription', subscription: 'sub_1', client_reference_id: USER }), deps);
        expect(out).toMatchObject({ status: 200, result: 'applied' });
        expect(deps.writeRow).toHaveBeenCalledTimes(1);
        expect(rows[USER]).toMatchObject({ tier: 'pro', pro_storage_gb: 50, stripe_subscription_id: 'sub_1', pro_gift_until: null, pro_gift_end_reason: 'paid' });
        expect(typeof rows[USER].pro_gift_ended_at).toBe('string');
    });
    it('a gift whose date already passed (sweep not run yet) ends as "date"', async () => {
        const { deps, rows } = harness(wsub('active', 'pro_10gb_monthly'), { stripe_subscription_id: null, pro_gift_until: '2020-01-01T00:00:00Z' });
        await applyBillingEvent(ev('customer.subscription.updated', { id: 'sub_1' }), deps);
        expect(rows[USER]).toMatchObject({ pro_gift_until: null, pro_gift_end_reason: 'date' });
    });
    it('no gift → no gift columns written', async () => {
        const { deps, rows } = harness(wsub('active', 'pro_10gb_monthly'), { stripe_subscription_id: null });
        await applyBillingEvent(ev('customer.subscription.updated', { id: 'sub_1' }), deps);
        expect(Object.keys(rows[USER]).some((k) => k.startsWith('pro_gift'))).toBe(false);
    });
    it('after that Stripe alone decides: a later cancel → Free, as for anyone', async () => {
        const { deps, rows } = harness(wsub('canceled', 'pro_50gb_yearly'), { stripe_subscription_id: 'sub_1', pro_gift_until: null });
        await applyBillingEvent(ev('customer.subscription.deleted', { id: 'sub_1' }), deps);
        expect(rows[USER]).toMatchObject({ tier: 'free' });
    });
});

describe('LOCK: gift = 10 GB from one constant', () => {
    it('PRO_GIFT_STORAGE_GB is 10 and the server writes it (no typed size)', () => {
        expect(PRO_GIFT_STORAGE_GB).toBe(10);
        const src = read('src/lib/observability/pro-gift-server.ts');
        expect(src).toMatch(/pro_storage_gb: PRO_GIFT_STORAGE_GB/);
        expect(src).not.toMatch(/pro_storage_gb:\s*\d/);
    });
});

describe('gift dates (New York end of day)', () => {
    it('end of the picked day, winter and summer', () => {
        expect(giftEndOfDay('2027-02-12')).toBe('2027-02-13T04:59:59.000Z');
        expect(giftEndOfDay('2027-07-01')).toBe('2027-07-02T03:59:59.000Z');
        expect(giftEndOfDay('2027-02-31')).toBeNull();
        expect(giftEndOfDay('soon')).toBeNull();
        expect(giftDateWords('2027-02-13T04:59:59.000Z')).toBe('12 Feb 2027');
    });
    it('status words', () => {
        expect(giftStatusWords({ active: true, endedAt: null, endReason: null })).toBe('Active');
        expect(giftStatusWords({ active: false, endedAt: '2027-03-03T15:00:00Z', endReason: 'owner' })).toBe('Ended 3 Mar 2027 — by you');
        expect(giftStatusWords({ active: false, endedAt: '2027-03-03T15:00:00Z', endReason: 'study_off' })).toBe('Ended 3 Mar 2027 — study switched off');
        const lapsed = toProGiftRow('a@x.com', { ...blank('u'), tier: 'pro', pro_gift_given_at: '2026-01-01T00:00:00Z', pro_gift_until: '2026-02-01T04:59:59Z' });
        expect(giftStatusWords(lapsed)).toBe('Ended 31 Jan 2026 — date passed');
    });
});

// ── the gift server against a fake service client ─────────────────────────────
function blank(id: string): GiftTierRow {
    return { id, tier: 'free', pro_storage_gb: 10, research_consent: false, stripe_subscription_id: null, pro_gift_until: null, pro_gift_given_at: null, pro_gift_seen_at: null, pro_gift_ended_at: null, pro_gift_end_reason: null };
}
type Row = Record<string, unknown>;
function fakeSb(users: { id: string; email: string }[], tiers: Row[], opts: { lie?: Row } = {}) {
    const writes: { op: string; row: Row }[] = [];
    const match = (r: Row, f: [string, string, unknown][]) => f.every(([op, c, v]) =>
        op === 'eq' ? r[c] === v : op === 'in' ? (v as unknown[]).includes(r[c]) : r[c] != null);
    const from = (table: string) => {
        expect(table).toBe('user_tiers');
        const f: [string, string, unknown][] = [];
        const q: Record<string, unknown> = {
            select: () => q,
            eq: (c: string, v: unknown) => { f.push(['eq', c, v]); return q; },
            in: (c: string, v: unknown[]) => { f.push(['in', c, v]); return q; },
            not: (c: string) => { f.push(['not', c, null]); return q; },
            order: () => q,
            maybeSingle: async () => {
                const r = tiers.find((x) => match(x, f));
                return { data: r ? { ...r, ...(opts.lie ?? {}) } : null, error: null };
            },
            then: (res: (v: unknown) => void) => res({ data: tiers.filter((x) => match(x, f)), error: null }),
            update: (patch: Row) => ({
                eq: async (c: string, v: unknown) => {
                    writes.push({ op: 'update', row: patch });
                    for (const r of tiers) if (r[c] === v) Object.assign(r, patch);
                    return { error: null };
                },
            }),
            upsert: async (row: Row) => {
                writes.push({ op: 'upsert', row });
                const r = tiers.find((x) => x.id === row.id);
                if (r) Object.assign(r, row); else tiers.push({ ...blank(String(row.id)), ...row });
                return { error: null };
            },
        };
        return q;
    };
    const sb = {
        from,
        auth: { admin: {
            getUserById: async (id: string) => {
                const u = users.find((x) => x.id === id);
                return u ? { data: { user: u }, error: null } : { data: { user: null }, error: { message: 'User not found' } };
            },
            listUsers: async ({ page, perPage }: { page: number; perPage: number }) =>
                ({ data: { users: users.slice((page - 1) * perPage, page * perPage) }, error: null }),
        } },
    };
    return { sb: sb as never, writes, tiers };
}
const NOW = Date.parse('2026-11-18T15:00:00Z');

describe('gift server (owner route logic)', () => {
    it('gives Pro 10 GB + study on until NY end of day; read back carries the line facts', async () => {
        const t = fakeSb([{ id: 'u1', email: 'ana@x.com' }], [blank('u1')]);
        const r = await giveProGift(t.sb, 'u1', '2027-02-12', NOW);
        expect(r).toMatchObject({ ok: true, changedDate: false, account: { email: 'ana@x.com', plan: 'Pro, given until 12 Feb 2027', studyOn: true, giftUntil: '2027-02-13T04:59:59.000Z' } });
        expect(t.tiers[0]).toMatchObject({ tier: 'pro', pro_storage_gb: 10, research_consent: true, pro_gift_seen_at: null, pro_gift_end_reason: null });
    });
    it('refuses a past date, a payer and hand-given Pro — in plain words, nothing written', async () => {
        const t = fakeSb([{ id: 'p', email: 'pay@x.com' }, { id: 'h', email: 'mike@x.com' }],
            [{ ...blank('p'), tier: 'pro', stripe_subscription_id: 'sub_9' }, { ...blank('h'), tier: 'pro', pro_storage_gb: 100 }]);
        expect(await giveProGift(t.sb, 'p', '2026-11-01', NOW)).toMatchObject({ ok: false, status: 400 });
        expect(await giveProGift(t.sb, 'p', '2027-01-01', NOW)).toEqual({ ok: false, status: 409, error: 'Already paying for Pro — nothing to give' });
        expect(await giveProGift(t.sb, 'h', '2027-01-01', NOW)).toEqual({ ok: false, status: 409, error: 'Already Pro 100 GB, given by hand — left as is' });
        expect(t.writes).toEqual([]);
    });
    it('re-giving a live gift changes the date only (seen_at kept)', async () => {
        const t = fakeSb([{ id: 'u1', email: 'ana@x.com' }],
            [{ ...blank('u1'), tier: 'pro', research_consent: true, pro_gift_until: '2027-01-01T04:59:59Z', pro_gift_given_at: '2026-11-01T00:00:00Z', pro_gift_seen_at: '2026-11-02T00:00:00Z' }]);
        const r = await giveProGift(t.sb, 'u1', '2027-03-01', NOW);
        expect(r).toMatchObject({ ok: true, changedDate: true });
        expect(t.writes).toEqual([{ op: 'update', row: { pro_gift_until: '2027-03-02T04:59:59.000Z' } }]);
        expect(t.tiers[0].pro_gift_seen_at).toBe('2026-11-02T00:00:00Z');
    });
    it('a read-back that disagrees is a loud 502 with the real values', async () => {
        const t = fakeSb([{ id: 'u1', email: 'ana@x.com' }], [blank('u1')], { lie: { tier: 'free' } });
        const r = await giveProGift(t.sb, 'u1', '2027-02-12', NOW);
        expect(r).toMatchObject({ ok: false, status: 502 });
        expect(!r.ok && r.error).toMatch(/reads back as: tier free/);
    });
    it('End Pro → Free + study OFF + ended by owner (owner 2026-11-18); Stripe untouched; refuses with no live gift', async () => {
        const t = fakeSb([{ id: 'u1', email: 'ana@x.com' }],
            [{ ...blank('u1'), tier: 'pro', research_consent: true, pro_gift_until: '2027-01-01T04:59:59Z', pro_gift_given_at: '2026-11-01T00:00:00Z' }]);
        const r = await endProGift(t.sb, 'u1', NOW);
        expect(r).toMatchObject({ ok: true, account: { plan: 'Free' } });
        expect(Object.keys(t.writes[0].row).sort()).toEqual(['pro_gift_end_reason', 'pro_gift_ended_at', 'pro_gift_until', 'research_consent', 'tier']);
        expect(t.tiers[0]).toMatchObject({ tier: 'free', research_consent: false, pro_gift_end_reason: 'owner' });
        expect(await endProGift(t.sb, 'u1', NOW)).toMatchObject({ ok: false, status: 409 });
    });
    it('search: email contains (any case), max 25, over every page of users; plan words', async () => {
        const users = Array.from({ length: 450 }, (_, i) => ({ id: `id${i}`, email: i % 10 === 0 ? `Film${i}@X.com` : `other${i}@y.com` }));
        const t = fakeSb(users, [{ ...blank('id0'), tier: 'pro', stripe_subscription_id: 'sub', pro_storage_gb: 50 }, { ...blank('id10'), tier: 'pro', pro_storage_gb: 100 }]);
        const r = await searchAccounts(t.sb, 'film');
        expect(r.ok && r.accounts.length).toBe(25);
        expect(r.ok && r.accounts.slice(0, 3).map((a) => a.plan)).toEqual(['Pro 50 GB, paying', 'Pro 100 GB, given by hand', 'Free']);
        expect(await searchAccounts(t.sb, '  ')).toMatchObject({ ok: false, status: 400 });
    });
    it('the gifts list carries email, until, active, end reason, study', async () => {
        const t = fakeSb([{ id: 'u1', email: 'ana@x.com' }],
            [{ ...blank('u1'), tier: 'free', pro_gift_given_at: '2026-11-01T00:00:00Z', pro_gift_ended_at: '2026-11-10T00:00:00Z', pro_gift_end_reason: 'study_off' }, blank('u2')]);
        const r = await listGifts(t.sb);
        expect(r).toMatchObject({ ok: true, gifts: [{ userId: 'u1', email: 'ana@x.com', active: false, endReason: 'study_off', studyOn: false }] });
    });
});

describe('ex-subscriber (old Stripe id still on file) can be gifted and the gift still ends (Axon review 2026-11-18)', () => {
    const now = Date.parse('2027-01-10T12:00:00Z');
    const row = (o: Partial<GiftTierRow>): GiftTierRow => ({ id: 'u', tier: 'pro', pro_storage_gb: 10, research_consent: true,
        stripe_subscription_id: 'sub_old_cancelled', pro_gift_until: '2027-03-02T04:59:59Z', pro_gift_given_at: '2027-01-01T00:00:00Z',
        pro_gift_seen_at: null, pro_gift_ended_at: null, pro_gift_end_reason: null, ...o });
    it('a live gift with an old subscription id is a gift, not "paying"', () => {
        const a = toProAccount('ex@x.com', 'u', row({}), now);
        expect(a.paying).toBe(false);
        expect(a.giftUntil).toBe('2027-03-02T04:59:59Z');
        expect(toProGiftRow('ex@x.com', row({}), now).active).toBe(true);
    });
    it('a free ex-subscriber is not "paying" (Give Pro is offered)', () => {
        expect(toProAccount('ex@x.com', 'u', row({ tier: 'free', pro_gift_until: null, pro_gift_given_at: null }), now).paying).toBe(false);
    });
    it('a real payer (Pro, subscription, no gift date) is paying', () => {
        expect(toProAccount('p@x.com', 'u', row({ pro_gift_until: null, pro_gift_given_at: null }), now).paying).toBe(true);
    });
    it('migration 029: the study-off trigger and the hourly sweep do not skip rows with an old subscription id', () => {
        const sql = readFileSync(join(process.cwd(), 'supabase/migrations/029_pro_gift.sql'), 'utf8');
        expect(sql).not.toMatch(/stripe_subscription_id\s+IS\s+NULL/i);
    });
});
