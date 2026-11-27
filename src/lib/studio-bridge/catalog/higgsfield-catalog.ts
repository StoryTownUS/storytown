/** GRID 5d — Higgsfield's own model sheet as a "To study" shelf (data only, same shelf as fal +
 *  OpenRouter).
 *
 *  PURE module: no fetch, no node imports, no `'@/lib/studio-bridge'` index import — mirrors
 *  `fal-catalog.ts`/`openrouter-catalog.ts`'s contract exactly. The one file that actually calls
 *  Higgsfield's catalog endpoint is `../manifests/higgsfield-catalog-door.ts`.
 *
 *  `GET https://dash.higgsfield.ai/api/v2/pricing/models/` → `{count, next, previous,
 *  results:[...]}`, paginated via `next` (?page=2…). Each `results[]` row is ONE named model
 *  Higgsfield sells (~34 of them: Kling, Wan, Seedance, its own Genjutsu/Cinema Studio/Soul…),
 *  carrying its own `modes[]` (the real wire endpoints under that named model — e.g. Genjutsu
 *  has a `motion-transfer` mode and an `object-swap` mode). We shelf ONE row per named model
 *  (matches the ~34 count), never one per mode.
 *
 *  Never a menu choice, never a default — the owner studies a model before it can be chosen.
 */

import type { CatalogEntry } from './types';

export type { CatalogEntry };

/** Higgsfield's own `output_types` entry → the one medium this app sorts by. Anything not
 *  listed here is not our shelf and is dropped (checked against a real sheet 2026-11-08: only
 *  `video`/`image` seen so far, but `audio`/`3d` are mapped defensively per the card's spec). */
const OUTPUT_TYPE_TO_MEDIUM: Record<string, CatalogEntry['medium']> = {
    video: 'video',
    image: 'picture',
    audio: 'sound',
};

interface RawHiggsfieldMode {
    slug?: unknown;
}

interface RawHiggsfieldCompany {
    name?: unknown;
}

interface RawHiggsfieldModel {
    model_slug?: unknown;
    title?: unknown;
    og_description?: unknown;
    company?: RawHiggsfieldCompany;
    output_types?: unknown;
    operation_types?: unknown;
    availability_state?: unknown;
    modes?: unknown;
}

interface RawHiggsfieldPricingPage {
    results?: unknown;
    next?: unknown;
}

function isRawHiggsfieldPricingPage(json: unknown): json is RawHiggsfieldPricingPage {
    return typeof json === 'object' && json !== null && Array.isArray((json as RawHiggsfieldPricingPage).results);
}

/** One row's `modes[].slug` values — the real Studio Bridge-shaped endpoint ids (e.g.
 *  `higgsfield/genjutsu/motion-transfer/v1.0`) used ONLY for the "already studied" check in
 *  `shelfFromCatalog`, never displayed. Malformed/non-string entries are dropped, never thrown —
 *  a mode without a usable slug just can't match a grid cell, which is safe (never over-drops). */
function modeSlugsOf(raw: RawHiggsfieldModel): string[] {
    if (!Array.isArray(raw.modes)) return [];
    const slugs: string[] = [];
    for (const m of raw.modes as unknown[]) {
        const slug = (m as RawHiggsfieldMode)?.slug;
        if (typeof slug === 'string' && slug) slugs.push(slug);
    }
    return slugs;
}

/** Parse one page of Higgsfield's `GET /api/v2/pricing/models/` response. Throws (loud) on a
 *  malformed/unknown shape — NEVER silently returns an empty list, so a shape change upstream is
 *  caught, not swallowed into "Higgsfield has no models today". A row whose `output_types`
 *  contains no medium this app serves is dropped (never thrown — that's an expected, not an
 *  upstream-shape-changed, condition). */
export function parseHiggsfieldPricingPage(json: unknown): { entries: CatalogEntry[]; next: string | null } {
    if (!isRawHiggsfieldPricingPage(json)) {
        throw new Error('Higgsfield model sheet: page is not { results: [...] } — shape changed upstream');
    }
    const rawModels = json.results as unknown[];
    const entries: CatalogEntry[] = [];
    for (const raw of rawModels) {
        const m = raw as RawHiggsfieldModel;
        if (typeof m.model_slug !== 'string' || !m.model_slug) {
            throw new Error('Higgsfield model sheet: a row is missing model_slug — shape changed upstream');
        }
        const outputTypes = Array.isArray(m.output_types) ? (m.output_types as unknown[]) : [];
        const medium = outputTypes
            .map((t) => (typeof t === 'string' ? OUTPUT_TYPE_TO_MEDIUM[t] : undefined))
            .find((x): x is CatalogEntry['medium'] => !!x);
        if (!medium) continue; // not our shelf (no output type this app serves) — dropped
        const companyName = typeof m.company?.name === 'string' ? m.company.name : 'Higgsfield';
        const ogDescription = typeof m.og_description === 'string' ? m.og_description : '';
        entries.push({
            door: 'higgsfield',
            endpointId: m.model_slug,
            name: typeof m.title === 'string' ? m.title : m.model_slug,
            medium,
            category: Array.isArray(m.operation_types) ? (m.operation_types as unknown[]).filter((x) => typeof x === 'string').join(',') : '',
            status: typeof m.availability_state === 'string' ? m.availability_state : 'unknown',
            retiresAt: null,
            replacement: null,
            description: `${companyName} · ${ogDescription}`,
            modeSlugs: modeSlugsOf(m),
        });
    }
    const next = typeof json.next === 'string' ? json.next : null;
    return { entries, next };
}
