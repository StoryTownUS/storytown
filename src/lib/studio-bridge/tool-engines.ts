/* ═══════════════════════════════════════════════════════════════
   tool-engines — TOOLS-G1 (owner, 2026-11-07): "every tool's engine list comes
   from the grid — never a hand-kept list."

   ONE function, `toolEngines(job, ctx)`: every GRID cell whose `jobs` includes
   `job`, each given its real `cellTruth` (usable/proven/not-tested/…), sorted
   usable-first, proven-first, not-tested last. A Muybridge tool picker (Recast's
   ENGINE_LABELS, Angles/Coverage, etc.) reads THIS instead of declaring its own
   engine ids — see TOOLS-GRID.md for the inventory of which tool reads what today.

   Pure + client-safe (same shape as cellTruth itself): no fetch, no routing. The
   caller supplies `ctx` the same way the Models page / run gate already do
   (browser-truth.ts's `browserTruthContext()` client-side, or a server TruthContext).
   ═══════════════════════════════════════════════════════════════ */
import { GRID, type GridCell, type GridJob } from './grid';
import { cellBaseFacts, hasProof } from './cell-facts';
import { cellTruth, type CellTruth, type TruthContext } from './cell-truth';
import type { Capability, CapabilityCategory } from './types';
import { CAPABILITY_CATEGORY } from './types';
import { getProviderById } from './registry';
import { cardCannotRun } from './finishing-tool';

export interface ToolEngine {
    /** The GRID row's official model name (door suffixes stripped). */
    name: string;
    manifestId: string;
    modelId: string;
    doorName: string;
    /** The exact GRID cell this engine came from — never invented, so a caller can
     *  cross-check `gridCellsFor`/`runGate` against the SAME cell. */
    cell: GridCell;
    truth: CellTruth;
}

/** TOOLS-G2a (owner, 2026-11-07): narrows `toolEngines` beyond `job` to cells whose model
 *  really declares a specific `ability` (`GridCell.abilities`, the model's OWN maker-docs
 *  `ModelSpec.capabilities`). A job like `video-to-video` carries models that CAN'T all do
 *  the same thing — e.g. Runway Aleph 2.0 (plain restyle) vs Luma Ray 3.2 (performance
 *  transfer) — so a tool whose pills mean one specific ability (Recast → 'performance-transfer')
 *  must filter on this, not just the job.
 *  TOOLS-C3 review fix (2026-11-07): `medium` narrows a MIXED-media job (today: 'grade' — fal
 *  Color Correction is pictures-only, LTX HDR/Aleph/Modify/Kling Edit are video-only, same Job)
 *  to cells whose OWN declared `abilities` include at least one ability of that
 *  `CapabilityCategory` — a clip-only tool (the Grade card) passes `{medium:'video'}` so a
 *  pictures-only engine (fal Color Correction) never shows up for it. A cell with no declared
 *  `abilities` never matches a medium filter (same "undeclared = no narrowing" rule as `ability`). */
export interface ToolEnginesOptions {
    ability?: Capability;
    medium?: CapabilityCategory;
}

/** The owner's first choice per job (by door), ahead of "proven" — usable still comes first, so a door
 *  this browser can't run never jumps the queue. Matte (owner 2026-11-27): LTX Alpha Gen on fal → LTX
 *  Alpha Gen on the LTX key → Bria → VEED. Lock: ltx-alpha-gen-lock.test.ts. */
export const JOB_FIRST_CHOICE: Partial<Record<GridJob, string[]>> = {
    'video-matte': ['fal-ltx-alpha-gen', 'ltx-direct-alpha-gen', 'fal-bria-video-matte', 'fal-veed-video-matte'],
};

/** Every GRID cell offering `job`, each with its real cellTruth, sorted:
 *  usable first, then proven (even if locked here), then not-tested. Ties keep
 *  GRID's own row/door order. A job nothing in GRID carries yet → []  (the tool
 *  picker/caller marks "no engine yet" rather than inventing one — see TOOLS-GRID.md).
 *  `opts.ability` (TOOLS-G2a) additionally requires the cell's OWN `abilities` to include
 *  it — a cell with no declared `abilities` (job came from the door's wide list) never
 *  matches an ability filter, so a tool can never silently gain an engine it can't really do.
 *  `opts.medium` (TOOLS-C3 review fix) additionally requires at least one of the cell's OWN
 *  `abilities` to carry that `CapabilityCategory` — same "undeclared never matches" rule. */
export function toolEngines(job: GridJob, ctx: TruthContext, opts?: ToolEnginesOptions): ToolEngine[] {
    const out: ToolEngine[] = [];
    for (const row of GRID) {
        for (const cell of row.cells) {
            if (!cell.jobs.includes(job)) continue;
            // `opts.ability` keeps the strict TOOLS-G2a rule: a cell with no declared `abilities`
            // never matches (undeclared = no narrowing, so a tool can never silently gain an
            // engine it can't really do — e.g. Recast's performance-transfer filter).
            if (opts?.ability && !cell.abilities?.includes(opts.ability)) continue;
            // `opts.medium` (TOOLS-C3 review fix) differs: it exists to EXCLUDE a wrong-medium
            // engine (fal Color Correction, pictures-only) from a mixed-media job, not to narrow
            // within one medium — so when the model hasn't narrowed its abilities at all (single-
            // capability doors like LTX HDR/Topaz, `cell.abilities` undefined), fall back to the
            // door's own wide `capabilities` rather than failing every medium filter outright.
            if (opts?.medium) {
                const abilities = cell.abilities ?? getProviderById(cell.door.manifestId)?.capabilities ?? [];
                if (!abilities.some(a => CAPABILITY_CATEGORY[a] === opts.medium)) continue;
            }
            let truth = cellTruth(cellBaseFacts(cell), ctx);
            // A closed model (the maker retired it, e.g. fal's Video Upscaler 410 on 2026-12-08) is never offered — the
            // same rule as rankModels (capability-map.ts). The Models page still shows it, closed, with the maker's words.
            if (truth.status === 'closed') continue;
            // rehearsal 3 G5: the list and the run agree — a cell the card's run refuses is never "Ready".
            const cant = truth.usable ? cardCannotRun(job, cell) : null;
            if (cant) truth = { ...truth, usable: false, status: 'not-connected', label: 'not connected yet', reason: cant, unlock: 'not connected in StoryTown yet' };
            out.push({ name: row.name, manifestId: cell.door.manifestId, modelId: cell.doorModelId, doorName: cell.door.doorName, cell, truth });
        }
    }
    const first = JOB_FIRST_CHOICE[job] ?? [];
    const rank = (e: ToolEngine) => { const i = first.indexOf(e.manifestId); return i < 0 ? first.length : i; };
    out.sort((a, b) => {
        if (a.truth.usable !== b.truth.usable) return a.truth.usable ? -1 : 1;
        if (rank(a) !== rank(b)) return rank(a) - rank(b);
        if (a.truth.proven !== b.truth.proven) return a.truth.proven ? -1 : 1;
        return 0;
    });
    return out;
}

/** True iff `job` has at least one GRID cell (regardless of whether it's usable here) —
 *  the exact test TOOLS-GRID.md's "mismatch" column and the lock test both ask. */
export function jobHasGridCell(job: GridJob): boolean {
    return GRID.some((row) => row.cells.some((c) => c.jobs.includes(job)));
}

// `hasProof` import kept alive for callers that want it alongside toolEngines (same
// pattern as cell-facts.ts itself) — re-exported so a tool picker needn't import both.
export { hasProof };

/* ─── GRAYED-MENUS lock (owner 2026-11-11): "every model visible, unreachable ones grayed out" ───
   THE one helper every engine menu reads: every GRID cell for the job, never hidden. A cell this
   browser can't run is `disabled` with the words that unlock it ("add a fal.ai key", "add a Runway
   key", "connect your GPU"). No price on any entry (NO-PRICES lock). */
export interface EngineMenuEntry {
    /** The cell id `manifestId|modelId` — what a menu sends. */
    id: string;
    /** "Kling 4.0 Flash · fal.ai" (+ " — add a Runway key" when disabled). */
    label: string;
    disabled: boolean;
    /** What unlocks it; absent when it can run here. */
    unlock?: string;
    engine: ToolEngine;
}

export function engineMenuEntry(e: ToolEngine): EngineMenuEntry {
    const disabled = !e.truth.usable;
    const unlock = disabled ? (e.truth.unlock ?? e.truth.label) : undefined;
    return {
        id: `${e.manifestId}|${e.modelId}`,
        label: `${e.name} · ${e.doorName}${unlock ? ` — ${unlock}` : ''}`,
        disabled, ...(unlock ? { unlock } : {}), engine: e,
    };
}

/** Every model for `job` from the grid: reachable ones first, the rest grayed with their unlock line. */
export function engineMenu(job: GridJob, ctx: TruthContext, opts?: ToolEnginesOptions): EngineMenuEntry[] {
    return toolEngines(job, ctx, opts).map(engineMenuEntry);
}
