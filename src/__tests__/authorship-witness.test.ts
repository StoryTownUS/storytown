/* Authorship Phase 2 step 4: Story Town's witness co-signs seals. The real private key never appears in a test:
   here a TEST key stands in for the published 'storytown-witness-1' (vi.mock below). The real published key is
   tested unmocked in authorship-witness-key.test.ts. */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { RecordKeeper } from '@/lib/authorship/app/keeper';
import { _closeAllForTests } from '@/lib/authorship/app/store';
import { witnessSeals, _resetWitnessForTests } from '@/lib/authorship/app/witness';
import { LATE_MS } from '@/lib/authorship/app/bitcoin';
import { verifyRecord, witnessBytes, b64uEncode, canonicalize, type Seal, type SealStatement } from '@/lib/authorship';
import { jwkFromSecret, secretKeySigner } from '@/lib/authorship/keys';
import { witnessProblem } from '@/lib/authorship/witness';

vi.mock('@/lib/authorship/witness', async (importOriginal) => {
    const o = await importOriginal<typeof import('@/lib/authorship/witness')>();
    const { jwkFromSecret: pub } = await import('@/lib/authorship/keys');
    const { canonicalize: jcs } = await import('@/lib/authorship/canonical');
    const KEYS = { 'storytown-witness-1': { kind: 'device' as const, alg: 'ES256' as const, jwk: pub(new Uint8Array(32).fill(7)) } };
    return {
        ...o,
        STORYTOWN_WITNESS_KEYS: KEYS,
        witnessProblem: (st: SealStatement, w: Seal['witness'], keys = KEYS) => o.witnessProblem(st, w!, keys),
        witnessKeysFile: (used: Iterable<string>) => {
            const ids = [...new Set(used)].filter(id => id in KEYS).sort();
            return ids.length ? jcs({ v: 'authorship/v1', keys: Object.fromEntries(ids.map(id => [id, KEYS[id as keyof typeof KEYS]])) }) + '\n' : undefined;
        },
    };
});

const TEST_SECRET = new Uint8Array(32).fill(7);
const ATTACKER = new Uint8Array(32).fill(9);
const testJwk = jwkFromSecret(TEST_SECRET);
const envKey = JSON.stringify({ ...testJwk, d: b64uEncode(TEST_SECRET) });

const subtle = webcrypto.subtle as unknown as SubtleCrypto;
let bells: { kind: string; msg: string }[] = [];
const clock = new Date('2026-11-05T15:00:00.000Z');
const keeper = () => new RecordKeeper({ userId: 'u', now: () => clock, subtle, bell: (kind, msg) => { bells.push({ kind, msg }); } });
const fresh = () => { _closeAllForTests(); (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory(); };
const bellFn = (kind: string, msg: string) => { bells.push({ kind, msg }); };
const seals = (files: Record<string, string>) => (files['seals.jsonl'] ?? '').slice(0, -1).split('\n').filter(Boolean).map(l => JSON.parse(l) as Seal);

async function signAs(secret: Uint8Array, st: SealStatement, received: string, key = 'storytown-witness-1') {
    return { key, received, sig: b64uEncode(await secretKeySigner(secret).sign(witnessBytes(st, received))) };
}

/* Supabase stand-in: the fingerprint log + the first-witness store (migration 026), own rows only (RLS). */
const log = new Map<string, { hash: string; user: string }>();
const stored = new Map<string, unknown>(); // `${user}:${chain}:${seal}` → witness
let signedIn: string | null = 'user-a';
vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        auth: { getUser: async () => (signedIn ? { data: { user: { id: signedIn } }, error: null } : { data: { user: null }, error: { message: 'bad' } }) },
        from: (table: string) => ({
            select: () => {
                const q = { chain: '', n: -1,
                    eq(c: string, v: string | number) { if (c === 'chain') q.chain = v as string; else q.n = v as number; return q; },
                    maybeSingle: async () => {
                        if (table === 'authorship_chains') return { error: null, data: null };
                        if (table === 'authorship_witnesses') {
                            const w = stored.get(`${signedIn}:${q.chain}:${q.n}`);
                            return { error: null, data: w ? { witness: w } : null };
                        }
                        const r = log.get(`${q.chain}:${q.n}`);
                        return { error: null, data: r && r.user === signedIn ? { hash: r.hash } : null };
                    } };
                return q;
            },
            insert: async (row: { chain: string; seal: number; witness: unknown }) => {
                const k = `${signedIn}:${row.chain}:${row.seal}`;
                if (stored.has(k)) return { error: { code: '23505', message: 'duplicate' } };
                stored.set(k, row.witness);
                return { error: null };
            },
        }),
    }),
}));

async function route(body: unknown, auth = 'Bearer t') {
    const { POST } = await import('@/app/api/authorship/witness/route');
    const res = await POST(new Request('http://x/api/authorship/witness', { method: 'POST', headers: { authorization: auth }, body: JSON.stringify(body) }) as never);
    return { status: res.status, body: await res.json() };
}
/** The app's fetch → the real route. */
const toRoute = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const r = await route(JSON.parse(init!.body as string), (init!.headers as Record<string, string>).Authorization);
    return new Response(JSON.stringify(r.body), { status: r.status });
}) as unknown as typeof fetch;

async function sealedAndLogged(logIt = true) {
    const k = keeper();
    await k.record('p', { type: 'write.script_saved', w: 'big' });
    await k.seal('p', 'export');
    if (logIt) for (const r of await k.outbox()) log.set(`${r.chain}:${r.seq}`, { hash: r.hash, user: 'user-a' });
    return k;
}
const deps = { token: async () => 't', fetch: toRoute, bell: bellFn, now: () => clock }; // the test's clock, never the real one (time bomb)

beforeEach(() => {
    fresh(); bells = []; log.clear(); stored.clear(); signedIn = 'user-a'; _resetWitnessForTests(); vi.mocked(toRoute).mockClear();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://sb'; process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';
    process.env.AUTHORSHIP_WITNESS_KEY = envKey;
});

describe('witness in the app → route → record', () => {
    it('a sealed, logged decision gets witnessed; the record checks out with "witnessed 1 of 1"', async () => {
        const k = await sealedAndLogged();
        expect(await witnessSeals(k, 'p', deps)).toEqual({ witnessed: 1, waiting: 0, failed: 0 });
        const files = await k.files('p');
        const [s] = seals(files);
        expect(s.witness?.key).toBe('storytown-witness-1');
        expect(witnessProblem(s.statement, s.witness!)).toBeNull();
        expect(files['witness-keys.json']).toContain(testJwk.x);
        const rep = verifyRecord(files);
        expect(rep.errors).toEqual([]);
        expect(rep.totals.sealsWitnessed).toBe(1);
        // done: no more asking
        vi.mocked(toRoute).mockClear();
        await witnessSeals(k, 'p', deps);
        expect(toRoute).not.toHaveBeenCalled();
        expect(bells).toEqual([]);
    });
    it('only the statement + device signature + public key are sent — no decisions', async () => {
        const k = await sealedAndLogged();
        await witnessSeals(k, 'p', deps);
        const sent = JSON.parse((vi.mocked(toRoute).mock.calls[0][1] as RequestInit).body as string);
        expect(Object.keys(sent.seals[0]).sort()).toEqual(['key', 'seal']);
        expect(Object.keys(sent.seals[0].seal).sort()).toEqual(['sig', 'statement']);
    });
    it('not in the server log yet → waiting, quiet; a day later the Bell says so (once)', async () => {
        const k = await sealedAndLogged(false);
        expect(await witnessSeals(k, 'p', deps)).toEqual({ witnessed: 0, waiting: 1, failed: 0 });
        expect(bells).toEqual([]);
        const late = { ...deps, now: () => new Date(clock.getTime() + LATE_MS + 1) };
        await witnessSeals(k, 'p', late);
        await witnessSeals(k, 'p', late);
        expect(bells).toEqual([{ kind: 'warning', msg: "A seal hasn't been witnessed by Story Town yet" }]);
    });
    it('server not set up / signed out / offline → waiting, quiet', async () => {
        const k = await sealedAndLogged();
        delete process.env.AUTHORSHIP_WITNESS_KEY;
        expect((await witnessSeals(k, 'p', deps)).waiting).toBe(1);
        expect((await witnessSeals(k, 'p', { ...deps, token: async () => null })).waiting).toBe(1);
        expect((await witnessSeals(k, 'p', { ...deps, fetch: (async () => { throw new TypeError('offline'); }) as never })).waiting).toBe(1);
        expect(bells).toEqual([]);
        expect(seals(await k.files('p'))[0].witness).toBeNull();
    });
    it('a reply signed by some other key is refused (Bell) and nothing is kept', async () => {
        const k = await sealedAndLogged();
        const [s] = seals(await k.files('p'));
        const forged = await signAs(ATTACKER, s.statement, '2026-11-05T15:00:01.000Z');
        const f = (async () => new Response(JSON.stringify({ results: [{ chain: s.statement.chain, seal: 0, witness: forged }] }))) as unknown as typeof fetch;
        expect((await witnessSeals(k, 'p', { ...deps, fetch: f })).failed).toBe(1);
        expect(bells.map(b => b.msg)).toContain("A seal's receipts couldn't be added");
        expect(seals(await k.files('p'))[0].witness).toBeNull();
    });
});

describe('POST /api/authorship/witness', () => {
    async function ask(k: RecordKeeper) {
        const [s] = seals(await k.files('p'));
        return { s, a: { seal: { statement: s.statement, sig: s.sig }, key: (await k.publicKey(s.statement.key))! } };
    }
    it('signs JCS({statement, received}) with server time', async () => {
        const { s, a } = await ask(await sealedAndLogged());
        const before = Date.now();
        const r = await route({ seals: [a] });
        expect(r.status).toBe(200);
        const w = r.body.results[0].witness;
        expect(Date.parse(w.received)).toBeGreaterThanOrEqual(before - 5);
        expect(witnessProblem(s.statement, w)).toBeNull();
    });
    it('refuses a bad device signature, the wrong key, a swapped head, another account, and malformed asks', async () => {
        const k = await sealedAndLogged();
        const { a } = await ask(k);
        const badSig = { ...a, seal: { ...a.seal, sig: a.seal.sig.slice(0, -2) + (a.seal.sig.endsWith('AA') ? 'AB' : 'AA') } };
        expect((await route({ seals: [badSig] })).body.results[0].problem).toMatch(/signature/);
        const otherKey = { ...a, key: { ...a.key, jwk: jwkFromSecret(ATTACKER) } };
        expect((await route({ seals: [otherKey] })).body.results[0].problem).toMatch(/not the one the seal names/);
        const st = a.seal.statement;
        log.set(`${st.chain}:${st.seq}`, { hash: 'sha256:' + '0'.repeat(64), user: 'user-a' });
        expect((await route({ seals: [a] })).body.results[0].problem).toMatch(/different fingerprint/);
        log.set(`${st.chain}:${st.seq}`, { hash: st.head, user: 'user-b' });
        expect((await route({ seals: [a] })).body.results[0]).toMatchObject({ waiting: 'not_logged' });
        expect((await route({ seals: [{ seal: { statement: { ...st, extra: 1 }, sig: 'x' }, key: a.key }] })).body.results[0].problem).toMatch(/bad statement/);
        expect((await route({ nope: 1 })).status).toBe(400);
        expect((await route({ seals: Array(21).fill(a) })).status).toBe(413);
        expect((await route({ seals: [a] }, '')).status).toBe(401);
        signedIn = null;
        expect((await route({ seals: [a] })).status).toBe(401);
    });
    it('no key on the server → 503; a key that is not the published one → 500 that never shows the key', async () => {
        const { a } = await ask(await sealedAndLogged());
        delete process.env.AUTHORSHIP_WITNESS_KEY;
        expect((await route({ seals: [a] })).status).toBe(503);
        process.env.AUTHORSHIP_WITNESS_KEY = JSON.stringify({ ...jwkFromSecret(ATTACKER), d: b64uEncode(ATTACKER) });
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const r = await route({ seals: [a] });
        expect(r.status).toBe(500);
        const said = JSON.stringify(r.body) + JSON.stringify(err.mock.calls);
        expect(said).not.toContain(b64uEncode(ATTACKER));
        err.mockRestore();
    });
});

describe('the checker trusts only the published witness key', () => {
    async function witnessed() {
        const k = await sealedAndLogged();
        await witnessSeals(k, 'p', deps);
        return k.files('p');
    }
    it('a forged witness-keys.json (same id, other key) fails', async () => {
        const files = await witnessed();
        const [s] = seals(files);
        const forgedSeal = { ...s, witness: await signAs(ATTACKER, s.statement, s.witness!.received) };
        const forgedKeys = canonicalize({ v: 'authorship/v1', keys: { 'storytown-witness-1': { kind: 'device', alg: 'ES256', jwk: jwkFromSecret(ATTACKER) } } }) + '\n';
        const rep = verifyRecord({ ...files, 'seals.jsonl': canonicalize(forgedSeal) + '\n', 'witness-keys.json': forgedKeys });
        expect(rep.errors.map(e => e.code)).toContain('E_SIG');
    });
    it('a witness under a made-up key id is not counted (warning), the creator seal still checks out', async () => {
        const files = await witnessed();
        const [s] = seals(files);
        const own = { ...s, witness: await signAs(ATTACKER, s.statement, s.witness!.received, 'storytown-witness-9') };
        const keys = canonicalize({ v: 'authorship/v1', keys: { 'storytown-witness-9': { kind: 'device', alg: 'ES256', jwk: jwkFromSecret(ATTACKER) } } }) + '\n';
        const rep = verifyRecord({ ...files, 'seals.jsonl': canonicalize(own) + '\n', 'witness-keys.json': keys });
        expect(rep.errors).toEqual([]);
        expect(rep.totals.sealsWitnessed).toBe(0);
        expect(rep.warnings.map(w => w.code)).toContain('W_UNKNOWN_WITNESS');
    });
    it('moving the witness time by one millisecond fails', async () => {
        const files = await witnessed();
        const [s] = seals(files);
        const moved = { ...s, witness: { ...s.witness!, received: s.witness!.received.replace(/\d{3}Z$/, m => String((Number(m.slice(0, 3)) + 1) % 1000).padStart(3, '0') + 'Z') } };
        expect(verifyRecord({ ...files, 'seals.jsonl': canonicalize(moved) + '\n' }).errors.map(e => e.code)).toContain('E_SIG');
    });
    it('without witness-keys.json in the file the published key still checks it', async () => {
        const files = await witnessed();
        const { 'witness-keys.json': _drop, ...rest } = files;
        expect(verifyRecord(rest).totals.sealsWitnessed).toBe(1);
    });
    it('merge: a witnessed copy upgrades a fresh browser; a forged witness is refused', async () => {
        const files = await witnessed();
        fresh();
        const b = keeper();
        expect((await b.merge('p', files, 'the cloud')).ok).toBe(true);
        expect(seals(await b.files('p'))[0].witness?.key).toBe('storytown-witness-1');
        const [s] = seals(files);
        const forged = { ...s, witness: await signAs(ATTACKER, s.statement, s.witness!.received) };
        fresh();
        const c = keeper();
        const m = await c.merge('p', { ...files, 'seals.jsonl': canonicalize(forged) + '\n' }, 'a file');
        expect(m.ok).toBe(false);
        expect(seals(await c.files('p')).every(x => x.witness === null)).toBe(true);
    });
});
