/* ═══════════════════════════════════════════════════════════════
   cell-facts — read ONE GRID cell's facts for cellTruth (GRID-HONEST).
   Registry + proofs only (no price, no router): safe for the run gate in
   key-access.ts. The price half lives in cell-price.ts (it needs the shot
   router's providerOptions); `cellFacts()` there joins the two.
   ═══════════════════════════════════════════════════════════════ */

import { GRID, type GridCell } from './grid';
import { getProviderById } from './registry';
import { proofsFor } from './proofs';
import { cellTruth, keyFieldOf, type CellFacts, type CellTruth, type TruthContext } from './cell-truth';

/** A door that runs on the director's own / rented GPU (ComfyUI), not an API key. */
export function isGpuCell(cell: GridCell): boolean {
    if (cell.door.manifestId === 'comfyui') return true;
    return !!(getProviderById(cell.door.manifestId) as { local?: boolean } | undefined)?.local;
}

/** The key FIELD that opens this cell's door: the menu row's key (what the menus use), else the
 *  door manifest's auth field, else the grid door's own key word. '' = unknown (never invented). */
export function cellKeyField(cell: GridCell): string {
    const menuKey = cell.menuModel?.keyNeeded as string | undefined;
    if (menuKey) return keyFieldOf(menuKey);
    const field = (getProviderById(cell.door.manifestId) as { auth?: { clientField?: string } } | undefined)?.auth?.clientField;
    return field || (cell.door.keyField ? keyFieldOf(cell.door.keyField) : '');
}

/** proofs.ts holds a real run for this exact model id on this exact door. The ONLY source of "proven". */
export const hasProof = (cell: GridCell): boolean => proofsFor(cell.door.manifestId, cell.doorModelId).length > 0;

/** Every fact but the price (price fields empty) — what the run gate needs. */
export function cellBaseFacts(cell: GridCell): CellFacts {
    const priceNote = getProviderById(cell.door.manifestId)?.models.find((m) => m.id === cell.doorModelId)?.priceNote;
    return {
        ...(priceNote ? { priceNote } : {}),
        manifestId: cell.door.manifestId,
        modelId: cell.doorModelId,
        doorName: cell.door.doorName,
        keyField: cellKeyField(cell),
        gpu: isGpuCell(cell),
        wired: cell.wired,
        proven: hasProof(cell),
        closesOn: cell.retiringAt ? cell.retiringAt.slice(0, 10) : null,
        price: null,
        priceUnit: 'run',
        priceListed: false,
    };
}

/** The GRID cells a (door, model) pick names. A door + model id may sit on more than one row only by
 *  mistake — the lock test fails on that. Aliased manifest ids are matched as given. */
export function gridCellsFor(manifestId: string, modelId: string | undefined): GridCell[] {
    const out: GridCell[] = [];
    for (const r of GRID) for (const c of r.cells) {
        if (c.door.manifestId !== manifestId) continue;
        if (modelId && c.doorModelId !== modelId && c.menuId !== `${manifestId}|${modelId}` && c.menuId !== modelId) continue;
        out.push(c);
    }
    return out;
}

/** cellTruth for a GRID cell without its price (the run gate's question: may it run?). */
export function gridCellRunTruth(cell: GridCell, ctx: TruthContext): CellTruth {
    return cellTruth(cellBaseFacts(cell), ctx);
}
