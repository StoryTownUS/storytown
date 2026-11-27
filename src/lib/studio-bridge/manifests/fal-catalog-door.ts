/** GRID 5a/5b — the ONE file allowed to call fal's model-sheet endpoint.
 *
 *  `manifests/` is the lock's home for maker hosts, but this is NOT a generation door — it is
 *  never registered in `registry.ts`. It exists only so the URL for fal's catalog lives in the
 *  one place `check:bridge` already expects maker calls to live.
 *
 *  GRID 5b review fix (2026-11-07, Axon measured): fal's keyless `GET /v1/models?limit=100` with
 *  NO `&category=` filter rate-limits after ~3 requests (429, `retry-after: 40-46`), and the
 *  sheet is many pages — a full keyless crawl always dies partway through. Fixed two ways:
 *    1. ASK ONLY FOR OUR CATEGORIES: loop `FAL_CATALOG_CATEGORIES` (the pure file's export),
 *       one `&category=<c>` request (paged) per category — far fewer requests than a full crawl,
 *       and the filter is proven to work server-side.
 *    2. BYOK: an optional `falKey` adds `Authorization: Key <falKey>`. Still fully keyless by
 *       default — never read `process.env` here, never log a key.
 *  A 429 is honoured ONCE per request: read `retry-after` (seconds, capped at 60s), sleep, retry;
 *  a second 429 throws a plain rate-limit message instead of a bare status code.
 */

import type { CatalogEntry } from '../catalog/fal-catalog';
import { FAL_CATALOG_CATEGORIES, parseFalModelsPage } from '../catalog/fal-catalog';

const FAL_MODELS_BASE_URL = 'https://api.fal.ai/v1/models?limit=100';
/** fal's own `retry-after` is sometimes generous (40-46s observed) — cap how long we'll ever
 *  wait for one retry so a single stuck category can't stall the whole shelf load for minutes. */
const MAX_RETRY_AFTER_S = 60;

export interface FetchFalCatalogOptions {
    /** The user's own fal key (BYOK) — adds `Authorization: Key <falKey>`. Omit for keyless. */
    falKey?: string;
    /** Pages per category before giving up (loud throw, never a silently short list). */
    maxPages?: number;
    /** Injectable so tests never actually wait out a real retry-after delay. */
    sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function retryAfterSeconds(res: { headers?: { get?: (name: string) => string | null } }): number {
    const raw = res.headers?.get?.('retry-after');
    const n = raw ? parseInt(raw, 10) : NaN;
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(n, MAX_RETRY_AFTER_S);
}

async function fetchOneCategory(
    fetchImpl: typeof fetch,
    category: string,
    falKey: string | undefined,
    maxPages: number,
    sleep: (ms: number) => Promise<void>,
): Promise<CatalogEntry[]> {
    const entries: CatalogEntry[] = [];
    let cursor: string | null = null;
    const init: RequestInit | undefined = falKey ? { headers: { Authorization: `Key ${falKey}` } } : undefined;

    for (let page = 0; page < maxPages; page++) {
        const url = `${FAL_MODELS_BASE_URL}&category=${encodeURIComponent(category)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
        let res = init ? await fetchImpl(url, init) : await fetchImpl(url);
        if (res.status === 429) {
            const waitS = retryAfterSeconds(res);
            await sleep(waitS * 1000);
            res = init ? await fetchImpl(url, init) : await fetchImpl(url);
            if (res.status === 429) {
                throw new Error(`fal model sheet: fal is rate-limiting the list (try again in ${waitS} s)`);
            }
        }
        if (!res.ok) {
            throw new Error(`fal model sheet answered ${res.status}`);
        }
        const json = await res.json();
        const parsed = parseFalModelsPage(json);
        entries.push(...parsed.entries);
        if (!parsed.hasMore) {
            return entries;
        }
        cursor = parsed.nextCursor;
    }
    throw new Error(`fal model sheet: still has_more after ${maxPages} pages — raise maxPages, don't truncate`);
}

/** Fetch fal's catalog scoped to OUR 10 categories, following `next_cursor` within each one.
 *  Throws (loud) on a non-200 response (after one honoured retry-after retry) or on exhausting
 *  `maxPages` for a category while fal still reports more — NEVER silently returns a short list.
 *  Identity = `endpointId` — a model fal lists under more than one of our categories is deduped. */
export async function fetchFalCatalog(fetchImpl: typeof fetch = fetch, options: FetchFalCatalogOptions = {}): Promise<CatalogEntry[]> {
    const { falKey, maxPages = 40, sleep = defaultSleep } = options;
    const byEndpointId = new Map<string, CatalogEntry>();
    for (const category of FAL_CATALOG_CATEGORIES) {
        const entries = await fetchOneCategory(fetchImpl, category, falKey, maxPages, sleep);
        for (const entry of entries) {
            if (!byEndpointId.has(entry.endpointId)) byEndpointId.set(entry.endpointId, entry);
        }
    }
    return Array.from(byEndpointId.values());
}
