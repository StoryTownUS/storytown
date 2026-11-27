/* Authorship Phase 4 step 4: Content Credentials. CBOR + COSE_Sign1 claim signature (server), the manifest rules
   from the C2PA Conformance Program v0.2, and the browser → server call. The full chain (c2pa-web in a real
   browser → /api/authorship/claim-sign → c2patool "Valid") was proven by hand; these pin the pieces. */
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CborMap, CborTag, decodeCbor, encodeCbor, field } from '@/lib/authorship/c2pa/cbor';
import { certSpki, coseSign1, loadClaimSigner, pemBlocks, readClaim, sigStructure, COSE_ALG_ES256 } from '@/lib/authorship/c2pa/cose';
import { C2PA_SPEC_VERSION, manifestDefinition, PARENT_ID } from '@/lib/authorship/c2pa/manifest';
import { signClaimRemotely } from '@/lib/authorship/c2pa/browser-signer';
import { APP_NAME } from '@/lib/authorship/app/notice';

const subtle = webcrypto.subtle as unknown as SubtleCrypto;
const fx = (n: string) => readFileSync(new URL(`./fixtures/c2pa/${n}`, import.meta.url), 'utf8');
const KEY = fx('TEST-ONLY-key.pk8'), CHAIN = fx('TEST-ONLY-chain.pem'), OTHER = fx('TEST-ONLY-other-key.pk8');
const claimOf = (name: string, spec = C2PA_SPEC_VERSION) => encodeCbor(new CborMap([
    ['instanceID', 'xmp:iid:1'],
    ['claim_generator_info', new CborMap([['name', name], ['version', '2.7'], ['specVersion', spec]])],
    ['signature', 'self#jumbf=c2pa.signature'],
]));
const facts = { credit: 'Test Creator', year: 2026, title: 'Kitchen', sealHead: 'sha256:abc', digitalSource: 'compositeWithTrainedAlgorithmicMedia' as const };

describe('CBOR', () => {
    it('round-trips the values a claim uses, with exact canonical lengths', () => {
        const v = new CborMap([['a', 23], ['b', 24], ['c', 65536], ['n', -7], [33, [new Uint8Array(300), 'é']], ['z', null], ['t', new CborTag(18, true)]]);
        const back = decodeCbor(encodeCbor(v));
        expect(field(back, 'c')).toBe(65536);
        expect(field(back, 'n')).toBe(-7);
        expect(encodeCbor(23)).toEqual(new Uint8Array([23]));
        expect(encodeCbor(24)).toEqual(new Uint8Array([24, 24]));
        expect(encodeCbor(-7)).toEqual(new Uint8Array([0x26]));
        expect(encodeCbor(back)).toEqual(encodeCbor(v));
    });
    it('refuses malformed input instead of guessing', () => {
        expect(() => decodeCbor(new Uint8Array([0x5f]))).toThrow(/indefinite/);
        expect(() => decodeCbor(new Uint8Array([0x45, 1, 2]))).toThrow(/cut short/);
        expect(() => decodeCbor(new Uint8Array([1, 2]))).toThrow(/extra bytes/);
        const deep = new Uint8Array(40).fill(0x81);
        expect(() => decodeCbor(new Uint8Array([...deep, 0]))).toThrow(/too deep/);
    });
});

describe('claim signer (server)', () => {
    it('loads the key, proves it matches the chain, and makes a COSE_Sign1 that verifies with the certificate', async () => {
        const s = await loadClaimSigner(KEY, CHAIN, subtle);
        expect(s.certs.length).toBe(pemBlocks(CHAIN, 'CERTIFICATE').length);
        const claim = claimOf(APP_NAME);
        const cose = await coseSign1({ claim, certs: s.certs, sign: s.sign });
        const t = decodeCbor(cose);
        expect(t).toBeInstanceOf(CborTag);
        expect((t as CborTag).tag).toBe(18);
        const [prot, , payload, sig] = (t as CborTag).value as [Uint8Array, CborMap, null, Uint8Array];
        expect(payload).toBeNull(); // detached: the claim is in the file, not repeated
        const hdr = decodeCbor(prot) as CborMap;
        expect(hdr.entries.find(([k]) => k === 1)?.[1]).toBe(COSE_ALG_ES256);
        expect(hdr.entries.find(([k]) => k === 33)?.[1]).toBeTruthy(); // x5chain
        const pub = await subtle.importKey('spki', certSpki(s.certs[0]) as BufferSource, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        expect(await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, sig as BufferSource, sigStructure(prot, claim) as BufferSource)).toBe(true);
        const tampered = claimOf('someone-else');
        expect(await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, sig as BufferSource, sigStructure(prot, tampered) as BufferSource)).toBe(false);
    });
    it('pads to EXACTLY the reserved size (any other size breaks the file), across length-prefix boundaries', async () => {
        const s = await loadClaimSigner(KEY, CHAIN, subtle);
        for (const padTo of [4000, 20000, 65535, 65536, 70000]) {
            const cose = await coseSign1({ claim: claimOf(APP_NAME), certs: s.certs, sign: s.sign, padTo });
            expect(cose.length).toBe(padTo);
        }
        await expect(coseSign1({ claim: claimOf(APP_NAME), certs: s.certs, sign: s.sign, padTo: 100 })).rejects.toThrow(/doesn't fit/);
    });
    it('a key that does not match the certificate fails loudly before anything is signed', async () => {
        await expect(loadClaimSigner(OTHER, CHAIN, subtle)).rejects.toThrow(/doesn't match/);
        await expect(loadClaimSigner('nope', CHAIN, subtle)).rejects.toThrow(/PKCS#8/);
        await expect(loadClaimSigner(KEY, 'nope', subtle)).rejects.toThrow(/no certificate/);
    });
    it('reads who made a claim (v2 map and v1 array forms)', () => {
        expect(readClaim(claimOf(APP_NAME))).toEqual({ generator: APP_NAME, specVersion: C2PA_SPEC_VERSION, instanceId: 'xmp:iid:1' });
        const v1 = encodeCbor(new CborMap([['claim_generator_info', [new CborMap([['name', 'x']])]]]));
        expect(readClaim(v1).generator).toBe('x');
        expect(() => readClaim(encodeCbor([1]))).toThrow(/not a CBOR map/);
    });
});

describe('manifest (Conformance Program v0.2 rules)', () => {
    it('a new file: storyi + spec version, created with its source type, our notice as a metadata edit, allActionsIncluded', () => {
        const d = manifestDefinition({ facts, format: 'jpeg', appVersion: 'v2.7', hasParent: false });
        expect(d.claim_generator_info).toEqual([{ name: APP_NAME, version: '2.7', specVersion: C2PA_SPEC_VERSION }]);
        expect(d.format).toBe('image/jpeg');
        const acts = d.assertions.find(a => a.label === 'c2pa.actions.v2')!.data as { actions: Record<string, unknown>[]; allActionsIncluded: boolean };
        expect(acts.allActionsIncluded).toBe(false);
        expect(acts.actions[0]).toMatchObject({ action: 'c2pa.created', digitalSourceType: 'http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia' });
        expect(acts.actions[1].action).toBe('c2pa.edited.metadata');
        expect(acts.actions[1]).not.toHaveProperty('digitalSourceType');
        const cw = d.assertions.find(a => a.label === 'stds.schema-org.CreativeWork')!.data as Record<string, unknown>;
        expect(cw.copyrightNotice).toBe('© 2026 Test Creator · All rights reserved');
        expect(d.assertions.find(a => a.label === 'us.storytown.authorship')!.data).toMatchObject({ sealHead: 'sha256:abc' });
    });
    it("a file with its maker's credential: opened (no source type, forbidden there) pointing at the parent ingredient", () => {
        const d = manifestDefinition({ facts: { credit: 'A', year: 2026 }, format: 'png', appVersion: 'v2.7', hasParent: true });
        const acts = (d.assertions[0].data as { actions: Record<string, unknown>[] }).actions;
        expect(acts[0]).toMatchObject({ action: 'c2pa.opened', parameters: { ingredientIds: [PARENT_ID] } });
        expect(acts[0]).not.toHaveProperty('digitalSourceType');
    });
    it('never guesses what made a file: unknown = "opened" on its own original, no source type claimed', () => {
        const d = manifestDefinition({ facts: { credit: 'A', year: 2026 }, format: 'png', appVersion: 'v2.7', hasParent: false });
        const acts = (d.assertions[0].data as { actions: Record<string, unknown>[] }).actions;
        expect(acts[0]).toMatchObject({ action: 'c2pa.opened', parameters: { ingredientIds: [PARENT_ID] } });
        expect(JSON.stringify(d)).not.toContain('digitalsourcetype');
    });
});

describe('browser → our server', () => {
    const ok = (len: number) => async () => new Response(new Uint8Array(len), { status: 200 });
    it('sends only the claim with the session and reserve size; checks the size that comes back', async () => {
        let sent: RequestInit | undefined;
        const out = await signClaimRemotely(new Uint8Array([1, 2]), 20000, { token: async () => 'T', appVersion: 'v2.7', fetch: (async (_u: unknown, init: RequestInit) => { sent = init; return ok(20000)(); }) as typeof fetch });
        expect(out.length).toBe(20000);
        expect((sent!.headers as Record<string, string>).Authorization).toBe('Bearer T');
        expect((sent!.headers as Record<string, string>)['x-c2pa-reserve-size']).toBe('20000');
        await expect(signClaimRemotely(new Uint8Array(1), 20000, { token: async () => 'T', appVersion: '', fetch: ok(19999) as typeof fetch })).rejects.toThrow(/expected 20000/);
    });
    it('signed out or refused: throws in plain words (the export door rings the Bell, file keeps the notice)', async () => {
        await expect(signClaimRemotely(new Uint8Array(1), 20000, { token: async () => null, appVersion: '' })).rejects.toThrow(/Sign in/);
        const refuse = (async () => new Response(JSON.stringify({ error: 'Content Credentials are not set up on this server yet' }), { status: 503 })) as typeof fetch;
        await expect(signClaimRemotely(new Uint8Array(1), 20000, { token: async () => 'T', appVersion: '', fetch: refuse })).rejects.toThrow(/503 Content Credentials are not set up/);
    });
});
