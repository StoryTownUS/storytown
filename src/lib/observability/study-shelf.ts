/* GRID 5b/5c — the "To study" shelf, SERVER side (owner-only Models page).
   fal AND OpenRouter are loaded INDEPENDENTLY (two caches, two last-good fallbacks): one
   provider's sheet failing keeps the other provider's rows on the shelf, and the combined
   `toStudyError` names WHICH provider failed (never a single merged guess).
   shelfFromCatalog(entries, GRID) per provider: every model NOT already a cell in the grid on
   THAT provider's own door (fal vs OpenRouter are separate doors — see fal-catalog.ts).
   Cached in module memory for 1 hour each (never fetched per request).
   A failure is LOUD: { toStudy, toStudyError: "<plain reason>" } — never a silent empty shelf. A
   failure is NOT cached as the fresh answer, but it DOES fall back to the last GOOD shelf (plus
   the error) instead of an empty one, so a transient hiccup doesn't blank the whole shelf.
   Server only: imports the door files. The client reads types from catalog/types.ts only. */
import { shelfFromCatalog, type StudyShelfRow } from '@/lib/studio-bridge/catalog/fal-catalog';
import { fetchFalCatalog } from '@/lib/studio-bridge/manifests/fal-catalog-door';
import { fetchOpenRouterCatalog } from '@/lib/studio-bridge/manifests/openrouter-catalog-door';
import { fetchHiggsfieldCatalog } from '@/lib/studio-bridge/manifests/higgsfield-catalog-door';
import { GRID } from '@/lib/studio-bridge/grid';

export interface StudyShelf { toStudy: StudyShelfRow[]; toStudyError?: string }

export const STUDY_SHELF_TTL_MS = 60 * 60 * 1000;

interface ProviderCacheState {
    cache: { at: number; rows: StudyShelfRow[] } | null;
    /** The last successful load, kept even after `cache` goes stale — the fallback a failed reload returns. */
    lastGood: { at: number; rows: StudyShelfRow[] } | null;
}
const falState: ProviderCacheState = { cache: null, lastGood: null };
const openRouterState: ProviderCacheState = { cache: null, lastGood: null };
const higgsfieldState: ProviderCacheState = { cache: null, lastGood: null };

/** Test hook: forget every cached shelf (both the fresh cache and the last-good fallback, every provider). */
export function resetStudyShelfCache() {
    falState.cache = null; falState.lastGood = null;
    openRouterState.cache = null; openRouterState.lastGood = null;
    higgsfieldState.cache = null; higgsfieldState.lastGood = null;
}

interface ProviderLoadResult { rows: StudyShelfRow[]; error?: string }

/** Load ONE provider's shelf through its own cache/last-good state. `providerName` is only used
 *  in the error text ("fal's list did not load: …" / "OpenRouter's list did not load: …"). */
async function loadProviderShelf(
    state: ProviderCacheState,
    providerName: string,
    now: number,
    load: () => Promise<StudyShelfRow[]>,
): Promise<ProviderLoadResult> {
    if (state.cache && now - state.cache.at < STUDY_SHELF_TTL_MS) return { rows: state.cache.rows };
    try {
        const rows = await load();
        state.cache = { at: now, rows };
        state.lastGood = { at: now, rows };
        return { rows };
    } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        if (state.lastGood) {
            const when = new Date(state.lastGood.at).toISOString();
            return { rows: state.lastGood.rows, error: `showing the list from ${when}; ${providerName}'s list did not refresh: ${why}` };
        }
        return { rows: [], error: `${providerName}'s model list did not load: ${why}` };
    }
}

/** `falKey?` — BYOK, forwarded to `fetchFalCatalog` only when the owner holds one; never
 *  `process.env`. OpenRouter's catalog is keyless (public sheets), so it takes no key param. */
export async function loadStudyShelf(fetchImpl: typeof fetch = fetch, now: number = Date.now(), falKey?: string): Promise<StudyShelf> {
    const [fal, openRouter, higgsfield] = await Promise.all([
        loadProviderShelf(falState, 'fal', now, async () => {
            const options: { falKey?: string } = {};
            if (falKey) options.falKey = falKey;
            return shelfFromCatalog(await fetchFalCatalog(fetchImpl, options), GRID);
        }),
        loadProviderShelf(openRouterState, 'OpenRouter', now, async () => shelfFromCatalog(await fetchOpenRouterCatalog(fetchImpl), GRID)),
        loadProviderShelf(higgsfieldState, 'Higgsfield', now, async () => shelfFromCatalog(await fetchHiggsfieldCatalog(fetchImpl), GRID)),
    ]);
    const rows = [...fal.rows, ...openRouter.rows, ...higgsfield.rows].sort((a, b) => (a.medium === b.medium ? a.name.localeCompare(b.name) : a.medium.localeCompare(b.medium)));
    const errors = [fal.error, openRouter.error, higgsfield.error].filter((e): e is string => !!e);
    const shelf: StudyShelf = { toStudy: rows };
    if (errors.length) shelf.toStudyError = errors.join(' · ');
    return shelf;
}
