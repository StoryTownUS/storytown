/** GRID 5c — the ONE file allowed to call OpenRouter's catalog endpoints.
 *
 *  `manifests/` is the lock's home for maker hosts, but this is NOT a generation door — it is
 *  never registered in `registry.ts`. It exists only so the URLs for OpenRouter's catalog live
 *  in the one place `check:bridge` already expects maker calls to live (same pattern as
 *  `fal-catalog-door.ts`).
 *
 *  Keyless public GETs — no pagination (unlike fal's sheet: OpenRouter returns each full sheet
 *  as one `{ data: [...] }` response, confirmed against a real fetch of all three endpoints
 *  2026-11-07, no `next_cursor`/`has_more` field on any of them). A 429 is honoured ONCE per
 *  request: read `retry-after` (seconds, capped at 60s), sleep, retry; a second 429 throws a
 *  plain rate-limit message instead of a bare status code. A non-200 throws a loud plain error
 *  naming OpenRouter + status (never a silently short list).
 */

import type { CatalogEntry } from '../catalog/types';
import { parseOpenRouterImagesPage, parseOpenRouterModelsPage, parseOpenRouterVideosPage } from '../catalog/openrouter-catalog';

const OPENROUTER_VIDEOS_URL = 'https://openrouter.ai/api/v1/videos/models';
const OPENROUTER_IMAGES_URL = 'https://openrouter.ai/api/v1/images/models';
const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
/** OpenRouter's own `retry-after` — cap how long we'll ever wait for one retry so a single stuck
 *  sheet can't stall the whole shelf load for minutes (same cap as the fal door). */
const MAX_RETRY_AFTER_S = 60;

export interface FetchOpenRouterCatalogOptions {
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

async function fetchOneSheet(
    fetchImpl: typeof fetch,
    url: string,
    sheetName: string,
    sleep: (ms: number) => Promise<void>,
): Promise<unknown> {
    let res = await fetchImpl(url);
    if (res.status === 429) {
        const waitS = retryAfterSeconds(res);
        await sleep(waitS * 1000);
        res = await fetchImpl(url);
        if (res.status === 429) {
            throw new Error(`OpenRouter ${sheetName} sheet: OpenRouter is rate-limiting the list (try again in ${waitS} s)`);
        }
    }
    if (!res.ok) {
        throw new Error(`OpenRouter ${sheetName} sheet answered ${res.status}`);
    }
    return res.json();
}

/** Fetch OpenRouter's picture/video/sound catalog across its three public sheets. Throws (loud)
 *  on a non-200 response from any sheet (after one honoured retry-after retry) — NEVER silently
 *  returns a short list. Identity = `endpointId`; a model appearing on more than one sheet (not
 *  expected — video/image/model ids don't overlap) is deduped by the LAST sheet fetched. */
export async function fetchOpenRouterCatalog(fetchImpl: typeof fetch = fetch, options: FetchOpenRouterCatalogOptions = {}): Promise<CatalogEntry[]> {
    const { sleep = defaultSleep } = options;
    const [videosJson, imagesJson, modelsJson] = await Promise.all([
        fetchOneSheet(fetchImpl, OPENROUTER_VIDEOS_URL, 'video', sleep),
        fetchOneSheet(fetchImpl, OPENROUTER_IMAGES_URL, 'image', sleep),
        fetchOneSheet(fetchImpl, OPENROUTER_MODELS_URL, 'model', sleep),
    ]);
    const byEndpointId = new Map<string, CatalogEntry>();
    for (const entry of [
        ...parseOpenRouterVideosPage(videosJson),
        ...parseOpenRouterImagesPage(imagesJson),
        ...parseOpenRouterModelsPage(modelsJson),
    ]) {
        byEndpointId.set(entry.endpointId, entry);
    }
    return Array.from(byEndpointId.values());
}
