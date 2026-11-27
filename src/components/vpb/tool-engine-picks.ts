/* ═══════════════════════════════════════════════════════════════
   tool-engine-picks — TOOLS-M2 (owner, 2026-11-08): the ONE pure helper that turns a
   `ToolDef.gridJob` into an Engine row's pill list — generalised out of
   PerfReimagineBody.tsx's `recastPills` (Recast's own picker) so Restyle, Extend Video and
   picture Upscale (the other hand-typed-engine tool cards, TOOLS-GRID.md) can share it
   instead of each growing its own copy.

   `toolEnginePicks(job, ctx, savedId, opts)`:
     - Always leads with an 'auto' pick (the tool's own default routing).
     - One pick per `toolEngines(job, ctx, opts)` cell — the grid's own name/door/price/
       truth, never re-typed.
     - A saved id (`${manifestId}|${modelId}`) that matches NO current cell is kept as its
       OWN extra pick, selected, `usable:false`, reason \"not available any more — pick
       another\" — the project's pick is NEVER silently swapped to Auto or to a different
       engine (owner rule, TOOLS-M2 card body).
   Pure: no React, no store — same shape as `toolEngines` itself. ───────────────────────── */
import { toolEngines, type ToolEngine, type ToolEnginesOptions } from '@/lib/studio-bridge/tool-engines';
import type { GridJob } from '@/lib/studio-bridge/grid';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';

export interface ToolEnginePick {
    /** 'auto', or the canonical `manifestId|modelId` this pick writes to the tool's `engine` param. */
    id: string;
    label: string;
    usable: boolean;
    reason?: string;
    selected: boolean;
    /** The GRID cell's own price (null = no price published) — never invented. */
    price: number | null;
    doorName?: string;
}

export function canonicalEngineId(e: Pick<ToolEngine, 'manifestId' | 'modelId'>): string {
    return `${e.manifestId}|${e.modelId}`;
}

/** Every `toolEngines(job, ctx, opts)` cell as a pick, Auto first, the saved id selecting its
 *  matching pick (or surviving as its own \"not available any more\" pick when no cell matches). */
export function toolEnginePicks(
    job: GridJob,
    ctx: TruthContext,
    savedId: string | undefined,
    opts?: ToolEnginesOptions,
): ToolEnginePick[] {
    const engines = toolEngines(job, ctx, opts);
    const targetId = !savedId || savedId === 'auto' ? 'auto' : savedId;

    const picks: ToolEnginePick[] = [
        { id: 'auto', label: 'Auto', usable: true, selected: targetId === 'auto', price: null },
    ];

    let matched = targetId === 'auto';
    for (const engine of engines) {
        const id = canonicalEngineId(engine);
        const selected = id === targetId;
        if (selected) matched = true;
        const sameNameCount = engines.filter(e => e.name === engine.name).length;
        picks.push({
            id,
            // GRAYED-MENUS lock: a cell these keys can't reach stays listed, grayed, with what unlocks it.
            label: `${sameNameCount > 1 ? `${engine.name} (${engine.doorName})` : engine.name}${engine.truth.usable ? '' : ` — ${engine.truth.unlock ?? engine.truth.label}`}`,
            usable: engine.truth.usable,
            reason: engine.truth.reason,
            selected,
            price: engine.cell.price,
            doorName: engine.doorName,
        });
    }

    if (!matched && targetId !== 'auto') {
        picks.push({
            id: targetId,
            label: 'not available any more — pick another',
            usable: false,
            reason: 'not available any more — pick another',
            selected: true,
            price: null,
        });
    }

    return picks;
}

/** The raw grid engines for `job` (same cells `toolEnginePicks` pills from) — for callers
 *  (tests, dispatch) that need the live `ToolEngine` (manifestId/modelId/cell), not pills. */
export function toolEnginesForJob(job: GridJob, ctx: TruthContext, opts?: ToolEnginesOptions): ToolEngine[] {
    return toolEngines(job, ctx, opts);
}

/** TOOLS-M2 fix 1 (Axon review): an Engine pick's id is the canonical
 *  `${manifestId}|${modelId}` from `canonicalEngineId`. Handlers used to take only
 *  `.split('|')[0]` (the door) and throw the modelId away — when a door carries several
 *  models the door's OWN default model ran, silently swapping the model the user picked.
 *  This is the ONE place that splits it; both halves must travel to the bridge/router.
 *  '' / 'auto' (no pick, or Auto) → {} (let the router/bridge choose). */
export function splitEnginePick(id: string | undefined): { manifestId?: string; modelId?: string } {
    if (!id || id === 'auto') return {};
    const [manifestId, modelId] = id.split('|');
    return { manifestId: manifestId || undefined, modelId: modelId || undefined };
}
