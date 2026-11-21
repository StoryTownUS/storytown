/* Authorship Phase 3 step 1: the creator's signed claim (name + title) and revealed decisions (revealed.jsonl). */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, it, expect, beforeEach } from 'vitest';
import { webcrypto } from 'node:crypto';
import { RecordKeeper } from '@/lib/authorship/app/keeper';
import { _closeAllForTests } from '@/lib/authorship/app/store';
import { REVEALED_FILE, claimValue, revealLine, verifyRecord } from '@/lib/authorship';
import type { RecordFiles } from '@/lib/authorship';

const subtle = webcrypto.subtle as unknown as SubtleCrypto;
let clock = Date.UTC(2026, 10, 5, 18, 0, 0);
const now = () => new Date((clock += 1000));
const keeper = () => new RecordKeeper({ userId: 'user-a', now, subtle, bell: () => {} });

beforeEach(() => {
    _closeAllForTests();
    (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
    clock = Date.UTC(2026, 10, 5, 18, 0, 0);
});

async function claimed() {
    const k = keeper();
    await k.record('p', { type: 'write.script_saved', w: 'big', refs: [{ role: 'script', id: 's', content: { kind: 'text', value: 'INT. DINER' } }] });
    const { seal, revealed } = await k.claim('p', 'Ana Director', 'Maya');
    const files: RecordFiles = { ...(await k.files('p')), [REVEALED_FILE]: revealed };
    return { k, seal, revealed, files };
}

describe('the claim', () => {
    it('is signed and sealed, and the package shows "Ana Director · Maya" — the record alone shows only a fingerprint', async () => {
        const { seal, revealed, files } = await claimed();
        expect(seal.statement.reason).toBe('export');
        const rep = verifyRecord(files);
        expect(rep.errors).toEqual([]);
        expect(rep.claim).toMatchObject({ name: 'Ana Director', title: 'Maya', sealedBy: 0 });
        expect(rep.revealed).toHaveLength(1);
        const recordOnly = Object.fromEntries(Object.entries(files).filter(([f]) => f !== REVEALED_FILE));
        expect(JSON.stringify(recordOnly)).not.toContain('Ana Director');
        expect(verifyRecord(recordOnly).claim).toBeNull();
        expect(revealed.endsWith('\n')).toBe(true);
    });

    it('a changed name, a changed title or a moved claim fails loudly (E_REVEAL)', async () => {
        const { files, revealed } = await claimed();
        const line = JSON.parse(revealed) as { chain: string; seq: number; ref: number; kind: 'text'; value: string; salt: string };
        const bad = (l: typeof line) => verifyRecord({ ...files, [REVEALED_FILE]: revealLine(l) + '\n' });
        for (const r of [
            bad({ ...line, value: claimValue('Someone Else', 'Maya') }),
            bad({ ...line, value: claimValue('Ana Director', 'Maya 2') }),
            bad({ ...line, seq: line.seq - 1 }),
            bad({ ...line, salt: 'AAAAAAAAAAAAAAAAAAAAAA' }),
        ]) {
            expect(r.ok).toBe(false);
            expect(r.errors.map(e => e.code)).toEqual(['E_REVEAL']);
            expect(r.claim).toBeNull();
        }
        expect(verifyRecord({ ...files, [REVEALED_FILE]: revealed.replace('"chain"', ' "chain"') }).errors[0].code).toBe('E_REVEAL');
    });

    it('a later claim (renamed film) replaces the earlier one; a revealed decision that is not sealed only warns', async () => {
        const { k, revealed: first } = await claimed();
        const second = await k.claim('p', 'Ana Director', 'Maya — final cut');
        await k.record('p', { type: 'write.script_saved', w: 'big', refs: [{ role: 'script', id: 's', content: { kind: 'text', value: 'EXT. ROAD' } }] });
        const files = await k.files('p');
        const path = Object.keys(files).find(f => f.startsWith('chains/'))!;
        const last = JSON.parse(files[path].trim().split('\n').at(-1)!) as { chain: string; seq: number; refs: { c: string }[] };
        const salt = (await k.saltsFile('p')).trim().split('\n').map(l => JSON.parse(l) as { c: string; salt: string }).find(x => x.c === last.refs[0].c)!.salt;
        const script = revealLine({ chain: last.chain, seq: last.seq, ref: 0, kind: 'text', value: 'EXT. ROAD', salt }) + '\n';
        const rep = verifyRecord({ ...files, [REVEALED_FILE]: first + second.revealed + script });
        expect(rep.errors).toEqual([]);
        expect(rep.claim).toMatchObject({ title: 'Maya — final cut', sealedBy: 1 });
        expect(rep.revealed.map(r => [r.type, r.sealedBy])).toEqual([['finish.claimed', 0], ['finish.claimed', 1], ['write.script_saved', null]]);
        expect(rep.warnings.map(w => w.code)).toContain('W_REVEAL_UNSEALED');
    });

    it('refuses an empty name (loud, nothing recorded)', async () => {
        const k = keeper();
        await expect(k.claim('p', '  ', 'Maya')).rejects.toThrow(/name is needed/);
        expect(Object.keys(await k.files('p')).filter(f => f.startsWith('chains/'))).toEqual([]);
    });
});
