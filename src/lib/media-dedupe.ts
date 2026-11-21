/* ═══════════════════════════════════════════════════════════════
   Media dedupe — "one file, stored once" (DESIGN-media-store-once.md)

   Content-addressed storage underneath the named media keys:
     • The bytes of an image/video/audio live ONCE, under   cas:<projectId>:<sha256>
     • Every named key (bible-img:…, shot-img:…, edit:…) stores a tiny POINTER to them.
     • media-store follows pointers transparently, so no caller changes.

   The pointer is itself a valid 1×1 PNG with the target in a tEXt chunk, so it passes any
   storage bucket that only accepts image MIME types, and it is ~120 bytes.
   ═══════════════════════════════════════════════════════════════ */

export const CAS_PREFIX = 'cas:';
const PTR_KEYWORD = 'storytown-ptr';

/** Keys that hold user media and belong to a project → deduped. Everything else is stored as-is. */
export function isDedupeKey(key: string): boolean {
    if (!key || key.startsWith(CAS_PREFIX) || key.startsWith('thumb:') || key.startsWith('export-')) return false;
    // {type}:{projectId}:{rest} — project id is a uuid-ish segment
    const parts = key.split(':');
    return parts.length >= 3 && parts[1].length >= 8;
}

export function projectIdOfKey(key: string): string {
    return key.split(':')[1] || 'unscoped';
}

export function isDedupeBlob(blob: Blob): boolean {
    const t = blob.type || '';
    return t.startsWith('image/') || t.startsWith('video/') || t.startsWith('audio/');
}

export function casKey(projectId: string, hash: string): string {
    return `${CAS_PREFIX}${projectId}:${hash}`;
}

/** SHA-256 of the exact bytes being stored, hex. */
export async function sha256Hex(blob: Blob): Promise<string> {
    const buf = await blob.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// ─── Pointer encoding (a 1×1 PNG carrying {cas, hash, type, size}) ───

let CRC: Uint32Array | null = null;
function crc32(b: Uint8Array): number {
    if (!CRC) {
        CRC = new Uint32Array(256);
        for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; }
    }
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
    const t = new TextEncoder().encode(type);
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length); out.set(t, 4); out.set(data, 8);
    const ci = new Uint8Array(4 + data.length); ci.set(t, 0); ci.set(data, 4);
    dv.setUint32(8 + data.length, crc32(ci));
    return out;
}
// 1×1 transparent PNG: IHDR + IDAT + IEND (precomputed bodies)
const IHDR = new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
const IDAT = new Uint8Array([120, 218, 99, 96, 0, 2, 0, 0, 5, 0, 1]); // zlib(filter 0 + 1 RGBA px), verified
const SIG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

export interface MediaPointer { cas: string; hash: string; type: string; size: number }

export function makePointerBlob(p: MediaPointer): Blob {
    const kw = new TextEncoder().encode(PTR_KEYWORD);
    const json = new TextEncoder().encode(JSON.stringify(p)); // ASCII only (hex hash, mime, key)
    const text = new Uint8Array(kw.length + 1 + json.length);
    text.set(kw, 0); text[kw.length] = 0; text.set(json, kw.length + 1);
    const parts = [SIG, chunk('IHDR', IHDR), chunk('tEXt', text), chunk('IDAT', IDAT), chunk('IEND', new Uint8Array(0))];
    return new Blob(parts as BlobPart[], { type: 'image/png' });
}

/** If this blob is a StoryTown pointer, return it; otherwise null. Cheap: only small PNGs are parsed. */
export async function readPointer(blob: Blob | null): Promise<MediaPointer | null> {
    if (!blob || blob.size > 1024 || blob.type !== 'image/png') return null;
    const b = new Uint8Array(await blob.arrayBuffer());
    if (b.length < 8 || SIG.some((v, i) => b[i] !== v)) return null;
    let off = 8;
    while (off + 12 <= b.length) {
        const len = new DataView(b.buffer, b.byteOffset + off).getUint32(0);
        const t = String.fromCharCode(...b.subarray(off + 4, off + 8));
        if (t === 'tEXt') {
            const body = b.subarray(off + 8, off + 8 + len);
            const nul = body.indexOf(0);
            if (nul > 0 && new TextDecoder().decode(body.subarray(0, nul)) === PTR_KEYWORD) {
                try {
                    const p = JSON.parse(new TextDecoder().decode(body.subarray(nul + 1))) as MediaPointer;
                    return p && typeof p.cas === 'string' && p.cas.startsWith(CAS_PREFIX) ? p : null;
                } catch { return null; }
            }
        }
        if (t === 'IEND') break;
        off += 12 + len;
    }
    return null;
}
