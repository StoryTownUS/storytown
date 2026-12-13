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

/* ── grid-locks PART 1 (owner GO 2026-12-08): the weekly fal check's two asks. Still the ONE file that calls fal's
   catalog. Docs (field names copied): https://fal.ai/docs/platform-apis/v1/models — find mode
   `?endpoint_id=a&endpoint_id=b`, `expand=openapi-3.0` for the input schema.
   Measured 2026-12-08: ONE unknown id makes fal answer the WHOLE batch 404 ("Endpoint(s) not found"), so a 404 batch
   is split in halves until each gone id stands alone. Find mode pages at 10 by default, so `limit` = the batch size. */

const FAL_FIND_URL = 'https://api.fal.ai/v1/models?expand=openapi-3.0';
const FAL_LLMS_TXT = (endpoint: string) => `https://fal.ai/models/${endpoint}/llms.txt`;

export interface FalFindOptions extends Pick<FetchFalCatalogOptions, 'falKey' | 'sleep'> {
    /** ids per find-mode call — fal answers 400 "Requested limit 40 exceeds maximum of 10 for this query" with
     *  expand=openapi-3.0 (measured 2026-12-08), so 10. */
    batchSize?: number;
    /** 429 waits per request before giving up loud (fal's keyless limit is ~3 calls, then retry-after 40-46 s). */
    retries?: number;
}

async function getWithRetry(fetchImpl: typeof fetch, url: string, falKey: string | undefined, retries: number, sleep: (ms: number) => Promise<void>): Promise<Response> {
    const init: RequestInit | undefined = falKey ? { headers: { Authorization: `Key ${falKey}` } } : undefined;
    for (let attempt = 0; ; attempt++) {
        const res = init ? await fetchImpl(url, init) : await fetchImpl(url);
        if (res.status !== 429) return res;
        const waitS = retryAfterSeconds(res);
        if (attempt >= retries) throw new Error(`fal is rate-limiting the model check (try again in ${waitS || 'a few'} s)`);
        await sleep((waitS || 5) * 1000);
    }
}

/** Ask fal about these endpoint ids (batched find mode, with the input schema). found = id → fal's raw model;
 *  gone = ids fal answers "not found". Throws (loud) on any other failure — never a short list. */
export async function fetchFalModelsByIds(ids: readonly string[], fetchImpl: typeof fetch = fetch, options: FalFindOptions = {}): Promise<{ found: Map<string, unknown>; gone: string[] }> {
    const { falKey, sleep = defaultSleep, batchSize = 10, retries = 3 } = options;
    const found = new Map<string, unknown>();
    const gone: string[] = [];
    const ask = async (batch: string[]): Promise<void> => {
        const url = `${FAL_FIND_URL}&limit=${batch.length}${batch.map((id) => `&endpoint_id=${encodeURIComponent(id)}`).join('')}`;
        const res = await getWithRetry(fetchImpl, url, falKey, retries, sleep);
        if (res.status === 404) {
            if (batch.length === 1) { gone.push(batch[0]); return; }
            const half = Math.ceil(batch.length / 2);
            await ask(batch.slice(0, half));
            await ask(batch.slice(half));
            return;
        }
        if (!res.ok) {
            const why = ((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message;
            throw new Error(`fal's model API answered ${res.status}${why ? `: ${why}` : ''}`);
        }
        const json = (await res.json()) as { models?: unknown; has_more?: unknown };
        if (!Array.isArray(json.models)) throw new Error('fal model API: answer is not { models: [...] } — shape changed upstream');
        if (json.has_more === true) throw new Error('fal model API: find mode answered has_more — lower batchSize, never truncate');
        for (const m of json.models as Array<{ endpoint_id?: unknown }>) if (typeof m.endpoint_id === 'string') found.set(m.endpoint_id, m);
        for (const id of batch) if (!found.has(id)) throw new Error(`fal model API: ${id} was asked for but not answered — shape changed upstream`);
    };
    const unique = [...new Set(ids)];
    for (let i = 0; i < unique.length; i += batchSize) await ask(unique.slice(i, i + batchSize));
    return { found, gone };
}

/** fal's PUBLIC page text for one endpoint (llms.txt — the "## Pricing" words). null = no such page (404). */
export async function fetchFalPublicPricing(endpoint: string, fetchImpl: typeof fetch = fetch, options: Pick<FalFindOptions, 'sleep' | 'retries'> = {}): Promise<string | null> {
    const res = await getWithRetry(fetchImpl, FAL_LLMS_TXT(endpoint), undefined, options.retries ?? 2, options.sleep ?? defaultSleep);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`fal's page for ${endpoint} answered ${res.status}`);
    return res.text();
}
