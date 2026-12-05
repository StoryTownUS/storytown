/* ═══════════════════════════════════════════════════════════════
   previs-3-print (owner GO 2026-11-30) — THE frames → H.264 MP4 encoder (ffmpeg.wasm), ONE copy.
   Lifted from components/blocking-editor/export-blocking-video.ts (Studio-era): the same ffmpeg.wasm load, the same
   `-framerate N -i frame_%05d.<ext> -c:v libx264 -pix_fmt yuv420p -preset ultrafast -crf 23` call. The Studio file and
   the Coverage room's Print (print-previs.ts) both import it — never two recorders.
   ffmpeg.wasm: https://github.com/ffmpegwasm/ffmpeg.wasm (MIT wrapper · GPL-2.0-or-later core), credits.ts row.
   The core is fetched ON DEMAND (first encode), from the same place as the Finish export (lib/finish/ffmpeg-export.ts:
   unpkg @ffmpeg/core 0.12.6) — the Studio's old '/ffmpeg/…' path never existed in public/.
   Loud: ffmpeg can't load / stops with an error / writes no file → thrown in plain words (never an empty MP4).
   ═══════════════════════════════════════════════════════════════ */

/** The slice of @ffmpeg/ffmpeg's FFmpeg this file uses (tests pass a fake). */
export interface Mp4Ffmpeg {
    writeFile(path: string, data: Uint8Array): Promise<unknown>;
    readFile(path: string): Promise<Uint8Array | string>;
    deleteFile(path: string): Promise<unknown>;
    exec(args: string[]): Promise<number>;
}

const CORE_BASE = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd';
export const FFMPEG_DID_NOT_LOAD_WORDS = 'The video maker (ffmpeg) could not start in this browser';

let ffmpegPromise: Promise<Mp4Ffmpeg> | null = null;
/** ONE loaded ffmpeg for the tab (on demand). A failed load is not kept: the next call tries again. */
export function loadMp4Ffmpeg(): Promise<Mp4Ffmpeg> {
    if (!ffmpegPromise) {
        ffmpegPromise = (async () => {
            const { FFmpeg } = await import('@ffmpeg/ffmpeg');
            const { toBlobURL } = await import('@ffmpeg/util');
            const ffmpeg = new FFmpeg();
            await ffmpeg.load({
                coreURL: await toBlobURL(`${CORE_BASE}/ffmpeg-core.js`, 'text/javascript'),
                wasmURL: await toBlobURL(`${CORE_BASE}/ffmpeg-core.wasm`, 'application/wasm'),
            });
            return ffmpeg as unknown as Mp4Ffmpeg;
        })().catch((e) => {
            ffmpegPromise = null;
            throw new Error(`${FFMPEG_DID_NOT_LOAD_WORDS} (${e instanceof Error ? e.message : String(e)}).`);
        });
    }
    return ffmpegPromise;
}

const frameName = (i: number, ext: string) => `frame_${String(i).padStart(5, '0')}.${ext}`;

/** Frames (PNG or JPEG bytes, in order; an async list so a caller can draw one, hand it over, draw the next) → one
 *  MP4 Blob at `fps`. `onFrame(i)` after each frame is written. Exactly one MP4 frame per frame given. */
export async function encodeFramesToMp4(
    frames: Iterable<Uint8Array> | AsyncIterable<Uint8Array>,
    opts: { fps: number; ext?: 'png' | 'jpg'; onFrame?: (written: number) => void; ffmpeg?: Mp4Ffmpeg },
): Promise<Blob> {
    const ext = opts.ext ?? 'png';
    const ffmpeg = opts.ffmpeg ?? await loadMp4Ffmpeg();
    let n = 0;
    try {
        for await (const f of frames) {
            await ffmpeg.writeFile(frameName(n, ext), f);
            n++;
            opts.onFrame?.(n);
        }
        if (!n) throw new Error('No frames were drawn — there is nothing to make a video of.');
        const code = await ffmpeg.exec([
            '-framerate', String(opts.fps),
            '-i', `frame_%05d.${ext}`,
            '-c:v', 'libx264',
            '-pix_fmt', 'yuv420p',
            '-preset', 'ultrafast',
            '-crf', '23',
            'output.mp4',
        ]);
        if (code !== 0) throw new Error(`The video maker (ffmpeg) stopped with an error (code ${code}) — no video was made.`);
        const out = await ffmpeg.readFile('output.mp4');
        // ffmpeg.readFile returns FileData (string | Uint8Array). For binary files it's Uint8Array.
        const bytes = typeof out === 'string' ? new TextEncoder().encode(out) : out;
        if (!bytes.byteLength) throw new Error('The video maker (ffmpeg) wrote an empty file — no video was made.');
        return new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'video/mp4' });
    } finally {
        // ponytail: cleanup of the wasm's in-memory files; a failure here can't change the result
        for (let i = 0; i < n; i++) { try { await ffmpeg.deleteFile(frameName(i, ext)); } catch { /* already gone */ } }
        try { await ffmpeg.deleteFile('output.mp4'); } catch { /* not written */ }
    }
}
