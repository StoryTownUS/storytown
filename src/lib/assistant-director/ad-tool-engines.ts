/* ═══════════════════════════════════════════════════════════════
   Assistant Director — a tool's engine list (TOOLS-G3)
   Owner rule (grid honesty): the tool's picker and the AD give the SAME
   answer from the SAME function. Every list here IS studio-bridge
   `toolEngines(job, ctx, opts)` — the function the Recast pills and the Matte
   card call — in its own order, with its own usable / proven / greyed state.
   Nothing is copied: this file only (1) turns the director's words ("recast",
   "matte", "restyle a clip", "text-to-video") into the job + ability the
   picker asks for, and (2) lays the answer out with THE Bridge price
   (cell-price `cellPrice`, the Models page's number; for a shot, the same
   door's price at the shot's size × the shot's length).

   PICKER_TOOLS names the exact `toolEngines(...)` call each picker makes; the
   lock (src/__tests__/ad-tool-engines.test.ts) reads the picker's own source
   and fails if the two drift.

   Statically imports the grid + registry: load it with `await import(...)`
   from a tool's run (ad-model-tools.ts) so the AD bundle (and the headless
   MCP graph) stays light.
   ═══════════════════════════════════════════════════════════════ */

import { GRID, gridCellByMenuId, type GridCell, type GridJob } from '@/lib/studio-bridge/grid';
import { shotRunDoor, allowedLengths, nearestLength, snappedLengthWords } from '@/lib/studio-bridge/reference-images';
import { toolEngines } from '@/lib/studio-bridge/tool-engines';
import { cellPrice, normSize, priceThroughBridge, EXAMPLE_SECONDS } from '@/lib/studio-bridge/cell-price';
import { isGpuCell } from '@/lib/studio-bridge/cell-facts';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { pixelSize } from '@/lib/studio-bridge/pixel-table';
import { KEY_TOOLTIP, type CellStatus, type TruthContext } from '@/lib/studio-bridge/cell-truth';
import type { Capability, CapabilityCategory } from '@/lib/studio-bridge/types';
import { JOB_MEDIUM, type Job } from '@/lib/capability-map';
// TOOLS-H5: THE output formats the tool cards show (ad-muybridge-tools `jobEngines` reads the same door).
import { outputPlan } from '@/components/vpb/tool-output';
import { offeredForRestyle } from '@/components/vpb/ltx/video-cell';
import { doorTruth, doorPriceWords, jobWords, shortPrice, statusWord, GPU_PRICE, NO_PRICE, hasNoCanvasCard, noCardYetWords, SHOT_JOBS } from './ad-model-catalog';

/** One engine list a picker shows: the job (+ ability) it asks toolEngines for. */
export interface EngineQuery {
    /** The director's name for the list ("Recast", "text to video"). */
    label: string;
    job: GridJob;
    ability?: Capability;
    /** The picker puts an "Auto" choice before the engines (the app picks the best usable one). */
    auto?: boolean;
    /** Set when this is a canvas tool's picker (not just a job). */
    tool?: string;
    /** TOOLS-H5: the medium the tool's CLIP card narrows to (`toolEngines(job, ctx, {medium})`) —
     *  applied only when a shot is given. Only where the clip card itself narrows (Grade): a blanket
     *  `medium:'video'` would drop real clip engines (LTX Upscale 2x, Topaz, every lip-sync engine…)
     *  because their cells declare no 'video'-category ability. */
    clipMedium?: CapabilityCategory;
}

/** A canvas tool WITH an engine picker — and the exact toolEngines call its picker makes
 *  (the lock checks the picker's source file for this call). */
export interface PickerTool extends EngineQuery { tool: string; words: string[]; pickerFile: string; note?: string }

export const PICKER_TOOLS: readonly PickerTool[] = [
    {
        tool: 'recast', label: 'Recast', job: 'video-to-video', ability: 'performance-transfer', auto: true,
        pickerFile: 'src/components/vpb/PerfReimagineBody.tsx',
        words: ['recast', 'performance transfer', 'performance reimagine', 'performance reimagination', 'motion transfer', 'reimagine', 'replace the actor'],
    },
    {
        tool: 'matte', label: 'Matte', job: 'video-matte',
        pickerFile: 'src/components/vpb/MuybridgeMatteNode.tsx',
        words: ['matte', 'alpha', 'alpha gen', 'video matte', 'matte a clip', 'clip background removal', 'remove background from a clip'],
        // H-RUN-5: the Matte CARD takes clips only — a picture's no-background engines are another list, never hidden.
        note: 'The Matte card takes CLIPS. A PICTURE with no background is the picture editor\'s Cut out — its engines are the "remove background" list (ask for "remove background" to see both).',
    },
];

/** A tool the director names by its card's word, backed by ONE grid job (TOOLS-H1).
 *  Whether it has engines is NEVER written here: `resolveToolJob` asks the GRID. A job with ≥1 cell
 *  → its engine list (the same `{ label, job }` the finishing cards read via toolEngines); a job with
 *  0 cells → "no engine in the app yet". `job` may name a job the grid does not carry yet
 *  (e.g. 'relight-video') — that is exactly the "no engine yet" case. */
export interface NamedJobTool { tool: string; label: string; words: string[]; job: string; clipMedium?: CapabilityCategory }

export const NAMED_JOB_TOOLS: readonly NamedJobTool[] = [
    { tool: 'refine', label: 'Refine', job: 'refine', words: ['refine', 'refine details', 'refine detail'] },
    { tool: 'decompress', label: 'Decompress', job: 'decompress', words: ['decompress', 'decompression'] },
    { tool: 'clean-plate', label: 'Clean plate', job: 'clean-plate', words: ['clean plate', 'cleanplate', 'remove an object', 'remove object'] },
    // TOOLS-H5: the Grade card (MuybridgeGradeNode.tsx) asks toolEngines(GRADE_CARD.job, ctx, {medium:'video'}) —
    // fal Color Correction is pictures-only. The lock test reads the card's source for that call.
    { tool: 'grade', label: 'Grade', job: 'grade', words: ['grade', 'color grade', 'colour grade'], clipMedium: 'video' },
    // Relight for PICTURES lives in the image-edit list; for clips the grid has no job yet.
    { tool: 'relight', label: 'Relight (clips)', job: 'relight-video', words: ['relight', 'relight a clip'] },
];

/** Merge is the one tool with no engine BY DESIGN (no AI at all) — not a grid question. */
const MERGE_TOOL = { tool: 'merge', label: 'Merge', words: ['merge', 'composite', 'comp', 'merge clips'],
    reason: 'Merge has no engine to pick: it puts the clips together in this browser itself — no AI model, nothing to pay. ' +
        'Its own controls (Mode, Opacity, Edge soften, Edge grow, Position, Scale) are set with makeToolCard\'s settings.' };

const noEngineYet = (label: string) => `${label} has no engine in the app yet — nothing can run it today.`;

/** Tools the director may name that have NO engine to pick — said plainly, never guessed.
 *  DERIVED: Merge + every named tool whose grid job has 0 cells today (the test locks it). */
export const NO_ENGINE_TOOLS: readonly { tool: string; label: string; words: string[]; reason: string }[] = [
    MERGE_TOOL,
    ...NAMED_JOB_TOOLS.filter((t) => !(gridJobs() as string[]).includes(t.job))
        .map((t) => ({ tool: t.tool, label: t.label, words: t.words, reason: noEngineYet(t.label) })),
];

/** Plain words that mean MORE than one list (a picture tool and a clip tool) → both lists. */
const MULTI_WORDS: Record<string, GridJob[]> = {
    'upscale': ['upscale-video', 'upscale-image'],
    'sharpen': ['upscale-video', 'upscale-image'],
    'background removal': ['remove-background', 'video-matte'],
    'remove background': ['remove-background', 'video-matte'],
    'remove the background': ['remove-background', 'video-matte'],
    'no background': ['remove-background', 'video-matte'],
    'transparent background': ['remove-background', 'video-matte'],
};
/** Plain words for one job, beyond the catalog's own job words. */
const EXTRA_JOB_WORDS: Record<string, GridJob> = {
    'restyle': 'video-to-video', 'restyle clip': 'video-to-video', 'video to video': 'video-to-video',
    'upscale video': 'upscale-video', 'upscale a clip': 'upscale-video', 'upscale clip': 'upscale-video',
    'upscale image': 'upscale-image', 'upscale picture': 'upscale-image', 'upscale a picture': 'upscale-image',
    'lip sync': 'lipsync', 'lipsync': 'lipsync', 'remove bg': 'remove-background', 'cut out': 'remove-background', 'no background picture': 'remove-background',
    'sfx': 'text-to-sfx', 'sound effect': 'text-to-sfx', 'tts': 'text-to-speech', 'speech': 'text-to-speech',
    'image to video': 'image-to-video', 'text to image': 'text-to-image', 'edit a picture': 'image-edit', 'image edit': 'image-edit',
};

/** Every job at least one GRID cell carries, in GRID order (the jobs a list can be asked for). */
export function gridJobs(): GridJob[] {
    return [...new Set(GRID.flatMap((r) => r.cells.flatMap((c) => c.jobs)))];
}

/** "The Recast picker" → "recast"; "Text-To-Video" → "text to video". */
export function normWords(s: string): string {
    return s.toLowerCase().replace(/[‘’']s\b/g, '').replace(/[-_/]+/g, ' ').replace(/[^\p{L}\p{N}&+ ]+/gu, ' ')
        .replace(/\s+/g, ' ').trim()
        .replace(/^(the|a|an) /, '').replace(/ (tool|picker|card|engines?|models?|list)$/g, '').replace(/ (tool|picker|card)$/g, '').trim();
}

export type ResolvedTool =
    | { kind: 'engines'; queries: EngineQuery[] }
    | { kind: 'no-engine'; label: string; reason: string }
    | { kind: 'unknown'; message: string };

/** The loud refusal: names every tool and job the AD CAN list (never a silent guess). */
export function unknownToolMessage(word: string): string {
    const jobs = gridJobs().map((j) => `${j} (${jobWords(j)})`).join(', ');
    return `"${word}" is not a tool or job the app knows. Tools with an engine picker: ${PICKER_TOOLS.map((t) => t.label).join(', ')}. ` +
        `Tools with no engine to pick: ${NO_ENGINE_TOOLS.map((t) => t.label).join(', ')}. Jobs: ${jobs}.`;
}

/** The director's word for a tool or job → the exact list(s) its picker shows. */
export function resolveToolJob(word: string): ResolvedTool {
    const w = normWords(word);
    if (!w) return { kind: 'unknown', message: unknownToolMessage(word) };
    // H-RUN-5 (live 2026-11-10): "the Matte (no background) tool" got only the clip list — the picture engines
    // (Bria RMBG, BiRefNet …) were missing. Any ask that says "background" and isn't a clip-only phrase = BOTH lists.
    if (/\bbackground\b/.test(w) && !MULTI_WORDS[w] && !EXTRA_JOB_WORDS[w] && !PICKER_TOOLS.some((t) => t.words.includes(w))) {
        const jobs = gridJobs();
        return { kind: 'engines', queries: MULTI_WORDS['no background'].filter((j) => jobs.includes(j)).map((job) => ({ label: jobWords(job), job })) };
    }
    for (const t of PICKER_TOOLS) if (t.tool === w || t.words.includes(w) || normWords(t.label) === w) return { kind: 'engines', queries: [t] };
    if (MERGE_TOOL.tool === w || MERGE_TOOL.words.includes(w)) return { kind: 'no-engine', label: MERGE_TOOL.label, reason: MERGE_TOOL.reason };
    const jobs = gridJobs();
    // A named tool: the GRID decides — cells → the engine list, none → "no engine yet" (TOOLS-H1).
    for (const t of NAMED_JOB_TOOLS) {
        if (t.tool !== w && !t.words.includes(w) && normWords(t.label) !== w) continue;
        return (jobs as string[]).includes(t.job)
            ? { kind: 'engines', queries: [{ label: t.label, job: t.job as GridJob, ...(t.clipMedium ? { clipMedium: t.clipMedium } : {}) }] }
            : { kind: 'no-engine', label: t.label, reason: noEngineYet(t.label) };
    }
    const one = (job: GridJob): EngineQuery => ({ label: jobWords(job), job });
    // A job's own id ("remove-background") always means exactly that one list.
    const exact = jobs.find((j) => j === word.trim().toLowerCase());
    if (exact) return { kind: 'engines', queries: [one(exact)] };
    if (MULTI_WORDS[w]) return { kind: 'engines', queries: MULTI_WORDS[w].filter((j) => jobs.includes(j)).map(one) };
    const byId = jobs.find((j) => normWords(j) === w || normWords(jobWords(j)) === w);
    if (byId) return { kind: 'engines', queries: [one(byId)] };
    const extra = EXTRA_JOB_WORDS[w];
    if (extra && jobs.includes(extra)) return { kind: 'engines', queries: [one(extra)] };
    return { kind: 'unknown', message: unknownToolMessage(word) };
}

/* ─── The rows: toolEngines, untouched in order and state, plus THE Bridge price ─── */

/** What the price of one shot needs: its real length and size (from the timeline).
 *  `width`/`height` = the shot's REAL pixels (its own engine's pixel-table size) when known;
 *  `resolution` is only the label setting ("720p") — never printed as the size (owner rule). */
export interface ShotFacts { name: string; durationSec?: number; resolution?: string; aspect?: string; width?: number; height?: number;
    /** Story Bible entries the shot's words name — reference pictures can move the run to another door (shotRunDoor). */
    refNames?: string[] }

/** A picture job (JOB_MEDIUM 'image') — never a list for a clip (TOOLS-H5). */
export const isPictureJob = (job: string): boolean => JOB_MEDIUM[job as Job] === 'image';

/** The shot's size for the header: real pixels, else "exact size shown after the first take" — never the "720p" label
 *  (TOOLS-AD4 owner law; it used to print "480p, exact size shown after the first take"). */
export function shotSizeWords(shot: ShotFacts): string | undefined {
    if (shot.width && shot.height) return `${shot.width}×${shot.height}`;
    return shot.resolution ? 'exact size shown after the first take' : undefined;
}

export interface EngineRow {
    /** The id the picker writes (`manifestId|modelId`, = GridCell.menuId). */
    id: string;
    name: string;
    door: string;
    gpu: boolean;
    /** From toolEngines' own truth — the picker's pill state. */
    status: CellStatus;
    usable: boolean;
    proven: boolean;
    state: string;
    reason: string;
    closesOn?: string;
    /** THE Bridge price words (the Models page's), e.g. "$0.09/s at 1280×720". */
    price: string;
    /** For a shot: "about $0.45 for this 5 s shot at 1280×720" (or why there is no number). */
    shotPrice?: string;
    /** The shot price in dollars (null = no honest number). */
    shotUsd?: number | null;
    /** TOOLS-H5: the engine's offered OUTPUT formats ("MP4 H.264/ProRes 4444/…"), from `outputPlan` —
     *  the same door the tool cards' Output section reads. '' = maker default only. */
    outputs: string;
    /** H-RUN-104b: on a restyle list, a cell changeClip (restyle / reimagine) refuses — said on its line. */
    notRestyle?: true;
}

const usd = (v: number) => `$${v < 0.1 ? v.toFixed(3).replace(/0$/, '') : v.toFixed(2)}`;

/** This engine's price for THIS shot: the same door's Bridge price at the shot's size, per second × its length. */
export function shotPriceOf(cell: GridCell, job: GridJob, shot: ShotFacts): { words: string; usdValue: number | null } {
    if (isGpuCell(cell)) return { words: `${GPU_PRICE} for this shot, not free`, usdValue: null };
    // The door that will REALLY run (reference pictures may go through the model's Reference door) and
    // the length it really makes — the same answer the runner and the AD's spend gate use.
    const door = shotRunDoor(cell.door.manifestId, cell.doorModelId, job, shot.refNames ?? []);
    const refCell = door.viaRefDoor ? gridCellByMenuId(`${door.manifestId}|${door.modelId}`) : undefined;
    if (refCell) cell = refCell;
    const manifestId = cell.door.manifestId, modelId = cell.doorModelId;
    const base = cellPrice(cell, job);
    // A made-from-words/pictures shot runs at a length the door offers; a clip job's length follows its source.
    // LENGTH LOCK (2026-11-13): the nearest length this engine makes (the shot is set to it on picking the engine).
    const lengths = SHOT_JOBS.has(job) ? allowedLengths(manifestId, cell.menuModel?.jobs.find((j) => j.job === job)) : [];
    const len = shot.durationSec && shot.durationSec > 0 ? nearestLength(lengths, shot.durationSec) : undefined;
    // "made at 6 s, not 5 s — the shortest LTX 2.5 Fast makes (…)" ('' when it makes what is asked)
    const paid = len ? snappedLengthWords(door.name, lengths, shot.durationSec!) : '';
    const note = paid ? ` (${paid.replace(/\.$/, '')})` : '';
    if (base.priceUnit !== 's') {
        return base.price == null ? { words: NO_PRICE, usdValue: null } : { words: `${usd(base.price)} a ${base.priceUnit}`, usdValue: base.price };
    }
    if (!len) return { words: `this shot has no length yet — ${base.price == null ? NO_PRICE : `${usd(base.price)}/s`}`, usdValue: null };
    const size = shot.resolution ? normSize(shot.resolution) : undefined;
    const atShot = size ? priceThroughBridge(getProviderById(manifestId), modelId, job, size) : null;
    const px = (s: string | null | undefined) => (s ? pixelSize(manifestId, modelId, s, shot.aspect ?? '16:9') : null);
    if (atShot != null) {
        const total = +(atShot / EXAMPLE_SECONDS * len).toFixed(2);
        const p = px(size);
        return { words: `about ${usd(total)} for this ${len} s shot${refCell ? ` (through ${door.name}, where the reference pictures go)` : ''} at ${p ? `${p.w}×${p.h}` : 'its size (exact size shown after the first take)'}${note}`, usdValue: total };
    }
    if (base.price == null) return { words: NO_PRICE, usdValue: null };
    const total = +(base.price * len).toFixed(2);
    const p = px(base.size);
    const at = p ? `${p.w}×${p.h}` : 'its smallest size';
    return { words: `about ${usd(total)} for ${len} s at ${at}${size ? ` (no price at this shot's size on this engine)` : ''}${note}`, usdValue: total };
}

/** THE picker's list for one query: toolEngines(job, ctx, {ability}) — same order, same state — with prices. */
export function engineRows(q: EngineQuery, ctx: TruthContext, shot?: ShotFacts): EngineRow[] {
    // TOOLS-H5: for a clip, the clip card's own narrowing (Grade: {medium:'video'}); no shot = unchanged.
    const opts = { ...(q.ability ? { ability: q.ability } : {}), ...(shot && q.clipMedium ? { medium: q.clipMedium } : {}) };
    // H-RUN-104b (live: "LTX-2 19B" offered as a restyle engine): a plain restyle list (video-to-video, no ability —
    // Recast passes one) keeps the picker's rows (TOOLS-G3 lock) but marks each cell changeClip's videoCell would refuse.
    const restyle = q.job === 'video-to-video' && !q.ability;
    return toolEngines(q.job, ctx, Object.keys(opts).length ? opts : undefined).map((e) => {
        const gpu = isGpuCell(e.cell);
        const [manifestId, modelId = ''] = e.cell.menuId.split('|');
        const notRestyle = restyle && !gpu && !offeredForRestyle({ model: { manifestId, modelId } });
        const row: EngineRow = {
            id: e.cell.menuId, name: e.name, door: gpu ? 'your GPU' : e.doorName, gpu,
            status: e.truth.status, usable: e.truth.usable, proven: e.truth.proven, state: e.truth.label, reason: e.truth.reason,
            ...(e.truth.closesOn ? { closesOn: e.truth.closesOn } : {}),
            price: doorPriceWords(e.cell, q.job, doorTruth(e.cell, q.job, ctx)),
            outputs: outputPlan({ manifestId: e.manifestId, modelId: e.modelId, name: e.name }).formats.filter((p) => p.offered).map((p) => p.short).join('/'),
            ...(notRestyle ? { notRestyle: true } : {}),
        };
        if (shot) {
            const sp = shotPriceOf(e.cell, q.job, shot);
            row.shotPrice = sp.words;
            row.shotUsd = sp.usdValue;
        }
        return row;
    });
}

function rowLine(r: EngineRow, i: number, outputs: boolean, cardless = false): string {
    const state = statusWord({ status: r.status, state: r.state, closesOn: r.closesOn });
    // Greyed = the picker's disabled pill. Key / GPU reasons in a few words (the keys footer says where keys live);
    // any other reason is the picker's own tooltip sentence. TOOLS-AD1: no canvas card = nothing runs it, key or not.
    const run = r.usable ? (cardless ? 'ready, but no card to run it yet' : 'can run here')
        : r.status === 'needs-key' ? `greyed out (no ${r.door} key in this browser)`
            : r.status === 'needs-gpu' ? 'greyed out' // the state word already says "GPU not connected" (said once, gpu-test-holes)
                : `greyed out — ${r.reason}`;
    return `  ${i + 1}. ${r.name} · ${r.door} · ${r.shotPrice ?? shortPrice(r.price)} · ${state} · ${run}${outputs || r.outputs ? ` · outputs: ${r.outputs || 'maker default only'}` : ''}${r.notRestyle ? ' · NOT a restyle engine — changeClip (restyle / reimagine) refuses it' : ''}`;
}

/** One list as text, in the picker's order. */
export function engineListText(q: EngineQuery, rows: readonly EngineRow[], shot?: ShotFacts): string {
    const head = q.tool
        ? `${q.label.toUpperCase()} — the ${q.label} picker's engines, in its order (${rows.length})`
        : `${q.label.toUpperCase()} — every engine for ${q.label}, best first (${rows.length})`;
    const size = shot ? shotSizeWords(shot) : undefined;
    const facts = shot ? [shot.durationSec ? `${shot.durationSec} s` : '', size ?? ''].filter(Boolean).join(', ') : '';
    const lines = [head + (shot ? ` · priced for ${shot.name}${facts ? ` (${facts})` : ''}` : '')];
    // TOOLS-AD1: engines in the grid but no tool card on the canvas (clean plate, colorize, HDR) — say
    // exactly that, never "no engine" and never "can run here".
    const cardless = rows.length > 0 && hasNoCanvasCard(q.job);
    if (cardless) lines.push(`  ${noCardYetWords(q.label)}`);
    if (q.auto) lines.push('  Auto — the picker\'s first choice: the app picks the best engine you can use');
    const note = PICKER_TOOLS.find((t) => t.tool === q.tool)?.note;
    if (note) lines.push(`  ${note}`);
    if (!rows.length) lines.push('  no engine yet — nothing in the app can do this today');
    // TOOLS-H5: output formats per row when ANY engine in the list offers a choice; a list where none
    // does says it ONCE (44 × "maker default only" would fold the AD's note on the big video lists).
    // UPRES (2026-12-08): a big list where only a FEW engines offer a format (Seedance 2.5 mp4/mov in 47 video engines)
    // words those few and says the rest ONCE — per-row "maker default only" × 40 folded the AD's note.
    const offering = rows.filter((r) => r.outputs).length;
    const perRow = offering > 0 && offering * 2 >= rows.length;
    rows.forEach((r, i) => lines.push(rowLine(r, i, perRow, cardless)));
    if (rows.length && !offering) lines.push('  (outputs: maker default only — no engine here offers a choice of file format)');
    else if (rows.length && !perRow) lines.push('  (an engine with no "outputs" word: maker default only)');
    if (rows.some((r) => r.gpu)) lines.push(`  (your GPU engines cost ${GPU_PRICE}, not free; they run only while your GPU is connected)`);
    if (rows.some((r) => r.status === 'needs-key')) lines.push(`  (${KEY_TOOLTIP})`);
    lines.push(cardless
        ? `${rows.length} engines — none can run yet (no card on the canvas), ${rows.filter((r) => r.proven).length} proven.`
        : `${rows.length} engines — ${rows.filter((r) => r.usable).length} can run in this browser now, ${rows.filter((r) => r.proven).length} proven.`);
    return lines.join('\n');
}

/** The whole answer for the director's word (+ an optional shot): text + the rows per list. */
export function toolEnginesText(word: string, ctx: TruthContext, opts: { shot?: ShotFacts; maker?: string } = {}):
    { ok: true; text: string; lists: { query: EngineQuery; rows: EngineRow[] }[] } | { ok: false; text: string } {
    const r = resolveToolJob(word);
    if (r.kind === 'unknown') return { ok: false, text: r.message };
    if (r.kind === 'no-engine') return { ok: true, text: r.reason, lists: [] };
    const want = opts.maker?.trim().toLowerCase();
    // TOOLS-H5: a shot is a clip — a picture list (upscale-image, remove-background, image-edit…) is never its list.
    const queries = opts.shot ? r.queries.filter((q) => !isPictureJob(q.job)) : r.queries;
    if (!queries.length) {
        return { ok: false, text: `${r.queries.map((q) => q.label).join(' / ')} works on pictures, not clips — ${opts.shot!.name} is a clip. Ask without shotId for the picture list, or name the clip tool.` };
    }
    const lists = queries.map((query) => {
        let rows = engineRows(query, ctx, opts.shot);
        if (want) rows = rows.filter((x) => `${x.name} ${x.door} ${x.id}`.toLowerCase().includes(want));
        return { query, rows };
    });
    return { ok: true, text: lists.map((l) => engineListText(l.query, l.rows, opts.shot)).join('\n\n'), lists };
}
