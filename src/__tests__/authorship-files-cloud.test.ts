/* Authorship Phase 1 step 6: the record in the .storytown file (export/import) and in the cloud (grow-only). */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, it, expect, beforeEach } from 'vitest';
import { webcrypto } from 'node:crypto';
import JSZip from 'jszip';
import { RecordKeeper } from '@/lib/authorship/app/keeper';
import { _closeAllForTests } from '@/lib/authorship/app/store';
import { addRecordToZip, readRecordFromZip, importRecord, syncWithCloud, _resetCloudForTests } from '@/lib/authorship/app/record-files';
import type { CloudDb, CloudRow, ZipLike } from '@/lib/authorship/app/record-files';
import { verifyRecord } from '@/lib/authorship';

const subtle = webcrypto.subtle as unknown as SubtleCrypto;
let bells: { kind: string; message: string; detail?: string }[] = [];
const bell = (kind: string, message: string, detail?: string) => { bells.push({ kind, message, detail }); };
const keeper = (userId = 'user-a') => new RecordKeeper({ userId, now: () => new Date(), subtle, bell });
const freshBrowser = () => { _closeAllForTests(); (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory(); };

/* A stand-in for authorship_chains with the migration's rule: a row may only grow. */
function fakeCloud(owner = 'user-a') {
    const rows = new Map<string, CloudRow & { user: string }>();
    let calls = 0;
    const db: CloudDb & { rows: typeof rows; calls: () => number } = {
        rows, calls: () => calls,
        async pull(pid) { return { rows: [...rows.values()].filter(r => r.project_id === pid && r.user === owner) }; },
        async push(list) {
            calls++;
            for (const r of list) {
                const old = rows.get(r.chain);
                if (old && (old.user !== owner || !r.lines.startsWith(old.lines) || !r.seals.startsWith(old.seals)
                    || !r.key_records.startsWith(old.key_records) || r.last_seq < old.last_seq)) return { error: 'authorship: a chain may only grow' };
            }
            for (const r of list) rows.set(r.chain, { ...r, user: owner });
            return { ok: true };
        },
    };
    return db;
}

beforeEach(() => { freshBrowser(); bells = []; _resetCloudForTests(); });

describe('record in the .storytown file', () => {
    it('export: records finish.exported, seals, writes authorship/ — and the open checker passes on the zip', async () => {
        const k = keeper();
        await k.record('p', { type: 'write.script_saved', w: 'big', refs: [{ role: 'script', content: { kind: 'text', value: 'INT. KITCHEN' } }] });
        const zip = new JSZip();
        zip.file('project.json', '{"x":1}');
        expect(await addRecordToZip(zip as unknown as ZipLike, k, 'p', '{"x":1}', bell)).toBe(true);
        const names = Object.keys(zip.files).filter(n => n.startsWith('authorship/') && !zip.files[n].dir).sort();
        expect(names.some(n => /^authorship\/chains\/.+\.jsonl$/.test(n))).toBe(true);
        expect(names).toEqual(expect.arrayContaining(['authorship/keys.json', 'authorship/salts.jsonl', 'authorship/seals.jsonl']));
        const back = await readRecordFromZip(await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' })) as unknown as ZipLike);
        const rep = verifyRecord(back!.files);
        expect(rep.errors).toEqual([]);
        expect(rep.totals.unsealed).toBe(0);
        expect(back!.files[names.find(n => n.includes('chains/'))!.slice(11)]).toContain('finish.exported');
        expect(bells).toEqual([]);
    });

    it('no record yet / no project → nothing added, export goes on', async () => {
        const zip = new JSZip();
        expect(await addRecordToZip(zip as unknown as ZipLike, keeper(), null, '{}', bell)).toBe(false);
        expect(await readRecordFromZip(new JSZip() as unknown as ZipLike)).toBeNull();
    });

    it('import on another browser: joined to the open project, private codes come along, checks out', async () => {
        const a = keeper();
        await a.record('p', { type: 'ai.asked', w: 'choice', refs: [{ role: 'message', content: { kind: 'text', value: 'rain' } }] });
        const zip = new JSZip();
        await addRecordToZip(zip as unknown as ZipLike, a, 'p', '{}', bell);
        const rec = await readRecordFromZip(zip as unknown as ZipLike);
        freshBrowser();
        const b = keeper();
        await b.record('q', { type: 'write.script_saved', w: 'big' });
        const m = await importRecord(b, 'q', rec!, 'Maya.storytown');
        expect(m).toMatchObject({ ok: true, chainsAdded: 1 });
        const mine = new Set((await b.saltsFile('q')).split('\n').filter(Boolean));
        for (const s of rec!.salts.split('\n').filter(Boolean)) expect(mine.has(s)).toBe(true);
        const rep = await b.check('q');
        expect(rep.errors).toEqual([]);
        expect(rep.totals.chains).toBe(2);
    });

    it('a tampered file is refused loudly; reveal codes for decisions not in the record are ignored', async () => {
        const a = keeper();
        await a.record('p', { type: 'write.script_saved', w: 'big' });
        const zip = new JSZip();
        await addRecordToZip(zip as unknown as ZipLike, a, 'p', '{}', bell);
        const rec = (await readRecordFromZip(zip as unknown as ZipLike))!;
        const path = Object.keys(rec.files).find(p => p.startsWith('chains/'))!;
        freshBrowser();
        const b = keeper();
        const bad = { files: { ...rec.files, [path]: rec.files[path].replace('write.script_saved', 'write.script_swapd') }, salts: rec.salts };
        expect((await importRecord(b, 'q', bad, 'Maya.storytown'))?.ok).toBe(false);
        expect(bells.at(-1)?.message).toMatch(/the file Maya.storytown failed its check/);
        expect(await b.addSalts('q', '{"c":"sha256:' + 'a'.repeat(64) + '","kind":"text","salt":"AAAAAAAAAAAAAAAAAAAAAA"}\n')).toBe(0);
    });
});

describe('record in the cloud', () => {
    it('push on one browser, pull + join on another; only grows; pushes only when something changed', async () => {
        const cloud = fakeCloud();
        const a = keeper();
        await a.record('p', { type: 'write.script_saved', w: 'big' });
        expect(await syncWithCloud(a, cloud, 'p', 'sb:user-a', bell)).toMatchObject({ pushed: 1 });
        expect(await syncWithCloud(a, cloud, 'p', 'sb:user-a', bell)).toMatchObject({ pushed: 0 });
        await a.record('p', { type: 'write.script_saved', w: 'big' });
        await a.seal('p', 'session_end');
        expect(await syncWithCloud(a, cloud, 'p', 'sb:user-a', bell)).toMatchObject({ pushed: 1 });

        freshBrowser(); _resetCloudForTests();
        const b = keeper();
        const r = await syncWithCloud(b, cloud, 'p', 'sb:user-a', bell);
        expect(r.pulled).toMatchObject({ ok: true, chainsAdded: 1, entriesAdded: 4, sealsAdded: 1 });
        expect(r.pushed).toBe(0); // the other browser's chain is not B's to push
        await b.record('p', { type: 'bible.changed', w: 'edit' });
        expect(await syncWithCloud(b, cloud, 'p', 'sb:user-a', bell)).toMatchObject({ pushed: 1 });
        expect(cloud.rows.size).toBe(2);
        expect((await b.check('p')).errors).toEqual([]);
        expect(bells).toEqual([]);
    });

    it('signed out → nothing; table missing → quiet; a refused push is loud', async () => {
        const a = keeper();
        await a.record('p', { type: 'write.script_saved', w: 'big' });
        expect(await syncWithCloud(a, fakeCloud(), 'p', null, bell)).toMatchObject({ skipped: 'signed-out' });
        const missing: CloudDb = { pull: async () => ({ error: 'no table', missing: true }), push: async () => ({ error: 'no table', missing: true }) };
        expect(await syncWithCloud(a, missing, 'p', 'sb:user-a', bell)).toMatchObject({ skipped: 'not-set-up' });
        expect(bells).toEqual([]);
        const refusing: CloudDb = { pull: async () => ({ rows: [] }), push: async () => ({ error: 'authorship: a chain may only grow' }) };
        expect(await syncWithCloud(a, refusing, 'p', 'sb:user-a', bell)).toMatchObject({ pushed: 0, skipped: 'error' });
        expect(bells[0]).toMatchObject({ kind: 'error', message: expect.stringMatching(/couldn't be saved to the cloud/) });
    });
});
