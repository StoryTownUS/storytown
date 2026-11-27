/* finishFilm — the timeline's Sequence → Finish the Film… as an AD tool (owner GO 2026-11-23). ONE action, TWO doors:
   it calls the SAME door the panel's Go calls (`getFinishFilmDoor`, registered by FinishFilmPanel while the editor is
   open): read the V1 shots + each step's card engines → plan (chain order, skips, the engines' own estimates) → run
   (the editor's own duplicateTimeline, the ONE card adder, the card's own run + Send to timeline). Costly: the ask card
   comes before anything is spent; its price is the plan's total (ad-budget `finishFilm`). */
import type { ADTool } from './ad-types';
import { findEngineRow, engineNames } from './ad-tool-card-picks';
import {
    FINISH_CHAIN, defaultSteps, finishStepSpec, getFinishFilmDoor, isFinishFilmRunning, planSizeNotes, onFinishedWords,
    type FinishLists, type FinishPlan, type FinishStepKind, type FinishStepPick,
} from '@/components/vpb/ltx/finish-film';

const NOT_OPEN = 'Muybridge (the timeline + canvas) is not open, so there is no film to finish. Open it first (openSection muybridge), then ask again.';
const list = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map((x) => String(x).trim()).filter(Boolean);
const size = (v: unknown): { w: number; h: number } | undefined => {
    const m = /^(\d{3,5})\s*[x×]\s*(\d{3,5})$/i.exec(String(v ?? '').trim());
    return m ? { w: Number(m[1]), h: Number(m[2]) } : undefined;
};
const KIND_WORDS: Record<string, FinishStepKind> = { decompress: 'decompress', decompression: 'decompress', 'fix-compression': 'decompress', compression: 'decompress', refine: 'refine', 'refine-details': 'refine', detail: 'refine', upscale: 'upscale', grade: 'grade', hdr: 'grade' };

/** The director's words → the panel's own step picks (the panel's defaults for anything not named). */
export function picksFromArgs(lists: Pick<FinishLists, 'engines'>, args: Record<string, unknown>): FinishStepPick[] | string {
    const named = list(args.steps).map((w) => KIND_WORDS[w.toLowerCase().replace(/\s+/g, '-')] ?? w);
    const bad = named.filter((k) => !(FINISH_CHAIN as readonly string[]).includes(k));
    if (bad.length) return `Unknown step${bad.length === 1 ? '' : 's'} ${bad.join(', ')} — the chain is ${FINISH_CHAIN.join(', ')}.`;
    const engines = (args.engines && typeof args.engines === 'object' ? args.engines : {}) as Record<string, unknown>;
    const out: FinishStepPick[] = [];
    for (const d of defaultSteps(lists)) {
        const on = named.length ? named.includes(d.kind) : d.on;
        const want = typeof engines[d.kind] === 'string' ? String(engines[d.kind]).trim() : '';
        let engine = d.engine;
        if (want) {
            const row = findEngineRow(lists.engines[d.kind], want); // F-6: the display name / a near id, matched like the cards
            if (!row) return `${finishStepSpec(d.kind).name} has no engine "${want}". Its engines: ${engineNames(lists.engines[d.kind])}.`;
            if (!row.usable) return `${row.name} (${row.door}) can't run here: ${row.reason}.`;
            engine = { manifestId: row.manifestId, modelId: row.modelId };
        }
        if (on && !engine) return `${finishStepSpec(d.kind).name} has no engine that runs with your keys.`;
        const s = size(d.kind === 'upscale' ? args.upscaleSize : d.kind === 'refine' ? args.refineSize : undefined);
        out.push({ ...d, on, engine, ...(s ? { size: s } : {}) });
    }
    return out;
}

/** read + plan through the ONE door — the ask card, the price and the run all see the same plan. */
export async function finishPlanFor(args: Record<string, unknown>): Promise<{ lists: FinishLists; plan: FinishPlan } | { error: string }> {
    const door = getFinishFilmDoor();
    if (!door) return { error: NOT_OPEN };
    const lists = await door.read();
    if ('error' in lists) return lists;
    // F-9: not a bare refusal — the plain choice (update it from its cut / switch to the cut); the AD can switch now.
    if (lists.isFinished) return { error: `${onFinishedWords(lists.timeline.name, lists.finishedFrom?.name ?? null)}${lists.finishedFrom ? ` Ask the director which. Update = switchTimeline "${lists.finishedFrom.name}", then finishFilm with timeline "update". Switch = switchTimeline "${lists.finishedFrom.name}" only.` : ''}` };
    if (!lists.canvasOpen) return { error: 'The canvas is not open — the finishing cards live there. Open the canvas (openSection muybridge), then ask again.' };
    const steps = picksFromArgs(lists, args);
    if (typeof steps === 'string') return { error: steps };
    return { lists, plan: door.plan(lists, { steps, untick: list(args.skipClipIds), skipFinished: args.redoFinished !== true }) };
}

function planWords(lists: FinishLists, plan: FinishPlan): string {
    const shots = plan.shots.filter((s) => !s.skip);
    const chain = shots[0]?.steps.map((s) => `${s.name}${s.settings.width ? ` ${s.settings.width} × ${s.settings.height}` : ''}`).join(' → ') ?? 'nothing';
    return `${shots.length} of ${plan.shots.length} shots on V1 (${chain}), ${plan.runs} paid run${plan.runs === 1 ? '' : 's'}, one at a time${planSizeNotes(plan).replace(/^ Size:/, ' — size:')}`;
}

/** G-3 (live 2026-11-24: "Engine: 2 of 2 shots on V1 (…)"): the pay card's own lines — what runs (each step + its
 *  engine's name + the real pixels it sends), then how many shots. The price line stays the card's own. Pure (tested). */
export function finishCardLines(lists: Pick<FinishLists, 'engines'>, plan: FinishPlan): { runs: string; lines: string } {
    const shots = plan.shots.filter((s) => !s.skip);
    const nameOf = (st: FinishPlan['shots'][number]['steps'][number]) =>
        lists.engines[st.kind]?.find((r) => r.manifestId === st.engine.manifestId && r.modelId === st.engine.modelId)?.name ?? st.engine.modelId;
    const runs = shots[0]?.steps.map((st) => `${st.name} on ${nameOf(st)}${st.settings.width ? ` at ${st.settings.width} × ${st.settings.height}` : ''}`).join(', then ') ?? 'nothing';
    const size = planSizeNotes(plan).trim();
    return {
        runs,
        lines: `Runs: ${runs}.${size ? ` ${size}` : ''}\nShots: ${shots.length} of ${plan.shots.length} on V1 — ${plan.runs} paid run${plan.runs === 1 ? '' : 's'}, one at a time.`,
    };
}

export const finishFilm: ADTool = {
    key: 'finishFilm',
    area: 'muybridge',
    label: 'Finish the film (every shot, one batch)',
    description:
        'Sequence → Finish the Film…: put the SAME finishing chain on EVERY video shot on V1 and run it as ONE batch, into a ' +
        'SECOND timeline "<cut name> — Finished" (a copy of the open cut: same segments, cuts, trims, transitions, text, sound). ' +
        'The cut itself is never changed. Chain, in order: decompress (Fix compression) → refine (Refine Details) → upscale → ' +
        'grade (Grade/HDR); `steps` names which are on (default: upscale only). Each step\'s engine defaults to the card\'s first ' +
        'engine that runs here; `engines` = {step: "manifestId|modelId"} from readToolEngines. upscaleSize / refineSize like ' +
        '"3840x2160" (real pixels). Shots whose card already finished a step reuse it (no new charge) unless redoFinished. ' +
        'skipClipIds = clip ids (readTimeline) to leave out. When the cut already has a Finished timeline, timeline is REQUIRED: ' +
        '"update" (reuse it) or "new". exportProRes = then export the Finished timeline as ProRes (.mov) with the Export window, ' +
        'only if every shot finished. PAID: the ask card comes first. It runs shot by shot and can take a long time; the ' +
        'result says done / failed (with reasons) / skipped, and the editor ends on the Finished timeline.',
    classification: 'costly',
    params: [
        { id: 'steps', type: 'string', description: 'Comma list of the steps that are on: decompress, refine, upscale, grade (chain order is fixed). Default: upscale.' },
        { id: 'engines', type: 'object', description: 'Optional {"upscale": "manifestId|modelId", …} — ids from readToolEngines. Default = the card\'s first engine that runs here.' },
        { id: 'upscaleSize', type: 'string', description: 'Upscale size in real pixels, e.g. "3840x2160". Default the biggest for the frame shape.' },
        { id: 'refineSize', type: 'string', description: 'Refine Details size in real pixels. Default the smallest for the frame shape.' },
        { id: 'skipClipIds', type: 'string', description: 'Comma list of clip ids (readTimeline) to leave out.' },
        { id: 'redoFinished', type: 'boolean', description: 'true = run a step again even where a card already finished it (a new charge).' },
        { id: 'timeline', type: 'enum', options: ['update', 'new'], description: 'Only when the cut already has a Finished timeline: update it or make a new one.' },
        { id: 'exportProRes', type: 'boolean', description: 'true = then export the Finished timeline as ProRes (.mov) — only when every shot finished.' },
    ],
    precheck: async (args) => {
        if (isFinishFilmRunning()) return 'A Finish the film batch is already running — wait for it (the jobs list shows it).';
        const r = await finishPlanFor(args);
        if ('error' in r) return r.error;
        if (r.lists.existing && args.timeline !== 'update' && args.timeline !== 'new') return `"${r.lists.existing.name}" already exists for this cut — ask the director: update it, or make a new one? Then call again with timeline "update" or "new".`;
        if (r.plan.runs === 0 && !r.plan.shots.some((s) => s.steps.length)) return `Nothing to finish: ${r.plan.shots.map((s) => `${s.name} — ${s.skip ?? 'no step'}`).join('; ') || 'no video clip on V1'}.`;
        return null;
    },
    ask: (args) => {
        const into = args.timeline === 'update' ? 'update this cut\'s Finished timeline' : 'a new timeline "<cut> — Finished"';
        return `Finish the film into ${into}${list(args.steps).length ? ` (${list(args.steps).join(' → ')})` : ' (Upscale)'}? Every shot on V1, one at a time — a paid batch. The cut itself is not changed.`;
    },
    run: async (args) => {
        const r = await finishPlanFor(args);
        if ('error' in r) return { ok: false, message: r.error };
        const door = getFinishFilmDoor();
        if (!door) return { ok: false, message: NOT_OPEN };
        const s = await door.run({ plan: r.plan, ...(r.lists.existing ? { timeline: args.timeline === 'new' ? 'new' : 'update' } : {}), exportProRes: args.exportProRes === true });
        if (s.refused) return { ok: false, message: s.refused };
        const tail = s.exported ? ` ${s.exported.message}` : '';
        const message = `Finished ${planWords(r.lists, r.plan)} into "${s.finishedTimelineName ?? 'the Finished timeline'}" (timeline ${s.finishedTimelineId}): ${s.words}${tail}` +
            (s.failed.length ? ' The failed shots keep their original media there and say why on the clip; their cards say why too.' : '');
        return { ok: s.ok, message, say: `${s.words}${tail}`, data: { finishedTimelineId: s.finishedTimelineId, sourceTimelineId: r.plan.sourceTimelineId, done: s.done, failed: s.failed, skipped: s.skipped, exported: s.exported } };
    },
};

/** The ask card's price: the plan's ONE total (each engine's own estimate, summed). null = a step with no honest price. */
export async function finishFilmEstimate(args: Record<string, unknown>): Promise<{ usd: number | null; engine: string; lines: string } | null> {
    const r = await finishPlanFor(args);
    if ('error' in r) return null;
    const c = finishCardLines(r.lists, r.plan);
    return { usd: r.plan.unpriced ? null : r.plan.totalUsd, engine: c.runs, lines: c.lines };
}
