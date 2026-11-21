/* ═══════════════════════════════════════════════════════════════
   Story Town — ProRes 4444 master export (MUYB-EXPORT-PRORES)

   PURE helpers only — no React, no DOM, no ffmpeg import. These are the
   rules `prores-render.ts` (the ffmpeg.wasm orchestration) and the Export
   panel both call, so the UI's warning number and the encoder's real args
   can never drift apart.

   Honest note (owner, shown verbatim in the Export panel):
     "ProRes keeps everything the clips have — it can't add quality the
      clips never had."
   ═══════════════════════════════════════════════════════════════ */

import { transitionAt, textLayersAt, activeLetterboxAt, soundPlan, type WebExportClip } from './web-export';
import type { Track } from '@ltx-editor/types/project-model';

/** How the master is cut up. 'whole' = one file for the whole cut,
 *  'section' = one file for a single in/out range, 'perShot' = one
 *  file per shot (section list = the shots). */
export type ProResRange = 'whole' | 'section' | 'perShot';

/** A span of the timeline that could become its own ProRes file. */
export interface ProResSection {
    /** Stable id — a shot/segment id, or a synthetic id for a manual in/out range. */
    id: string;
    startSec: number;
    endSec: number;
    label?: string;
}

/** ffmpeg.wasm codec/container the owner spec'd verbatim — never swap these. */
export const PRORES_CODEC = 'prores_ks';
export const PRORES_CONTAINER_EXT = 'mov';

/** Review fix (owner rule: quality options visible everywhere; never lose a tool) —
 *  the full ProRes (prores_ks) profile list, `-profile:v` 0..5. Profile 4+ (4444/4444 XQ)
 *  carries alpha; 0-3 (Proxy/LT/422/HQ) do not. */
export const PRORES_PROFILE_PROXY = 0;
export const PRORES_PROFILE_LT = 1;
export const PRORES_PROFILE_422 = 2;
export const PRORES_PROFILE_HQ = 3;
export const PRORES_PROFILE_4444 = 4;
export const PRORES_PROFILE_4444_XQ = 5;

/** Default profile when the owner hasn't picked one — broadcast-master quality + alpha. */
export const DEFAULT_PRORES_PROFILE = PRORES_PROFILE_4444;

export interface ProResProfileInfo {
    profile: number;
    name: string;
}

/** The ONE profile list — the Export panel's Profile buttons map straight over this,
 *  never a second hand-typed list. */
export const PRORES_PROFILES: ProResProfileInfo[] = [
    { profile: PRORES_PROFILE_PROXY, name: 'Proxy' },
    { profile: PRORES_PROFILE_LT, name: 'LT' },
    { profile: PRORES_PROFILE_422, name: '422' },
    { profile: PRORES_PROFILE_HQ, name: 'HQ' },
    { profile: PRORES_PROFILE_4444, name: '4444' },
    { profile: PRORES_PROFILE_4444_XQ, name: '4444 XQ' },
];

const PRORES_PROFILE_NUMBERS = new Set(PRORES_PROFILES.map((p) => p.profile));

/** Pixel format per profile: 4444 / 4444 XQ (4, 5) carry alpha (yuva444p10le); every
 *  other profile (Proxy/LT/422/HQ, 0-3) is yuv422p10le — ProRes 422 family has no alpha. */
export function proresPixelFormat(profile: number): string {
    return profile >= PRORES_PROFILE_4444 ? 'yuva444p10le' : 'yuv422p10le';
}

/** Conservative default: most browser tabs stay stable well under this much live memory
 *  for one export job. Callers (the Export panel) may override with a measured budget. */
export const DEFAULT_PRORES_MEMORY_BUDGET_BYTES = 2 * 1024 ** 3; // 2 GB

const BASE_PIXELS_1080P = 1920 * 1080;

/**
 * Build the scale/pad/pixel-format filter chain for a ProRes export.
 * Scales to fit `width`x`height` (never upscales past it), pads to the exact
 * frame (transparent-black padding when the profile carries alpha), then converts
 * to the profile's pixel format. Returned as filter STAGES (join with ',' for ffmpeg).
 */
export function buildProResFilterArgs(width: number, height: number, profile: number = DEFAULT_PRORES_PROFILE): string[] {
    if (!(width > 0) || !(height > 0)) {
        throw new Error(`buildProResFilterArgs: invalid target size ${width}x${height}`);
    }
    return [
        `scale=${width}:${height}:force_original_aspect_ratio=decrease`,
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black@0`,
        `format=${proresPixelFormat(profile)}`,
    ];
}

export interface ProResEncoderOptions {
    /** ffmpeg.wasm virtual-FS input path (the pre-rendered intermediate master). Required
     *  UNLESS `concatInputs` is given (MUYB-EXPORT-PRORES-2 direct-from-source path). */
    input?: string;
    /** ffmpeg.wasm virtual-FS output path — must end in `.mov`. */
    output: string;
    width: number;
    height: number;
    /** Carry audio through losslessly (PCM) — never re-compress a master's own audio.
     *  Ignored when `concatInputs` is given (audio presence is decided per-input there). */
    hasAudio: boolean;
    /** `-profile:v` 0..5 (`PRORES_PROFILE_*`). Defaults to 4444. */
    profile?: number;
    /** Trim the intermediate master to one section/shot (frame-accurate: placed AFTER `-i`,
     *  never before — a pre-input `-ss` seeks to the nearest keyframe, not the exact second).
     *  Ignored when `concatInputs` is given — trims live per-input there instead. */
    trimStartSec?: number;
    trimEndSec?: number;
    /** MUYB-EXPORT-PRORES-2: when the cut is a plain cut (`directProResPlan` said
     *  `direct:true`), transcode STRAIGHT from the source clips via one ffmpeg concat
     *  filter instead of from a lossy VP9 intermediate. Each entry is one source clip's
     *  piece, in timeline order. `input`/`trimStartSec`/`trimEndSec` are ignored. */
    concatInputs?: ProResConcatInput[];
    /** MUYB-EXPORT-PRORES-2 review fix (hole 2): the export's own frame rate, REQUIRED
     *  when `concatInputs` is given. Mixed-fps source clips concatenated without a fixed
     *  output fps give a variable-frame-rate master — never usable as a broadcast master.
     *  Ignored on the single-input path. */
    fps?: number;
}

/** One source clip's piece for the direct (no-VP9-intermediate) concat path. */
export interface ProResConcatInput {
    /** ffmpeg.wasm virtual-FS path this clip's bytes were written to. */
    path: string;
    /** Trim start WITHIN the source file, seconds. */
    trimStartSec: number;
    /** Duration to take from the source, seconds. */
    durSec: number;
    /** Whether this input has an audio stream to carry through (muted/no-stream clips
     *  still take a silent slot when another piece in the same concat HAS audio, so the
     *  track count stays consistent across the whole concat). */
    hasAudio: boolean;
}

/**
 * Build the full ffmpeg.wasm argv for transcoding a pre-rendered intermediate
 * (the mediabunny-rendered MP4/WebM master `renderTimelineWeb` already produces)
 * into a ProRes `.mov`. ONE function — the Export panel and any future AD
 * export tool must call this, never hand-roll a second arg list. Also builds the
 * direct-from-source concat form when `opts.concatInputs` is given.
 */
export function buildProResEncoderArgs(opts: ProResEncoderOptions): string[] {
    if (!opts.output.toLowerCase().endsWith(`.${PRORES_CONTAINER_EXT}`)) {
        throw new Error(`buildProResEncoderArgs: output must be a .${PRORES_CONTAINER_EXT} file, got "${opts.output}"`);
    }
    const profile = opts.profile ?? DEFAULT_PRORES_PROFILE;
    if (!PRORES_PROFILE_NUMBERS.has(profile)) {
        throw new Error(`buildProResEncoderArgs: invalid ProRes profile ${profile}`);
    }
    if (opts.concatInputs && opts.concatInputs.length > 0) {
        if (!(typeof opts.fps === 'number') || !(opts.fps > 0)) {
            throw new Error('buildProResEncoderArgs: "fps" (the export\'s own frame rate) is required and must be > 0 when "concatInputs" is given.');
        }
        return buildProResConcatArgs(opts.concatInputs, opts.output, opts.width, opts.height, profile, opts.fps);
    }
    if (!opts.input) {
        throw new Error('buildProResEncoderArgs: either "input" or "concatInputs" is required.');
    }
    const pixFmt = proresPixelFormat(profile);
    const filter = buildProResFilterArgs(opts.width, opts.height, profile).join(',');
    const args = ['-i', opts.input];
    if (opts.trimStartSec != null) args.push('-ss', String(opts.trimStartSec));
    if (opts.trimEndSec != null) args.push('-to', String(opts.trimEndSec));
    args.push(
        '-vf', filter,
        '-c:v', PRORES_CODEC,
        '-profile:v', String(profile),
        '-pix_fmt', pixFmt,
        '-vendor', 'ap10',
    );
    if (opts.hasAudio) {
        args.push('-c:a', 'pcm_s16le');
    } else {
        args.push('-an');
    }
    args.push(opts.output);
    return args;
}

/**
 * MUYB-EXPORT-PRORES-2: ONE ffmpeg `-filter_complex` concat straight from N source
 * clips into prores_ks — never a hand-rolled second arg list; `buildProResEncoderArgs`
 * is the only caller. Each input is trimmed to its piece (`trim`/`atrim` +
 * `setpts`/`asetpts` to re-zero timestamps) then scaled/padded/pixel-formatted exactly
 * like the single-input path (`buildProResFilterArgs`), then concatenated in order.
 * A piece with no audio stream still gets a silent `anullsrc` slot when ANY other piece
 * in the same concat carries audio, so every `concat` leg has the same track count.
 */
function buildProResConcatArgs(
    inputs: ProResConcatInput[],
    output: string,
    width: number,
    height: number,
    profile: number,
    fps: number,
): string[] {
    const pixFmt = proresPixelFormat(profile);
    // Review fix hole 2: `setsar=1` (a differing sample-aspect-ratio makes ffmpeg's concat
    // filter refuse the legs — "Input link parameters do not match") + `fps=<export fps>`
    // (mixed-fps source clips give a variable-frame-rate master otherwise) on every video
    // leg, CONCAT PATH ONLY — the single-input path's filter args are untouched.
    const filterStages = `${buildProResFilterArgs(width, height, profile).join(',')},setsar=1,fps=${fps}`;
    // Review fix hole 3: every audio leg (real or silent) ends in the SAME sample rate/format/
    // layout so a concat never mixes e.g. 44.1kHz mono real audio with 48kHz stereo anullsrc.
    const audioFormatStage = 'aresample=48000,aformat=sample_fmts=s16:channel_layouts=stereo';
    const anyAudio = inputs.some((i) => i.hasAudio);

    const args: string[] = [];
    for (const inp of inputs) args.push('-i', inp.path);

    const filterParts: string[] = [];
    const concatLabels: string[] = [];
    inputs.forEach((inp, i) => {
        const vLabel = `v${i}`;
        filterParts.push(
            `[${i}:v]trim=start=${inp.trimStartSec}:duration=${inp.durSec},setpts=PTS-STARTPTS,${filterStages}[${vLabel}]`,
        );
        concatLabels.push(`[${vLabel}]`);
        if (anyAudio) {
            const aLabel = `a${i}`;
            if (inp.hasAudio) {
                filterParts.push(
                    `[${i}:a]atrim=start=${inp.trimStartSec}:duration=${inp.durSec},asetpts=PTS-STARTPTS,${audioFormatStage}[${aLabel}]`,
                );
            } else {
                filterParts.push(
                    `anullsrc=channel_layout=stereo:sample_rate=48000:duration=${inp.durSec},${audioFormatStage}[${aLabel}]`,
                );
            }
            concatLabels.push(`[${aLabel}]`);
        }
    });
    const outLabels = anyAudio ? '[outv][outa]' : '[outv]';
    filterParts.push(`${concatLabels.join('')}concat=n=${inputs.length}:v=1:a=${anyAudio ? 1 : 0}${outLabels}`);

    args.push('-filter_complex', filterParts.join(';'), '-map', '[outv]');
    if (anyAudio) args.push('-map', '[outa]');
    args.push(
        '-c:v', PRORES_CODEC,
        '-profile:v', String(profile),
        '-pix_fmt', pixFmt,
        '-vendor', 'ap10',
    );
    if (anyAudio) {
        args.push('-c:a', 'pcm_s16le');
    } else {
        args.push('-an');
    }
    args.push(output);
    return args;
}

/** Human-readable size, e.g. `2.3 GB` / `480 MB` — the ONE formatter for export warnings. */
export function formatBytesHuman(bytes: number): string {
    if (!(bytes >= 0)) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let v = bytes;
    let i = 0;
    while (v >= 1024 && i < units.length - 1) {
        v /= 1024;
        i++;
    }
    const digits = v >= 100 || i === 0 ? 0 : v >= 10 ? 1 : 2;
    return `${v.toFixed(digits)} ${units[i]}`;
}

/** Apple ProRes target data rates at 1920x1080/29.97fps, in Mbps — Apple ProRes White
 *  Paper, Table 3 ("Target Data Rates"): https://www.apple.com/final-cut-pro/docs/Apple_ProRes_White_Paper.pdf
 *  Scaled by pixel count for other resolutions in `estimateProResBytes`; never a flat
 *  one-size-fits-all band across profiles. */
export const PRORES_TARGET_MBPS_1080P: Record<number, number> = {
    [PRORES_PROFILE_PROXY]: 45,
    [PRORES_PROFILE_LT]: 102,
    [PRORES_PROFILE_422]: 147,
    [PRORES_PROFILE_HQ]: 220,
    [PRORES_PROFILE_4444]: 330,
    [PRORES_PROFILE_4444_XQ]: 500,
};

/**
 * Estimate a ProRes export's size BEFORE encoding, scaled from the Apple white-paper
 * 1080p target rate for the given profile by pixel count. Never under-warns — these are
 * the paper's own stated target rates, not a soft minimum.
 */
export function estimateProResBytes(
    durationSec: number,
    width: number,
    height: number,
    profile: number = DEFAULT_PRORES_PROFILE,
): number {
    if (!(durationSec > 0)) return 0;
    const mbps = PRORES_TARGET_MBPS_1080P[profile] ?? PRORES_TARGET_MBPS_1080P[DEFAULT_PRORES_PROFILE];
    const bytesPerSec1080p = (mbps * 1_000_000) / 8;
    const pixelScale = (width * height) / BASE_PIXELS_1080P;
    return Math.round(durationSec * bytesPerSec1080p * pixelScale);
}

export interface ProResSplitDecision {
    /** true = the job must be rendered as one file per section instead of one master. */
    split: boolean;
    reason: string;
    /** Per-section byte estimates, present only when a sections list was given. */
    perSection?: Array<{ id: string; bytes: number }>;
    /** true = even ONE section alone is over budget — nothing this function can do
     *  shrinks it further; the caller must refuse loudly rather than silently truncate. */
    unsplittable?: boolean;
}

/**
 * Decide whether a ProRes export must be split by section to fit the browser's
 * memory budget. Pure — the Export panel's warning text and the actual render
 * loop both call this so they can never disagree about what's about to happen.
 */
export function decideProResSplit(
    totalBytes: number,
    budgetBytes: number,
    sections: ProResSection[],
    durationSec: number,
): ProResSplitDecision {
    if (totalBytes <= budgetBytes) {
        return { split: false, reason: `Estimated ${formatBytesHuman(totalBytes)} fits the ${formatBytesHuman(budgetBytes)} budget.` };
    }
    if (sections.length <= 1 || !(durationSec > 0)) {
        return {
            split: false,
            unsplittable: true,
            reason: `Estimated ${formatBytesHuman(totalBytes)} exceeds the ${formatBytesHuman(budgetBytes)} budget and there is only one section — cannot split further. Pick a shorter range or lower resolution.`,
        };
    }
    const bytesPerSec = totalBytes / durationSec;
    const perSection = sections.map((s) => ({ id: s.id, bytes: Math.round(bytesPerSec * Math.max(0, s.endSec - s.startSec)) }));
    const worstSection = perSection.reduce((max, s) => Math.max(max, s.bytes), 0);
    if (worstSection > budgetBytes) {
        return {
            split: true,
            perSection,
            unsplittable: true,
            reason: `Estimated ${formatBytesHuman(totalBytes)} exceeds the ${formatBytesHuman(budgetBytes)} budget — even the largest single section (${formatBytesHuman(worstSection)}) is still over budget. Pick a shorter range or lower resolution.`,
        };
    }
    return {
        split: true,
        perSection,
        reason: `Estimated ${formatBytesHuman(totalBytes)} exceeds the ${formatBytesHuman(budgetBytes)} budget — splitting into ${sections.length} per-section files.`,
    };
}

/** The owner's honest note, verbatim — shown in the Export panel next to ProRes. */
export const PRORES_HONEST_NOTE =
    "ProRes keeps everything the clips have — it can't add quality the clips never had.";

/**
 * Review fix hole 1 (LOUD ERRORS) — the ONE check every ProRes encode pass through
 * before its bytes are trusted. ffmpeg.wasm's `exec()` returns a non-zero code on a
 * failed encode, and `readFile()` can still hand back something that isn't real/complete
 * video — never save either as a finished export (house law: never a silent catch behind
 * a green success state).
 */
export function assertEncodedOutput(code: number, bytes: unknown, label: string): Uint8Array {
    if (code !== 0) {
        throw new Error(`ProRes export: the encoder failed on "${label}" (code ${code}).`);
    }
    if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
        throw new Error(`ProRes export: the encoder made an empty file for "${label}".`);
    }
    return bytes;
}

/**
 * Review fix hole 3 (INTERMEDIATE QUALITY) — the ProRes master is transcoded from an
 * intermediate VP9 master made by `renderTimelineWeb`, not from the user's H.264/VP9
 * export quality slider: a ProRes broadcast master must never be built from a
 * low-quality intermediate just because the director was exporting a quick H.264 proxy
 * earlier in the session. Forces `quality` to the highest bitrate `renderTimelineWeb`'s
 * VP9 path supports (its own slider max in ExportModal.tsx) regardless of what's on `settings`.
 */
export const PRORES_INTERMEDIATE_VP9_MBPS = 20; // matches the VP9 quality slider's max (ExportModal.tsx)

export function proresIntermediateSettings<T extends { quality: number }>(settings: T): T {
    return { ...settings, quality: PRORES_INTERMEDIATE_VP9_MBPS };
}

/* ═══════════════════════════════════════════════════════════════
   MUYB-EXPORT-PRORES-2: direct-from-source plan (no VP9 intermediate).

   PURE — no DOM/ffmpeg import here. `transitionAt`/`textLayersAt`/`activeLetterboxAt`
   are imported straight from `web-export.ts` (never re-implemented) so this plan can
   never disagree with what `renderTimelineWeb`'s own compositing would have drawn.
   ═══════════════════════════════════════════════════════════════ */

/** "No gaps > 1 frame" — a conservative generic threshold (1 frame at a worst-case 24fps);
 *  real gaps in a test/bug are always far larger than this, so the exact fps doesn't matter. */
const DIRECT_GAP_TOLERANCE_SEC = 1 / 24;
/** Tiny epsilon so start/end samples land just inside a clip's own span, never exactly on
 *  its boundary with the neighbor (which could sample the WRONG clip's frame). */
const DIRECT_SAMPLE_EPS_SEC = 1e-4;

export interface DirectProResRange {
    startSec: number;
    endSec: number;
}

export interface DirectProResPiece {
    /** Identity — never an array position. */
    clipId: string;
    /** Where in the SOURCE file this piece starts, seconds. */
    srcStartSec: number;
    /** How much of the source to take, seconds. */
    durSec: number;
}

export type DirectProResPlan =
    | { direct: true; pieces: DirectProResPiece[] }
    | { direct: false; reason: string };

export interface DirectProResPlanInput {
    clips: WebExportClip[];
    tracks: Track[];
    subtitles: unknown[];
    letterbox: unknown | null;
}

function fmtTimecode(sec: number): string {
    const safe = Math.max(0, sec);
    const m = Math.floor(safe / 60);
    const s = Math.floor(safe % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Decide whether the cut inside `range` is a plain cut that ffmpeg can build straight
 * from the SOURCE clips, with no lossy VP9 intermediate in between. `direct:true` only
 * when: exactly one VISIBLE video track holds clips in the range; every one of them is
 * a plain video clip (no image/text/adjustment clip, no transition, no color
 * correction/wipe, no title, no letterbox); no subtitles; no static letterbox; the clips
 * touch end-to-end (no gap bigger than ~1 frame, no overlap); every clip is at its
 * default speed/opacity/flip/reversed/effects; and the sound plan carries exactly these
 * clips' own audio at default volume/speed (never a separate mix). Otherwise
 * `{direct:false, reason}` with a plain-words reason. Pieces are ordered by timeline
 * START time and keyed by clip id — the SAME clips given in any array order produce the
 * SAME plan.
 */
export function directProResPlan(input: DirectProResPlanInput, range: DirectProResRange): DirectProResPlan {
    const { clips, tracks, subtitles, letterbox } = input;
    const { startSec, endSec } = range;

    if (!(endSec > startSec)) {
        return { direct: false, reason: 'the export range is empty' };
    }
    if (Array.isArray(subtitles) && subtitles.length > 0) {
        return { direct: false, reason: 'subtitles are burned into the picture' };
    }
    if (letterbox) {
        return { direct: false, reason: 'a letterbox is set' };
    }

    const overlapping = clips.filter((c) => c.startTime < endSec && c.startTime + c.duration > startSec);
    const videoClips = overlapping.filter((c) => c.type === 'video');
    if (videoClips.length === 0) {
        return { direct: false, reason: 'there is nothing on a video track in this range' };
    }

    const videoTrackIndices = Array.from(new Set(videoClips.map((c) => c.trackIndex)));
    const visibleVideoTrackIndices = videoTrackIndices.filter((i) => tracks[i]?.enabled !== false);
    if (visibleVideoTrackIndices.length === 0) {
        return { direct: false, reason: 'the video track holding these clips is hidden' };
    }
    if (visibleVideoTrackIndices.length > 1) {
        return { direct: false, reason: `clips are spread across ${visibleVideoTrackIndices.length} visible video tracks` };
    }
    const trackIndex = visibleVideoTrackIndices[0];
    const trackClips = videoClips.filter((c) => c.trackIndex === trackIndex);

    // Any OTHER kind of clip on a visible track in range (image/text/adjustment) sits
    // on top of (or beside) the cut — never direct.
    const otherVisible = overlapping.filter((c) => c.type !== 'video' && tracks[c.trackIndex]?.enabled !== false);
    if (otherVisible.length > 0) {
        const kind = otherVisible[0].type;
        const reason = kind === 'text'
            ? `a title is on top at ${fmtTimecode(otherVisible[0].startTime)}`
            : kind === 'adjustment'
                ? `an adjustment layer is on top at ${fmtTimecode(otherVisible[0].startTime)}`
                : `a ${kind} clip is on top at ${fmtTimecode(otherVisible[0].startTime)}`;
        return { direct: false, reason };
    }

    // Order by timeline START time — identity by id, never array position; the same
    // clips in a different array order must produce the same plan.
    const ordered = [...trackClips].sort((a, b) => a.startTime - b.startTime);

    for (let i = 1; i < ordered.length; i++) {
        const gap = ordered[i].startTime - (ordered[i - 1].startTime + ordered[i - 1].duration);
        if (gap > DIRECT_GAP_TOLERANCE_SEC) {
            return { direct: false, reason: `the cut has a gap at ${fmtTimecode(ordered[i - 1].startTime + ordered[i - 1].duration)}` };
        }
        if (gap < -DIRECT_GAP_TOLERANCE_SEC) {
            return { direct: false, reason: `clips overlap at ${fmtTimecode(ordered[i].startTime)}` };
        }
    }

    for (const c of ordered) {
        if ((c.speed ?? 1) !== 1) return { direct: false, reason: `the clip's speed is changed at ${fmtTimecode(c.startTime)}` };
        if ((c.opacity ?? 100) !== 100) return { direct: false, reason: `the clip's opacity is changed at ${fmtTimecode(c.startTime)}` };
        if (c.flipH || c.flipV) return { direct: false, reason: `the clip is flipped at ${fmtTimecode(c.startTime)}` };
        if (c.reversed) return { direct: false, reason: `the clip plays in reverse at ${fmtTimecode(c.startTime)}` };
        const effects = c.source?.effects;
        if (effects && effects.length > 0) return { direct: false, reason: `an effect is applied at ${fmtTimecode(c.startTime)}` };
    }

    // Transition/color-correction/wipe/title/letterbox check — sampled at each clip's
    // start, middle and end, through the SAME functions the renderer uses so this plan
    // can never disagree with what would actually be drawn.
    for (const c of ordered) {
        const clipStart = Math.max(c.startTime, startSec);
        const clipEnd = Math.min(c.startTime + c.duration, endSec);
        if (!(clipEnd > clipStart)) continue;
        const mid = (clipStart + clipEnd) / 2;
        const t0 = Math.min(clipStart + DIRECT_SAMPLE_EPS_SEC, clipEnd);
        const t2 = Math.max(clipEnd - DIRECT_SAMPLE_EPS_SEC, clipStart);
        for (const t of [t0, mid, t2]) {
            const frame = transitionAt(clips, tracks, t);
            if (frame.layers.length !== 1 || frame.layers[0].clip.id !== c.id) {
                return { direct: false, reason: `the cut has a transition at ${fmtTimecode(t)}` };
            }
            if (frame.layers[0].filterCss || frame.layers[0].clipPathCss) {
                return { direct: false, reason: `color correction or a wipe is applied at ${fmtTimecode(t)}` };
            }
            if (textLayersAt(clips, tracks, t).length > 0) {
                return { direct: false, reason: `a title is on top at ${fmtTimecode(t)}` };
            }
            if (activeLetterboxAt(clips, tracks, t)) {
                return { direct: false, reason: `a letterbox is applied at ${fmtTimecode(t)}` };
            }
        }
    }

    // Sound: direct is allowed only when the sound plan is exactly these clips' own
    // audio at default volume/speed, never a separate mix.
    const sp = soundPlan(clips, tracks);
    const relevantSound = sp.filter((e) => e.start < endSec && e.start + e.duration > startSec);
    const orderedIds = new Set(ordered.map((c) => c.id));
    for (const e of relevantSound) {
        if (!orderedIds.has(e.clipId) || e.volume !== 1 || e.speed !== 1 || e.reversed) {
            return { direct: false, reason: 'the sound has its own mix' };
        }
    }

    const pieces: DirectProResPiece[] = ordered.map((c) => {
        const clipStart = Math.max(c.startTime, startSec);
        const clipEnd = Math.min(c.startTime + c.duration, endSec);
        return {
            clipId: c.id,
            srcStartSec: c.trimStart + (clipStart - c.startTime),
            durSec: clipEnd - clipStart,
        };
    });

    return { direct: true, pieces };
}
