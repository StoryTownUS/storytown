/* ═══════════════════════════════════════════════════════════════
   Segments — a timed stretch of the film where the director says what
   should happen (the owner + Axon, 2026-10-16).

   Edit-first path: the TIMELINE is the order. A segment is born from
     (a) a piece of sound  → "Make a shot for this sound" (sound → video), or
     (b) an empty stretch  → "New segment here" (words / picture → video).
   It sits on a video track over that exact range (drawn as a dashed placeholder,
   NOT a clip — so playback/export never meet a clip with no media). When a result
   comes back it becomes a real clip on that range, and every later result is a
   new TAKE of that clip (the editor's own take system). Nothing is overwritten.

   In Muybridge a segment opens as a card bound by id (never by position).

   Pure functions only — the store (src/stores/segment-store.ts) persists them.
   ═══════════════════════════════════════════════════════════════ */

import type { Job } from './capability-map';
import { fitLength, findPickModel, plainModelName, type JobSpec } from './capability-map';
import { engineFromIdWords } from './engine-names';
import { CAPABILITY_MAP as RESEARCH_MAP } from './capability-map.data';
import type { ModelCapability } from './capability-map';
import { shotModeFor, shotInputsOf } from './shot-mode';

export type SegmentSourceKind = 'words' | 'picture' | 'sound' | 'video';

export interface SegmentSource {
    kind: SegmentSourceKind;
    /** the timeline clip it came from (sound / video), by id */
    clipId?: string;
    /** the asset (picture, sound file, video) by id */
    assetId?: string;
    /** seconds INTO the source media this segment uses (for sound/video sources) */
    sourceIn?: number;
}

export type SegmentStatus = 'empty' | 'generating' | 'done' | 'failed';

/** Lost-clip fix (Muybridge side, t_f88a92d1): a take submitted to the provider but not yet
 *  landed when OUR poll loop gave up — the provider job is already running and already BILLED.
 *  `status` stays 'generating' while this is set (never 'failed' — the AD/card must never say
 *  the shot failed just because we're still waiting); resume polls `pollToken` via
 *  `/api/studio-bridge` (`mode:'poll'`) and lands the clip through the SAME finish path a normal
 *  run uses, clearing this field in the SAME store write that lands the result or the real
 *  failure — so a duplicate/concurrent resume tick sees nothing to do (no double-write, no
 *  double-bill). Lives on the SEGMENT (keyed by id, never array position) — a shot only ever
 *  has one take in flight. */
export interface PendingTakeJob {
    jobId: string;
    pollToken: string;
    manifestId: string;
    modelId?: string;
    /** The maker's own plain name for the engine (`provider.name`, e.g. "MiniMax H3 Max") —
     *  what the director reads in toasts and take Settings. Absent on a job saved before this
     *  field existed; callers fall back to `modelId`/`manifestId` (see `pendingEngineName`). */
    engineName?: string;
    /** Plain sentence for the UI — never "check your dashboard", never "failed". */
    message: string;
    /** true = this pending job is a NEW TAKE on an existing clip; false = the shot's first take. */
    isNewTake: boolean;
    /** ms epoch this pending state started (informational only). */
    startedAt: number;
    /** UPRES LADDER: extra take-settings rows the landed take carries (a native finish: "Finished from" …). */
    takeRows?: Record<string, string>;
}

/** A take the maker MADE (and billed) that StoryTown couldn't download/save. The maker's own
 *  result address is kept so "Try saving again" re-downloads it — never a second paid run.
 *  Maker addresses expire (Higgsfield: 7 days), so this is a stop-gap, not durable media. */
export interface UnsavedTake {
    /** The maker's result URL (https) — NOT a durable value; saved via keepResult on retry. */
    url: string;
    engineName: string;
    /** Plain reason the save failed (shown under the card). */
    reason: string;
    madeAt: number;
}

export interface Segment {
    id: string;
    /** '' = a DRAFT: a shot card on the canvas that isn't on the timeline yet (Drafts lane) */
    timelineId: string;
    /** target video track, by the track's id (identity by id, never index) */
    trackId: string;
    start: number;     // seconds on the timeline
    duration: number;  // seconds
    job: Job;
    /** The user PICKED this job from the card's job menu. A picked job WINS: the canvas
     *  wiring pass may still FILL a job (text→image→first-last→keyframes as pictures are
     *  wired) while the user has not chosen one, but once they have, wiring must not
     *  rewrite it back (t_3c7f5513). Cleared when an INPUT door (the frame slots) changes
     *  the job itself, so inputs can drive again. */
    jobPicked?: true;
    source: SegmentSource;
    prompt: string;
    /** "@Sal" picks in the prompt → Story Bible entries BY ID (lib/bible-mentions), so a renamed entry
     *  still resolves. Read at run time by use-segment-runner (mentionWords). */
    mentions?: import('@/lib/bible-mentions').MentionLink[];
    /** "manifestId|modelId" picked in the card; empty = best available */
    modelPick?: string;
    /** the real clip once the first take landed */
    clipId?: string;
    /** clip-move: the clip this card made, while it is OFF the timeline (cut, deleted). Set by
     *  `reconcileWithClips` when the clip leaves; `relinkLostCards` re-points the card when that id comes
     *  back (cut + paste keeps the id, Ctrl+Z of a cut). */
    lostClipId?: string;
    /** clip-move: the asset (the take set) of the clip this card made — stamped by `reconcileWithClips`
     *  while linked, so a card that lost its clip can find the ONE clip of the same take with no card. */
    takeAssetId?: string;
    status: SegmentStatus;
    error?: string;
    /** A loud, non-fatal note from a LINK (e.g. a picture that couldn't be kept as firstKey — never a
     *  blob: URL). The caller toasts it; cleared on the next successful edit. */
    mediaWarning?: string;
    /** shots split from one long segment share this id */
    groupId?: string;
    /** The director BROKE the shot↔sound link (Premiere's Unlink): the source keeps the
     *  clip id, but Delete no longer takes the sound piece with the shot. Absent = linked
     *  (see `isSoundLinked`). t_67a9f769. */
    soundUnlinked?: boolean;
    /** stable-shot-names (owner 2026-11-27): the plain name this shot got ONCE ("C", sound "SB") — kept when shots are
     *  added / moved, never handed to another shot. A storyboard code (1A) still wins over it. Absent = not given yet. */
    shotLetter?: string;
    createdAt: number;
    updatedAt: number;

    /* ── Output-node extras (2026-10-17 merge) — moved off the old 800px Output node into
       the Properties panel. Only shown there when the chosen model's capability-map entry
       supports them (see SegmentSettings `supportsFor`). Never required to make a shot. ── */
    /** Reference images (Ingredients) — durable media keys, never a blob: URL. On a model with a reference mode
     *  they drive the shot's mode (lib/shot-mode). */
    refKeys?: string[];
    /** THE SHOT'S MODE FOLLOWS ITS INPUTS (owner GO 2026-11-14): a sound given in Properties / by the AD (durable
     *  MediaKey, never blob:) — the shot's audio input when it isn't linked to a timeline sound clip. */
    inputAudioKey?: string;
    /** …and a source video given in Properties / by the AD (durable MediaKey) — drives the reference / video mode. */
    inputVideoKey?: string;
    /** S25: how a shot that makes a Storyboard shot starts — its picture as first frame, or the package's ingredients.
     *  Absent = the default (First frame when the storyboard shot has a picture). lib/shot-video-plan. */
    startFrom?: 'first-frame' | 'ingredients';
    /** S25: the Storyboard shot (ShotRow id) this video makes, when linked by id (the AD's pictureShotId) — a storyboard
     *  shot with no picture yet can still start from its Ingredients. Absent = found by its picture (pictureId / key). */
    shotRowId?: string;
    /** S25: the plan signature whose skips the director accepted (the skip-ask shows once per shot+model+package). */
    packageAccepted?: string;
    /** Structure guidance from a reference clip. '' = off. */
    unionMode?: '' | 'depth' | 'canny' | 'pose';
    unionStrength?: number;
    /** Durable media key of the reference clip driving Union control. */
    unionClipKey?: string;
    /** Drawn motion path(s) — generation not wired yet (carried over from Output node). */
    motionTrack?: { paths: unknown[]; strength: number; smoothing: number; target: 'camera' | 'subject' };
    /** Inpaint/outpaint mask + prompt — generation not wired yet (carried over from Output node). */
    inpaint?: { maskDataUrl: string; strokes?: unknown[]; mode: 'inpaint' | 'outpaint'; replacePrompt: string };
    /** true (default) = model picks the length; false = `duration` is pinned manually. */
    durationAuto?: boolean;
    /** Native audio toggle, where the chosen model's audioMode is 'optional'. */
    syncAudio?: boolean;
    /** Durable media key of a reference audio clip (voice/music → lip-sync). */
    referenceAudioKey?: string;
    cameraMotion?: string;
    negativePrompt?: string;
    seed?: string;
    /** The shot's Style LoRA (read ONLY through lib/project-lora `shotLora`): unset = the project default; 'none' = the
     *  director picked None; 'bible:<entry id>' = a project LoRA; '<folder>/<name>.safetensors' = a GPU file (old shots). */
    styleLora?: string;
    /** Strength of the Style LoRA (your GPU's LoraLoaderModelOnly). Unset = Lightricks' default 1.0 (STYLE_LORA_DEFAULT_STRENGTH). */
    styleLoraStrength?: number;
    /** How hard the model rewrites/expands our prompt before rendering, where the chosen
     *  model exposes it. Owner rule 2026-10-22: any model-side rewrite is a VISIBLE choice,
     *  default OFF. Forwarded as providerOptions.promptRewrite; only sent when the model
     *  supports it. Unset = the panel's own default — 'off' where the model has a real off
     *  switch (Wan 3.0), 'fast'/'low' where it can't be fully off (Seedream Edit, FLUX 3 Max). */
    promptRewrite?: 'off' | 'on' | 'low' | 'high' | 'balanced' | 'quality';
    /** Prompt strength — the model's own adherence number, in that model's units (Kling 3 `cfg_scale`
     *  0–1, LTX 2.5 audio-to-video `guidance_scale` 1–20). The panel offers it as a slider centred on
     *  the maker's default; unset = the maker's default (we send nothing). Forwarded as
     *  providerOptions.promptStrength; each manifest reads only its own key. Owner rule 2026-10-22. */
    promptStrength?: number;
    /** Shot format (Properties → Format). Missing = the film's own (Format & Look in the header). */
    aspect?: string;
    /* Voice-over settings (2026-10-18, Properties → Voice). ElevenLabs v3 via fal: voice name + speed + stability;
       OpenAI: voice + speed + quality (tts-1-hd / tts-1). Empty = the model's default. */
    voiceId?: string;
    /** First / last picture set in Properties (Bin pick or drag from the Bin) — durable media keys, never blob:.
     *  When set they are used instead of a picture wired on the canvas (2026-10-18). */
    /** H-RT-25 (2026-11-13): the picture key this shot's CLIP was made from, kept when its first-frame picture is unlinked
     *  (`firstKey` cleared) — the clip is still on the timeline, so its storyboard shot keeps its gold play-order cable.
     *  Stamped by the segment store's `update` (keepMadeFrom); read only by `onTimelineShotIndexes`. */
    madeFromKey?: string;
    firstKey?: string;
    lastKey?: string;
    /** The storyboard picture card that drives this shot's first frame, by ID (shot-N) — identity by id,
     *  never array position. Set by Create shots; cleared by Unlink picture (one action, two doors). */
    pictureId?: string;
    voiceSpeed?: number;
    voiceStability?: number;
    voiceQuality?: 'tts-1-hd' | 'tts-1';
    resolution?: '480p' | '720p' | '1080p' | '1440p' | '4k';
    /** LTX-1: the exact pixels asked for this shot ("1280×704"). Your GPU makes them (snapped to 32); a cloud door
     *  makes its nearest size and says so before the run. Read as `seg.size ?? seg.resolution` by every videoCell caller. */
    size?: string;
    /** Shot encode quality — standard (faster/smaller) or high (default). fal's enum; other providers ignore it. */
    bitrateMode?: 'standard' | 'high';
    /** UPRES LADDER (owner 2026-12-08): the size picker's "Draft" row on an engine with a MAKER draft (Seedance 2.5 480p,
     *  FLUX 3 720p) — the run sends the maker's draft switch and the take keeps what its finish needs (lib/maker-draft).
     *  Picking any other size clears it (SegmentSettings sizePatch). Not `isDraft` (that is an unplaced shot card). */
    makerDraft?: boolean;
    /** DEPRECATED (owner v1.98): there is no take length — a take slices exactly the shot's
     *  own length. Legacy saved values are ignored everywhere; kept on the type only so old
     *  persisted segments still parse. */
    takeLengthSec?: number;
    /** When not false, append "The music drives the motion…" to the prompt. Default true. */
    beatSync?: boolean;
    fps?: number;
    /** DFR (Fidelity) engine only: 2 = the "save memory" 4K path (dfr_api `spatial`); absent = normal. */
    dfrSpatial?: 2;
    /** Rewrite the words into a fuller cinematic prompt before sending (Properties → Shot). */
    enhancePrompt?: boolean;
    /** Your GPU: the director's maker-setting choices, per recipe id (src/lib/maker-choices.ts). Absent key = maker default. */
    makerChoices?: Record<string, import('./maker-settings').MakerChoices>;
    /** Migration only (#merge-output-segments): the finished Output node's own video/poster,
     *  for an Output that had no timeline clip yet (never placed/ran via the editor). Read by
     *  the card as a fallback when there's no `clipId` to resolve media from. */
    migratedVideoKey?: string;
    migratedPosterKey?: string;

    /* ── Card KF-3: three or more pictures on one shot = a Keyframes shot. Owner 2026-10-22:
       "if you attach at least three pictures, now you know that this is a keyframe because
       there is no other way you can put three pictures into the same shot." ──
       The pictures the shot travels through, in time order: `at` = seconds from the shot's
       own start. Durable media keys ONLY (`firstKey`/`lastKey` convention — a `MediaKey`,
       never a `blob:` URL). Up to 10 (the models' own cap); the first is at 0 and the last
       at the shot's end, so it is always at least as informative as firstKey+lastKey. */
    keyframes?: { key: string; at: number }[];

    /** Lost-clip fix (Muybridge side): set the moment a take's provider call comes back
     *  `pending:true` (our poll loop gave up, provider job still running + already billed).
     *  See `PendingTakeJob` above. Absent = no take currently in flight on this shot. */
    pendingJob?: PendingTakeJob;
    /** Made but not saved (see `UnsavedTake`). Absent = nothing waiting to be saved. */
    unsavedTake?: UnsavedTake;
    /** VIDEO-GRID: a paid video run in flight — the engine words (video-cell) + when it started. The shot card
     *  and the AD's progress line say "<engine> · 2m 10s · making". Cleared when the run lands or fails. */
    running?: { engine: string; startedAt: number };

    /** TOOLS-A (2026-11-07): the timeline clip's version history — Tools results, never lost.
     *  "Version 0" (the original clip) is synthesized into this list the first time a tool result
     *  is added, so the menu always reads "Original" first. Absent/empty = nothing has ever run a
     *  tool on this clip (the clip IS the original — no badge). Every version maps 1:1 onto one of
     *  the clip asset's OWN `takes[]` (identity: `takeIndex`) — reusing the take system is how a
     *  version survives a reload for free (ltx-persist already persists every take as a MediaKey).
     *  Mutate ONLY through `addSegmentVersionEntry`/`setCurrentSegmentVersion` (pure) via the doors
     *  `addSegmentVersion`/`setSegmentVersion` (muybridge-handle.ts) — never push/splice by hand. */
    versions?: SegmentVersion[];
    /** The version id the clip is currently showing. Absent = the plain clip/current take (no
     *  tool version picked yet) even when `versions` is non-empty (e.g. right after an Undo). */
    currentVersionId?: string;
}

/** One entry in a segment's version history (TOOLS-A). Permanent id, never array position. */
export interface SegmentVersion {
    id: string;
    /** Index into the clip's asset `takes[]` — where the actual media lives (durable via
     *  ltx-persist's takeKeys; never duplicated here). */
    takeIndex: number;
    /** The durable MediaKey this version shows — never a `blob:` URL (house law). */
    mediaKey: string;
    /** Plain words, e.g. "Merge v2 · Rosie's diner". */
    name: string;
    /** Who/what made it: 'original', a tool's name, or the AD. */
    madeBy: string;
    /** ms epoch. */
    at: number;
}

/** Result of a create helper: a segment, or a plain reason it can't be made. */
export type MakeResult = { ok: true; segment: Segment } | { ok: false; error: string };

export interface TrackLike { id: string; kind?: string; type?: string }
export interface ClipLike { id: string; trackIndex: number; startTime: number; duration: number; type: string; assetId?: string | null; trimStart?: number; speed?: number;
    /** the clip's name from an XML / FCPXML import (vendor `importedName`) */ importedName?: string; asset?: { prompt?: string } | null }

const EPS = 1e-3;

export function newSegmentId(): string {
    return `seg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function newSegmentVersionId(): string {
    return `ver-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** TOOLS-A, pure (tested): add a version and make it current. Identity by id, never position.
 *  `original` (the clip's media BEFORE this call, read by the caller from the live clip) is
 *  synthesized as version 0 the FIRST time this runs on a segment — so the menu always has an
 *  "Original" to go back to, even though nothing ever asked for one explicitly. On every later
 *  call `original` is ignored (there is already one in the list). */
export function addSegmentVersionEntry(
    seg: Segment,
    entry: { mediaKey: string; name: string; madeBy: string; takeIndex: number;
        /** take-no-switch (owner 2026-12-10): add the take WITHOUT making it the shown one (a Change it result). */
        keepShown?: boolean },
    original?: { mediaKey: string; takeIndex: number } | null,
): { segment: Segment; version: SegmentVersion } {
    const existing = seg.versions ?? [];
    const base: SegmentVersion[] = existing.length === 0 && original
        ? [{ id: newSegmentVersionId(), takeIndex: original.takeIndex, mediaKey: original.mediaKey, name: 'Original', madeBy: 'original', at: seg.createdAt }]
        : existing;
    const version: SegmentVersion = { id: newSegmentVersionId(), takeIndex: entry.takeIndex, mediaKey: entry.mediaKey, name: entry.name, madeBy: entry.madeBy, at: Date.now() };
    const versions = [...base, version];
    const currentVersionId = entry.keepShown ? (seg.currentVersionId ?? (base !== existing ? base[0].id : undefined)) : version.id;
    return { segment: { ...seg, versions, currentVersionId, updatedAt: Date.now() }, version };
}

/** TOOLS-A, pure (tested): switch which version is current. Returns null when that version id
 *  is no longer in the list (the caller reports a loud error — never a silent no-op/black clip). */
export function setCurrentSegmentVersion(seg: Segment, versionId: string): Segment | null {
    const v = (seg.versions ?? []).find((x) => x.id === versionId);
    if (!v) return null;
    return { ...seg, currentVersionId: v.id, updatedAt: Date.now() };
}

/** TOOLS-A review fix: identity by MEDIA, never by takes[] position. A version's `takeIndex` is
 *  only a hint — takes can be deleted (vendor `editor-actions.ts`'s `asset.takes.filter((_, i) =>
 *  i !== takeIndex)`), which shifts every later index. This finds which take (if any) holds
 *  `mediaKey` RIGHT NOW by resolving each take's live `path` through the caller's OWN resolver
 *  (ltx-persist's `pathKeys` map behind `liveMediaKeyFor`, or a test stub) — never by trusting the
 *  stored index. Returns null when no take currently holds that key (deleted, or unresolved) —
 *  the caller must report a loud error, never guess by position. Pure: no DOM, no store. */
export function findTakeIndexForMediaKey(
    takes: { path: string }[],
    mediaKey: string,
    keyForPath: (path: string) => string | null,
): number | null {
    for (let i = 0; i < takes.length; i++) {
        if (keyForPath(takes[i].path) === mediaKey) return i;
    }
    return null;
}

/** Versions newest-first, for the badge menu (plan: "every version newest-first", Original stays
 *  wherever it sorts by `at` — in practice first, since it carries the segment's own createdAt). */
export function segmentVersionsNewestFirst(seg: Segment): SegmentVersion[] {
    return [...(seg.versions ?? [])].sort((a, b) => b.at - a.at);
}

/** rehearsal 5 G8: the version a shot's clip SHOWS, numbered exactly like listClipVersions (1 = the oldest, by `at`) — the
 *  ONE number readTimeline, the export file name (S01_1J_V_v3) and the AD say. null = no versions. */
export function shownVersionNumber(seg: Pick<Segment, 'versions' | 'currentVersionId'>): { n: number; of: number } | null {
    const vs = [...(seg.versions ?? [])].sort((a, b) => a.at - b.at);
    const n = vs.findIndex((v) => v.id === seg.currentVersionId) + 1;
    return vs.length && n > 0 ? { n, of: vs.length } : null;
}

/** Video tracks only (no audio, no subtitles). */
export function isVideoTrack(t: TrackLike): boolean {
    return t.kind !== 'audio' && t.type !== 'subtitle';
}

/** Is [start, start+duration) free on this track — no clips, no other segments? */
export function rangeIsFree(
    trackIndex: number, start: number, duration: number,
    clips: readonly ClipLike[], segments: readonly Segment[], trackId: string, ignoreSegmentId?: string,
): boolean {
    const end = start + duration;
    const hitsClip = clips.some(c => c.trackIndex === trackIndex && c.startTime < end - EPS && c.startTime + c.duration > start + EPS);
    const hitsSeg = segments.some(s => s.id !== ignoreSegmentId && s.trackId === trackId && !s.clipId && s.start < end - EPS && s.start + s.duration > start + EPS);
    return !hitsClip && !hitsSeg;
}

/**
 * The video track a new segment goes on: the lowest video track (V1 first) where the whole
 * range is free. If none is free, returns null (caller offers "add a video track").
 */
export function pickVideoTrack(
    tracks: readonly TrackLike[], clips: readonly ClipLike[], segments: readonly Segment[], start: number, duration: number,
    /** matte-to-timeline: only tracks ABOVE this track index (a layer over its source clip). */
    above?: number,
): { trackIndex: number; trackId: string } | null {
    for (let i = above === undefined ? 0 : above + 1; i < tracks.length; i++) {
        const t = tracks[i];
        if (!isVideoTrack(t)) continue;
        if (rangeIsFree(i, start, duration, clips, segments, t.id)) return { trackIndex: i, trackId: t.id };
    }
    return null;
}

/** "Make a shot for this sound": a segment exactly over an audio clip (or a chosen part of it). */
export function segmentFromSound(args: {
    timelineId: string; tracks: readonly TrackLike[]; clips: readonly ClipLike[]; segments: readonly Segment[];
    audioClip: ClipLike; range?: { start: number; end: number }; prompt?: string; now?: number;
}): MakeResult {
    const { audioClip } = args;
    const clipEnd = audioClip.startTime + audioClip.duration;
    const start = Math.max(audioClip.startTime, args.range?.start ?? audioClip.startTime);
    const end = Math.min(clipEnd, args.range?.end ?? clipEnd);
    if (end - start < 0.5) return { ok: false, error: 'Pick at least half a second of sound.' };
    const spot = pickVideoTrack(args.tracks, args.clips, args.segments, start, end - start);
    if (!spot) return { ok: false, error: 'Every video track is busy there — add a video track first.' };
    const now = args.now ?? Date.now();
    return { ok: true, segment: {
        id: newSegmentId(), timelineId: args.timelineId, trackId: spot.trackId,
        start, duration: +(end - start).toFixed(4), job: 'audio-to-video',
        source: {
            kind: 'sound', clipId: audioClip.id, assetId: audioClip.assetId ?? undefined,
            sourceIn: +((audioClip.trimStart ?? 0) + (start - audioClip.startTime) * (audioClip.speed ?? 1)).toFixed(4),
        },
        prompt: args.prompt ?? '', status: 'empty', createdAt: now, updatedAt: now,
    } };
}

/** Jobs that make a picture FROM a sound: the segment sits on a VIDEO track but its SOURCE is an audio clip. */
export const SOUND_SOURCE_JOBS: ReadonlySet<Job> = new Set<Job>(['audio-to-video']);
export const jobNeedsSoundSource = (j: Job): boolean => SOUND_SOURCE_JOBS.has(j);

/** Does [s, s+d) overlap [start, start+duration), and by how much (seconds)? */
function overlapSeconds(c: ClipLike, start: number, duration: number): number {
    const clipEnd = c.startTime + c.duration;
    const end = start + duration;
    return Math.min(clipEnd, end) - Math.max(c.startTime, start);
}

/**
 * The sound clip a sound-sourced segment draws from — by explicit id, or the sound-kind clip
 * with the LARGEST overlap with [start, start+duration]. Audio clips only (never a video clip);
 * identity by id. Returns null when nothing overlaps (the caller fails LOUDLY, never silently).
 */
export function pickSoundSource(
    clips: readonly (ClipLike & { kind?: string })[],
    start: number, duration: number, soundClipId?: string,
): ClipLike | null {
    const isSound = (c: ClipLike & { kind?: string }) => (c.kind ?? c.type) === 'audio';
    if (soundClipId) {
        const c = clips.find((x) => x.id === soundClipId);
        return c && isSound(c) ? c : null;
    }
    let best: ClipLike | null = null;
    let bestOverlap = EPS;
    for (const c of clips) {
        if (!isSound(c)) continue;
        const o = overlapSeconds(c, start, duration);
        if (o > bestOverlap + EPS) { best = c; bestOverlap = o; }
    }
    return best;
}

/** SHIP R-5 (2026-11-13): THE sound an audio-to-video shot is made from — ONE answer for the AD's precheck, the
 *  pay card's length and segmentFromRange. `soundClipId` may be a sound clip's id OR a voice/music SHOT's id (what
 *  the AD naturally passes): a shot id resolves to the clip its take landed as (`shotClipOf`), never a sibling.
 *  Without an id: the sound clip with the largest overlap (EPS tolerance — 34.6–40.399 covers 34.60–40.40). */
export function soundClipFor(args: {
    clips: readonly (ClipLike & { kind?: string })[]; segments: readonly Segment[]; timelineId: string;
    start: number; duration: number; soundClipId?: string;
}): { ok: true; clip: ClipLike } | { ok: false; error: string } {
    let id = args.soundClipId;
    if (id && !args.clips.some((c) => c.id === id)) {
        const shot = args.segments.find((x) => x.id === id);
        if (shot) {
            const clipId = shotClipOf(shot, args.clips, args.segments, args.timelineId);
            if (!clipId) return { ok: false, error: `Shot "${id}" has no sound on the timeline yet (make its take first), so there is nothing to make this shot from.` };
            id = clipId;
        }
    }
    const clip = pickSoundSource(args.clips, args.start, args.duration, id);
    if (clip) return { ok: true, clip };
    if (id) return { ok: false, error: `"${args.soundClipId}" is not a sound clip on this timeline (give a sound clip id from readTimeline, or the voice/music shot's id).` };
    const end = (args.start + args.duration).toFixed(2);
    return { ok: false, error: `No sound clip on the timeline covers ${args.start.toFixed(2)}–${end} s, so there is nothing to make this shot from. Put the sound on a track first (or give its clipId).` };
}

/** Wire a segment's source from the sound clip it was made over — exactly segmentFromSound's shape. */
function soundSource(audioClip: ClipLike, start: number): SegmentSource {
    return {
        kind: 'sound', clipId: audioClip.id, assetId: audioClip.assetId ?? undefined,
        sourceIn: +((audioClip.trimStart ?? 0) + (start - audioClip.startTime) * (audioClip.speed ?? 1)).toFixed(4),
    };
}

/** Where a clip that already sits at its own timeline position starts inside its asset — the
 *  same sourceIn math as segmentFromSound (trimStart + offset into the clip × speed). LINK
 *  callers use this so a linked piece's sourceIn can never drift from a freshly made one. */
export function soundSourceIn(clip: ClipLike): number {
    return soundSource(clip, clip.startTime).sourceIn ?? 0;
}

/** "New segment here": an empty stretch on a video track (default 5 s, or a dragged range).
 *  When the job makes a picture FROM sound (audio-to-video), the source is wired to the sound clip
 *  (clipId + assetId + sourceIn) — exactly like segmentFromSound. No sound under the range → LOUD error. */
export function segmentFromRange(args: {
    timelineId: string; tracks: readonly TrackLike[]; clips: readonly (ClipLike & { kind?: string })[]; segments: readonly Segment[];
    start: number; duration?: number; trackIndex?: number; job?: Job; soundClipId?: string; now?: number;
}): MakeResult {
    const job = args.job ?? 'text-to-video';
    // KF-3b: the job's OWN length rule comes first (a keyframes shot is 5–20 s — a shorter box has
    // nowhere to put its pictures), then the universal half-second floor. Same clamp the runner uses.
    const duration = canonicalLength(job, args.duration ?? 5);
    if (duration < 0.5) return { ok: false, error: 'A segment needs at least half a second.' };
    const sound = isSoundJob(job);
    // A picture-from-sound job (audio-to-video) lands on a VIDEO track but is SOURCED from sound.
    let source: SegmentSource = { kind: 'words' };
    if (jobNeedsSoundSource(job)) {
        const found = soundClipFor({ ...args, duration });
        if (!found.ok) return found;
        source = soundSource(found.clip, args.start);
    }
    const fits = (t: TrackLike) => (sound ? isAudioTrack(t) : isVideoTrack(t));
    let spot: { trackIndex: number; trackId: string } | null = null;
    if (args.trackIndex != null) {
        const t = args.tracks[args.trackIndex];
        if (t && fits(t) && rangeIsFree(args.trackIndex, args.start, duration, args.clips, args.segments, t.id)) spot = { trackIndex: args.trackIndex, trackId: t.id };
    }
    spot ??= sound ? pickAudioTrack(args.tracks, args.clips, args.segments, args.start, duration)
        : pickVideoTrack(args.tracks, args.clips, args.segments, args.start, duration);
    if (!spot) return { ok: false, error: sound ? 'Every sound track is busy there — add a sound track first (+ A).' : 'Every video track is busy there — add a video track first.' };
    const now = args.now ?? Date.now();
    return { ok: true, segment: {
        id: newSegmentId(), timelineId: args.timelineId, trackId: spot.trackId,
        start: args.start, duration, job,
        source, prompt: '', status: 'empty', createdAt: now, updatedAt: now,
    } };
}

/** Sound jobs (voice, music, sound effects) live on an AUDIO track; picture jobs on a video track. */
export const SOUND_JOBS: ReadonlySet<Job> = new Set<Job>(['text-to-speech', 'text-to-music', 'text-to-sfx']);
export const isSoundJob = (j: Job): boolean => SOUND_JOBS.has(j);
const isAudioTrack = (t: TrackLike): boolean => t.kind === 'audio';

/** First audio track free over the range (a new sound never lands on top of the director's music). */
export function pickAudioTrack(
    tracks: readonly TrackLike[], clips: readonly ClipLike[], segments: readonly Segment[], start: number, duration: number,
): { trackIndex: number; trackId: string } | null {
    for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i];
        if (!isAudioTrack(t)) continue;
        if (rangeIsFree(i, start, duration, clips, segments, t.id)) return { trackIndex: i, trackId: t.id };
    }
    return null;
}

/**
 * Split a segment the chosen model can't make in one clip into shots it can
 * (capability-map fitLength). The first piece keeps the id (and its card); the
 * rest are new ids in the same group. Sound sources advance their sourceIn.
 */
export function splitForModel(seg: Segment, spec: JobSpec, now = Date.now()): Segment[] {
    // KF-3b: the split follows the job's own length rule, not the seconds it happens to sit on —
    // a keyframes shot that got stretched (a wrong manual pin, a re-width) is measured at 5–20 s
    // before a model is asked to split it, so it is never split into pieces no model can make.
    const fit = fitLength(spec, canonicalLength(seg.job, seg.duration));
    if (fit.kind !== 'split') return [seg];
    const groupId = seg.groupId ?? seg.id;
    let t = seg.start;
    let srcIn = seg.source.sourceIn ?? 0;
    return fit.parts.map((d, i) => {
        const piece: Segment = {
            ...seg,
            id: i === 0 ? seg.id : newSegmentId(),
            start: +t.toFixed(4), duration: d, groupId,
            source: { ...seg.source, ...(seg.source.sourceIn != null ? { sourceIn: +srcIn.toFixed(4) } : {}) },
            updatedAt: now, ...(i === 0 ? {} : { createdAt: now, clipId: undefined, status: 'empty' as const }),
        };
        t += d; srcIn += d;
        return piece;
    });
}

/* ─── Create shots: link to the shots/pictures already on top (2026-10-21) ───────────────
   The owner: "there were already overlays on the video tracks — those are the pictures.
   If the system sees there is already something on top, try to see if it matches in
   location, and if it matches, just link them. If there is nothing, create the cards."

   A sound piece [start, end) is matched to an existing FREE segment (a dashed placeholder:
   status 'empty', or a failed one) whose range overlaps it. Match = LARGEST overlap, and
   the overlap must be ≥ 50% of the piece AND ≥ 50% of that segment. One existing segment
   takes at most ONE piece. Identity by id, never array position. Pure + unit-tested. */

/** How much of each range must be shared for a piece to count as "the same spot". */
export const LINK_OVERLAP_RATIO = 0.5;

/** Free = a placeholder the director can still fill (empty, or a failed attempt). A shot
 *  that is done or mid-generating is NEVER touched — the new piece gets its own shot. */
export const isLinkableSegment = (s: Segment): boolean => s.status === 'empty' || s.status === 'failed';

/** Shared seconds between [aStart, aEnd) and [bStart, bEnd); 0 when they only touch. */
function spanOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
    return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

export interface PieceLike { id: string; start: number; duration: number }

/**
 * Greedy match of each piece to a free segment already on the timeline (any video track).
 * Sorted by overlap DESC, then piece start ASC, then piece index ASC — each existing segment
 * can be claimed once, so the biggest overlap wins. Returns pieceId → segmentId, by id only.
 */
export function matchPieceToExisting(
    pieces: readonly PieceLike[], segments: readonly Segment[],
): Map<string, string> {
    const free = segments.filter(isLinkableSegment);
    const candidates: Array<{ pieceId: string; segId: string; overlap: number; pieceStart: number; segStart: number; pieceIdx: number }> = [];
    pieces.forEach((p, pi) => {
        const pEnd = p.start + p.duration;
        for (const s of free) {
            const o = spanOverlap(p.start, pEnd, s.start, s.start + s.duration);
            const pieceShare = o / p.duration;
            const segShare = s.duration > 0 ? o / s.duration : 0;
            if (o > EPS && pieceShare >= LINK_OVERLAP_RATIO && segShare >= LINK_OVERLAP_RATIO) {
                candidates.push({ pieceId: p.id, segId: s.id, overlap: o, pieceStart: p.start, segStart: s.start, pieceIdx: pi });
            }
        }
    });
    candidates.sort((a, b) =>
        (b.overlap - a.overlap)
        || (a.pieceStart - b.pieceStart)
        || (a.pieceIdx - b.pieceIdx)
        || (a.segStart - b.segStart)
        || (a.segId < b.segId ? -1 : a.segId > b.segId ? 1 : 0));
    const matched = new Map<string, string>();
    const takenSegs = new Set<string>();
    for (const c of candidates) {
        if (matched.has(c.pieceId) || takenSegs.has(c.segId)) continue;
        matched.set(c.pieceId, c.segId);
        takenSegs.add(c.segId);
    }
    return matched;
}

/**
 * The segment as it becomes a LINKED shot — pure. Everything the director set (prompt,
 * firstKey/lastKey, refKeys, model, track, status, all output-node extras) is KEPT; only
 * the job/source/range are pointed at the new piece. If the old source was a picture and no
 * firstKey is set, the picture becomes the firstKey (durable media key only — never blob:).
 */
export function linkPieceToSegment(
    seg: Segment, piece: PieceLike & { clipId: string; assetId?: string; sourceIn?: number; start: number; duration: number },
    now = Date.now(),
): Segment {
    const source: SegmentSource = {
        kind: 'sound',
        clipId: piece.clipId,
        assetId: piece.assetId,
        sourceIn: piece.sourceIn ?? 0,
    };
    const next: Segment = {
        ...seg,
        job: 'audio-to-video',
        source,
        start: +piece.start.toFixed(4),
        duration: +piece.duration.toFixed(4),
        updatedAt: now,
    };
    // Keep the old picture as the shot's first frame when nothing else already is one.
    if (!seg.firstKey && seg.source?.kind === 'picture' && seg.source.assetId) {
        const pic = seg.source.assetId;
        if (pic.startsWith('blob:')) {
            // Loud, in-code: a blob: URL is not durable media (house law) — it can't become firstKey.
            next.mediaWarning = 'This shot was linked to a picture that was never saved to the Bin — its first-frame picture was not kept (a blob: URL is not durable).';
        } else {
            next.firstKey = pic;
        }
    }
    return next;
}

/**
 * Unlink the storyboard picture that drives this shot's first frame — pure. ONE action, two doors
 * (the shot box's right-click menu and the AD export both call this). Clears firstKey + pictureId so
 * the picture no longer drives this shot (it stays on the canvas, free to pair again). Everything else
 * on the shot is kept. Returns null when there was nothing to unlink (no pictureId AND no firstKey).
 */
export function unlinkPictureFromSegment(seg: Segment, now = Date.now()): Segment | null {
    if (!seg.pictureId && !seg.firstKey) return null;
    const next: Segment = { ...seg, updatedAt: now };
    delete next.pictureId;
    delete next.firstKey;
    return next;
}

/**
 * Make this picture the shot's FIRST FRAME — pure (Picture link part C, t_a173c42f, 2026-10-21).
 * Replaces whatever picture the shot had (firstKey + pictureId both move to the new one). Everything
 * else on the shot is kept. A `blob:` key is NOT durable media (house law) — it throws, loudly, so no
 * caller can quietly persist a dead URL as a first frame.
 */
export function linkPictureToSegment(
    seg: Segment, pic: { id: string; key: string; rowId?: string }, now = Date.now(),
): Segment {
    if (!pic.key || pic.key.startsWith('blob:')) {
        throw new Error('linkPictureToSegment: a picture must have a durable media key (never blob:)');
    }
    // shot-box-tie Part 4: a storyboard picture's shot is held BY ID (never found again by picture)
    return { ...seg, firstKey: pic.key, pictureId: pic.id, ...(pic.rowId ? { shotRowId: pic.rowId } : {}), updatedAt: now };
}

/** H-RT-28 (owner 2026-11-13): a picture cable cut never changes a shot's kind — the kind it has is pinned (`jobPicked`,
 *  so the wiring pass can't re-derive Image to Video → Text to Video; engine + length follow the kind, so they stay too).
 *  null = nothing to pin (already picked, or a kind the wires never derive). PURE — the canvas's ONE cut path calls it. */
export function pinKindOnCut(seg: Pick<Segment, 'job' | 'jobPicked'>): Pick<Segment, 'job' | 'jobPicked'> | null {
    return DERIVED_VIDEO_JOBS.has(seg.job) && !seg.jobPicked ? { job: seg.job, jobPicked: true } : null;
}

/** H-RT-25: a patch that clears the first frame of a shot whose clip is on the timeline keeps the key the clip was made
 *  from (`madeFromKey`) — unlinking the picture never takes the storyboard shot off the play order. PURE. */
export function keepMadeFrom(prev: Segment, next: Segment): Segment {
    return prev.clipId && prev.firstKey && !next.firstKey && next.clipId === prev.clipId ? { ...next, madeFromKey: prev.firstKey } : next;
}

/** A shot card that isn't on the timeline yet (Drafts). */
export const isDraft = (s: Pick<Segment, 'timelineId'>): boolean => !s.timelineId;

/** "Shot" from the canvas menu: a draft card (job + length), placed on the timeline later. */
export function draftSegment(args: { job?: Job; duration?: number; now?: number } = {}): Segment {
    const now = args.now ?? Date.now();
    return {
        id: newSegmentId(), timelineId: '', trackId: '', start: 0, duration: args.duration ?? 5,
        job: args.job ?? 'text-to-video', source: { kind: 'words' }, prompt: '', status: 'empty', createdAt: now, updatedAt: now,
    };
}

/** Place a draft on the timeline at `start` (on that video track if free, else the first free one). */
export function placeDraft(draft: Segment, args: {
    timelineId: string; tracks: readonly TrackLike[]; clips: readonly ClipLike[]; segments: readonly Segment[];
    start: number; trackIndex?: number;
}): MakeResult {
    const others = args.segments.filter(s => s.id !== draft.id);
    const r = segmentFromRange({ ...args, segments: others, duration: draft.duration, job: draft.job });
    if (!r.ok) return r;
    return { ok: true, segment: { ...draft, timelineId: args.timelineId, trackId: r.segment.trackId, start: r.segment.start, updatedAt: Date.now() } };
}

/** Segments still waiting for media (drawn as dashed placeholders). */
export function placeholders(segments: readonly Segment[], timelineId: string): Segment[] {
    return segments.filter(s => s.timelineId === timelineId && !s.clipId);
}

/** ─── A placed clip owns its edges (owner 2026-11-13) ──────────────────────────────────────────────
 *  A shot box (placeholder, no clip) is drawn ABOVE the clips. Where one overlaps a placed clip on its own
 *  track, a drag on that clip's start ("⋮" grip / left trim edge) used to land on the BOX and drag a stray
 *  dashed box out to 0. These pure rules keep the box layer off placed clips. By id / track index, never position. */

/** Does the box [start, start+duration) on track `trackIndex` overlap any placed clip on that track? */
export function boxOverClip(clips: readonly ClipLike[], trackIndex: number, start: number, duration: number): boolean {
    const end = start + duration;
    return clips.some(c => c.trackIndex === trackIndex && c.startTime < end - EPS && c.startTime + c.duration > start + EPS);
}

/** The free stretch around a box on its track: from the end of the nearest clip before it (or 0) to the
 *  start of the nearest clip after it (or Infinity). An edge drag never leaves it. */
export function boxFreeSpan(clips: readonly ClipLike[], trackIndex: number, start: number, duration: number): { lo: number; hi: number } {
    const end = start + duration;
    let lo = 0, hi = Infinity;
    for (const c of clips) {
        if (c.trackIndex !== trackIndex) continue;
        const cEnd = c.startTime + c.duration;
        if (cEnd <= start + EPS) lo = Math.max(lo, cEnd);
        else if (c.startTime >= end - EPS) hi = Math.min(hi, c.startTime);
    }
    return { lo, hi };
}

/** One edge drag of a shot box: `asked` = the raw new edge time. The box stays inside `span`, at least `min`
 *  long; `lengthOf(d)` = the engine's length lock for a wanted length d (the shot store's own rule — identity
 *  when no engine lock applies). A LEFT drag keeps the END fixed, a RIGHT drag keeps the START fixed. A locked
 *  length that doesn't fit the free span steps down to the longest that does; none fits → the box is unchanged. */
export function boxEdgeDrag(
    box: { start: number; duration: number },
    edge: 'left' | 'right',
    asked: number,
    span: { lo: number; hi: number },
    lengthOf: (d: number) => number,
    min = 0.5,
): { start: number; duration: number } {
    const end = box.start + box.duration;
    const room = edge === 'left' ? end - span.lo : span.hi - box.start;
    const want = edge === 'left' ? end - Math.max(span.lo, Math.min(end - min, asked)) : Math.max(min, Math.min(span.hi, asked) - box.start);
    let d = lengthOf(want);
    if (d > room + EPS) {
        // the engine's nearest length doesn't fit — try shorter wants until the lock lands inside the room
        let w = want;
        while (w > min && lengthOf(w) > room + EPS) w -= 0.1;
        d = lengthOf(w);
        if (d > room + EPS) return box;
    }
    return edge === 'left' ? { start: +(end - d).toFixed(4), duration: d } : { start: box.start, duration: d };
}

/** ─── Group selection / deletion of shot boxes (t_134bc6b6, 2026-10-21) ───────────────
 *  The dashed boxes are NOT clips, so Ctrl+A, the drag-box and Delete must cover them
 *  here. Pure, so the store's select()/clearSelection() and the timeline's mouse
 *  handlers share ONE definition of "what a click/marquee/locked track means". */

/** Replace / toggle semantics for one box click. `add` covers Shift and Ctrl/Cmd alike
 *  (a picky user should not have to remember which of the two is the additive one).
 *  No id = a plain click → replace with nothing (the click fell on empty space). */
export function boxClickSelection(
    current: readonly string[], ids: readonly string[], additive: boolean,
): string[] {
    const picked = ids.filter((id) => typeof id === 'string' && id.length > 0);
    if (!additive) return [...new Set(picked)];
    const next = new Set(current);
    for (const id of picked) { if (next.has(id)) next.delete(id); else next.add(id); }
    return [...next];
}

/** The boxes a marquee [start, end) seconds × the row band [top, bottom) px actually touches.
 *  Geometry is the SAME the clip marquee uses (left/width from time, top/height from the
 *  track row), so a drag-box never selects a box it does not visibly cover. */
export function boxesInRange(
    segments: readonly Segment[], timelineId: string,
    start: number, end: number, top: number, bottom: number,
    trackRow: (trackId: string) => { top: number; bottom: number } | null,
): string[] {
    const out: string[] = [];
    for (const s of placeholders(segments, timelineId)) {
        const sEnd = s.start + s.duration;
        if (!(sEnd > start && s.start < end)) continue;
        const row = trackRow(s.trackId);
        if (!row) continue;
        if (row.bottom > top && row.top < bottom) out.push(s.id);
    }
    return out;
}

/** What a Delete key does to a set of selected shot boxes (one action, two doors).
 *  A box on a LOCKED track is left alone (exactly like a clip). A box that is still
 *  MAKING is left alone too — deleting a shot mid-render would lose the take — and the
 *  caller toasts it LOUDLY (see segmentRunResult / the timeline's delete). */
export function resolveShotDeletion(
    segments: readonly Segment[], ids: readonly string[],
    opts: { isTrackLocked?: (trackId: string) => boolean } = {},
): { toDelete: string[]; locked: string[]; generating: string[] } {
    const byId = new Map(segments.map((s) => [s.id, s]));
    const toDelete: string[] = [];
    const locked: string[] = [];
    const generating: string[] = [];
    for (const id of ids) {
        const s = byId.get(id);
        if (!s) continue;                                   // already gone — nothing to do
        if (opts.isTrackLocked?.(s.trackId)) { locked.push(id); continue; }
        if (s.status === 'generating') { generating.push(id); continue; }
        toDelete.push(id);
    }
    return { toDelete, locked, generating };
}

/* ─── Shot ↔ sound LINK — delete follows the link (t_67a9f769, 2026-10-21) ──────────────
   The owner: "If it's linked and I delete, it deletes both. I can always undo. If they're
   unlinked, it only deletes what is selected. Like in Premiere."

   LINK already exists as data: a shot whose source is a sound clip (`kind: 'sound'` +
   `clipId`) is the shot MADE FROM that piece ("Create shots" writes these). UNLINK is one
   extra flag: `soundUnlinked: true` keeps the source memory but breaks the delete pair, so
   a director can un-link a piece and then delete it without losing its shot. Pure, tested. */

/** Is this shot still paired with the sound clip it was made from?
 *  Linked ⇔ it is sound-sourced, knows the clip, and was never un-linked. */
export function isSoundLinked(seg: Pick<Segment, 'source' | 'soundUnlinked'>): boolean {
    return seg.source?.kind === 'sound' && !!seg.source.clipId && !seg.soundUnlinked;
}

/** Every shot still linked to this sound clip, by id (never array position). */
export function linkedShotsOf(clipId: string, segs: readonly Segment[]): Segment[] {
    if (!clipId) return [];
    return segs.filter((s) => isSoundLinked(s) && s.source.clipId === clipId);
}

/* ─── Card KF-1 (2026-10-22): the shot's TYPE follows what is plugged in ────────────────
   Owner: "the more I unlink the video from the audio, the audio needs to be dropped from
   the card and it needs to allow me to use all the other models." A shot's job stops being
   a birthmark and becomes a derived fact of its wiring:

     sound linked                       → audio-to-video
     else 2 pictures (first AND last)   → first-last-frame
     else 1 picture (first/last/key)    → image-to-video
     else                               → text-to-video

   Only these FIVE jobs are ever re-derived. A shot whose job is anything else (extend, v2v,
   retake, upscale…, and the sound jobs) is left exactly as it is — this is a VIDEO-job
   function, and it refuses to speak about jobs it doesn't own. */

/** The five video jobs whose type is a CONSEQUENCE of the shot's inputs. */
export const DERIVED_VIDEO_JOBS: ReadonlySet<Job> = new Set<Job>([
    'text-to-video', 'image-to-video', 'first-last-frame', 'audio-to-video', 'keyframes',
    // owner GO 2026-11-14: a source video / reference pictures put the shot on its model's reference / video mode.
    'video-to-video',
]);

/** What is plugged into a shot, from ONE place (the canvas wires + the panel's own slots).
 *  All optional; absent = nothing plugged in there. */
export interface InputFacts {
    /** a first picture: panel slot (seg.firstKey) or the canvas "first" wire */
    hasFirst?: boolean;
    /** a last picture: panel slot (seg.lastKey) or the canvas "end" wire */
    hasLast?: boolean;
    /** Card KF-3: the canvas has THREE or more pictures wired to this shot, so it is a
     *  Keyframes shot — its pictures come from the wires, not from `seg.keyframes`. */
    hasKeyframes?: boolean;
}

/**
 * The job a shot SHOULD have, given what is plugged in — the ONE definition, shared by the
 * un-link door, the canvas wiring effect and the tests.
 *
 * `facts` is optional: with none given the shot's OWN fields are read (`firstKey`/`lastKey`,
 * and a `source.assetId` as the first picture ONLY when the source is a picture — a
 * sound-born shot keeps its audio assetId after Unlink, which is not a picture),
 * which is exactly what a card knows by itself.
 * `seg`'s job is never read for the answer — only `source`/`soundUnlinked`/keys — so calling
 * this can never compound an earlier mistake.
 */
export function jobFromInputs(
    seg: Pick<Segment, 'source' | 'soundUnlinked' | 'firstKey' | 'lastKey' | 'keyframes'> & Partial<Pick<Segment, 'modelPick' | 'refKeys' | 'inputAudioKey' | 'inputVideoKey'>>,
    facts: InputFacts = {},
): Job {
    // owner GO 2026-11-14 (THE SHOT'S MODE FOLLOWS WHAT YOU GIVE IT): ONE decider, `shotModeFor` (lib/shot-mode).
    // Sound → the model's audio mode; source video / reference pictures → its reference / video mode; 3+ pictures →
    // Keyframes; first + last → First & Last Frame; one picture → Image to Video; nothing → Text to Video. ON THE
    // SHOT'S OWN MODEL: a mode it doesn't have is never chosen, so the pick is never dropped (no silent engine swap) —
    // an input it can't take stays on the shot, said as unused with the models that can.
    // A source assetId counts as a picture ONLY for picture sources — a sound-born shot keeps its audio assetId after
    // Unlink, and that is not a picture. (No chain: frames travel as PICTURE cards, wired or exported.)
    const inputs = shotInputsOf({ ...seg, job: 'text-to-video' }, { hasFirst: facts.hasFirst, hasLast: facts.hasLast, hasKeyframes: facts.hasKeyframes });
    const model = seg.modelPick ? findPickModel(PICK_MODELS, seg.modelPick) : undefined;
    return shotModeFor(model, inputs, PICK_MODELS).job;
}

/**
 * The job a card should END UP with, once the user's own choice is taken into account —
 * the ONE rule the canvas wiring pass and the tests share (t_3c7f5513).
 *
 * A job the user PICKED from the card's menu wins outright: wiring may still FILL a job
 * while they haven't chosen one, but it never rewrites a choice back. Otherwise the job is
 * derived from the inputs exactly as `jobFromInputs` says, for the five video jobs only
 * (any other job — extend, retake, the sound jobs — is left as it is).
 */
export function resolveJob(seg: Segment, facts: InputFacts = {}): Job {
    if (seg.jobPicked) return seg.job;
    if (!DERIVED_VIDEO_JOBS.has(seg.job)) return seg.job;
    return jobFromInputs(seg, facts);
}

/* ─── PICK a shot's kind (t_4213c193) ────────────────────────────────────────────────────
   ONE action, THREE doors: the shot card's job menu, the Properties panel's job menu and the
   AD's `setShotFormat` tool all write the SAME two fields through THIS function
   (`{ job, jobPicked: true }`) — never a copy per surface, so a pick can't mean three
   different things.

   A job the shot's CURRENT model cannot make is REFUSED, never written: the caller gets
   `{ ok:false, reason }` naming what that model does instead — the SAME sentence the card's
   greyed rows carry (`cantMakeReasonAt`), so the card and the AD can never say different
   things about the same model.

   The model check is the SHOT's own pick (`modelPick`); a shot with no pick ("best available")
   has no model to contradict, so any CONNECTED job is allowed (the model list is rebuilt for
   the new job by the card/panel, exactly as the menu does today).

   `pickAllowsJob` (below) reads the capability map — pass it in so this stays pure. */
export function pickShotJob(
    seg: Segment,
    job: Job,
    allows: (pick: string, job: Job) => boolean,
    reason?: (job: Job) => string,
): { ok: true; patch: Pick<Segment, 'job' | 'jobPicked'> } | { ok: false; reason: string } {
    if (seg.job === job && seg.jobPicked) return { ok: true, patch: { job, jobPicked: true } };
    if (seg.modelPick && !allows(seg.modelPick, job)) {
        const why = reason?.(job) ?? 'that model can’t make this kind of shot';
        const name = seg.modelPick.split('|').slice(1).join('|') || seg.modelPick;
        return { ok: false, reason: `${name} ${why} — pick a job it can make, or choose another model first.` };
    }
    return { ok: true, patch: { job, jobPicked: true } };
}

/* ═══════════════════════════════════════════════════════════════
   Keyframes — the pictures a shot travels through (Card KF-3, 2026-10-22)

   Owner: "if you attach at least three pictures … there is no other way you can put three
   pictures into the same shot." Three or more pictures on one shot is a Keyframes shot; the
   pictures sit at fixed times and the model fills the frames between them.

   Rules the models impose (fal docs, FLUX 3 / FLUX 3 Max): at most 10 pictures, a keyframes
   shot is 5–20 s, 24 fps, and the model wants a FRAME INDEX — `frame_index = round(at * 24)` —
   not a time. Everything below is pure: it takes a list, returns a NEW list, and never reads
   a store. Identity is the durable media key, NEVER array position. `at` is clamped to the
   shot's own length and two pictures may never share a time (the model rejects duplicates).
   ═══════════════════════════════════════════════════════════════ */

/** A picture the shot travels through: a durable media key, and when it plays (seconds from the shot's start). */
export type Keyframe = { key: string; at: number };

/** How many pictures a keyframes shot may carry (the models' own cap). */
export const MAX_KEYFRAMES = 10;
/** The models' frame rate, and therefore the finest gap two pictures may have (1 frame). */
export const KEYFRAME_FPS = 24;
const MIN_GAP = 1 / KEYFRAME_FPS;
/** A keyframes shot is 5–20 s (fal docs) — a shorter one has nowhere to put its pictures. */
export const KEYFRAMES_MIN_SEC = 5;
export const KEYFRAMES_MAX_SEC = 20;

/* 6 dp, not 4: the finest time the models use is a frame (1/24 s = 0.041666…), so rounding
   to 4 dp would move a picture off its own frame. 6 dp keeps a frame exact. */
const round = (n: number): number => +n.toFixed(6);
const clampTo = (at: number, duration: number): number => round(Math.min(Math.max(at, 0), Math.max(duration, 0)));

/** The list a shot carries, cleaned: no junk, no two at one time, in time order, ≤ MAX.
 *  First-seen wins on a duplicate time (callers dedupe by key before this point). */
export function sortKeyframes(list: readonly Keyframe[], duration: number): Keyframe[] {
    const out: Keyframe[] = [];
    for (const k of list) {
        if (!k || typeof k.key !== 'string' || !k.key) continue;
        if (out.length >= MAX_KEYFRAMES) break;
        const at = clampTo(k.at, duration);
        if (out.some(p => Math.abs(p.at - at) < MIN_GAP)) continue;
        out.push({ key: k.key, at });
    }
    return out.sort((a, b) => a.at - b.at);
}

/** Add or move a picture to `at` (seconds from the shot's start). Keyed by media key, so
 *  wiring the same picture twice moves the one entry instead of making a second. A move
 *  can't pass a neighbour — it stops one frame short of it (the same for a new picture). */
export function setKeyframe(list: readonly Keyframe[], key: string, at: number, duration: number): Keyframe[] {
    if (!key) return [...list];
    const end = Math.max(duration, 0);
    const others = list.filter(k => k.key !== key);
    if (others.length >= MAX_KEYFRAMES) return [...list];
    // A move slides the picture inside its OWN slot: it stops one frame short of the
    // neighbours it was already between, and never changes places in the film. Bounds come
    // from the picture's neighbours in the list AS IT WAS, not from wherever the drag lands —
    // otherwise a drag past the far end would clamp onto that neighbour's time and
    // `sortKeyframes` would drop the moved picture as a duplicate (that lost a picture once;
    // see the test "stops one frame short").
    const had = list.find(k => k.key === key);
    const wasAt = had ? clampTo(had.at, end) : clampTo(at, end);
    const sorted = others.slice().sort((a, b) => a.at - b.at);
    const below = sorted.filter(k => k.at <= wasAt + EPS).slice(-1)[0];
    const above = sorted.find(k => k.at > wasAt + EPS);
    const lo = below ? below.at + MIN_GAP : 0;
    const hi = above ? above.at - MIN_GAP : end;
    // The slot is at least a frame wide whenever the shot allows it; a picture dropped into a
    // brand-new list (`had` undefined) is free to land anywhere inside `lo..hi`.
    const floor = below ? lo : 0;
    const ceil = above ? hi : end;
    const want = lo <= hi ? Math.min(Math.max(clampTo(at, end), floor), ceil) : wasAt;
    return sortKeyframes([...others, { key, at: want }], end);
}

/** Take a picture out of the shot, by key (never by position). */
export function removeKeyframe(list: readonly Keyframe[], key: string): Keyframe[] {
    return list.filter(k => k.key !== key);
}

/** Spread `keys` EVENLY over the shot: 3 on a 10 s shot → 0, 5, 10. The first sits at the
 *  start and the last at the end; the rest share the gaps. Keeps any picture that already
 *  has a time — the director's own placing is never thrown away. */
export function spreadKeyframes(keys: readonly string[], duration: number): Keyframe[] {
    const uniq = keys.filter((k, i) => !!k && keys.indexOf(k) === i).slice(0, MAX_KEYFRAMES);
    if (uniq.length === 0) return [];
    if (uniq.length === 1) return [{ key: uniq[0], at: 0 }];
    const end = Math.max(duration, 0);
    const step = end / (uniq.length - 1);
    return uniq.map((key, i) => ({ key, at: round(i === uniq.length - 1 ? end : i * step) })).sort((a, b) => a.at - b.at);
}

/** The picture list a shot should carry, given what is wired and what it already has:
 *  − 3 or more pictures → a Keyframes shot, spread evenly (KF-3).
 *  − exactly 2 → First & Last (the caller writes firstKey/lastKey); no keyframes.
 *  − fewer → nothing keyframed.
 *  Pictures already placed keep their time; newly wired ones fill the gaps. */
export function keyframesFromWires(
    wireKeys: readonly string[], existing: readonly Keyframe[] | undefined, duration: number,
): Keyframe[] {
    const uniq = wireKeys.filter((k, i) => !!k && wireKeys.indexOf(k) === i).slice(0, MAX_KEYFRAMES);
    if (uniq.length < 3) return [];
    const placed = new Map<string, number>();
    for (const k of existing ?? []) {
        if (!k.key || !uniq.includes(k.key)) continue;
        const at = clampTo(k.at, duration);
        if ([...placed.values()].some(v => Math.abs(v - at) < MIN_GAP)) continue;
        placed.set(k.key, at);
    }
    // Nothing placed by hand yet → the pictures are simply strung EVENLY along the shot, in
    // the order they were wired (first at the start, last at the end). `spreadKeyframes` does
    // exactly that, and keeps the wire order — the gap-fill search below cannot, because with
    // an empty `busy` every candidate sits the same distance from "nothing" and it drops them
    // all on t=0, which leaves the middle picture at the END of the film (a real bug seen in
    // the KF-3a test: keys came back a, c, b).
    if (placed.size === 0) return spreadKeyframes(uniq, duration);
    const settled: Keyframe[] = uniq.filter(k => placed.has(k)).map(k => ({ key: k, at: placed.get(k)! }));
    const fresh = uniq.filter(k => !placed.has(k));
    if (fresh.length === 0) return sortKeyframes(settled, duration);
    // Free times sit as far as possible from the ones already taken, so the film stays even.
    // `busy` starts from the hand-placed times AND grows as each free picture is put down, so
    // the second free picture is not stacked on the first.
    const busy = [...settled.map(s => s.at)];
    const free: number[] = [];
    for (let i = 0; i < fresh.length; i++) {
        let best = busy[0] ?? 0;
        let bestGap = -1;
        for (let j = 0; j <= 16; j++) {
            const t = round((Math.max(duration, 0) * j) / 16);
            if (busy.some(b => Math.abs(b - t) < MIN_GAP)) continue;
            const gap = busy.reduce((m, b) => Math.min(m, Math.abs(b - t)), Math.max(duration, 0));
            if (gap > bestGap) { bestGap = gap; best = t; }
        }
        free.push(best);
        busy.push(best);
    }
    return sortKeyframes([...settled, ...fresh.map((key, i) => ({ key, at: free[i] }))], duration);
}

/** Framing for the model: a picture's time becomes a FRAME INDEX (24 fps), and it is the
 *  model wants one frame per picture — unique, in order, never past the shot's end. */
export function keyframesToFrames(list: readonly Keyframe[], duration: number): Array<{ key: string; frameIndex: number }> {
    const endFrame = Math.max(1, Math.round(duration * KEYFRAME_FPS));
    const used = new Set<number>();
    const out: Array<{ key: string; frameIndex: number }> = [];
    for (const k of sortKeyframes(list, duration)) {
        let f = Math.min(Math.max(Math.round(k.at * KEYFRAME_FPS), 0), endFrame);
        while (used.has(f) && f < endFrame) f++;
        if (used.has(f)) continue; // nothing left to move to — the model would reject it
        used.add(f);
        out.push({ key: k.key, frameIndex: f });
    }
    return out;
}

/* ── Marker geometry (Card KF-4, 2026-10-22) — the marker on the shot box is drawn from
   these two, so the drag and the hover read the SAME numbers the drawing does. Pure: a
   pixel offset and a seconds value, nothing else. The manager divides the box by
   `pixelsPerSecond`, so a marker at `at` seconds sits at `at * pps` px inside the box. ─── */

/** A picture's time inside the shot → px from the box's left edge. */
export function keyframePx(at: number, pixelsPerSecond: number): number {
    return (at || 0) * (pixelsPerSecond || 0);
}

/** A px offset inside the box → a time, SNAPPED to the models' frame (1/24 s) and clamped to
 *  the shot. The drop point of a picture and the drag of a marker both come through here, so
 *  a picture never lands between two frames. */
export function keyframeAtFromPx(px: number, pixelsPerSecond: number, duration: number): number {
    const pps = pixelsPerSecond > 0 ? pixelsPerSecond : 1;
    const raw = (px || 0) / pps;
    const snapped = round(Math.round(raw * KEYFRAME_FPS) / KEYFRAME_FPS);
    return clampTo(snapped, duration);
}

/**
 * A shot's length, kept inside what its JOB allows — the ONE place a job's own min/max is
 * enforced (KF-3b). Unlike `fitLength` (per-MODEL, and free to answer `split`), this is decided
 * by the job alone, so it is the same whether or not a model has been picked yet. Keyframes is
 * the first job with its own rule: a keyframes shot is 5–20 s (fal docs, read from the capability
 * map — a shorter run has nowhere to put its pictures). Every other job passes through untouched.
 */
export function canonicalLength(job: Job, seconds: number): number {
    return job === 'keyframes' ? clampKeyframesDuration(seconds) : seconds;
}

/** A keyframes shot's length, kept inside what the models accept (5–20 s). */
export function clampKeyframesDuration(seconds: number): number {
    return Math.min(Math.max(seconds, KEYFRAMES_MIN_SEC), KEYFRAMES_MAX_SEC);
}

/** Facts from a shot's own fields + whatever the canvas knows about its wires. */
export function inputFactsOf(
    seg: Pick<Segment, 'firstKey' | 'lastKey'>,
    wired?: { wiredStart?: string; wiredEnd?: string; pictureCount?: number },
): InputFacts {
    return {
        hasFirst: !!(seg.firstKey || wired?.wiredStart),
        hasLast: !!(seg.lastKey || wired?.wiredEnd),
        // The canvas says how many pictures are wired; 3+ means a Keyframes shot (KF-3).
        hasKeyframes: (wired?.pictureCount ?? 0) >= 3,
    };
}

/**
 * The frame slots + job + keyframes a shot card should carry, given the CANVAS WIRES — the ONE
 * reconciliation the wiring pass and the tests share (Card AD-10).
 *
 * THE WIRES ARE THE ONE TRUTH about a shot card's ports. A picture written straight onto the
 * segment (`seg.firstKey`/`seg.lastKey`) with no picture node and no edge behind it is an
 * ORPHAN — e.g. a `lastKey` the AD wrote directly before AD-5 — and it kept a wrong
 * "First & Last Frame" foot line while only one picture was really wired (live bug, shot 4).
 * So the frame slots are read from the wires: a port the wires do not feed is EMPTY, whatever
 * the shot's own fields still say.
 *
 * This is safe for the legitimate direct writes (Properties slots, Create shots, a picture
 * dropped on a shot box) because the canvas AUTO-WIRES them: `firstKey` gets an
 * `edge-auto-pic-*` edge from the storyboard shot that owns the picture, so it IS a wire.
 *
 * `wired` is what the canvas's own reader answered for this card (`first`/`last`/`more`/`count`).
 * A caller that has NO card on the canvas must NOT call this — leave the shot's own fields alone
 * (the panel's slots are the only truth then).
 */
export function canvasFieldsFromWires(
    seg: Pick<Segment, 'firstKey' | 'lastKey' | 'keyframes' | 'source' | 'soundUnlinked' | 'duration' | 'job' | 'jobPicked'>,
    wired: { first?: string; last?: string; more?: readonly string[]; keys?: readonly string[]; count?: number },
): Partial<Segment> {
    // The ports, from the wires ONLY. `undefined` clears the field (an orphan is dropped).
    const firstKey = wired.first || undefined;
    const lastKey = wired.last || undefined;
    const wireKeys = wired.keys ?? [...(wired.first ? [wired.first] : []), ...(wired.last ? [wired.last] : []), ...(wired.more ?? [])];
    const pictureCount = wired.count ?? wireKeys.length;
    const keys: Partial<Segment> = { firstKey, lastKey };
    // The keyframes list follows the wires too (KF-3a): 3+ spread evenly, fewer → cleared.
    const nextKeys = keyframesFromWires(wireKeys, seg.keyframes, seg.duration);
    keys.keyframes = nextKeys.length ? nextKeys : undefined;
    // The job follows from what is plugged in — the SAME shared rule the card, the pass and the
    // unlink door use. `hasFirst`/`hasLast` come from the WIRES (the slots we just derived),
    // and 3+ wires make it a Keyframes shot.
    const withSlots = { ...seg, firstKey, lastKey };
    // t_3c7f5513: a job the user PICKED wins — the caller (the wiring pass) never rewrites it
    // back. Wiring still FILLS the job while nothing is picked. `seg` may be a PARTIAL (no
    // `job`), so the derived answer is `jobFromInputs` directly — this function answers the job
    // from the WIRES, and must never echo an absent `seg.job` back as `undefined`.
    const job = seg.jobPicked && seg.job ? seg.job : jobFromInputs(withSlots as Segment, inputFactsOf(withSlots, {
        wiredStart: firstKey,
        wiredEnd: lastKey,
        pictureCount,
    }));
    return { ...keys, job };
}

/**
 * The model to keep when a shot's job changes under it. Owner rule: don't fight the user —
 * if they picked a model and the new job still allows it, keep it. Otherwise the pick is
 * dropped (undefined) so the card falls back to the first model the new job allows.
 *
 * `allows` answers "can this pick do this job?" — passed in so this stays pure (the caller
 * reads the capability map). A pick of '' / undefined is already "best available".
 */
export function keepModelPick(pick: string | undefined, job: Job, allows: (pick: string, job: Job) => boolean): string | undefined {
    if (!pick) return undefined;
    return allows(pick, job) ? pick : undefined;
}

/** Can a `manifestId|modelId` pick do this job? Read from the capability map (never guessed).
 *  Lives HERE, beside `keepModelPick`, so every unlink/link door shares ONE rule and this pure
 *  module owns it (the menus and the Muybridge handle both import it — no cycle). */
let PICK_MODELS: readonly ModelCapability[] = RESEARCH_MAP;
/** menu-models.ts hands over THE menu list (manifests + research numbers) when it loads, so a pick
 *  of a manifest-only model (Kling 4.0 Flash) is allowed. This module never imports the registry:
 *  the headless AD server loads it under plain node. Until then: the research rows. */
export function setPickModels(list: readonly ModelCapability[]): void { PICK_MODELS = list; }
/** R1b (GPU smoke 2026-11-15): an engine id ("comfyui|ltx-2.5-…", "ltx-direct|ltx-2-5-fast") → the plain name the card
 *  says ("… · your GPU"), or undefined when no row has it. ad-plain-names swaps ids for these on every shown line. */
export function pickModelName(pick: string): string | undefined {
    const m = findPickModel(PICK_MODELS, pick) ?? engineFromIdWords(PICK_MODELS, pick, (x) => ({ ...x, door: x.provider ?? '' })); // GUARD Q2 (KC12-5)
    return m ? plainModelName(m) : undefined;
}

export function pickAllowsJob(pick: string, job: Job): boolean {
    // the ONE pick lookup (exact id or alias, `gpu:` prefix stripped) — same as chosenModel/findMenuModel
    const entry = findPickModel(PICK_MODELS, pick);
    return !!entry?.jobs.some((j) => j.job === job);
}

/** Owner hole #51 (a new shot ignored the model the AD had just chosen and came up on the default):
 *  the pick a NEW shot without an explicit model takes — the pick of the most recently added shot of
 *  the SAME job on the SAME timeline, if `usable(pick)` says that pick can still run it (allows the
 *  job, proven, reachable). Else undefined = the ranked default (proven first). Pure. */
export function inheritedModelPick(
    segs: readonly Pick<Segment, 'timelineId' | 'job' | 'modelPick' | 'createdAt'>[],
    timelineId: string, job: Job, usable: (pick: string) => boolean,
): string | undefined {
    let last: Pick<Segment, 'modelPick' | 'createdAt'> | undefined;
    for (const s of segs) if (s.timelineId === timelineId && s.job === job && (!last || s.createdAt >= last.createdAt)) last = s;
    const pick = last?.modelPick;
    return pick && pickAllowsJob(pick, job) && usable(pick) ? pick : undefined;
}

/** Un-link a group of shots (the flag keeps their source; only the delete pair breaks).
 *  Card KF-1: an un-linked shot also RE-DERIVES its job from what is still plugged in —
 *  un-link from sound drops the sound job (a2v → i2v/t2v) so the card stops offering the
 *  audio-to-video models. `inputs` (per segment) carries what the caller knows is wired:
 *  panel first/last keys and canvas wires. Omitted → only the shot's own keys are read. */
export function unlinkShots(
    segs: readonly Segment[],
    now = Date.now(),
    inputs?: ReadonlyMap<string, InputFacts>,
): Segment[] {
    return segs.map((s) => {
        const off = { ...s, soundUnlinked: true, updatedAt: now };
        const facts = inputs?.get(s.id);
        if (!facts) return { ...off, job: jobFromInputs(off) };
        return { ...off, job: jobFromInputs(off, facts) };
    });
}

/** Re-link a shot to a sound clip ("Link" — a shot box + one sound clip selected). */
export function linkShotToSound(shot: Segment, args: { clipId: string; assetId?: string; sourceIn?: number }, now = Date.now()): Segment {
    const next: Segment = {
        ...shot,
        source: { kind: 'sound', clipId: args.clipId, ...(args.assetId ? { assetId: args.assetId } : {}), sourceIn: args.sourceIn ?? 0 },
        soundUnlinked: false,
        updatedAt: now,
    };
    // owner GO 2026-11-14: the mode follows the inputs ON THE SHOT'S MODEL — its audio mode when it has one; a model with
    // no mode for sound keeps its mode (the sound is shown as unused, "<Model> can't take sound"). Never a model swap.
    const job = DERIVED_VIDEO_JOBS.has(shot.job) || !shot.job ? jobFromInputs(next, inputFactsOf(next)) : shot.job;
    return { ...next, job, ...(job !== shot.job ? { jobPicked: undefined } : {}) };
}

/* ─── A made video on the timeline ALWAYS has its card on the canvas (2026-10-21, owner) ─────────
   "The videos that were already made are gone from the canvas. I didn't delete those. They're still
   in the timeline. If they're in the timeline, they should be on the canvas."
   The card IS a segment; the timeline clip is what the user sees. `reconcileWithClips` only follows
   clips already linked (seg.clipId); when a clip was made by a shot but the segment's clipId never
   landed (or was cleared), the clip had NO card and nothing re-created it. This heals that direction:
   every VIDEO clip that a shot made → one card, by id, idempotent.
   Marker — which video clip counts as "made by a shot": its asset id starts with `seg-asset-`,
   the id `use-segment-runner.ts` mints for a made shot's media record (~lines 182 / 296). A clip is
   "already has a card" iff some segment points at it by id (`seg.clipId === clip.id`) — that is the
   ONLY link we trust, never array position or range overlap. Audio clips are NOT healed: a linked
   sound clips belongs to its shot, any other audio is the user's own music. */
const MADE_ASSET_PREFIX = 'seg-asset-';
/** Media a SHOT already owns, put on the timeline again: its version laid on a track ABOVE its clip (MuybridgeCanvasBridge
 *  `version-<clipId>-…`) and its video sent to a timeline (send-to-timeline.ts `send-video-<shotId>-…`). */
const SHOT_COPY_PREFIXES = ['version-', 'send-', 'mb-copy-'];
/** The timeline sink's asset id for media that is NOT new footage (MuybridgeCanvasBridge addToTimeline, `isShotCopy`). */
export const SINK_COPY_PREFIX = 'mb-copy-';

/** imported-clips-are-shots (Axon review 2026-12-15): is media put on the timeline by the sink a COPY of what a shot or
 *  card already holds — never new footage? A canvas card's own "Add to timeline" (`fromCardId`: a shot card, a tool /
 *  finishing / matte / merge / grade result), or a durable key that already is a take / version of a shot (the SAME
 *  idea as the heal's `cardedTakes`, by the media itself). The Bin door sets no `fromCardId`: the director's own file
 *  from the Bin is footage → its own shot. `takeKeysOf(clipId)` = every vault key of that clip's takes.
 *  ponytail: reads every shot's take keys per add (a click) — index by key if a cut ever holds thousands of shots. */
export function isShotCopy(
    clip: { fromCardId?: string; mediaKey?: string },
    segments: readonly Pick<Segment, 'clipId' | 'versions' | 'migratedVideoKey'>[],
    takeKeysOf: (clipId: string) => readonly (string | null | undefined)[],
): boolean {
    if (clip.fromCardId) return true;
    const k = clip.mediaKey;
    if (!k) return false;
    return segments.some(s => s.migratedVideoKey === k || !!s.versions?.some(v => v.mediaKey === k)
        || (!!s.clipId && takeKeysOf(s.clipId).includes(k)));
}

/* imported-clips-are-shots (owner 2026-12-15: "once we bring an XML file all those segments they need to get a shot card"):
   the director's OWN footage on the timeline — an XML / FCPXML import, a file dropped on the timeline, a Bin video
   dragged on — is a shot too: a VIDEO clip (never sound, never a still) whose asset is not a made shot's take
   (`seg-asset-`) and not a shot's / card's own media placed again (`version-` layer, `send-` copy, `mb-copy-` sink copy). Each such clip gets its OWN shot, even when several clips
   are cut from ONE camera file (normal in an XML) — the paste-dedupe below is for made shots only. */
export function isOwnFootageClip(c: Pick<ClipLike, 'type' | 'assetId'>): boolean {
    const a = c.assetId;
    return c.type === 'video' && !!a && !a.startsWith(MADE_ASSET_PREFIX) && !SHOT_COPY_PREFIXES.some(p => a.startsWith(p));
}

/** The clip's own name (the XML's clip name, else the dropped file's name) — the shot's shown name. */
function ownClipName(c: ClipLike): string | undefined {
    const file = /^Imported: (.+)$/.exec(c.asset?.prompt ?? '')?.[1];   // a dropped file's asset (an AI prompt is no name)
    const n = (c.importedName || file || '').trim();
    return n || undefined;
}

/** Heal direction: every VIDEO clip on the timeline made by a shot — and every clip of the director's own footage
 *  (`isOwnFootageClip`) — gets a card if it has none. By id only, never by array position. Running it twice adds 0 the
 *  second time. `ownOnly` = the director's own footage only (the run on every clip-id change: a made shot's clip lands
 *  a moment BEFORE its card's clipId, so made clips are healed only on mount). */
export function cardsMissingForClips(
    clips: readonly ClipLike[],
    segments: readonly Segment[],
    args: { timelineId: string; tracks: readonly TrackLike[]; makeId?: () => string; now?: number; ownOnly?: boolean },
): Segment[] {
    const linked = new Set(segments.filter(s => s.clipId).map(s => s.clipId as string));
    // A COPY / DUPLICATE of a made shot is a second use of the SAME take: it shares the asset of a clip
    // that already has a card → no second card (never two cards for one shot from a paste).
    const cardedTakes = new Set(clips.filter(c => linked.has(c.id) && c.assetId).map(c => c.assetId as string));
    const now = args.now ?? Date.now();
    const isMade = (c: ClipLike) => c.type !== 'audio' && !!c.assetId && c.assetId.startsWith(MADE_ASSET_PREFIX);
    const heal = clips.filter(c => !linked.has(c.id) && (isOwnFootageClip(c)
        || (!args.ownOnly && isMade(c) && !cardedTakes.has(c.assetId as string))));
    // The shot's name = the clip's own name, kept in the ONE shot-name field (`shotLetter`, read by nameShots). Two clips
    // with the same name (two cuts of one file) → "name (2)" — the store keeps only one holder of a name.
    const names = new Set(segments.map(s => s.shotLetter).filter(Boolean) as string[]);
    const nameOf = (c: ClipLike) => {
        const base = isOwnFootageClip(c) ? ownClipName(c) : undefined;
        if (!base) return undefined;
        let n = base;
        for (let i = 2; names.has(n); i++) n = `${base} (${i})`;
        names.add(n);
        return n;
    };
    return heal.map(c => {
        const shotLetter = nameOf(c);
        return {
            id: args.makeId ? args.makeId() : newSegmentId(),
            timelineId: args.timelineId,
            trackId: args.tracks[c.trackIndex]?.id ?? '',
            start: c.startTime,
            duration: c.duration,
            job: 'text-to-video' as const,
            source: { kind: 'video' as const, assetId: c.assetId ?? undefined },
            prompt: '',
            clipId: c.id,
            status: 'done' as const,
            ...(shotLetter ? { shotLetter } : {}),
            createdAt: now,
            updatedAt: now,
        };
    });
}

/** clip-move heal: a card that LOST its clip (a placeholder remembering `lostClipId`, or — on project load —
 *  a card whose `clipId` is not on the timeline) is RE-POINTED instead of the heal making a second card:
 *  first the clip with its own lost id (cut + paste keeps ids), else the ONE video clip of its take
 *  (`takeAssetId`) that has no card — only when exactly one lost card wants that take. Never creates or
 *  deletes anything; by id, never array position. `byTake:false` = the id match only (the live re-point
 *  on every clip change; the take match runs in the load/delete heal). Returns the re-points to apply. */
export function relinkLostCards(
    clips: readonly ClipLike[],
    segments: readonly Segment[],
    timelineId: string,
    opts: { byTake?: boolean } = {},
): Array<{ segmentId: string; clipId: string }> {
    const onTl = new Set(clips.map(c => c.id));
    const linked = new Set(segments.filter(s => s.clipId && onTl.has(s.clipId)).map(s => s.clipId as string));
    const lost = segments.filter(s => s.timelineId === timelineId && (s.clipId
        ? !onTl.has(s.clipId)
        : s.status === 'empty' && !!(s.lostClipId || s.takeAssetId)));
    const wantsTake = new Map<string, number>();
    for (const s of lost) if (s.takeAssetId) wantsTake.set(s.takeAssetId, (wantsTake.get(s.takeAssetId) ?? 0) + 1);
    const out: Array<{ segmentId: string; clipId: string }> = [];
    for (const s of lost) {
        const wasId = s.clipId ?? s.lostClipId;
        let c = wasId && onTl.has(wasId) && !linked.has(wasId) ? clips.find(x => x.id === wasId) : undefined;
        if (!c && opts.byTake !== false && s.takeAssetId && wantsTake.get(s.takeAssetId) === 1) {
            const same = clips.filter(x => x.type !== 'audio' && x.assetId === s.takeAssetId && !linked.has(x.id));
            if (same.length === 1) c = same[0];
        }
        if (!c) continue;
        linked.add(c.id);
        out.push({ segmentId: s.id, clipId: c.id });
    }
    return out;
}

/** S3-4 (owner 2026-11-13: a new take REPLACES on the shot's timeline spot): the clip a new take of THIS shot lands on —
 *  its `clipId` when that clip is on the timeline, else the clip it lost (`lostClipId` / its take's one clip, the SAME
 *  rule as relinkLostCards). undefined = the shot has no clip there (a first take, or one Removed from the timeline). */
export function shotClipOf(seg: Segment, clips: readonly ClipLike[], segments: readonly Segment[], timelineId: string): string | undefined {
    if (seg.clipId && clips.some(c => c.id === seg.clipId)) return seg.clipId;
    return relinkLostCards(clips, segments, timelineId).find(x => x.segmentId === seg.id)?.clipId;
}

/** If the user deletes/moves the clip a segment produced, the segment follows (or becomes a placeholder again).
 *  clip-move: a placeholder REMEMBERS the clip it lost (`lostClipId`) and its take (`takeAssetId`), so
 *  `relinkLostCards` can re-point it when the clip comes back (cut + paste, Ctrl+Z). */
export function reconcileWithClips(segments: readonly Segment[], clips: readonly ClipLike[], tracks: readonly TrackLike[]): Segment[] {
    const byId = new Map(clips.map(c => [c.id, c]));
    let changed = false;
    const out = segments.map(s => {
        if (!s.clipId) return s;
        const c = byId.get(s.clipId);
        if (!c) { changed = true; return { ...s, clipId: undefined, lostClipId: s.clipId, status: 'empty' as const }; }
        const trackId = tracks[c.trackIndex]?.id ?? s.trackId;
        const take = c.type !== 'audio' && c.assetId ? c.assetId : s.takeAssetId;
        if (Math.abs(c.startTime - s.start) > EPS || Math.abs(c.duration - s.duration) > EPS || trackId !== s.trackId || take !== s.takeAssetId || s.lostClipId) {
            changed = true;
            return { ...s, start: c.startTime, duration: c.duration, trackId, takeAssetId: take, lostClipId: undefined };
        }
        return s;
    });
    return changed ? out : (segments as Segment[]);
}

/* ─── Give a shot its clip back (clip-relink, 2026-11-10) ─────────────────────────────────────────
   Repairs what the old cut+paste bug left on Maya Test: an EMPTY shot card whose clip was adopted on load
   by a NEW duplicate card (`cardsMissingForClips` makes it: empty prompt, no model, no versions). ONE
   action, two doors (the card's right-click "Give this shot a clip…" and the AD's relinkShotClip) — both
   call `relinkShotClip` (muybridge-handle.ts), which applies THIS plan. Pure; by id, never position. */

/** A timeline clip as the relink reads it (the read door's snapshot, by track id). */
export interface RelinkClip { id: string; type: string; trackId: string | null; startTime: number; duration: number; assetId?: string | null }

export type RelinkPlan = { ok: true; shot: Segment; dropId: string | null } | { ok: false; error: string };

/** An adopted orphan = a card the load heal made for a clip: no words, no model pick, no versions. Only
 *  such a card may be dropped by a relink — anything with its own work is refused, never thrown away. */
export function ownWorkOf(s: Pick<Segment, 'prompt' | 'modelPick' | 'versions'>): string | null {
    if ((s.prompt ?? '').trim()) return 'its own prompt';
    if (s.modelPick) return 'its own model pick';
    if (s.versions?.length) return 'its own versions';
    return null;
}

export function planShotRelink(
    segments: readonly Segment[],
    clips: readonly RelinkClip[],
    args: { shotId: string; clipId: string; timelineId: string; now?: number; nameOf?: (id: string) => string },
): RelinkPlan {
    const name = args.nameOf ?? ((id: string) => `shot ${id}`);
    const shot = segments.find(s => s.id === args.shotId);
    if (!shot) return { ok: false, error: `There is no shot "${args.shotId}".` };
    const clip = clips.find(c => c.id === args.clipId);
    if (!clip) return { ok: false, error: `There is no clip "${args.clipId}" on the open timeline.` };
    if (clip.type !== 'video') return { ok: false, error: `That clip is ${clip.type === 'audio' ? 'sound' : `a ${clip.type} clip`}, not a video — a shot can only take a video clip.` };
    if (shot.clipId === clip.id) return { ok: false, error: `${name(shot.id)} already has this clip.` };
    if (shot.clipId && clips.some(c => c.id === shot.clipId)) return { ok: false, error: `${name(shot.id)} already has its own clip on the timeline — this is only for a shot that says "not made".` };
    if (shot.status === 'generating' || shot.pendingJob) return { ok: false, error: `${name(shot.id)} is still being made — wait for it to finish.` };
    const holder = segments.find(s => s.id !== shot.id && s.clipId === clip.id);
    if (holder) {
        const work = ownWorkOf(holder);
        if (work) return { ok: false, error: `${name(holder.id)} has ${work} — move or delete it first (it holds that clip now).` };
    }
    const now = args.now ?? Date.now();
    return {
        ok: true,
        dropId: holder?.id ?? null,
        shot: {
            ...shot,
            timelineId: args.timelineId,
            trackId: clip.trackId ?? shot.trackId,
            start: clip.startTime,
            duration: clip.duration,
            clipId: clip.id,
            status: 'done',
            takeAssetId: clip.assetId ?? undefined,
            lostClipId: undefined,
            error: undefined,
            updatedAt: now,
        },
    };
}

/** Undo (shot-undo stack): put shots back to their saved JSON — a missing one is added back, a live one
 *  with the same id is replaced. By id only. */
export function restoreSegmentSnapshots(segments: readonly Segment[], snaps: readonly Segment[]): Segment[] {
    const byId = new Map(snaps.map(s => [s.id, s]));
    const alive = new Set(segments.map(s => s.id));
    return [...segments.map(s => byId.get(s.id) ?? s), ...snaps.filter(s => !alive.has(s.id))];
}

/* ─── Shot names (2026-10-18, the owner: "they cannot have the same names … whatever structure we're
   bringing from storyboard") ───
   • A shot made from a storyboard picture takes that shot's code (1A, 2C — lib/shot-label.ts).
     The same code used twice becomes 2C, then 2C-2, 2C-3 (a second shot off the same board).
   • Any other shot keeps the letter it got ONCE (`shotLetter`, owner 2026-11-27: adding a shot renamed every other).
     A shot with no letter yet takes the next letter AFTER the highest ever given (`top`, so a deleted shot's letter
     is never reused), in timeline order — an old project with no letters yet gets exactly today's A, B, C.
     Sound has its own run (SA, SB). Identity by id, never position. */
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const toLetters = (i: number): string => (i < 26 ? LETTERS[i] : toLetters(Math.floor(i / 26) - 1) + LETTERS[i % 26]);
/** "A" → 0, "Z" → 25, "AA" → 26 (inverse of toLetters); -1 for anything that is not plain letters. */
const letterIndex = (l: string): number => (/^[A-Z]+$/.test(l) ? [...l].reduce((n, c) => n * 26 + LETTERS.indexOf(c) + 1, 0) - 1 : -1);

/** The highest letter index ever given, per run — the store keeps it so a deleted shot's letter is not given again. */
export interface ShotLetterTop { pic: number; snd: number }
export const NO_LETTER_TOP: ShotLetterTop = { pic: -1, snd: -1 };
/** `top` raised to cover every stored letter in `segments`. */
export function shotLetterTop(segments: readonly Pick<Segment, 'shotLetter'>[], top: ShotLetterTop = NO_LETTER_TOP): ShotLetterTop {
    let { pic, snd } = top;
    for (const s of segments) {
        const l = s.shotLetter;
        if (!l) continue;
        if (/^S[A-Z]+$/.test(l)) snd = Math.max(snd, letterIndex(l.slice(1)));
        pic = Math.max(pic, letterIndex(l));   // "SA" is also a picture name (never in practice) — counted, never reused
    }
    return { pic, snd };
}

export function nameShots(
    segments: readonly Pick<Segment, 'id' | 'start' | 'timelineId' | 'job' | 'createdAt' | 'shotLetter'>[],
    storyboardCode: (segmentId: string) => string | undefined,
    top: ShotLetterTop = NO_LETTER_TOP,
): Map<string, string> {
    const ordered = [...segments].sort((a, b) =>
        (isDraft(a) ? 1 : 0) - (isDraft(b) ? 1 : 0) || a.start - b.start || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    const out = new Map<string, string>();
    const used = new Set<string>();
    const codeCount = new Map<string, number>();
    const t = shotLetterTop(segments, top);
    let pic = t.pic + 1, snd = t.snd + 1;
    for (const s of ordered) {
        const sound = isSoundJob(s.job);
        const code = sound ? undefined : storyboardCode(s.id);
        let name: string;
        if (code) {
            const n = (codeCount.get(code) ?? 0) + 1;
            codeCount.set(code, n);
            name = n === 1 ? code : `${code}-${n}`;
        } else if (s.shotLetter && !used.has(s.shotLetter)) {
            name = s.shotLetter;
        } else {
            do { name = sound ? `S${toLetters(snd++)}` : toLetters(pic++); } while (used.has(name));
        }
        while (used.has(name)) name = `${name}′`;   // a code that equals a letter name (never in practice)
        used.add(name);
        out.set(s.id, name);
    }
    return out;
}

/* ─── planSoundPieces — cut a sound clip into pieces for "Create shots" (job 2, 2026-10-20) ─── */

/** Floor for every piece: spans shorter than this can't make a valid take.
 *  Single source of truth — re-exported for AD tools. */
export const MIN_A2V_SPAN = 3.5;

/** Default piece count for "N even pieces…" — both ≥ MIN_A2V_SPAN on any song long enough
 *  for 2 pieces, and long enough to hand to a model, so the default cut is valid out of the box. */
export const DEFAULT_EVEN_COUNT = 4;

/** Why "At my markers" is greyed when the song has no markers. Shown as the row's reason. */
export const GREY_MARKERS_REASON = 'No In/Out markers on this clip yet — press I / O on the timeline to set them, then try again.';

/** One piece of a sound cut. */
export interface SoundPiece {
    /** seconds relative to the clip's own start. */
    start: number;
    duration: number;
}

export type CutMode = 'every' | 'even' | 'markers';

/** A marker pair: in/out in seconds relative to the clip's own start. */
export interface MarkerRange {
    inPoint: number;
    outPoint: number;
}

/**
 * Plan how to cut a sound clip into pieces ready for "Create shots".
 *
 * Every-N:    cut the clip every N seconds. A leftover under MIN_A2V_SPAN joins the
 *             previous piece.
 * Even:       divide into N equal pieces. Refuses LOUDLY if any piece is under the
 *             floor, and says how many would fit.
 * Markers:    one piece for the In/Out marker pair, clipped to the song. With no marker
 *             pair the plan fails with needsMarkers: true so the caller can grey the row
 *             WITH the reason (house rule) instead of a dead no-op.
 *
 * All times are relative to the clip's own start (start: 0 = the clip's left edge).
 */
export function planSoundPieces(args: {
    /** The clip's start on the timeline (seconds) — only used to place markers; pieces stay clip-relative. */
    clipStart?: number;
    clipDuration: number;
    mode: CutMode;
    seconds?: number;
    count?: number;
    /** Marker pair in TIMELINE seconds (absolute, as the editor stores them). */
    markers?: MarkerRange | null;
}): { ok: true; pieces: SoundPiece[] } | { ok: false; error: string; needsMarkers?: true } {
    const { clipDuration, mode } = args;
    if (clipDuration <= 0) return { ok: false, error: 'The clip has no length — pick a sound clip with audio.' };

    if (mode === 'every') {
        const every = args.seconds ?? 5;
        if (every <= 0) return { ok: false, error: `"Every" needs a positive number of seconds, got ${every}.` };
        if (every < MIN_A2V_SPAN) {
            return { ok: false, error: `The floor for any piece is ${MIN_A2V_SPAN} s — "every ${every} s" would make every piece shorter than that. Pick ${MIN_A2V_SPAN} s or more.` };
        }
        const pieces: SoundPiece[] = [];
        let cursor = 0;
        while (cursor < clipDuration - EPS) {
            const remaining = clipDuration - cursor;
            let len = Math.min(every, remaining);
            // A leftover under the floor joins the previous piece.
            if (len < MIN_A2V_SPAN && pieces.length > 0) {
                pieces[pieces.length - 1].duration += len;
                pieces[pieces.length - 1].duration = +pieces[pieces.length - 1].duration.toFixed(4);
                break;
            }
            if (len < MIN_A2V_SPAN) {
                // Only one piece and it's short — make it the full duration.
                len = remaining;
            }
            pieces.push({ start: +cursor.toFixed(4), duration: +len.toFixed(4) });
            cursor += len;
        }
        return { ok: true, pieces };
    }

    if (mode === 'even') {
        const count = args.count ?? DEFAULT_EVEN_COUNT;
        if (count < 1) return { ok: false, error: 'Need at least 1 piece — pick a number of even pieces.' };
        const perPiece = clipDuration / count;
        if (perPiece < MIN_A2V_SPAN) {
            const maxFit = Math.floor(clipDuration / MIN_A2V_SPAN);
            return {
                ok: false,
                error: `${count} even pieces would be ${perPiece.toFixed(1)} s each — under the ${MIN_A2V_SPAN} s floor. ` +
                    `The song fits at most ${maxFit} piece${maxFit === 1 ? '' : 's'} of ${MIN_A2V_SPAN}+ s (${clipDuration.toFixed(1)} s total).`,
            };
        }
        const pieces: SoundPiece[] = [];
        for (let i = 0; i < count; i++) {
            const start = +(i * perPiece).toFixed(4);
            const duration = i === count - 1
                ? +(clipDuration - start).toFixed(4)
                : +perPiece.toFixed(4);
            pieces.push({ start, duration });
        }
        return { ok: true, pieces };
    }

    if (mode === 'markers') {
        const m = args.markers;
        if (!m) {
            return { ok: false, error: GREY_MARKERS_REASON, needsMarkers: true };
        }
        const clipStart = args.clipStart ?? 0;
        // Markers are timeline-absolute; a piece stays clip-relative.
        const start = Math.max(0, m.inPoint - clipStart);
        const end = Math.min(clipDuration, m.outPoint - clipStart);
        const duration = end - start;
        if (duration < 0.1) {
            return { ok: false, error: 'The In/Out markers don\u2019t cover any part of this clip — put them over the song, then try again.' };
        }
        return { ok: true, pieces: [{ start: +start.toFixed(4), duration: +duration.toFixed(4) }] };
    }

    return { ok: false, error: `Unknown cut mode: ${String(mode)}.` };
}

/** ─── Picture link (t_cfaee312, 2026-10-21): piece N ↔ storyboard picture N ──────────────
 *  THE owner rule: \"Create shots\" gives piece 1 storyboard picture 1, piece 2 picture 2… in
 *  STORY order. That picture becomes the shot's FIRST FRAME (seg.firstKey — a durable MediaKey,
 *  never blob:). Pure, so the caller (the canvas / the AD) shares ONE definition of the pairing.
 *
 *  - Pieces are sorted by `start` (the story order of the cut — never array position).
 *  - Pictures keep the GIVEN order (that is storyboard order, by id: `shot-N`), minus any key
 *    already used as some shot's first frame (`usedKeys`) — a picture already on a shot is skipped.
 *  - Zip: piece i ↔ picture i. More pieces than pictures → the extra pieces get NO entry
 *    (their boxes stay empty). More pictures than pieces → the leftovers are simply not returned
 *    (they stay on the canvas). Identity by id only.
 *
 *  Deterministic tie-break: equal `start` keeps the callers' incoming order (stable sort). */
export interface PictureLike { id: string; key: string }

export function pairPiecesWithPictures(
    pieces: readonly { id: string; start: number }[],
    pictures: readonly PictureLike[],
    usedKeys: ReadonlySet<string>,
): Map<string, { pictureId: string; key: string }> {
    const out = new Map<string, { pictureId: string; key: string }>();
    // Stable sort by start (identity by id, never position) — ties keep the incoming order.
    const ordered = pieces
        .map((p, i) => ({ p, i }))
        .sort((a, b) => (a.p.start - b.p.start) || (a.i - b.i))
        .map((x) => x.p);
    const free = pictures.filter((pic) => !!pic.key && !usedKeys.has(pic.key));
    const n = Math.min(ordered.length, free.length);
    for (let i = 0; i < n; i++) {
        const pic = free[i];
        out.set(ordered[i].id, { pictureId: pic.id, key: pic.key });
    }
    return out;
}
