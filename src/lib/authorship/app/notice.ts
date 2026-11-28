/* The plain copyright notice INSIDE an exported file (Authorship Phase 4 step 2; plan
   ~/StoryTown/internal/plans/authorship-phase4-plan.md). Layer 1 of 2: the file's normal info, the fields Finder /
   Windows Properties / Photoshop / Premiere / exiftool / ffprobe read. Layer 2 (Content Credentials, C2PA) is signed
   on top of these bytes later, so this runs FIRST.

   What goes in: "© <year> <credit> · All rights reserved" (the creator's OWN credit — never a hard-coded name), the
   creator = credit, "Made with storyi" (APP_NAME), a link to the proof check, the seal fingerprint (optional) and the IPTC
   digital-source type (honest AI label, optional).

   Formats (pure byte edits, the picture/sound/video data is never re-encoded or moved):
     png  → XMP + iTXt Author / Copyright (UTF-8)
     jpeg → XMP (APP1) + EXIF Artist / Copyright when the file has no EXIF yet (an existing EXIF block is kept as is)
     webp → XMP + EXIF chunks (simple VP8/VP8L files are upgraded to the extended VP8X layout)
     mp4 / mov → moov/udta/meta/ilst ©ART, cprt, ©cmt (+ ©nam) and Adobe's XMP uuid box at the end; chunk offsets
            are shifted when the moov sits before the media (fast-start files, like our exports).
   Anything else → NoticeError('unsupported'). Loud: every problem throws with the real reason; the caller saves the
   file anyway and tells the Bell (never a silent pass, never a half-written file).

   Never claims someone else's file: a file that already carries a rights notice we didn't write (EXIF Copyright,
   XMP dc:rights, PNG Copyright text) → NoticeError('conflict'). A notice we wrote earlier is replaced. */

import { creditProblem } from './credit.ts';
import { VERIFY_URL } from './proof.ts';

export type NoticeFormat = 'png' | 'jpeg' | 'webp' | 'mp4' | 'mov';

/** IPTC digital source types we use (http://cv.iptc.org/newscodes/digitalsourcetype/). */
export type DigitalSource =
    | 'trainedAlgorithmicMedia'               // made by an AI model
    | 'compositeWithTrainedAlgorithmicMedia'  // a work that includes AI-made parts (a cut film, an edited picture)
    | 'algorithmicallyEnhanced'
    | 'digitalCapture'
    | 'composite';

export interface NoticeFacts {
    credit: string;
    year: number;
    title?: string;
    /** Where anyone can check the proof (default storytown.us/verify). */
    proofUrl?: string;
    /** `sha256:…` head of the project's latest seal — points the file at its record. */
    sealHead?: string;
    digitalSource?: DigitalSource;
}

export interface NoticeResult {
    bytes: Uint8Array;
    format: NoticeFormat;
    /** Which fields were written, e.g. ['xmp', 'exif'] — for tests and the Bell. */
    wrote: string[];
    /** The file arrived with Content Credentials of its own (e.g. an AI maker's). Editing bytes breaks THEIR
     *  signature, so the C2PA step must keep the original as an ingredient. */
    hadContentCredentials: boolean;
}

export type NoticeErrorCode = 'unsupported' | 'conflict' | 'broken' | 'bad-credit';

export class NoticeError extends Error {
    code: NoticeErrorCode;
    constructor(code: NoticeErrorCode, message: string) {
        super(message);
        this.name = 'NoticeError';
        this.code = code;
    }
}

/** The name files show ("Made with Story Town") = the C2PA certificate name. Owner 2026-11-27: files + certificate
 *  say Story Town (was storyi, Nov 5); the app UI name is unchanged. One constant so a rename is one line. */
export const APP_NAME = 'Story Town';

export const STORYTOWN_XMP_NS = 'https://storytown.us/ns/authorship/1.0/';
const XMP_ID = 'W5M0MpCehiHzreSzNTczkc9d';

/** "© 2026 <credit> · All rights reserved" — the one wording, everywhere. */
export function noticeLine(credit: string, year: number): string {
    return `© ${year} ${credit.trim()} · All rights reserved`;
}

const enc = new TextEncoder();
const dec = new TextDecoder();
const latin1 = (b: Uint8Array) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return s; };
const ascii = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0));

function concat(parts: Uint8Array[]): Uint8Array {
    let n = 0; for (const p of parts) n += p.length;
    const out = new Uint8Array(n); let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
}
const startsWith = (b: Uint8Array, at: number, s: string) => {
    if (at + s.length > b.length) return false;
    for (let i = 0; i < s.length; i++) if (b[at + i] !== s.charCodeAt(i)) return false;
    return true;
};
const indexOf = (b: Uint8Array, s: string, from = 0) => {
    outer: for (let i = from; i <= b.length - s.length; i++) {
        for (let j = 0; j < s.length; j++) if (b[i + j] !== s.charCodeAt(j)) continue outer;
        return i;
    }
    return -1;
};

export function sniffNoticeFormat(b: Uint8Array): NoticeFormat | null {
    if (b.length >= 8 && b[0] === 0x89 && startsWith(b, 1, 'PNG\r\n\x1a\n')) return 'png';
    if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
    if (b.length >= 12 && startsWith(b, 0, 'RIFF') && startsWith(b, 8, 'WEBP')) return 'webp';
    if (b.length >= 12 && startsWith(b, 4, 'ftyp')) return startsWith(b, 8, 'qt  ') ? 'mov' : 'mp4';
    return null;
}

/* ───────────────────────────── XMP ───────────────────────────── */

const xmlEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function noticeXmp(f: NoticeFacts): string {
    const credit = xmlEscape(f.credit.trim());
    const line = xmlEscape(noticeLine(f.credit, f.year));
    const url = xmlEscape(f.proofUrl ?? VERIFY_URL);
    const rows = [
        `<dc:creator><rdf:Seq><rdf:li>${credit}</rdf:li></rdf:Seq></dc:creator>`,
        `<dc:rights><rdf:Alt><rdf:li xml:lang="x-default">${line}</rdf:li></rdf:Alt></dc:rights>`,
        f.title?.trim() ? `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEscape(f.title.trim())}</rdf:li></rdf:Alt></dc:title>` : '',
        `<xmpRights:Marked>True</xmpRights:Marked>`,
        `<xmpRights:WebStatement>${url}</xmpRights:WebStatement>`,
        `<photoshop:Credit>${credit}</photoshop:Credit>`,
        `<xmp:CreatorTool>${APP_NAME}</xmp:CreatorTool>`,
        f.digitalSource ? `<Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/${f.digitalSource}</Iptc4xmpExt:DigitalSourceType>` : '',
        `<storytown:proof>${url}</storytown:proof>`,
        f.sealHead ? `<storytown:sealHead>${xmlEscape(f.sealHead)}</storytown:sealHead>` : '',
    ].filter(Boolean).map(r => `   ${r}`).join('\n');
    return `<?xpacket begin="\uFEFF" id="${XMP_ID}"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:dc="http://purl.org/dc/elements/1.1/"
    xmlns:xmp="http://ns.adobe.com/xap/1.0/"
    xmlns:xmpRights="http://ns.adobe.com/xap/1.0/rights/"
    xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/"
    xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"
    xmlns:storytown="${STORYTOWN_XMP_NS}">
${rows}
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

/** An XMP packet already in the file: ours (replace it), someone's rights (refuse) or neutral (replace it). */
function judgeXmp(xmp: string, where: string): 'ours' | 'neutral' {
    if (xmp.includes(STORYTOWN_XMP_NS)) return 'ours';
    if (/dc:rights|xmpRights:Owner|xmpRights:UsageTerms|photoshop:Credit|plus:CopyrightOwner/.test(xmp)) {
        throw new NoticeError('conflict', `This file already carries a rights notice (${where} XMP) — it wasn't made here, so we don't put your credit on it`);
    }
    return 'neutral';
}

/* ───────────────────────────── EXIF (TIFF) ───────────────────────────── */

/** Minimal big-endian TIFF: IFD0 with Artist (0x013B) + Copyright (0x8298), UTF-8 like Lightroom/exiftool write. */
function exifTiff(f: NoticeFacts, jpeg = false): Uint8Array {
    // [tag, type (2 ASCII, 3 SHORT), value bytes] — sorted by tag, as TIFF requires.
    const tags: [number, number, Uint8Array][] = [
        [0x013b, 2, concat([enc.encode(f.credit.trim()), new Uint8Array([0])])],
        // JPEG EXIF requires YCbCrPositioning (1 = centered, the default) in IFD0.
        ...(jpeg ? [[0x0213, 3, new Uint8Array([0, 1])] as [number, number, Uint8Array]] : []),
        [0x8298, 2, concat([enc.encode(noticeLine(f.credit, f.year)), new Uint8Array([0])])],
    ];
    const ifdLen = 2 + tags.length * 12 + 4;
    let dataAt = 8 + ifdLen;
    const head = new Uint8Array(8 + ifdLen);
    const dv = new DataView(head.buffer);
    head.set(ascii('MM\0*'), 0); dv.setUint32(4, 8);
    dv.setUint16(8, tags.length);
    const values: Uint8Array[] = [];
    tags.forEach(([tag, type, v], i) => {
        const e = 10 + i * 12;
        dv.setUint16(e, tag); dv.setUint16(e + 2, type); dv.setUint32(e + 4, type === 3 ? v.length / 2 : v.length);
        if (v.length <= 4) head.set(v, e + 8);
        else {
            dv.setUint32(e + 8, dataAt);
            const padded = v.length % 2 ? concat([v, new Uint8Array([0])]) : v;
            values.push(padded); dataAt += padded.length;
        }
    });
    dv.setUint32(10 + tags.length * 12, 0);
    return concat([head, ...values]);
}

/** Does an existing TIFF/EXIF block hold an Artist or Copyright tag? (IFD0 only — where they live.) */
function exifHasRights(tiff: Uint8Array): boolean {
    if (tiff.length < 8) return false;
    const le = tiff[0] === 0x49;
    if (!le && tiff[0] !== 0x4d) return false;
    const dv = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
    const ifd = dv.getUint32(4, le);
    if (ifd + 2 > tiff.length) return false;
    const n = dv.getUint16(ifd, le);
    for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12;
        if (e + 12 > tiff.length) break;
        const tag = dv.getUint16(e, le);
        if (tag === 0x8298) {
            // An empty Copyright (count ≤ 1 or blank) is no notice.
            const count = dv.getUint32(e + 4, le);
            const at = count <= 4 ? e + 8 : dv.getUint32(e + 8, le);
            const s = latin1(tiff.subarray(at, Math.min(tiff.length, at + count))).replace(/[\0\s]/g, '');
            if (s) return true;
        }
    }
    return false;
}

/* ───────────────────────────── PNG ───────────────────────────── */

const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
})();
function crc32(b: Uint8Array): number {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Uint8Array): Uint8Array {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length);
    out.set(ascii(type), 4); out.set(data, 8);
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
}
const iTXt = (keyword: string, text: string) =>
    pngChunk('iTXt', concat([ascii(keyword), new Uint8Array([0, 0, 0, 0, 0]), enc.encode(text)]));

function pngNotice(b: Uint8Array, f: NoticeFacts): NoticeResult {
    const chunks: { type: string; start: number; end: number; data: Uint8Array }[] = [];
    let i = 8; let sawEnd = false;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    while (i + 12 <= b.length) {
        const len = dv.getUint32(i);
        const type = latin1(b.subarray(i + 4, i + 8));
        const end = i + 12 + len;
        if (end > b.length) throw new NoticeError('broken', 'The picture file is cut short (PNG chunk runs past the end)');
        chunks.push({ type, start: i, end, data: b.subarray(i + 8, i + 8 + len) });
        i = end;
        if (type === 'IEND') { sawEnd = true; break; }
    }
    if (!sawEnd || chunks[0]?.type !== 'IHDR') throw new NoticeError('broken', 'The picture file is not a complete PNG');

    // Text chunks: keyword\0…; iTXt/zTXt keep the keyword the same way.
    const keyword = (d: Uint8Array) => { const z = d.indexOf(0); return latin1(d.subarray(0, z < 0 ? d.length : z)); };
    const textOf = (c: { type: string; data: Uint8Array }) => {
        const z = c.data.indexOf(0);
        if (c.type === 'tEXt') return latin1(c.data.subarray(z + 1));
        if (c.type === 'iTXt') {
            // keyword\0 flag method lang\0 translated\0 text — compressed iTXt (flag 1) is opaque here.
            if (c.data[z + 1] !== 0) return '';
            let p = z + 3; p = c.data.indexOf(0, p) + 1; p = c.data.indexOf(0, p) + 1;
            return dec.decode(c.data.subarray(p));
        }
        return '';
    };
    const xmpChunk = chunks.find(c => c.type === 'iTXt' && keyword(c.data) === 'XML:com.adobe.xmp');
    const xmpState = xmpChunk ? judgeXmp(textOf(xmpChunk), 'PNG') : null;
    const isOurs = xmpState === 'ours';
    for (const c of chunks) {
        if (!['tEXt', 'iTXt', 'zTXt'].includes(c.type)) continue;
        if (keyword(c.data) === 'Copyright' && !isOurs) {
            throw new NoticeError('conflict', "This file already carries a rights notice (PNG Copyright text) — it wasn't made here, so we don't put your credit on it");
        }
    }
    const drop = (c: { type: string; data: Uint8Array }) =>
        ['tEXt', 'iTXt', 'zTXt'].includes(c.type) && (
            keyword(c.data) === 'XML:com.adobe.xmp' ||
            (isOurs && (keyword(c.data) === 'Copyright' || keyword(c.data) === 'Author')));
    const ours = [
        iTXt('XML:com.adobe.xmp', noticeXmp(f)),
        iTXt('Author', f.credit.trim()),
        iTXt('Copyright', noticeLine(f.credit, f.year)),
    ];
    const parts: Uint8Array[] = [b.subarray(0, 8), b.subarray(chunks[0].start, chunks[0].end), ...ours];
    for (const c of chunks.slice(1)) if (!drop(c)) parts.push(b.subarray(c.start, c.end));
    return { bytes: concat(parts), format: 'png', wrote: ['xmp', 'png-text'], hadContentCredentials: chunks.some(c => c.type === 'caBX') };
}

/* ───────────────────────────── JPEG ───────────────────────────── */

const XMP_SIG = 'http://ns.adobe.com/xap/1.0/\0';

function jpegSegment(marker: number, payload: Uint8Array): Uint8Array {
    if (payload.length + 2 > 0xffff) throw new NoticeError('broken', 'The notice is too long for a JPEG info block');
    const out = new Uint8Array(4 + payload.length);
    out[0] = 0xff; out[1] = marker;
    new DataView(out.buffer).setUint16(2, payload.length + 2);
    out.set(payload, 4);
    return out;
}

function jpegNotice(b: Uint8Array, f: NoticeFacts): NoticeResult {
    // Walk the header segments up to the image data (SOS); everything from SOS on is copied untouched.
    const segs: { marker: number; start: number; end: number; payload: Uint8Array }[] = [];
    let i = 2;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let rest = -1;
    while (i + 4 <= b.length) {
        if (b[i] !== 0xff) throw new NoticeError('broken', 'The picture file is not a well-formed JPEG');
        const marker = b[i + 1];
        if (marker === 0xff) { i++; continue; }           // fill byte
        if (marker === 0xda || marker === 0xd9) { rest = i; break; }
        if (marker >= 0xd0 && marker <= 0xd7) { i += 2; continue; }
        const len = dv.getUint16(i + 2);
        const end = i + 2 + len;
        if (len < 2 || end > b.length) throw new NoticeError('broken', 'The picture file is cut short (JPEG block runs past the end)');
        segs.push({ marker, start: i, end, payload: b.subarray(i + 4, end) });
        i = end;
    }
    if (rest < 0) throw new NoticeError('broken', 'The picture file has no image data (JPEG)');

    const isExif = (s: typeof segs[number]) => s.marker === 0xe1 && startsWith(s.payload, 0, 'Exif\0\0');
    const isXmp = (s: typeof segs[number]) => s.marker === 0xe1 && startsWith(s.payload, 0, XMP_SIG);
    const xmpSeg = segs.find(isXmp);
    const isOurs = xmpSeg ? judgeXmp(dec.decode(xmpSeg.payload.subarray(XMP_SIG.length)), 'JPEG') === 'ours' : false;
    const exifSeg = segs.find(isExif);
    if (exifSeg && !isOurs && exifHasRights(exifSeg.payload.subarray(6))) {
        throw new NoticeError('conflict', "This file already carries a rights notice (EXIF Copyright) — it wasn't made here, so we don't put your credit on it");
    }
    const wrote = ['xmp'];
    const keepExif = exifSeg && !(isOurs && exifIsOurs(exifSeg.payload.subarray(6)));
    const newExif = keepExif ? null : jpegSegment(0xe1, concat([ascii('Exif\0\0'), exifTiff(f, true)]));
    if (newExif) wrote.push('exif');
    const newXmp = jpegSegment(0xe1, concat([ascii(XMP_SIG), enc.encode(noticeXmp(f))]));

    // Order: SOI, [APP0 JFIF], EXIF, XMP, the rest (APP1 EXIF must come first after SOI/JFIF to be read).
    const head: Uint8Array[] = [b.subarray(0, 2)];
    const others: Uint8Array[] = [];
    let jfif: Uint8Array | null = null;
    for (const s of segs) {
        if (isXmp(s)) continue;
        if (isExif(s)) { if (keepExif) others.unshift(b.subarray(s.start, s.end)); continue; }
        if (!jfif && s.marker === 0xe0 && others.length === 0) { jfif = b.subarray(s.start, s.end); continue; }
        others.push(b.subarray(s.start, s.end));
    }
    if (jfif) head.push(jfif);
    // A kept EXIF goes first, then our XMP; a new EXIF goes first.
    const parts = keepExif ? [...head, others.shift()!, newXmp, ...others] : [...head, newExif!, newXmp, ...others];
    parts.push(b.subarray(rest));
    const jumbf = segs.some(s => s.marker === 0xeb && indexOf(s.payload, 'jumb') >= 0);
    return { bytes: concat(parts), format: 'jpeg', wrote, hadContentCredentials: jumbf };
}

/** Our own earlier EXIF (re-export): only an Artist + Copyright IFD written by exifTiff. Replace it. */
function exifIsOurs(tiff: Uint8Array): boolean {
    if (!startsWith(tiff, 0, 'MM\0*')) return false;
    const dv = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
    const ifd = dv.getUint32(4);
    if (ifd + 2 > tiff.length) return false;
    const n = dv.getUint16(ifd);
    const tags: number[] = [];
    for (let k = 0; k < n; k++) tags.push(dv.getUint16(ifd + 2 + k * 12));
    const ours = tags.join(',');
    return ours === '315,33432' || ours === '315,531,33432'; // Artist, [YCbCrPositioning], Copyright
}

/* ───────────────────────────── WebP ───────────────────────────── */

function riffChunk(type: string, data: Uint8Array): Uint8Array {
    const pad = data.length % 2;
    const out = new Uint8Array(8 + data.length + pad);
    out.set(ascii(type), 0);
    new DataView(out.buffer).setUint32(4, data.length, true);
    out.set(data, 8);
    return out;
}

function webpNotice(b: Uint8Array, f: NoticeFacts): NoticeResult {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const riffEnd = 8 + dv.getUint32(4, true);
    if (riffEnd > b.length) throw new NoticeError('broken', 'The picture file is cut short (WebP)');
    const chunks: { type: string; start: number; end: number; data: Uint8Array }[] = [];
    let i = 12;
    while (i + 8 <= riffEnd) {
        const type = latin1(b.subarray(i, i + 4));
        const len = dv.getUint32(i + 4, true);
        const end = i + 8 + len + (len % 2);
        if (i + 8 + len > riffEnd) throw new NoticeError('broken', 'The picture file is cut short (WebP chunk runs past the end)');
        chunks.push({ type, start: i, end: Math.min(end, riffEnd), data: b.subarray(i + 8, i + 8 + len) });
        i = end;
    }
    if (!chunks.length) throw new NoticeError('broken', 'The picture file has no image data (WebP)');

    const xmpC = chunks.find(c => c.type === 'XMP ');
    const isOurs = xmpC ? judgeXmp(dec.decode(xmpC.data), 'WebP') === 'ours' : false;
    const exifC = chunks.find(c => c.type === 'EXIF');
    if (exifC) {
        const tiff = startsWith(exifC.data, 0, 'Exif\0\0') ? exifC.data.subarray(6) : exifC.data;
        if (!isOurs && exifHasRights(tiff)) {
            throw new NoticeError('conflict', "This file already carries a rights notice (EXIF Copyright) — it wasn't made here, so we don't put your credit on it");
        }
    }
    const keepExif = !!exifC && !(isOurs && exifIsOurs(startsWith(exifC.data, 0, 'Exif\0\0') ? exifC.data.subarray(6) : exifC.data));

    let vp8x: Uint8Array;
    const first = chunks[0];
    if (first.type === 'VP8X') {
        vp8x = new Uint8Array(first.data);
    } else {
        // Simple file: build the extended header from the bitstream's own size.
        let w: number, h: number, alpha = false;
        if (first.type === 'VP8 ') {
            const d = first.data;
            if (d.length < 10 || d[3] !== 0x9d || d[4] !== 0x01 || d[5] !== 0x2a) throw new NoticeError('broken', 'The picture file is not a valid WebP (VP8 header)');
            w = (d[6] | (d[7] << 8)) & 0x3fff; h = (d[8] | (d[9] << 8)) & 0x3fff;
        } else if (first.type === 'VP8L') {
            const d = first.data;
            if (d.length < 5 || d[0] !== 0x2f) throw new NoticeError('broken', 'The picture file is not a valid WebP (VP8L header)');
            const bits = d[1] | (d[2] << 8) | (d[3] << 16) | (d[4] << 24);
            w = (bits & 0x3fff) + 1; h = ((bits >>> 14) & 0x3fff) + 1; alpha = ((bits >>> 28) & 1) === 1;
        } else {
            throw new NoticeError('broken', `The picture file is not a WebP we can read (first chunk ${first.type})`);
        }
        vp8x = new Uint8Array(10);
        if (alpha) vp8x[0] |= 0x10;
        const W = w - 1, H = h - 1;
        vp8x[4] = W & 0xff; vp8x[5] = (W >> 8) & 0xff; vp8x[6] = (W >> 16) & 0xff;
        vp8x[7] = H & 0xff; vp8x[8] = (H >> 8) & 0xff; vp8x[9] = (H >> 16) & 0xff;
    }
    vp8x[0] |= 0x08 | 0x04; // EXIF + XMP present

    const body: Uint8Array[] = [riffChunk('VP8X', vp8x)];
    for (const c of chunks) {
        if (c.type === 'VP8X' || c.type === 'XMP ') continue;
        if (c.type === 'EXIF') continue; // kept one is re-added below, after the image data (spec order)
        body.push(b.subarray(c.start, c.end));
    }
    const wrote = ['xmp'];
    if (keepExif) body.push(b.subarray(exifC!.start, exifC!.end));
    else { body.push(riffChunk('EXIF', exifTiff(f))); wrote.push('exif'); }
    body.push(riffChunk('XMP ', enc.encode(noticeXmp(f))));

    const payload = concat(body);
    const head = new Uint8Array(12);
    head.set(ascii('RIFF'), 0); new DataView(head.buffer).setUint32(4, 4 + payload.length, true); head.set(ascii('WEBP'), 8);
    return { bytes: concat([head, payload]), format: 'webp', wrote, hadContentCredentials: chunks.some(c => c.type === 'C2PA') };
}

/* ───────────────────────────── MP4 / MOV ───────────────────────────── */

const XMP_UUID = Uint8Array.from([0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8, 0x9c, 0x71, 0x99, 0x94, 0x91, 0xe3, 0xaf, 0xac]);
const C2PA_UUID = Uint8Array.from([0xd8, 0xfe, 0xc3, 0xd6, 0x1b, 0x0e, 0x48, 0x3c, 0x92, 0x97, 0x58, 0x28, 0x87, 0x7e, 0xc4, 0x81]);
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, k) => x === b[k]);

interface Box { type: string; start: number; end: number; headLen: number; toEnd: boolean }

function readBoxes(b: Uint8Array, from: number, to: number, what: string): Box[] {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const out: Box[] = [];
    let i = from;
    while (i < to) {
        if (i + 8 > to) throw new NoticeError('broken', `The video file is cut short (${what})`);
        let size = dv.getUint32(i);
        const type = latin1(b.subarray(i + 4, i + 8));
        let headLen = 8;
        let toEnd = false;
        if (size === 1) {
            if (i + 16 > to) throw new NoticeError('broken', `The video file is cut short (${what})`);
            size = dv.getUint32(i + 8) * 2 ** 32 + dv.getUint32(i + 12); headLen = 16;
        } else if (size === 0) { size = to - i; toEnd = true; }
        if (size < headLen || i + size > to) throw new NoticeError('broken', `The video file is cut short (${type} box in ${what})`);
        out.push({ type, start: i, end: i + size, headLen, toEnd });
        i += size;
    }
    return out;
}

function box(type: string, ...children: Uint8Array[]): Uint8Array {
    const body = concat(children);
    const out = new Uint8Array(8 + body.length);
    new DataView(out.buffer).setUint32(0, out.length);
    out.set(ascii(type), 4); out.set(body, 8);
    return out;
}
/** iTunes-style metadata item: <key> → data(type 1 = UTF-8, locale 0, text). '©' is byte 0xA9 in the key. */
function ilstItem(key: string, text: string): Uint8Array {
    return box(key, box('data', new Uint8Array([0, 0, 0, 1, 0, 0, 0, 0]), enc.encode(text)));
}

const OUR_KEYS = ['\u00a9ART', 'cprt', '\u00a9cmt', '\u00a9nam'];
const SOMEONES_NOTICE = "This file already carries a rights notice (video copyright tag) — it wasn't made here, so we don't put your credit on it";

function mp4Notice(b: Uint8Array, f: NoticeFacts, format: 'mp4' | 'mov'): NoticeResult {
    const top = readBoxes(b, 0, b.length, 'file');
    if (top.some(t => t.type === 'moof')) throw new NoticeError('unsupported', "Fragmented (streaming) MP4 files can't carry the notice yet");
    const moovs = top.filter(t => t.type === 'moov');
    if (moovs.length !== 1) throw new NoticeError('broken', 'The video file has no movie header (moov)');
    const moov = moovs[0];
    if (moov.headLen !== 8) throw new NoticeError('unsupported', 'The video header is too large to edit');

    const uuidOf = (t: Box) => b.subarray(t.start + t.headLen, t.start + t.headLen + 16);
    const isXmpBox = (t: Box) => t.type === 'uuid' && sameBytes(uuidOf(t), XMP_UUID);
    let isOurs = false;
    for (const x of top.filter(isXmpBox)) if (judgeXmp(dec.decode(b.subarray(x.start + x.headLen + 16, x.end)), 'video') === 'ours') isOurs = true;
    const hadCC = top.some(t => t.type === 'uuid' && sameBytes(uuidOf(t), C2PA_UUID));

    const items = [
        ilstItem('\u00a9ART', f.credit.trim()),
        ilstItem('cprt', noticeLine(f.credit, f.year)),
        ilstItem('\u00a9cmt', `Made with ${APP_NAME} · Proof: ${f.proofUrl ?? VERIFY_URL}`),
        ...(f.title?.trim() ? [ilstItem('\u00a9nam', f.title.trim())] : []),
    ];
    const newIlst = (old: Box | null): Uint8Array => {
        const kept: Uint8Array[] = [];
        if (old) for (const it of readBoxes(b, old.start + old.headLen, old.end, 'ilst')) {
            if (it.type === 'cprt' && !isOurs) throw new NoticeError('conflict', SOMEONES_NOTICE);
            if (OUR_KEYS.includes(it.type)) continue;
            kept.push(b.subarray(it.start, it.end));
        }
        return box('ilst', ...kept, ...items);
    };
    const hdlr = box('hdlr', new Uint8Array(8), ascii('mdir'), ascii('appl'), new Uint8Array(9));
    const newMeta = (old: Box | null): Uint8Array => {
        if (!old) return box('meta', new Uint8Array(4), hdlr, newIlst(null));
        // ISO meta is a full box (4 bytes version/flags first); Apple's QuickTime meta is not.
        const qt = startsWith(b, old.start + old.headLen + 4, 'hdlr');
        const kidsAt = old.start + old.headLen + (qt ? 0 : 4);
        const inner = readBoxes(b, kidsAt, old.end, 'meta');
        const parts = inner.map(x => x.type === 'ilst' ? newIlst(x) : b.subarray(x.start, x.end));
        if (!inner.some(x => x.type === 'hdlr')) parts.unshift(hdlr);
        if (!inner.some(x => x.type === 'ilst')) parts.push(newIlst(null));
        return qt ? box('meta', ...parts) : box('meta', b.subarray(old.start + old.headLen, kidsAt), ...parts);
    };
    const newUdta = (old: Box | null): Uint8Array => {
        if (!old) return box('udta', newMeta(null));
        const inner = readBoxes(b, old.start + old.headLen, old.end, 'udta');
        // QuickTime-style ©cpy text directly in udta: someone's notice unless ours (we never write it).
        if (!isOurs && inner.some(x => x.type === '\u00a9cpy')) throw new NoticeError('conflict', SOMEONES_NOTICE);
        const parts = inner.filter(x => x.type !== '\u00a9cpy').map(x => x.type === 'meta' ? newMeta(x) : b.subarray(x.start, x.end));
        if (!inner.some(x => x.type === 'meta')) parts.push(newMeta(null));
        return box('udta', ...parts);
    };
    const kids = readBoxes(b, moov.start + 8, moov.end, 'moov');
    const moovParts = kids.map(k => k.type === 'udta' ? newUdta(k) : b.subarray(k.start, k.end));
    if (!kids.some(k => k.type === 'udta')) moovParts.push(newUdta(null));
    const newMoov = box('moov', ...moovParts);

    // New layout: old XMP boxes dropped, moov rebuilt, our XMP at the very end. Every other top box is copied
    // byte for byte, so a media offset moves exactly as far as the top box that holds it.
    const out: Uint8Array[] = [];
    const moved: { start: number; end: number; shift: number }[] = [];
    let at = 0;
    for (const t of top) {
        if (isXmpBox(t)) continue;
        if (t === moov) { out.push(newMoov); at += newMoov.length; continue; }
        let bytes = b.subarray(t.start, t.end);
        if (t.toEnd) {
            // "Runs to the end of the file" would swallow what we append: write its real size.
            if (t.headLen !== 8 || bytes.length > 0xffffffff) throw new NoticeError('unsupported', 'The video file is too large to edit');
            bytes = new Uint8Array(bytes);
            new DataView(bytes.buffer).setUint32(0, bytes.length);
        }
        moved.push({ start: t.start, end: t.end, shift: at - t.start });
        out.push(bytes); at += bytes.length;
    }
    shiftChunkOffsets(newMoov, moved);
    out.push(box('uuid', XMP_UUID, enc.encode(noticeXmp(f))));
    return { bytes: concat(out), format, wrote: ['mp4-ilst', 'xmp'], hadContentCredentials: hadCC };
}

/** In the rebuilt moov: move every stco/co64 chunk offset by the shift of the top-level box that holds it. An offset
 *  that lands in no copied box (e.g. inside a dropped one) means the file isn't what it says → refuse. */
function shiftChunkOffsets(moov: Uint8Array, moved: { start: number; end: number; shift: number }[]): void {
    const dv = new DataView(moov.buffer, moov.byteOffset, moov.byteLength);
    const shiftOf = (v: number) => {
        const m = moved.find(x => v >= x.start && v < x.end);
        if (!m) throw new NoticeError('broken', 'The video file points at picture data that is not there');
        return m.shift;
    };
    const walk = (from: number, to: number) => {
        for (const bx of readBoxes(moov, from, to, 'moov')) {
            const body = bx.start + bx.headLen;
            if (['trak', 'mdia', 'minf', 'stbl'].includes(bx.type)) walk(body, bx.end);
            else if (bx.type === 'stco') {
                const n = dv.getUint32(body + 4);
                if (body + 8 + n * 4 > bx.end) throw new NoticeError('broken', 'The video file has a broken chunk table');
                for (let k = 0; k < n; k++) {
                    const p = body + 8 + k * 4;
                    const v = dv.getUint32(p); const nv = v + shiftOf(v);
                    if (nv > 0xffffffff) throw new NoticeError('unsupported', 'The video file is too large to edit (32-bit offsets)');
                    dv.setUint32(p, nv);
                }
            } else if (bx.type === 'co64') {
                const n = dv.getUint32(body + 4);
                if (body + 8 + n * 8 > bx.end) throw new NoticeError('broken', 'The video file has a broken chunk table');
                for (let k = 0; k < n; k++) {
                    const p = body + 8 + k * 8;
                    const v = dv.getUint32(p) * 2 ** 32 + dv.getUint32(p + 4); const nv = v + shiftOf(v);
                    dv.setUint32(p, Math.floor(nv / 2 ** 32)); dv.setUint32(p + 4, nv >>> 0);
                }
            }
        }
    };
    walk(8, moov.length);
}

/* ───────────────────────────── the door ───────────────────────────── */

/** Write the creator's notice into the file. Throws NoticeError (with the real reason) — never returns a half file. */
export function addNotice(bytes: Uint8Array, facts: NoticeFacts): NoticeResult {
    const problem = creditProblem(facts.credit ?? '');
    if (problem) throw new NoticeError('bad-credit', `Your credit can't go on the file: ${problem}`);
    if (!Number.isInteger(facts.year) || facts.year < 1900 || facts.year > 9999) throw new NoticeError('bad-credit', 'The year on the notice is not a real year');
    const format = sniffNoticeFormat(bytes);
    if (format === 'png') return pngNotice(bytes, facts);
    if (format === 'jpeg') return jpegNotice(bytes, facts);
    if (format === 'webp') return webpNotice(bytes, facts);
    if (format === 'mp4' || format === 'mov') return mp4Notice(bytes, facts, format);
    throw new NoticeError('unsupported', "This kind of file can't carry the notice yet");
}

