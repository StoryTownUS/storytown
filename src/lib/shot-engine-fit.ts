/* FIX N1 (KC9-4, Klotho check 9, 2026-11-18): WHY an engine can't make THIS Storyboard shot — the model list's
   "Can't make this shot" rows said "needs a picture" on every row of 1C, which HAS a picture (the reason was read from
   the shot's own kind, Text to Video, never from the shot). ONE pure function, read from the shot's plan facts (the tool
   picked, its picture, its line read, its Bible pictures, its shape, its length) and the engine's own facts (its Start
   from tools = studio-bridge `startModesOf`, the modes' inputs + lengths, the shapes its door makes). Display only:
   nothing here changes what is sent (lib/shot-video-plan stays the one sender). */
import type { Job, JobSpec, ModelCapability } from '@/lib/capability-map';
import { JOB_LABEL, maxLength } from '@/lib/capability-map';
import { startModesOf, type StartModes } from '@/lib/studio-bridge/reference-images';
import { START_FROM_WORDS, START_FROM_JOB, shotShapeWhy, type ShotVideoPlan, type StartFrom } from '@/lib/shot-video-plan';

export interface ShotFitFacts {
    /** The Start from tab picked (undefined = none yet). */
    tool?: StartFrom;
    /** The shot's selected Storyboard picture exists. */
    hasPicture: boolean;
    /** A made line read rides with the shot (its sound). */
    hasSound: boolean;
    /** At least one Story Bible picture (people / place / props) for Ingredients. */
    hasRefs: boolean;
    /** The shape the shot is asked at ("21:9", "2.39:1"). */
    aspect: string;
    seconds: number;
    /** The shot's own kind (the card's job) — the last reason when nothing else is wrong. */
    job: Job;
    /** The shapes the engine's door makes (video-cell `doorAspects`); [] / absent = not stated (never a reason). */
    aspectsOf?: (m: ModelCapability) => readonly string[];
    /** Test seam: the engine's Start from tools (default studio-bridge `startModesOf`). */
    modesOf?: (m: ModelCapability) => StartModes;
}

/** The facts of the shot from its live plan (the SAME plan the runner sends). */
export function fitFactsOfPlan(plan: Pick<ShotVideoPlan, 'startFrom' | 'uses' | 'skips' | 'seconds'>, o: { aspect: string; job: Job; aspectsOf?: ShotFitFacts['aspectsOf'] }): ShotFitFacts {
    const all = [...plan.uses, ...plan.skips];
    return {
        tool: plan.startFrom,
        hasPicture: all.some((i) => i.kind === 'first-frame' && !!i.key),
        hasSound: all.some((i) => i.kind === 'line-read' && !!i.key),
        hasRefs: all.some((i) => (i.kind === 'person' || i.kind === 'location' || i.kind === 'set' || i.kind === 'prop') && !!i.key),
        aspect: o.aspect, seconds: plan.seconds, job: o.job, ...(o.aspectsOf ? { aspectsOf: o.aspectsOf } : {}),
    };
}

const requires = (s: JobSpec, re: RegExp) => s.inputs.some((i) => re.test(i) && !i.endsWith('?'));
const VIDEO_MODES: readonly Job[] = ['text-to-video', 'image-to-video', 'audio-to-video', 'first-last-frame', 'keyframes'];

/** The shape reason alone — GUARD Q2: ONE check, lib/shot-video-plan `shotShapeWhy` (re-exported here for its readers). */
export { shotShapeWhy };

/** The plain reason, e.g. "makes 16:9 · 9:16 · 1:1 — this shot is 21:9", "needs a sound clip", "no First frame mode". */
export function shotEngineCantWhy(model: ModelCapability, f: ShotFitFacts): string {
    if (f.tool) {
        const modes = (f.modesOf ?? ((m) => startModesOf(m.manifestId, m.modelId, m.jobs)))(model);
        const word = START_FROM_WORDS[f.tool];
        if (!(f.tool === 'first-frame' ? modes.firstFrame : modes.ingredients)) return `no ${word} mode`;
        // the modes this tool can run on the engine (First frame opens on a picture; Ingredients needs none)
        const specs = model.jobs.filter((s) => VIDEO_MODES.includes(s.job) && (f.tool === 'first-frame' ? s.inputs.some((i) => /^image\??$/i.test(i)) : !requires(s, /^image$/i)));
        if (specs.length && specs.every((s) => requires(s, /audio/i)) && !f.hasSound) return 'needs a sound clip — this shot has no line read made yet';
        if (f.tool === 'first-frame' && !f.hasPicture) return 'needs a picture — this shot has none yet';
        if (f.tool === 'ingredients' && !f.hasRefs) return 'needs a Story Bible picture — this shot has none yet';
        const max = Math.max(...(specs.length ? specs : model.jobs).map((s) => maxLength(s) ?? Infinity));
        if (Number.isFinite(max) && f.seconds > max + 0.05) return `up to ${+max.toFixed(3)} s — this shot is ${+f.seconds.toFixed(2)} s`;
    }
    const shape = shotShapeWhy(model, f);
    if (shape) return shape;
    // nothing about the shot itself: the engine has no mode of the shot's own job — FIX O1 (KC10-5): with a Start from
    // the job IS the tool's (First frame = Image to Video, Ingredients = Reference to Video), never the card's kind
    const job = f.tool ? START_FROM_JOB[f.tool].label : JOB_LABEL[f.job];
    return `no ${job} mode — this shot is ${job}`;
}
