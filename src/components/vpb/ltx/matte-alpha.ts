/* ═══════════════════════════════════════════════════════════════
   matte-alpha.ts — matte-to-timeline (owner 2026-11-27): a Matte result as TWO see-through files.

   · preview = WebM VP9 with alpha — the one alpha format Chrome's <video> draws see-through (the monitor plays it)
   · master  = ProRes 4444 with alpha (yuva444p10le) — what Premiere / Resolve read (the edit package ships it)

   The engine's own file is kept as whichever of the two it already is; the other is made ONCE here with the app's
   own ffmpeg.wasm (`getProResFfmpeg`, prores-render.ts — the same CDN build) and filed in the Bin (putMediaToBin +
   MediaKey). A file with no see-through (mp4, H.265 …) is a LOUD refusal — never an opaque clip dressed as a cut-out.

   ffmpeg flags (copied from FFmpeg's own docs; @ffmpeg/core 0.12.6 — already credited in src/lib/credits.ts):
     · decode VP9 alpha: `-c:v libvpx-vp9` BEFORE `-i` — the native vp9 decoder drops the alpha plane
       https://ffmpeg.org/ffmpeg-codecs.html#libvpx  (and trac.ffmpeg.org/wiki/Encode/VP9)
     · ProRes 4444 + alpha: `-c:v prores_ks -profile:v 4 -pix_fmt yuva444p10le`
       https://ffmpeg.org/ffmpeg-codecs.html#ProRes
     · VP9 + alpha: `-c:v libvpx-vp9 -pix_fmt yuva420p` https://trac.ffmpeg.org/wiki/Encode/VP9
     · cutout-as-take (rehearsal 2 G6: "memory access out of bounds" — ffmpeg.wasm can't decode a ~52 MB ProRes 4444):
       an LTX Alpha Gen cut-out's playable copy is made from the SOURCE clip's RGB + LTX's grayscale `matte_video`
       (both small MP4s) with FFmpeg's `alphamerge` filter ("the second input's grayscale becomes the first's alpha")
       https://ffmpeg.org/ffmpeg-filters.html#alphamerge ; `scale2ref` sizes the matte to the clip
       https://ffmpeg.org/ffmpeg-filters.html#scale2ref . The ProRes is never decoded in the browser — it stays the master.
     · rehearsal 4 (2026-11-28): the playable copy is ENCODED as VP8 + alpha (`-c:v libvpx -pix_fmt yuva420p -auto-alt-ref 0`,
       https://ffmpeg.org/ffmpeg-codecs.html#libvpx ), not VP9: @ffmpeg/core 0.12.6's `libvpx-vp9` ENCODER throws
       "memory access out of bounds" on frame 1 of ANY input (proved on the real Leo clip 1536×672 3 MB + matte 0.17 MB, and
       on a 320 px clip with no alpha; heap only 66–344 MB). VP8 alpha: same inputs, 6.4 s, 115 MB heap. Chrome plays VP8
       alpha WebM see-through (same AlphaMode=1 track flag). VP9 DECODING (VEED / Bria files) is unaffected.
   ═══════════════════════════════════════════════════════════════ */
import { proresHasAlpha } from '@/lib/ltx-gpu-tools';

/** A WebM (EBML magic 1A 45 DF A3) whose video track says AlphaMode = 1 (Matroska element 0x53C0, size 1, value 1). */
export function webmHasAlpha(b: Uint8Array): boolean {
    if (!(b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3)) return false;
    const end = Math.min(b.length - 3, 1 << 20); // ponytail: the track header sits in the first MB of every file we make
    for (let i = 4; i < end; i++) if (b[i] === 0x53 && b[i + 1] === 0xc0 && b[i + 2] === 0x81 && b[i + 3] === 0x01) return true;
    return false;
}

export type SeeThroughKind = 'webm-alpha' | 'prores-alpha' | 'opaque';
export function seeThroughKind(b: Uint8Array): SeeThroughKind {
    return webmHasAlpha(b) ? 'webm-alpha' : proresHasAlpha(b) ? 'prores-alpha' : 'opaque';
}

export const NO_SEE_THROUGH = 'This matte file has no see-through picture (it is not WebM VP9 with alpha or ProRes 4444 with alpha), so it would cover the scene below with a solid background. Nothing was put on the timeline — pick "webm (VP9, alpha)" or "mov (ProRes, alpha)" in the card\'s Output and make it again.';

export interface SeeThroughFiles { previewKey: string; masterKey: string;
    /** G7: the pro file's size in bytes — over the cloud's per-file limit it stays on this computer (said on the card). */
    masterBytes?: number }
/** cutout-as-take: what an Alpha Gen cut-out was made from — the source clip + LTX's grayscale matte (both MediaKeys). */
export interface SeeThroughFrom { sourceKey?: string; matteKey?: string }
/** FFmpeg's alphamerge: input 0 = the clip (RGB), input 1 = the grayscale matte → WebM VP8 with alpha (never VP9 — see top). */
export const ALPHAMERGE_ARGS = ['-i', 'src.mp4', '-i', 'matte.mp4', '-filter_complex', '[1:v][0:v]scale2ref[m][v];[m]format=gray[a];[v][a]alphamerge,format=yuva420p[out]',
    '-map', '[out]', '-an', '-shortest', '-c:v', 'libvpx', '-pix_fmt', 'yuva420p', '-b:v', '4M', '-crf', '10', '-auto-alt-ref', '0', '-deadline', 'realtime', '-cpu-used', '8', 'out.webm'];
export interface SeeThroughDeps {
    read(key: string): Promise<Blob | null>;
    /** ffmpeg: input files + args (output is the last arg) → output bytes. */
    convert(inputs: Array<{ name: string; bytes: Uint8Array }>, args: string[], outName: string): Promise<Uint8Array>;
    save(blob: Blob, key: string, label: string): Promise<void>;
}

/** The two see-through files of a Matte result (preview plays, master exports). Throws plain words on anything wrong. */
export async function seeThroughFiles(mediaKey: string, deps: SeeThroughDeps = browserDeps, from: SeeThroughFrom = {}): Promise<SeeThroughFiles> {
    const blob = await deps.read(mediaKey);
    if (!blob?.size) throw new Error('The matte\'s file is not in the media vault — make it again.');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const kind = seeThroughKind(bytes);
    if (kind === 'opaque') throw new Error(NO_SEE_THROUGH);
    if (kind === 'webm-alpha') {
        const masterKey = `${mediaKey}:prores4444`;
        if (!(await deps.read(masterKey))?.size) {
            const out = await deps.convert([{ name: 'in.webm', bytes }], ['-c:v', 'libvpx-vp9', '-i', 'in.webm', '-an', '-c:v', 'prores_ks', '-profile:v', '4', '-pix_fmt', 'yuva444p10le', 'out.mov'], 'out.mov');
            if (!proresHasAlpha(out)) throw new Error('Making the ProRes 4444 copy of the matte lost its see-through (no alpha plane) — nothing was put on the timeline.');
            await deps.save(new Blob([out as BlobPart], { type: 'video/quicktime' }), masterKey, 'Matte — ProRes 4444 with alpha (for Premiere / Resolve)');
            return { previewKey: mediaKey, masterKey, masterBytes: out.length };
        }
        return { previewKey: mediaKey, masterKey, masterBytes: (await deps.read(masterKey))?.size };
    }
    const previewKey = `${mediaKey}:webm-alpha`;
    if (!(await deps.read(previewKey))?.size) {
        if (from.sourceKey && from.matteKey) {
            // LTX Alpha Gen: clip RGB + grayscale matte → VP9 alpha. Never the ProRes (G6).
            const [src, matte] = await Promise.all([deps.read(from.sourceKey), deps.read(from.matteKey)]);
            if (!src?.size) throw new Error('The clip this cut-out was made from is not in the media vault, so its playable copy cannot be made — nothing was put on the timeline.');
            if (!matte?.size) throw new Error('The cut-out\'s grayscale matte is not in the media vault, so its playable copy cannot be made — make it again.');
            const out = await deps.convert([{ name: 'src.mp4', bytes: new Uint8Array(await src.arrayBuffer()) }, { name: 'matte.mp4', bytes: new Uint8Array(await matte.arrayBuffer()) }], ALPHAMERGE_ARGS, 'out.webm');
            if (!webmHasAlpha(out)) throw new Error('Making the playable WebM copy of the cut-out lost its see-through (no alpha) — nothing was put on the timeline.');
            await deps.save(new Blob([out as BlobPart], { type: 'video/webm' }), previewKey, 'Matte — WebM VP9 with alpha (plays see-through)');
            return { previewKey, masterKey: mediaKey, masterBytes: bytes.length };
        }
        // merge-over (owner 2026-11-27): never decode a ProRes 4444 in ffmpeg.wasm (it runs out of memory) — say so.
        throw new Error(PRORES_NOT_IN_BROWSER);
    }
    return { previewKey, masterKey: mediaKey, masterBytes: bytes.length };
}

/** merge-over: the plain line for any path that would decode a ProRes 4444 in the browser. */
export const PRORES_NOT_IN_BROWSER = 'This is a ProRes 4444 pro file — the browser can\'t open it (it runs out of memory), so it is never decoded here. Use the cut-out\'s playable copy, or re-make the Matte so its source clip and grayscale matte are kept.';

/** FFmpeg's alphaextract: a WebM VP9 alpha cut-out → its grayscale matte as a small H.264 MP4 (white = keep).
 *  https://ffmpeg.org/ffmpeg-filters.html#alphaextract ; decode VP9 alpha with `-c:v libvpx-vp9` BEFORE `-i`. */
export const ALPHAEXTRACT_ARGS = ['-c:v', 'libvpx-vp9', '-i', 'in.webm', '-vf', 'alphaextract,format=yuv420p', '-an', '-c:v', 'libx264', '-crf', '18', '-preset', 'fast', 'matte.mp4'];

/** merge-over: VEED / Bria give no grayscale matte — make it ONCE from the WebM's alpha and file it (`<key>:alpha-matte`). */
export async function matteFromAlpha(previewKey: string, deps: SeeThroughDeps = browserDeps): Promise<string> {
    const key = `${previewKey}:alpha-matte`;
    if ((await deps.read(key))?.size) return key;
    const blob = await deps.read(previewKey);
    if (!blob?.size) throw new Error('The cut-out\'s playable copy is not in the media vault — make the Matte again.');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (!webmHasAlpha(bytes)) throw new Error(NO_SEE_THROUGH);
    const out = await deps.convert([{ name: 'in.webm', bytes }], ALPHAEXTRACT_ARGS, 'matte.mp4');
    if (!out?.length) throw new Error('Making the grayscale matte from the cut-out\'s alpha gave an empty file.');
    await deps.save(new Blob([out as BlobPart], { type: 'video/mp4' }), key, 'Matte — grayscale matte (from the cut-out\'s alpha)');
    return key;
}

/** G7 (rehearsal 2): the card's one plain line when the pro file is over the cloud's per-file limit (else undefined). */
export async function proFileNote(files: Pick<SeeThroughFiles, 'masterBytes'>): Promise<string | undefined> {
    const [{ CLOUD_FILE_LIMIT_BYTES }, { formatBytes }] = await Promise.all([import('@/lib/plan-limits'), import('@/lib/plans')]);
    return files.masterBytes && files.masterBytes > CLOUD_FILE_LIMIT_BYTES
        ? `The pro file (${formatBytes(files.masterBytes)}) stays on this computer; the playable copy is backed up.` : undefined;
}

const browserDeps: SeeThroughDeps = {
    async read(key) { const { getMedia } = await import('@/lib/media-store'); return getMedia(key); },
    async convert(inputs, args, outName) {
        const { getProResFfmpeg } = await import('./prores-render');
        const ff = await getProResFfmpeg();
        // rehearsal 4: say what ffmpeg.wasm is really given (name + size) — the first question when it fails.
        console.info('[matte-alpha] ffmpeg.wasm inputs:', inputs.map(f => `${f.name} ${(f.bytes.length / 1048576).toFixed(2)} MB`).join(', '), '→', outName);
        for (const f of inputs) await ff.writeFile(f.name, f.bytes);
        try {
            const code = await ff.exec(args);
            if (code !== 0) throw new Error(`ffmpeg stopped with code ${code} while converting the matte.`);
            return await ff.readFile(outName) as Uint8Array;
        } catch (e) {
            // a wasm crash leaves the instance broken — drop it so the next try starts a fresh one
            if (/memory access out of bounds|RuntimeError|unreachable/i.test(String(e))) { const { resetProResFfmpeg } = await import('./prores-render'); resetProResFfmpeg(); }
            throw e;
        } finally {
            for (const f of inputs) await ff.deleteFile(f.name).catch(() => {});
            await ff.deleteFile(outName).catch(() => {});
        }
    },
    async save(blob, key, label) {
        const { putMediaToBin } = await import('@/lib/bin-media');
        await putMediaToBin(blob, { mediaKey: key, type: 'gen', label, lineage: { modifier: 'video-matte', recipe: { tool: 'seeThroughFiles', params: {}, engine: 'ffmpeg.wasm', timestamp: Date.now() } } });
    },
};
