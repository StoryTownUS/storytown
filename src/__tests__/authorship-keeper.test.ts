/* Authorship Phase 1 step 1: the record keeper (IndexedDB, device key, chains, seals, merge). */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, it, expect, beforeEach } from 'vitest';
import { webcrypto } from 'node:crypto';
import { RecordKeeper } from '@/lib/authorship/app/keeper';
import { _closeAllForTests } from '@/lib/authorship/app/store';
import { checkDisclosure, verifyRecord } from '@/lib/authorship';
import type { Entry, RecordFiles } from '@/lib/authorship';

const subtle = webcrypto.subtle as unknown as SubtleCrypto;
let clock = Date.UTC(2026, 10, 4, 18, 0, 0);
const now = () => new Date(clock);
let bells: { kind: string; message: string; detail?: string }[] = [];
const bell = (kind: string, message: string, detail?: string) => { bells.push({ kind, message, detail }); };
const keeper = (userId = 'user-a') => new RecordKeeper({ userId, now, subtle, bell });
const chainOf = (f: RecordFiles) => Object.keys(f).filter(p => p.startsWith('chains/'));
const entriesOf = (f: RecordFiles, path: string) => f[path].slice(0, -1).split('\n').map(l => JSON.parse(l) as Entry);

beforeEach(() => {
    _closeAllForTests();
    (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
    clock = Date.UTC(2026, 10, 4, 18, 0, 0);
    bells = [];
});

describe('record keeper', () => {
    it('first decision starts a chain (chain.start + key.added) and the record checks out', async () => {
        const k = keeper();
        const r = await k.record('proj1', { type: 'write.script_saved', w: 'big', refs: [{ role: 'script', id: 's1', content: { kind: 'text', value: 'INT. KITCHEN' } }] });
        expect(r).toEqual({ chain: expect.any(String), seq: 2 });
        const files = await k.files('proj1');
        const [path] = chainOf(files);
        const e = entriesOf(files, path);
        expect(e.map(x => x.type)).toEqual(['chain.start', 'key.added', 'write.script_saved']);
        expect(e[2].account).toBe('sb:user-a');
        expect(JSON.stringify(files)).not.toContain('INT. KITCHEN');
        const rep = verifyRecord(files);
        expect(rep.errors).toEqual([]);
        expect(rep.warnings.map(w => w.code)).toContain('W_NO_SEALS');
        expect(bells).toEqual([]);
    });

    it('the private reveal code proves one piece of work', async () => {
        const k = keeper();
        await k.record('proj1', { type: 'ai.asked', w: 'choice', refs: [{ role: 'shot', id: 'shot_1', content: { kind: 'text', value: 'rain on the window' } }] });
        const files = await k.files('proj1');
        const e = entriesOf(files, chainOf(files)[0]);
        const c = e[2].refs[0].c!;
        const salt = (await k.saltsFile('proj1')).split('\n').filter(Boolean).map(l => JSON.parse(l)).find(s => s.c === c);
        expect(checkDisclosure(c, salt.salt, 'text', 'rain on the window')).toBe(true);
        expect(checkDisclosure(c, salt.salt, 'text', 'sun on the window')).toBe(false);
    });

    it('keeps one key and one chain per project across restarts; projects never share a chain', async () => {
        await keeper().record('proj1', { type: 'write.script_saved', w: 'big' });
        await keeper().record('proj1', { type: 'write.script_saved', w: 'big' });
        await keeper().record('proj2', { type: 'write.script_saved', w: 'big' });
        const k = keeper();
        const f1 = await k.files('proj1');
        const f2 = await k.files('proj2');
        expect(chainOf(f1)).toHaveLength(1);
        expect(entriesOf(f1, chainOf(f1)[0])).toHaveLength(4);
        expect(chainOf(f2)).toHaveLength(1);
        expect(chainOf(f1)[0]).not.toBe(chainOf(f2)[0]);
        expect(Object.keys(JSON.parse(f1['keys.json']).keys)).toEqual(Object.keys(JSON.parse(f2['keys.json']).keys));
    });

    it('many decisions at once stay in order with no gaps (serialised writes)', async () => {
        const k = keeper();
        await Promise.all(Array.from({ length: 25 }, (_, i) => k.record('p', { type: 'visualize.shot_changed', w: 'edit', refs: [{ role: 'shot', id: `s${i}` }] })));
        const files = await k.files('p');
        const e = entriesOf(files, chainOf(files)[0]);
        expect(e.map(x => x.seq)).toEqual(Array.from({ length: 27 }, (_, i) => i));
        expect(verifyRecord(files).ok).toBe(true);
    });

    it('seals: export always (once per head); session end at most once a day and only after new work', async () => {
        const k = keeper();
        expect(await k.seal('p', 'export')).toBeNull(); // nothing recorded yet
        await k.record('p', { type: 'write.script_saved', w: 'big' });
        expect(await k.seal('p', 'session_end')).not.toBeNull();
        expect(await k.seal('p', 'session_end')).toBeNull(); // nothing new
        await k.record('p', { type: 'write.script_saved', w: 'big' });
        clock += 60 * 60 * 1000;
        expect(await k.seal('p', 'session_end')).toBeNull(); // same day
        expect((await k.seal('p', 'export'))?.statement.reason).toBe('export');
        expect(await k.seal('p', 'export')).toBeNull(); // head already sealed
        await k.record('p', { type: 'write.script_saved', w: 'big' });
        clock += 24 * 60 * 60 * 1000;
        expect(await k.seal('p', 'session_end')).not.toBeNull(); // next day
        const rep = await k.check('p');
        expect(rep.errors).toEqual([]);
        expect(rep.totals.seals).toBe(3);
        expect(rep.totals.unsealed).toBe(0);
    });

    it('a second browser on the same project gets its own chain linked to the first, and merging both checks out', async () => {
        const a = keeper();
        await a.record('p', { type: 'write.script_saved', w: 'big' });
        await a.seal('p', 'export');
        const fromA = await a.files('p');

        // Browser B: a different IndexedDB (its own key).
        _closeAllForTests();
        (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
        const b = keeper();
        const m = await b.merge('p', fromA, 'the cloud');
        expect(m).toMatchObject({ ok: true, chainsAdded: 1, entriesAdded: 3, sealsAdded: 1, conflicts: [] });
        await b.record('p', { type: 'bible.changed', w: 'edit', by: 'ad' });
        const both = await b.files('p');
        expect(chainOf(both)).toHaveLength(2);
        const bChain = chainOf(both).find(p => !fromA[p])!;
        const start = entriesOf(both, bChain)[0];
        expect(start.refs.some(r => r.role === 'continues')).toBe(true);
        const rep = verifyRecord(both);
        expect(rep.errors).toEqual([]);
        expect(rep.totals).toMatchObject({ chains: 2, byAd: 1, byYou: 1 });
        // Merging the same thing again adds nothing.
        expect(await b.merge('p', fromA, 'the cloud')).toMatchObject({ ok: true, chainsAdded: 0, entriesAdded: 0, sealsAdded: 0 });
    });

    it('a tampered record is never merged, and the Bell names the decision', async () => {
        const a = keeper();
        await a.record('p', { type: 'write.script_saved', w: 'big' });
        await a.record('p', { type: 'direct.rejected', w: 'choice' });
        // Only SEALED decisions are protected; the unsealed newest line is covered by the next seal or the server log.
        await a.seal('p', 'export');
        const files = await a.files('p');
        const path = chainOf(files)[0];
        const bad = { ...files, [path]: files[path].replace('direct.rejected', 'direct.kept') };
        _closeAllForTests();
        (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
        const b = keeper();
        const m = await b.merge('p', bad, 'the file Maya.storytown');
        expect(m.ok).toBe(false);
        expect(m.entriesAdded).toBe(0);
        expect(bells[0]).toMatchObject({ kind: 'error', message: expect.stringMatching(/failed its check/) });
        expect(bells[0].detail).toMatch(/E_SEAL_HEAD|E_PREV|doesn't match/);
        expect((await b.files('p'))).toEqual({});
    });

    it('a forked copy of a known chain is kept out loudly (a chain may only grow)', async () => {
        const a = keeper();
        await a.record('p', { type: 'write.script_saved', w: 'big' });
        const early = await a.files('p');
        await a.record('p', { type: 'write.script_saved', w: 'big' });
        const path = chainOf(early)[0];
        // Same chain, different 3rd decision (a valid chain on its own).
        const l = early[path].slice(0, -1).split('\n');
        const e2 = JSON.parse(l[2]);
        e2.type = 'write.other';
        const { canonicalize } = await import('@/lib/authorship');
        const forked = { ...early, [path]: [l[0], l[1], canonicalize(e2)].join('\n') + '\n' };
        delete (forked as RecordFiles)['seals.jsonl'];
        const m = await a.merge('p', forked, 'the cloud');
        expect(m.ok).toBe(false);
        expect(m.conflicts).toEqual([path.slice(7, -6)]);
        expect(bells.at(-1)?.message).toMatch(/disagree/);
        expect(entriesOf(await a.files('p'), path)).toHaveLength(4);
    });

    it('a write failure goes to the Bell and returns null (never breaks the action)', async () => {
        const k = new RecordKeeper({ userId: 'u', now: () => new Date(NaN), subtle, bell });
        expect(await k.record('p', { type: 'write.script_saved', w: 'big' })).toBeNull();
        expect(bells[0]).toMatchObject({ kind: 'warning', message: expect.stringMatching(/couldn't be written/) });
    });

    it('every decision goes to the outbox as a fingerprint only', async () => {
        const k = keeper();
        await k.record('p', { type: 'ai.asked', w: 'choice', refs: [{ role: 'message', content: { kind: 'text', value: 'secret prompt' } }] });
        const out = await k.outbox();
        expect(out.map(o => o.seq)).toEqual([0, 1, 2]);
        expect(JSON.stringify(out)).not.toContain('secret prompt');
        await k.outboxSent(out.map(o => o.n));
        expect(await k.outbox()).toEqual([]);
    });
});
