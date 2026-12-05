/* ═══════════════════════════════════════════════════════════════
   S25 (owner 2026-11-16, option A) — THE STORYBOARD SHOT IS A PACKAGE MUYBRIDGE COOKS.

   `videoPlanForShot(shotId, modelId, startFrom)` = for the shot's package (buildShotPackage — words, present people,
   location + 3D set, props, line reads, camera move) and the picked video model: what the model WILL use and what it
   will SKIP, every item in plain words, every skip with its reason. VIDEO-J2 (owner 2026-11-17): TWO LOCKED TOOLS —
     'first-frame'  ONLY the shot's selected Storyboard picture opens the video (missing → a plain stop with the fix);
                    never a Bible / reference picture, on any engine
     'ingredients'  ONLY the Bible pictures (people present, the place, set view, props) as references — never a first frame
   The DIRECTOR picks; each engine's tools = studio-bridge `startModesOf` (START_MODES). A tool the engine can't do is a
   plain stop; unset + the engine offers both = a stop "Pick First frame or Ingredients" (never a default invented);
   an engine offering one tool = that tool.
   The capability answers come from the existing tables, never a hand list:
     - the mode (job) + "takes a first frame / sound" = lib/shot-mode `specTakes` over the grid's menu rows (MENU_MODELS)
     - "takes reference pictures, how many, through which door" = studio-bridge `videoReferencePlan` (manifests + GRID)
   `videoRequestOfPlan(plan)` = what is SENT — read ONLY from plan.uses (the runner sends exactly this; R12 checks it).
   Readers: use-segment-runner (the gate + the send), SegmentSettings (Start from + Uses/Skips), the AD's makeSegment.
   Identity by id (entity ids, tech line ids, media keys); no prices anywhere (2026-11-11).
   ═══════════════════════════════════════════════════════════════ */

import type { BibleEntity, ShotRow } from '@/lib/schema';
import type { Job, JobSpec, ModelCapability, RankedModel, KeySet } from '@/lib/capability-map';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';
import { findPickModel, plainModelName, rankModels, TOOL_NAME, JOB_LABEL } from '@/lib/capability-map';
import { specTakes, REFERENCE_LIMITS } from '@/lib/shot-mode';
import { videoReferencePlan, firstFrameIsReference, startModesOf, type ReferencePlan, type StartModes } from '@/lib/studio-bridge/reference-images';
import { referencePictureOf } from '@/lib/bible-mentions';
import { buildShotPackage, type ShotPackage, type PackageProject } from '@/lib/shot-package';
import type { ScreenplayLine } from '@/lib/screenplay-model';

export type StartFrom = 'first-frame' | 'ingredients';
export const START_FROM_WORDS: Record<StartFrom, string> = { 'first-frame': 'First frame', ingredients: 'Ingredients' };

export type PlanItemKind = 'first-frame' | 'person' | 'location' | 'set' | 'prop' | 'line-read' | 'camera' | 'words' | 'length';
export interface PlanItem {
    kind: PlanItemKind;
    /** Plain words ("Teresa's picture", "Teresa's line read"). Never an id. */
    label: string;
    /** Ingredients: the entry's plain name ("CONDUCTOR", "Hall") — the Uses line says these. */
    name?: string;
    /** Identity: the Bible entry (person / location / prop) or the tech line (line read). */
    id?: string;
    /** The durable MediaKey that rides (pictures, the line read). */
    key?: string;
    /** Skips only: why, in plain words ("Seedance can't take sound — the line read is skipped"). */
    why?: string;
}

/** One of the card's two tools on this engine: `off` = greyed, with the plain reason (the tip). */
export interface StartTool { v: StartFrom; label: string; endpoint: string | null; off?: string }

export interface ShotVideoPlan {
    shotId: string;
    /** The tool this plan runs — undefined = none picked yet (the engine offers both; the director must pick). */
    startFrom: StartFrom | undefined;
    /** The two tools as the card shows them on this engine (greyed with why). */
    tools: StartTool[];
    /** The endpoint the picked tool posts to (START_MODES), '' = none. */
    endpoint: string;
    /** The model the plan is for, as the card names it ('' = none picked / known). */
    modelName: string;
    /** The mode the request runs. */
    job: Job;
    uses: PlanItem[];
    skips: PlanItem[];
    /** A plain stop (nothing is sent) + the fix where one exists. */
    stop?: { message: string; fix?: { label: string; shotId: string } };
    /** shot + model + start + what is used/skipped — the skip-ask is accepted once per this. */
    signature: string;
    /** The words sent (the shot's own prompt, else the package words) + the camera move. */
    words: string;
    seconds: number;
    /** start-from-rule: what the shot HAS — its picture, and the Story Bible pieces (with a picture) it is made of. */
    has?: StartFromHas;
}

/* ═══ start-from-rule (owner 2026-11-27): "First frame = you have a picture — made on the storyboard, or the user
   brought it from a different place. Ingredients = you have the pieces separately — location, characters — mostly from
   the Story Bible. When you have both, the user selects." ONE rule, read by the AD's makeSegment gate (and so the
   connector). The engine never changes the answer; the director's own Start from is never switched. */
export interface StartFromHas { picture: boolean; pieces: string[] }
export type StartFromRule = { tool: StartFrom; by: 'director' | 'what-it-has' } | { ask: true } | { none: true };
export function pickStartFrom(stored: StartFrom | undefined, has: StartFromHas): StartFromRule {
    if (stored) return { tool: stored, by: 'director' };
    if (has.picture && has.pieces.length) return { ask: true };
    if (has.picture) return { tool: 'first-frame', by: 'what-it-has' };
    if (has.pieces.length) return { tool: 'ingredients', by: 'what-it-has' };
    return { none: true };
}
const andJoin = (xs: readonly string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
/** The one line the AD says after an automatic pick ("Shot 1J starts from its storyboard picture (First frame)."). */
export function startFromRuleLine(shot: string, tool: StartFrom, has: StartFromHas): string {
    return tool === 'first-frame' ? `${shot} starts from its storyboard picture (First frame).`
        : `${shot} starts from ${andJoin(has.pieces)} in the Story Bible (Ingredients).`;
}
/** NEITHER: the plain stop, with the offer. */
export const startFromNoneLine = (shot: string) => `${shot} has no picture and no Story Bible pieces yet — make its picture first? (Storyboard → its picture.) Nothing was made or spent.`;

export interface PlanContext {
    /** The director's stored pick (segment.startFrom); undefined = not picked. */
    startFrom: StartFrom | undefined;
    /** "manifestId|modelId" — the model the card shows / the AD names. */
    pick: string | undefined;
    /** The shot's name as the board says it ("Storyboard Shot 1A"). */
    shotName: string;
    bible: readonly BibleEntity[];
    /** The shot's SELECTED Storyboard picture (row.media.imageRef). */
    firstKey?: string;
    /** The made 3D set view behind this shot (coverage background crop), when one exists. */
    setViewKey?: string;
    /** The director's own words on the Muybridge shot ('' = the package words). */
    prompt?: string;
    seconds: number;
    /** The menu rows (the grid's one list) — the capability answers. */
    models: readonly ModelCapability[];
    refPlan?: (manifestId: string, modelId: string | undefined, job: string, names: readonly string[], count: number) => Pick<ReferencePlan, 'takes' | 'max'>;
    /** Test seam: the engine's mode facts (default studio-bridge startModesOf). */
    modes?: StartModes;
}

const possessive = (n: string) => (n.endsWith('s') ? `${n}'` : `${n}'s`);
const VIDEO_JOBS: readonly Job[] = ['text-to-video', 'image-to-video', 'first-last-frame', 'keyframes', 'audio-to-video'];
const needsPicture = (s: JobSpec) => s.inputs.some((i) => /^image$/i.test(i));

/** The mode (job) a tool runs on THIS model — the model is never swapped. First frame → a mode opening on a real first
 *  frame (the sound one when the shot has a made line read and one fits). Ingredients → a mode taking the references
 *  with NO required picture (an engine whose "first frame" is a reference calls that mode image-to-video). */
function pickJob(model: ModelCapability | undefined, startFrom: StartFrom | undefined, wantsSound: boolean, refTakes: (job: Job) => boolean): JobSpec | undefined {
    if (!model || !startFrom) return undefined;
    const refOnly = firstFrameIsReference(model.manifestId, model.modelId);
    const spec = (j: Job) => model.jobs.find((s) => s.job === j);
    const order: Job[] = startFrom === 'first-frame'
        ? [...(wantsSound ? ['audio-to-video' as Job] : []), 'image-to-video']
        : [...(wantsSound ? ['audio-to-video' as Job] : []), 'text-to-video', ...(refOnly ? ['image-to-video' as Job] : [])];
    for (const j of order) {
        const s = spec(j);
        if (!s) continue;
        if (startFrom === 'first-frame' && (refOnly || !specTakes(s, 'first'))) continue;
        if (startFrom === 'ingredients' && (needsPicture(s) || !refTakes(j))) continue;
        return s;
    }
    return undefined;
}

/* ═══ FIX O1 (KC10-5, Klotho check 10): THE SHOT'S JOB FOLLOWS ITS START FROM ═══
   A Storyboard shot set to First frame IS an Image to Video job; Ingredients IS a Reference to Video job — the card's
   kind (Text to Video) no longer rules once a Start from is set. ONE rule (`startFromJob`) read by the panel, the model
   list (rank + can't reasons), the plan rows, the card, the AD's shot list and makeSegment. Display + engine choice
   only: what is SENT stays `videoPlanOf` → `pickJob` (VIDEO-J2/K2). Lock: fix-o1-shot-job.test.ts. */
export const START_FROM_JOB: Record<StartFrom, { job: Job; label: string }> = {
    'first-frame': { job: 'image-to-video', label: 'Image to Video' },
    // ponytail: no 'reference-to-video' Job exists in the capability map — the references-only mode is filed as
    // text-to-video (pickJob's own order); `rankShotModels` re-files each engine's real Ingredients mode under it.
    ingredients: { job: 'text-to-video', label: 'Reference to Video' },
};
type ShotJobSeg = { job: Job; startFrom?: StartFrom; lastKey?: string; refKeys?: readonly unknown[]; inputVideoKey?: string; inputAudioKey?: string };
/** The Start from's job for a shot that makes a Storyboard shot through its package (the same own-field rule as
 *  shot-video-plan-now `packageFlowRow`), null = the card's kind rules (no Start from / a hand-wired shot / sound). */
export function startFromJob(seg: ShotJobSeg): { job: Job; label: string } | null {
    if (!seg.startFrom || (seg.job !== 'text-to-video' && seg.job !== 'image-to-video')) return null;
    if (seg.lastKey || seg.refKeys?.length || seg.inputVideoKey || seg.inputAudioKey) return null;
    return START_FROM_JOB[seg.startFrom];
}
/** THE shot's job (capability lookups: lengths, shape, sizes, ranking). */
export const shotJobOf = (seg: ShotJobSeg): Job => startFromJob(seg)?.job ?? seg.job;
/** GUARD Q2 (one truth): THE shot's job WORD — the canvas card, the light card, the timeline clip, the AD's shot list
 *  and makeSegment all say this ("Image to Video" / "Reference to Video" once a Start from is set; else the kind's own
 *  tool name). scripts/check-one-truth.mjs fails a `startFromJob(…)?.label ?? …` built anywhere else. */
export const shotJobLabel = (seg: ShotJobSeg): string => startFromJob(seg)?.label ?? TOOL_NAME[seg.job] ?? JOB_LABEL[seg.job] ?? seg.job;

/* ═══ GUARD Q2 (KC12-1, Klotho check 12): THE SHAPE CHECK of the engines a shot can use ═══
   The panel's Model menu moved an engine whose door makes no shape near the shot's into "Can't make this shot"; the AD's
   "Ready for …" list did not (Wan 3.0 / Grok Imagine 1.5 / Happy Horse 1.1 offered for a 2.39:1 shot). ONE check now:
   `shotShapeWhy` (8% — the same tolerance video-cell's size rule uses), applied by `shotEngines(…, shape)` and by the
   panel through `splitByShape`. */
export interface ShotShape {
    /** The shape the shot is asked at ("2.39:1", "21:9") — the shot's own, else the film's. */
    aspect: string;
    /** The shapes the engine's door makes (video-cell `modelDoorAspects`); [] / absent = not stated (never a reason). */
    aspectsOf?: (m: ModelCapability) => readonly string[];
}
const ratio = (a: string) => { const [w, h] = a.split(':').map(Number); return w > 0 && h > 0 ? w / h : NaN; };
/** The shape reason alone ("makes 16:9 · 9:16 · 1:1 — this shot is 2.39:1"), null = a shape it makes. */
export function shotShapeWhy(model: ModelCapability, f: ShotShape): string | null {
    const shapes = (f.aspectsOf?.(model) ?? []).filter((a) => Number.isFinite(ratio(a)));
    const want = ratio(f.aspect);
    if (!shapes.length || !Number.isFinite(want) || shapes.some((a) => Math.abs(Math.log(ratio(a) / want)) <= 0.08)) return null;
    return shapes.length === 1 ? `makes ${shapes[0]} only — this shot is ${f.aspect}` : `makes ${shapes.join(' · ')} — this shot is ${f.aspect}`;
}
/** Rows that make the shot's shape, and the ones that don't (with the reason). No shape = all fit. */
export function splitByShape<R extends { model: ModelCapability }>(rows: readonly R[], shape?: ShotShape): { fits: R[]; off: Array<{ row: R; why: string }> } {
    const fits: R[] = [], off: Array<{ row: R; why: string }> = [];
    for (const r of rows) { const why = shape ? shotShapeWhy(r.model, shape) : null; if (why) off.push({ row: r, why }); else fits.push(r); }
    return { fits, off };
}

/** FIX P1 (KC11-7): THE engines usable for this shot — ONE list for the panel's Model menu, the pay card / run
 *  (videoCell), makeSegment, setVideoEngine, listVideoEngines and the cheapest/best ranking. With a Start from = ONLY
 *  the engines that have that tool (studio-bridge `startModesOf`), each row's `spec` = that engine's OWN mode for the
 *  tool (`pickJob` — MiniMax H3 Max Reference's Ingredients mode is its image-to-video spec, so `spec.job` is the job
 *  really sent). No Start from → `rankModels` on the card's kind. */
export function shotEngines(map: readonly ModelCapability[], seg: ShotJobSeg, keys: KeySet | TruthContext, seconds?: number,
    /** GUARD Q2 (KC12-1): the shot's shape — an engine whose door makes no shape near it is left out (the panel's rule). */
    shape?: ShotShape): RankedModel[] {
    const sj = startFromJob(seg);
    if (!sj) return rankModels(map, seg.job, keys, seconds);
    if (shape) return splitByShape(shotEngines(map, seg, keys, seconds), shape).fits;
    const want = seg.startFrom!;
    const orig = new Map<ModelCapability, { m: ModelCapability; spec: JobSpec }>();
    for (const m of map) {
        const modes = startModesOf(m.manifestId, m.modelId, m.jobs);
        if (!(want === 'first-frame' ? modes.firstFrame : modes.ingredients)) continue;
        const spec = pickJob(m, want, false, (j) => videoReferencePlan(m.manifestId, m.modelId, j, [], 1).takes);
        // ponytail: filed under one job only so rankModels can order them all together; the real spec comes back below
        if (spec) orig.set({ ...m, jobs: [{ ...spec, job: sj.job }] }, { m, spec });
    }
    return rankModels([...orig.keys()], sj.job, keys, seconds).map((r) => { const o = orig.get(r.model)!; return { ...r, model: o.m, spec: o.spec }; });
}

/** The engines a Start from runs on, ranked (`shotEngines`, filed under the shot's job for the panel's rows), then the
 *  card kind's other engines AFTER them: a pick without this tool is still found (never swapped for another engine —
 *  the menu then says "Pick a model for <tool>", VIDEO-J3); the default is always a tool engine first. */
export function rankShotModels(map: readonly ModelCapability[], seg: ShotJobSeg, keys: KeySet | TruthContext, seconds?: number): RankedModel[] {
    const sj = startFromJob(seg);
    if (!sj) return rankModels(map, seg.job, keys, seconds);
    const tool = shotEngines(map, seg, keys, seconds).map((r) => ({ ...r, spec: { ...r.spec, job: sj.job } }));
    const have = new Set(tool.map((r) => `${r.model.manifestId}|${r.model.modelId}`));
    return [...tool, ...rankModels(map, seg.job, keys, seconds).filter((r) => !have.has(`${r.model.manifestId}|${r.model.modelId}`))];
}

/** The card's two tools on this engine: a tool it can't do is greyed with the fix; First frame with no storyboard
 *  picture is greyed "No storyboard picture yet". */
export function startToolsOf(name: string, modes: StartModes, hasPicture: boolean): StartTool[] {
    return (['first-frame', 'ingredients'] as const).map((v) => {
        const label = START_FROM_WORDS[v];
        const endpoint = v === 'first-frame' ? modes.firstFrame : modes.ingredients;
        const off = !endpoint ? `${name} can't use ${label} — pick an engine tagged ${label}`
            : v === 'first-frame' && !hasPicture ? 'No storyboard picture yet' : undefined;
        return { v, label, endpoint, ...(off ? { off } : {}) };
    });
}

/** The tool the plan runs: the director's stored pick; else the engine's ONLY tool; else none (both → the director picks). */
export function resolvedStartFrom(stored: StartFrom | undefined, modes: StartModes): StartFrom | undefined {
    if (stored) return stored;
    if (modes.firstFrame && !modes.ingredients) return 'first-frame';
    if (modes.ingredients && !modes.firstFrame) return 'ingredients';
    return undefined;
}

/** The engine's tool tags as the engine list shows them ("First frame · Ingredients"), '' = none. */
export function startTagsOf(modes: StartModes): string[] {
    return [...(modes.firstFrame ? [START_FROM_WORDS['first-frame']] : []), ...(modes.ingredients ? [START_FROM_WORDS.ingredients] : [])];
}

/** THE plan, pure: a package + context → uses / skips / stop. */
export function videoPlanOf(pkg: ShotPackage, ctx: PlanContext): ShotVideoPlan {
    const model = findPickModel(ctx.models, ctx.pick?.replace(/^gpu:[^|]*\|/, ''));
    const name = model ? plainModelName(model) : 'This engine';
    const byId = new Map(ctx.bible.map((e) => [e.id, e]));
    const uses: PlanItem[] = [];
    const skips: PlanItem[] = [];
    const skip = (it: PlanItem, why: string) => skips.push({ ...it, why });
    const short = ctx.shotName.replace(/^Storyboard /, '');
    const refPlanOf = (job: string, labels: readonly string[], n: number) => (model ? (ctx.refPlan ?? videoReferencePlan)(model.manifestId, model.modelId, job, labels, n) : { takes: false, max: 0 });

    // ── VIDEO-J2: the two tools on this engine, and the one the director picked ──
    const modes = ctx.modes ?? (model ? startModesOf(model.manifestId, model.modelId, model.jobs, (j) => refPlanOf(j, [], 1).takes) : { firstFrame: null, ingredients: null });
    const tools = startToolsOf(name, modes, !!ctx.firstKey);
    const startFrom = resolvedStartFrom(ctx.startFrom, modes);
    const tool = tools.find((t) => t.v === startFrom);

    // ── the line reads: the first made one is the shot's sound; the rest are named, never dropped quietly ──
    const reads = pkg.lineReads.map((r) => ({ r, who: r.speakerId ? byId.get(r.speakerId)?.name : undefined }));
    const made = reads.filter((x) => x.r.read !== 'missing');
    const spec = tool?.endpoint ? pickJob(model, startFrom, made.length > 0, (j) => refPlanOf(j, [], 1).takes) : undefined;
    const job: Job = spec?.job ?? (startFrom === 'first-frame' ? 'image-to-video' : 'text-to-video');

    let stop: ShotVideoPlan['stop'];
    const other = startFrom === 'first-frame' ? 'ingredients' : 'first-frame';
    if (!model) stop = { message: `No engine is picked for ${short} yet — pick one first. Nothing was sent.` };
    else if (!startFrom) {
        stop = { message: modes.firstFrame || modes.ingredients ? 'Pick First frame or Ingredients — Start from decides what this shot is made from. Nothing was sent.'
            : `${name} can't use First frame or Ingredients — pick an engine tagged First frame or Ingredients. Nothing was sent.` };
    } else if (tool?.endpoint && !spec && !made.length && model.jobs.some((j) => j.job === 'audio-to-video') && !model.jobs.some((j) => j.job === 'image-to-video' || j.job === 'text-to-video')) {
        stop = { message: `${name} makes a shot from its sound — ${short} has no line read made yet (Coverage → Generate). Nothing was sent.` };
    } else if (!tool?.endpoint || !spec) {
        // the director's tool is never switched silently: the engine can't do it → a plain stop
        const alt = tools.find((t) => t.v === other)?.endpoint ? `pick ${START_FROM_WORDS[other]} or another engine` : 'pick another engine';
        stop = { message: `${name} can't use ${START_FROM_WORDS[startFrom]} — ${alt}. Nothing was sent.` };
    }

    // ── First frame: ONLY the shot's picture as the opening frame ──
    if (startFrom === 'first-frame') {
        const it: PlanItem = { kind: 'first-frame', label: `first frame (${possessive(short.replace(/^Shot /, ''))} picture)`, ...(ctx.firstKey ? { key: ctx.firstKey } : {}) };
        if (!ctx.firstKey) {
            if (!stop) stop = { message: `${ctx.shotName} has no picture yet, so it can't start from its first frame. Make the picture for ${short} first (Storyboard → its picture)${modes.ingredients ? ', or start from Ingredients' : ''}. Nothing was sent.`,
                fix: { label: `Make the picture for ${short}`, shotId: pkg.shotId } };
            skip(it, 'the shot has no picture yet');
        } else if (!stop) uses.push(it);
        else skip(it, `${name} can't use First frame`);
    }

    // ── Ingredients: ONLY the Bible pictures — people (present only — a photo-only person is a prop), place, 3D set view, props ──
    if (startFrom === 'ingredients') {
        const pics: PlanItem[] = [];
        for (const p of pkg.present) {
            const e = byId.get(p.id);
            const it: PlanItem = { kind: 'person', label: `${possessive(p.name)} picture`, id: p.id, name: p.name };
            const pic = e ? referencePictureOf(e) : null;
            if (!pic || 'none' in pic) skip(it, `${p.name} has no picture on ${p.hasCard ? 'the Story Bible card' : 'any Story Bible card'} — no face is invented`);
            else pics.push({ ...it, key: pic.mediaKey });
        }
        if (pkg.location) {
            const e = byId.get(pkg.location.id);
            const it: PlanItem = { kind: 'location', label: `the place (${pkg.location.name})`, id: pkg.location.id, name: pkg.location.name };
            const pic = e ? referencePictureOf(e) : null;
            if (!pic || 'none' in pic) skip(it, `${pkg.location.name} has no picture yet`);
            else pics.push({ ...it, key: pic.mediaKey });
            if (pkg.location.set3d) {
                const set: PlanItem = { kind: 'set', label: 'the 3D set view', id: pkg.location.id, name: '3D set view' };
                if (ctx.setViewKey) pics.push({ ...set, key: ctx.setViewKey });
                else skip(set, 'no view of the 3D set is made for this shot yet — Coverage → Make background view');
            }
        }
        for (const pr of pkg.props) {
            const e = byId.get(pr.id);
            const it: PlanItem = { kind: 'prop', label: pr.shows?.length ? pr.name : `the ${pr.name}`, id: pr.id, name: pr.name };
            const pic = e ? referencePictureOf(e) : null;
            if (pic && !('none' in pic)) { pics.push({ ...it, key: pic.mediaKey }); continue; }
            if (!pr.showIds?.length) { skip(it, `${pr.name} has no picture — it is only in the words`); continue; }
            // KLOTHO-A2: the photo has no picture of its own → the card picture of each person seen only in it goes in
            // AS the photo (never as cast)
            for (const id of pr.showIds) {
                const pe = byId.get(id), who = pe?.name ?? id;
                const one: PlanItem = { kind: 'prop', label: `${possessive(who)} picture (in ${pr.name})`, id: pr.id, name: `${who} (in ${pr.name})` }; // the prop's id (R12)
                const pp = pe ? referencePictureOf(pe) : null;
                if (!pp || 'none' in pp) skip(one, `${who} has no picture on the Story Bible card — the photo is only in the words`);
                else pics.push({ ...one, key: pp.mediaKey });
            }
        }
        const rp = pics.length && spec ? refPlanOf(job, pics.map((p) => p.label), pics.length) : { takes: false, max: 0 };
        const cap = Math.min(rp.takes ? rp.max : 0, (model && REFERENCE_LIMITS[model.manifestId]?.images) ?? Infinity);
        pics.forEach((p, i) => {
            if (stop) skip(p, `${name} can't use Ingredients`);
            else if (!rp.takes) skip(p, `${name} can't take reference pictures`);
            else if (i >= cap) skip(p, `${name} takes only ${cap} reference picture${cap === 1 ? '' : 's'}`);
            else uses.push(p);
        });
        if (!stop && !uses.some((u) => u.key)) {
            stop = { message: `${ctx.shotName} has no Story Bible picture to start from — Ingredients uses only the people, place and props' pictures. Add their pictures on the Story Bible${modes.firstFrame ? ', or start from First frame' : ''}. Nothing was sent.` };
        }
    }

    // ── sound: the selected line read (one sound per shot) ──
    let soundUsed = false;
    for (const { r, who } of reads) {
        const it: PlanItem = { kind: 'line-read', label: who ? `${possessive(who)} line read` : 'the line read', id: r.techLineId };
        if (r.read === 'missing') { skip(it, 'no line read is made yet (Coverage → Generate)'); continue; }
        const withKey = { ...it, key: r.read.mediaKey };
        if (!spec || !specTakes(spec, 'audio')) {
            const anyMode = model?.jobs.some((s) => specTakes(s, 'audio'));
            skip(withKey, anyMode ? `${name} can't take sound ${startFrom === 'first-frame' ? 'with a first frame' : 'here'} — the line read is skipped` : `${name} can't take sound — the line read is skipped`);
        } else if (soundUsed) skip(withKey, 'a shot takes one sound — this line read is skipped');
        else { uses.push(withKey); soundUsed = true; }
    }

    // ── words, camera move, length: always go (the camera move rides in the words) ──
    const move = pkg.shot.move && pkg.shot.move !== 'static' ? pkg.shot.move : '';
    const base = (ctx.prompt ?? '').trim() || pkg.words.text.trim();
    const words = [base, move ? `Camera: ${move}.` : ''].filter(Boolean).join(' ');
    uses.push({ kind: 'words', label: 'the action words' });
    if (move) uses.push({ kind: 'camera', label: `camera move (${move})` });
    uses.push({ kind: 'length', label: `${+ctx.seconds.toFixed(2)} s` });

    // skips in package order (the 3D set view's own skip is decided before the pictures')
    const ORDER: PlanItemKind[] = ['first-frame', 'person', 'location', 'set', 'prop', 'line-read'];
    skips.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    const sig = (xs: PlanItem[]) => xs.map((x) => `${x.kind}:${x.id ?? ''}:${x.key ?? ''}`).join(',');
    // start-from-rule: the pieces = the Bible entries the shot is made of that HAVE a picture (Ingredients sends only those)
    const hasPic = (id: string) => { const e = byId.get(id); return !!e && !('none' in referencePictureOf(e)); };
    const has: StartFromHas = { picture: !!ctx.firstKey, pieces: [
        ...pkg.present.filter((p) => hasPic(p.id)).map((p) => p.name),
        ...(pkg.location && hasPic(pkg.location.id) ? [`the ${pkg.location.name}`] : []),
        ...pkg.props.filter((pr) => hasPic(pr.id) || pr.showIds?.some(hasPic)).map((pr) => `the ${pr.name}`),
    ] };
    return {
        has, shotId: pkg.shotId, startFrom, tools, endpoint: tool?.endpoint ?? '', modelName: model ? name : '', job, uses, skips, words, seconds: ctx.seconds,
        ...(stop ? { stop } : {}),
        signature: `${pkg.shotId}|${ctx.pick ?? ''}|${startFrom ?? ''}|${job}|u=${sig(uses)}|s=${sig(skips)}`,
    };
}

/** "Teresa's picture, the place (Kitchen) and the action words". */
export function itemsWords(items: readonly PlanItem[]): string {
    const ls = items.map((i) => i.label);
    return ls.length <= 1 ? (ls[0] ?? 'nothing') : `${ls.slice(0, -1).join(', ')} and ${ls[ls.length - 1]}`;
}

/** VIDEO-J2: the Uses line — the tool and exactly what it sends first ("First frame: 1B's picture" / "Ingredients:
 *  CONDUCTOR, ORCHESTRA, Hall"), then the rest ("+ the action words and 5 s"). */
export function toolUsesWords(plan: ShotVideoPlan): string {
    const pics = plan.uses.filter((u) => u.kind === 'first-frame' || u.kind === 'person' || u.kind === 'location' || u.kind === 'set' || u.kind === 'prop');
    const rest = plan.uses.filter((u) => !pics.includes(u));
    const head = !plan.startFrom || !pics.length ? '' : plan.startFrom === 'first-frame'
        ? `First frame: ${pics[0].label.replace(/^first frame \((.*)\)$/, '$1')}`
        : `Ingredients: ${pics.map((p) => p.name ?? p.label).join(', ')}`;
    return head ? `${head} + ${itemsWords(rest)}` : itemsWords(plan.uses);
}

/** AD-FIX K2 (MT-8): what Properties' Frames and References rows say for the picked tool — ONE source, the plan. A tool
 *  shows ONLY its own facts: Ingredients → the first frame "not used", References = the Bible pictures that go + the
 *  Ingredients endpoint's engine (`engine`); First frame → References "not used". No tool → {} (the rows stay as they are). */
export function planInputLines(plan: Pick<ShotVideoPlan, 'startFrom' | 'uses' | 'modelName'>, engine?: string): { frames?: string; refs?: string } {
    if (plan.startFrom === 'first-frame') return { refs: 'Not used — Start from is First frame' };
    if (plan.startFrom !== 'ingredients') return {};
    const refs = plan.uses.filter((u) => u.kind === 'person' || u.kind === 'location' || u.kind === 'set' || u.kind === 'prop');
    const to = engine || plan.modelName || 'the engine';
    return {
        frames: 'Not used — Start from is Ingredients',
        refs: refs.length ? `${itemsWords(refs)} go to ${to}` : `No Story Bible pictures yet — ${to} gets none`,
    };
}

/** The ONE skip-ask (option A): null = nothing skipped (the normal confirm). */
export function skipAskWords(plan: ShotVideoPlan): string | null {
    if (!plan.skips.length) return null;
    return `${plan.modelName || 'This model'} will skip: ${itemsWords(plan.skips)}. Make it anyway?`;
}

/** The AD's plain line — the ask card (`ask`: "Starts from … Uses: … Skips: … (why).") or the result ("Started from …
 *  Used: … Skipped: … (why)."). Labels only, never ids. */
export function planLine(plan: ShotVideoPlan, ask = false): string {
    // one reason said once: "Teresa's picture and the place (Kitchen) (Kling can't take reference pictures)"
    const byWhy = new Map<string, PlanItem[]>();
    for (const s of plan.skips) byWhy.set(s.why ?? '', [...(byWhy.get(s.why ?? '') ?? []), s]);
    const skipped = [...byWhy].map(([why, xs]) => `${itemsWords(xs)} (${why})`).join('; ');
    // KR3-8: a used first frame is named on the start line — "Starts from first frame (1A's picture)".
    const ff = plan.uses.find((u) => u.kind === 'first-frame');
    const from = ff ? ff.label : plan.startFrom ? START_FROM_WORDS[plan.startFrom].toLowerCase() : 'nothing picked yet';
    return ask
        ? `Starts from ${from}. Uses: ${itemsWords(plan.uses)}.${skipped ? ` Skips: ${skipped}.` : ' Skips nothing.'}`
        : `Started from ${from}. Used: ${itemsWords(plan.uses)}.${skipped ? ` Skipped: ${skipped}.` : ''}`;
}

/** WHAT IS SENT — read ONLY from plan.uses (R12: a request never carries an ingredient the plan doesn't use). */
/** VIDEO-J2: THE guard — a request never carries a first frame AND reference pictures (the runner calls it too). */
export function assertOneTool(r: { firstKey?: string | null | boolean; refs?: readonly unknown[] | null }): void {
    if (r.firstKey && r.refs?.length) throw new Error('This shot\'s request has a first frame AND Story Bible pictures — a shot starts from its First frame or from its Ingredients, never both. Nothing was sent.');
}
export interface ShotVideoRequest {
    job: Job;
    /** The endpoint the tool posts to (START_MODES) — what the card and the lock name. */
    endpoint: string;
    firstKey?: string;
    /** Reference pictures in send order (people, place, set view, props). */
    refs: Array<{ label: string; key: string; id?: string }>;
    audioKey?: string;
    words: string;
    seconds: number;
}
export function videoRequestOfPlan(plan: ShotVideoPlan): ShotVideoRequest {
    const first = plan.uses.find((u) => u.kind === 'first-frame');
    const sound = plan.uses.find((u) => u.kind === 'line-read');
    const refs = plan.uses.filter((u) => (u.kind === 'person' || u.kind === 'location' || u.kind === 'set' || u.kind === 'prop') && u.key)
        .map((u) => ({ label: u.label, key: u.key!, ...(u.id ? { id: u.id } : {}) }));
    assertOneTool({ firstKey: first?.key, refs });
    return {
        job: plan.job,
        endpoint: plan.endpoint,
        ...(first?.key ? { firstKey: first.key } : {}),
        refs,
        ...(sound?.key ? { audioKey: sound.key } : {}),
        words: plan.words,
        seconds: plan.seconds,
    };
}

/** The package items a plan must account for (R12: each is used or skipped) — keyed `kind:id`. */
export function packageItemIds(pkg: ShotPackage, startFrom: StartFrom): string[] {
    // VIDEO-J2: each tool's own items — First frame = the picture; Ingredients = the Bible pictures. Both: the line reads.
    const ing = startFrom === 'ingredients';
    return [
        ...(startFrom === 'first-frame' ? ['first-frame:'] : []),
        ...(ing ? pkg.present.map((p) => `person:${p.id}`) : []),
        ...(ing && pkg.location ? [`location:${pkg.location.id}`, ...(pkg.location.set3d ? [`set:${pkg.location.id}`] : [])] : []),
        ...(ing ? pkg.props.map((p) => `prop:${p.id}`) : []),
        ...pkg.lineReads.map((r) => `line-read:${r.techLineId}`),
    ];
}

/** The plan for a Storyboard row, from the project + script (pure; the store reader below fills it). */
export function videoPlanForRow(row: ShotRow, project: PackageProject & { shotRows?: readonly ShotRow[] }, lines: readonly ScreenplayLine[], ctx: Omit<PlanContext, 'bible' | 'firstKey'>): ShotVideoPlan {
    const pkg = buildShotPackage(row, project, lines, 'whole-shot');
    return videoPlanOf(pkg, { ...ctx, bible: project.bibleEntities, ...(row.media?.imageRef ? { firstKey: row.media.imageRef } : {}) });
}

/** THE gate before anything is sent (option A), the same for every door and EVERY approval mode (a silent drop is
 *  what this prevents): a stop → refused; skips not yet accepted for this exact plan → ONE ask; accepted → returns the
 *  signature to remember (once per shot + model + package). Nothing skipped → ok (the door's normal confirm). */
export async function acceptPlan(plan: ShotVideoPlan, accepted: string | undefined, ask: (message: string) => Promise<boolean>): Promise<{ ok: true; accepted?: string } | { ok: false; error: string }> {
    if (plan.stop) return { ok: false, error: plan.stop.message };
    const q = skipAskWords(plan);
    if (!q || accepted === plan.signature) return { ok: true };
    if (!(await ask(q))) return { ok: false, error: `Not made — the skips were not accepted (${itemsWords(plan.skips)}). Nothing was sent.` };
    return { ok: true, accepted: plan.signature };
}
