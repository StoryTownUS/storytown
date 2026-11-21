/**
 * JOB STATE (owner's honesty list #10): for anything with more than one step, a REAL job.
 * The AD declares its plan with `planJob` (free); every tool call in the same director message
 * (the "move", ad-step-undo) ticks the plan in code — done / failed / waiting / not started.
 * When the AD finishes talking with planned steps left undone, the app itself shows a
 * "Job · 2 of 4 done — not done: …" line, so a skipped step can never pass as finished.
 */
import type { ADAreaId, ADTool } from './ad-types';
import { currentADMove } from '@/lib/undo/ad-step-undo';
import { LOOK_ONLY_TOOLS } from './ad-honesty';

export type JobStepState = 'not-started' | 'waiting-for-ok' | 'done' | 'failed' | 'declined';
/** byOutcome = AD-F6: counted done because its OUTCOME is in (e.g. the script's scenes), not because the planned tool
 *  ran — the line says so in words. baseline = the outcome as it was when the step was planned. */
export interface JobStep {
    tool: string; what: string; state: JobStepState; actionId?: string; unplanned?: boolean; ranAs?: string;
    /** KR5-7: it failed BEFORE running (wrong settings / target) — a later success of the same tool finishes it. */
    misfire?: boolean;
    /** AD-FIX K2 (MT-5): the app stopped it to ask the director a choice — said "waiting for your choice", never failed. */
    choice?: boolean;
    byOutcome?: string; baseline?: OutcomeSnapshot | null;
}
/** auto = the AD never called planJob: the app built the job itself from the REAL change calls. */
/** loaded = the departments listMoreTools opened for THIS director message (AD-T2). They live on the job, not in
 *  a loop variable, so they survive an ask card and Stop/resume; a new director message = a new job = none. */
/** looks = the LOOK steps the plan listed (left out of `steps`: they are never ticked). Kept so the director's go
 *  covers a look that SPENDS (runFilmCheck is look-only AND costly) — AD-A1. `used` = it already ran once. */
export interface JobLook { tool: string; what: string; used?: boolean }
export interface ADJob { move: number; steps: JobStep[]; spent: number; auto?: boolean; loaded?: ADAreaId[]; looks?: JobLook[] }

const jobs = new Map<number, ADJob>();

/* ─── AD-F6: outcomes. A step that brings a script in is DONE when the script is in, whatever tool did it. ─── */
/** The tools that bring a script / document into the project: one of them doing it does the others' step. */
const SCRIPT_LANDING = new Set(['ingestDocument', 'importScreenplay']);
export interface OutcomeSnapshot { projectId: string; scenes: number }
let readOutcome: (() => OutcomeSnapshot | null) | null = null;
/** ad-tools registers the reader (the open project + its scene count), so this file imports no store. */
export function registerJobOutcomeReader(read: () => OutcomeSnapshot | null): void { readOutcome = read; }
const snapshot = (): OutcomeSnapshot | null => {
    try { return readOutcome?.() ?? null; } catch (err) { console.error('[ad-job] could not read the project for the job line', err); return null; }
};

/** The script's scenes are in since the step was planned: a NEW project (the AD made / opened one) with scenes,
 *  or 2+ more scenes in the same project. Returns the receipt words, or null. */
function scriptOutcomeIn(step: JobStep): string | null {
    if (!SCRIPT_LANDING.has(step.tool) || step.baseline === undefined) return null;
    const now = snapshot();
    if (!now || now.scenes < 1) return null;
    const was = step.baseline;
    const arrived = !was || was.projectId !== now.projectId ? now.scenes >= 1 : now.scenes - was.scenes >= 2;
    return arrived ? `${now.scenes} scene${now.scenes === 1 ? ' is' : 's are'} in` : null;
}

/** A not-started planned step whose outcome is in counts done (in place), with the receipt in `byOutcome`. */
function settleByOutcome(job: ADJob): void {
    for (const s of job.steps) {
        if (s.state !== 'not-started' || s.unplanned) continue;
        const receipt = scriptOutcomeIn(s);
        if (receipt) { s.state = 'done'; s.byOutcome = receipt; }
    }
}

/**
 * The plan for this director message. AD-F6: a re-plan (or a plan made after a step already ran) KEEPS what is
 * done: each new row takes over an already-ticked step of the same tool — same label first, then the first
 * unused one of that tool (never by position alone). Ticked steps no row takes stay on as unplanned (a done one
 * still counts). `spent` and the opened departments are kept.
 */
export function planJobFor(move: number, steps: { tool: string; what: string }[], looks: { tool: string; what: string }[] = []): ADJob {
    const before = jobs.get(move);
    const prev = before?.loaded; // a plan made after listMoreTools keeps the opened departments
    const ticked = (before?.steps ?? []).filter((s) => s.state !== 'not-started');
    const used = new Set<JobStep>();
    const takeOver = (tool: string, what: string): JobStep | undefined => {
        const hit = ticked.find((o) => !used.has(o) && o.tool === tool && o.what === what)
            ?? ticked.find((o) => !used.has(o) && o.tool === tool);
        if (hit) used.add(hit);
        return hit;
    };
    const base = snapshot();
    const rows: JobStep[] = steps.map((s) => {
        const old = takeOver(s.tool, s.what);
        const row: JobStep = { ...s, state: 'not-started' };
        if (old) {
            row.state = old.state;
            if (old.actionId) row.actionId = old.actionId;
            if (old.ranAs) row.ranAs = old.ranAs;
            if (old.byOutcome) row.byOutcome = old.byOutcome;
        }
        if (SCRIPT_LANDING.has(s.tool)) row.baseline = old?.baseline !== undefined ? old.baseline : base;
        return row;
    });
    for (const o of ticked) if (!used.has(o)) rows.push({ ...o, unplanned: true });
    const job: ADJob = {
        move, steps: rows, spent: before?.spent ?? 0,
        ...(prev?.length ? { loaded: prev } : {}),
        ...(looks.length ? { looks: looks.map((l) => ({ tool: l.tool, what: l.what })) } : {}),
    };
    jobs.set(move, job);
    if (jobs.size > 50) jobs.delete(jobs.keys().next().value as number);
    return job;
}

/** Tick the plan from a REAL result. Honesty #3: tracking no longer depends on the AD calling
 *  planJob — a change call with no plan starts an app-built job, and a change call the plan did not
 *  list is added as its own step, so EVERY multi-step request gets a true "x of y done" line.
 *  `what` (plain label + targets) keeps two different calls of one tool apart: a failed
 *  "delete Shot 3" is never ticked done by a later "delete Shot 4". A retry of the SAME thing is. */
export function tickJob(move: number | null, tool: string, state: Exclude<JobStepState, 'not-started'>, actionId?: string, costly = false, what?: string, label?: string, misfire = false, choice = false): void {
    if (move != null && (state === 'done' || state === 'declined') && LOOK_ONLY_TOOLS.has(tool)) {
        // A planned look that ran (or got "Not now") has had its answer (AD-A1): another run of it in this message asks.
        const look = jobs.get(move)?.looks?.find((l) => l.tool === tool && !l.used);
        if (look) look.used = true;
    }
    if (move == null || tool === 'planJob' || LOOK_ONLY_TOOLS.has(tool)) return;
    let job = jobs.get(move);
    if (!job) {
        job = { move, steps: [], spent: 0, auto: true };
        jobs.set(move, job);
        if (jobs.size > 50) jobs.delete(jobs.keys().next().value as number);
    }
    if (state === 'done' && costly) job.spent += 1;
    const isOpen = (s: JobStep) => s.state !== 'done';
    // A step already waiting for the director's OK takes its decision ("Not now" has no label).
    const open =
        job.steps.find((s) => s.tool === tool && s.state === 'waiting-for-ok' && (!what || s.ranAs === what)) ??
        job.steps.find((s) => s.tool === tool && isOpen(s) && !!what && s.ranAs === what) ??
        job.steps.find((s) => s.tool === tool && isOpen(s) && !s.unplanned && (s.state === 'not-started' || !what)) ??
        // A planned step that failed, retried once every planned step of this tool has been tried
        // (e.g. a wrong id, then the right one): the plan's step takes the retry.
        // AD-FIX K1 (KR5-7): its card (waiting-for-ok) is that retry too — else the card's step was pushed as a new one.
        (state === 'done' || state === 'waiting-for-ok' ? job.steps.find((s) => s.tool === tool && !s.unplanned && (s.state === 'failed' || s.state === 'declined')) : undefined) ??
        (state === 'declined' ? job.steps.find((s) => s.tool === tool && s.state === 'waiting-for-ok') : undefined) ??
        // KR5-7 (Klotho rerun 5): "1 of 2 done — not done: Pick a line read (failed)" after its retry worked. A call
        // refused before it ran is a misfire; the same tool's next success is its retry and finishes it.
        (state === 'done' || state === 'waiting-for-ok' ? job.steps.find((s) => s.tool === tool && s.state === 'failed' && s.misfire) : undefined);
    if (open) { open.state = state; open.actionId = actionId; if (what) open.ranAs = what; open.misfire = state === 'failed' && misfire; open.choice = state === 'failed' && choice; return; }
    if (state === 'declined') return;
    // AD-F6: the script came in by ANOTHER import tool than the plan named → the plan's import step is the one done.
    const sameOutcome = state === 'done' && SCRIPT_LANDING.has(tool)
        ? job.steps.find((s) => SCRIPT_LANDING.has(s.tool) && s.tool !== tool && !s.unplanned && s.state === 'not-started')
        : undefined;
    if (sameOutcome) { sameOutcome.state = 'done'; sameOutcome.actionId = actionId; sameOutcome.ranAs = what ?? tool; return; }
    job.steps.push({ tool, what: (label || tool).slice(0, 120), state, actionId, unplanned: true, ranAs: what, ...(state === 'failed' && misfire ? { misfire: true } : {}), ...(state === 'failed' && choice ? { choice: true } : {}) });
}

/** The job of this director message (settled first: a step whose outcome is in counts done — AD-F6). */
export function jobOf(move: number | null): ADJob | null {
    const job = move == null ? null : jobs.get(move) ?? null;
    if (job) settleByOutcome(job);
    return job;
}

/** Open departments for this director message's job (listMoreTools). Registry-checked by the caller. */
export function loadAreasOnJob(move: number, areas: readonly ADAreaId[]): ADAreaId[] {
    let job = jobs.get(move);
    if (!job) {
        job = { move, steps: [], spent: 0, auto: true };
        jobs.set(move, job);
        if (jobs.size > 50) jobs.delete(jobs.keys().next().value as number);
    }
    const loaded = job.loaded ?? [];
    for (const a of areas) if (!loaded.includes(a)) loaded.push(a);
    job.loaded = loaded;
    return [...loaded];
}

/** The departments opened for this director message (empty when none / no message). */
export function loadedAreasOf(move: number | null): ADAreaId[] {
    return [...(jobOf(move)?.loaded ?? [])];
}

const STATE_WORDS: Record<JobStepState, string> = {
    'not-started': 'not started', 'waiting-for-ok': 'waiting for your OK', done: 'done', failed: 'failed', declined: 'you said not now',
};

/** AD-F6: " — done another way: bring in the script (3 scenes are in)" for steps counted done by their outcome. */
function anotherWay(job: ADJob): string {
    const by = job.steps.filter((s) => s.state === 'done' && s.byOutcome).map((s) => `${s.what} (${s.byOutcome})`);
    return by.length ? ` — done another way: ${by.join('; ')}` : '';
}

/** null when there is no job, a single-step app-built job, or every step is done; otherwise the plain truth line. */
export function unfinishedLine(job: ADJob | null): string | null {
    if (!job || !job.steps.length) return null;
    settleByOutcome(job);
    if (job.auto && job.steps.length < 2) return null; // one unplanned change = its own receipt already says it
    const done = job.steps.filter((s) => s.state === 'done').length;
    if (done === job.steps.length) return null;
    const left = job.steps.filter((s) => s.state !== 'done').map((s) => `${s.what} (${s.choice ? 'waiting for your choice' : STATE_WORDS[s.state]})`);
    return `Job · ${done} of ${job.steps.length} ${job.auto ? '' : 'planned '}steps done — not done: ${left.join('; ')}${anotherWay(job)}`;
}

/** The line the director sees after any job of 2+ steps: the unfinished truth, or "all done". */
export function jobLine(job: ADJob | null): string | null {
    const open = unfinishedLine(job);
    if (open) return open;
    if (!job || job.steps.length < 2) return null;
    return `Job · ${job.steps.length} of ${job.steps.length} steps done${anotherWay(job)}`;
}

export const planJob: ADTool = {
    key: 'planJob',
    area: 'project',
    label: 'Plan the steps',
    description:
        'Before a request that takes 2 or more CHANGE steps (not looks), declare your plan once: steps = a list of ' +
        '{ tool, what } in order, e.g. [{"tool":"deleteStoryboardShot","what":"delete Shot 3"},{"tool":"deleteStoryboardShot","what":"delete Shot 4"}]. ' +
        'Free and changes nothing. The app then ticks each step off from the REAL results and shows the director any step left undone — ' +
        'so never claim the job is finished while steps remain.',
    classification: 'reversible',
    params: [{ id: 'steps', type: 'object', required: true, description: 'Array of { tool, what } — the change steps you will take, in order.' }],
    run: (args) => {
        const raw = Array.isArray(args?.steps) ? args.steps : [];
        const steps = raw
            .filter((s): s is { tool: unknown; what: unknown } => !!s && typeof s === 'object')
            .map((s) => ({ tool: String(s.tool ?? ''), what: String(s.what ?? s.tool ?? '').slice(0, 120) }))
            .filter((s) => s.tool);
        if (!steps.length) return { ok: false, message: 'planJob needs steps: a list of { tool, what }.', errorKind: 'bad-params' };
        // A plan holds CHANGE steps only. A look step (read / check) can never be ticked — looks are not tracked —
        // so it stayed "not started" forever and the job check sent the AD back to it again and again (live
        // 2026-10-30, hole #34: "check the North wall again" ×6, job stalled at 3 of 10). Dropped here, in code.
        const { kept, looks } = splitPlanSteps(steps);
        if (!kept.length) return { ok: false, message: `Those are all look steps (${looks.map((s) => s.what).join('; ')}) — a plan lists only the CHANGE steps. Just do the looks; no plan needed.`, errorKind: 'bad-params' };
        const move = currentADMove();
        if (move == null) return { ok: false, message: 'No director message is being answered, so there is nothing to plan.', errorKind: 'bad-params' };
        planJobFor(move, kept, looks.filter((s) => LOOK_ONLY_TOOLS.has(s.tool)));
        const note = looks.length ? ` Left out ${looks.length} look step(s) (${looks.map((s) => s.what).join('; ')}) — looks are not plan steps; edits and redos re-check their own picture.` : '';
        return { ok: true, message: `Planned ${kept.length} step(s): ${kept.map((s, i) => `${i + 1}. ${s.what}`).join(' ')}${note}` };
    },
};

/** Split a plan into change steps (kept) and look steps (dropped): a look-only tool, a planJob, or a tool that
 *  doesn't exist (it could never run, so it could never be ticked). */
export function splitPlanSteps<T extends { tool: string }>(steps: T[], isTool: (key: string) => boolean = realTool): { kept: T[]; looks: T[] } {
    const kept: T[] = [], looks: T[] = [];
    for (const s of steps) (LOOK_ONLY_TOOLS.has(s.tool) || s.tool === 'planJob' || !isTool(s.tool) ? looks : kept).push(s);
    return { kept, looks };
}
let toolKeys: ((key: string) => boolean) | null = null;
/** ad-tools registers the real tool list (it imports this file, so no import back). */
export function registerPlanToolKeys(has: (key: string) => boolean): void { toolKeys = has; }
function realTool(key: string): boolean { return toolKeys ? toolKeys(key) : true; }

/** Tests only. */
export function __resetADJobs(): void { jobs.clear(); }
