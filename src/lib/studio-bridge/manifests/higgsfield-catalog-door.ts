/** GRID 5d — the ONE file allowed to call Higgsfield's catalog (pricing/models) endpoint.
 *
 *  `manifests/` is the lock's home for maker hosts, but this is NOT a generation door — it is
 *  never registered in `registry.ts`. It exists only so the URL for Higgsfield's catalog lives
 *  in the one place `check:bridge` already expects maker calls to live (same pattern as
 *  `fal-catalog-door.ts` / `openrouter-catalog-door.ts`).
 *
 *  Keyless public GET, paginated via `next` (confirmed 2026-11-08 against a real fetch: `GET
 *  /api/v2/pricing/models/` → `{count, next, previous, results:[...]}`, `next` is a full URL to
 *  `?page=2`, `?page=3`, … or `null` on the last page). A 429 is honoured ONCE per request: read
 *  `retry-after` (seconds, capped at 60s), sleep, retry; a second 429 throws a plain rate-limit
 *  message instead of a bare status code. A non-200 throws a loud plain error naming Higgsfield +
 *  status (never a silently short list). `maxPages` caps the crawl (34 known models fit on 4
 *  pages of 10 today) so a `next` loop bug can never hang/loop forever.
 */

import type { CatalogEntry } from '../catalog/types';
import { parseHiggsfieldPricingPage } from '../catalog/higgsfield-catalog';

const HIGGSFIELD_PRICING_URL = 'https://dash.higgsfield.ai/api/v2/pricing/models/';
/** Same cap as the fal/OpenRouter catalog doors — a single stuck sheet can't stall the whole
 *  shelf load for minutes. */
const MAX_RETRY_AFTER_S = 60;

export interface FetchHiggsfieldCatalogOptions {
    /** Injectable so tests never actually wait out a real retry-after delay. */
    sleep?: (ms: number) => Promise<void>;
    /** Safety cap on page count — Higgsfield's ~34 models fit on ~4 pages of 10 today. */
    maxPages?: number;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function retryAfterSeconds(res: { headers?: { get?: (name: string) => string | null } }): number {
    const raw = res.headers?.get?.('retry-after');
    const n = raw ? parseInt(raw, 10) : NaN;
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(n, MAX_RETRY_AFTER_S);
}

async function fetchOnePage(
    fetchImpl: typeof fetch,
    url: string,
    sleep: (ms: number) => Promise<void>,
): Promise<unknown> {
    let res = await fetchImpl(url);
    if (res.status === 429) {
        const waitS = retryAfterSeconds(res);
        await sleep(waitS * 1000);
        res = await fetchImpl(url);
        if (res.status === 429) {
            throw new Error(`Higgsfield model sheet: Higgsfield is rate-limiting the list (try again in ${waitS} s)`);
        }
    }
    if (!res.ok) {
        throw new Error(`Higgsfield model sheet answered ${res.status}`);
    }
    return res.json();
}

/** Fetch Higgsfield's full model-pricing sheet across every page, following `next` (capped at
 *  `maxPages`, default 20). Throws (loud) on a non-200 from any page, or on exhausting
 *  `maxPages` while a `next` page still remains — NEVER a silently short list. Identity =
 *  `endpointId` (= Higgsfield's `model_slug`); a duplicate (not expected) is deduped by the LAST
 *  page fetched. */
export async function fetchHiggsfieldCatalog(fetchImpl: typeof fetch = fetch, options: FetchHiggsfieldCatalogOptions = {}): Promise<CatalogEntry[]> {
    const { sleep = defaultSleep, maxPages = 20 } = options;
    const byEndpointId = new Map<string, CatalogEntry>();
    let url: string | null = HIGGSFIELD_PRICING_URL;
    let pages = 0;
    while (url) {
        if (pages >= maxPages) {
            throw new Error(`Higgsfield model sheet: exceeded ${maxPages} pages while a next page remained — refusing to load a silently short list`);
        }
        const json = await fetchOnePage(fetchImpl, url, sleep);
        const { entries, next } = parseHiggsfieldPricingPage(json);
        for (const entry of entries) byEndpointId.set(entry.endpointId, entry);
        url = next;
        pages += 1;
    }
    return Array.from(byEndpointId.values());
}
