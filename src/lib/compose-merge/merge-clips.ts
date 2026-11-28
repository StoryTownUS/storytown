/* ═══════════════════════════════════════════════════════════════
   mergeClips — the Merge engine runner (TOOLS-B0, 2026-11-07)

   Inputs and output are MediaKeys (the media vault), never URLs:
     getMedia(fg/bg/matte) → measure sizes → buildMergeArgs (pure, merge-graph.ts)
     → @ffmpeg/ffmpeg (already in the app, runs in the browser, cost $0)
     → putMediaToBin(result) → { mediaKey, binAssetId }.
   Loud errors: missing file, wrong matte size, ffmpeg failure, empty result —
   each a plain sentence. A blob: URL is used only inside a size probe and
   revoked at once; it is never stored.

   Everything browser-only (ffmpeg, sizes, vault) is injectable (`deps`) so the
   tests run without ffmpeg or a browser.
   ═══════════════════════════════════════════════════════════════ */
import {
    assertMatteMatches, buildMergeArgs, mergeOutputSize, validateMergeSettings, screenColour,
    DEFAULT_MERGE_SETTINGS, MERGE_FILES, type MergeSettings, type MergeSize,
} from './merge-graph';

export interface MergeClipsInput extends Partial<MergeSettings> {
    /** MediaKey of the foreground (picture or video). */
    foreground: string;
    /** MediaKey of the background (picture or video) — sets length and size. */
    background: string;
    /** MediaKey of a grey matte (white = keep), same size as the foreground. */
    matte?: string;
    /** Bin label for the result. */
    label?: string;
    /** Folder for the result in the Bin. */
    folderId?: string;
    /** merge-over (owner 2026-11-27): the EXPORT master — ProRes 422 HQ .mov (`merge-master:<id>`), not the H.264 preview. */
    master?: boolean;
    /** Progress 0..1 while ffmpeg runs. */
    onProgress?: (p: number) => void;
}

export interface MergeClipsResult {
    mediaKey: string;
    binAssetId: string;
    kind: 'video' | 'image';
    size: MergeSize;
    /** rehearsal 5: the settings the merge REALLY ran with ('auto' spill resolved to green / blue / off) — the recipe keeps these. */
    settings: MergeSettings;
}

export interface MediaFacts extends MergeSize { kind: 'video' | 'image' }

/** The small slice of @ffmpeg/ffmpeg's FFmpeg the engine uses. */
export interface MergeFFmpeg {
    writeFile(name: string, data: Uint8Array): Promise<unknown>;
    readFile(name: string): Promise<Uint8Array | string>;
    deleteFile(name: string): Promise<unknown>;
    exec(args: string[]): Promise<number>;
    on?(event: 'progress', cb: (e: { progress: number }) => void): void;
    off?(event: 'progress', cb: (e: { progress: number }) => void): void;
}

export interface MergeDeps {
    getMedia(key: string): Promise<Blob | null>;
    putMediaToBin(blob: Blob, meta: import('@/lib/bin-media').BinAssetMeta): Promise<string>;
    probe(blob: Blob, key: string): Promise<MediaFacts>;
    loadFFmpeg(): Promise<MergeFFmpeg>;
    newId(): string;
}

/* ─── Default (browser) deps ─── */

let ffmpegPromise: Promise<MergeFFmpeg> | null = null;
function loadBrowserFFmpeg(): Promise<MergeFFmpeg> {
    if (!ffmpegPromise) {
        ffmpegPromise = (async () => {
            const { FFmpeg } = await import('@ffmpeg/ffmpeg');
            const { toBlobURL } = await import('@ffmpeg/util');
            const ff = new FFmpeg();
            // Same core + source as the Finish export (lib/finish/ffmpeg-export.ts).
            const base = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd';
            await ff.load({
                coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript'),
                wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm'),
            });
            return ff as unknown as MergeFFmpeg;
        })().catch((e) => {
            ffmpegPromise = null; // let the next try load again
            throw new Error(`Merge: could not start ffmpeg in this browser (${e instanceof Error ? e.message : String(e)}).`);
        });
    }
    return ffmpegPromise;
}

function kindOf(blob: Blob, key: string): 'video' | 'image' {
    if (blob.type.startsWith('video/')) return 'video';
    if (blob.type.startsWith('image/')) return 'image';
    if (blob.type.startsWith('audio/')) throw new Error(`Merge: "${key}" is a sound, not a picture or video.`);
    // No type on the blob: fall back to the key prefix (shot-video:, …).
    return /^[^:]*video/.test(key) ? 'video' : 'image';
}

async function probeBrowser(blob: Blob, key: string): Promise<MediaFacts> {
    const kind = kindOf(blob, key);
    if (kind === 'image') {
        const bmp = await createImageBitmap(blob).catch(() => {
            throw new Error(`Merge: the picture "${key}" could not be opened.`);
        });
        const r = { kind, width: bmp.width, height: bmp.height } as const;
        bmp.close();
        return r;
    }
    const url = URL.createObjectURL(blob); // probe-only, revoked below — never stored
    try {
        return await new Promise<MediaFacts>((resolve, reject) => {
            const v = document.createElement('video');
            const t = setTimeout(() => reject(new Error(`Merge: the video "${key}" took too long to open.`)), 15000);
            v.preload = 'metadata'; v.muted = true;
            v.onloadedmetadata = () => { clearTimeout(t); resolve({ kind, width: v.videoWidth, height: v.videoHeight }); };
            v.onerror = () => { clearTimeout(t); reject(new Error(`Merge: the video "${key}" could not be opened in this browser.`)); };
            v.src = url;
        });
    } finally {
        URL.revokeObjectURL(url);
    }
}

function newMergeId(): string {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID().slice(0, 12);
    return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function defaultDeps(): Promise<MergeDeps> {
    const [{ getMedia }, { putMediaToBin }] = await Promise.all([import('@/lib/media-store'), import('@/lib/bin-media')]);
    return { getMedia, putMediaToBin, probe: probeBrowser, loadFFmpeg: loadBrowserFFmpeg, newId: newMergeId };
}

/* ─── Keys ─── */

/** Result keys: `merge-video:<id>` / `merge-img:<id>` — mediaRole() reads the prefix. */
export const mergeResultKey = (kind: 'video' | 'image', id: string) => `${kind === 'video' ? 'merge-video' : 'merge-img'}:${id}`;

function assertKey(key: unknown, what: string): asserts key is string {
    if (typeof key !== 'string' || key.trim() === '') throw new Error(`Merge: the ${what} is missing — connect a clip.`);
    if (/^(blob:|data:|https?:|file:)/i.test(key.trim())) {
        throw new Error(`Merge: the ${what} is a web address ("${key.slice(0, 40)}…"), not a saved file — save it to the Bin first.`);
    }
}

function extFor(blob: Blob, kind: 'video' | 'image'): string {
    const t = blob.type;
    if (t === 'image/png') return 'png';
    if (t === 'image/jpeg') return 'jpg';
    if (t === 'image/webp') return 'webp';
    if (t === 'video/webm') return 'webm';
    if (t === 'video/quicktime') return 'mov';
    return kind === 'video' ? 'mp4' : 'png';
}

/* ─── The engine ─── */

export async function mergeClips(input: MergeClipsInput, deps?: Partial<MergeDeps>): Promise<MergeClipsResult> {
    const settings: MergeSettings = {
        mode: input.mode ?? DEFAULT_MERGE_SETTINGS.mode,
        opacity: input.opacity ?? DEFAULT_MERGE_SETTINGS.opacity,
        edgeSoften: input.edgeSoften ?? DEFAULT_MERGE_SETTINGS.edgeSoften,
        edgeGrow: input.edgeGrow ?? DEFAULT_MERGE_SETTINGS.edgeGrow,
        x: input.x ?? DEFAULT_MERGE_SETTINGS.x,
        y: input.y ?? DEFAULT_MERGE_SETTINGS.y,
        scale: input.scale ?? DEFAULT_MERGE_SETTINGS.scale,
        size: input.size,
        despill: input.despill ?? DEFAULT_MERGE_SETTINGS.despill,
        despillMix: input.despillMix ?? DEFAULT_MERGE_SETTINGS.despillMix,
        despillExpand: input.despillExpand ?? DEFAULT_MERGE_SETTINGS.despillExpand,
        screenShrink: input.screenShrink ?? DEFAULT_MERGE_SETTINGS.screenShrink,
    };
    assertKey(input.foreground, 'foreground');
    assertKey(input.background, 'background');
    if (input.matte !== undefined) assertKey(input.matte, 'matte');
    validateMergeSettings(settings);

    const complete = !!(deps?.getMedia && deps.putMediaToBin && deps.probe && deps.loadFFmpeg && deps.newId);
    const d = { ...(complete ? {} : await defaultDeps()), ...deps } as MergeDeps;

    // ── Read the three files from the vault ──
    const read = async (key: string, what: string) => {
        const b = await d.getMedia(key);
        if (!b || b.size === 0) throw new Error(`Merge: the ${what} file "${key}" is not in this project's media (it may still be downloading, or was deleted).`);
        // merge-over: ffmpeg.wasm never decodes a ProRes 4444 (a ~50 MB one runs it out of memory) — loud, before ffmpeg.
        const { isProRes4444 } = await import('@/lib/ltx-gpu-tools');
        if (isProRes4444(new Uint8Array(await b.slice(0, Math.min(b.size, 4 << 20)).arrayBuffer())) || isProRes4444(new Uint8Array(await b.slice(Math.max(0, b.size - (4 << 20))).arrayBuffer())))
            throw new Error(`Merge: the ${what} is a ProRes 4444 pro file — the browser can't open it, so Merge never decodes it. Wire the original clip (Foreground) and the Matte card's grayscale matte (Matte port) instead.`);
        return b;
    };
    const fgBlob = await read(input.foreground, 'foreground');
    const bgBlob = await read(input.background, 'background');
    const matteBlob = input.matte ? await read(input.matte, 'matte') : null;

    // ── Sizes — matte must match the foreground, checked BEFORE ffmpeg runs ──
    const fg = await d.probe(fgBlob, input.foreground);
    const bg = await d.probe(bgBlob, input.background);
    const mt = matteBlob ? await d.probe(matteBlob, input.matte!) : null;
    if (mt) assertMatteMatches(fg, mt);

    const video = bg.kind === 'video';
    const master = !!input.master && video;
    const outName = master ? 'merge_out.mov' : video ? 'merge_out.mp4' : 'merge_out.png';
    const fgExt = extFor(fgBlob, fg.kind), bgExt = extFor(bgBlob, bg.kind), mtExt = matteBlob ? extFor(matteBlob, mt!.kind) : 'png';

    // ── Run ffmpeg ──
    const ff = await d.loadFFmpeg();
    const files = [`${MERGE_FILES.fg}.${fgExt}`, `${MERGE_FILES.bg}.${bgExt}`, ...(matteBlob ? [`${MERGE_FILES.matte}.${mtExt}`] : []), outName];
    const onProg = input.onProgress ? (e: { progress: number }) => input.onProgress!(Math.max(0, Math.min(1, e.progress))) : null;
    let out: Uint8Array;
    try {
        await ff.writeFile(files[0], new Uint8Array(await fgBlob.arrayBuffer()));
        await ff.writeFile(files[1], new Uint8Array(await bgBlob.arrayBuffer()));
        if (matteBlob) await ff.writeFile(files[2], new Uint8Array(await matteBlob.arrayBuffer()));
        // rehearsal 5: Auto spill = read the screen colour behind the subject (first frame, 32×18) — no matte, no screen.
        if (settings.despill === 'auto') settings.despill = matteBlob ? await screenOf(ff, files[0], files[2]) : 'off';
        const args = buildMergeArgs({
            settings, hasMatte: !!mt, background: bg, video,
            fgStill: fg.kind === 'image', matteStill: mt?.kind === 'image',
            fgExt, bgExt, matteExt: mtExt, outName, master,
        });
        if (onProg) ff.on?.('progress', onProg);
        const code = await ff.exec(args);
        if (code !== 0) throw new Error(`Merge: ffmpeg could not build the merge (exit code ${code}).`);
        const data = await ff.readFile(outName);
        if (typeof data === 'string' || data.byteLength === 0) throw new Error('Merge: ffmpeg finished but made an empty file.');
        out = data;
    } finally {
        if (onProg) ff.off?.('progress', onProg);
        // Free the wasm memory (long clips are big) — a missing file here is fine.
        for (const f of files) { try { await ff.deleteFile(f); } catch { /* not written */ } }
    }

    // ── Save to the vault + Bin; the MediaKey is the only durable value ──
    const kind = video ? 'video' : 'image';
    const mediaKey = master ? `merge-master:${d.newId()}` : mergeResultKey(kind, d.newId());
    const blob = new Blob([out as BlobPart], { type: master ? 'video/quicktime' : video ? 'video/mp4' : 'image/png' });
    const size = mergeOutputSize(bg, settings.size, video);
    const binAssetId = await d.putMediaToBin(blob, {
        mediaKey,
        type: 'edit',
        label: input.label ?? `Merge (${settings.mode})${master ? ' — ProRes 422 HQ master' : ''}`,
        folderId: input.folderId,
        lineage: {
            modifier: 'merge',
            recipe: {
                tool: 'merge',
                params: { foreground: input.foreground, background: input.background, matte: input.matte ?? null, ...settings },
                engine: 'ffmpeg-wasm',
                timestamp: Date.now(),
            },
        },
        tags: ['merge'],
    });
    input.onProgress?.(1);
    return { mediaKey, binAssetId, kind, size, settings };
}

/** rehearsal 5: the foreground's screen colour — two tiny raw first frames (fg RGB24, matte GRAY8) through the SAME
 *  ffmpeg, read by the pure `screenColour`. A frame that can't be read = 'off' (never a guessed despill). */
async function screenOf(ff: MergeFFmpeg, fgFile: string, matteFile: string): Promise<'green' | 'blue' | 'off'> {
    const grab = async (src: string, fmt: string, out: string): Promise<Uint8Array | null> => {
        try {
            const code = await ff.exec(['-i', src, '-frames:v', '1', '-vf', `scale=32:18:flags=area,format=${fmt}`, '-f', 'rawvideo', '-y', out]);
            const d = code === 0 ? await ff.readFile(out) : null;
            return d && typeof d !== 'string' ? d : null;
        } finally { try { await ff.deleteFile(out); } catch { /* not written */ } }
    };
    const rgb = await grab(fgFile, 'rgb24', 'screen_fg.rgb');
    const gray = rgb ? await grab(matteFile, 'gray', 'screen_matte.gray') : null;
    return (rgb && gray && screenColour(rgb, gray)) || 'off';
}
