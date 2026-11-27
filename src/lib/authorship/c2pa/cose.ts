/* Content Credentials claim signature (C2PA 2.x §13, COSE_Sign1, "direct COSE handling").
   The browser builds the manifest and hashes the file; only the CLAIM bytes (a list of hashes, no picture/sound)
   reach our server, which returns a complete COSE_Sign1: protected {alg ES256, x5chain}, detached payload,
   P1363 signature over Sig_structure. Pure: WebCrypto only, no env, no network. */
import { CborMap, CborTag, decodeCbor, encodeCbor, field, type Cbor } from './cbor.ts';

export const COSE_ALG_ES256 = -7;
const HDR_ALG = 1, HDR_X5CHAIN = 33, COSE_SIGN1_TAG = 18;

/** COSE Sig_structure for Sign1 with a detached payload and empty external AAD. */
export function sigStructure(protectedBytes: Uint8Array, payload: Uint8Array): Uint8Array {
    return encodeCbor(['Signature1', protectedBytes, new Uint8Array(0), payload]);
}

export async function coseSign1(p: {
    claim: Uint8Array;
    /** DER certificates, leaf first, without the root. */
    certs: Uint8Array[];
    /** ES256 over the bytes, returning the 64-byte r|s (P1363) form — what WebCrypto returns. */
    sign: (toBeSigned: Uint8Array) => Promise<Uint8Array>;
    unprotected?: [Cbor, Cbor][];
    /** Exact size the manifest store reserved for the signature (c2pa-rs passes it as reserveSize). The result is
     *  padded to it with a zero "pad" field, as c2pa-rs itself does: a different size breaks the file's hashes. */
    padTo?: number;
}): Promise<Uint8Array> {
    if (!p.certs.length) throw new Error('A certificate chain is required');
    const protectedBytes = encodeCbor(new CborMap([[HDR_ALG, COSE_ALG_ES256], [HDR_X5CHAIN, p.certs.length === 1 ? p.certs[0] : p.certs]]));
    const sig = await p.sign(sigStructure(protectedBytes, p.claim));
    if (sig.length !== 64) throw new Error(`ES256 signature must be 64 bytes (r|s), got ${sig.length}`);
    const build = (pad: number | null) => encodeCbor(new CborTag(COSE_SIGN1_TAG, [
        protectedBytes,
        new CborMap([...(p.unprotected ?? []), ...(pad === null ? [] : [['pad', new Uint8Array(pad)] as [Cbor, Cbor]])]),
        null, sig,
    ]));
    if (p.padTo === undefined) return build(null);
    // Find the pad length whose encoding lands exactly on padTo (the length prefix grows at 24/256/65536).
    const bare = build(0).length;
    for (let pad = Math.max(0, p.padTo - bare - 8); pad <= p.padTo - bare; pad++) {
        const out = build(pad);
        if (out.length === p.padTo) return out;
        if (out.length > p.padTo) break;
    }
    throw new Error(`The signature (${bare} bytes) doesn't fit the ${p.padTo} bytes reserved for it`);
}

export interface ClaimFacts { generator: string | null; specVersion: string | null; instanceId: string | null }

/** Reads the few claim fields the signer checks (claim v2: claim_generator_info is a map; v1: an array). */
export function readClaim(claim: Uint8Array): ClaimFacts {
    const c = decodeCbor(claim, { maxDepth: 16, maxItems: 20_000 });
    if (!(c instanceof CborMap)) throw new Error('The claim is not a CBOR map');
    let info = field(c, 'claim_generator_info');
    if (Array.isArray(info)) info = info[0];
    const str = (v: Cbor | undefined) => (typeof v === 'string' ? v : null);
    const inst = field(c, 'instanceID') ?? field(c, 'instance_id');
    return { generator: str(field(info as Cbor, 'name')), specVersion: str(field(info as Cbor, 'specVersion')), instanceId: str(inst) };
}

// ---- certificates (PEM chain → DER list, leaf public key) ------------------------------------------------------

export function pemBlocks(pem: string, label: string): Uint8Array[] {
    const re = new RegExp(`-----BEGIN ${label}-----([\\s\\S]*?)-----END ${label}-----`, 'g');
    const out: Uint8Array[] = [];
    for (const m of pem.matchAll(re)) {
        const bin = atob(m[1].replace(/\s+/g, ''));
        out.push(Uint8Array.from(bin, ch => ch.charCodeAt(0)));
    }
    return out;
}

/** One DER TLV at `at`: tag, start of content, end. */
function tlv(d: Uint8Array, at: number): { tag: number; start: number; end: number } {
    if (at + 2 > d.length) throw new Error('certificate: cut short');
    const tag = d[at];
    let len = d[at + 1], start = at + 2;
    if (len & 0x80) {
        const n = len & 0x7f;
        if (n < 1 || n > 4 || start + n > d.length) throw new Error('certificate: bad length');
        len = 0;
        for (let i = 0; i < n; i++) len = len * 256 + d[start + i];
        start += n;
    }
    if (start + len > d.length) throw new Error('certificate: cut short');
    return { tag, start, end: start + len };
}

/** The SubjectPublicKeyInfo (DER) of an X.509 certificate. */
export function certSpki(cert: Uint8Array): Uint8Array {
    const c = tlv(cert, 0);
    const tbs = tlv(cert, c.start);
    let at = tbs.start;
    const kids: { tag: number; start: number; end: number; at: number }[] = [];
    while (at < tbs.end) { const t = tlv(cert, at); kids.push({ ...t, at }); at = t.end; }
    const fields = kids[0]?.tag === 0xa0 ? kids.slice(1) : kids; // [0] version is optional
    const spki = fields[5]; // serial, sigAlg, issuer, validity, subject, SPKI
    if (!spki || spki.tag !== 0x30) throw new Error('certificate: no public key found');
    return cert.slice(spki.at, spki.end);
}

export interface ClaimSigner { certs: Uint8Array[]; sign: (data: Uint8Array) => Promise<Uint8Array>; keyId: string }

/** Loads the claim signing key + chain and PROVES they belong together (a wrong env value fails loudly, before
 *  anything is signed). The private key is imported non-extractable and never leaves this object. */
export async function loadClaimSigner(keyPem: string, chainPem: string, subtle: SubtleCrypto = crypto.subtle): Promise<ClaimSigner> {
    const [pk8] = pemBlocks(keyPem, 'PRIVATE KEY');
    if (!pk8) throw new Error('The claim signing key is not a PKCS#8 PEM');
    const certs = pemBlocks(chainPem, 'CERTIFICATE');
    if (!certs.length) throw new Error('The claim signing chain has no certificate');
    const alg = { name: 'ECDSA', namedCurve: 'P-256' } as const;
    const key = await subtle.importKey('pkcs8', pk8 as BufferSource, alg, false, ['sign']);
    const pub = await subtle.importKey('spki', certSpki(certs[0]) as BufferSource, alg, true, ['verify']);
    const probe = new TextEncoder().encode('storyi claim signer self-check');
    const sig = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, probe as BufferSource));
    if (!(await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, sig as BufferSource, probe as BufferSource))) {
        throw new Error("The claim signing key doesn't match the first certificate of the chain");
    }
    const fp = new Uint8Array(await subtle.digest('SHA-256', certs[0] as BufferSource));
    const keyId = Array.from(fp.subarray(0, 8), b => b.toString(16).padStart(2, '0')).join('');
    return {
        certs,
        keyId,
        sign: async data => new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, data as BufferSource)),
    };
}
