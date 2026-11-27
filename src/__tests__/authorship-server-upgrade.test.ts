/* server-ots-upgrade (owner GO 2026-11-21): our server collects Bitcoin confirmations for waiting stamps.
   - add-only: only seals + ots change; statement/sig/witness and every other line stay byte-identical;
   - one stamp's error doesn't stop the rest;
   - a server-upgraded seal merges into the author's browser (the existing cloud → local merge, add-only);
   - a stale tab whose push is refused pulls the cloud copy and retries once;
   - route auth: no CRON_SECRET → 401 for everyone; the cron bearer → runs; anything else → 401.
   Pretend calendars (same as authorship-bitcoin.test.ts). */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { webcrypto } from 'node:crypto';
import { hexToBytes } from '@noble/hashes/utils.js';
import { NextRequest } from 'next/server';
import { RecordKeeper } from '@/lib/authorship/app/keeper';
import { _closeAllForTests } from '@/lib/authorship/app/store';
import { stampAndUpgrade, _resetBitcoinForTests } from '@/lib/authorship/app/bitcoin';
import { cloudRows, filesFromCloud, syncWithCloud, _resetCloudForTests, type CloudDb, type CloudRow } from '@/lib/authorship/app/record-files';
import { serializeTimestamp, applyOp, type Fetch, type Timestamp } from '@/lib/authorship/ots';
import { verifyRecord, type Seal } from '@/lib/authorship';
import { upgradeRow } from '@/lib/authorship/server-upgrade';
import { runStampUpgrade, whoIsAsking } from '@/app/api/authorship/upgrade-stamps/run';
import { GET } from '@/app/api/authorship/upgrade-stamps/route';
import type { SupabaseClient } from '@supabase/supabase-js';

const subtle = webcrypto.subtle as unknown as SubtleCrypto;
const clock = new Date('2026-11-04T23:00:00.000Z');
const bell = () => undefined;
const keeper = () => new RecordKeeper({ userId: 'u', now: () => clock, subtle, bell });
const fresh = () => { _closeAllForTests(); (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory(); };
beforeEach(() => { fresh(); _resetBitcoinForTests(); _resetCloudForTests(); });

function network(mined: boolean) {
    const f: Fetch = async (url, init) => {
        const name = new URL(url).origin.replace('https://', '');
        if (init.method === 'POST') {
            const tag = new TextEncoder().encode(name.slice(0, 1));
            const t: Timestamp = { msg: init.body!, attestations: [], ops: [{ op: { op: 'append', arg: tag }, stamp: { msg: applyOp({ op: 'append', arg: tag }, init.body!), attestations: [{ kind: 'pending', uri: `https://${name}-cal` }], ops: [] } }] };
            return { status: 200, arrayBuffer: async () => serializeTimestamp(t).slice().buffer };
        }
        if (!mined) return { status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
        const c = hexToBytes(url.split('/timestamp/')[1]);
        const t: Timestamp = { msg: c, attestations: [], ops: [{ op: { op: 'sha256' }, stamp: { msg: applyOp({ op: 'sha256' }, c), attestations: [{ kind: 'bitcoin', height: 921_000 }], ops: [] } }] };
        return { status: 200, arrayBuffer: async () => serializeTimestamp(t).slice().buffer };
    };
    return f;
}
const CALS = ['https://a.pool', 'https://b.pool'];
const sealsOf = (text: string) => text.slice(0, -1).split('\n').map(l => JSON.parse(l) as Seal);

/** A browser with `n` stamped-but-waiting seals, and its cloud row. */
async function waitingProject(n = 1) {
    const k = keeper();
    for (let i = 0; i < n; i++) {
        await k.record('p', { type: 'write.script_saved', w: 'big', refs: [{ role: 'script', content: { kind: 'text', value: `draft ${i}` } }] });
        await k.seal('p', 'export');
    }
    await stampAndUpgrade(k, 'p', { fetch: network(false), bell, calendars: CALS, now: () => clock });
    const [row] = cloudRows(await k.files('p', 'cloud'), 'p', 'sb:u');
    return { k, row };
}

describe('upgradeRow (server, pure)', () => {
    it('confirmed: only the stamp changes — statement, sig, witness kept; the record checks out', async () => {
        const { row } = await waitingProject();
        const r = await upgradeRow(row, { fetch: network(true), limit: 10 });
        expect(r).toMatchObject({ checked: 1, confirmed: 1, waiting: 0, errors: [] });
        const [before] = sealsOf(row.seals), [after] = sealsOf(r.seals!);
        expect(after.statement).toEqual(before.statement);
        expect(after.sig).toBe(before.sig);
        expect(after.witness).toEqual(before.witness);
        expect(after.ots.every(o => o.state === 'anchored' && o.block === 921_000)).toBe(true);
        expect(Object.keys(r.ots!)).toEqual(Object.keys(row.ots));
        expect(verifyRecord(filesFromCloud([{ ...row, seals: r.seals!, ots: r.ots! }])).errors).toEqual([]);
    });

    it('still waiting → nothing to write', async () => {
        const { row } = await waitingProject();
        const r = await upgradeRow(row, { fetch: network(false), limit: 10 });
        expect(r).toMatchObject({ checked: 1, confirmed: 0, waiting: 1, errors: [] });
        expect(r.seals).toBeUndefined();
    });

    it("one stamp's error doesn't stop the rest; the broken one's line stays byte-identical", async () => {
        const { row } = await waitingProject(2);
        const [first] = Object.keys(row.ots).sort();
        const broken: CloudRow = { ...row, ots: { ...row.ots, [first]: btoa('not an ots file') } };
        const r = await upgradeRow(broken, { fetch: network(true), limit: 10 });
        expect(r.checked).toBe(2);
        expect(r.confirmed).toBe(1);
        expect(r.errors).toHaveLength(1);
        const oldLines = row.seals.split('\n'), newLines = r.seals!.split('\n');
        expect(newLines.filter((l, i) => l === oldLines[i])).toHaveLength(2); // the broken seal's line + the final ''
        expect(r.ots![first]).toBe(broken.ots[first]);
    });

    it('batch limit: never checks more than asked', async () => {
        const { row } = await waitingProject(2);
        expect((await upgradeRow(row, { fetch: network(true), limit: 1 })).checked).toBe(1);
    });
});

describe('the author\'s browser picks the server\'s receipts up', () => {
    it('a server-upgraded seal merges locally on project load (add-only)', async () => {
        const { k, row } = await waitingProject();
        const r = await upgradeRow(row, { fetch: network(true), limit: 10 });
        const cloud: CloudDb = { pull: async () => ({ rows: [{ ...row, seals: r.seals!, ots: r.ots! }] }), push: async () => ({ ok: true }) };
        const res = await syncWithCloud(k, cloud, 'p', 'sb:u', bell, { pull: true });
        expect(res.pulled).toMatchObject({ ok: true, sealsUpgraded: 1, conflicts: [] });
        const [s] = sealsOf((await k.files('p'))['seals.jsonl']);
        expect(s.ots.every(o => o.state === 'anchored')).toBe(true);
        expect(await k.sealsNeedingBitcoin('p')).toEqual([]);
        expect((await k.check('p')).errors).toEqual([]);
    });

    it('a stale tab whose push is refused joins the cloud copy and retries once', async () => {
        const { k, row } = await waitingProject();
        const r = await upgradeRow(row, { fetch: network(true), limit: 10 });
        let cloudRow: CloudRow = { ...row, seals: r.seals!, ots: r.ots! };
        let pushes = 0;
        const cloud: CloudDb = {
            pull: async () => ({ rows: [cloudRow] }),
            async push(rows) {
                pushes++;
                if (!sealsOf(rows[0].seals).every(s => s.ots.some(o => o.state === 'anchored'))) return { error: 'authorship: a seal may only gain receipts' };
                cloudRow = rows[0]; return { ok: true };
            },
        };
        await k.record('p', { type: 'write.script_saved', w: 'big' }); // new local work → this tab pushes its old copy
        const bells: string[] = [];
        const res = await syncWithCloud(k, cloud, 'p', 'sb:u', (_k, m) => { bells.push(m); }, { pull: false });
        expect(bells).toEqual([]);
        expect(res.pushed).toBe(1);
        expect(pushes).toBe(2);
    });
});

/* A stand-in for the service-role client: authorship_chains + authorship_stamp_runs. */
function fakeSb(rows: (CloudRow & { updated_at: string })[], opts: { changedMeanwhile?: boolean } = {}) {
    const updates: { cols: string[]; chain: string; updated_at: string }[] = [];
    const runs: Record<string, unknown>[] = [];
    const sb = {
        from(table: string) {
            if (table === 'authorship_stamp_runs') return { insert: async (r: Record<string, unknown>) => { runs.push(r); return { error: null }; } };
            const q = {
                select: () => q, like: () => q, order: () => q,
                range: async () => ({ data: rows.map(({ chain, seals, ots, updated_at }) => ({ chain, seals, ots, updated_at })), error: null }),
                update(body: Record<string, unknown>) {
                    const eqs: Record<string, string> = {};
                    const u = {
                        eq(c: string, v: string) { eqs[c] = v; return u; },
                        async select() {
                            updates.push({ cols: Object.keys(body).sort(), chain: eqs.chain, updated_at: eqs.updated_at });
                            return { data: opts.changedMeanwhile ? [] : [{ chain: eqs.chain }], error: null };
                        },
                    };
                    return u;
                },
            };
            return q;
        },
    };
    return { sb: sb as unknown as SupabaseClient, updates, runs };
}

describe('runStampUpgrade (the job)', () => {
    it('writes only seals + ots, only if the row is unchanged, and records the run', async () => {
        const { row } = await waitingProject();
        const f = fakeSb([{ ...row, updated_at: '2026-11-05T00:00:00Z' }]);
        const r = await runStampUpgrade(f.sb, 'cron', network(true));
        expect(r.recorded).toBe(true);
        expect(r.counts).toMatchObject({ chains: 1, checked: 1, confirmed: 1, waiting: 0, errors: 0, left_over: 0 });
        expect(f.updates).toEqual([{ cols: ['ots', 'seals'], chain: row.chain, updated_at: '2026-11-05T00:00:00Z' }]);
        expect(f.runs).toEqual([expect.objectContaining({ by: 'cron', confirmed: 1 })]);
    });

    it('the author wrote the chain meanwhile → not counted as confirmed, said in the run', async () => {
        const { row } = await waitingProject();
        const f = fakeSb([{ ...row, updated_at: 'x' }], { changedMeanwhile: true });
        const r = await runStampUpgrade(f.sb, 'owner', network(true));
        expect(r.counts).toMatchObject({ confirmed: 0, waiting: 1 });
        expect(r.counts.error_notes[0]).toMatch(/changed while checking/);
    });
});

describe('route auth', () => {
    const saved = process.env.CRON_SECRET;
    afterEach(() => { if (saved === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = saved; });
    const req = (auth?: string) => new NextRequest('http://localhost/api/authorship/upgrade-stamps', { headers: auth ? { authorization: auth } : {} });

    it('no CRON_SECRET on the server → 401 for everyone, "not set up"', async () => {
        delete process.env.CRON_SECRET;
        const res = await GET(req('Bearer anything'));
        expect(res.status).toBe(401);
        expect(await res.json()).toMatchObject({ ok: false, notSetUp: true });
    });

    it('the cron bearer passes; a wrong one or none is refused', async () => {
        process.env.CRON_SECRET = 's3cret-value';
        expect(await whoIsAsking(req('Bearer s3cret-value'))).toEqual({ by: 'cron' });
        expect(await whoIsAsking(req('Bearer s3cret-valuX'))).toHaveProperty('refused');
        expect(await whoIsAsking(req())).toHaveProperty('refused');
        expect((await GET(req('Bearer nope'))).status).toBe(401);
    });
});
