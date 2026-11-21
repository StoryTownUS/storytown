/* Authorship Phase 3 step 3: storytown.us/verify — plain-words verdict + the in-browser file check. */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, it, expect, beforeEach } from 'vitest';
import { webcrypto } from 'node:crypto';
import JSZip from 'jszip';
import { RecordKeeper } from '@/lib/authorship/app/keeper';
import { _closeAllForTests } from '@/lib/authorship/app/store';
import { makeProofPackage } from '@/lib/authorship/app/proof';
import { verdictWords } from '@/lib/authorship/words';
import { checkFile } from '@/app/landing/verify/VerifyDrop';

const subtle = webcrypto.subtle as unknown as SubtleCrypto;
let clock = Date.UTC(2026, 10, 5, 18, 0, 0);
const keeper = () => new RecordKeeper({ userId: 'user-a', now: () => new Date((clock += 1000)), subtle, bell: () => {} });
const art = async () => ({ pdf: new Blob(['%PDF']), card: new Blob(['a']), endCard: new Blob(['b']) });
const noNet = async () => { throw new Error('no network in tests'); };

beforeEach(() => {
    _closeAllForTests();
    (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
    clock = Date.UTC(2026, 10, 5, 18, 0, 0);
});

async function proof(): Promise<Blob> {
    const k = keeper();
    await k.record('p', { type: 'write.script_saved', w: 'big', refs: [{ role: 'script', id: 's', content: { kind: 'text', value: 'INT. DINER' } }] });
    await k.record('p', { type: 'ai.received', w: 'edit', by: 'ad', refs: [{ role: 'media' }], provider: { name: 'x', model: 'm' } });
    return (await makeProofPackage({ keeper: k, projectId: 'p', title: 'Maya Test', credit: '@mayafilms', nameOf: p => p.model, art })).blob;
}

describe('verify page', () => {
    it('a real proof package checks out, in plain words, with no AD split', async () => {
        const v = await checkFile(await proof(), noNet);
        expect(v.ok).toBe(true);
        expect(v.headline).toBe('Maya Test checks out');
        const text = v.lines.map(l => l.text).join('\n');
        expect(text).toContain('Directed by @mayafilms · claimed and signed by the creator');
        expect(text).toContain("Signed with the creator's own key, on their own device");
        expect(text).toContain('On its way into Bitcoin');
        expect(text).not.toMatch(/\bAD\b|proven|identity verified/i);
    });

    it('one changed letter → doesn\'t check out', async () => {
        const zip = await JSZip.loadAsync(await (await proof()).arrayBuffer());
        const name = Object.keys(zip.files).find(n => n.startsWith('authorship/chains/') && n.endsWith('.jsonl'))!;
        const text = await zip.files[name].async('string');
        zip.file(name, text.replace('"write.script_saved"', '"write.script_savex"'));
        const v = await checkFile(await zip.generateAsync({ type: 'blob' }), noNet);
        expect(v.ok).toBe(false);
        expect(v.headline).toBe("This record doesn't check out");
        expect(v.claim).toBeNull();
        expect(v.lines[0].mark).toBe('fail');
    });

    it('not a zip / no record → a plain reason', async () => {
        await expect(checkFile(new Blob(['hello']), noNet)).rejects.toThrow(/isn't a proof package/);
        const z = new JSZip(); z.file('readme.txt', 'x');
        await expect(checkFile(await z.generateAsync({ type: 'blob' }), noNet)).rejects.toThrow(/no authorship record/);
    });

    it('Bitcoin: sealed only when every source agrees; unreachable = "try again"; disagreeing = fail', () => {
        const base = { ok: true, errors: [], warnings: [], revealed: [], claim: null, chains: [{ keys: [] }],
            bitcoin: [{ chain: 'c', seal: 0, height: 974611, merkleRoot: 'r' }],
            totals: { decisions: 3, generations: 0, imported: 0, seals: 1, sealsWitnessed: 1, unsealed: 0, first: null, last: null } } as never;
        const okB = [{ height: 974611, ok: true, time: '2026-11-05T01:29:32Z', sources: [] }] as never;
        expect(verdictWords(base, okB, ['mempool.space', 'blockstream.info']).lines.find(l => l.mark === 'btc')?.text)
            .toBe('Sealed in Bitcoin · block 974,611 · Nov 5, 2026 · confirmed by mempool.space and blockstream.info');
        expect(verdictWords(base, null).lines.some(l => /couldn't be reached/.test(l.text))).toBe(true);
        const bad = verdictWords(base, [{ height: 974611, ok: false, sources: [] }] as never);
        expect(bad.ok).toBe(false);
        expect(bad.lines[0].text).toMatch(/Bitcoin disagrees/);
    });
});
