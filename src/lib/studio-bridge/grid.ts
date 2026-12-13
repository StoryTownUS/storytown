/* ═══════════════════════════════════════════════════════════════
   BRIDGE GRID — step 4a: the grid's data shape + an adapter over today's manifests.

   Vision (owner-approved, ~/StoryTown/handoffs/bridge-grid-plan-2026-11-07.md): the Studio
   Bridge IS a grid. Rows = models (the maker's official name, settings written ONCE). Columns
   = doors (the maker's own key, fal, OpenRouter, Runway, Higgsfield...). A cell = that door's
   model id, its price, an "except" list (settings that door does not pass on — filled by a
   later card) and proven/wired for THAT model on THAT door.

   THIS CARD ONLY BUILDS THE SHAPE + PROVES IT EQUALS TODAY'S LIST. Nothing the user sees
   changes: `buildGrid(MENU_MODELS, PROVIDERS)` is a pure read of what MENU_MODELS/PROVIDERS
   already say — no new data, no flipped flags, no menu/AD/route wired to it yet (later cards).

   Import fence (enforced by a test reading this file's own text): NO import from
   '@/lib/studio-bridge' (the index barrel) — only './types', './registry', './proofs',
   './pixel-table' and '../menu-models-builder' (the BUILDER `buildMenuModels`, never
   `../menu-models`'s MENU_MODELS value) and '../capability-map'/'../capability-map.data'
   (types + research data), so client code can use this file without pulling in the whole
   bridge surface.

   BRIDGE GRID 4b (t_a7ab5c16, 2026-11-07) — SOURCE FLIP: the grid is no longer a copy of
   MENU_MODELS. GRID is built straight from `buildMenuModels(RESEARCH_MAP, PROVIDERS)` — the
   SAME call menu-models.ts used to make and export as MENU_MODELS. Now menu-models.ts instead
   derives `MENU_MODELS = menuModelsFromGrid(GRID)` (below) — the grid IS the one list, the menu
   is a window onto it. `buildMenuModels` itself lives in menu-models-builder.ts (split out of
   menu-models.ts in this same card) specifically so grid.ts can import it with NO cycle back
   through menu-models.ts, which imports GRID from here. grid.ts must NEVER import from
   '../menu-models' (that file imports GRID from here — importing it back would restore the
   cycle that crashed module load with a TDZ error the first time this was tried).

   Row-name normaliser: there is no exported "strip the door suffix" helper to reuse — the
   closest prior art (`normName` in menu-models.ts, `VIDEO_SAME_MODEL_DOORS` in video-router.ts)
   either isn't exported or matches by hardcoded id pairs, not by name. `rowNameFromModel` below
   is the ONE copy for the grid; don't write a second one in a later bridge-grid card — import
   this one.

   BRIDGE GRID 4c review fix (t_784b9eab, 2026-11-07) — fold in the same-model doors: GRID now
   also carries the cross-door routing table (`VIDEO_SAME_MODEL_DOORS`, moved to the node-free
   './same-model-doors' so grid.ts can import it directly) as extra `routedOnly: true` CELLS —
   see `foldInSameModelDoors` below for the full rule. The import fence gains exactly this one
   module (plain data, no node/router/index-barrel deps of its own).
   ═══════════════════════════════════════════════════════════════ */
import type { ProviderManifest, Capability, GuideFramesSpec } from './types';
import { PROVIDERS } from './registry';
import { buildMenuModels, CAPABILITY_TO_JOB, loggedProof } from '../menu-models-builder';
import type { ModelCapability } from '../capability-map';
import { CAPABILITY_MAP as RESEARCH_MAP } from '../capability-map.data';
import { VIDEO_SAME_MODEL_DOORS } from './same-model-doors';
import { takeFitFlag } from './pixel-table';

// Structural type for one menu entry — imported from capability-map.ts (the type's real home),
// never from menu-models.ts's MENU_MODELS value (that import is the cycle this flip breaks).
type MenuModel = ModelCapability;
type MenuJobSpec = MenuModel['jobs'][number];
export type GridJob = MenuJobSpec['job'];

// ─── Shape ───

/** A door a model can be dispatched through: a registered manifest (or, for a non-manifest
 *  menu entry — GPU workflows, router-only doors — the menu row's own provider/key fields). */
export interface GridDoor {
    manifestId: string;
    /** The maker's own org name for grouping (manifest `organization`, e.g. 'fal.ai'), or the
     *  menu row's `provider` label when there is no live manifest for this entry. */
    doorName: string;
    /** The key that unlocks this door (manifest `auth.clientField`, e.g. 'falKey'), or the
     *  menu row's `keyNeeded` name when there is no live manifest. */
    keyField: string;
}

/** One door's offering of one model: the exact id that door sends on the wire, its jobs,
 *  price and proof/wiring state, straight from MENU_MODELS + the manifest — nothing invented. */
export interface GridCell {
    door: GridDoor;
    /** The ModelSpec id (or MENU_MODELS modelId, for a non-manifest entry) this door sends. */
    doorModelId: string;
    /** The exact `manifestId|modelId` id MENU_MODELS uses today — aliases are kept on
     *  MENU_MODELS itself (menu-models.ts), not duplicated here. */
    menuId: string;
    jobs: GridJob[];
    /** TOOLS-G2a (owner, 2026-11-07): the exact model's OWN `ModelSpec.capabilities` (maker-docs
     *  abilities), when the manifest states them — NEVER derived/guessed. A tool that needs a
     *  FINER grain than `jobs` (e.g. `video-to-video` carries both performance-transfer AND
     *  plain restyle models) passes `{ ability }` to `toolEngines()`, which filters on this field.
     *  Undefined when the model has no own `capabilities` override (jobs came from the door's
     *  wide capability list instead) — such a cell never matches an ability filter. */
    abilities?: Capability[];
    /** AISDK-2 (owner 2026-11-08): 'aisdk' when the manifest's `aisdkSenderModelIds()` names
     *  THIS cell's `doorModelId` right now, else 'native' (the default — this manifest's own
     *  fetch requestTransformer). Read live off the manifest, never cached — see
     *  `ProviderManifest.aisdkSenderModelIds` doc. Owner-visible in /observability Models and
     *  AD listModels so "what actually sends this" is never guessed. */
    sender: 'aisdk' | 'native';
    /** TOOLS-G2a review fix (t_fc8b10e3, 2026-11-07): copied straight from the model's own
     *  `ModelSpec.wireOwner` when set — this cell's model is sent by ANOTHER module (e.g.
     *  'perf-transfer-router'), not this door's own requestTransformer/asyncLifecycle. Readers
     *  (the Bridge executor, the Models tab) must never treat it as a normal manifest-wired cell:
     *  `executeManifest` refuses to send it (see routing.ts), and `proven` here is already gated to
     *  an EXACT MODEL_PROOFS row (menu-models-builder.ts) — never the door-wide wireVerified proof. */
    wireOwner?: string;
    /** S25: copied from `ModelSpec.i2vShapeFromImage` — image-to-video makes the first frame's shape (no aspect input). */
    i2vShapeFromImage?: boolean;
    /** The manifest ModelSpec's `costPerUnit`, or null when no manifest model carries a price
     *  for this cell — NEVER invented. */
    price: number | null;
    /** Settings this door does not pass on. Always empty today — a later card fills it. */
    except: string[];
    proven: boolean;
    wired: boolean;
    /** TAKE SHAPE FIT (owner GO 2026-12-10): set on every video-to-video cell (the Change it engines) — its native size
     *  can differ from the source shot and the take is fitted on landing (lib/take-fit). Words + seen sizes = pixel-table
     *  `takeFitFlag`. The Models page shows it. */
    fitsToShot?: string;
    /** From the manifest's `retiringAt`/`retiringNote` (maker-announced future retirement). */
    retiringAt?: string;
    retiringNote?: string;
    /** This cell's position in the menu list `buildGrid` was given — the ONLY thing that lets
     *  `menuModelsFromGrid` hand MENU_MODELS back in TODAY's order (row/door-sorted grid order
     *  is NOT that order). Internal to the grid↔menu round-trip; not meant for display. -1 on
     *  a `routedOnly` cell — it was never a MENU_MODELS entry, so there is no order to carry. */
    sourceIndex: number;
    /** The exact ModelCapability entry this cell came from, kept verbatim so
     *  `menuModelsFromGrid` can reconstruct MENU_MODELS losslessly (every field, not just the
     *  ones the grid itself cares about). Internal to the grid↔menu round-trip. Absent on a
     *  `routedOnly` cell — it has no MENU_MODELS entry to round-trip. */
    menuModel?: MenuModel;
    /** True for a cell folded in from `VIDEO_SAME_MODEL_DOORS` (same-model-doors.ts) rather than
     *  built from a MENU_MODELS entry — reached by the same-model door table; not its own
     *  shot-menu entry yet. `menuModelsFromGrid` skips these so MENU_MODELS is unchanged. */
    routedOnly?: boolean;
}

/** One row = one real-world model (the maker's official name, door suffixes stripped),
 *  carrying one cell per door that sells it. */
export interface GridRow {
    rowId: string;
    /** The maker's official model name, with "(via …)" / " Edit" door suffixes stripped. */
    name: string;
    /** Best-effort maker/org label (the manifest's `organization`, or the menu row's
     *  `provider` when there's no manifest) — NOT necessarily the real-world manufacturer;
     *  refining this is explicitly left to a later card. */
    maker: string;
    cells: GridCell[];
}

// ─── Row-name normaliser (the ONE copy — see header) ───

/** Strip a door-mode suffix from a maker's display name so the SAME model sold two ways
 *  ("Wan 3.0" direct vs "Wan 3.0 (via OpenRouter)") or two modes ("Nano Banana Pro" vs
 *  "Nano Banana Pro Edit") lands on one row. Never strips anything that isn't a trailing
 *  parenthetical or a trailing " Edit" word — a model whose REAL name needs a word that looks
 *  like this (none exist in today's manifests) would need a carve-out here, not a rewrite. */
export function rowNameFromModel(name: string): string {
    return name
        .replace(/\s*\([^)]*\)\s*/g, ' ')   // "(via fal.ai)" / "(via OpenRouter)" / any parenthetical
        // trailing " Edit" door-mode suffix — not when "Edit" IS the maker's model name (fal's "LTX 2.5 Shot Edit", 2026-12-10).
        // ponytail: one exception; a list if a second maker names a model "… Edit".
        .replace(/(?<!\bShot)\s+Edit$/i, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/** Stable, URL/menu-safe slug of a row name. */
function slug(s: string): string {
    return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'model';
}

// ─── Build ───

function doorFor(e: MenuModel, p: ProviderManifest | undefined): GridDoor {
    return p
        ? { manifestId: p.id, doorName: p.organization, keyField: p.auth.clientField }
        : { manifestId: e.manifestId, doorName: e.provider, keyField: e.keyNeeded };
}

function cellFor(e: MenuModel, p: ProviderManifest | undefined, sourceIndex: number): GridCell {
    const model = p?.models.find(m => m.id === e.modelId);
    const jobs = [...new Set(e.jobs.map(j => j.job))];
    const cell: GridCell = {
        door: doorFor(e, p),
        doorModelId: e.modelId,
        menuId: `${e.manifestId}|${e.modelId}`,
        jobs,
        abilities: model?.capabilities,
        sender: p?.aisdkSenderModelIds?.().includes(e.modelId) ? 'aisdk' : 'native',
        wireOwner: model?.wireOwner,
        i2vShapeFromImage: model?.i2vShapeFromImage,
        price: model?.costPerUnit ?? null,
        except: [],
        proven: e.proven ?? true,   // absent on MENU_MODELS = not a manifest row = ranked as proven
        wired: e.wired ?? true,     // absent on MENU_MODELS = wired (see capability-map.ts ModelCapability.wired doc)
        sourceIndex,
        menuModel: e,
    };
    const retiringAt = model?.retiringAt ?? p?.retiringAt, retiringNote = model?.retiringNote ?? p?.retiringNote;
    if (retiringAt) cell.retiringAt = retiringAt;
    if (retiringNote) cell.retiringNote = retiringNote;
    if (jobs.includes('video-to-video')) {
        cell.fitsToShot = takeFitFlag(cell.door.manifestId, e.modelId);
        // change-it-polish-3: a maker height floor (manifest sourceMinPx — Kling O3 Edit 720) → the take is SENT scaled up
        // (run-modifier sendScaledUp / video-cell sourceSendUp) and fitted back on landing. Said on the cell.
        const minPx = p?.sourceMinPx;
        if (minPx) cell.fitsToShot += ` Min height ${minPx} px (the maker refuses shorter clips): a Change it take under ${minPx} px tall is SENT as a copy scaled up to ${minPx} high, same shape (1472 × 624 → sent 1698 × 720), and comes back in your take's pixels.`;
    }
    return cell;
}

/** One row per official model name; each MENU_MODELS entry becomes exactly ONE cell on its
 *  row. Rows sorted by name, cells by doorName. Pure — tests pass their own lists. GPU
 *  (`comfyui`) rows stay their own rows, never merged with an API row of the same model name
 *  (owner rule: GPU is a separate setup) — keyed by its own modelId, not the stripped name. */
export function buildGrid(menu: readonly MenuModel[], providers: readonly ProviderManifest[]): GridRow[] {
    const byId = new Map(providers.map(p => [p.id, p] as const));
    const rows = new Map<string, GridRow>();

    menu.forEach((e, sourceIndex) => {
        const p = byId.get(e.manifestId);
        const isGpu = e.manifestId === 'comfyui';
        const model = p?.models.find(m => m.id === e.modelId);
        const rawName = model?.name ?? e.name;
        const name = rowNameFromModel(rawName);
        const rowId = isGpu ? `comfyui:${slug(e.modelId)}` : slug(name);

        let row = rows.get(rowId);
        if (!row) {
            row = { rowId, name: isGpu ? rawName : name, maker: p?.organization ?? e.provider, cells: [] };
            rows.set(rowId, row);
        }
        row.cells.push(cellFor(e, p, sourceIndex));
    });

    const out = [...rows.values()];
    for (const row of out) row.cells.sort((a, b) => a.door.doorName.localeCompare(b.door.doorName));
    out.sort((a, b) => a.name.localeCompare(b.name));
    return out;
}

// ─── Same-model doors fold-in (BRIDGE GRID 4c review fix, t_784b9eab, 2026-11-07) ───
// VIDEO_SAME_MODEL_DOORS (same-model-doors.ts, re-exported by video-router.ts) is a ROUTING
// table: which door `resolveVideoDoor` sends a picked engine through when the user holds a key
// for a DIFFERENT door selling the SAME model. Those doors are real — a user with only an
// OpenRouter key genuinely gets Veo 3.1 / Kling 3.0 Pro / Wan 3.0 / Gemini Omni 1.2 / Hailuo 3
// (+Max) / Grok Imagine 1.5 through them — so the grid must carry them as CELLS or the owner's
// Models tab (which only reads the grid, BRIDGE GRID 4c) silently loses real doors.
//
// Marked `routedOnly: true` on the cell: not its own shot-menu entry yet (a LATER card) —
// `menuModelsFromGrid`/`gridToMenuRows` skip them so MENU_MODELS is unchanged by this fix.
//
// Skip rules (never invent a cell, never duplicate a real one):
//  - a `bridgeId:modelId` key (contains ':') — same doors as its bare-id row; processing both
//    would inject every door twice.
//  - a door whose `provider === bridgeId` — that is the row's OWN native door, already a real
//    cell from `buildGrid` above.
//  - a door whose (provider, model) pair is ALREADY a real cell somewhere in the grid (e.g.
//    Seedance 2.0 / 2.5 — OpenRouter already sells them as their own MENU_MODELS entry, which
//    `buildGrid` already merged onto the fal row by stripped name) — never a dup cell.
//  - a door naming a manifest the registry doesn't carry, or a model that manifest's
//    `models[]` doesn't list — never invented; `price` is simply null when the manifest has no
//    ModelSpec for that exact id (e.g. `google/veo-3.1` — OpenRouter sells it, generically, but
//    doesn't publish a static price for it the way it does for the 4 OR-DOORS models below).
//
// Row match: the row that already carries a cell with `manifestId === bridgeId` (never by
// array position or name guessing). No such row (Veo 3.1 Fast/Lite — Google's own key no
// longer sells these tiers) creates a brand-new row named from NEW_ROW_NAME.
//
// Jobs: `door.caps` (a Capability[] subset, mapped through CAPABILITY_TO_JOB) when present;
// absent = the SAME jobs as the row's native cell, or — for a brand-new row with no native
// cell — the full set OpenRouter's video manifest declares (the only door that ever creates a
// brand-new row today).
const DEFAULT_DOOR_TABLE_JOBS: GridJob[] = (['text-to-video', 'image-to-video', 'keyframed-start-end'] as Capability[])
    .map(c => CAPABILITY_TO_JOB[c])
    .filter((j): j is GridJob => !!j);

// Three models whose fal ModelSpec name is a shorthand ("MiniMax H3", "Grok Imagine 1.5") while
// the SAME model is known everywhere else in the app (error messages, VIDEO_ENGINE_NAMES in
// same-model-doors.ts) by its fuller maker name — rename the row so the Models tab never shows
// the same model twice under two names (owner check 2026-11-06: Hailuo 3 / Grok showed twice).
// Scoped to exactly the "OR-DOORS" group same-model-doors.ts comments — google-omni / fal-veo31
// / fal-kling-v3 / fal-wan3 are deliberately NOT here: their fal name already IS the canonical
// one, so renaming them would be a no-op at best and a wrong rename (Gemini Omni) at worst.
// model-names-docs (2026-11-24): MiniMax's own name is "MiniMax H3" / "MiniMax H3 Max" ("Hailuo 3" is only OpenRouter's id,
// minimax.io/blog/minimax-h3) — the manifests now carry the maker names, so these rows keep them.
const DOOR_TABLE_ROW_NAME: Record<string, string> = {
    'fal-minimax-h3': 'MiniMax H3',
    'fal-minimax-h3-max': 'MiniMax H3 Max',
    'fal-grok-video': 'Grok Imagine Video 1.5',
    'fal-wan-animate-replace': 'Wan 2.2 Animate Replace',
};
// Rows with NO native cell at all (Veo 3.1 Fast/Lite) — same names as VIDEO_ENGINE_NAMES.
const NEW_ROW_NAME: Record<string, string> = {
    'google-veo-fast': 'Veo 3.1 Fast',
    'google-veo-lite': 'Veo 3.1 Lite',
};

function foldInSameModelDoors(rows: GridRow[], providers: readonly ProviderManifest[]): GridRow[] {
    const byId = new Map(providers.map(p => [p.id, p] as const));
    // Every REAL cell already in the grid, "provider|modelId" — the dedupe key against the
    // door table (see skip rule 3 above).
    const existing = new Set<string>();
    for (const row of rows) for (const cell of row.cells) existing.add(`${cell.door.manifestId}|${cell.doorModelId}`);

    for (const [bridgeId, doors] of Object.entries(VIDEO_SAME_MODEL_DOORS)) {
        if (bridgeId.includes(':')) continue; // model-specific variant — same doors as the bare-id row
        const ownRow = rows.find(r => r.cells.some(c => c.door.manifestId === bridgeId));
        const ownCell = ownRow?.cells.find(c => c.door.manifestId === bridgeId);

        for (const door of doors) {
            if (door.provider === bridgeId) continue; // the row's own native door — already a real cell
            if (!door.model) continue; // no model override named — nothing to inject
            const key = `${door.provider}|${door.model}`;

            if (existing.has(key)) {
                // Already a real MENU_MODELS cell (e.g. Seedance 2.0/2.5, Flux 3) — usually
                // already on the right row because the stripped names match. But OpenRouter's
                // own ModelSpec.name for the 4 "OR-DOORS" models ("MiniMax Hailuo 3 (via
                // OpenRouter)", "Grok Imagine Video 1.5 (via OpenRouter)" …) strips to a NAME
                // that does not match the fal row ("MiniMax H3", "Grok Imagine 1.5") — same
                // model, two rows (owner check 2026-11-06). Merge the other row's cell(s) onto
                // the native row instead of duplicating; never touch the cell itself (it keeps
                // its real sourceIndex/menuModel — MENU_MODELS is unaffected, only relocated).
                if (!ownRow) continue;
                const otherRow = rows.find(r => r !== ownRow && r.cells.some(c => c.door.manifestId === door.provider && c.doorModelId === door.model));
                if (otherRow) {
                    ownRow.cells.push(...otherRow.cells);
                    ownRow.cells.sort((a, b) => a.door.doorName.localeCompare(b.door.doorName));
                    rows.splice(rows.indexOf(otherRow), 1);
                }
                // Also when both doors already share the row (same maker name — Wan 2.2 Animate Replace).
                if (DOOR_TABLE_ROW_NAME[bridgeId]) ownRow.name = DOOR_TABLE_ROW_NAME[bridgeId];
                continue;
            }

            const p = byId.get(door.provider);
            if (!p) continue; // the table names a manifest the registry doesn't carry — never invent one

            const model = p.models.find(m => m.id === door.model);
            const jobs = door.caps
                ? door.caps.map(c => CAPABILITY_TO_JOB[c as Capability]).filter((j): j is GridJob => !!j)
                : (ownCell?.jobs ?? DEFAULT_DOOR_TABLE_JOBS);

            const cell: GridCell = {
                door: { manifestId: p.id, doorName: p.organization, keyField: p.auth.clientField },
                doorModelId: door.model,
                menuId: key,
                jobs,
                abilities: model?.capabilities,
                sender: p.aisdkSenderModelIds?.().includes(door.model) ? 'aisdk' : 'native',
                wireOwner: model?.wireOwner,
                i2vShapeFromImage: model?.i2vShapeFromImage,
                price: model?.costPerUnit ?? null, // never invented — null when the manifest has no ModelSpec for it
                except: [],
                proven: p.wireVerified === true && loggedProof(p.id, door.model), // per MODEL, never a blanket true (Axon review)
                wired: true,
                sourceIndex: -1, // never a real MENU_MODELS entry — menuModelsFromGrid skips routedOnly cells
                routedOnly: true,
            };

            if (ownRow) {
                ownRow.cells.push(cell);
                ownRow.cells.sort((a, b) => a.door.doorName.localeCompare(b.door.doorName));
                if (DOOR_TABLE_ROW_NAME[bridgeId]) ownRow.name = DOOR_TABLE_ROW_NAME[bridgeId];
            } else {
                const name = NEW_ROW_NAME[bridgeId] ?? bridgeId;
                rows.push({ rowId: slug(name), name, maker: p.organization, cells: [cell] });
            }
            existing.add(key);
        }
    }

    rows.sort((a, b) => a.name.localeCompare(b.name));
    return rows;
}

/** THE grid, built straight from today's menu BUILDER (not the menu-models.ts value — see the
 *  header's SOURCE FLIP note) + the registry. The grid is now the ONE list; `menuModelsFromGrid`
 *  below is menu-models.ts's window back onto it. */
export const GRID: readonly GridRow[] = foldInSameModelDoors(
    buildGrid(buildMenuModels(RESEARCH_MAP, PROVIDERS), PROVIDERS),
    PROVIDERS,
);

const CELL_BY_MENU_ID = new Map<string, GridCell>();
for (const row of GRID) for (const cell of row.cells) CELL_BY_MENU_ID.set(cell.menuId, cell);

const ALIAS_TO_CANONICAL = new Map<string, string>();
for (const row of GRID) for (const cell of row.cells) {
    if (!cell.menuModel?.aliases) continue;
    for (const a of cell.menuModel.aliases) ALIAS_TO_CANONICAL.set(a, cell.menuId);
}

/** ONE lookup of a grid cell by the exact `manifestId|modelId` id MENU_MODELS uses today, or
 *  one of that row's old (pre-rekey) aliases — same alias contract as `findMenuModel`
 *  (menu-models.ts), read directly off the grid's own cells so a saved old pick still resolves. */
export function gridCellByMenuId(id: string): GridCell | undefined {
    const direct = CELL_BY_MENU_ID.get(id);
    if (direct) return direct;
    const canonical = ALIAS_TO_CANONICAL.get(id);
    return canonical ? CELL_BY_MENU_ID.get(canonical) : undefined;
}

/** GUIDE FRAMES (owner GO 2026-12-09): how the cell's model takes guide frames on a video edit (ModelSpec.guideFrames,
 *  stated by its manifest next to its wire) — undefined = none. The ONE reader: the Change it card's strip (pinned /
 *  Start + End / none), its Expand window, Make it and the AD all read this. */
export function guideFramesOf(menuId: string | undefined): GuideFramesSpec | undefined {
    const cell = menuId ? gridCellByMenuId(menuId) : undefined;
    if (!cell) return undefined;
    return PROVIDERS.find(p => p.id === cell.door.manifestId)?.models.find(m => m.id === cell.doorModelId)?.guideFrames;
}

/** The inverse projection: every `manifestId|modelId` id the grid would hand back to
 *  MENU_MODELS, in grid order (row name, then door name). Skips `routedOnly` cells — they have
 *  no MENU_MODELS entry (same reason `menuModelsFromGrid` skips them below). */
export function gridToMenuRows(grid: readonly GridRow[]): string[] {
    const out: string[] = [];
    for (const row of grid) for (const cell of row.cells) {
        if (cell.routedOnly) continue;
        out.push(cell.menuId);
    }
    return out;
}

/** BRIDGE GRID 4b — THE flip: `menu-models.ts` sets `MENU_MODELS = menuModelsFromGrid(GRID)`.
 *  Returns every cell's original `ModelCapability` entry, re-sorted back to `sourceIndex` order
 *  (the order `buildMenuModels` produced it in — NOT the grid's row/door-sorted display order,
 *  which the menu must never adopt: the menu ranks by this order). Lossless: each entry is the
 *  exact object `buildGrid` was handed, never rebuilt from the grid's own (narrower) cell fields.
 *  BRIDGE GRID 4c review fix: skips `routedOnly` cells (folded in from the same-model door
 *  table, not a MENU_MODELS entry) — menus must not change in that card. */
export function menuModelsFromGrid(grid: readonly GridRow[]): ModelCapability[] {
    const cells = grid.flatMap(row => row.cells).filter(c => !c.routedOnly);
    cells.sort((a, b) => a.sourceIndex - b.sourceIndex);
    return cells.map(c => c.menuModel!);
}

/** S25 size truth (2026-11-16): does this model's image-to-video take the FIRST FRAME's shape (its fal schema has no
 *  aspect_ratio)? The model's own `i2vShapeFromImage`, else the door's `videoControls.pictureSetsShape`. */
export function i2vShapeFromImage(manifestId: string, modelId?: string): boolean {
    const p = PROVIDERS.find((x) => x.id === manifestId);
    return p?.models.find((m) => m.id === modelId)?.i2vShapeFromImage ?? !!p?.videoControls?.pictureSetsShape;
}
