/* ═══════════════════════════════════════════════════════════════
   THE SHOT'S MODE FOLLOWS WHAT YOU GIVE IT (owner GO 2026-11-14:
   "if the user adds a picture/video/audio, the card should just change").

   ONE pure decider, every door: the Properties input slots (setShotInput), the canvas wiring pass +
   cables (MuybridgeNodeGraph), the green sound cable (linkShotToSound) and the AD's doors.

   - The mode (the shot's `job`) is DERIVED from what is plugged in, on the SAME model, when that
     model has a mode that takes it: nothing → Text to Video; start frame → Image to Video; start +
     end → First & Last Frame; 3+ pictures → Keyframes; sound → its audio mode; a source video or
     reference pictures (alone or mixed with sound) → its reference / video mode. Removing goes back.
   - The model is NEVER swapped: a mode is only chosen from the model's OWN modes. An input no mode
     of the model takes stays on the shot, shown as unused with "<Model> can't take sound" + the
     models that can (`cantTake`). Nothing is dropped silently.
   - The maker's limits for the mode (`modeLimitProblems`) are said before any spend.

   Pure: no store, no registry (the headless AD server loads it). The model list comes in.
   ═══════════════════════════════════════════════════════════════ */
import type { Job, JobSpec, ModelCapability } from './capability-map';
import { findPickModel, plainModelName, TOOL_NAME, JOB_LABEL } from './capability-map';

/** The five things a video shot can be given (Properties rows + card cable points). */
export type ShotInput = 'first' | 'last' | 'refs' | 'audio' | 'video';
export const SHOT_INPUTS: readonly ShotInput[] = ['first', 'last', 'refs', 'audio', 'video'];

/** What is plugged into a shot right now. `refs` = how many reference pictures. */
export interface ShotInputs {
    first?: boolean;
    last?: boolean;
    /** 3+ pictures wired = a Keyframes shot (Card KF-3). */
    keyframes?: boolean;
    refs?: number;
    audio?: boolean;
    video?: boolean;
}

/** The jobs this decider owns. Any other job (extend, retake, the sound jobs…) is left alone. */
export const MODE_JOBS: ReadonlySet<Job> = new Set<Job>([
    'text-to-video', 'image-to-video', 'first-last-frame', 'keyframes', 'audio-to-video', 'video-to-video',
]);

const WORD: Record<ShotInput, string> = {
    first: 'a start frame', last: 'an end frame', refs: 'reference pictures', audio: 'sound', video: 'a source video',
};
/** Plain word for an input ("sound", "a source video"). */
export const inputWord = (i: ShotInput): string => WORD[i];

const isImage = (s: string) => /^image\??$/i.test(s);
const optional = (s: string) => s.endsWith('?');

/** Does THIS mode (one job spec of a model) take this input? Read from the spec's own `inputs`. */
export function specTakes(spec: JobSpec, input: ShotInput): boolean {
    const images = spec.inputs.filter(isImage).length;
    const has = (re: RegExp) => spec.inputs.some(i => re.test(i));
    switch (input) {
        case 'first': return spec.job !== 'video-to-video' && (images >= 1 || has(/first|keyframe/i));
        case 'last': return spec.job !== 'video-to-video' && (images >= 2 || has(/last|keyframe/i));
        // Reference pictures go to a reference mode: a video mode that also takes pictures (Seedance reference-to-video).
        // (a video-edit mode that REQUIRES a video — Wan Animate, Relight — is not a reference mode).
        case 'refs': return spec.job === 'video-to-video' && images >= 1 && !spec.inputs.some(i => /^video$/i.test(i));
        case 'audio': return has(/audio/i);
        case 'video': return has(/video/i);
    }
}

/** Every REQUIRED input of the spec is there (a mode is never chosen that can't run on what's plugged in). */
function requiredMet(spec: JobSpec, inp: ShotInputs): boolean {
    const reqImages = spec.inputs.filter(i => isImage(i) && !optional(i)).length;
    const pics = (inp.first ? 1 : 0) + (inp.last ? 1 : 0) + (spec.job === 'video-to-video' ? (inp.refs ?? 0) : 0);
    if (pics < reqImages) return false;
    if (spec.inputs.some(i => /^audio$/i.test(i)) && !inp.audio) return false;
    if (spec.inputs.some(i => /^video$/i.test(i)) && !inp.video) return false;
    return true;
}

/** The mode's name as the header says it. A video mode that takes optional refs is the maker's reference mode. */
export function modeName(job: Job, spec?: JobSpec | null): string {
    if (job === 'video-to-video' && spec && spec.inputs.some(optional)) return 'Reference to Video';
    return TOOL_NAME[job] ?? JOB_LABEL[job];
}

export interface Alternative { pick: string; name: string }
export interface ShotMode {
    job: Job;
    /** An input on the shot that THIS mode doesn't use — shown as unused, with the reason. */
    unused: Array<{ input: ShotInput; why: string }>;
    /** An input no mode of the model takes: the plain line + the models that can (by pick id). */
    cantTake: Array<{ input: ShotInput; line: string; alternatives: Alternative[] }>;
}

const VIDEO_MODES: readonly Job[] = ['text-to-video', 'image-to-video', 'first-last-frame', 'keyframes', 'audio-to-video', 'video-to-video'];

/** The jobs to try, best first, for what is plugged in, each with the input that asks for it. */
function wishes(inp: ShotInputs): Array<{ job: Job; driver?: ShotInput }> {
    const out: Array<{ job: Job; driver?: ShotInput }> = [];
    // Order = what wins: a source video, then sound (the sound shot rule, KF-1), then reference pictures, then frames.
    if (inp.video) out.push({ job: 'video-to-video', driver: 'video' });
    if (inp.audio) {
        if (inp.refs || inp.video) out.push({ job: 'video-to-video', driver: 'audio' });
        out.push({ job: 'audio-to-video', driver: 'audio' }, { job: 'video-to-video', driver: 'audio' });
    }
    if (inp.refs) out.push({ job: 'video-to-video', driver: 'refs' });
    if (inp.keyframes) out.push({ job: 'keyframes', driver: 'first' });
    if (inp.first && inp.last) out.push({ job: 'first-last-frame', driver: 'last' });
    if (inp.first || inp.last) out.push({ job: 'image-to-video', driver: 'first' });
    out.push({ job: 'text-to-video' });
    return out;
}

/** The wish alone (no model known yet — "best available" follows the job, as it always has). */
function wishedJob(inp: ShotInputs): Job { return wishes(inp)[0].job; }

/**
 * THE decider. `model` = the shot's model (its pick, else the one the card shows). `models` = the menu list,
 * for the "models that can" list. Never returns a job the model doesn't have (when the model is known).
 */
export function shotModeFor(model: ModelCapability | undefined, inp: ShotInputs, models: readonly ModelCapability[] = []): ShotMode {
    if (!model) return { job: wishedJob(inp), unused: [], cantTake: [] };
    const specOf = (j: Job) => model.jobs.find(s => s.job === j);
    let chosen: JobSpec | undefined;
    for (const w of wishes(inp)) {
        const spec = specOf(w.job);
        if (!spec || !requiredMet(spec, inp)) continue;
        if (w.driver && !specTakes(spec, w.driver)) continue;
        chosen = spec; break;
    }
    // A model with no video mode that fits at all (e.g. a video-edit-only model with nothing plugged in): keep its
    // first video mode — the Make check then names the missing input; the model is still never changed.
    chosen ??= model.jobs.find(s => VIDEO_MODES.includes(s.job)) ?? model.jobs[0];
    const job = chosen?.job ?? wishedJob(inp);
    const name = plainModelName(model);
    const present = SHOT_INPUTS.filter(i => (i === 'refs' ? (inp.refs ?? 0) > 0 : !!inp[i]));
    const unused: ShotMode['unused'] = [];
    const cantTake: ShotMode['cantTake'] = [];
    for (const i of present) {
        if (chosen && specTakes(chosen, i)) continue;
        // In Keyframes mode the start/end pictures are the first/last keyframes — they ARE used.
        if (job === 'keyframes' && (i === 'first' || i === 'last')) continue;
        if (model.jobs.some(s => specTakes(s, i))) {
            unused.push({ input: i, why: `${name} doesn't use ${WORD[i]} in ${modeName(job, chosen)}` });
        } else {
            const line = `${name} can't take ${WORD[i]}`;
            unused.push({ input: i, why: line });
            cantTake.push({ input: i, line, alternatives: modelsThatTake(i, models, model) });
        }
    }
    return { job, unused, cantTake };
}

/** The models (menu rows) that have a video mode taking this input — the one-click list. */
export function modelsThatTake(input: ShotInput, models: readonly ModelCapability[], except?: ModelCapability): Alternative[] {
    const seen = new Set<string>();
    const out: Alternative[] = [];
    for (const m of models) {
        if (m === except || m.wired === false) continue;
        if (!m.jobs.some(s => VIDEO_MODES.includes(s.job) && specTakes(s, input))) continue;
        const pick = `${m.manifestId}|${m.modelId}`;
        if (seen.has(pick)) continue;
        seen.add(pick);
        out.push({ pick, name: plainModelName(m) });
    }
    return out;
}

/**
 * The line an EMPTY slot says when the current mode doesn't take it ("Not on this model" made accurate):
 * the same model can → "Not in this mode — adding one switches to <mode>"; it can't → "<Model> can't take <x>".
 * null = the current mode takes it (the slot shows its normal role).
 */
export function slotLine(model: ModelCapability | undefined, job: Job, inp: ShotInputs, input: ShotInput): { line: string; can: boolean } | null {
    if (!model) return null;
    const spec = model.jobs.find(s => s.job === job);
    if (spec && specTakes(spec, input)) return null;
    if (job === 'keyframes' && (input === 'first' || input === 'last')) return null;
    const withIt = shotModeFor(model, { ...inp, [input]: input === 'refs' ? Math.max(1, inp.refs ?? 0) : true });
    if (!withIt.cantTake.some(c => c.input === input)) {
        const to = model.jobs.find(s => s.job === withIt.job);
        return withIt.job === job ? null : { line: `Not in this mode — adding one switches to ${modeName(withIt.job, to)}`, can: true };
    }
    return { line: `${plainModelName(model)} can't take ${WORD[input]}`, can: false };
}

/* ─── The shot's facts → inputs (ONE reading, every door) ─────────────────────────────────── */

/** The shot fields this module reads. */
export interface ModeShot {
    job: Job;
    jobPicked?: true;
    modelPick?: string;
    firstKey?: string;
    lastKey?: string;
    keyframes?: ReadonlyArray<unknown>;
    refKeys?: readonly string[];
    inputAudioKey?: string;
    inputVideoKey?: string;
    source: { kind: string; clipId?: string; assetId?: string };
    soundUnlinked?: boolean;
}

/** What the canvas knows about a shot's wires (absent = only the shot's own fields). */
export interface WireFacts { hasFirst?: boolean; hasLast?: boolean; hasKeyframes?: boolean }

export function shotInputsOf(seg: ModeShot, wires: WireFacts = {}): ShotInputs {
    const linkedSound = seg.source?.kind === 'sound' && !!seg.source.clipId && !seg.soundUnlinked;
    return {
        first: !!(wires.hasFirst ?? seg.firstKey) || (seg.source?.kind === 'picture' && !!seg.source.assetId),
        last: !!(wires.hasLast ?? seg.lastKey),
        keyframes: wires.hasKeyframes ?? (seg.keyframes?.length ?? 0) >= 3,
        refs: seg.refKeys?.length ?? 0,
        audio: linkedSound || !!seg.inputAudioKey,
        video: !!seg.inputVideoKey,
    };
}

/**
 * The patch that puts a shot on the mode its inputs ask for — the ONE write every door makes. null = nothing to change.
 * `shownPick` = the model the card shows when the shot has no pick ("best available"): it is PINNED when the mode
 * changes, so the engine shown stays the engine that runs. A job the user picked (`jobPicked`) wins unless
 * `inputChanged` (an input door clears the pick: adding / removing an input re-derives).
 */
export function shotModePatch(
    seg: ModeShot, wires: WireFacts, models: readonly ModelCapability[],
    opts: { shownPick?: string; inputChanged?: boolean } = {},
): { job: Job; modelPick?: string; jobPicked?: undefined } | null {
    if (!MODE_JOBS.has(seg.job)) return null;
    if (seg.jobPicked && !opts.inputChanged) return null;
    const pick = seg.modelPick || opts.shownPick;
    const model = findPickModel(models, pick);
    const { job } = shotModeFor(model, shotInputsOf(seg, wires), models);
    if (job === seg.job && !(seg.jobPicked && opts.inputChanged)) return null;
    return {
        job,
        ...(seg.jobPicked ? { jobPicked: undefined } : {}),
        ...(!seg.modelPick && pick && job !== seg.job ? { modelPick: pick } : {}),
    };
}

/* ─── The maker's limits for a mode (said by the Make check before any spend) ─────────────── */

interface RefLimits { images: number; videos: number; videoTotal: [number, number]; audios: number; audioTotal: number; audioNeedsPictureOrVideo: boolean; doc: string }
/** Reference-to-video limits, from the makers' docs (read 2026-11-14). Keyed by manifest id. */
export const REFERENCE_LIMITS: Record<string, RefLimits> = {
    // https://fal.ai/models/bytedance/seedance-2.0/reference-to-video/llms.txt — "Up to 9 images", "Up to 3 videos,
    // combined duration must be between 2 and 15 seconds", "Up to 3 files, combined duration must not exceed 15 seconds",
    // "At least one reference image or video is required."
    'fal-seedance': { images: 9, videos: 3, videoTotal: [2, 15], audios: 3, audioTotal: 15, audioNeedsPictureOrVideo: true, doc: 'https://fal.ai/models/bytedance/seedance-2.0/reference-to-video' },
    // https://fal.ai/models/bytedance/seedance-2.5/reference-to-video/llms.txt — "Up to 30 images", "Up to 10 videos …
    // combined duration must not exceed 30.2 seconds" (each 1.8–30.2 s), audio "Up to 10 files … combined ≤ 30.2 s".
    'fal-seedance-2.5': { images: 30, videos: 10, videoTotal: [1.8, 30.2], audios: 10, audioTotal: 30.2, audioNeedsPictureOrVideo: false, doc: 'https://fal.ai/models/bytedance/seedance-2.5/reference-to-video' },
};

/** Problems with what's plugged in vs the mode's real limits — plain lines, [] = fine. Seconds are optional
 *  (a length we don't know yet is not guessed). */
export function modeLimitProblems(model: ModelCapability | undefined, job: Job, inp: ShotInputs, secs: { audio?: number; video?: number } = {}): string[] {
    if (!model || job !== 'video-to-video') return [];
    const lim = REFERENCE_LIMITS[model.manifestId];
    if (!lim) return [];
    const name = plainModelName(model);
    const out: string[] = [];
    const pics = (inp.refs ?? 0);
    if (pics > lim.images) out.push(`${name} takes at most ${lim.images} reference pictures (this shot has ${pics})`);
    if (secs.video != null && (secs.video < lim.videoTotal[0] || secs.video > lim.videoTotal[1])) {
        out.push(`${name}'s reference video must be ${lim.videoTotal[0]}–${lim.videoTotal[1]} s (this one is ${secs.video.toFixed(1)} s)`);
    }
    if (secs.audio != null && secs.audio > lim.audioTotal) out.push(`${name} takes at most ${lim.audioTotal} s of sound (this is ${secs.audio.toFixed(1)} s)`);
    if (lim.audioNeedsPictureOrVideo && inp.audio && !pics && !inp.video) out.push(`${name} needs a reference picture or video with the sound`);
    return out;
}

/* ─── What a shot SENDS on its mode (the request builder's one rule; the runner reads it) ─────── */
export interface ShotSendPlan {
    /** 'linked' = the slice of the timeline sound under the shot; a MediaKey = the sound given in Properties / by the AD. */
    audio: 'linked' | string | null;
    /** The source video's MediaKey (reference / video mode). */
    video: string | null;
    /** The shot's own reference pictures (reference / video mode). */
    refs: string[];
    /** `shotMode` on the body — set only for the reference / video mode (the server's capability needs it when no video rides). */
    shotMode?: 'video-to-video';
}
/** The inputs that ride with the shot's CURRENT mode — an input the mode doesn't use is never sent (it is shown unused). */
export function shotSendPlan(seg: ModeShot): ShotSendPlan {
    const linked = seg.source?.kind === 'sound' && !!seg.source.clipId && !seg.soundUnlinked;
    const sound = linked ? 'linked' as const : seg.inputAudioKey ?? null;
    if (seg.job === 'audio-to-video') return { audio: sound, video: null, refs: [] };
    if (seg.job === 'video-to-video') return { audio: sound, video: seg.inputVideoKey ?? null, refs: [...(seg.refKeys ?? [])], shotMode: 'video-to-video' };
    return { audio: null, video: null, refs: [] };
}
