/** GRID 5a — fal's own model sheet as a "To study" shelf (data only).
 *
 *  PURE module: no fetch, no node imports, no `'@/lib/studio-bridge'` index import. The one
 *  file that actually calls fal's catalog endpoint is `../manifests/fal-catalog-door.ts`.
 *
 *  `parseFalModelsPage` turns one page of fal's `GET /v1/models` response into our own
 *  `CatalogEntry[]` (dropping categories we don't serve — llm/vision/speech-to-text/etc).
 *  `shelfFromCatalog` then filters those entries down to the ones NOT already a studied cell
 *  on a fal door in the grid, producing the "To study" shelf. Never a menu choice, never a
 *  default — the owner studies a model before it can be chosen.
 */

import type { GridRow } from '../grid';
import type { CatalogEntry, StudyShelfRow } from './types';

// Re-exported so every existing `from '../catalog/fal-catalog'` import keeps working — the
// shared shape (GRID 5c) now lives in ./types, the ONE copy; never re-declare it here.
export type { CatalogEntry, StudyShelfRow };

/** fal's own `category` string → the one medium this app sorts by. Anything not listed here
 *  (llm, vision, speech-to-text, training, …) is not our shelf and is dropped. */
const CATEGORY_TO_MEDIUM: Record<string, CatalogEntry['medium']> = {
    'text-to-image': 'picture',
    'image-to-image': 'picture',
    'text-to-video': 'video',
    'image-to-video': 'video',
    'video-to-video': 'video',
    'text-to-audio': 'sound',
    'text-to-speech': 'sound',
    'audio-to-audio': 'sound',
    'image-to-3d': '3d',
    'text-to-3d': '3d',
};

/** The 10 categories this app actually serves (GRID 5b review fix) — the ONLY categories the
 *  door file asks fal for (`&category=<c>` per request), instead of fal's whole keyless sheet
 *  (which rate-limits after ~3 requests). Exported from this PURE file so the door stays a thin
 *  fetch/retry wrapper with no category knowledge of its own. */
export const FAL_CATALOG_CATEGORIES: readonly string[] = Object.keys(CATEGORY_TO_MEDIUM);

interface RawFalModel {
    endpoint_id?: unknown;
    metadata?: {
        display_name?: unknown;
        category?: unknown;
        description?: unknown;
        status?: unknown;
    };
    retires_at?: unknown;
    replacement?: unknown;
}

interface RawFalModelsPage {
    models?: unknown;
    next_cursor?: unknown;
    has_more?: unknown;
}

function isRawFalModelsPage(json: unknown): json is RawFalModelsPage {
    return typeof json === 'object' && json !== null && Array.isArray((json as RawFalModelsPage).models);
}

/** Parse one page of fal's `GET /v1/models` response. Throws (loud) on a malformed/unknown
 *  shape — NEVER silently returns an empty list, so a shape change upstream is caught, not
 *  swallowed into "fal has no models today". */
export function parseFalModelsPage(json: unknown): { entries: CatalogEntry[]; nextCursor: string | null; hasMore: boolean } {
    if (!isRawFalModelsPage(json)) {
        throw new Error('fal model sheet: page is not { models: [...] } — shape changed upstream');
    }
    const rawModels = json.models as unknown[];
    const entries: CatalogEntry[] = [];
    for (const raw of rawModels) {
        const m = raw as RawFalModel;
        if (typeof m.endpoint_id !== 'string' || !m.endpoint_id) {
            throw new Error('fal model sheet: a model is missing endpoint_id — shape changed upstream');
        }
        const category = m.metadata?.category;
        if (typeof category !== 'string' || !category) {
            throw new Error(`fal model sheet: ${m.endpoint_id} is missing metadata.category — shape changed upstream`);
        }
        const medium = CATEGORY_TO_MEDIUM[category];
        if (!medium) continue; // not our shelf (llm/vision/speech-to-text/training/…) — dropped
        entries.push({
            door: 'fal',
            endpointId: m.endpoint_id,
            name: typeof m.metadata?.display_name === 'string' ? m.metadata.display_name : m.endpoint_id,
            medium,
            category,
            status: typeof m.metadata?.status === 'string' ? m.metadata.status : 'unknown',
            retiresAt: typeof m.retires_at === 'string' ? m.retires_at : null,
            replacement: typeof m.replacement === 'string' ? m.replacement : null,
            description: typeof m.metadata?.description === 'string' ? m.metadata.description : '',
        });
    }
    const nextCursor = typeof json.next_cursor === 'string' ? json.next_cursor : null;
    const hasMore = json.has_more === true;
    return { entries, nextCursor, hasMore };
}

/** Normalise a fal endpoint/model id by dropping a leading `fal-ai/` so grid doorModelIds
 *  (which drop that prefix, e.g. `nano-banana-pro/edit`) compare equal to catalog endpointIds
 *  (which carry it, e.g. `fal-ai/nano-banana-pro/edit`). */
function withoutFalAiPrefix(id: string): string {
    return id.startsWith('fal-ai/') ? id.slice('fal-ai/'.length) : id;
}

/** GRID doorName each catalog `door` corresponds to (grid.ts: doorName = manifest `organization`). */
const DOOR_GRID_NAME: Record<CatalogEntry['door'], string> = { fal: 'fal.ai', openrouter: 'OpenRouter', higgsfield: 'Higgsfield' };

/** The set of model ids already studied on ONE catalog door's grid doorName. fal cells also get
 *  both with/without the `fal-ai/` prefix, so a catalog endpointId matches either form a fal
 *  manifest might use; OpenRouter ids need no such normalisation — the grid's doorModelId for an
 *  OpenRouter cell is the exact OpenRouter model id (e.g. `google/veo-3.1-fast`). */
function studiedModelIds(grid: readonly GridRow[], door: CatalogEntry['door']): Set<string> {
    const ids = new Set<string>();
    const doorName = DOOR_GRID_NAME[door];
    for (const row of grid) {
        for (const cell of row.cells) {
            if (cell.door.doorName !== doorName) continue;
            ids.add(cell.doorModelId);
            if (door === 'fal') {
                ids.add(withoutFalAiPrefix(cell.doorModelId));
                ids.add(`fal-ai/${withoutFalAiPrefix(cell.doorModelId)}`);
            }
        }
    }
    return ids;
}

/** The "To study" shelf: catalog entries whose endpointId is not already a studied cell on THAT
 *  entry's own door in the grid (fal vs OpenRouter are separate doors — a model studied on one
 *  does NOT hide the same model id arriving from the other). Identity = endpointId (never array
 *  position). Sorted by medium then name for a stable, predictable shelf order. Mixed-door entry
 *  lists (fal + OpenRouter together) are supported, but callers may also call this once per door
 *  (`loadStudyShelf` does, so one door's failure can't blank the other's rows). */
export function shelfFromCatalog(entries: readonly CatalogEntry[], grid: readonly GridRow[]): StudyShelfRow[] {
    const studiedByDoor = new Map<CatalogEntry['door'], Set<string>>();
    const studiedFor = (door: CatalogEntry['door']): Set<string> => {
        let s = studiedByDoor.get(door);
        if (!s) { s = studiedModelIds(grid, door); studiedByDoor.set(door, s); }
        return s;
    };
    const unstudied = entries.filter((e) => {
        const studied = studiedFor(e.door);
        if (studied.has(e.endpointId)) return false;
        if (e.door === 'fal' && studied.has(withoutFalAiPrefix(e.endpointId))) return false;
        // Higgsfield's sheet-level model_slug (endpointId) does not reliably match the Studio
        // Bridge manifest's endpoint id (see types.ts CatalogEntry.modeSlugs) — so a Higgsfield
        // row is also dropped when ANY of its own modes[].slug values is already a cell.
        if (e.door === 'higgsfield' && e.modeSlugs?.some((slug) => studied.has(slug))) return false;
        return true;
    });
    return unstudied
        .map((e): StudyShelfRow => ({ ...e, state: 'not proven yet' }))
        .sort((a, b) => (a.medium === b.medium ? a.name.localeCompare(b.name) : a.medium.localeCompare(b.medium)));
}
