/* ═══════════════════════════════════════════════════════════════
   Capability map — WHAT each model can actually do (2026-10-16)

   the owner: "every tool is video, audio or both … knowing exactly what model
   does what is where the work really is." Segments and menus ask THIS file:
   "which jobs can this user do with their keys, which models can do this job,
   and does this length fit?" — job first, then model.

   Data: capability-map.data.ts (generated from the verified research in
   ~/StoryTown/research/capability-map/*.json — every entry cites the provider's
   own docs). This file is the pure logic (tested). MENUS DO NOT READ THE RESEARCH
   RAW: they read MENU_MODELS (menu-models.ts) — the Studio Bridge manifests are the
   ONE model list; research only supplies numbers for models the manifests carry.

   It does NOT route or call anything — the Studio Bridge still does that. When a
   segment runs, it hands the bridge the job + chosen model.
   ═══════════════════════════════════════════════════════════════ */

import { cellTruth, keyFieldOf, keyFieldSet, type CellFacts, type CellTruth, type TruthContext } from './studio-bridge/cell-truth';

/** What a segment can ask for. Film words live in JOB_LABEL. */
export type Job =
    | 'text-to-video' | 'image-to-video' | 'first-last-frame' | 'keyframes' | 'audio-to-video'
    | 'video-to-video' | 'extend' | 'retake' | 'reframe' | 'upscale-video'
    | 'video-to-audio' | 'lipsync' | 'hdr'
    // TOOLS-C1 (2026-11-07): finishing jobs. Only 'video-matte' has rows (Bria Video BG /
    // VEED on fal) today — 'refine'/'decompress'/'clean-plate' are names ONLY, for the Tool
    // pickers to read later (no capability/manifest/rows yet; see FINISHING_JOB_CAPABILITY in
    // finishing-tool.ts — calling runFinishingTool for one of these throws loudly).
    | 'video-matte' | 'refine' | 'decompress' | 'clean-plate'
    // TOOLS-B7 (2026-11-07): 'grade' (AI look on a clip) — a NAME only; TOOLS-C3 adds its rows.
    // TOOLS-C3 (2026-11-07): 'grade' spans BOTH media — fal Color Correction (pictures only)
    // AND the HDR/prompt-driven video-edit engines (LTX-2.3 HDR, Runway Aleph 2.0, Luma Ray 3.2
    // Modify, Kling O3 Edit — reused cells, see their manifests). 'colorize' is video-only
    // (black-and-white footage → color: LTX-2.3 Colorization, Topaz Colorize Video).
    | 'grade' | 'colorize'
    // UPRES LADDER (2026-12-08): the maker's own draft finish (same take, bigger) — Seedance 2.5 / FLUX 3.
    | 'finish-draft'
    | 'text-to-image' | 'image-edit' | 'upscale-image' | 'remove-background'
    | 'text-to-speech' | 'text-to-music' | 'text-to-sfx' | 'audio-to-audio';

export type Medium = 'video' | 'audio' | 'image';

/** The key that unlocks a model (matches the user's key bag names loosely). */
export type KeyName =
    | 'fal' | 'google' | 'ltx' | 'runway' | 'kling' | 'luma' | 'openrouter' | 'replicate'
    | 'elevenlabs' | 'openai' | 'comfyui' | 'hedra' | 'synclabs' | 'higgsfield' | 'bfl'
    | 'stability' | 'minimax' | 'suno' | 'akool';

export interface JobSpec {
    job: Job;
    /** e.g. ['audio', 'image?', 'text?'] — '?' = optional */
    inputs: string[];
    output: 'video' | 'video+audio' | 'image' | 'audio';
    /** Exact allowed lengths (seconds), if the model only accepts a list */
    durationsSec?: number[] | null;
    minSec?: number | null;
    maxSec?: number | null;
    /** Output length = the input sound/video (e.g. LTX audio-to-video) */
    lengthFollowsInput?: boolean;
    resolutions?: string[] | null;
    fps?: number[] | null;
    /** Encode quality modes the model supports (fal enum: standard | high). */
    bitrateModes?: ('standard' | 'high')[];
    aspects?: string[] | null;
    extras?: string[];
    pricePerSec?: number | null;
    priceNote?: string | null;
    limitsNote?: string | null;
    /** UPRES LADDER (2026-12-08): upscale-video GPU rows only — the biggest output SHORT edge this recipe makes
     *  (4320 = 7680 × 4320). API engines declare it on their ModelSpec (`upscaleMaxShortEdge`). Absent = 2160. */
    maxShortEdge?: number;
}

export interface ModelCapability {
    manifestId: string;
    provider: string;
    modelId: string;
    name: string;
    keyNeeded: KeyName;
    jobs: JobSpec[];
    sources: string[];
    verified: string;
    /** Where our Studio Bridge manifest disagrees with the provider's docs (bridgedev to fix) */
    ourManifestDiffers?: string[];
    notStated?: string[];
    /** Where the per-job numbers came from: the cited research ('research') or, for a live
     *  manifest model nobody researched yet, the Studio Bridge manifest itself ('manifest').
     *  Set by menu-models.ts; absent on raw research rows. */
    source?: 'research' | 'manifest';
    /** The manifest's `wireVerified` — a real run passed on StoryTown. `false` engines rank
     *  after proven ones the keys reach, so a default pick is never an unproven engine.
     *  Absent (GPU workflows, router doors) = not a manifest model, ranked as proven. */
    proven?: boolean;
    /** Old `manifestId|modelId` spellings of this row (the research's fal endpoint path, before
     *  menu-models re-keyed it to the manifest's model id) — a saved pick by the old id still
     *  finds its model, never a silent swap to the default. */
    aliases?: string[];
    /** `false` = the maker offers this model but StoryTown has no wire for it yet (its live manifest
     *  doesn't carry it). Shown greyed with NOT_WIRED_NOTE, ranked last, never the default pick; a pick
     *  of it is refused loudly by the run, never swapped. Absent = wired. Set by menu-models.ts. */
    wired?: boolean;
}

/** The short TOOL name — the same word as the bottom-bar tool that made the shot (2026-10-17). */
export const TOOL_NAME: Partial<Record<Job, string>> = {
    // Industry names (the owner 2026-10-17: "use what people are used to … in generative AI").
    'text-to-video': 'Text to Video',
    'image-to-video': 'Image to Video',
    'first-last-frame': 'First & Last Frame',
    // KF-3b (owner wording 2026-10-22): the card foot + Properties head read "Keyframes to Video"
    // — TOOL_NAME is the lever; JOB_LABEL keeps the film word "Keyframes".
    'keyframes': 'Keyframes to Video',
    'audio-to-video': 'Audio to Video',
    'video-to-video': 'Video to Video',
    'text-to-speech': 'Text to Speech',
    'text-to-music': 'Text to Music',
    'text-to-sfx': 'Text to SFX',
};

export const JOB_LABEL: Record<Job, string> = {
    'text-to-video': 'Text to Video',
    'image-to-video': 'Image to Video',
    'first-last-frame': 'First & Last Frame',
    'keyframes': 'Keyframes',
    'audio-to-video': 'Audio to Video',
    'video-to-video': 'Video to Video',
    'extend': 'Extend a shot',
    'retake': 'Redo part of a shot',
    'reframe': 'Reframe (new aspect ratio)',
    'upscale-video': 'Sharpen / upscale a shot',
    'video-to-audio': 'Sound effects for this shot',
    'lipsync': 'Lip-sync to a voice',
    'hdr': 'Make it HDR',
    'video-matte': 'Remove the background (video)',
    'refine': 'Refine details',
    'decompress': 'Decompression (de-artifact)',
    'clean-plate': 'Clean plate',
    'grade': 'Grade (colour / look)',
    'colorize': 'Colorize (black & white footage)',
    'finish-draft': 'Finish a draft (same take, bigger)',
    'text-to-image': 'Text to Image',
    'image-edit': 'Edit a picture',
    'upscale-image': 'Upscale a picture',
    'remove-background': 'Cut out the subject',
    'text-to-speech': 'Text to Speech',
    'text-to-music': 'Text to Music',
    'text-to-sfx': 'Text to SFX',
    'audio-to-audio': 'Change a voice or sound',
};

export const JOB_MEDIUM: Record<Job, Medium> = {
    'text-to-video': 'video', 'image-to-video': 'video', 'first-last-frame': 'video', 'keyframes': 'video', 'audio-to-video': 'video',
    'video-to-video': 'video', 'extend': 'video', 'retake': 'video', 'reframe': 'video', 'upscale-video': 'video',
    'video-to-audio': 'audio', 'lipsync': 'video', 'hdr': 'video',
    'video-matte': 'video', 'refine': 'video', 'decompress': 'video', 'clean-plate': 'video',
    'grade': 'video', 'colorize': 'video', 'finish-draft': 'video',
    'text-to-image': 'image', 'image-edit': 'image', 'upscale-image': 'image', 'remove-background': 'image',
    'text-to-speech': 'audio', 'text-to-music': 'audio', 'text-to-sfx': 'audio', 'audio-to-audio': 'audio',
};

/** Which keys does the user have? (names from KeyName). */
export type KeySet = ReadonlySet<KeyName>;

/** Every (model, spec) able to do `job`, unlocked or not. */
export function modelsForJob(map: readonly ModelCapability[], job: Job): Array<{ model: ModelCapability; spec: JobSpec }> {
    const out: Array<{ model: ModelCapability; spec: JobSpec }> = [];
    for (const model of map) for (const spec of model.jobs) if (spec.job === job) out.push({ model, spec });
    return out;
}

/** The jobs this user can do now, plus the jobs they can't (with the key that would unlock them). */
export function jobsFor(map: readonly ModelCapability[], keys: KeySet | TruthContext): { available: Job[]; locked: Array<{ job: Job; needs: KeyName[] }> } {
    const all = new Set<Job>();
    for (const m of map) for (const s of m.jobs) all.add(s.job);
    const available: Job[] = [];
    const locked: Array<{ job: Job; needs: KeyName[] }> = [];
    for (const job of all) {
        const ms = modelsForJob(map, job);
        // GRID-HONEST: a job is available when cellTruth calls at least one of its models usable here.
        const ctx = truthContextOf(keys);
        if (ms.some(x => menuRowTruth(x.model, ctx).usable)) available.push(job);
        else locked.push({ job, needs: [...new Set(ms.map(x => x.model.keyNeeded))] });
    }
    const order = Object.keys(JOB_LABEL) as Job[];
    const byOrder = (a: Job, b: Job) => order.indexOf(a) - order.indexOf(b);
    available.sort(byOrder);
    locked.sort((a, b) => byOrder(a.job, b.job));
    return { available, locked };
}

/**
 * How many pictures a KEYFRAMES shot may carry on this model — read from the model's OWN
 * capability entry (`limitsNote`, e.g. FLUX 3's "up to 10 keyframes"), never hard-coded in the
 * panel. Falls back to our own shared cap when the entry doesn't state one.
 */
export function maxKeyframesOf(spec: JobSpec | undefined | null, fallback: number): number {
    const text = `${spec?.limitsNote ?? ''} ${(spec?.extras ?? []).join(' ')}`;
    // "up to 10 keyframes", "at most 8 keyframes", "keyframes(<=64)" — the model's own number.
    const m = text.match(/(\d+)\s*keyframes/i) ?? text.match(/keyframes\s*\(<=\s*(\d+)\)/i);
    const n = m ? Number(m[1]) : NaN;
    return Number.isFinite(n) && n > 0 ? Math.min(n, fallback) : fallback;
}

/** Longest single clip a spec can make (null = not stated / follows input with no stated cap). */
export function maxLength(spec: JobSpec): number | null {
    if (spec.durationsSec && spec.durationsSec.length) return Math.max(...spec.durationsSec);
    return spec.maxSec ?? null;
}

/** What a model makes, first medium only ('video+audio' → 'video') — used to decide which models
 *  belong in the model menu for a shot, and to say WHY a listed model can't take it. */
export function mediumOf(spec: JobSpec): Medium {
    return spec.output.startsWith('video') ? 'video' : (spec.output as Medium);
}

/** Does this model declare ANY job that outputs the shot's medium? (Nothing name-based.) */
export function makesMedium(model: ModelCapability, medium: Medium): boolean {
    return model.jobs.some(s => mediumOf(s) === medium);
}

/** Does the model take real sound IN for `job` (an 'audio' input without '?')? A model that makes
 *  sound from the words/picture alone (text-to-video with 'audio?') does NOT. */
function takesSoundIn(model: ModelCapability, job: Job): boolean {
    return model.jobs.some(s => s.job === job && s.inputs.includes('audio'));
}

/** Does the model take a picture IN for `job`? */
function takesPictureIn(model: ModelCapability, job: Job): boolean {
    return model.jobs.some(s => s.job === job && s.inputs.includes('image'));
}

/**
 * Why this model can't make `job` — ONE short sentence in the panel's own words, read from the
 * map (its declared jobs, their inputs and their length shapes). Never a model-name check.
 * Card KF-5: a model that can't do the shot is GREYED with this reason, never hidden.
 */
export function cantMakeReason(model: ModelCapability, job: Job): string {
    const medium = JOB_MEDIUM[job];
    // 1. Wrong kind of thing entirely (a sound model on a picture shot, or the reverse).
    if (!makesMedium(model, medium)) return medium === 'audio' ? 'makes pictures, not sound' : 'makes sound, not pictures';

    // 2. This model does ONE thing, and it isn't this shot — say what it is. The most specific,
    //    most useful sentence, and the one a bare "no sound input" would hide (a Topaz upscaler is
    //    not "missing sound", it sharpens a clip you already have). Read from its declared job.
    const kinds = new Set(model.jobs.map(s => s.job));
    if (kinds.size === 1) {
        switch ([...kinds][0]) {
            case 'first-last-frame': return 'first + last only';
            case 'video-to-video': return 'works from a clip you already have';
            case 'extend': return 'continues a clip you already have';
            case 'retake': return 'redoes part of a clip';
            case 'reframe': return 'reframes a clip';
            case 'upscale-video': return 'sharpens a clip';
            case 'hdr': return 'makes a clip HDR';
            case 'lipsync': return 'lip-syncs a clip to a voice';
            case 'image-edit': return 'edits a picture';
            case 'upscale-image': return 'upscales a picture';
            case 'remove-background': return 'cuts out a subject from a picture';
            case 'audio-to-audio': return 'changes a sound you already have';
            case 'text-to-image': return 'makes a still picture';
        }
    }

    // 3. It does this KIND of work, but the wrong way in — name what THIS shot needs that the model
    //    doesn't take. All from `jobs[].inputs`.
    if (job === 'audio-to-video' && !takesSoundIn(model, 'audio-to-video')) return 'no sound input';
    if ((job === 'image-to-video' || job === 'first-last-frame') && !takesPictureIn(model, job)) {
        return job === 'first-last-frame' ? 'can’t end on a last picture' : 'needs words only, not a picture';
    }
    if (job === 'text-to-video') return 'needs a picture';
    if (job === 'video-to-video') return 'needs a clip';
    if (job === 'extend') return 'can’t continue a clip';
    if (job === 'lipsync') return 'can’t lip-sync';
    if (job === 'reframe') return 'can’t reframe a clip';
    if (job === 'upscale-video') return 'can’t sharpen a clip';
    if (job === 'hdr') return 'can’t make it HDR';
    if (job === 'retake') return 'can’t redo part of a clip';
    if (job === 'audio-to-audio') return 'can’t change a sound';
    if (job === 'text-to-image') return 'makes video, not a still';
    if (job === 'image-edit') return 'can’t edit a picture';
    if (job === 'upscale-image') return 'can’t upscale a picture';
    if (job === 'remove-background') return 'can’t cut out a subject';
    if (job === 'text-to-speech') return 'can’t speak';
    if (job === 'text-to-music' || job === 'text-to-sfx') return 'can’t make sound';
    if (job === 'video-to-audio') return 'can’t make sound for a clip';

    // 4. Nothing else matched: one plain sentence, never a blank or a stray model name.
    return 'makes a different kind of shot';
}

/**
 * Why this model can't make a shot of `job` at `seconds` seconds — length first (a model that
 * CAN do the job but only up to N s), else the job/input reason above.
 */
export function cantMakeReasonAt(model: ModelCapability, job: Job, seconds?: number): string {
    if (makesMedium(model, JOB_MEDIUM[job]) && model.jobs.some(s => s.job === job)) {
        const max = Math.max(...model.jobs.filter(s => s.job === job).map(s => maxLength(s) ?? Infinity));
        if (Number.isFinite(max) && seconds != null && seconds > max + 0.05) return `up to ${+max.toFixed(3)} s`;
    }
    return cantMakeReason(model, job);
}

export type LengthFit =
    | { kind: 'fits'; requestSec: number }                    // send this length
    | { kind: 'rounds'; requestSec: number; trimSec: number } // model makes a bit more; trim to the segment
    | { kind: 'split'; parts: number[] }                      // too long for one clip: suggested shots
    | { kind: 'unknown' };                                    // docs don't state a limit

/**
 * Does a `seconds`-long segment fit this model's job? Never silently cuts: a too-long
 * segment comes back as a suggested split into shots the model CAN make, as even as
 * the model's allowed lengths permit (music videos cut on the beat; the director can
 * move the cut points).
 */
export function fitLength(spec: JobSpec, seconds: number): LengthFit {
    const EPS = 0.05;
    const max = maxLength(spec);
    if (max == null) return spec.lengthFollowsInput ? { kind: 'fits', requestSec: seconds } : { kind: 'unknown' };
    if (seconds <= max + EPS) {
        if (spec.lengthFollowsInput) return { kind: 'fits', requestSec: seconds };
        const list = spec.durationsSec && spec.durationsSec.length ? [...spec.durationsSec].sort((a, b) => a - b) : null;
        if (!list) {
            const min = spec.minSec ?? 0;
            return { kind: 'fits', requestSec: Math.max(min, seconds) };
        }
        const pick = list.find(d => d >= seconds - EPS)!;
        return Math.abs(pick - seconds) <= EPS ? { kind: 'fits', requestSec: pick } : { kind: 'rounds', requestSec: pick, trimSec: +(pick - seconds).toFixed(3) };
    }
    const n = Math.ceil(seconds / max - 1e-9);
    const base = +(seconds / n).toFixed(3);
    const parts = Array.from({ length: n }, (_, i) => (i < n - 1 ? base : +(seconds - base * (n - 1)).toFixed(3)));
    return { kind: 'split', parts };
}

/* ═══════════════════════════════════════════════════════════════
   Extra-option support (card t_eb29cc5d, Output-node merge, 2026-10-17)

   The old 800px Output node showed every extra option (refs, Union control, motion
   path, region/inpaint, length, synced audio) on EVERY video job, regardless of
   whether the chosen model could use it. Those options now live in the Properties
   panel and are shown ONLY when the picked model's own capability-map entry (its
   JobSpec.extras / duration shape) actually supports them — read from the verified
   research data, never guessed.
   ═══════════════════════════════════════════════════════════════ */
export interface ExtraSupport {
    /** Reference images (Ingredients) — face/prop/outfit consistency. */
    refs: boolean;
    /** Structure guidance (depth/canny/pose/trajectory) from a reference clip. */
    union: boolean;
    /** A drawn motion path/trajectory. */
    motionPath: boolean;
    /** A masked region (inpaint/outpaint). */
    region: boolean;
    /** The segment's own length can be pinned manually (not just auto/model-picked). */
    length: boolean;
    /** The model can generate (or toggle) its own synced audio track. */
    syncAudio: boolean;
    /**
     * Prompt rewrite/expansion (owner rule 2026-10-22: any model-side rewrite is a VISIBLE
     * choice, default OFF). Read from a `prompt-rewrite:<kind>` capability-map entry, never guessed:
     *   'off-on'    — the model has a real off switch (Wan 3.0 → enable_prompt_expansion false) ⇒ Off | On
     *   'low-high'  — the model always rewrites a little; only effort is choosable (FLUX 3 Max) ⇒ Low | High
     *   'off-balanced-quality' — the model has a real off switch with two rewrite strengths
     *                              (MiniMax H3 Max `prompt_expansion_mode`) ⇒ Off | Balanced | Quality
     *   false       — nothing to show
     */
    promptRewrite: 'off-on' | 'low-high' | 'off-balanced-quality' | false;
    /** The model can't be fully off — least-rewriting is the floor ('enhance_prompt_mode' has no off). */
    promptRewriteMin: boolean;
}

const RE = {
    refs: /reference[-_ ]?image/i,
    controls: /^controls:/i,
    trajectory: /trajectory/i,
    region: /inpaint|outpaint|mask/i,
    syncAudio: /audio-toggle/i,
    promptRewrite: /prompt[-_ ]?rewrite:([a-z-]+)/i,
    promptRewriteMin: /prompt[-_ ]?rewrite-min/i,
};

/** What extras this spec's own capability-map entry supports — read, never guessed. */
export function extraSupportFor(spec: JobSpec | undefined | null): ExtraSupport {
    const extras = spec?.extras ?? [];
    const controlsLine = extras.find(e => RE.controls.test(e));
    return {
        refs: extras.some(e => RE.refs.test(e)),
        union: !!controlsLine,
        // Drawn paths: a controls line that lists trajectory, OR a dedicated 'trajectory:' line (Motion Track).
        motionPath: (!!controlsLine && RE.trajectory.test(controlsLine)) || extras.some(e => /^trajectory:/i.test(e)),
        region: extras.some(e => RE.region.test(e)),
        // Manual length only makes sense when the model doesn't just mirror its input
        // (audio-to-video) and actually states a length shape (a fixed list or a range).
        length: !spec?.lengthFollowsInput && (!!spec?.durationsSec?.length || spec?.minSec != null || spec?.maxSec != null),
        syncAudio: extras.some(e => RE.syncAudio.test(e)),
        // `prompt-rewrite:off-on` → Wan 3.0's real switch; `prompt-rewrite:low-high` → FLUX 3 Max's
        // effort dial. Anything else / absent → no row. `prompt-rewrite-min` marks "can't be fully off".
        promptRewrite: (() => {
            for (const e of extras) {
                const m = e.match(RE.promptRewrite);
                if (m) {
                    const k = m[1].toLowerCase();
                    if (k === 'off-on') return 'off-on';
                    if (k === 'off-balanced-quality') return 'off-balanced-quality';
                    return 'low-high';
                }
            }
            return false as const;
        })(),
        promptRewriteMin: extras.some(e => RE.promptRewriteMin.test(e)),
    };
}

/**
 * Prompt strength — the model's own adherence number, per manifest id. The panel shows a slider only
 * for models listed here; `null` = no such control (the row greys with a reason). Units are the
 * model's own (Kling 3 `cfg_scale` 0–1, LTX 2.5 audio-to-video `guidance_scale` 1–20); `def` is the
 * maker's default, which the slider is centred on and which we send nothing for. Owner rule 2026-10-22.
 */
export function promptStrengthFor(manifestId: string): { min: number; max: number; step: number; def: number } | null {
    if (manifestId === 'fal-kling-v3') return { min: 0, max: 1, step: 0.05, def: 0.5 };
    // Marey Realism V1.5 guidance_scale 0–20 (fal openapi); fal publishes no default — centred on 10, the default of
    // ComfyUI's official Moonvalley node (comfy_api_nodes/nodes_moonvalley.py). Unset = nothing sent (fal decides).
    if (manifestId === 'fal-marey') return { min: 0, max: 20, step: 0.5, def: 10 };
    if (manifestId === 'fal-ltx-a2v' || manifestId === 'fal-ltx-pro-a2v' || manifestId === 'fal-ltx-fast-a2v') {
        return { min: 1, max: 20, step: 0.5, def: 5 };
    }
    return null;
}

/** Advanced ▸ Avoid (negative prompt) and Seed: the engines that really send them (your GPU; Marey's
 *  negative_prompt + seed, fal-marey.ts). The panel and the AD's setShotSettings both read this. */
const NEGATIVE_SEED_ENGINES = new Set(['comfyui', 'fal-marey']);
export const takesNegativeAndSeed = (manifestId: string | undefined): boolean => NEGATIVE_SEED_ENGINES.has(manifestId ?? '');

/**
 * Models this user can use for `job`, best first: unlocked first, then the ones that fit
 * the length in one clip, then cheaper. Locked models stay in the list (greyed, with the key).
 */
/** One row of `rankModels` — the model, its spec, whether the user holds its key, and how its length
 *  fits the shot. Named (Card KF-2, 2026-10-22) because the model menu is now built by an exported
 *  builder that both the Properties panel and the card face use. */
export interface RankedModel {
    model: ModelCapability; spec: JobSpec;
    /** GRID-HONEST: cellTruth(...).usable for this row in THIS browser now — the menu offers exactly these. */
    unlocked: boolean;
    fit: LengthFit | null;
    /** cellTruth's answer for this row (status, label, reason, price label). */
    truth: CellTruth;
}

/* ─── GRID-HONEST: the menus ask cellTruth (studio-bridge/cell-truth), never their own key rule ───
   The facts of a menu row come from its GRID cell (menu-models.ts registers `setMenuFacts` with the
   grid's cell facts — proof on file, wired, GPU, key field, closing date). A list that is not the
   registered menu (hand-made rows in unit tests) is judged from the row's own fields, through the
   SAME cellTruth. */
let menuFacts: ((m: ModelCapability) => CellFacts | null) | null = null;
export function setMenuFacts(fn: (m: ModelCapability) => CellFacts | null): void { menuFacts = fn; }

/** A menu row's facts: its GRID cell's facts when registered, else read off the row itself. */
export function menuRowFacts(m: ModelCapability): CellFacts {
    const f = menuFacts?.(m);
    if (f) return f;
    return {
        manifestId: m.manifestId, modelId: m.modelId, doorName: m.manifestId,
        keyField: keyFieldOf(m.keyNeeded), gpu: m.keyNeeded === 'comfyui',
        wired: m.wired !== false, proven: m.proven !== false, closesOn: null,
        price: null, priceUnit: 'run', priceListed: false,
    };
}

/** A KeySet (KeyNames) or a full TruthContext → the TruthContext cellTruth wants. A KeySet's
 *  'comfyui' entry means the caller asserts the GPU answers (tests); the app passes a real
 *  TruthContext from studio-bridge/browser-truth (live ComfyUI health check). */
export function truthContextOf(keys: KeySet | TruthContext): TruthContext {
    if ('keyBag' in keys && 'gpuReachable' in keys) return keys as TruthContext;
    const k = keys as KeySet;
    return { keyBag: keyFieldSet(k), gpuReachable: k.has('comfyui'), today: new Date().toISOString().slice(0, 10) };
}

/** cellTruth for one menu row in a context. */
export const menuRowTruth = (m: ModelCapability, ctx: TruthContext): CellTruth => cellTruth(menuRowFacts(m), ctx);

export function rankModels(
    map: readonly ModelCapability[], job: Job, keys: KeySet | TruthContext, seconds?: number,
): RankedModel[] {
    const ctx = truthContextOf(keys);
    return modelsForJob(map, job)
        .map(x => { const truth = menuRowTruth(x.model, ctx); return { ...x, truth, unlocked: truth.usable, fit: seconds != null ? fitLength(x.spec, seconds) : null }; })
        // A closed model (the maker's closing date has passed) is never offered, never a default.
        .filter(x => x.truth.status !== 'closed')
        .sort((a, b) => {
            if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
            // Proven before unproven among the engines the keys reach — the default pick
            // (`chosenModel`, first unlocked) is then always an engine that has really run.
            if (a.unlocked) {
                // not wired (maker offers it, we can't run it) < unproven < proven
                const pa = a.model.wired === false ? 2 : a.model.proven === false ? 1 : 0;
                const pb = b.model.wired === false ? 2 : b.model.proven === false ? 1 : 0;
                if (pa !== pb) return pa - pb;
                // GPU DEFAULT (owner 2026-11-14, live A100): while the director's GPU is up (an unlocked GPU row = it
                // answers now) a VIDEO job defaults to it — no per-clip charge — never a paid cloud engine. Lock:
                // engine-names-lock.test.ts. ponytail: video only — picture/sound defaults keep their own order.
                if (/video/.test(a.spec.output) && /video/.test(b.spec.output)) {
                    // Fidelity (DFR) is slow by design — only when NAMED (bestRow), so it never jumps the queue here.
                    const gpuFirst = (m: ModelCapability) => (isGpuModel(m) && m.modelId !== 'ltx-2.5-dfr' ? 0 : 1);
                    const ga = gpuFirst(a.model), gb = gpuFirst(b.model);
                    if (ga !== gb) return ga - gb;
                }
            }
            const oneA = a.fit && (a.fit.kind === 'fits' || a.fit.kind === 'rounds') ? 0 : 1;
            const oneB = b.fit && (b.fit.kind === 'fits' || b.fit.kind === 'rounds') ? 0 : 1;
            if (oneA !== oneB) return oneA - oneB;
            // Voice: ElevenLabs before others (the owner 2026-10-18: "I do prefer 11Labs")
            if (job === 'text-to-speech') {
                const ea = /eleven/i.test(a.model.name) ? 0 : 1, eb = /eleven/i.test(b.model.name) ? 0 : 1;
                if (ea !== eb) return ea - eb;
            }
            return (a.spec.pricePerSec ?? Infinity) - (b.spec.pricePerSec ?? Infinity);
        });
}

/* ─── The ONE default-pick rule (AD-6, 2026-10-23) ───
   The card foot and the AD must read the SAME model. The card gets it from `useSegmentPlan.chosen`;
   the AD used to have its own copy that returned the string 'best available' when nothing was pinned
   — so the AD said "best available" while the card foot showed the real model ("Audio to Video ·
   LTX 2.5 Fast"). This is that rule, in ONE place: a pinned `modelPick` wins (by id, never
   position); otherwise the FIRST unlocked model `rankModels` already put on top. Both doors call
   `chosenModel`, so they can never disagree. */

/** The model a shot is really on: its pinned pick (by `manifestId|modelId`, never position), else the
 *  best the user can actually run (the first `unlocked` row `rankModels` ranked to the top). */
export function chosenModel(ranked: readonly RankedModel[], modelPick: string | undefined): RankedModel | undefined {
    const bare = barePick(modelPick);
    // GPU TEST H6 (owner report #7, 2026-11-14): a PINNED pick that isn't on this job's list is never swapped for the
    // best available — live, an i2v-only GPU pick on a text-to-video shot read "MiniMax H3 Max" (paid) on the card,
    // the AD and the length lock. No row = the caller says the pick can't make this job. ponytail: GPU picks only (the
    // free → paid flip); a legacy bare pick ('fal-ltx') keeps its old fallback.
    const row = bare ? ranked.find(r => pickNames(r.model, bare)) : undefined;
    if (row || bare.startsWith('comfyui|')) return row;
    return ranked.find(r => r.unlocked && r.model.wired !== false); // a not-wired model is never the default
}

/** A pick without the card menu's `gpu:<machine>|` prefix. */
export const barePick = (pick: string | undefined): string => (pick ? pick.replace(/^gpu:[^|]*\|/, '') : '');
/** Does this (bare) pick name this row — its own `manifestId|modelId` or one of its old aliases? Exact only. */
export const pickNames = (m: Pick<ModelCapability, 'manifestId' | 'modelId' | 'aliases'>, bare: string): boolean =>
    `${m.manifestId}|${m.modelId}` === bare || !!m.aliases?.includes(bare);
/** THE pick → row lookup over a list (pure; `findMenuModel` in menu-models binds it to MENU_MODELS).
 *  `gpu:` prefix stripped, then exact id or alias — never a nearest name. */
export function findPickModel<M extends Pick<ModelCapability, 'manifestId' | 'modelId' | 'aliases'>>(list: readonly M[], pick: string | undefined): M | undefined {
    const bare = barePick(pick);
    return bare ? list.find(m => pickNames(m, bare)) : undefined;
}

/** A GPU model's plain name ("LTX-2.5 local two-stage hi-res" → "LTX-2.5 22B Distilled · Two-Stage"), pre-`· your GPU`.
 *  Kept with the capability map because BOTH the card menu and the AD's shot list speak it. ONE name per engine
 *  (owner 2026-11-14: both single-stage rows were "LTX-2.5 22B Distilled" — the AD asked for single-stage and got the
 *  other row). Every workflow runs Lightricks' 22B distilled transformer (workflows/<dir>/manifest.json); old names stay
 *  accepted (engine-names.ts OLD_ENGINE_NAMES). */
export const LTX_GPU_BASE = 'LTX-2.5 22B Distilled';
const LTX_GPU_VARIANT: Record<string, string> = {
    // T1 / R2c (GPU smoke 2026-11-15): both rows once called "Single-Stage" run LTX's TWO-STAGE template (latent x2
    // upsampler + 3 refine steps — workflows/text-image-to-video, image-to-video); the real single stage = the drafts.
    't2v/i2v': `${LTX_GPU_BASE} · Two-Stage Template`, i2v: `${LTX_GPU_BASE} · Two-Stage Template · picture only`, 'two-stage hi-res': `${LTX_GPU_BASE} · Two-Stage`,
    draft: 'LTX 2.5 Draft', // text or picture (the draft file's use_image switch) — workflows/text-image-to-video-draft
    'lip-sync (A2V)': `${LTX_GPU_BASE} · Audio to Video`, 'text-to-audio': `${LTX_GPU_BASE} · Text to Audio`,
    'Union Control': `${LTX_GPU_BASE} · IC-LoRA Union Control`, 'Motion Track': `${LTX_GPU_BASE} · IC-LoRA Motion Track`,
    'Reimagine (union+motion)': `${LTX_GPU_BASE} · Reimagine`, Ingredients: `${LTX_GPU_BASE} · Ingredients`,
};
/** A GPU manifest row (manifestId 'comfyui' or a `comfyui` keyNeeded) — runs on the user's own machine. */
export const isGpuModel = (m: { manifestId: string; keyNeeded?: KeyName }): boolean =>
    m.manifestId === 'comfyui' || m.keyNeeded === 'comfyui';
/** Official LTX name only — no machine suffix (the machine-group title already says which box runs it). */
export function gpuModelName(m: { name: string; manifestId: string; keyNeeded?: KeyName }): string {
    const g = m.name.match(/^LTX-2\.5 local\s*(.*)$/);
    if (!g) return m.name.replace(/\s*\(local\)\s*$/i, '');
    return LTX_GPU_VARIANT[g[1]] ?? g[1];
}
/** The model name as the card FACE spells it — GPU runs read "... · your GPU" (the same suffix the AD
 *  shot list adds). ONE formatter for the card, the model menu and the AD's `shotModelName`. */
export function plainModelName(m: { name: string; manifestId: string; keyNeeded?: KeyName }): string {
    if (!isGpuModel(m)) return m.name;
    const g = m.name.match(/^LTX-2\.5 local\s*(.*)$/);
    if (!g) return m.name.replace(/\s*\(local\)\s*$/i, '') + ' · your GPU';
    return `${gpuModelName(m)} · your GPU`;
}
