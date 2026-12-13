/* take-fit — a Change it result becomes a take in its SOURCE shot's pixels (owner GO 2026-12-10).
   The plan is shape-fit `takeFit` (pure); this file only runs it: ffmpeg.wasm (THE browser ffmpeg Grade/Merge load,
   compose-grade `loadBrowserFFmpeg`) `crop` → `scale` (lanczos) → H.264 + the clip's sound as AAC — the SAME encode
   Grade uses (grade-graph buildGradeArgs). Loud: any failure throws plain words; the caller keeps the maker's file. */
import { takeFit, takeFitWords, type Wh, type TakeFit } from '@/lib/shape-fit';
import type { GradeFFmpeg } from '@/lib/compose-grade/grade-clip';

/** Pure: the ffmpeg args for one fit (crop first, then scale; even sides). */
export function takeFitArgs(f: TakeFit, inName: string, outName: string): string[] {
    const vf = [
        ...(f.crop ? [`crop=${f.crop.width}:${f.crop.height}:${f.crop.x}:${f.crop.y}`] : []),
        ...(f.scaled ? [`scale=${f.out.w}:${f.out.h}:flags=lanczos`] : []),
        'setsar=1',
    ].join(',');
    return ['-i', inName, '-vf', vf, '-map', '0:v:0', '-map', '0:a?', '-c:a', 'aac', '-b:a', '192k',
        '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-y', outName];
}

/** Fit a made clip to the source's pixels. null = already right (nothing done). */
export async function fitTakeToSource(blob: Blob, made: Wh, src: Wh, load?: () => Promise<GradeFFmpeg>): Promise<{ blob: Blob; fit: TakeFit } | null> {
    const fit = takeFit(made, src);
    if (!fit) return null;
    return { blob: await runFit(blob, fit, load), fit };
}

/** change-it-polish-3: the SENT copy of a take scaled to `to` (same shape — Kling O3 Edit's 720-px-tall floor): the SAME
 *  ffmpeg.wasm scale + encode as the landing fit, no crop. */
export function scaleClipTo(blob: Blob, to: Wh, load?: () => Promise<GradeFFmpeg>): Promise<Blob> {
    return runFit(blob, { out: { w: to.w, h: to.h }, crop: null, scaled: true }, load);
}

async function runFit(blob: Blob, fit: TakeFit, load?: () => Promise<GradeFFmpeg>): Promise<Blob> {
    const ff = await (load ?? (await import('@/lib/compose-grade/grade-clip')).loadBrowserFFmpeg)();
    const inName = 'takefit_in.mp4', outName = 'takefit_out.mp4';
    try {
        await ff.writeFile(inName, new Uint8Array(await blob.arrayBuffer()));
        const code = await ff.exec(takeFitArgs(fit, inName, outName));
        if (code !== 0) throw new Error(`ffmpeg stopped (exit code ${code})`);
        const data = await ff.readFile(outName);
        if (typeof data === 'string' || data.byteLength === 0) throw new Error('ffmpeg made an empty file');
        return new Blob([data as BlobPart], { type: 'video/mp4' });
    } finally {
        for (const f of [inName, outName]) { try { await ff.deleteFile(f); } catch { /* not written */ } }
    }
}

const px = (z: Wh) => `${z.w} × ${z.h}`;
export interface LandedTake { blob: Blob; /** the line the card, the toast and the AD say (null = nothing to say) */ note: string | null; failed: boolean; originalKey?: string }

/** THE landing of a Change it clip on its shot: fitted → the fitted file is the take and the maker's untouched file is kept
 *  in the Bin ("<take> · maker original 1152 × 704", via `keepOriginal` = putMediaToBin); a fit that fails (or a size
 *  that can't be read) lands the maker's file as the take with a visible "couldn't fit" line — never a silent green. */
export async function fitLandedTake(a: {
    blob: Blob; made: Wh | null; src: Wh | null; label: string; tool: string;
    keepOriginal: (blob: Blob, label: string) => Promise<string>;
    fit?: (blob: Blob, made: Wh, src: Wh) => Promise<{ blob: Blob } | null>;
}): Promise<LandedTake> {
    const { made, src } = a;
    if (!made) return { blob: a.blob, note: `${a.tool}: couldn't read the made clip's size, so it was not fitted to your shot — kept as the maker made it.`, failed: true };
    if (!src) return { blob: a.blob, note: `${a.tool}: couldn't read your shot's size, so the take was not fitted — kept ${px(made)}.`, failed: true };
    const plan = takeFit(made, src);
    if (!plan) return { blob: a.blob, note: made.w < src.w ? `${a.tool}: ${takeFitWords(made, src)}` : null, failed: false };
    try {
        const r = await (a.fit ?? fitTakeToSource)(a.blob, made, src);
        if (!r) throw new Error('nothing was fitted');
        const originalKey = await a.keepOriginal(a.blob, `${a.label} · maker original ${px(made)}`);
        return { blob: r.blob, note: `${a.tool}: ${takeFitWords(made, src)}`, failed: false, originalKey };
    } catch (e) {
        return { blob: a.blob, note: `${a.tool}: couldn't fit to ${px(plan.out)} — kept ${px(made)} (${e instanceof Error ? e.message : String(e)}).`, failed: true };
    }
}

/** THE one landing every Change it door calls (the card's Make it + the AD via land-change-output, the clip menu / AD
 *  changeClip via use-clip-ai): reads the made clip's pixels itself, then `fitLandedTake`. A fetched file with no video
 *  type (a CDN's octet-stream) is typed video/mp4 so its size can be read. `src` = the SENT clip's pixels. */
export async function landChangeTake(a: Omit<Parameters<typeof fitLandedTake>[0], 'made'> & { readShape?: (b: Blob) => Promise<Wh | null> }): Promise<LandedTake & { made: Wh | null }> {
    const blob = a.blob.type.startsWith('video/') ? a.blob : new Blob([a.blob], { type: 'video/mp4' });
    const read = a.readShape ?? (await import('@/lib/media-shape')).readMediaShape;
    const made = await read(blob).catch(() => null);
    const landed = await fitLandedTake({ ...a, blob, made });
    console.info(takeFitLogLine(a.src, made, landed)); // card-source-take-2: ONE dev line per landing (every Change it door)
    return { ...landed, made };
}

/** "take-fit: sent W×H, made W×H → fitted W×H | skipped (why)" — the dev console line of one landing. Pure. */
export function takeFitLogLine(src: Wh | null, made: Wh | null, l: LandedTake): string {
    const s = (z: Wh | null) => (z ? `${z.w}×${z.h}` : '?');
    const plan = src && made ? takeFit(made, src) : null;
    const why = !made ? 'the made clip\'s size could not be read' : !src ? 'the sent clip\'s size could not be read'
        : !plan ? 'same shape as the sent clip' : l.failed ? `the fit failed: ${l.note ?? ''}` : '';
    return `take-fit: sent ${s(src)}, made ${s(made)} → ${plan && !l.failed ? `fitted ${s(plan.out)}` : `skipped (${why})`}`;
}
