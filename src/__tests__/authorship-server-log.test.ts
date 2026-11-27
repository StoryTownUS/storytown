/* Authorship Phase 1 step 5 + ONE RECORD step 2: fingerprints + words-free steps → server log (sender + route).
   Content never leaves; bad step detail is nulled, never costs the fingerprint; conflicts are loud. */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { sendOutbox, _resetSenderForTests } from '@/lib/authorship/app/sender';

const H = (n: number) => 'sha256:' + n.toString(16).padStart(64, '0');
const CH = 'AAAAAAAAAAAAAAAAAAAAAA';

type Row = { n: number; projectId: string; chain: string; seq: number; hash: string; at: string; entry?: unknown };
function fakeKeeper(rows: Row[]) {
    let box = [...rows];
    return {
        outbox: async (limit = 200) => box.slice(0, limit).map(r => ({ ...r, entry: (r.entry ?? null) as never })),
        outboxSent: async (ns: number[]) => { box = box.filter(r => !ns.includes(r.n)); },
        left: () => box,
    };
}
const rows = (k: number): Row[] => Array.from({ length: k }, (_, i) => ({ n: i + 1, projectId: 'p1', chain: CH, seq: i, hash: H(i), at: '2026-11-04T20:00:00.000Z' }));
let bells: { kind: string; message: string; detail?: string }[] = [];
const bell = (kind: 'error' | 'warning', message: string, detail?: string) => { bells.push({ kind, message, detail }); };
const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

beforeEach(() => { bells = []; _resetSenderForTests(); });

describe('authorship sender', () => {
    it('sends fingerprints only, clears what the server took', async () => {
        const k = fakeKeeper(rows(3));
        const f = reply(200, { ok: true, receipts: rows(3).map(r => ({ chain: r.chain, seq: r.seq, hash: r.hash, receivedAt: 'x' })), conflicts: [] });
        const r = await sendOutbox({ keeper: k, token: async () => 'tok', fetch: f as never, bell });
        expect(r).toEqual({ result: 'sent', sent: 3, conflicts: 0 });
        expect(k.left()).toEqual([]);
        const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe('/api/authorship/log');
        expect(Object.keys(JSON.parse(init.body as string).items[0]).sort()).toEqual(['chain', 'hash', 'projectId', 'seq']);
        expect(bells).toEqual([]);
    });

    it('sends the words-free step built from each entry (never its content fingerprint)', async () => {
        const entry = { v: 'authorship/v1', chain: CH, seq: 0, prev: null, type: 'muybridge.clip_trimmed', w: 'edit', by: 'ad', at: '2026-11-04T20:00:00.000Z',
            account: 'sb:u', refs: [{ role: 'clip', id: 'clip-1794', c: 'sha256:' + 'e'.repeat(64) }], provider: null, cause: null, t: null } as const;
        const k = fakeKeeper([{ ...rows(1)[0], entry } as Row]);
        const f = reply(200, { ok: true, receipts: [{ chain: CH, seq: 0, hash: H(0), receivedAt: 'x' }], conflicts: [] });
        await sendOutbox({ keeper: k, token: async () => 't', fetch: f as never, bell });
        const sentItem = JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).items[0];
        expect(sentItem).toEqual({ projectId: 'p1', chain: CH, seq: 0, hash: H(0), step: 'muybridge.clip_trimmed', by_actor: 'ad',
            step_refs: [{ role: 'clip', id: 'clip-1794' }], device_at: '2026-11-04T20:00:00.000Z', provider: null, model: null });
    });

    it('a step the database refused is said once (the fingerprints still count as sent)', async () => {
        const k = fakeKeeper(rows(1));
        const f = reply(200, { ok: true, receipts: [{ chain: CH, seq: 0, hash: H(0), receivedAt: 'x' }], conflicts: [], stepError: 'Step detail refused (23514: check)' });
        expect((await sendOutbox({ keeper: k, token: async () => 't', fetch: f as never, bell })).sent).toBe(1);
        expect(bells).toEqual([expect.objectContaining({ kind: 'warning', message: expect.stringMatching(/not their step list/) })]);
    });

    it('keeps everything when signed out, offline, or the table is not set up (one warning, not a flood)', async () => {
        const k = fakeKeeper(rows(2));
        expect((await sendOutbox({ keeper: k, token: async () => null, fetch: vi.fn() as never, bell })).result).toBe('signed-out');
        expect((await sendOutbox({ keeper: k, token: async () => 't', fetch: vi.fn(async () => { throw new TypeError('offline'); }) as never, bell })).result).toBe('offline');
        const f = reply(503, { error: 'The authorship log table is not set up yet' });
        expect((await sendOutbox({ keeper: k, token: async () => 't', fetch: f as never, bell })).result).toBe('not-set-up');
        expect((await sendOutbox({ keeper: k, token: async () => 't', fetch: f as never, bell })).result).toBe('not-set-up');
        expect(k.left()).toHaveLength(2);
        expect(bells).toHaveLength(1);
        expect(bells[0]).toMatchObject({ kind: 'warning', message: expect.stringMatching(/isn't reaching the server log/) });
    });

    it('a server error is loud and nothing is dropped', async () => {
        const k = fakeKeeper(rows(1));
        const r = await sendOutbox({ keeper: k, token: async () => 't', fetch: reply(500, { error: 'boom' }) as never, bell });
        expect(r.result).toBe('failed');
        expect(k.left()).toHaveLength(1);
        expect(bells[0]).toMatchObject({ kind: 'error', detail: expect.stringContaining('500 boom') });
    });

    it('a conflict (server holds a different fingerprint) goes to the Bell, naming the decision', async () => {
        const k = fakeKeeper(rows(2));
        const f = reply(200, { ok: false, receipts: [{ chain: CH, seq: 0, hash: H(0), receivedAt: 'x' }], conflicts: [{ chain: CH, seq: 1, hash: H(1), logged: H(99) }] });
        const r = await sendOutbox({ keeper: k, token: async () => 't', fetch: f as never, bell });
        expect(r).toEqual({ result: 'sent', sent: 1, conflicts: 1 });
        expect(bells[0]).toMatchObject({ kind: 'error', detail: expect.stringContaining(`Decision 1 in record ${CH}`) });
        expect(k.left()).toEqual([]);
    });
});

/* ── Route: a stand-in for Supabase that behaves like the migration (PK chain+seq, insert-or-ignore, own rows) ── */
const table = new Map<string, Record<string, unknown> & { chain: string; seq: number; hash: string; received_at: string; user: string }>();
let refuseSteps = false;
let signedIn: string | null = 'user-a';
vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        auth: { getUser: async () => (signedIn ? { data: { user: { id: signedIn } }, error: null } : { data: { user: null }, error: { message: 'bad' } }) },
        from: () => ({
            upsert: async (rs: { chain: string; seq: number; hash: string; step?: unknown }[]) => {
                if (refuseSteps && rs.some(r => 'step' in r)) return { error: { code: '23514', message: 'violates check constraint' } };
                for (const r of rs) if (!table.has(`${r.chain}:${r.seq}`)) table.set(`${r.chain}:${r.seq}`, { ...r, received_at: '2026-11-04T20:00:01Z', user: signedIn! });
                return { error: null };
            },
            select: () => {
                const q = { chains: [] as string[], lo: 0, hi: 0,
                    in(_c: string, v: string[]) { q.chains = v; return q; }, gte(_c: string, v: number) { q.lo = v; return q; },
                    lte(_c: string, v: number) { q.hi = v; return Promise.resolve({ error: null,
                        data: [...table.values()].filter(r => r.user === signedIn && q.chains.includes(r.chain) && r.seq >= q.lo && r.seq <= v) }); } };
                return q;
            },
        }),
    }),
}));

describe('POST /api/authorship/log', () => {
    beforeEach(() => { table.clear(); refuseSteps = false; signedIn = 'user-a'; process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://sb'; process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon'; });
    const call = async (body: unknown, auth = 'Bearer t') => {
        const { POST } = await import('@/app/api/authorship/log/route');
        const res = await POST(new Request('http://x/api/authorship/log', { method: 'POST', headers: { authorization: auth }, body: JSON.stringify(body) }) as never);
        return { status: res.status, body: await res.json() };
    };
    const item = (seq: number, hash = H(seq)) => ({ projectId: 'p1', chain: CH, seq, hash });

    it('logs with server time and is safe to send twice', async () => {
        const a = await call({ items: [item(0), item(1)] });
        expect(a).toMatchObject({ status: 200, body: { ok: true, conflicts: [] } });
        expect(a.body.receipts[1]).toEqual({ chain: CH, seq: 1, hash: H(1), receivedAt: '2026-11-04T20:00:01Z' });
        expect((await call({ items: [item(1)] })).body).toMatchObject({ ok: true, receipts: [{ seq: 1 }] });
    });

    it('a swapped fingerprint is a conflict and the logged one is kept', async () => {
        await call({ items: [item(0)] });
        const b = await call({ items: [item(0, H(7))] });
        expect(b.body).toMatchObject({ ok: false, receipts: [], conflicts: [{ seq: 0, hash: H(7), logged: H(0) }] });
        expect(table.get(`${CH}:0`)?.hash).toBe(H(0));
    });

    it("another account's slot is a conflict too (never a silent pass)", async () => {
        await call({ items: [item(0)] });
        signedIn = 'user-b';
        expect((await call({ items: [item(0, H(5))] })).body).toMatchObject({ ok: false, conflicts: [{ seq: 0, logged: null }] });
    });

    const step = { step: 'visualize.take_added', by_actor: 'ad', step_refs: [{ role: 'shot', id: 'shot-1731' }], device_at: '2026-11-04T19:59:00.000Z', provider: 'fal', model: 'FLUX.2 [pro]' };

    it('stores the step with the fingerprint; an old client (no step) still works', async () => {
        await call({ items: [{ ...item(0), ...step }, item(1)] });
        expect(table.get(`${CH}:0`)).toMatchObject({ hash: H(0), ...step });
        expect(table.get(`${CH}:1`)).toMatchObject({ hash: H(1), step: null, by_actor: null, step_refs: null, device_at: null, provider: null, model: null });
    });

    it('bad step detail → that field is null, the fingerprint is still logged', async () => {
        const r = await call({ items: [{ ...item(0), step: 'Maya waits', by_actor: 'robot', device_at: 'tuesday', provider: 'a\nprompt: Rosie cries',
            step_refs: [{ role: 'shot', id: 'shot-1', c: 'sha256:' + 'f'.repeat(64) }], model: 'FLUX.2 [pro]' }] });
        expect(r.body).toMatchObject({ ok: true, receipts: [{ seq: 0 }] });
        expect(table.get(`${CH}:0`)).toMatchObject({ hash: H(0), step: null, by_actor: null, step_refs: null, device_at: null, provider: null, model: 'FLUX.2 [pro]' });
        expect(JSON.stringify(table.get(`${CH}:0`))).not.toMatch(/Maya|Rosie|sha256:f/);
        const n = await call({ items: [{ ...item(1), step_refs: [{ role: 'character', id: 'Rosie Alvarez' }] }] });
        expect(n.body.ok).toBe(true);
        expect(table.get(`${CH}:1`)?.step_refs).toBeNull();
    });

    it('if the database refuses the step detail, the fingerprints are logged without it and the reply says so', async () => {
        refuseSteps = true;
        const r = await call({ items: [{ ...item(0), ...step }] });
        expect(r.body).toMatchObject({ ok: true, receipts: [{ seq: 0 }], stepError: expect.stringContaining('23514') });
        expect(table.get(`${CH}:0`)).toMatchObject({ hash: H(0) });
        expect(table.get(`${CH}:0`)?.step).toBeUndefined();
    });

    it('refuses content, bad fingerprints and strangers', async () => {
        expect((await call({ items: [{ ...item(0), hash: 'INT. KITCHEN' }] })).status).toBe(400);
        expect((await call({ items: [{ ...item(0), chain: 'x' }] })).status).toBe(400);
        expect((await call({ nope: 1 })).status).toBe(400);
        expect((await call({ items: [item(0)] }, '')).status).toBe(401);
        signedIn = null;
        expect((await call({ items: [item(0)] })).status).toBe(401);
    });
});
