/* ═══════════════════════════════════════════════════════════════
   bin-file-facts — what a Bin file REALLY is, read from its own bytes (owner 2026-12-08: "in the bin we need a way
   to know it"; Axon: Upscale results — real MP4s — were filed as stills because the kind came from the key prefix).

   `fileKindOf(head, mime)` = the kind at filing time (putMediaToBin, cheap: 64 bytes).
   `readFileFacts(blob)` = size, length, frame rate, sound, file type — once per file, saved on the BinAsset by
   `fillBinFacts(asset)` so the tile, Get Info, the viewer and the AD read the same facts. Unknown stays unset —
   never a guess. Reuses the app's own readers: file-kind (magic bytes / container) + dfr-engine `mp4Facts` (MP4 boxes).
   ═══════════════════════════════════════════════════════════════ */
import { kindFromBytes, containerExtFromBytes } from './file-kind';
import { mp4Facts } from './dfr-engine';
import type { BinAsset, BinFileFacts } from './schema';

export type BinFileKind = NonNullable<BinAsset['fileKind']>;

/** The kind the BYTES say, else the MIME type. null = neither says (a zip, a doc…). */
export function fileKindOf(head: Uint8Array, mime: string): BinFileKind | null {
    const m = (mime || '').toLowerCase();
    const k = kindFromBytes(head) ?? (m.startsWith('video/') ? 'video' : m.startsWith('audio/') ? 'audio' : m.startsWith('image/') ? 'image' : null);
    return k === 'image' ? 'still' : k === 'video' || k === 'audio' ? k : null;
}

/** A video sample entry's four letters → its plain name (Apple's / the ISO names). Unknown = no codec word. */
const CODEC_WORDS: Record<string, string> = {
    avc1: 'H.264', avc3: 'H.264', hvc1: 'H.265', hev1: 'H.265', av01: 'AV1', vp09: 'VP9',
    apch: 'ProRes 422 HQ', apcn: 'ProRes 422', apcs: 'ProRes 422 LT', apco: 'ProRes 422 Proxy', ap4h: 'ProRes 4444', ap4x: 'ProRes 4444 XQ',
};

/** "MP4 · H.264", "ProRes 422 HQ", "WebM with alpha", "PNG" — the file type in plain words. Pure. */
export function fileTypeWords(ext: string | null, codec?: string, alpha?: boolean): string | undefined {
    const c = codec ? CODEC_WORDS[codec] ?? (/^V_/.test(codec) ? codec.slice(2) : undefined) : undefined;
    if (c?.startsWith('ProRes')) return c;
    if (ext === 'webm' && alpha) return 'WebM with alpha';
    const e = ext ? (ext === 'jpg' ? 'JPEG' : ext === 'mov' ? 'QuickTime' : ext.toUpperCase()) : undefined;
    return e && c ? `${e} · ${c}` : e;
}

/** WebM header facts by its element ids/strings (EBML): AlphaMode = 1 (0x53C0 0x81 0x01), the video CodecID, a sound track. */
export function webmHeadFacts(b: Uint8Array): { alpha: boolean; codec?: string; sound: boolean } {
    let alpha = false;
    for (let i = 0; i + 3 < b.length; i++) if (b[i] === 0x53 && b[i + 1] === 0xc0 && b[i + 2] === 0x81 && b[i + 3] === 0x01) { alpha = true; break; }
    const text = String.fromCharCode(...b.subarray(0, Math.min(b.length, 65536)));
    return { alpha, codec: /V_(VP8|VP9|AV1)/.exec(text)?.[0], sound: /A_(OPUS|VORBIS|AAC|PCM|MPEG)/.test(text) };
}

/** The `moov` box of an MP4/MOV (it may sit at the END of the file) — read by walking the top-level box headers,
 *  never the whole file into memory. null = none found. */
async function readMoov(blob: Blob): Promise<Uint8Array | null> {
    for (let at = 0; at + 8 <= blob.size;) {
        const h = new DataView(await blob.slice(at, at + 16).arrayBuffer());
        let size = h.getUint32(0);
        const type = String.fromCharCode(h.getUint8(4), h.getUint8(5), h.getUint8(6), h.getUint8(7));
        if (size === 1) size = Number(h.getBigUint64(8)); else if (size === 0) size = blob.size - at;
        if (size < 8) return null;
        if (type === 'moov') return new Uint8Array(await blob.slice(at, at + size).arrayBuffer());
        at += size;
    }
    return null;
}

/** Width / height / length the browser reads from the file's header (no decode of frames). Browser only. */
async function elementFacts(blob: Blob, kind: 'video' | 'audio'): Promise<{ width?: number; height?: number; seconds?: number }> {
    if (typeof document === 'undefined') return {};
    const el = document.createElement(kind);
    const url = URL.createObjectURL(blob);
    try {
        el.preload = 'metadata';
        el.src = url;
        await new Promise<void>((ok) => { el.onloadedmetadata = () => ok(); el.onerror = () => ok(); setTimeout(ok, 8000); });
        const v = el as HTMLVideoElement;
        return { width: v.videoWidth || undefined, height: v.videoHeight || undefined, seconds: Number.isFinite(el.duration) && el.duration > 0 ? el.duration : undefined };
    } finally {
        el.removeAttribute('src');
        URL.revokeObjectURL(url);
    }
}

export interface ReadFacts { kind: BinFileKind | null; width?: number; height?: number; facts: BinFileFacts }

/** Read a file's facts from its own bytes. Every unknown stays unset. */
export async function readFileFacts(blob: Blob): Promise<ReadFacts> {
    const head = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
    const kind = fileKindOf(head, blob.type);
    const ext = containerExtFromBytes(head);
    const facts: BinFileFacts = { checked: true, bytes: blob.size };
    const set = (f: Partial<BinFileFacts>) => { for (const [k, v] of Object.entries(f)) if (v !== undefined) (facts as unknown as Record<string, unknown>)[k] = v; };
    let width: number | undefined, height: number | undefined;
    if (ext === 'mp4' || ext === 'mov') {
        const moov = await readMoov(blob).catch(() => null);
        const f = moov ? mp4Facts(moov) : null;
        if (f) {
            width = f.width; height = f.height;
            set({ seconds: f.seconds, fps: f.fps > 0 ? f.fps : undefined, sound: f.sound, fileType: fileTypeWords(ext, f.codec) });
        }
    } else if (ext === 'webm' || ext === 'mkv') {
        const w = webmHeadFacts(new Uint8Array(await blob.slice(0, 65536).arrayBuffer()));
        set({ sound: w.sound, fileType: fileTypeWords(ext, w.codec, w.alpha) });
    }
    if (!facts.fileType) set({ fileType: fileTypeWords(ext) });
    if (kind === 'still' && typeof createImageBitmap === 'function') {
        const bmp = await createImageBitmap(blob).catch(() => null);
        if (bmp) { width = bmp.width; height = bmp.height; bmp.close(); }
    } else if ((kind === 'video' && !width) || ((kind === 'video' || kind === 'audio') && facts.seconds === undefined)) {
        const e = await elementFacts(blob, kind);
        width ??= e.width; height ??= e.height;
        set({ seconds: e.seconds });
    }
    return { kind, width, height, facts };
}

/* One read per file, one at a time (a Bin opening asks for many). ponytail: serial queue — raise to 2 if a big Bin fills slowly. */
const asked = new Set<string>();
let queue: Promise<void> = Promise.resolve();
/** One file's read (vault + bytes) may take this long. A vault read with no answer (a cloud download that never
 *  returns) used to hold the serial queue forever — every other tile stayed "size unknown", with no word said. */
export const BIN_FACTS_TIMEOUT_MS = 30_000;

/** Read a Bin file's facts ONCE and save them on its BinAsset (kind, real W×H, facts). Missing file / no answer in
 *  time = said in the console and marked checked (the tile then says so), never retried in a loop. */
export function fillBinFacts(asset: BinAsset): Promise<void> {
    if (asset.facts?.checked || asked.has(asset.id)) return queue;
    asked.add(asset.id);
    const name = asset.label ?? asset.id;
    queue = queue.then(async () => {
        const { useProjectStore } = await import('@/stores/project-store');
        const save = (patch: Partial<BinAsset>) => useProjectStore.getState().updateBinAsset(asset.id, patch);
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<'late'>((ok) => { timer = setTimeout(() => ok('late'), BIN_FACTS_TIMEOUT_MS); });
        const read = (async () => {
            const { getMedia } = await import('./media-store');
            const blob = await getMedia(asset.mediaKey).catch(() => null);
            if (!blob) return { blob: null, r: null };
            const r = await readFileFacts(blob).catch((e) => { console.warn('[bin] could not read the file facts of', asset.id, e); return null; });
            return { blob, r };
        })();
        const got = await Promise.race([read, late]).finally(() => clearTimeout(timer));
        if (got === 'late') {
            console.warn(`[bin] "${name}": couldn't read its file in ${BIN_FACTS_TIMEOUT_MS / 1000} s (the vault never answered) — size unknown.`);
            save({ facts: { checked: true, unread: true } });
            return;
        }
        if (!got.blob) {
            console.warn(`[bin] "${name}": its file is not in the media vault — size unknown.`);
            save({ facts: { checked: true } });
            return;
        }
        if (!got.r) { save({ facts: { checked: true, bytes: got.blob.size } }); return; }
        const r = got.r;
        save({
            facts: r.facts,
            ...(r.kind ? { fileKind: r.kind } : {}),
            ...(r.width && r.height ? { width: r.width, height: r.height } : {}),
        });
    }).catch((e) => { console.warn(`[bin] could not save the file facts of "${name}":`, e); });
    return queue;
}
