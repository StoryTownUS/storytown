/* ═══════════════════════════════════════════════════════════════
   gradeClip — the Grade card's EXACT engine runner (TOOLS-B7, 2026-11-07).
   Same shape as compose-merge/merge-clips.ts:
     getMedia(clip [+ .cube LUT]) → buildGradeArgs (pure, grade-graph.ts)
     → @ffmpeg/ffmpeg (in the browser, cost $0) → putMediaToBin(result)
     → { mediaKey, binAssetId }.
   Loud errors: missing file, not a video, bad LUT, ffmpeg failure, empty result.
   Inputs/outputs are MediaKeys (the vault) — never a blob: URL.
   Everything browser-only is injectable (`deps`) so tests run without ffmpeg.
   ═══════════════════════════════════════════════════════════════ */
import {
    buildGradeArgs, gradeSettingsFrom, validateGradeSettings, GRADE_FILES, type GradeSettings,
} from './grade-graph';

export interface GradeClipInput extends Partial<GradeSettings> {
    /** MediaKey of the clip to grade (a video). */
    clip: string;
    /** MediaKey of a .cube LUT in the Bin (optional). */
    lut?: string;
    label?: string;
    folderId?: string;
    onProgress?: (p: number) => void;
}

export interface GradeClipResult { mediaKey: string; binAssetId: string }

/** The small slice of @ffmpeg/ffmpeg's FFmpeg the engine uses (same as Merge's). */
export interface GradeFFmpeg {
    writeFile(name: string, data: Uint8Array): Promise<unknown>;
    readFile(name: string): Promise<Uint8Array | string>;
    deleteFile(name: string): Promise<unknown>;
    exec(args: string[]): Promise<number>;
    on?(event: 'progress', cb: (e: { progress: number }) => void): void;
    off?(event: 'progress', cb: (e: { progress: number }) => void): void;
}

export interface GradeDeps {
    getMedia(key: string): Promise<Blob | null>;
    putMediaToBin(blob: Blob, meta: import('@/lib/bin-media').BinAssetMeta): Promise<string>;
    loadFFmpeg(): Promise<GradeFFmpeg>;
    newId(): string;
}

let ffmpegPromise: Promise<GradeFFmpeg> | null = null;
/** THE browser ffmpeg (one load per page) — also used by lib/take-fit (a Change it take fitted to its shot). */
export function loadBrowserFFmpeg(): Promise<GradeFFmpeg> {
    if (!ffmpegPromise) {
        ffmpegPromise = (async () => {
            const { FFmpeg } = await import('@ffmpeg/ffmpeg');
            const { toBlobURL } = await import('@ffmpeg/util');
            const ff = new FFmpeg();
            // Same core + source as Merge and the Finish export.
            const base = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd';
            await ff.load({
                coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript'),
                wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm'),
            });
            return ff as unknown as GradeFFmpeg;
        })().catch((e) => {
            ffmpegPromise = null;
            throw new Error(`Grade: could not start ffmpeg in this browser (${e instanceof Error ? e.message : String(e)}).`);
        });
    }
    return ffmpegPromise;
}

function newGradeId(): string {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID().slice(0, 12);
    return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function defaultDeps(): Promise<GradeDeps> {
    const [{ getMedia }, { putMediaToBin }] = await Promise.all([import('@/lib/media-store'), import('@/lib/bin-media')]);
    return { getMedia, putMediaToBin, loadFFmpeg: loadBrowserFFmpeg, newId: newGradeId };
}

/** Result key `grade-video:<id>`. */
export const gradeResultKey = (id: string) => `grade-video:${id}`;
/** A .cube filed in the Bin from the card: `lut:<id>`. */
export const lutKey = (id: string) => `lut:${id}`;

function assertKey(key: unknown, what: string): asserts key is string {
    if (typeof key !== 'string' || key.trim() === '') throw new Error(`Grade: the ${what} is missing — connect a clip.`);
    if (/^(blob:|data:|https?:|file:)/i.test(key.trim())) {
        throw new Error(`Grade: the ${what} is a web address ("${key.slice(0, 40)}…"), not a saved file — save it to the Bin first.`);
    }
}

function videoExt(blob: Blob, key: string): string {
    const t = blob.type;
    if (t.startsWith('image/')) throw new Error(`Grade: "${key}" is a picture — the Grade card takes a video clip.`);
    if (t.startsWith('audio/')) throw new Error(`Grade: "${key}" is a sound — the Grade card takes a video clip.`);
    if (t === 'video/webm') return 'webm';
    if (t === 'video/quicktime') return 'mov';
    return 'mp4';
}

/** A .cube file must say its size (LUT_3D_SIZE) — check before ffmpeg so the error is plain. */
export function assertCubeText(text: string, key: string): void {
    if (!/^\s*LUT_3D_SIZE\s+\d+/m.test(text)) {
        throw new Error(`Grade: "${key}" is not a 3D .cube LUT (no LUT_3D_SIZE line).`);
    }
}

export async function gradeClip(input: GradeClipInput, deps?: Partial<GradeDeps>): Promise<GradeClipResult> {
    const settings = gradeSettingsFrom(input as unknown as Record<string, unknown>);
    assertKey(input.clip, 'clip');
    if (input.lut !== undefined) assertKey(input.lut, 'LUT');
    validateGradeSettings(settings);

    const complete = !!(deps?.getMedia && deps.putMediaToBin && deps.loadFFmpeg && deps.newId);
    const d = { ...(complete ? {} : await defaultDeps()), ...deps } as GradeDeps;

    const clipBlob = await d.getMedia(input.clip);
    if (!clipBlob || clipBlob.size === 0) throw new Error(`Grade: the clip "${input.clip}" is not in this project's media (it may still be downloading, or was deleted).`);
    const inExt = videoExt(clipBlob, input.clip);
    let lutBytes: Uint8Array | null = null;
    if (input.lut) {
        const lutBlob = await d.getMedia(input.lut);
        if (!lutBlob || lutBlob.size === 0) throw new Error(`Grade: the LUT "${input.lut}" is not in this project's media.`);
        lutBytes = new Uint8Array(await lutBlob.arrayBuffer());
        assertCubeText(new TextDecoder().decode(lutBytes), input.lut);
    }

    const outName = 'grade_out.mp4';
    const args = buildGradeArgs({ settings, hasLut: !!lutBytes, inExt, outName });
    const ff = await d.loadFFmpeg();
    const files = [`${GRADE_FILES.input}.${inExt}`, ...(lutBytes ? [GRADE_FILES.lut] : []), outName];
    const onProg = input.onProgress ? (e: { progress: number }) => input.onProgress!(Math.max(0, Math.min(1, e.progress))) : null;
    let out: Uint8Array;
    try {
        await ff.writeFile(files[0], new Uint8Array(await clipBlob.arrayBuffer()));
        if (lutBytes) await ff.writeFile(GRADE_FILES.lut, lutBytes);
        if (onProg) ff.on?.('progress', onProg);
        const code = await ff.exec(args);
        if (code !== 0) throw new Error(`Grade: ffmpeg could not grade the clip (exit code ${code}).`);
        const data = await ff.readFile(outName);
        if (typeof data === 'string' || data.byteLength === 0) throw new Error('Grade: ffmpeg finished but made an empty file.');
        out = data;
    } finally {
        if (onProg) ff.off?.('progress', onProg);
        for (const f of files) { try { await ff.deleteFile(f); } catch { /* not written */ } }
    }

    const mediaKey = gradeResultKey(d.newId());
    const blob = new Blob([out as BlobPart], { type: 'video/mp4' });
    const binAssetId = await d.putMediaToBin(blob, {
        mediaKey,
        type: 'edit',
        label: input.label ?? 'Grade',
        folderId: input.folderId,
        lineage: {
            modifier: 'grade',
            recipe: {
                tool: 'grade',
                params: { clip: input.clip, lut: input.lut ?? null, ...settings },
                engine: 'ffmpeg-wasm',
                timestamp: Date.now(),
            },
        },
        tags: ['grade'],
    });
    input.onProgress?.(1);
    return { mediaKey, binAssetId };
}

/** Put a .cube file the user picked into the Bin (vault) → its MediaKey. Loud on a bad file. */
export async function addLutToBin(file: File, deps?: Partial<Pick<GradeDeps, 'putMediaToBin' | 'newId'>>): Promise<string> {
    if (!/\.cube$/i.test(file.name)) throw new Error(`Grade: "${file.name}" is not a .cube LUT file.`);
    const text = await file.text();
    assertCubeText(text, file.name);
    const putMediaToBin = deps?.putMediaToBin ?? (await import('@/lib/bin-media')).putMediaToBin;
    const mediaKey = lutKey((deps?.newId ?? newGradeId)());
    await putMediaToBin(new Blob([text], { type: 'text/plain' }), {
        mediaKey, type: 'edit', label: file.name, tags: ['lut'],
    });
    return mediaKey;
}
