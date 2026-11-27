/* ═══════════════════════════════════════════════════════════════
   output-options — THE one reader for a GRID cell's maker-documented output/
   deliverable options (GRID-OUT, owner 2026-11-07: "the user must SEE every
   output option a maker offers").

   PURE READ: `outputOptions(cell)` returns exactly the `ModelSpec.outputOptions`
   the cell's own manifest declared for the cell's exact `doorModelId` — nothing
   invented, nothing merged from a sibling model or door. A cell whose model
   never declared `outputOptions` returns null (honest "not documented yet",
   never a guessed default).

   Availability is a SEPARATE question — this file never decides "can this
   browser use this cell" (that's cell-truth.ts's `cellTruth`/`usable`). A
   caller showing these words next to a not-usable cell must still grey/hide
   it via the existing cellTruth rule; this helper only answers "what would
   the maker let you pick".
   ═══════════════════════════════════════════════════════════════ */

import { GRID, type GridCell } from './grid';
import { getProviderById } from './registry';
import type { OutputOptions, CardSetting } from './types';
import { pixelSize } from './pixel-table';

/** The exact `ModelSpec.outputOptions` for a GRID cell's door+model, or null when the
 *  manifest's model entry never declared one (not yet documented — never guessed). */
export function outputOptions(cell: Pick<GridCell, 'door' | 'doorModelId'>): OutputOptions | null {
    const manifest = getProviderById(cell.door.manifestId);
    if (!manifest) return null;
    const model = manifest.models.find((m) => m.id === cell.doorModelId);
    return model?.outputOptions ?? null;
}

/** Same lookup by raw ids, for a caller that only has (manifestId, modelId) — e.g. a saved
 *  menu pick — not a live GridCell object. */
export function outputOptionsFor(manifestId: string, modelId: string): OutputOptions | null {
    const manifest = getProviderById(manifestId);
    if (!manifest) return null;
    const model = manifest.models.find((m) => m.id === modelId);
    return model?.outputOptions ?? null;
}

/** Every GRID cell that has declared output options today — for a sweep/audit, never for a
 *  single cell's lookup (use `outputOptions(cell)` for that). */
export function cellsWithOutputOptions(): Array<{ cell: GridCell; options: OutputOptions }> {
    const out: Array<{ cell: GridCell; options: OutputOptions }> = [];
    for (const row of GRID) {
        for (const cell of row.cells) {
            const options = outputOptions(cell);
            if (options) out.push({ cell, options });
        }
    }
    return out;
}

/** One `wireSizes` word → the REAL pixel size for THIS block's manifest+model (pixel-table.ts),
 *  or "<word> (exact size shown after the first take)" when neither a maker doc nor a real run has one — NEVER
 *  the bare maker label (REAL PIXELS law, see types.ts `OutputOptions.wireSizes` + pixel-table.ts's
 *  header: a '720p'/'2K'/'4K' word is not a real pixel count and must never reach the user alone). */
function sizeWordFor(manifestId: string, modelId: string, wire: string): string {
    const p = pixelSize(manifestId, modelId, wire, undefined);
    return p ? `${p.w}×${p.h}` : `${wire} (exact size shown after the first take)`;
}

/** Short plain words for one OutputOptions block — the UI/AD's one line, e.g.
 *  "formats: X264 (.mp4), VP9 (.webm), PRORES4444 (.mov), GIF (.gif) · quality: low, medium,
 *  high, maximum · write mode: fast, balanced, small · pixel sizes: 1920×1080, 1440p (pixels
 *  not measured yet)". Omits a field with nothing to say. Never includes price — a tier's price
 *  lives in video-pricing.ts/audio-pricing.ts. Sizes are ALWAYS resolved through sizeWordFor()
 *  (pixel-table.ts) — a maker's '720p'/'2K'/'4K' wire word never reaches the caller bare
 *  (GRID-OUT review fix, 2026-11-07, the REAL PIXELS law). */
export function outputOptionsWords(o: OutputOptions | null): string {
    if (!o) return 'output options: not documented yet';
    const parts: string[] = [];
    if (o.formats?.length) parts.push(`formats: ${o.formats.join(', ')}`);
    if (o.quality?.length) parts.push(`quality: ${o.quality.join(', ')}`);
    if (o.writeMode?.length) parts.push(`write mode: ${o.writeMode.join(', ')}`);
    if (o.tiers?.length) parts.push(`tiers: ${o.tiers.join(', ')}`);
    if (o.bitDepth?.length) parts.push(`bit depth: ${o.bitDepth.join(', ')}`);
    if (o.wireSizes?.length) parts.push(`pixel sizes: ${o.wireSizes.map(w => sizeWordFor(o.manifestId, o.modelId, w)).join(', ')}`);
    return parts.length ? parts.join(' · ') : 'output options: not documented yet';
}

/** TOPAZ-TRIO (2026-11-23): an engine's OWN tool-card settings (`ModelSpec.cardSettings`) — [] when it has none.
 *  The finishing card draws them; the AD's setToolCard accepts exactly these keys (ad-tool-card-picks.ts). */
export function cardSettingsFor(manifestId: string | undefined, modelId: string | undefined): CardSetting[] {
    if (!manifestId || !modelId) return [];
    return getProviderById(manifestId)?.models.find((m) => m.id === modelId)?.cardSettings ?? [];
}

/** TOPAZ-TRIO: the engine's plain words when it can't make the exact picked pixels (ModelSpec.sizeNote), else null. */
export function cardSizeNote(manifestId: string | undefined, modelId: string | undefined, opts: Record<string, unknown>): string | null {
    if (!manifestId || !modelId) return null;
    return getProviderById(manifestId)?.models.find((m) => m.id === modelId)?.sizeNote?.(opts) ?? null;
}
