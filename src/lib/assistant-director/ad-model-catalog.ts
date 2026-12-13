/* ═══════════════════════════════════════════════════════════════
   Assistant Director — the model catalog (GRID 4e, GRID-HONEST)
   Owner rule: the AD knows EVERY model in the app, not just video engines.
   This file reads the Bridge GRID (studio-bridge/grid.ts) directly — no copy
   of the list, no AD-only data — and words it for the AD:

     Seedance 2.0 — text to video, picture to video, first & last frame
       · fal.ai: $0.30/s at 1280×720 — proven — key in this browser
       · OpenRouter: $0.25/s at 1280×720 — not tested yet · add your OpenRouter key to use — no key in this browser

   GRID-HONEST (owner 2026-11-07, "what we see on the grid is what we have in the app"):
   every door's state, price and "can it run" come from studio-bridge/cell-truth
   `cellTruth(cellFacts(cell, job), ctx)` — the SAME rule the Models page, the menus
   and the run gate use. No key / GPU / closing / price logic lives here any more;
   this file only lays the answers out for the AD. ctx = THIS browser's keys + the
   live GPU answer (studio-bridge/browser-truth).

   Statically imports the grid + registry: load it with `await import(...)`
   from a tool's run (ad-model-tools.ts) so the AD bundle stays light.
   ═══════════════════════════════════════════════════════════════ */

import { gpuToolsLine, gpuToolsCount } from '@/lib/clip-tools';
import { GRID, type GridCell, type GridJob, type GridRow } from '@/lib/studio-bridge/grid';
import { cellFacts, cellPrice } from '@/lib/studio-bridge/cell-price';
import { isGpuCell } from '@/lib/studio-bridge/cell-facts';
import {
    cellTruth, doorHeaderWord, GPU_CONNECTED, GPU_NOT_CONNECTED, DFR_NOT_READY, GPU_PRICE_LABEL, GPU_GROUP, NO_PRICE_LABEL,
    type CellStatus, type CellTruth, type TruthContext,
} from '@/lib/studio-bridge/cell-truth';
import { makerOf, compareMakers } from '@/lib/studio-bridge/model-maker';
import { pixelSize, SIZE_NOT_MEASURED } from '@/lib/studio-bridge/pixel-table';
import { outputOptionsFor, outputOptionsWords } from '@/lib/studio-bridge/output-options';
import { videoReferencePlan } from '@/lib/studio-bridge/reference-images';
import { JOB_MEDIUM, type Job } from '@/lib/capability-map';
// TOOLS-AD1: which jobs have a tool CARD on the canvas — read from the card tables themselves (pure modules).
import { FINISHING_CARDS, FINISHING_KINDS } from '@/components/vpb/finishing-cards';
import { GRADE_CARD } from '@/components/vpb/grade-card';

export { GPU_CONNECTED, GPU_NOT_CONNECTED };
/** The GPU door's price: the machine's time — NEVER "free" (cell-truth's one word). */
export const GPU_PRICE = GPU_PRICE_LABEL;
export const NO_PRICE = NO_PRICE_LABEL;

/** What the director asks about. upscale and lipsync are their own shelves (owner's words). */
export type CatalogMedium = 'picture' | 'video' | 'sound' | 'upscale' | 'lipsync';
export const CATALOG_MEDIA: readonly CatalogMedium[] = ['video', 'picture', 'sound', 'upscale', 'lipsync'];

const UPSCALE_JOBS = new Set(['upscale-image', 'upscale-video', 'hdr']);

/** The shelf one job sits on. */
export function jobShelf(job: string): CatalogMedium {
    if (job === 'lipsync') return 'lipsync';
    if (UPSCALE_JOBS.has(job)) return 'upscale';
    const m = JOB_MEDIUM[job as Job];
    return m === 'image' ? 'picture' : m === 'audio' ? 'sound' : 'video';
}

/** Plain film words for a job (never the wire id). */
const JOB_WORDS: Record<string, string> = {
    'text-to-video': 'text to video', 'image-to-video': 'picture to video', 'first-last-frame': 'first & last frame',
    'keyframes': 'keyframes', 'audio-to-video': 'sound to video', 'video-to-video': 'restyle a clip', 'extend': 'extend a shot',
    'retake': 'redo part of a shot', 'reframe': 'reframe', 'upscale-video': 'sharpen a clip', 'video-to-audio': 'sound for a clip',
    'lipsync': 'lip-sync', 'hdr': 'HDR', 'text-to-image': 'text to picture', 'image-edit': 'change a picture',
    'upscale-image': 'sharpen a picture', 'remove-background': 'remove background', 'text-to-speech': 'voice',
    'text-to-music': 'music', 'text-to-sfx': 'sound effects', 'audio-to-audio': 'change a sound',
};
export const jobWords = (j: string): string => JOB_WORDS[j] ?? j.replace(/-/g, ' ');

/** A door that runs on the director's own (or rented) GPU machine — ComfyUI — not an API key. */
export const isGpuDoor = isGpuCell;

/** THE answer for one door of one model on one job: cellTruth over the cell's Bridge facts. */
export function doorTruth(cell: GridCell, job: string, ctx: TruthContext): CellTruth {
    return cellTruth(cellFacts(cell, job as GridJob), ctx);
}

/** The price words: cell-truth's priceLabel (THE Bridge price), plus the real pixels it was priced at. */
export function doorPriceWords(cell: GridCell, job: string, t: CellTruth): string {
    if (t.priceLabel === NO_PRICE || t.priceLabel === GPU_PRICE) return t.priceLabel;
    const p = cellPrice(cell, job as GridJob);
    if (!p.size || p.priceListed) return t.priceLabel;
    // Real pixels only (pixel-table, the ONE size list) — the same words as the Models page, never "480p".
    const px = pixelSize(cell.door.manifestId, cell.doorModelId, p.size, '16:9');
    return px ? `${t.priceLabel} at ${px.w}×${px.h}` : `${t.priceLabel} at the smallest size (${SIZE_NOT_MEASURED})`;
}

/* ─── The list ─── */

export interface CatalogFilter {
    medium?: CatalogMedium;
    job?: string;
    /** Maker or model words: matches the row's maker, any of its doors, or its name (case-blind). */
    maker?: string;
}

export interface CatalogDoor {
    door: string; menuId: string;
    /** The door's model id (the exact id the run sends) and manifest. */
    manifestId: string; modelId: string;
    /** The job this door was judged for on this shelf. */
    job: string;
    price: string;
    /** cellTruth's short words for the cell ("proven", "proven · add your fal key to use", "GPU not connected" …). */
    state: string;
    status: CellStatus;
    /** "key in this browser" / "no key in this browser" / "GPU connected" / "GPU not connected". */
    key: string;
    /** Runs on the director's GPU machine (ComfyUI), not an API key — always its own group. */
    gpu: boolean;
    /** AISDK-2: 'aisdk' when this door sends through the Vercel AI SDK sender right now, else
     *  'native' — read straight off the GridCell's own `sender` fact. */
    sender: 'aisdk' | 'native';
    /** cellTruth usable: this browser can run it now. */
    open: boolean;
    closesOn?: string;
    /** Video shot doors only: will reference pictures go along — `videoReferencePlan`, the SAME answer the
     *  shot card's box and routeVideo use (never a hand list). Absent on other jobs. */
    refs?: { takes: boolean; max: number; jobs: string[] };
}
export interface CatalogModel { rowId: string; name: string; maker: string; medium: CatalogMedium; jobs: string[]; older: boolean; doors: CatalogDoor[] }

/** "Seedance 2.0 Fast" → family "seedance fast", version [2,0]. No version → its own family. */
function family(name: string): { fam: string; ver: number[] | null } {
    const m = name.match(/\bv?(\d+(?:\.\d+)*)\b/i);
    if (!m) return { fam: name.toLowerCase(), ver: null };
    return { fam: name.replace(m[0], ' ').replace(/\s+/g, ' ').trim().toLowerCase(), ver: m[1].split('.').map(Number) };
}
function cmpVer(a: number[], b: number[]): number {
    for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (d) return d; }
    return 0;
}

/** The video shot jobs reference pictures can ride on (videoReferencePlan's own capabilities). */
export const SHOT_JOBS: ReadonlySet<string> = new Set(['text-to-video', 'image-to-video', 'keyframed', 'keyframed-start-end']);
/** Across ALL the door's shot jobs (a door can take them on image-to-video but not text-to-video). */
function refsOf(manifestId: string, modelId: string, cellJobs: readonly string[]): { takes: boolean; max: number; jobs: string[] } {
    const plans = cellJobs.filter((j) => SHOT_JOBS.has(j)).map((j) => ({ j, p: videoReferencePlan(manifestId, modelId, j, []) })).filter((x) => x.p.takes);
    return { takes: plans.length > 0, max: plans.length ? Math.max(...plans.map((x) => x.p.max)) : 0, jobs: plans.map((x) => x.j) };
}
/** "takes reference pictures on image to video (up to 4)" / "no reference pictures" — DETAIL lines only. */
export function refsWords(r: NonNullable<CatalogDoor['refs']>): string {
    if (!r.takes) return 'no reference pictures';
    return `takes reference pictures on ${r.jobs.map(jobWords).join(', ')}${Number.isFinite(r.max) ? ` (up to ${r.max})` : ''}`;
}

/** Every grid row on each shelf it has jobs on (once per shelf), each door judged by cellTruth. Pure over its inputs. */
export function catalogModels(grid: readonly GridRow[], ctx: TruthContext, filter: CatalogFilter = {}): CatalogModel[] {
    const want = filter.maker?.trim().toLowerCase();
    const out: CatalogModel[] = [];
    for (const row of grid) {
        const maker = makerOf(row.name, row.maker);
        if (want && ![row.maker, maker, row.name, ...row.cells.map((c) => c.door.doorName)].some((s) => s.toLowerCase().includes(want))) continue;
        for (const medium of CATALOG_MEDIA) {
            if (filter.medium && filter.medium !== medium) continue;
            const jobs = [...new Set(row.cells.flatMap((c) => c.jobs).filter((j) => jobShelf(j) === medium))];
            if (!jobs.length) continue;
            if (filter.job && !(jobs as string[]).includes(filter.job)) continue;
            const doors: CatalogDoor[] = [];
            for (const cell of row.cells) {
                const cellJobs: string[] = cell.jobs.filter((j) => jobShelf(j) === medium);
                if (!cellJobs.length) continue;
                const job = filter.job && cellJobs.includes(filter.job) ? filter.job : cellJobs[0];
                const t = doorTruth(cell, job, ctx);
                const gpu = isGpuCell(cell);
                doors.push({
                    door: gpu ? 'your GPU' : cell.door.doorName, menuId: cell.menuId, manifestId: cell.door.manifestId, modelId: cell.doorModelId, job,
                    price: doorPriceWords(cell, job, t), state: t.label, status: t.status,
                    key: doorHeaderWord(gpu, cellFacts(cell, job as GridJob).keyField, ctx), gpu, open: t.usable,
                    sender: cell.sender,
                    ...(t.closesOn ? { closesOn: t.closesOn } : {}),
                    ...(cellJobs.some((j) => SHOT_JOBS.has(j)) ? { refs: refsOf(cell.door.manifestId, cell.doorModelId, cellJobs) } : {}),
                });
            }
            out.push({ rowId: row.rowId, name: row.name, maker, medium, jobs, older: false, doors });
        }
    }
    // Older versions: same maker + same name without its version number, on the same shelf → all but the newest.
    const groups = new Map<string, CatalogModel[]>();
    for (const m of out) {
        const f = family(m.name);
        if (!f.ver) continue;
        const k = `${m.medium}|${m.maker}|${f.fam}`;
        groups.set(k, [...(groups.get(k) ?? []), m]);
    }
    for (const g of groups.values()) {
        if (g.length < 2) continue;
        const newest = g.reduce((a, b) => (cmpVer(family(b.name).ver!, family(a.name).ver!) > 0 ? b : a));
        for (const m of g) if (m !== newest) m.older = true;
    }
    return out;
}

const SHELF_TITLE: Record<CatalogMedium, string> = { video: 'VIDEO', picture: 'PICTURES', sound: 'SOUND', upscale: 'UPSCALE', lipsync: 'LIP-SYNC' };

/** The GPU group's heading — said ONCE per shelf: connection now + price, never "free". */
export function gpuHeading(gpuReachable: boolean): string {
    return `${GPU_GROUP.toUpperCase()} — ${gpuReachable ? GPU_CONNECTED : GPU_NOT_CONNECTED} · price: ${GPU_PRICE}, not free`;
}

/** A model's doors on one side of the API / GPU line (the owner never merges the two). */
const apiDoors = (m: CatalogModel) => m.doors.filter((d) => !d.gpu);
const gpuDoors = (m: CatalogModel) => m.doors.filter((d) => d.gpu);
/** Makers in the Models page's order (ByteDance, Google, Kling, MiniMax, Runway, LTX, BFL …). */
const makersOf = (shelf: readonly CatalogModel[]) => [...new Set(shelf.map((m) => m.maker))].sort(compareMakers);

/* ── DETAIL (a maker or model was named): every job, each door's full price, state and key. ── */

/** GRID-OUT: a door's maker-documented output/deliverable words, read ONLY from the door's
 *  own (manifestId, modelId) ModelSpec.outputOptions (output-options.ts) — never hand-listed
 *  here. '' when the maker's docs haven't been checked for this door yet — omitted from the
 *  line entirely (never a noisy "not documented yet" on every untouched door). */
function doorOutputWords(d: CatalogDoor): string {
    const o = outputOptionsFor(d.manifestId, d.modelId);
    return o ? outputOptionsWords(o) : '';
}

function modelLine(m: CatalogModel, doors: readonly CatalogDoor[]): string {
    const lines = doors.map((d) => {
        const out = doorOutputWords(d);
        const sender = d.sender === 'aisdk' ? ' — sender: AI SDK' : '';
        const refs = d.refs ? ` — ${refsWords(d.refs)}` : '';
        return `    · ${d.door}: ${d.price} — ${d.state}${refs} — ${d.key}${sender}${out ? `\n      ${out}` : ''}`;
    }).join('\n');
    return `  ${m.name} — ${m.jobs.map(jobWords).join(', ')}\n${lines}`;
}

function detailText(models: readonly CatalogModel[], ctx: TruthContext): string {
    const parts: string[] = [];
    for (const medium of CATALOG_MEDIA) {
        const shelf = models.filter((m) => m.medium === medium);
        if (!shelf.length) continue;
        const lines: string[] = [`${SHELF_TITLE[medium]} (${shelf.length})`];
        const api = shelf.filter((m) => apiDoors(m).length);
        for (const maker of makersOf(api)) {
            const mine = api.filter((m) => m.maker === maker);
            const older = mine.filter((m) => m.older);
            lines.push(` ${maker}`);
            for (const m of mine.filter((x) => !x.older)) lines.push(modelLine(m, apiDoors(m)));
            if (older.length) lines.push(`  older:\n${older.map((m) => modelLine(m, apiDoors(m))).join('\n')}`);
        }
        const gpu = shelf.filter((m) => gpuDoors(m).length);
        if (gpu.length) {
            lines.push(` ${gpuHeading(ctx.gpuReachable)}`);
            for (const m of gpu) lines.push(modelLine(m, gpuDoors(m)));
        }
        parts.push(lines.join('\n'));
    }
    return parts.join('\n\n');
}

/* ── COMPACT (a shelf or a job was asked for): one short line per model. ── */

/** The door's price in few characters, from its own price label (never a new number):
 *  "$0.17/s at 1280×704" → "$0.17/s" · "no price yet" → "no price" · GPU → "GPU time". */
export function shortPrice(words: string): string {
    if (words === GPU_PRICE) return 'GPU time';
    if (words.startsWith(NO_PRICE)) return 'no price';
    return words.replace(/ at (\d+×\d+|the smallest size \(.*\))$/, '');
}

/** ONE status word per door, from cellTruth's status (+ its closing date). */
export function statusWord(d: Pick<CatalogDoor, 'status' | 'closesOn' | 'state'>): string {
    const base: Record<CellStatus, string> = {
        proven: 'proven', 'not-tested': 'untested', 'not-connected': 'unconnected', closed: 'closed',
        'needs-key': d.state.startsWith('proven') ? 'proven, needs key' : 'needs key',
        // DFR: the GPU answers but its Fidelity door doesn't — never say "GPU not connected" for that.
        'needs-gpu': d.state.includes(DFR_NOT_READY) ? DFR_NOT_READY : d.state.startsWith('proven') ? 'proven, GPU not connected' : 'GPU not connected',
    };
    const closing = d.closesOn && d.status !== 'closed' ? `, closes ${d.closesOn}` : '';
    return `${base[d.status]}${closing}`;
}

const compactDoor = (d: CatalogDoor, keyedDoors: ReadonlySet<string>) => {
    const word = compactStatus(d, keyedDoors);
    return `${d.door} ${shortPrice(d.price)}${word ? ` ${word}` : ''}`;
};

/** The compact door's status, with the words the shelf's LEGEND line already says left out (t_70c88719): no word =
 *  not tested yet; a door named under "no key in this browser" on the keys line needs its key (said once there).
 *  "needs key" stays on the door when its door NAME has a key here but this door still lacks one. */
export function compactStatus(d: Pick<CatalogDoor, 'status' | 'closesOn' | 'state' | 'door'>, keyedDoors: ReadonlySet<string>): string {
    const proven = d.state.startsWith('proven');
    const base: Record<CellStatus, string> = {
        proven: 'proven', 'not-tested': '', 'not-connected': 'unconnected', closed: 'closed',
        'needs-key': [proven ? 'proven' : '', keyedDoors.has(d.door) ? 'needs key' : ''].filter(Boolean).join(', '),
        'needs-gpu': proven ? 'proven, GPU not connected' : 'GPU not connected',
    };
    const closing = d.closesOn && d.status !== 'closed' ? `closes ${d.closesOn}` : '';
    return [base[d.status], closing].filter(Boolean).join(', ');
}

/** Said ONCE per compact shelf, so no door line repeats it. */
export const COMPACT_LEGEND = 'Each door: its price, then "proven" if a real run proved it (else untested); ' +
    'a door under "no key in this browser" needs its key first.';

/** Finishing jobs (work on a clip or picture that already exists), in the order their compact lines are said.
 *  t_70c88719: every new finishing engine used to add its own compact line, so the video shelf crossed the fold
 *  limit as engines landed. On a mixed shelf they now share ONE line per job; detail stays on request (maker). */
export const FINISHING_JOBS: readonly string[] = [
    'upscale-video', 'refine', 'decompress', 'clean-plate', 'video-matte', 'remove-background', 'grade', 'hdr', 'colorize',
];
const FINISHING = new Set(FINISHING_JOBS);
/** Jobs whose engines share ONE compact shelf line: the finishing jobs + Recast (restyle a clip that exists; it runs
 *  from the clip menu, so it is NOT a canvas-card job: hasNoCanvasCard stays on FINISHING). Marey's two transfers
 *  pushed the video shelf over its fold room (2026-11-29). */
export const SHELF_FOLD_JOBS: readonly string[] = [...FINISHING_JOBS, 'video-to-video'];
const SHELF_FOLD = new Set(SHELF_FOLD_JOBS);

/** TOOLS-AD1: the Matte card's job (`MuybridgeMatteNode` asks `toolEngines('video-matte', ctx)`; the
 *  TOOLS-G3 lock reads that source for PICKER_TOOLS' matte entry, and ad-tools-ad1.test pins this to it). */
export const MATTE_CARD_JOB = 'video-matte';
/** TOOLS-AD1: every job a TOOL CARD on the Muybridge canvas runs — derived from the card tables
 *  (Matte + Grade + `FINISHING_CARDS`), never a hand list. A new card kind shows up here by itself. */
export function canvasCardJobs(): string[] {
    return [MATTE_CARD_JOB, GRADE_CARD.job, ...FINISHING_KINDS.map((k) => FINISHING_CARDS[k].job)];
}
/** TOOLS-AD1 (owner: "Clean plate has engines, but there's no card for it yet"): a CLIP finishing job
 *  the grid carries engines for but no canvas card runs (today clean plate, colorize, HDR). Engines exist,
 *  so "no engine" would be a lie; a card does not, so "can run now" would be one too. */
export function hasNoCanvasCard(job: string): boolean {
    return FINISHING.has(job) && JOB_MEDIUM[job as Job] === 'video' && !canvasCardJobs().includes(job);
}
/** The plain sentence for such a job. */
export function noCardYetWords(label: string): string {
    const l = label.charAt(0).toUpperCase() + label.slice(1);
    return `${l} has engines, but there's no card for it on the canvas yet — nothing in the app can run it today ` +
        `(not the director's buttons, not me). The engines below are what the grid holds for it.`;
}
/** A model whose every job on this shelf is a finishing job (a main generator keeps its own line). */
export const isFinishingOnly = (m: Pick<CatalogModel, 'jobs'>): boolean => m.jobs.length > 0 && m.jobs.every((j) => SHELF_FOLD.has(j));
/** The shelves whose finishing engines fold into job lines. Upscale IS a finishing shelf: each model keeps its line. */
const FOLDS_FINISHING: ReadonlySet<CatalogMedium> = new Set(['video', 'picture']);

/** ONE line per finishing job: "  refine: 3 engines (1 can run now) — SeedVR2, LTX Detailer, …" (the header says once: ask for details). */
function finishingLines(models: readonly CatalogModel[]): string[] {
    const lines: string[] = [];
    for (const job of SHELF_FOLD_JOBS) {
        const mine = models.filter((m) => m.jobs.includes(job));
        if (!mine.length) continue;
        // TOOLS-AD1: a job with no canvas card can't run, whatever its engines' keys say.
        const cardless = hasNoCanvasCard(job);
        const open = cardless ? 0 : mine.filter((m) => apiDoors(m).some((d) => d.open)).length;
        lines.push(`  ${jobWords(job)}: ${mine.length} engine${mine.length === 1 ? '' : 's'}${open ? ` (${open} can run now)` : ''} — ` +
            `${mine.map((m) => m.name).join(', ')}${cardless ? ' (no card on the canvas yet)' : ''}`);
    }
    return lines;
}

/** The keys line: every API door on this shelf, ONCE, with whether a key for it is in this browser. */
function keysLine(doors: readonly CatalogDoor[]): string {
    const byDoor = new Map<string, string>();
    for (const d of doors) if (!byDoor.has(d.door) || d.key !== byDoor.get(d.door)) byDoor.set(d.door, byDoor.get(d.door) === 'key in this browser' ? 'key in this browser' : d.key);
    const held = [...byDoor].filter(([, k]) => k === 'key in this browser').map(([d]) => d).sort((a, b) => a.localeCompare(b));
    const shut = [...byDoor].filter(([, k]) => k !== 'key in this browser').map(([d]) => d).sort((a, b) => a.localeCompare(b));
    return `Keys (they stay in each browser — Settings → Keys): ${[held.length ? `key in this browser: ${held.join(', ')}` : '', shut.length ? `no key in this browser: ${shut.join(', ')}` : ''].filter(Boolean).join(' · ')}`;
}

function compactText(models: readonly CatalogModel[], ctx: TruthContext, filter: CatalogFilter = {}): string {
    const parts: string[] = [];
    for (const medium of CATALOG_MEDIA) {
        const shelf = models.filter((m) => m.medium === medium);
        if (!shelf.length) continue;
        const api = shelf.filter((m) => apiDoors(m).length);
        const gpu = shelf.filter((m) => gpuDoors(m).length);
        // A job asked by name keeps every engine on its own line (that IS the list asked for).
        const folded = FOLDS_FINISHING.has(medium) && !filter.job ? api.filter(isFinishingOnly) : [];
        const own = api.filter((m) => !folded.includes(m));
        const lines: string[] = [`${SHELF_TITLE[medium]} — ${shelf.length} models (${api.length} by API key, ${gpu.length} on your GPU)`];
        if (api.length) lines.push(keysLine(api.flatMap(apiDoors)), COMPACT_LEGEND);
        const keyed = new Set(api.flatMap(apiDoors).filter((d) => d.key === 'key in this browser').map((d) => d.door));
        for (const maker of makersOf(own)) {
            const mine = own.filter((m) => m.maker === maker);
            lines.push(` ${maker}`);
            for (const m of [...mine.filter((x) => !x.older), ...mine.filter((x) => x.older)]) {
                lines.push(`  ${m.older ? '(older) ' : ''}${m.name} — ${apiDoors(m).map((d) => compactDoor(d, keyed)).join(' · ')}`);
            }
        }
        if (folded.length) {
            lines.push(' Finishing engines, one line per job (ask a name for price and state)');
            lines.push(...finishingLines(folded));
        }
        if (gpu.length) {
            // GPU down: every row says what the heading says — "same" keeps the shelf under its fold limit (DFR row, 2026-11-12).
            const words = gpu.map((m) => statusWord(gpuDoors(m)[0]));
            const allDown = !ctx.gpuReachable && words.length > 1 && words.every((w) => w === GPU_NOT_CONNECTED);
            lines.push(` ${gpuHeading(ctx.gpuReachable)}`);
            // no word = untested (COMPACT_LEGEND says so) — keeps the every-key shelf under its fold limit (LTX-LATEST, 2026-12-10).
            gpu.forEach((m, i) => lines.push(allDown ? `  ${m.name} — same` : words[i] === 'untested' ? `  ${m.name}` : `  ${m.name} — ${words[i]}`));
        }
        if (medium === 'video') lines.push(` ${gpuToolsCount()}`); // LTX-6: the GPU clip tools, from the ONE table (names: short list, listGpuTools)
        const doors = shelf.flatMap((m) => m.doors);
        const count = (s: CellStatus) => doors.filter((d) => d.status === s).length;
        const proven = doors.filter((d) => d.state.startsWith('proven')).length;
        const closing = doors.filter((d) => d.closesOn && d.status !== 'closed').length;
        lines.push(`Totals: ${shelf.length} models, ${doors.length} doors — ${proven} proven, ${count('not-tested')} untested, ` +
            `${count('not-connected')} unconnected${count('closed') ? `, ${count('closed')} closed` : ''}${closing ? `, ${closing} closing` : ''}; ` +
            `${doors.filter((d) => d.open).length} can run in this browser now`);
        parts.push(lines.join('\n'));
    }
    return parts.join('\n\n');
}

/* ── SHORT (no filter): names only, GPU apart, then which doors can run here. ── */

function shortText(models: readonly CatalogModel[], ctx: TruthContext): string {
    const parts: string[] = [];
    const name = (m: CatalogModel) => (m.doors.every((d) => d.status === 'not-connected') ? `${m.name} (not connected yet)`
        : m.doors.every((d) => d.status === 'closed') ? `${m.name} (closed)` : m.name);
    for (const medium of CATALOG_MEDIA) {
        const shelf = models.filter((m) => m.medium === medium);
        if (!shelf.length) continue;
        const lines: string[] = [`${SHELF_TITLE[medium]} (${shelf.length})`];
        const api = shelf.filter((m) => apiDoors(m).length);
        for (const maker of makersOf(api)) {
            const mine = api.filter((m) => m.maker === maker);
            const older = mine.filter((m) => m.older);
            lines.push(` ${maker}: ${mine.filter((m) => !m.older).map(name).join(', ')}${older.length ? `; older: ${older.map(name).join(', ')}` : ''}`);
        }
        const gpu = shelf.filter((m) => gpuDoors(m).length);
        if (gpu.length) lines.push(` On your GPU: ${gpu.map((m) => m.name).join(', ')}`);
        if (medium === 'video') lines.push(` ${gpuToolsLine()}`);
        parts.push(lines.join('\n'));
    }
    if (models.length) {
        const doors = models.flatMap((m) => m.doors).filter((d) => !d.gpu);
        const held = [...new Set(doors.filter((d) => d.key === 'key in this browser').map((d) => d.door))].sort();
        const shut = [...new Set(doors.filter((d) => d.key !== 'key in this browser').map((d) => d.door))].filter((d) => !held.includes(d)).sort();
        const hasGpu = models.some((m) => gpuDoors(m).length);
        parts.push(`Key in this browser: ${held.join(', ') || 'none yet'}. No key in this browser: ${shut.join(', ') || 'none'}. (Keys stay in each browser — Settings → Keys.)` +
            (hasGpu ? `\nYour GPU: ${ctx.gpuReachable ? GPU_CONNECTED : GPU_NOT_CONNECTED}; it costs ${GPU_PRICE}, not free.` : '') +
            '\nFor each door\'s price and state, ask again with a medium or a job; for every detail of one model, with a maker.');
    }
    return parts.join('\n\n');
}

/** The short default list stays under this (one small studio note; a filtered list is whole, never cut). */
export const CATALOG_FIT = 5_600;

/**
 * The catalog as text, three depths:
 *  - no filter = SHORT: each maker's model names (older ones under "older"), the GPU apart, which doors have keys here;
 *  - a medium or job = COMPACT: one line per model (each door: price + one status word), a keys line, the GPU
 *    group apart, a totals line — small enough that the AD's history never folds it (ad-loop `foldLimitFor`);
 *  - a maker = DETAIL: every job, each door's full price (size), state and key.
 * Never cut: the message rides the studio note whole (ad-loop caps `data`, not `message`).
 */
export function catalogText(models: readonly CatalogModel[], filter: CatalogFilter, ctx: TruthContext): string {
    if (filter.maker) return detailText(models, ctx);
    if (filter.medium || filter.job) return compactText(models, ctx, filter);
    return shortText(models, ctx);
}

/** The one read the tool makes: THE grid, this browser's truth context, the filter. */
export function listModelsText(ctx: TruthContext, filter: CatalogFilter = {}): { text: string; models: CatalogModel[] } {
    const models = catalogModels(GRID, ctx, filter);
    return { text: catalogText(models, filter, ctx), models };
}
