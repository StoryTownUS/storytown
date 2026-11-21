/* Authorship Phase 3 step 2: proof package (claim + record without salts + certificate facts) and "Your credit". */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, it, expect, beforeEach } from 'vitest';
import { webcrypto } from 'node:crypto';
import JSZip from 'jszip';
import { RecordKeeper } from '@/lib/authorship/app/keeper';
import { _closeAllForTests } from '@/lib/authorship/app/store';
import { README, buildPackage, certificateFacts, makeProofPackage, packageName, type CertificateFacts } from '@/lib/authorship/app/proof';
import { creditOf, creditProblem } from '@/lib/authorship/app/credit';
import { REVEALED_FILE, verifyRecord } from '@/lib/authorship';

const subtle = webcrypto.subtle as unknown as SubtleCrypto;
let clock = Date.UTC(2026, 10, 5, 18, 0, 0);
const keeper = () => new RecordKeeper({ userId: 'user-a', now: () => new Date((clock += 1000)), subtle, bell: () => {} });
const art = async () => ({ pdf: new Blob(['%PDF-1.3 test']), card: new Blob(['png1']), endCard: new Blob(['png2']) });
const nameOf = ({ model }: { model: string }) => ({ 'gemini-3.1-flash-image': 'Nano Banana 2 (Gemini 3.1 Flash Image)', 'wan-3.0': 'Wan 3.0' } as Record<string, string>)[model] ?? model;

beforeEach(() => {
    _closeAllForTests();
    (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
    clock = Date.UTC(2026, 10, 5, 18, 0, 0);
});

async function work(k: RecordKeeper) {
    await k.record('p', { type: 'write.script_saved', w: 'big', refs: [{ role: 'script', id: 's', content: { kind: 'text', value: 'INT. DINER - NIGHT' } }] });
    for (const model of ['gemini-3.1-flash-image', 'gemini-3.1-flash-image', 'wan-3.0']) {
        await k.record('p', { type: 'ai.asked', w: 'choice', refs: [{ role: 'message', content: { kind: 'text', value: 'a girl with blue hair' } }] });
        await k.record('p', { type: 'ai.received', w: 'edit', by: 'ad', refs: [{ role: 'media' }], provider: { name: 'x', model } });
    }
    await k.record('p', { type: 'media.imported', w: 'edit', refs: [{ role: 'media', id: 'm', content: { kind: 'hash', value: 'sha256:' + 'c'.repeat(64) } }] });
}

describe('proof package', () => {
    it('holds the signed credit, the record WITHOUT salts, the certificate + cards + README — and checks out as a file', async () => {
        const k = keeper();
        await work(k);
        const out = await makeProofPackage({ keeper: k, projectId: 'p', title: 'Maya Test', credit: '@mayafilms', nameOf, art });
        expect(out.name).toBe('Maya Test - proof of authorship.zip');
        const zip = await JSZip.loadAsync(await out.blob.arrayBuffer());
        const names = Object.keys(zip.files).filter(n => !zip.files[n].dir).sort();
        expect(names).toEqual(expect.arrayContaining(['README.txt', 'certificate.pdf', 'credit-card.png', 'end-card.png', `authorship/${REVEALED_FILE}`, 'authorship/seals.jsonl', 'authorship/keys.json']));
        expect(names.some(n => n.includes('salts'))).toBe(false);
        const all = (await Promise.all(names.filter(n => n.startsWith('authorship/')).map(n => zip.files[n].async('string')))).join('');
        expect(all).not.toContain('INT. DINER');
        expect(all).not.toContain('blue hair');
        // Read it back exactly like the open checker does (authorship/ at the root).
        const files: Record<string, string> = {};
        for (const n of names.filter(x => x.startsWith('authorship/'))) files[n.slice('authorship/'.length)] = await zip.files[n].async(n.endsWith('.ots') ? 'binarystring' : 'string');
        const rep = verifyRecord(files);
        expect(rep.errors).toEqual([]);
        expect(rep.claim).toMatchObject({ name: '@mayafilms', title: 'Maya Test' });
        expect(out.facts).toMatchObject({
            title: 'Maya Test', credit: '@mayafilms', decisions: 9, generations: 3, imported: 1, seals: 1, witnessed: 0, bitcoin: null,
            models: ['Nano Banana 2 (Gemini 3.1 Flash Image)', 'Wan 3.0'],
        });
        const readme = await zip.files['README.txt'].async('string');
        expect(readme).toContain('storytown.us/verify');
        expect(readme).toContain('github.com/StoryTownUS/authorship-verify');
    });

    it('public facts carry no AD split (owner: the AD only acts on the creator\'s direction)', async () => {
        const k = keeper();
        await work(k);
        const { facts } = await makeProofPackage({ keeper: k, projectId: 'p', title: 'Maya', credit: 'Ana', nameOf, art });
        expect(Object.keys(facts)).not.toContain('byAd');
        expect(JSON.stringify(facts)).not.toMatch(/\bAD\b|byYou/);
        expect(README(facts)).not.toMatch(/\bAD\b/);
    });

    it('refuses loudly: a record that fails, a package with salts, a package without the credit', async () => {
        const k = keeper();
        await work(k);
        const { revealed } = await k.claim('p', 'Ana', 'Maya');
        const files = { ...(await k.files('p')), [REVEALED_FILE]: revealed };
        const facts = certificateFacts(verifyRecord(files), files, nameOf) as CertificateFacts;
        await expect(buildPackage({ ...files, 'salts.jsonl': await k.saltsFile('p') }, facts, art)).rejects.toThrow(/private salts/);
        const { [REVEALED_FILE]: _gone, ...noCredit } = files;
        void _gone;
        await expect(buildPackage(noCredit, facts, art)).rejects.toThrow(/signed credit/);
        const chain = Object.keys(files).find(f => f.startsWith('chains/'))!;
        const broken = { ...files, [chain]: files[chain].replace('"write.script_saved"', '"write.script_savex"') };
        expect(() => certificateFacts(verifyRecord(broken), broken, nameOf)).toThrow(/doesn't check out/);
        expect(() => certificateFacts(verifyRecord(noCredit), noCredit, nameOf)).toThrow(/no sealed claim/);
    });

    it('Bitcoin date only when the block sources agree; a disagreeing source stops the package', () => {
        const report = { ok: true, errors: [], warnings: [], chains: [], revealed: [], claim: { name: 'Ana', title: 'M', chain: 'c', seq: 5, at: 'x', sealedBy: 1 },
            bitcoin: [{ chain: 'c', seal: 0, height: 900, merkleRoot: 'a' }, { chain: 'c', seal: 1, height: 974617, merkleRoot: 'b' }, { chain: 'c', seal: 2, height: 974611, merkleRoot: 'c' }],
            totals: { decisions: 1, generations: 0, imported: 0, seals: 3, sealsWitnessed: 3, first: null, last: null } } as never;
        expect(certificateFacts(report, {}, nameOf).bitcoin).toEqual({ height: 974611, time: null });
        const ok = [{ height: 974611, ok: true, time: '2026-11-05T01:29:32Z', sources: [] }];
        expect(certificateFacts(report, {}, nameOf, ok).bitcoin).toEqual({ height: 974611, time: '2026-11-05T01:29:32Z' });
        expect(() => certificateFacts(report, {}, nameOf, [{ ...ok[0], ok: false }])).toThrow(/disagree/);
    });

    it('file name is plain and safe', () => {
        expect(packageName('Maya: Part 1/2')).toBe('Maya Part 1 2 - proof of authorship.zip');
        expect(packageName('   ')).toBe('Project - proof of authorship.zip');
    });
});

describe('your credit', () => {
    it('the creator\'s choice first, else the account name — never the email', () => {
        expect(creditOf({ user_metadata: { credit_name: '@mayafilms', full_name: 'Ana Real' } })).toBe('@mayafilms');
        expect(creditOf({ user_metadata: { full_name: 'Ana Real', email: 'a@b.co' } })).toBe('Ana Real');
        expect(creditOf({ user_metadata: { email: 'a@b.co' } })).toBeNull();
        expect(creditOf(null)).toBeNull();
    });
    it('plain checks with plain words', () => {
        expect(creditProblem('  ')).toMatch(/Type a name/);
        expect(creditProblem('ana@example.com')).toMatch(/email/);
        expect(creditProblem('x'.repeat(81))).toMatch(/under 80/);
        expect(creditProblem('@mayafilms')).toBeNull();
        expect(creditProblem('Thinking Monkeys Films')).toBeNull();
    });
});
