/* Minimal CBOR (RFC 8949) for Content Credentials signatures: just what a C2PA COSE_Sign1 needs.
   Encoder: unsigned/negative ints, byte strings, text strings, arrays, maps (insertion order), null, tags.
   Decoder: the same plus floats/simple values skipped, bounded depth/size (it reads claims sent by browsers).
   Pure: no imports outside this folder; runs in the browser, on the server and in the open checker. */

export type Cbor = number | Uint8Array | string | null | boolean | Cbor[] | CborMap | CborTag;
export class CborMap { entries: [Cbor, Cbor][]; constructor(entries: [Cbor, Cbor][]) { this.entries = entries; } }
export class CborTag { tag: number; value: Cbor; constructor(tag: number, value: Cbor) { this.tag = tag; this.value = value; } }

const te = new TextEncoder();

function head(major: number, n: number): number[] {
    if (!Number.isSafeInteger(n) || n < 0) throw new Error(`CBOR: bad length ${n}`);
    const m = major << 5;
    if (n < 24) return [m | n];
    if (n < 0x100) return [m | 24, n];
    if (n < 0x10000) return [m | 25, n >> 8, n & 0xff];
    if (n < 0x100000000) return [m | 26, (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
    const hi = Math.floor(n / 0x100000000), lo = n >>> 0;
    return [m | 27, (hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff, (lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff];
}

export function encodeCbor(v: Cbor): Uint8Array {
    const parts: (number[] | Uint8Array)[] = [];
    const walk = (x: Cbor): void => {
        if (x === null) parts.push([0xf6]);
        else if (x === true) parts.push([0xf5]);
        else if (x === false) parts.push([0xf4]);
        else if (typeof x === 'number') {
            if (!Number.isSafeInteger(x)) throw new Error('CBOR: only integers are supported');
            parts.push(x >= 0 ? head(0, x) : head(1, -1 - x));
        } else if (typeof x === 'string') { const b = te.encode(x); parts.push(head(3, b.length), b); }
        else if (x instanceof Uint8Array) parts.push(head(2, x.length), x);
        else if (Array.isArray(x)) { parts.push(head(4, x.length)); x.forEach(walk); }
        else if (x instanceof CborMap) { parts.push(head(5, x.entries.length)); for (const [k, val] of x.entries) { walk(k); walk(val); } }
        else if (x instanceof CborTag) { parts.push(head(6, x.tag)); walk(x.value); }
        else throw new Error('CBOR: unsupported value');
    };
    walk(v);
    const len = parts.reduce((s, p) => s + p.length, 0);
    const out = new Uint8Array(len);
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
}

export interface DecodeLimits { maxDepth?: number; maxItems?: number }

/** Decodes ONE CBOR item that must fill `bytes` exactly. Throws on anything malformed (never guesses). */
export function decodeCbor(bytes: Uint8Array, limits: DecodeLimits = {}): Cbor {
    const maxDepth = limits.maxDepth ?? 32, maxItems = limits.maxItems ?? 100_000;
    let at = 0, items = 0;
    const td = new TextDecoder('utf-8', { fatal: true });
    const need = (n: number) => { if (at + n > bytes.length) throw new Error('CBOR: cut short'); };
    const arg = (info: number): number => {
        if (info < 24) return info;
        const size = info === 24 ? 1 : info === 25 ? 2 : info === 26 ? 4 : info === 27 ? 8 : -1;
        if (size < 0) throw new Error('CBOR: indefinite lengths are not allowed here');
        need(size);
        let n = 0;
        for (let i = 0; i < size; i++) n = n * 256 + bytes[at + i];
        at += size;
        if (!Number.isSafeInteger(n)) throw new Error('CBOR: number too large');
        return n;
    };
    const item = (depth: number): Cbor => {
        if (depth > maxDepth) throw new Error('CBOR: nested too deep');
        if (++items > maxItems) throw new Error('CBOR: too many items');
        need(1);
        const b = bytes[at++], major = b >> 5, info = b & 31;
        switch (major) {
            case 0: return arg(info);
            case 1: return -1 - arg(info);
            case 2: { const n = arg(info); need(n); const v = bytes.slice(at, at + n); at += n; return v; }
            case 3: { const n = arg(info); need(n); const v = td.decode(bytes.subarray(at, at + n)); at += n; return v; }
            case 4: { const n = arg(info); if (n > maxItems) throw new Error('CBOR: too many items'); const a: Cbor[] = []; for (let i = 0; i < n; i++) a.push(item(depth + 1)); return a; }
            case 5: { const n = arg(info); if (n > maxItems) throw new Error('CBOR: too many items'); const e: [Cbor, Cbor][] = []; for (let i = 0; i < n; i++) { const k = item(depth + 1); e.push([k, item(depth + 1)]); } return new CborMap(e); }
            case 6: { const t = arg(info); return new CborTag(t, item(depth + 1)); }
            default: {
                if (info === 20) return false;
                if (info === 21) return true;
                if (info === 22 || info === 23) return null;
                const size = info === 25 ? 2 : info === 26 ? 4 : info === 27 ? 8 : -1;
                if (size < 0) throw new Error('CBOR: unsupported simple value');
                need(size); at += size; return null; // floats: not used by a claim's fields we read
            }
        }
    };
    const v = item(0);
    if (at !== bytes.length) throw new Error('CBOR: extra bytes after the item');
    return v;
}

/** Text-keyed field of a decoded map (undefined when absent). */
export function field(m: Cbor, key: string): Cbor | undefined {
    if (!(m instanceof CborMap)) return undefined;
    return m.entries.find(([k]) => k === key)?.[1];
}
