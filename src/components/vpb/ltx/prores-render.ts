'use client';
/* ═══════════════════════════════════════════════════════════════
   Story Town — ProRes 4444 master render (MUYB-EXPORT-PRORES).

   NO browser WebCodecs encoder makes ProRes — `renderTimelineWeb` (mediabunny)
   stays H.264/VP9 only. So this module:
     1. renders ONE intermediate master through the EXISTING, tested
        `renderTimelineWeb` engine (VP9/WebM — a high-quality, lossy-but-clean
        intermediate; never re-implements compositing/transitions/sound a
        second time);
     2. lazy-loads ffmpeg.wasm (SAME CDN-load pattern as
        `src/lib/finish/ffmpeg-export.ts` — the house precedent for ffmpeg.wasm
        in this repo);
     3. transcodes that ONE master into one or more ProRes 4444 `.mov` files
        (whole cut / one in-out section / one file per shot), via the pure,
        tested `buildProResEncoderArgs` from `prores-export.ts` — never a
        second hand-rolled arg list.

   Size check BEFORE starting: `decideProResSplit` (pure) judges the estimate
   against the memory budget and either proceeds, splits by section, or
   THROWS a loud, plain-words error (never a silent truncation/crash) when
   even the smallest possible unit is still over budget.

   Honest note (owner, shown in the Export panel, not here):
     "ProRes keeps everything the clips have — it can't add quality the
      clips never had."
   ═══════════════════════════════════════════════════════════════ */

import { Input, UrlSource, ALL_FORMATS } from 'mediabunny';
import { renderTimelineWeb, type WebExportInput, type WebExportOptions, type WebExportClip } from './web-export';
import { resolveMediaUrl } from '@/lib/media-url-cache';
import {
    buildProResEncoderArgs,
    decideProResSplit,
    estimateProResBytes,
    assertEncodedOutput,
    proresIntermediateSettings,
    directProResPlan,
    DEFAULT_PRORES_MEMORY_BUDGET_BYTES,
    DEFAULT_PRORES_PROFILE,
    PRORES_CONTAINER_EXT,
    type ProResRange,
    type ProResSection,
    type ProResConcatInput,
} from './prores-export';

export interface ProResRenderedFile {
    id: string;
    label: string;
    fileName: string;
    blob: Blob;
}

export interface ProResRenderResult {
    files: ProResRenderedFile[];
    /** The split/fit reason surfaced to the Export panel even on success — never silent. */
    note: string;
}

export interface ProResRenderOptions extends WebExportOptions {
    /** Browser memory budget override (tests / Low-RAM machines). Defaults to 2 GB. */
    memoryBudgetBytes?: number;
    /** Base file name (no extension) — sections get `-<label>` appended. */
    baseName: string;
    /** `-profile:v` 0..5 (`PRORES_PROFILE_*`, `prores-export.ts`). Defaults to 4444 — the
     *  owner's quality-options-everywhere rule, never fixed to one profile again. */
    profile?: number;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let ffmpegInstance: any = null;
let ffmpegLoadPromise: Promise<void> | null = null;

/** Lazy-load ffmpeg.wasm (same CDN pattern as `src/lib/finish/ffmpeg-export.ts`). */
export async function getProResFfmpeg(): Promise<import('@ffmpeg/ffmpeg').FFmpeg> {
    if (ffmpegInstance) return ffmpegInstance;
    if (!ffmpegLoadPromise) {
        ffmpegLoadPromise = (async () => {
            const { FFmpeg } = await import('@ffmpeg/ffmpeg');
            const ffmpeg = new FFmpeg();
            const { toBlobURL } = await import('@ffmpeg/util');
            const baseURL = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd';
            await ffmpeg.load({
                coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
                wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm'),
            });
            ffmpegInstance = ffmpeg;
        })();
    }
    await ffmpegLoadPromise;
    return ffmpegInstance!;
}

/** rehearsal 4: after a wasm crash ("memory access out of bounds") the instance is broken for good — end it so the next
 *  getProResFfmpeg() loads a fresh one. */
export function resetProResFfmpeg(): void {
    try { ffmpegInstance?.terminate(); } catch { /* already dead */ }
    ffmpegInstance = null;
    ffmpegLoadPromise = null;
}

function totalDurationOf(input: WebExportInput): number {
    const liveClips = input.clips.filter(c => input.tracks[c.trackIndex]?.enabled !== false);
    return liveClips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);
}

function sectionsForRange(range: ProResRange, totalDuration: number, manual?: ProResSection[]): ProResSection[] {
    if (range === 'whole') return [{ id: 'whole', startSec: 0, endSec: totalDuration, label: 'master' }];
    if (!manual || manual.length === 0) {
        throw new Error(
            range === 'section'
                ? 'ProRes export: pick an in/out range before exporting a section.'
                : 'ProRes export: no shots found to export — the timeline has none, or none are on it yet.',
        );
    }
    return manual;
}

const safeFileSegment = (s: string) => s.replace(/[^a-z0-9_-]+/gi, '_').slice(0, 80) || 'section';

/** Mirrors `web-export.ts`'s private `resolveClipUrl` EXACTLY (same resolver, same
 *  fallback order) — cannot import it directly (module-private, and this card's rules
 *  restrict edits to prores-export.ts/prores-render.ts, never web-export.ts). */
async function resolveDirectClipUrl(clip: WebExportClip): Promise<string> {
    if (clip.mediaKey) {
        const url = await resolveMediaUrl(clip.mediaKey);
        if (url) return url;
    }
    if (clip.path && !clip.path.startsWith('blob:') && !clip.path.startsWith('data:')) {
        return clip.path;
    }
    if (clip.path) return clip.path; // a live-session blob/data URL is still openable NOW
    throw new Error(`ProRes export: clip "${clip.id}" has no media (its link may be offline) — relink it before exporting.`);
}

/**
 * Review fix hole 1 — decide whether a clip has a REAL audio stream the same way
 * `web-export.ts`'s `decodeClipAudioBuffer` does (mediabunny probe), never from
 * `clip.muted`. Most AI video models make clips with NO audio stream at all; an
 * unmuted silent clip fed `hasAudio:true` makes ffmpeg's concat filter reference
 * `[i:a]` on a stream that doesn't exist ("Stream specifier ':a' matches no
 * streams") and the whole export fails. The ONE place this is decided — exported
 * so a test can drive it directly. A read error throws LOUDLY naming the clip
 * (never a silent catch — house law).
 */
export async function probeClipHasAudioTrack(url: string, clipLabel: string): Promise<boolean> {
    const input = new Input({ source: new UrlSource(url), formats: ALL_FORMATS });
    try {
        const audioTrack = await input.getPrimaryAudioTrack();
        return audioTrack != null;
    } catch (err) {
        throw new Error(`ProRes export: clip "${clipLabel}"'s audio couldn't be read — ${err instanceof Error ? err.message : String(err)}`);
    } finally {
        (input as unknown as Disposable)[Symbol.dispose]?.();
    }
}

/** Best-effort file extension hint for ffmpeg.wasm's virtual FS — content sniffing
 *  handles the actual demux, this just keeps file names readable/debuggable. */
function guessExtension(url: string): string {
    try {
        const u = new URL(url, 'http://local');
        const path = u.pathname;
        const idx = path.lastIndexOf('.');
        if (idx >= 0 && idx > path.lastIndexOf('/') && path.length - idx <= 5) return path.slice(idx);
    } catch {
        // blob:/data: or a relative path — fall through to the default.
    }
    return '.mp4';
}

/**
 * Render the cut to one or more ProRes 4444 masters. Throws loudly (never a silent
 * crash/truncation) when the size estimate exceeds the memory budget and cannot be
 * split any further. Honest limitation: ProRes 4444 cannot add detail the source
 * clips never had — it only avoids throwing any more away.
 *
 * MUYB-EXPORT-PRORES-2: per section, `directProResPlan` decides whether the cut there
 * is a plain cut. When it is, this writes the SOURCE clips straight into ffmpeg.wasm and
 * concats them directly into prores_ks — no lossy VP9 copy in between. The VP9
 * intermediate (`renderTimelineWeb`) is rendered ONLY if at least one section needs it,
 * and only once, reused across every such section (unchanged from before this card).
 */
export async function renderTimelineProRes(
    input: WebExportInput,
    range: ProResRange,
    manualSections: ProResSection[] | undefined,
    opts: ProResRenderOptions,
): Promise<ProResRenderResult> {
    const { width, height } = input.settings;
    const totalDuration = totalDurationOf(input);
    if (!(totalDuration > 0)) throw new Error('ProRes export: the cut is empty — nothing to export.');

    const sections = sectionsForRange(range, totalDuration, manualSections);
    const budget = opts.memoryBudgetBytes ?? DEFAULT_PRORES_MEMORY_BUDGET_BYTES;
    const profile = opts.profile ?? DEFAULT_PRORES_PROFILE;
    const estimate = estimateProResBytes(totalDuration, width, height, profile);
    const decision = decideProResSplit(estimate, budget, sections, totalDuration);

    if (decision.unsplittable) {
        // Loud error with the reason — never a silent crash/truncation (owner spec).
        throw new Error(`ProRes export refused: ${decision.reason}`);
    }

    const sectionsToRender = decision.split ? sections : sections.length > 0 ? sections : [{ id: 'whole', startSec: 0, endSec: totalDuration }];

    // Per-section direct-vs-intermediate decision — made BEFORE any rendering so the
    // VP9 intermediate is skipped entirely when every section can go direct.
    const plans = sectionsToRender.map((section) => ({
        section,
        plan: directProResPlan(
            { clips: input.clips, tracks: input.tracks, subtitles: input.subtitles, letterbox: input.letterbox },
            { startSec: section.startSec, endSec: section.endSec },
        ),
    }));

    const ffmpeg = await getProResFfmpeg();
    const { fetchFile } = await import('@ffmpeg/util');
    const clipById = new Map(input.clips.map((c) => [c.id, c] as const));

    let masterName: string | null = null;
    let masterHasAudio = false;

    /** Lazily renders the ONE VP9 intermediate master, only when a section actually
     *  needs it, and only once — reused by every indirect section. */
    async function ensureMaster(): Promise<{ name: string; hasAudio: boolean }> {
        if (masterName) return { name: masterName, hasAudio: masterHasAudio };
        opts.onProgress?.(0, 'Rendering intermediate master…');
        // Review fix hole 3: force the intermediate to the HIGHEST quality renderTimelineWeb's
        // VP9 path supports, regardless of the director's H.264/VP9 export quality slider — a
        // ProRes broadcast master must never be built from a low-quality intermediate.
        const masterBlob = await renderTimelineWeb(
            { ...input, settings: { ...proresIntermediateSettings(input.settings), codec: 'vp9' } },
            {
                signal: opts.signal,
                onProgress: (p, label) => opts.onProgress?.(p * 0.5, label),
            },
        );
        const name = 'prores-master.webm';
        await ffmpeg.writeFile(name, await fetchFile(masterBlob));
        masterName = name;
        masterHasAudio = masterBlob.size > 0; // ffmpeg -an only matters when there truly is no audio stream;
        // leaving PCM on a silent master is harmless (ffmpeg emits a silent track), so we
        // always ask for audio here rather than re-deriving `soundPlan` a second time.
        return { name, hasAudio: masterHasAudio };
    }

    const files: ProResRenderedFile[] = [];
    const pathNotes: string[] = [];

    for (let i = 0; i < plans.length; i++) {
        if (opts.signal?.aborted) throw new Error('ProRes export: cancelled.');
        const { section, plan } = plans[i];
        const label = section.label ?? section.id;
        const outName = `out-${i}.${PRORES_CONTAINER_EXT}`;
        // Review fix: the progress label at this point was pushed TWICE per section
        // ("Encoding ProRes" here, then again after the encode started below) — say what's
        // actually happening for a direct section's first half (reading source clips, not
        // yet encoding).
        opts.onProgress?.(0.5 * i / plans.length, plan.direct
            ? `Reading your clips (${i + 1} of ${plans.length})…`
            : `Encoding ProRes (${i + 1} of ${plans.length})…`);

        let args: string[];
        const writtenDirectFiles: string[] = [];

        if (plan.direct) {
            // Write each source clip's bytes straight into ffmpeg.wasm and concat them
            // directly into prores_ks — no VP9 copy in between.
            const concatInputs: ProResConcatInput[] = [];
            for (let p = 0; p < plan.pieces.length; p++) {
                const piece = plan.pieces[p];
                const clip = clipById.get(piece.clipId);
                if (!clip) {
                    throw new Error(`ProRes export: clip "${piece.clipId}" vanished while building a direct export — try exporting again.`);
                }
                const url = await resolveDirectClipUrl(clip);
                const fileName = `direct-${i}-${p}${guessExtension(url)}`;
                await ffmpeg.writeFile(fileName, await fetchFile(url));
                writtenDirectFiles.push(fileName);
                // Review fix hole 1: audio presence comes from the FILE, never `clip.muted` —
                // AI clips frequently have no audio stream at all.
                const fileHasAudio = await probeClipHasAudioTrack(url, clip.id);
                concatInputs.push({ path: fileName, trimStartSec: piece.srcStartSec, durSec: piece.durSec, hasAudio: fileHasAudio && !clip.muted });
            }
            // Review fix hole 2: the concat path's own frame rate — required so mixed-fps
            // source clips still produce a fixed-fps broadcast master.
            const fps = input.settings.fps;
            if (!(fps > 0)) {
                throw new Error('ProRes export: the export has no valid frame rate set — cannot build a direct concat.');
            }
            args = buildProResEncoderArgs({ output: outName, width, height, hasAudio: true, profile, concatInputs, fps });
            pathNotes.push('Made straight from your clips.');
        } else {
            const { name: masterNm, hasAudio } = await ensureMaster();
            args = buildProResEncoderArgs({
                input: masterNm,
                output: outName,
                width,
                height,
                hasAudio,
                profile,
                trimStartSec: range === 'whole' ? undefined : section.startSec,
                trimEndSec: range === 'whole' ? undefined : section.endSec,
            });
            pathNotes.push(`Made from a high-quality in-between copy because ${plan.reason}.`);
        }

        opts.onProgress?.(0.5 + (0.5 * i) / plans.length, `Encoding ProRes (${i + 1} of ${plans.length})…`);
        // Review fix hole 1 (LOUD ERRORS): check the exec return code AND the read bytes —
        // a failed/empty encode must never be saved as "Export complete" (house law).
        const code = await ffmpeg.exec(args);
        const data = await ffmpeg.readFile(outName);
        const bytes = assertEncodedOutput(code, data, label);
        const blob = new Blob([bytes.slice().buffer], { type: 'video/quicktime' });
        const fileName = plans.length === 1
            ? `${opts.baseName}.${PRORES_CONTAINER_EXT}`
            : `${opts.baseName}-${safeFileSegment(label)}.${PRORES_CONTAINER_EXT}`;
        files.push({ id: section.id, label, fileName, blob });
        await ffmpeg.deleteFile(outName);
        for (const f of writtenDirectFiles) {
            await ffmpeg.deleteFile(f).catch(() => undefined);
        }
    }
    if (masterName) await ffmpeg.deleteFile(masterName);

    opts.onProgress?.(1, 'ProRes export complete');
    // Either way, say which path ran — never silent (owner spec).
    const note = plans.length === 1
        ? pathNotes[0]
        : pathNotes.every((n) => n === pathNotes[0])
            ? pathNotes[0]
            : plans.map((p, i) => `${p.section.label ?? p.section.id}: ${pathNotes[i]}`).join(' ');
    return { files, note: `${decision.reason} ${note}`.trim() };
}
