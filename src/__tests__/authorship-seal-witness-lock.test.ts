/* LOCK (owner OK 2026-11-13): two tabs / browsers never fight over a seal's witness.
   Evidence: #app-errors 2026-11-14 00:23 UTC ×2 — "seal 5: the witness changed" with two browsers on one account.
   - the witness route gives ONE witness per seal forever (asked twice, or twice at once → the same witness);
   - receipts are applied onto the STORED seal (a tab holding an older copy can't undo another tab's witness/stamp);
   - old data (two different valid witnesses) merges without a fight: the cloud's wins unless this device shared its own;
   - the same refusal rings the Bell once, not on every pass.
   A TEST key stands in for the published 'storytown-witness-1' (same pattern as authorship-witness.test.ts). */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { hexToBytes } from '@noble/hashes/utils.js';
import { RecordKeeper } from '@/lib/authorship/app/keeper';
import { _closeAllForTests } from '@/lib/authorship/app/store';
import { witnessSeals, _resetWitnessForTests } from '@/lib/authorship/app/witness';
import { stampAndUpgrade, _resetBitcoinForTests } from '@/lib/authorship/app/bitcoin';
import { syncWithCloud, _resetCloudForTests, type CloudDb, type CloudRow } from '@/lib/authorship/app/record-files';
import { serializeTimestamp, applyOp, type Fetch, type Timestamp } from '@/lib/authorship/ots';
import { verifyRecord, witnessBytes, b64uEncode, type Seal, type SealStatement } from '@/lib/authorship';
import { jwkFromSecret, secretKeySigner } from '@/lib/authorship/keys';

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
const envKey = JSON.stringify({ ...jwkFromSecret(TEST_SECRET), d: b64uEncode(TEST_SECRET) });
const subtle = webcrypto.subtle as unknown as SubtleCrypto;
const clock = new Date('2026-11-13T15:00:00.000Z');
let bells: { kind: string; msg: string; detail?: string }[] = [];
const bellFn = (kind: string, msg: string, detail?: string) => { bells.push({ kind, msg, detail }); };
/** One keeper = one tab/browser. Same userId = the same browser profile (shared IndexedDB, Web Locks between them). */
const keeper = (userId = 'u') => new RecordKeeper({ userId, now: () => clock, subtle, bell: bellFn });
const fresh = () => { _closeAllForTests(); (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory(); };
const sealsOf = (files: Record<string, string>) => (files['seals.jsonl'] ?? '').slice(0, -1).split('\n').filter(Boolean).map(l => JSON.parse(l) as Seal);

/* Supabase stand-in: fingerprint log + first-witness store (migration 026), own rows only (RLS). */
const log = new Map<string, string>();
const stored = new Map<string, unknown>();
vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        auth: { getUser: async () => ({ data: { user: { id: 'user-a' } }, error: null }) },
        from: (table: string) => ({
            select: () => {
                const q = { chain: '', n: -1,
                    eq(c: string, v: string | number) { if (c === 'chain') q.chain = v as string; else q.n = v as number; return q; },
                    maybeSingle: async () => {
                        await new Promise(r => setTimeout(r, 1)); // a real network hop: lets two asks interleave
                        if (table === 'authorship_chains') return { error: null, data: null };
                        if (table === 'authorship_witnesses') { const w = stored.get(`${q.chain}:${q.n}`); return { error: null, data: w ? { witness: w } : null }; }
                        const h = log.get(`${q.chain}:${q.n}`);
                        return { error: null, data: h ? { hash: h } : null };
                    } };
                return q;
            },
            insert: async (row: { chain: string; seal: number; witness: unknown }) => {
                await new Promise(r => setTimeout(r, 1));
                const k = `${row.chain}:${row.seal}`;
                if (stored.has(k)) return { error: { code: '23505', message: 'duplicate key' } };
                stored.set(k, row.witness);
                return { error: null };
            },
        }),
    }),
}));
async function route(body: unknown) {
    const { POST } = await import('@/app/api/authorship/witness/route');
    const res = await POST(new Request('http://x/api/authorship/witness', { method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify(body) }) as never);
    return { status: res.status, body: await res.json() };
}
const toRoute = (async (_u: unknown, init?: RequestInit) => {
    const r = await route(JSON.parse(init!.body as string));
    return new Response(JSON.stringify(r.body), { status: r.status });
}) as unknown as typeof fetch;
const wDeps = { token: async () => 't', fetch: toRoute, bell: bellFn, now: () => clock };

/** Pretend calendars (as in authorship-bitcoin.test.ts): POST → pending; GET → Bitcoin once `mined`. */
function network(mined = () => false): Fetch {
    return async (url, init) => {
        const host = new URL(url).origin, name = host.replace('https://', ''), tag = new TextEncoder().encode(name.slice(0, 1));
        if (init.method === 'POST') {
            const msg = init.body!;
            const t: Timestamp = { msg, attestations: [], ops: [{ op: { op: 'append', arg: tag }, stamp: { msg: applyOp({ op: 'append', arg: tag }, msg), attestations: [{ kind: 'pending', uri: `https://${name}-cal` }], ops: [] } }] };
            return { status: 200, arrayBuffer: async () => serializeTimestamp(t).slice().buffer };
        }
        if (!mined()) return { status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
        const c = hexToBytes(url.split('/timestamp/')[1]);
        const t: Timestamp = { msg: c, attestations: [], ops: [{ op: { op: 'sha256' }, stamp: { msg: applyOp({ op: 'sha256' }, c), attestations: [{ kind: 'bitcoin', height: 921_000 }], ops: [] } }] };
        return { status: 200, arrayBuffer: async () => serializeTimestamp(t).slice().buffer };
    };
}
const CALS = ['https://a.pool', 'https://b.pool'];
const bDeps = (mined?: () => boolean) => ({ fetch: network(mined), bell: bellFn, calendars: CALS, now: () => clock });

async function sealedAndLogged(k: RecordKeeper) {
    await k.record('p', { type: 'write.script_saved', w: 'big' });
    await k.seal('p', 'export');
    for (const r of await k.outbox()) log.set(`${r.chain}:${r.seq}`, r.hash);
    return (await k.sealsToUpgrade('p'))[0];
}
const errors = () => bells.filter(b => b.kind === 'error');

beforeEach(() => {
    fresh(); bells = []; log.clear(); stored.clear();
    _resetWitnessForTests(); _resetBitcoinForTests(); _resetCloudForTests();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://sb'; process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';
    process.env.AUTHORSHIP_WITNESS_KEY = envKey;
});

describe('the witness route: one witness per seal, forever', () => {
    it('asked twice → the identical witness; asked twice AT ONCE → both get the same one', async () => {
        const k = keeper();
        const s = await sealedAndLogged(k);
        const ask = { seals: [{ seal: { statement: s.statement, sig: s.sig }, key: await k.publicKey(s.statement.key) }] };
        const [x, y] = await Promise.all([route(ask), route(ask)]);
        const z = await route(ask);
        expect(x.body.results[0].witness).toBeDefined();
        expect(y.body.results[0].witness).toEqual(x.body.results[0].witness);
        expect(z.body.results[0].witness).toEqual(x.body.results[0].witness);
    });
});

describe('two tabs on one record: witness + Bitcoin stamp the same seal', () => {
    const orders: [string, (a: RecordKeeper, b: RecordKeeper) => Promise<unknown>][] = [
        ['witness first, then stamp', async (a, b) => { await witnessSeals(a, 'p', wDeps); await stampAndUpgrade(b, 'p', bDeps()); }],
        ['stamp first, then witness', async (a, b) => { await stampAndUpgrade(b, 'p', bDeps()); await witnessSeals(a, 'p', wDeps); }],
        ['interleaved', (a, b) => Promise.all([witnessSeals(a, 'p', wDeps), stampAndUpgrade(b, 'p', bDeps())])],
    ];
    for (const [name, run] of orders) {
        it(`${name} → one seal with both receipts, zero Bell errors`, async () => {
            const a = keeper(), b = keeper();
            await sealedAndLogged(a);
            await run(a, b);
            const fa = await a.files('p'), fb = await b.files('p');
            expect(fa['seals.jsonl']).toBe(fb['seals.jsonl']);
            const [s] = sealsOf(fa);
            expect(s.witness).not.toBeNull();
            expect(s.ots.length).toBe(2);
            expect(verifyRecord(fa).errors).toEqual([]);
            expect(errors()).toEqual([]);
        });
    }
    it('stale copies: a tab holding the seal from BEFORE the other tab wrote can undo nothing', async () => {
        const a = keeper(), b = keeper();
        const stale = await sealedAndLogged(a); // both tabs read it now: no witness, no stamp
        await witnessSeals(a, 'p', wDeps);
        let mined = false;
        await stampAndUpgrade(a, 'p', bDeps(() => mined));
        mined = true;
        await stampAndUpgrade(a, 'p', bDeps(() => mined)); // anchored in Bitcoin
        const now = sealsOf(await a.files('p'))[0];
        expect(now.ots.some(o => o.state === 'anchored')).toBe(true);
        // tab B still holds `stale` (witness null, no receipts) and writes with it
        await b.upgradeSeal(stale);
        await b.upgradeSeal({ ...stale, witness: null, ots: [] });
        expect(sealsOf(await b.files('p'))[0]).toEqual(now);
        expect(errors()).toEqual([]);
    });
    it('both tabs witness the same seal at once → the same witness, zero Bell errors', async () => {
        const a = keeper(), b = keeper();
        await sealedAndLogged(a);
        await Promise.all([witnessSeals(a, 'p', wDeps), (async () => { _resetWitnessForTests(); return witnessSeals(b, 'p', wDeps); })()]);
        expect(sealsOf(await a.files('p'))[0].witness).toEqual(sealsOf(await b.files('p'))[0].witness);
        expect(errors()).toEqual([]);
    });
});

describe('old data: two DIFFERENT valid witnesses already on two copies', () => {
    async function twoWitnesses() {
        const a = keeper('ua');
        const s = await sealedAndLogged(a);
        const sign = async (received: string) => ({ key: 'storytown-witness-1', received, sig: b64uEncode(await secretKeySigner(TEST_SECRET).sign(witnessBytes(s.statement, received))) });
        const wDevice = await sign('2026-11-13T15:00:01.000Z'), wCloud = await sign('2026-11-13T15:00:02.000Z');
        await a.upgradeSeal({ ...s, witness: wDevice });
        // the cloud copy of the same chain carries the server's OTHER witness
        const files = await a.files('p');
        const cloudFiles = { ...files, 'seals.jsonl': files['seals.jsonl'].replace(JSON.stringify(wDevice.sig), JSON.stringify(wCloud.sig)).replace(wDevice.received, wCloud.received) };
        expect(verifyRecord(cloudFiles).errors).toEqual([]);
        return { a, wDevice, wCloud, cloudFiles };
    }
    it('not shared from this device → the cloud\'s witness is kept, no Bell, record verifies', async () => {
        const { a, wCloud, cloudFiles } = await twoWitnesses();
        const m = await a.merge('p', cloudFiles, 'the cloud', { cloud: true });
        expect(m.conflicts).toEqual([]);
        const files = await a.files('p');
        expect(sealsOf(files)[0].witness).toEqual(wCloud);
        expect(verifyRecord(files).errors).toEqual([]);
        expect(bells).toEqual([]);
    });
    it('already exported from this device → keeps its own, ONE plain Bell line (not per sync), the cloud push carries the cloud\'s', async () => {
        const { a, wDevice, wCloud, cloudFiles } = await twoWitnesses();
        await a.files('p', 'share'); // an export / proof package took it
        for (let i = 0; i < 3; i++) expect((await a.merge('p', cloudFiles, 'the cloud', { cloud: true })).conflicts).toEqual([]);
        expect(sealsOf(await a.files('p'))[0].witness).toEqual(wDevice);
        expect(sealsOf(await a.files('p', 'cloud'))[0].witness).toEqual(wCloud);
        expect(bells.length).toBe(1);
        expect(bells[0]).toMatchObject({ kind: 'warning', msg: expect.stringMatching(/two Story Town witnesses/) });
        expect(verifyRecord(await a.files('p')).errors).toEqual([]);
    });
    it('a repeated refusal rings the Bell once per seal per session', async () => {
        const a = keeper();
        const s = await sealedAndLogged(a);
        const bad = { ...s, statement: { ...s.statement, reason: 'session_end' as const } };
        for (let i = 0; i < 3; i++) await expect(a.upgradeSeal(bad)).rejects.toThrow(/signed statement/);
        expect(errors().length).toBe(1);
    });
});

describe('cloud sync between two browsers', () => {
    it('A witnesses + stamps, B pulls: identical seals; pushing again is not refused', async () => {
        let rows: CloudRow[] = [];
        const db: CloudDb = { pull: async () => ({ rows }), push: async (r) => { rows = [...rows.filter(x => !r.some(y => y.chain === x.chain)), ...r]; return { ok: true }; } };
        const a = keeper('ua');
        await sealedAndLogged(a);
        await witnessSeals(a, 'p', wDeps);
        await stampAndUpgrade(a, 'p', bDeps());
        await syncWithCloud(a, db, 'p', 'sb:ua', bellFn);
        const b = keeper('ub');
        _resetCloudForTests();
        await syncWithCloud(b, db, 'p', 'sb:ua', bellFn);
        expect((await b.files('p'))['seals.jsonl']).toBe((await a.files('p'))['seals.jsonl']);
        expect(bells).toEqual([]);
    });
});

describe('the open checker still reads a written record', () => {
    // (A witness here is signed by the TEST key, which the real CLI rightly refuses; this checks the seal line + proof
    //  written through the new upgradeSeal path, from two tabs, stale copy included.)
    it('tools/authorship-verify checks out a record stamped by two tabs (node, no app code)', async () => {
        const a = keeper(), b = keeper();
        const stale = await sealedAndLogged(a);
        await stampAndUpgrade(a, 'p', bDeps());
        await b.upgradeSeal(stale);
        const dir = mkdtempSync(join(tmpdir(), 'seal-witness-'));
        for (const [p, t] of Object.entries(await a.files('p'))) {
            mkdirSync(dirname(join(dir, 'authorship', p)), { recursive: true });
            writeFileSync(join(dir, 'authorship', p), p.endsWith('.ots') ? Buffer.from(t, 'latin1') : t);
        }
        expect(execFileSync('node', ['tools/authorship-verify/cli.ts', dir], { encoding: 'utf8' })).toMatch(/RECORD CHECKS OUT/);
    });
});
