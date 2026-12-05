/* obs-buttons · the SERVER side of the Guests buttons (/api/observability/guests): each action does exactly
   what its button says. Fake Supabase (in-memory tables), owner check mocked with a switch — no network, no
   real data. The 404 is the owner guard's own answer ONLY (guests-actions reads any 404 as "not the owner"). */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ owner: true }));
vi.mock('@/lib/observability/owner', () => ({
    isOwnerRequest: async () => h.owner,
    notFoundResponse: () => new Response('Not Found', { status: 404 }),
    ownerServiceClient: () => ({ sb: fakeSb }),
}));

type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let authUsers: { id: string; email: string }[];

function makeQuery(table: string) {
    const filters: [string, unknown][] = [];
    const rows = () => (tables[table] ?? []).filter((r) => filters.every(([c, v]) => r[c] === v));
    const query: Record<string, unknown> = {
        select: () => query,
        order: () => query,
        eq: (c: string, v: unknown) => { filters.push([c, v]); return query; },
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        then: (ok: (v: { data: Row[]; error: null }) => void) => ok({ data: rows(), error: null }),
        insert: async (row: Row) => { (tables[table] ??= []).push(row); return { error: null }; },
        update: (patch: Row) => ({ eq: async (c: string, v: unknown) => { for (const r of tables[table] ?? []) if (r[c] === v) Object.assign(r, patch); return { error: null }; } }),
    };
    return query;
}
const fakeSb = {
    from: (t: string) => makeQuery(t),
    auth: { admin: { getUserById: async (id: string) => ({ data: { user: authUsers.find((u) => u.id === id) ?? null }, error: null }) } },
};

const G = '22222222-2222-4222-8222-222222222222';
const req = (body: Record<string, unknown>) => ({ headers: { get: () => 'Bearer t' }, json: async () => body }) as unknown as Request;
async function post(body: Record<string, unknown>) {
    const { POST } = await import('@/app/api/observability/guests/route');
    const res = await POST(req(body) as never);
    return { status: res.status, body: res.status === 404 ? null : ((await res.json()) as { ok: boolean; error?: string }) };
}
const pass = () => tables.guest_passes.find((r) => r.user_id === G)!;

beforeEach(() => {
    h.owner = true;
    tables = { guest_passes: [{ user_id: G, label: 'Guest 2', active: true, budget_cents: 2000, spent_cents: 1240 }], guest_spend_log: [], user_tiers: [] };
    authUsers = [];
    vi.resetModules();
    vi.doUnmock('@/lib/observability/pro-gift-server');
});

describe('obs-buttons · guests route does what each button says', () => {
    it('not the owner → the plain 404 and nothing changes (every action)', async () => {
        h.owner = false;
        for (const action of ['addBudget', 'setActive', 'giveProGift', 'endProGift', 'deleteGuest']) {
            expect((await post({ action, userId: G, cents: 500, active: false, until: '2099-01-01' })).status).toBe(404);
        }
        expect(pass()).toMatchObject({ active: true, budget_cents: 2000 });
        expect(tables.guest_spend_log).toEqual([]);
    });
    it('+ $5 raises the budget by exactly 500 cents (Left = budget − spent goes up by $5) and logs a top-up', async () => {
        expect(await post({ action: 'addBudget', userId: G, cents: 500 })).toEqual({ status: 200, body: { ok: true } });
        expect(pass().budget_cents).toBe(2500);
        expect(Number(pass().budget_cents) - Number(pass().spent_cents)).toBe(1260);
        expect(tables.guest_spend_log).toEqual([{ user_id: G, cents: -500, kind: 'admin', provider: null }]);
        await post({ action: 'addBudget', userId: G, cents: 2000 });
        expect(pass().budget_cents).toBe(4500);
    });
    it('Add $ with empty / 0 / negative / not a number is refused in plain words; nothing changes', async () => {
        for (const cents of [undefined, '', 0, -500, 'abc', null]) {
            const r = await post({ action: 'addBudget', userId: G, cents });
            expect(r).toEqual({ status: 400, body: { ok: false, error: 'userId and a positive cents are required.' } });
        }
        expect(pass().budget_cents).toBe(2000);
    });
    it('Add $ for someone with no guest pass: a 400 with the reason — never a 404 (that reads as "not the owner")', async () => {
        const r = await post({ action: 'addBudget', userId: 'nobody', cents: 500 });
        expect(r).toEqual({ status: 400, body: { ok: false, error: 'No guest pass for that userId.' } });
    });
    it('On/Off flips the pass off, then back on', async () => {
        await post({ action: 'setActive', userId: G, active: false });
        expect(pass().active).toBe(false);
        await post({ action: 'setActive', userId: G, active: true });
        expect(pass().active).toBe(true);
    });
    it('Give Pro / Change date hand the picked date to the gift server, and its read-back is what the page gets', async () => {
        const giveProGift = vi.fn(async (_sb: unknown, userId: string, until: string) => ({ ok: true, changedDate: false, account: { userId, giftUntil: `${until}T23:59:59Z` } }));
        vi.doMock('@/lib/observability/pro-gift-server', () => ({ giveProGift, endProGift: vi.fn(), searchAccounts: vi.fn(), listGifts: vi.fn() }));
        const r = await post({ action: 'giveProGift', userId: 'u-ana', until: '2027-02-12' });
        expect(giveProGift).toHaveBeenCalledWith(fakeSb, 'u-ana', '2027-02-12');
        expect(r.body).toMatchObject({ ok: true, account: { userId: 'u-ana', giftUntil: '2027-02-12T23:59:59Z' } });
    });
    it('Give Pro for an id with no account: a 400 with the reason — never a 404', async () => {
        const r = await post({ action: 'giveProGift', userId: 'u-gone', until: '2099-02-12' });
        expect(r).toEqual({ status: 400, body: { ok: false, error: 'No StoryTown account with that id.' } });
    });
});
