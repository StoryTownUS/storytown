/**
 * What KIND of file is this? — read from the file's first bytes (magic numbers) + its MIME type.
 *
 * Never guessed from text: a PNG read as text looks like "a long document" (AD-T5, live 2026-11-05:
 * the AD chat read storyi-logo.png as a script). Bytes win; the MIME type is second; the file NAME is
 * used only for plain-text formats, which have no magic number (fountain, fdx, txt, md, xml).
 *
 * Pure: no DOM, no store. `readFileHead(file)` is the one tiny reader (first 16 bytes).
 */

export type FileKind = 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'timeline' | 'unknown';

/** How many bytes `sniffFileKind` needs. */
export const FILE_HEAD_BYTES = 16;

const ascii = (b: Uint8Array, from: number, s: string): boolean => {
    if (b.length < from + s.length) return false;
    for (let i = 0; i < s.length; i++) if (b[from + i] !== s.charCodeAt(i)) return false;
    return true;
};

/** The kind the BYTES say, or null when the head has no known signature. */
export function kindFromBytes(b: Uint8Array): Exclude<FileKind, 'text' | 'timeline' | 'unknown'> | null {
    if (b.length >= 4 && b[0] === 0x89 && ascii(b, 1, 'PNG')) return 'image';
    if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image'; // JPEG
    if (ascii(b, 0, 'GIF87a') || ascii(b, 0, 'GIF89a')) return 'image';
    if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) return 'image';
    if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WAVE')) return 'audio';
    if (ascii(b, 0, '%PDF')) return 'pdf';
    if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video'; // WEBM / MKV
    if (ascii(b, 4, 'ftyp')) {
        // ISO media: the brand says audio (M4A) vs picture (HEIC/AVIF) vs video (mp4, mov, 3gp…).
        const brand = String.fromCharCode(...b.slice(8, 12));
        if (/^M4A |^M4B /.test(brand)) return 'audio';
        if (/^(heic|heix|mif1|msf1|avif|avis)/.test(brand)) return 'image';
        return 'video';
    }
    if (ascii(b, 0, 'ID3')) return 'audio'; // MP3 with a tag
    if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'audio'; // MP3/AAC frame sync (after JPEG)
    if (ascii(b, 0, 'OggS') || ascii(b, 0, 'fLaC')) return 'audio';
    return null;
}

/** rehearsal 4 (S01_1J_V_CUTOUT.mp4 was really a WebM — Premiere refused it): the file extension the CONTAINER in these
 *  bytes needs, or null when unknown. Give it the first 64 bytes. EBML docType "webm" → webm, else mkv; ISO brand
 *  "qt  " → mov; M4A → m4a; other ISO → mp4. */
export function containerExtFromBytes(b: Uint8Array): string | null {
    if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
        const head = String.fromCharCode(...b.slice(0, 64));
        return head.includes('webm') ? 'webm' : 'mkv';
    }
    if (ascii(b, 4, 'ftyp')) return ascii(b, 8, 'qt  ') ? 'mov' : /^M4[AB] /.test(String.fromCharCode(...b.slice(8, 12))) ? 'm4a' : 'mp4';
    if (b.length >= 4 && b[0] === 0x89 && ascii(b, 1, 'PNG')) return 'png';
    if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
    if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) return 'webp';
    if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WAVE')) return 'wav';
    if (ascii(b, 0, 'ID3')) return 'mp3';
    if (ascii(b, 0, 'OggS')) return 'ogg';
    if (ascii(b, 0, 'fLaC')) return 'flac';
    return null;
}

const TEXT_EXT = /\.(fountain|spmd|fdx|txt|md|markdown)$/i;
const TIMELINE_EXT = /\.(xml|fcpxml|aaf)$/i;

/**
 * The file's kind from its first bytes + MIME type + (for text formats only) its name.
 * Order: magic bytes → timeline/text by name → MIME → unknown. A file whose name says .txt but whose
 * bytes say PNG is a PNG.
 */
export function sniffFileKind(bytes: Uint8Array, mime: string, name: string): FileKind {
    const byBytes = kindFromBytes(bytes);
    if (byBytes) return byBytes;
    const n = (name || '').toLowerCase();
    if (TIMELINE_EXT.test(n)) return 'timeline';
    if (TEXT_EXT.test(n)) return 'text';
    const m = (mime || '').toLowerCase();
    if (m === 'application/pdf') return 'pdf';
    if (m.startsWith('text/')) return 'text';
    // A media MIME with bytes we could not place (a rare codec) — trust the browser's type.
    if (m.startsWith('image/')) return 'image';
    if (m.startsWith('video/')) return 'video';
    if (m.startsWith('audio/')) return 'audio';
    return 'unknown';
}

/** The plain name of a file's type for a loud "can't read" line: "DOCX", "ZIP", or "these". */
export function fileTypeWord(name: string, mime: string): string {
    const ext = /\.([a-z0-9]{1,8})$/i.exec(name || '')?.[1];
    if (ext) return ext.toUpperCase();
    const sub = (mime || '').split('/')[1];
    return sub ? sub.toUpperCase() : 'these';
}

/** The loud line for a file the app has no reader for (AD-T5). */
export function cantReadLine(name: string, mime: string): string {
    return `I can't read ${fileTypeWord(name, mime)} files yet.`;
}

/** The first bytes of a file (Blob), for `sniffFileKind`. */
export async function readFileHead(file: Blob, n = FILE_HEAD_BYTES): Promise<Uint8Array> {
    return new Uint8Array(await file.slice(0, n).arrayBuffer());
}
