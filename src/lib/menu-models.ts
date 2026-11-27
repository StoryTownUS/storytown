/* ═══════════════════════════════════════════════════════════════
   ONE model list for the menus (2026-11-06)

   House rule: the Studio Bridge manifests (registry PROVIDERS) are THE list of models.
   The research map (capability-map.data.ts, generated from ~/StoryTown/research) only
   supplies per-job NUMBERS (lengths, sizes, prices, extras) for models the manifests
   carry. The shot's Model menu, the default pick and the AD's listVideoEngines /
   setVideoEngine all read `MENU_MODELS`, built here (full merge rules in
   menu-models-builder.ts's header — see that file for the research/manifest merge logic).

   BRIDGE GRID 4b (t_a7ab5c16, 2026-11-07) — the merge logic that used to live in THIS file
   (buildMenuModels + its helpers) moved to menu-models-builder.ts, so grid.ts can import
   `buildMenuModels` WITHOUT a cycle back through this file (this file now imports `GRID` from
   grid.ts to build MENU_MODELS — grid.ts importing buildMenuModels FROM THIS FILE, while this
   file imports GRID back FROM grid.ts, is the cycle that crashed module load with
   "Cannot access 'X' before initialization": grid.ts's top-level `buildGrid(buildMenuModels(...))`
   call ran while this file's own top-level consts, e.g. `loggedProof`, were still in their TDZ.
   Splitting the builder out removes the cycle entirely). Everything menu-models-builder.ts
   exports is re-exported below so existing `from '@/lib/menu-models'` imports are unchanged.

   Left as-is (not Bridge manifest models): GPU workflows (`comfyui`), the non-manifest
   router doors (`lipsync-router:…` etc.) and audio-only entries (sound has its own list).
   ═══════════════════════════════════════════════════════════════ */
import type { ModelCapability } from './capability-map';
import { findPickModel, setMenuFacts } from './capability-map';
import { setPickModels } from './segments';
import { GRID, menuModelsFromGrid, type GridCell } from './studio-bridge/grid';
import { cellBaseFacts } from './studio-bridge/cell-facts';

export {
    CAPABILITY_TO_JOB, keyNameForField, isPictureOrVideoJob, buildMenuModels,
    NOT_WIRED_NOTE, MANIFEST_SOURCE_NOTE,
} from './menu-models-builder';
export type { ProofCheck } from './menu-models-builder';

/** THE menu list — what the shot's Model menu, the default pick and the AD all rank.
 *  BRIDGE GRID 4b: a projection of the grid, in the grid's own `sourceIndex` (today's build)
 *  order — never the grid's row/door-sorted display order. The grid (`grid.ts`) is the one list
 *  now; this is the menu's window onto it. */
export const MENU_MODELS: readonly ModelCapability[] = menuModelsFromGrid(GRID);
/** Same list under the old name, so callers switch by import path only. */
export const CAPABILITY_MAP = MENU_MODELS;
// segments.ts stays registry-free (the headless AD server loads it under plain node), so its
// `pickAllowsJob` reads this list once it is loaded — every menu door imports this module.
setPickModels(MENU_MODELS);

/* GRID-HONEST: every menu row is judged by cellTruth over ITS GRID cell's facts (proof on file,
   wired, GPU, key field, closing date) — the same facts the Models page and the AD's listModels
   read. capability-map's rankModels asks through `setMenuFacts`. Menus show no price, so the
   price half (cell-price, needs the shot router) is not loaded here. */
const CELL_OF_ROW = new Map<string, GridCell>();
for (const r of GRID) for (const c of r.cells) if (c.menuModel) CELL_OF_ROW.set(`${c.menuModel.manifestId}|${c.menuModel.modelId}`, c);
setMenuFacts((m) => {
    const cell = CELL_OF_ROW.get(`${m.manifestId}|${m.modelId}`);
    return cell ? cellBaseFacts(cell) : null;
});
/** The GRID cell a menu row stands for (undefined = not a grid row — the lock test fails on that). */
export const gridCellOfMenuRow = (m: Pick<ModelCapability, 'manifestId' | 'modelId'>): GridCell | undefined =>
    CELL_OF_ROW.get(`${m.manifestId}|${m.modelId}`);

/** THE lookup of a saved/typed pick in the menu list — `manifestId|modelId` or one of the row's old
 *  `aliases`, the card menu's `gpu:<machine>|` prefix stripped. Exact only: never a nearest name.
 *  Used by the run's loud stop (segment-provider-pick), the job picker (muybridge-handle) and the AD. */
export function findMenuModel(pick: string | undefined): ModelCapability | undefined {
    return findPickModel(MENU_MODELS, pick);
}
