/* authorship/v1 — Phase 0 exit tests: frozen vectors, independent hash checks, the verifier, tamper loops,
   the browser's own device key (WebCrypto), and the CLI. Spec: docs/design/authorship-ledger-v1.md. */

import { describe, it, expect } from 'vitest';
import { createHash, webcrypto } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import canonicalizeLib from 'canonicalize';
import {
    V1, canonicalize, checkDisclosure, commit, commitNew, createDeviceKey, entryHash, entryLine, keyId,
    nextEntry, sealHead, sealLine, startChain, verifyRecord, b64uDecode, b64uEncode, newChainId,
} from '@/lib/authorship';
import type { Entry, RecordFiles } from '@/lib/authorship';
import { buildSample, CHAIN_A } from '../../tools/authorship-verify/sample';

const ROOT = join(__dirname, '../..');
const VEC = join(ROOT, 'src/lib/authorship/vectors/v1/sample/authorship');

function readFrozen(): RecordFiles {
    const out: RecordFiles = {};
    const walk = (d: string) => {
        for (const n of readdirSync(d)) {
            const f = join(d, n);
            if (statSync(f).isDirectory()) walk(f);
            else out[relative(VEC, f)] = readFileSync(f, 'utf8');
        }
    };
    walk(VEC);
    return out;
}
const sha = (s: string) => 'sha256:' + createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex');
const codes = (files: RecordFiles) => verifyRecord(files).errors.map(e => e.code);
const chainPath = `chains/${CHAIN_A}.jsonl`;
const lines = (s: string) => s.slice(0, -1).split('\n');
const join_ = (l: string[]) => l.join('\n') + '\n';
const editLine = (files: RecordFiles, path: string, i: number, fn: (o: any) => any): RecordFiles => {
    const l = lines(files[path]);
    l[i] = canonicalizeLib(fn(JSON.parse(l[i])))!;
    return { ...files, [path]: join_(l) };
};

describe('authorship/v1 · frozen vectors', () => {
    it('the generator still produces the frozen files byte for byte (format has not drifted)', async () => {
        const fresh = await buildSample();
        const frozen = readFrozen();
        expect(Object.keys(fresh).sort()).toEqual(Object.keys(frozen).sort());
        for (const k of Object.keys(frozen)) expect(fresh[k], k).toBe(frozen[k]);
    });

    it('every entry hash matches an independent SHA-256 (node:crypto) of the stored line', () => {
        const frozen = readFrozen();
        for (const path of Object.keys(frozen).filter(p => p.startsWith('chains/'))) {
            const l = lines(frozen[path]);
            for (let i = 1; i < l.length; i++) expect(JSON.parse(l[i]).prev).toBe(sha(l[i - 1]));
        }
    });

    it('known entry → known hash (pinned)', () => {
        const first = lines(readFrozen()[chainPath])[0];
        expect(sha(first)).toBe('sha256:7404c63cb8d82a59f1cee8452d99563ae0d247d54de64235d18ad20608395e09');
    });

    it('the frozen sample verifies with no errors', () => {
        const r = verifyRecord(readFrozen());
        expect(r.errors).toEqual([]);
        expect(r.ok).toBe(true);
        expect(r.totals).toMatchObject({ chains: 2, decisions: 12, byYou: 10, byAd: 2, generations: 2, rejected: 1, imported: 1, seals: 3, unsealed: 0 });
    });
});

describe('authorship/v1 · building blocks', () => {
    it('RFC 8785 example (§3.2.2) canonicalizes exactly', () => {
        const input = JSON.parse('{"numbers":[333333333.33333329,1E30,4.50,2e-3,0.000000000000000000000000001],"string":"\\u20ac$\\u000F\\u000aA\'\\u0042\\u0022\\u005c\\\\\\"\\/","literals":[null,true,false]}');
        expect(canonicalizeLib(input)).toBe('{"literals":[null,true,false],"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27],"string":"€$\\u000f\\nA\'B\\"\\\\\\\\\\"/"}');
    });
    it('sorts keys by UTF-16 code units (RFC 8785 §3.2.3)', () => {
        expect(canonicalize({ b: 1, a: 2, 'é': 3, A: 4 })).toBe('{"A":4,"a":2,"b":1,"é":3}');
    });
    it('v1 refuses non-integer numbers', () => {
        expect(() => canonicalize({ x: 1.5 })).toThrow();
        expect(() => canonicalize({ x: Number.MAX_SAFE_INTEGER + 2 })).toThrow();
    });
    it('base64url decoding is strict (a changed spare bit is not the same bytes)', () => {
        const enc = b64uEncode(new Uint8Array([1, 2, 3, 4]));
        expect(b64uDecode(enc)).toEqual(new Uint8Array([1, 2, 3, 4]));
        const last = enc[enc.length - 1];
        const twin = enc.slice(0, -1) + String.fromCharCode(last.charCodeAt(0) + 1);
        expect(b64uDecode(twin)).toBeNull();
    });
    it('salted fingerprint: same text + same salt = same code; disclosure checks; NFC-normalised', () => {
        const salt = new Uint8Array(16).fill(7);
        expect(commit('text', 'Café', salt)).toBe(commit('text', 'Cafe\u0301', salt));
        const s = commitNew('text', 'a girl with blue hair');
        expect(checkDisclosure(s.c, s.salt, 'text', 'a girl with blue hair')).toBe(true);
        expect(checkDisclosure(s.c, s.salt, 'text', 'a girl with red hair')).toBe(false);
        expect(commitNew('text', 'same').c).not.toBe(commitNew('text', 'same').c);
    });
    it('nextEntry refuses a malformed entry loudly', () => {
        const [start] = startChain({ chain: newChainId(), at: '2026-11-04T18:00:00.000Z', account: null, keyId: 'sha256:' + '0'.repeat(64) });
        expect(() => nextEntry(start.chain, start, { type: 'Bad Type', w: 'edit', by: 'you', at: '2026-11-04T18:00:00.000Z', account: null })).toThrow(/bad entry/);
        expect(() => nextEntry(start.chain, start, { type: 'write.x', w: 'edit', by: 'you', at: 'yesterday', account: null })).toThrow(/at/);
    });
});

describe('authorship/v1 · device key (WebCrypto, as in the browser)', () => {
    it('a non-extractable device key signs a seal that the verifier accepts', async () => {
        const dk = await createDeviceKey(webcrypto.subtle as unknown as SubtleCrypto);
        expect(dk.keyPair.privateKey.extractable).toBe(false);
        await expect(webcrypto.subtle.exportKey('jwk', dk.keyPair.privateKey as any)).rejects.toThrow();
        const chain = newChainId();
        const at = '2026-11-04T19:00:00.000Z';
        const entries: Entry[] = [...startChain({ chain, at, account: null, keyId: dk.signer.keyId })];
        entries.push(nextEntry(chain, entries[1], { type: 'write.script_saved', w: 'big', by: 'you', at, account: null }));
        const seal = await sealHead({ head: entries[2], seal: 0, reason: 'session_end', at, signer: dk.signer });
        const files: RecordFiles = {
            [`chains/${chain}.jsonl`]: join_(entries.map(entryLine)),
            'seals.jsonl': sealLine(seal) + '\n',
            'keys.json': canonicalize({ v: V1, keys: { [keyId(dk.jwk)]: { kind: 'device', alg: 'ES256', jwk: dk.jwk } } }) + '\n',
        };
        const r = verifyRecord(files);
        expect(r.errors).toEqual([]);
        expect(r.totals.seals).toBe(1);
        // A different device key can't stand in for it.
        const other = await createDeviceKey(webcrypto.subtle as unknown as SubtleCrypto);
        const forged = await sealHead({ head: entries[2], seal: 0, reason: 'session_end', at, signer: { ...other.signer, keyId: dk.signer.keyId } });
        expect(codes({ ...files, 'seals.jsonl': sealLine(forged) + '\n' })).toEqual(['E_SIG']);
    });
});

describe('authorship/v1 · tamper: any changed byte fails loudly', () => {
    const frozen = readFrozen();
    const checked = Object.keys(frozen).filter(p => p !== 'salts.jsonl').sort();

    it.each(checked)('flipping any single byte of %s fails', path => {
        const bytes = Buffer.from(frozen[path], 'utf8');
        const passes: number[] = [];
        for (let i = 0; i < bytes.length; i++) {
            const b = Buffer.from(bytes);
            b[i] ^= 0x01;
            if (verifyRecord({ ...frozen, [path]: b.toString('utf8') }).ok) passes.push(i);
        }
        expect(passes, `bytes that changed silently: ${passes.join(',')}`).toEqual([]);
    }, 120_000);

    it('deleting any single byte of the chain fails', () => {
        const s = frozen[chainPath];
        for (let i = 0; i < s.length; i++) {
            expect(verifyRecord({ ...frozen, [chainPath]: s.slice(0, i) + s.slice(i + 1) }).ok, `byte ${i}`).toBe(false);
        }
    }, 120_000);
});

describe('authorship/v1 · each error code', () => {
    const f = readFrozen();
    it('E_VERSION: a newer format says "update the verifier", not "invalid"', () => {
        const r = verifyRecord(editLine(f, chainPath, 0, o => ({ ...o, v: 'authorship/v2' })));
        expect(r.errors[0].code).toBe('E_VERSION');
        expect(r.errors[0].message).toMatch(/update the verifier/);
    });
    it('E_JSON', () => expect(codes({ ...f, [chainPath]: f[chainPath].replace('{', '[') })).toContain('E_JSON'));
    it('E_NOT_CANONICAL: pretty-printed or reordered line', () => {
        const l = lines(f[chainPath]);
        l[0] = JSON.stringify(JSON.parse(l[0]), null, 1).replace(/\n/g, ' ');
        expect(codes({ ...f, [chainPath]: join_(l) })).toContain('E_NOT_CANONICAL');
    });
    it('E_FIELD: an extra field', () => expect(codes(editLine(f, chainPath, 3, o => ({ ...o, note: 'hi' })))).toContain('E_FIELD'));
    it('E_FIELD: a float', () => expect(codes({ ...f, [chainPath]: f[chainPath].replace('"ms":8400', '"ms":8400.5') })).toContain('E_FIELD'));
    it('E_SEQ: a removed entry', () => {
        const l = lines(f[chainPath]);
        l.splice(4, 1);
        expect(codes({ ...f, [chainPath]: join_(l) })).toContain('E_SEQ');
    });
    it('E_PREV: an entry rewritten with its seq kept', () => {
        expect(codes(editLine(f, chainPath, 5, o => ({ ...o, type: 'direct.kept' })))).toContain('E_PREV');
    });
    it('E_START: chain without chain.start', () => {
        expect(codes(editLine(f, chainPath, 0, o => ({ ...o, type: 'write.script_saved' })))).toContain('E_START');
    });
    it('E_SEAL_HEAD: the last entry rewritten after sealing', () => {
        const n = lines(f[chainPath]).length - 1;
        expect(codes(editLine(f, chainPath, n, o => ({ ...o, by: 'ad' })))).toContain('E_SEAL_HEAD');
    });
    it('E_KEY: key missing from keys.json', () => {
        const kf = JSON.parse(f['keys.json']);
        const firstId = Object.keys(kf.keys)[0];
        delete kf.keys[firstId];
        expect(codes({ ...f, 'keys.json': canonicalizeLib(kf) + '\n' })).toContain('E_KEY');
    });
    it('E_KEY: a seal after its key was retired', async () => {
        const at = '2026-11-04T20:00:00.000Z';
        const dk = await createDeviceKey(webcrypto.subtle as unknown as SubtleCrypto);
        const chain = newChainId();
        const e: Entry[] = [...startChain({ chain, at, account: null, keyId: dk.signer.keyId })];
        e.push(nextEntry(chain, e[1], { type: 'key.retired', w: 'big', by: 'you', at, account: null, refs: [{ role: 'key', id: dk.signer.keyId }] }));
        const seal = await sealHead({ head: e[2], seal: 0, reason: 'export', at, signer: dk.signer });
        expect(codes({
            [`chains/${chain}.jsonl`]: join_(e.map(entryLine)), 'seals.jsonl': sealLine(seal) + '\n',
            'keys.json': canonicalize({ v: V1, keys: { [dk.signer.keyId]: { kind: 'device', alg: 'ES256', jwk: dk.jwk } } }) + '\n',
        })).toEqual(['E_KEY']);
    });
    it('E_SIG: a re-signed statement with a changed reason', () => {
        expect(codes(editLine(f, 'seals.jsonl', 0, o => ({ ...o, statement: { ...o.statement, reason: 'export' } })))).toContain('E_SIG');
    });
    it('E_OTS: an anchored receipt whose file is missing', () => {
        const r = verifyRecord(editLine(f, 'seals.jsonl', 0, o => ({ ...o, ots: [{ calendar: 'https://a.pool.opentimestamps.org', file: 'ots/x.ots', state: 'anchored', block: 1 }] })));
        // The creator's signature covers the statement only, so the receipt list is checked on its own.
        expect(r.errors.map(e => e.code)).toEqual(['E_OTS']);
    });
    it('E_FILES: no chains at all', () => expect(codes({ 'keys.json': f['keys.json'] })).toContain('E_FILES'));
    it('unsealed tail is a note, not a failure', () => {
        const l = lines(f[chainPath]);
        const last = JSON.parse(l[l.length - 1]) as Entry;
        const extra = nextEntry(CHAIN_A, last, { type: 'write.script_saved', w: 'big', by: 'you', at: '2026-11-04T19:00:00.000Z', account: null });
        const r = verifyRecord({ ...f, [chainPath]: f[chainPath] + entryLine(extra) + '\n' });
        expect(r.ok).toBe(true);
        expect(r.warnings.map(w => w.code)).toContain('W_UNSEALED');
        expect(entryHash(extra)).toMatch(/^sha256:/);
    });
});

describe('authorship/v1 · CLI (the open tool)', () => {
    const cli = join(ROOT, 'tools/authorship-verify/cli.ts');
    it('exit 0 on the sample folder', () => {
        const out = execFileSync('node', [cli, join(ROOT, 'src/lib/authorship/vectors/v1/sample')], { encoding: 'utf8' });
        expect(out).toMatch(/RECORD CHECKS OUT/);
    });
    it('exit 1 on a tampered copy, naming the decision', () => {
        const dir = mkdtempSync(join(tmpdir(), 'auth-'));
        const f = readFrozen();
        const bad = editLine(f, chainPath, 5, o => ({ ...o, type: 'direct.kept' }));
        for (const [p, t] of Object.entries(bad)) {
            mkdirSync(dirname(join(dir, 'authorship', p)), { recursive: true });
            writeFileSync(join(dir, 'authorship', p), t);
        }
        let code = 0;
        let out = '';
        try { execFileSync('node', [cli, dir], { encoding: 'utf8' }); } catch (e: any) { code = e.status; out = e.stdout; }
        expect(code).toBe(1);
        expect(out).toMatch(/RECORD FAILED/);
        expect(out).toMatch(/E_PREV .*doesn't match/);
    });
});
