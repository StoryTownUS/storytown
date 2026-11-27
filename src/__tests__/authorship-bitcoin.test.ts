/* Authorship Phase 2 step 3: Bitcoin stamping in the app — stamp on seal, receipts in the export / import / cloud,
   upgrade to Bitcoin, loud when late. The calendars are a pretend network here (the real ones are proven in
   authorship-ots.test.ts with real files). */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, it, expect, beforeEach } from 'vitest';
import { webcrypto } from 'node:crypto';
import JSZip from 'jszip';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { RecordKeeper } from '@/lib/authorship/app/keeper';
import { _closeAllForTests } from '@/lib/authorship/app/store';
import { stampAndUpgrade, _resetBitcoinForTests, LATE_MS } from '@/lib/authorship/app/bitcoin';
import { addRecordToZip, readRecordFromZip, importRecord, cloudRows, filesFromCloud, type ZipLike } from '@/lib/authorship/app/record-files';
import { serializeTimestamp, applyOp, type Fetch, type Timestamp } from '@/lib/authorship/ots';
import { verifyRecord, type Seal } from '@/lib/authorship';

const subtle = webcrypto.subtle as unknown as SubtleCrypto;
let bells: { kind: string; msg: string }[] = [];
let clock = new Date('2026-11-04T23:00:00.000Z');
const keeper = () => new RecordKeeper({ userId: 'u', now: () => clock, subtle, bell: (kind, msg) => { bells.push({ kind, msg }); } });
const fresh = () => { _closeAllForTests(); (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory(); };
beforeEach(() => { fresh(); bells = []; _resetBitcoinForTests(); clock = new Date('2026-11-04T23:00:00.000Z'); });

/** Pretend calendars: POST /digest → pending; GET /timestamp → 404 until `mined`, then a Bitcoin attestation. */
function network(opts: { down?: string[]; mined?: () => boolean } = {}) {
    const calls: string[] = [];
    const f: Fetch = async (url, init) => {
        calls.push(`${init.method} ${url}`);
        const host = new URL(url).origin;
        if (opts.down?.includes(host)) throw new TypeError('Failed to fetch');
        const name = host.replace('https://', '');
        const tag = new TextEncoder().encode(name.slice(0, 1));
        if (init.method === 'POST') {
            const msg = init.body!;
            const t: Timestamp = { msg, attestations: [], ops: [{ op: { op: 'append', arg: tag }, stamp: { msg: applyOp({ op: 'append', arg: tag }, msg), attestations: [{ kind: 'pending', uri: `https://${name}-cal` }], ops: [] } }] };
            return { status: 200, arrayBuffer: async () => serializeTimestamp(t).slice().buffer };
        }
        if (!opts.mined?.()) return { status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
        const commitment = hexToBytes(url.split('/timestamp/')[1]);
        const t: Timestamp = { msg: commitment, attestations: [], ops: [{ op: { op: 'sha256' }, stamp: { msg: applyOp({ op: 'sha256' }, commitment), attestations: [{ kind: 'bitcoin', height: 921_000 }], ops: [] } }] };
        return { status: 200, arrayBuffer: async () => serializeTimestamp(t).slice().buffer };
    };
    return { f, calls };
}
const CALS = ['https://a.pool', 'https://b.pool'];
const bellFn = (kind: string, msg: string) => { bells.push({ kind, msg }); };
const seals = (files: Record<string, string>) => (files['seals.jsonl'] ?? '').slice(0, -1).split('\n').filter(Boolean).map(l => JSON.parse(l) as Seal);

async function sealedProject() {
    const k = keeper();
    await k.record('p', { type: 'write.script_saved', w: 'big' });
    await k.seal('p', 'export');
    return k;
}

describe('stamping in the app', () => {
    it('a new seal gets stamped: receipts read off the proof, proof in the record, record checks out', async () => {
        const k = await sealedProject();
        const net = network();
        const r = await stampAndUpgrade(k, 'p', { fetch: net.f, bell: bellFn, calendars: CALS, now: () => clock });
        expect(r).toMatchObject({ stamped: 1, waiting: 0, failed: 0 });
        const files = await k.files('p');
        const [s] = seals(files);
        expect(s.ots.map(o => [o.calendar, o.state])).toEqual([['https://a.pool-cal', 'pending'], ['https://b.pool-cal', 'pending']]);
        expect(files[s.ots[0].file]).toBeDefined();
        expect(verifyRecord(files).errors).toEqual([]);
        // only blinded fingerprints left the device
        expect(net.calls.every(c => c.startsWith('POST'))).toBe(true);
        // running again doesn't stamp twice; it asks for the upgrade instead
        const again = await stampAndUpgrade(k, 'p', { fetch: net.f, bell: bellFn, calendars: CALS, now: () => clock });
        expect(again).toMatchObject({ stamped: 0, waiting: 1 });
        expect(bells).toEqual([]);
    });
    it('Bitcoin confirms → receipts anchored, the seal is done (no more asking)', async () => {
        const k = await sealedProject();
        let mined = false;
        const net = network({ mined: () => mined });
        await stampAndUpgrade(k, 'p', { fetch: net.f, bell: bellFn, calendars: CALS, now: () => clock });
        mined = true;
        const r = await stampAndUpgrade(k, 'p', { fetch: net.f, bell: bellFn, calendars: CALS, now: () => clock });
        expect(r.anchored.length).toBe(1);
        const [s] = seals(await k.files('p'));
        expect(s.ots.every(o => o.state === 'anchored' && o.block === 921_000)).toBe(true);
        expect(await k.sealsNeedingBitcoin('p')).toEqual([]);
        net.calls.length = 0;
        await stampAndUpgrade(k, 'p', { fetch: net.f, bell: bellFn, calendars: CALS, now: () => clock });
        expect(net.calls).toEqual([]);
    });
    it('offline: no stamp, quiet retry; a day later the Bell says so (once)', async () => {
        const k = await sealedProject();
        const net = network({ down: CALS });
        expect((await stampAndUpgrade(k, 'p', { fetch: net.f, bell: bellFn, calendars: CALS, now: () => clock })).waiting).toBe(1);
        expect(bells).toEqual([]);
        const late = () => new Date(clock.getTime() + LATE_MS + 1);
        await stampAndUpgrade(k, 'p', { fetch: net.f, bell: bellFn, calendars: CALS, now: late });
        await stampAndUpgrade(k, 'p', { fetch: net.f, bell: bellFn, calendars: CALS, now: late });
        expect(bells).toEqual([{ kind: 'warning', msg: "A seal couldn't be stamped in Bitcoin yet" }]);
        expect(seals(await k.files('p'))[0].ots).toEqual([]);
    });
    it('only one calendar answering is not enough (≥2 distinct) — nothing is claimed', async () => {
        const k = await sealedProject();
        const net = network({ down: ['https://b.pool'] });
        expect((await stampAndUpgrade(k, 'p', { fetch: net.f, bell: bellFn, calendars: CALS, now: () => clock })).stamped).toBe(0);
        expect(seals(await k.files('p'))[0].ots).toEqual([]);
    });
    it('the checker reads the proofs: anchored seals counted, blocks listed for a Bitcoin check', async () => {
        const k = await sealedProject();
        let mined = false;
        const net = network({ mined: () => mined });
        await stampAndUpgrade(k, 'p', { fetch: net.f, bell: bellFn, calendars: CALS, now: () => clock });
        let rep = verifyRecord(await k.files('p'));
        expect([rep.ok, rep.totals.sealsAnchored, rep.bitcoin.length]).toEqual([true, 0, 0]);
        mined = true;
        await stampAndUpgrade(k, 'p', { fetch: net.f, bell: bellFn, calendars: CALS, now: () => clock });
        const files = await k.files('p');
        rep = verifyRecord(files);
        expect(rep.ok).toBe(true);
        expect(rep.totals.sealsAnchored).toBe(1);
        expect(rep.bitcoin.map(b => b.height)).toEqual([921_000, 921_000]);
        expect(rep.warnings.map(w => w.code)).toContain('W_BLOCK_NOT_CHECKED');
        const otsName = Object.keys(files).find(p => p.endsWith('.ots'))!;
        // proof missing → fails
        const { [otsName]: _gone, ...noProof } = files;
        expect(verifyRecord(noProof).errors.map(e => e.code)).toEqual(['E_OTS']);
        // a receipt naming another file → fails
        const moved = files['seals.jsonl'].replaceAll(otsName, otsName.replace('-0.ots', '-7.ots'));
        expect(verifyRecord({ ...files, 'seals.jsonl': moved }).errors.map(e => e.code)).toEqual(['E_OTS']);
        // the proof of a different seal in its place → fails
        const k2 = keeper();
        await k2.record('q', { type: 'write.script_saved', w: 'big' });
        await k2.seal('q', 'export');
        await stampAndUpgrade(k2, 'q', { fetch: net.f, bell: bellFn, calendars: CALS, now: () => clock });
        const other = await k2.files('q');
        const otherProof = other[Object.keys(other).find(p => p.endsWith('.ots'))!];
        expect(verifyRecord({ ...files, [otsName]: otherProof }).errors.map(e => e.code)).toEqual(['E_OTS']);
    });
    it('stamped but still not in Bitcoin a day later → Bell warning', async () => {
        const k = await sealedProject();
        const net = network();
        await stampAndUpgrade(k, 'p', { fetch: net.f, bell: bellFn, calendars: CALS, now: () => clock });
        await stampAndUpgrade(k, 'p', { fetch: net.f, bell: bellFn, calendars: CALS, now: () => new Date(clock.getTime() + LATE_MS + 1) });
        expect(bells).toEqual([{ kind: 'warning', msg: 'A seal is still waiting for Bitcoin' }]);
    });
});

describe('receipts travel with the record', () => {
    it('export → the .ots is in the zip byte for byte → fresh browser import keeps it → upgrades there too', async () => {
        const k = keeper();
        await k.record('p', { type: 'write.script_saved', w: 'big' });
        const net = network();
        const zip = new JSZip();
        const ok = await addRecordToZip(zip as unknown as ZipLike, k, 'p', '{"id":"p"}', bellFn, undefined,
            () => stampAndUpgrade(k, 'p', { fetch: net.f, bell: bellFn, calendars: CALS, now: () => clock }));
        expect(ok).toBe(true);
        const mine = await k.files('p');
        const otsName = Object.keys(mine).find(p => p.endsWith('.ots'))!;
        const inZip = await zip.file(`authorship/${otsName}`)!.async('uint8array');
        expect(bytesToHex(inZip)).toBe(bytesToHex(Uint8Array.from(mine[otsName], c => c.charCodeAt(0))));
        const reopened = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }));
        const rec = (await readRecordFromZip(reopened as unknown as ZipLike))!;
        expect(rec.files[otsName]).toBe(mine[otsName]);
        expect(verifyRecord(rec.files).errors).toEqual([]);

        fresh();
        const b = keeper();
        const m = (await importRecord(b, 'q', rec, 'Maya.storytown'))!;
        expect(m).toMatchObject({ ok: true, sealsAdded: 1 });
        const there = await b.files('q');
        expect(there[otsName]).toBe(mine[otsName]);
        expect(seals(there)[0].ots.length).toBe(2);
    });
    it('cloud row carries the proof (base64) and comes back identical', async () => {
        const k = await sealedProject();
        await stampAndUpgrade(k, 'p', { fetch: network().f, bell: bellFn, calendars: CALS, now: () => clock });
        const files = await k.files('p');
        const chainStart = JSON.parse(Object.entries(files).find(([p]) => p.startsWith('chains/'))![1].split('\n')[0]);
        const rows = cloudRows(files, 'p', chainStart.account);
        expect(Object.keys(rows[0].ots)).toEqual(Object.keys(files).filter(p => p.endsWith('.ots')));
        const back = filesFromCloud(rows);
        for (const p of Object.keys(files)) expect(back[p]).toBe(files[p]);
    });
    it('merge: a copy that reached Bitcoin upgrades this browser; an older copy changes nothing', async () => {
        const k = await sealedProject();
        let mined = false;
        const net = network({ mined: () => mined });
        await stampAndUpgrade(k, 'p', { fetch: net.f, bell: bellFn, calendars: CALS, now: () => clock });
        const pending = await k.files('p');
        mined = true;
        await stampAndUpgrade(k, 'p', { fetch: net.f, bell: bellFn, calendars: CALS, now: () => clock });
        const anchored = await k.files('p');

        fresh();
        const b = keeper();
        expect((await b.merge('p', pending, 'the cloud')).ok).toBe(true);
        expect(await b.merge('p', anchored, 'the cloud')).toMatchObject({ ok: true, sealsUpgraded: 1 });
        expect(seals(await b.files('p'))[0].ots.every(o => o.state === 'anchored')).toBe(true);
        expect(await b.merge('p', pending, 'the cloud')).toMatchObject({ ok: true, sealsUpgraded: 0 });
        const after = await b.files('p');
        expect(after['seals.jsonl']).toBe(anchored['seals.jsonl']);
        for (const p of Object.keys(anchored)) if (p.endsWith('.ots')) expect(after[p]).toBe(anchored[p]);
    });
    it('a proof for a different seal, or receipts claiming more than the proof, are kept out', async () => {
        const k = await sealedProject();
        await stampAndUpgrade(k, 'p', { fetch: network().f, bell: bellFn, calendars: CALS, now: () => clock });
        const files = await k.files('p');
        const otsName = Object.keys(files).find(p => p.endsWith('.ots'))!;
        // swap one byte of the seal digest inside the proof (bytes 32..63 after the header)
        const bad = files[otsName].split('');
        bad[40] = String.fromCharCode(bad[40].charCodeAt(0) ^ 1);
        fresh();
        const b = keeper();
        const m = await b.merge('p', { ...files, [otsName]: bad.join('') }, 'a file');
        // the checker now reads the proof itself, so the whole file is refused before anything is merged
        expect(m.ok).toBe(false);
        expect(m.report.errors.map(e => e.code)).toContain('E_OTS');
        expect(seals(await b.files('p'))).toEqual([]);
        // receipts saying "anchored" with only a pending proof behind them: the receipts are re-read → pending
        fresh();
        const c = keeper();
        const lie = files['seals.jsonl'].replaceAll('"state":"pending"', '"state":"anchored"').replaceAll('"block":null', '"block":5');
        const liar = await c.merge('p', { ...files, 'seals.jsonl': lie }, 'a file');
        expect(liar.ok).toBe(false);
        expect(liar.report.errors.find(e => e.code === 'E_OTS')?.message).toMatch(/doesn't match the proof/);
        expect(seals(await c.files('p'))).toEqual([]);
    });
});
