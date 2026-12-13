/* ═══════════════════════════════════════════════════════════════
   finish-film — "Finish the film…" (owner GO 2026-11-23): ONE action that puts the SAME finishing chain on every
   shot on V1 and runs it as ONE batch, into a SECOND timeline "<name> — Finished" (owner: "it creates a secondary
   timeline with the same information there with the same segments, but already upscaled").

   ASSEMBLY ONLY — nothing here makes a card, runs an engine, prices or copies a timeline itself:
     · the timeline copy   = the editor's own `duplicateTimeline` (+ `renameTimeline`), injected (`FinishEditor`);
     · the cards           = the ONE adder (`getToolCardAdder` / `getCardToolCardAdder`), the card's own picks write
                             (`writeToolCardPicks`), its own run / resume (`runFinishingCard` / `runGradeCard` /
                             `resumeFinishingCard`) — injected (`FinishCards`), so the panel's Go and the AD's
                             `finishFilm` call this ONE runner with the same doors;
     · the price           = the card's own `outputPrice` (the manifest's `estimateCost`), injected (`FinishPrice`);
     · the swap            = the card's own Send to timeline (`sendFinishingCardToTimeline`) with the Finished copy of
                             the clip as its target — the result is still a version on the card (nothing paid is lost).
   Serial: one shot at a time, one step at a time; a step waits for its input card's result. A failure is loud on its
   card and in the summary and the batch goes on. Identity by clip / card / timeline id, never position.
   ═══════════════════════════════════════════════════════════════ */
import { FINISHING_CARDS, finishingSizes } from '../finishing-cards';
import type { GridJob } from '@/lib/studio-bridge/grid';
import { GRADE_CARD } from '../grade-card';
import { sizeMismatch } from './made-size';
import { upscaleOutputs } from '@/lib/studio-bridge/upscale-outputs';
import { findFinishingInputKey, findSourceSegmentId, type FinishingRunEdge, type FinishingRunNode, type RanWith, type RunFinishingCardResult } from './finishing-card-run';

export type FinishStepKind = 'decompress' | 'refine' | 'upscale' | 'grade';
/** The chain, in the owner's order: Fix compression → Refine Details → Upscale → Grade/HDR. */
export const FINISH_CHAIN: readonly FinishStepKind[] = ['decompress', 'refine', 'upscale', 'grade'];

export interface FinishStepSpec { kind: FinishStepKind; name: string; job: GridJob; nodeType: string; size: boolean }
export function finishStepSpec(kind: FinishStepKind): FinishStepSpec {
    if (kind === 'grade') return { kind, name: GRADE_CARD.name, job: GRADE_CARD.job, nodeType: GRADE_CARD.nodeType, size: false };
    const c = FINISHING_CARDS[kind];
    return { kind, name: c.name, job: c.job, nodeType: c.nodeType, size: c.size };
}

export interface FinishEngine { manifestId: string; modelId: string }
export const engineKey = (e: FinishEngine) => `${e.manifestId}|${e.modelId}`;

/** One step as the director set it in the panel (or the AD's call). */
export interface FinishStepPick { kind: FinishStepKind; on: boolean; engine: FinishEngine | null; size?: { w: number; h: number } }

/** One V1 clip, in cut order. `segmentId` null = an imported clip with no shot card (a tool card can't hang on it). */
export interface FinishShot {
    clipId: string; segmentId: string | null; name: string;
    /** Length on the timeline (what the director sees). */
    seconds: number;
    /** The clip's source file: its real size + length (the whole file is what a finishing run sends). */
    width?: number; height?: number; fileSeconds?: number;
}

/** The card's own price: the engine manifest's estimateCost for these settings + the clip's real facts. null = no single honest number. */
export type FinishPrice = (engine: FinishEngine, job: string, settings: Record<string, unknown>, facts: { sourceWidth?: number; sourceHeight?: number; durationSec?: number }) => number | null;

export interface FinishPlanStep {
    kind: FinishStepKind; name: string; engine: FinishEngine; settings: Record<string, unknown>;
    /** New charge for this step (0 when an existing card is reused); null = no honest price. */
    usd: number | null;
    /** An existing card of this kind on this shot that is used instead of a new run. */
    reuse?: { cardId: string; why: 'already finished' | 'being made' };
    /** F-2: the engine's own words when it can't make the asked size (said BEFORE the pay card). */
    note?: string;
}
export interface FinishPlanShot { clipId: string; segmentId: string | null; name: string; seconds: number; steps: FinishPlanStep[]; skip?: string }
export interface FinishPlan {
    sourceTimelineId: string; sourceTimelineName: string;
    shots: FinishPlanShot[];
    /** Sum of every priced new step. */
    totalUsd: number;
    /** New steps with no honest price (the total is then "at least"). */
    unpriced: number;
    /** New paid runs in the batch. */
    runs: number;
}

/* ─── which shots: every video clip on V1, in cut order ─── */
interface TrackLike { id: string; name: string; kind?: string; type?: string }
interface ClipLike { id: string; type: string; trackIndex: number; startTime: number; duration: number; importedName?: string; asset?: { prompt?: string } | null }
interface SegmentLike { id: string; clipId?: string | null }

export function v1Index(tracks: readonly TrackLike[]): number {
    const isVideo = (t: TrackLike) => (t.kind ?? t.type ?? 'video') === 'video';
    const named = tracks.findIndex((t) => isVideo(t) && t.name === 'V1');
    return named >= 0 ? named : tracks.findIndex(isVideo);
}

/** Every video clip on V1 in cut order (by start time), each with its shot (by clip id) and its plain name. */
export function v1ShotsInCutOrder(
    timeline: { tracks: readonly TrackLike[]; clips: readonly ClipLike[] },
    segments: readonly SegmentLike[],
    facts: (clipId: string) => { width?: number; height?: number; seconds?: number } | null = () => null,
    nameOf: (segmentId: string) => string = (id) => id,
): FinishShot[] {
    const v1 = v1Index(timeline.tracks);
    return timeline.clips.filter((c) => c.trackIndex === v1 && c.type === 'video')
        .sort((a, b) => a.startTime - b.startTime)
        .map((c) => {
            const seg = segments.find((s) => s.clipId === c.id);
            const f = facts(c.id) ?? {};
            return {
                clipId: c.id, segmentId: seg?.id ?? null,
                name: seg ? nameOf(seg.id) : (c.importedName || c.asset?.prompt?.slice(0, 40) || 'Imported clip'),
                seconds: Math.round(c.duration * 10) / 10,
                ...(f.width ? { width: f.width } : {}), ...(f.height ? { height: f.height } : {}), ...(f.seconds ? { fileSeconds: f.seconds } : {}),
            };
        });
}

/** What a step wants: reuse only a card made with exactly this (F-1). `sourceKey` = the clip the step works on
 *  (the previous reused card's result); absent = the shot's own clip, read from the card's wire. */
export interface ReuseWant { engine: FinishEngine; settings: Record<string, unknown>; sourceKey?: string; clipKeyOfNode?: (nodeId: string) => string | undefined }

/** Same engine and every asked setting the same (a setting the step doesn't name is the card's own business). */
function sameRun(r: Pick<RanWith, 'engine' | 'settings'> | undefined, want: ReuseWant): boolean {
    if (!r || r.engine !== engineKey(want.engine)) return false;
    return Object.entries(want.settings).every(([k, v]) => r.settings?.[k] === v);
}

/** The newest card of `kind` that hangs (upstream by id) on this shot and already holds a result / a kept paid job
 *  made with EXACTLY the wanted engine + settings + source (F-1: never an old result for new settings — that would
 *  skip the pay card and land the old file). */
export function existingCardFor(kind: FinishStepKind, segmentId: string, nodes: readonly FinishingRunNode[], edges: readonly FinishingRunEdge[], want: ReuseWant): FinishPlanStep['reuse'] | undefined {
    const type = finishStepSpec(kind).nodeType;
    const all = nodes as FinishingRunNode[], wires = edges as FinishingRunEdge[];
    const mine = all.filter((n) => n.type === type && findSourceSegmentId(all, wires, n.id) === segmentId);
    for (const n of [...mine].reverse()) {
        const d = n.data ?? {};
        const ran = d.ranWith as RanWith | undefined;
        const source = want.sourceKey ?? findFinishingInputKey(all, wires, n.id, want.clipKeyOfNode);
        if (d.pending) {
            // A kept paid job: the card's picks are locked while it runs, so its engine + settings ARE the job's.
            const asSent = ran ?? { engine: d.engine ? engineKey(d.engine as FinishEngine) : '', settings: (d.settings ?? {}) as RanWith['settings'] };
            if (sameRun(asSent, want) && (!ran || ran.sourceKey === source)) return { cardId: n.id, why: 'being made' };
            continue;
        }
        if (typeof d.resultMediaKey === 'string' && d.resultMediaKey && ran && sameRun(ran, want) && !!source && ran.sourceKey === source) return { cardId: n.id, why: 'already finished' };
    }
    return undefined;
}

export interface FinishPlanInput {
    timeline: { id: string; name: string };
    shots: readonly FinishShot[];
    steps: readonly FinishStepPick[];
    /** Clip ids the director unticked. */
    untick?: readonly string[];
    /** false = run again even where a card already finished that step (default true: "already finished — skip"). */
    skipFinished?: boolean;
    nodes: readonly FinishingRunNode[];
    edges: readonly FinishingRunEdge[];
    price: FinishPrice;
    /** The project's frame shape ("16:9") — the Size default comes from `finishingSizes`. */
    aspect?: string | null;
    /** The canvas's ONE clip resolver (reads the shot clip a card is wired to — the reuse check's source). */
    clipKeyOfNode?: (nodeId: string) => string | undefined;
    /** The engine's own "can't make that size" words (`cardSizeNote`, ModelSpec.sizeNote), injected like the price. */
    sizeNote?: (engine: FinishEngine, settings: Record<string, unknown>) => string | null;
}

/** The size a step sends: the director's pick, else the card's own default (Upscale = the biggest real size,
 *  Refine Details = the smallest, so it adds detail without a second upscale). */
export function stepSize(pick: FinishStepPick, aspect?: string | null, src?: { w: number; h: number }): { w: number; h: number; upscaleTarget?: string; sizeAfterRun?: boolean } | undefined {
    if (!finishStepSpec(pick.kind).size) return undefined;
    const sizes = finishingSizes(aspect);
    const asked = pick.size ?? (pick.kind === 'refine' ? sizes[sizes.length - 1] : sizes[0]);
    // SOURCE-SIZE TRUTH: an Upscale step sends a size its engine REALLY makes from THIS shot's measured clip, in the
    // clip's own shape — the film-wide pick only says how big (its short side): that row, else the biggest under it.
    if (pick.kind === 'upscale' && src && pick.engine) {
        const rows = upscaleOutputs(engineKey(pick.engine), src);
        const short = Math.min(asked.w, asked.h);
        const r = rows.find((x) => Math.min(x.w, x.h) === short) ?? rows.filter((x) => Math.min(x.w, x.h) <= short).pop() ?? rows[0];
        return r ? { w: r.w, h: r.h, ...(r.target ? { upscaleTarget: r.target } : {}), ...(r.confirmed ? {} : { sizeAfterRun: true }) } : undefined;
    }
    return asked;
}

/** Pure: which shots, which steps in chain order, what is reused / skipped, and ONE total = the sum of each
 *  engine's own estimate for each clip's real size and length (the size after a sizing step feeds the next). */
export function planFinishFilm(input: FinishPlanInput): FinishPlan {
    const chosen = FINISH_CHAIN.map((k) => input.steps.find((s) => s.kind === k)).filter((s): s is FinishStepPick => !!s?.on);
    const untick = new Set(input.untick ?? []);
    const skipFinished = input.skipFinished !== false;
    let totalUsd = 0, unpriced = 0, runs = 0;
    const shots: FinishPlanShot[] = input.shots.map((shot) => {
        const base = { clipId: shot.clipId, segmentId: shot.segmentId, name: shot.name, seconds: shot.seconds };
        if (untick.has(shot.clipId)) return { ...base, steps: [], skip: 'skipped by you' };
        if (!shot.segmentId) return { ...base, steps: [], skip: 'no shot card (an imported clip) — a finishing card hangs on a shot' };
        if (!chosen.length) return { ...base, steps: [], skip: 'no step is on' };
        const missing = chosen.find((s) => !s.engine);
        if (missing) return { ...base, steps: [], skip: `${finishStepSpec(missing.kind).name} has no engine picked` };
        let w = shot.width, h = shot.height;
        // F-1: a step after a NEW run works on a new file — nothing after it can be reused.
        let sourceKey: string | undefined, fresh = false;
        const steps: FinishPlanStep[] = chosen.map((pick) => {
            const spec = finishStepSpec(pick.kind);
            const size = stepSize(pick, input.aspect, w && h ? { w, h } : undefined);
            const settings: Record<string, unknown> = size ? { width: size.w, height: size.h, ...(size.upscaleTarget ? { upscaleTarget: size.upscaleTarget } : {}), ...(size.sizeAfterRun ? { sizeAfterRun: true } : {}) } : {};
            const reuse = skipFinished && !fresh
                ? existingCardFor(pick.kind, shot.segmentId!, input.nodes, input.edges, { engine: pick.engine!, settings, sourceKey, clipKeyOfNode: input.clipKeyOfNode })
                : undefined;
            const facts = {
                ...(w ? { sourceWidth: w } : {}), ...(h ? { sourceHeight: h } : {}),
                ...(shot.fileSeconds ?? shot.seconds ? { durationSec: shot.fileSeconds ?? shot.seconds } : {}),
            };
            let usd: number | null = 0;
            if (!reuse) {
                fresh = true;
                usd = input.price(pick.engine!, spec.job, settings, facts);
                runs++;
                if (usd == null) unpriced++; else totalUsd += usd;
            } else {
                const r = input.nodes.find((n) => n.id === reuse.cardId)?.data?.resultMediaKey;
                sourceKey = typeof r === 'string' ? r : undefined;
            }
            const note = !reuse && size ? input.sizeNote?.(pick.engine!, { ...facts, ...settings }) ?? null : null;
            if (size) { w = size.w; h = size.h; }
            return { kind: pick.kind, name: spec.name, engine: pick.engine!, settings, usd, ...(reuse ? { reuse } : {}), ...(note ? { note } : {}) };
        });
        return { ...base, steps };
    });
    return { sourceTimelineId: input.timeline.id, sourceTimelineName: input.timeline.name, shots, totalUsd: Math.round(totalUsd * 10000) / 10000, unpriced, runs };
}

/** F-2: every "can't make that size" note of the plan, once each — said on the pay card / panel ask BEFORE Go. */
export function planSizeNotes(plan: Pick<FinishPlan, 'shots'>): string {
    const notes = [...new Set(plan.shots.flatMap((s) => s.steps.map((x) => x.note).filter((n): n is string => !!n)))];
    return notes.length ? ` Size: ${notes.join(' ')}` : '';
}

/* ─── the Finished timeline's record (by id): which timeline, which clip came from which, what is not finished ─── */
export interface FinishRecord {
    finishedTimelineId: string;
    /** Finished clip id → the source clip id it was copied from. */
    links: Record<string, string>;
    /** Finished clip id → the plain words on that clip ("not finished — Upscale failed: …"). */
    marks: Record<string, string>;
    /** Set while a batch runs; still set after a reload = the batch was cut off (Go picks it up; paid jobs stay on their cards). */
    running?: { startedAt: number };
}
export interface FinishRecords {
    get(sourceTimelineId: string): FinishRecord | null;
    put(sourceTimelineId: string, rec: FinishRecord): void;
    /** The source timeline a Finished timeline was made from (null = not a Finished timeline). */
    sourceOf(timelineId: string): string | null;
}

/** Pure: link each copied clip to its source BY ID — the copy is made by the editor's duplicateTimeline in one call
 *  (same clips, new ids); each pair is checked to really be the same clip (time, length, in/out, track, media). */
export function linkCopiedClips(source: readonly ClipFull[], copy: readonly ClipFull[]): { ok: true; links: Record<string, string> } | { ok: false; error: string } {
    if (source.length !== copy.length) return { ok: false, error: `the copy has ${copy.length} clips, the cut has ${source.length}` };
    const links: Record<string, string> = {};
    for (let i = 0; i < source.length; i++) {
        const a = source[i], b = copy[i];
        const same = a.startTime === b.startTime && a.duration === b.duration && a.trimStart === b.trimStart && a.trimEnd === b.trimEnd && a.trackIndex === b.trackIndex && a.assetId === b.assetId;
        if (!same || a.id === b.id) return { ok: false, error: `clip ${b.id} in the copy is not the same as clip ${a.id} in the cut` };
        links[b.id] = a.id;
    }
    return { ok: true, links };
}
interface ClipFull { id: string; startTime: number; duration: number; trimStart: number; trimEnd: number; trackIndex: number; assetId: string | null }

/* ─── the runner ─── */
export interface FinishEditor {
    activeTimeline(): { id: string; name: string; clips: readonly ClipFull[] } | null;
    timelineById(id: string): { id: string; name: string; clips: readonly ClipFull[] } | null;
    /** The editor's own duplicateTimeline, then renameTimeline → the copy's id. */
    duplicate(sourceTimelineId: string, name: string): string | null;
    switchTo(timelineId: string): void;
}
export interface FinishCards {
    getNodes(): FinishingRunNode[];
    getEdges(): FinishingRunEdge[];
    /** The ONE adder: a card wired to the shot's clip / to the card before it in the chain. */
    addToClip(kind: FinishStepKind, clipId: string): { ok: true; cardId: string } | { ok: false; error: string };
    addToCard(kind: FinishStepKind, cardId: string): { ok: true; cardId: string } | { ok: false; error: string };
    /** The card's own picks write (engine + Size), checked against the card's engine list. */
    pick(kind: FinishStepKind, cardId: string, engine: FinishEngine, settings: Record<string, unknown>): Promise<{ ok: true } | { ok: false; message: string }>;
    /** The card's own Make it / Check again (never resubmits a kept job). */
    run(kind: FinishStepKind, cardId: string, defaults: Record<string, unknown>): Promise<RunFinishingCardResult>;
    resume(kind: FinishStepKind, cardId: string): Promise<RunFinishingCardResult>;
    isRunning(cardId: string): boolean;
    /** The card's own Send to timeline, landing on the Finished copy of the clip (open timeline). */
    sendTo(kind: FinishStepKind, cardId: string, finishedClipId: string): Promise<{ ok: true } | { ok: false; error: string }>;
}
export interface FinishFilmDeps {
    editor: FinishEditor;
    cards: FinishCards;
    records: FinishRecords;
    /** The ONE job list (job-status-store): one line, "Shot 3 of 12 — Upscale". null = the batch ended. */
    progress(line: string | null, failed?: string): void;
    wait(ms: number): Promise<void>;
    /** How often a kept job is checked again (the card's own 15 s). */
    pollMs?: number;
    /** Optional last step: the existing Export with ProRes picked, on the Finished timeline. */
    exportProRes?(): Promise<{ ok: boolean; message: string }>;
}
export interface FinishRequest {
    plan: FinishPlan;
    /** 'update' = reuse this cut's Finished timeline; 'new' = make another. Required when one exists. */
    timeline?: 'update' | 'new';
    exportProRes?: boolean;
}
export interface FinishSummary {
    ok: boolean;
    finishedTimelineId?: string;
    finishedTimelineName?: string;
    /** `finishedClipId` = its copy in the Finished timeline; `cardId` = the last card of its chain (its result is on that clip). */
    done: Array<{ clipId: string; name: string; finishedClipId: string; cardId: string;
        /** F-2/F-3: the made file's real pixels (read from the file) and any step that did not make the asked size. */
        made?: { w: number; h: number }; notAsAsked?: string[] }>;
    failed: Array<{ clipId: string; name: string; reason: string }>;
    skipped: Array<{ clipId: string; name: string; reason: string }>;
    exported?: { ok: boolean; message: string };
    /** The plain summary line ("Done 10, failed 1 (Shot 4: Upscale failed: …), skipped 1."). */
    words: string;
    /** Set when nothing ran at all (a refusal before the batch). */
    refused?: string;
}

let batchRunning = false;
export function isFinishFilmRunning(): boolean { return batchRunning; }

/** F-9: the plain choice when the open timeline IS a Finished one — the two things the design offers: update it from
 *  its cut (the cut open + "update"), or just switch to the cut. `source` = the cut's name (null = the cut is gone). */
export function onFinishedWords(finished: string, source: string | null): string {
    return source
        ? `"${finished}" is the Finished copy of "${source}" — a Finished timeline is never finished again. Two choices: update "${finished}" from "${source}" (open "${source}", then Finish the film → Update "${finished}"), or just switch to "${source}". Nothing was changed or spent.`
        : `"${finished}" is a Finished timeline and the cut it was made from is gone. Open the cut you want to finish. Nothing was changed or spent.`;
}

const refuse = (words: string): FinishSummary => ({ ok: false, done: [], failed: [], skipped: [], words, refused: words });

/** Does this cut already have a Finished timeline (still there)? The panel / AD ask "update it or make a new one". */
export function existingFinished(deps: Pick<FinishFilmDeps, 'editor' | 'records'>, sourceTimelineId: string): { id: string; name: string } | null {
    const rec = deps.records.get(sourceTimelineId);
    const tl = rec ? deps.editor.timelineById(rec.finishedTimelineId) : null;
    return tl ? { id: tl.id, name: tl.name } : null;
}

export function summaryWords(s: Pick<FinishSummary, 'done' | 'failed' | 'skipped'>): string {
    const failed = s.failed.length ? ` (${s.failed.map((f) => `${f.name}: ${f.reason}`).join('; ')})` : '';
    const off = s.done.filter((d) => d.notAsAsked?.length);
    const offWords = off.length ? ` Not the asked size: ${off.map((d) => `${d.name} — ${d.notAsAsked!.join('; ')}`).join('; ')}.` : '';
    return `Done ${s.done.length}, failed ${s.failed.length}${failed}, skipped ${s.skipped.length}.${offWords}`;
}

/** Waits for a card the adder just put on the canvas (the canvas commits it on its next render). */
async function cardThere(deps: FinishFilmDeps, cardId: string): Promise<boolean> {
    for (let i = 0; i < 30; i++) {
        if (deps.cards.getNodes().some((n) => n.id === cardId)) return true;
        await deps.wait(100);
    }
    return false;
}

/** Run (or pick up) one card until it holds a result — a kept job is CHECKED every pollMs, never sent again. */
async function cardToEnd(deps: FinishFilmDeps, kind: FinishStepKind, cardId: string, defaults: Record<string, unknown>, fresh: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
    const node = () => deps.cards.getNodes().find((n) => n.id === cardId);
    let r: RunFinishingCardResult | null = null;
    if (fresh) r = await deps.cards.run(kind, cardId, defaults);
    for (;;) {
        if (r && r.ok === true) return { ok: true };
        if (r && r.ok === false && !/already being made/.test(r.error)) return { ok: false, error: r.error };
        const d = node()?.data;
        if (!d) return { ok: false, error: `the ${finishStepSpec(kind).name} card is not on the canvas any more` };
        if (!d.pending && typeof d.resultMediaKey === 'string' && d.resultMediaKey && !d.error) return { ok: true };
        if (!d.pending && d.error) return { ok: false, error: String(d.error) };
        if (r) await deps.wait(deps.pollMs ?? 15000);
        if (deps.cards.isRunning(cardId)) { r = { ok: 'pending' }; continue; } // the card's own check is on it right now
        if (!d.pending) return { ok: false, error: 'nothing was made on the card' };
        r = await deps.cards.resume(kind, cardId);
    }
}

/** THE batch — the panel's Go and the AD's finishFilm both call this. */
export async function runFinishFilm(req: FinishRequest, deps: FinishFilmDeps): Promise<FinishSummary> {
    if (batchRunning) return refuse('A Finish the film batch is already running — wait for it (its progress is in the jobs list).');
    const { plan } = req;
    const src = deps.editor.activeTimeline();
    if (!src || src.id !== plan.sourceTimelineId) return refuse(`Open the timeline "${plan.sourceTimelineName}" first — the batch is planned on it.`);
    { const from = deps.records.sourceOf(src.id); if (from) return refuse(onFinishedWords(src.name, deps.editor.timelineById(from)?.name ?? null)); }
    batchRunning = true;
    try {
        // 1. The Finished timeline: the editor's own duplicateTimeline (same segments, cuts, trims, transitions, text, sound).
        const had = existingFinished(deps, src.id);
        if (had && !req.timeline) return refuse(`"${had.name}" already exists — say update it or make a new one.`);
        let rec = had && req.timeline === 'update' ? deps.records.get(src.id)! : null;
        if (!rec) {
            const id = deps.editor.duplicate(src.id, `${src.name} — Finished`);
            const copy = id ? deps.editor.timelineById(id) : null;
            if (!copy) return refuse('The Finished timeline could not be made (the editor did not copy the cut). Nothing was run.');
            const links = linkCopiedClips(src.clips, copy.clips);
            deps.editor.switchTo(src.id); // the cards read the CUT's clips — they run with the cut open
            if (!links.ok) return refuse(`The Finished timeline is not a true copy (${links.error}). Nothing was run.`);
            rec = { finishedTimelineId: copy.id, links: links.links, marks: {} };
        } else {
            deps.editor.switchTo(src.id);
        }
        const finishedOf = new Map(Object.entries(rec.links).map(([f, s]) => [s, f]));
        rec = { ...rec, running: { startedAt: Date.now() } };
        deps.records.put(src.id, rec);

        // 2. Shot by shot, step by step — ONE card at a time.
        const done: FinishSummary['done'] = [], failed: FinishSummary['failed'] = [], skipped: FinishSummary['skipped'] = [];
        const landed: Array<{ shot: FinishPlanShot; kind: FinishStepKind; cardId: string; finishedClipId: string; notAsAsked: string[] }> = [];
        const marks: Record<string, string> = { ...rec.marks };
        const n = plan.shots.length;
        for (let i = 0; i < n; i++) {
            const shot = plan.shots[i];
            const finishedClipId = finishedOf.get(shot.clipId);
            if (!finishedClipId) { skipped.push({ clipId: shot.clipId, name: shot.name, reason: 'it is not in the Finished timeline (added to the cut after it was made — make a new one)' }); continue; }
            if (shot.skip) { skipped.push({ clipId: shot.clipId, name: shot.name, reason: shot.skip }); marks[finishedClipId] = `not finished — ${shot.skip}`; continue; }
            let prev: string | null = null, why: string | null = null, lastKind: FinishStepKind | null = null;
            const notAsAsked: string[] = [];
            try { for (const step of shot.steps) {
                deps.progress(`Shot ${i + 1} of ${n} — ${step.name}`);
                let cardId: string, fresh = true;
                if (step.reuse) { cardId = step.reuse.cardId; fresh = false; }
                else {
                    const add = prev ? deps.cards.addToCard(step.kind, prev) : deps.cards.addToClip(step.kind, shot.clipId);
                    if (!add.ok) { why = `${step.name} card not added: ${add.error}`; break; }
                    cardId = add.cardId;
                    if (!(await cardThere(deps, cardId))) { why = `${step.name} card did not appear on the canvas`; break; }
                    const p = await deps.cards.pick(step.kind, cardId, step.engine, step.settings);
                    if (!p.ok) { why = `${step.name}: ${p.message}`; break; }
                }
                const r = await cardToEnd(deps, step.kind, cardId, step.settings, fresh);
                if (!r.ok) { why = `${step.name} failed: ${r.error.replace(new RegExp(`^${step.name}: `), '')}`; break; }
                // F-1/F-2: the asked size against the MADE file's real pixels (the card's resultSize, read from the file).
                const off = sizeMismatch(step.settings, deps.cards.getNodes().find((x) => x.id === cardId)?.data?.resultSize as { w: number; h: number } | undefined, step.name);
                if (off) notAsAsked.push(off);
                prev = cardId; lastKind = step.kind;
            } } catch (e) {
                // Loud, on this shot only — the rest of the batch keeps going.
                why = `something went wrong: ${e instanceof Error ? e.message : String(e)}`;
            }
            if (why || !prev || !lastKind) {
                const reason = why ?? 'nothing was made';
                failed.push({ clipId: shot.clipId, name: shot.name, reason });
                marks[finishedClipId] = `not finished — ${reason}`;
                continue;
            }
            landed.push({ shot, kind: lastKind, cardId: prev, finishedClipId, notAsAsked });
        }

        // 3. Each result replaces its clip's media in the FINISHED timeline only (same in/out, same length).
        deps.editor.switchTo(rec.finishedTimelineId);
        for (const l of landed) {
            deps.progress(`Putting ${l.shot.name} on "${src.name} — Finished"`);
            const s = await deps.cards.sendTo(l.kind, l.cardId, l.finishedClipId);
            if (!s.ok) {
                failed.push({ clipId: l.shot.clipId, name: l.shot.name, reason: `made, but not put on the Finished timeline: ${s.error} (the result is on its card)` });
                marks[l.finishedClipId] = `not finished — made, but not put here: ${s.error}`;
                continue;
            }
            delete marks[l.finishedClipId];
            const made = deps.cards.getNodes().find((x) => x.id === l.cardId)?.data?.resultSize as { w: number; h: number } | undefined;
            done.push({ clipId: l.shot.clipId, name: l.shot.name, finishedClipId: l.finishedClipId, cardId: l.cardId, ...(made ? { made } : {}), ...(l.notAsAsked.length ? { notAsAsked: l.notAsAsked } : {}) });
        }
        const tl = deps.editor.timelineById(rec.finishedTimelineId);
        deps.records.put(src.id, { finishedTimelineId: rec.finishedTimelineId, links: rec.links, marks });

        const words = summaryWords({ done, failed, skipped });
        deps.progress(null, failed.length ? words : undefined);
        const out: FinishSummary = { ok: failed.length === 0, finishedTimelineId: rec.finishedTimelineId, finishedTimelineName: tl?.name, done, failed, skipped, words };
        // 4. Optional: the existing Export with ProRes picked — only once every chosen step is done.
        if (req.exportProRes) {
            out.exported = failed.length
                ? { ok: false, message: `Not exported as ProRes: ${failed.length} shot${failed.length === 1 ? '' : 's'} failed — finish ${failed.length === 1 ? 'it' : 'them'} first.` }
                : deps.exportProRes ? await deps.exportProRes() : { ok: false, message: 'Not exported: the Export window is not reachable here.' };
            if (!out.exported.ok) out.ok = false;
        }
        return out;
    } finally {
        batchRunning = false;
    }
}

/* ─── the record store (saved with the film: project data `st:finish-film:<projectId>`) ─── */
type Store = Record<string, FinishRecord>;
export const finishRecordKey = (projectId: string) => `st:finish-film:${projectId}`;
const KEY = finishRecordKey;
const listeners = new Set<() => void>();
let cache: { key: string; raw: string | null; store: Store } | null = null;

export function makeFinishRecords(projectId: string, io: { get(key: string): string | null; set(key: string, v: string): void }): FinishRecords {
    const read = (): Store => {
        const raw = io.get(KEY(projectId));
        if (cache && cache.key === KEY(projectId) && cache.raw === raw) return cache.store;
        let store: Store = {};
        try { store = raw ? JSON.parse(raw) as Store : {}; } catch (e) { console.error('[finish-film] the Finished timeline record could not be read', e); }
        cache = { key: KEY(projectId), raw, store };
        return store;
    };
    return {
        get: (id) => read()[id] ?? null,
        put: (id, rec) => { io.set(KEY(projectId), JSON.stringify({ ...read(), [id]: rec })); listeners.forEach((f) => f()); },
        sourceOf: (tlId) => Object.entries(read()).find(([, r]) => r.finishedTimelineId === tlId)?.[0] ?? null,
    };
}
/** Every "not finished — …" mark of the project (Finished clip id → words), for the timeline clips. */
export function finishMarks(records: { get(key: string): string | null }, projectId: string): Record<string, string> {
    const raw = records.get(KEY(projectId));
    if (!raw) return {};
    try { return Object.assign({}, ...Object.values(JSON.parse(raw) as Store).map((r) => r.marks ?? {})); } catch { return {}; }
}
export function subscribeFinishRecords(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }

/* ─── the ONE door: the panel's Go and the AD's finishFilm (registered by FinishFilmPanel while the editor is open) ─── */
/** One engine row of a step = the card's own engine list row (ad-tool-card-picks jobEngines / gradeEngines). */
export interface FinishEngineRow { id: string; name: string; door: string; usable: boolean; reason: string; manifestId: string; modelId: string }
export interface FinishLists {
    timeline: { id: string; name: string };
    shots: FinishShot[];
    engines: Record<FinishStepKind, FinishEngineRow[]>;
    aspect?: string | null;
    existing: { id: string; name: string } | null;
    /** A batch was cut off by a reload (Go picks it up from the cards' kept jobs). */
    cutOff: boolean;
    /** The open timeline IS a Finished timeline. */
    isFinished: boolean;
    /** F-9: when it is — the cut it was made from (null = gone / not a Finished timeline). */
    finishedFrom?: { id: string; name: string } | null;
    canvasOpen: boolean;
}
export interface FinishFilmDoor {
    read(): Promise<FinishLists | { error: string }>;
    plan(lists: FinishLists, p: { steps: readonly FinishStepPick[]; untick?: readonly string[]; skipFinished?: boolean }): FinishPlan;
    run(req: FinishRequest): Promise<FinishSummary>;
    open(): void;
}
let door: FinishFilmDoor | null = null;
export function registerFinishFilmDoor(d: FinishFilmDoor | null): void { door = d; }
export function getFinishFilmDoor(): FinishFilmDoor | null { return door; }

/** The steps as the panel first shows them: each step's first engine that runs here (the card's own order — usable,
 *  proven first); Upscale on, the rest off. */
export function defaultSteps(l: Pick<FinishLists, 'engines'>): FinishStepPick[] {
    return FINISH_CHAIN.map((kind) => {
        const r = l.engines[kind].find((x) => x.usable);
        return { kind, on: kind === 'upscale' && !!r, engine: r ? { manifestId: r.manifestId, modelId: r.modelId } : null };
    });
}
