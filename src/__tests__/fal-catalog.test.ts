import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseFalModelsPage, shelfFromCatalog, FAL_CATALOG_CATEGORIES } from '@/lib/studio-bridge/catalog/fal-catalog';
import { fetchFalCatalog } from '@/lib/studio-bridge/manifests/fal-catalog-door';
import { GRID } from '@/lib/studio-bridge/grid';

const fixture = JSON.parse(readFileSync(join(process.cwd(), 'src/__tests__/fixtures/fal-models-sample.json'), 'utf8'));
const page1 = fixture.pages[0];
const page2 = fixture.pages[1];

/** A minimal fetch Response stand-in with a `.headers.get` (fetchFalCatalog reads `retry-after` off it). */
function fakeResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
        headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    } as unknown as Response;
}

describe('GRID 5a: fal model sheet -> "To study" shelf (data only)', () => {
    it('parses page 1 of the fixture: drops llm/vision/speech-to-text, counts per medium match', () => {
        const { entries, nextCursor, hasMore } = parseFalModelsPage(page1);
        // page1 raw categories: image-to-image 16, text-to-image 13 -> picture 29
        //                        image-to-video 6 -> video 6
        //                        text-to-audio 1, text-to-speech 1 -> sound 2
        //                        vision 1, speech-to-text 1, llm 1 -> dropped (3)
        expect(entries.filter((e) => e.medium === 'picture').length).toBe(29);
        expect(entries.filter((e) => e.medium === 'video').length).toBe(6);
        expect(entries.filter((e) => e.medium === 'sound').length).toBe(2);
        expect(entries.filter((e) => e.medium === '3d').length).toBe(0);
        expect(entries.length).toBe(37); // 40 raw - 3 dropped (vision/speech-to-text/llm)
        expect(nextCursor).toBe(page1.next_cursor);
        expect(hasMore).toBe(page1.has_more === true);
    });

    it('throws (loud) on a malformed/unknown page shape, never returns []', () => {
        expect(() => parseFalModelsPage(null)).toThrow();
        expect(() => parseFalModelsPage({})).toThrow();
        expect(() => parseFalModelsPage({ models: [{ metadata: { category: 'text-to-image' } }] })).toThrow();
        expect(() => parseFalModelsPage({ models: [{ endpoint_id: 'x' }] })).toThrow();
    });

    it('shelfFromCatalog excludes an endpoint already studied as a fal grid cell, includes an unstudied one', () => {
        const { entries } = parseFalModelsPage(page1);
        const shelf = shelfFromCatalog(entries, GRID);
        const ids = shelf.map((r) => r.endpointId);

        // fal-ai/nano-banana-pro/edit is the fal.ai door's 'nano-banana-pro/edit' cell in the
        // real GRID (fal-nano-banana.ts) — the 'fal-ai/' prefix is dropped by the manifest.
        expect(ids).not.toContain('fal-ai/nano-banana-pro/edit');

        // google/nano-banana-2.1/edit is fal-hosted but not one of OUR fal manifests' model ids
        // — it must land on the shelf, flagged as not yet studied.
        const unstudied = shelf.find((r) => r.endpointId === 'google/nano-banana-2.1/edit');
        expect(unstudied).toBeDefined();
        expect(unstudied?.state).toBe('not proven yet');

        // sorted by medium then name
        for (let i = 1; i < shelf.length; i++) {
            const a = shelf[i - 1];
            const b = shelf[i];
            expect(a.medium <= b.medium).toBe(true);
        }
    });
});

describe('GRID 5b review fix: fetchFalCatalog scopes to our categories, BYOK, honours retry-after', () => {
    it('requests one URL per category (with &category=) and dedupes results by endpointId', async () => {
        const calls: string[] = [];
        const fetchImpl = vi.fn(async (url: string) => {
            calls.push(url);
            // every category sees the SAME fixture page, already fully paged (has_more:false) —
            // exercises the dedupe, not the cursor-chasing (see the next test for that).
            return fakeResponse(200, { ...page1, has_more: false, next_cursor: null });
        });

        const entries = await fetchFalCatalog(fetchImpl as unknown as typeof fetch);

        expect(calls.length).toBe(FAL_CATALOG_CATEGORIES.length);
        for (const url of calls) expect(url).toMatch(/[?&]category=/);
        for (const category of FAL_CATALOG_CATEGORIES) {
            expect(calls.some((u) => u.includes(`category=${encodeURIComponent(category)}`))).toBe(true);
        }
        const ids = entries.map((e) => e.endpointId);
        expect(new Set(ids).size).toBe(ids.length); // identity by id — no duplicate across categories
        expect(entries.length).toBeGreaterThan(0);
    });

    it('follows next_cursor WITHIN each category, sends no Authorization header when no key is given', async () => {
        const calls: string[] = [];
        const fetchImpl = vi.fn(async (url: string) => {
            calls.push(url);
            const page = url.includes('cursor=')
                ? { ...page2, has_more: false, next_cursor: null }
                : { ...page1, has_more: true, next_cursor: 'CURSOR2' };
            return fakeResponse(200, page);
        });

        const entries = await fetchFalCatalog(fetchImpl as unknown as typeof fetch);

        expect(calls.length).toBe(FAL_CATALOG_CATEGORIES.length * 2); // 2 pages per category
        expect(calls.filter((c) => c.includes('cursor=CURSOR2')).length).toBe(FAL_CATALOG_CATEGORIES.length);
        for (const c of calls) expect(c).not.toContain('Authorization');
        // no init object carrying headers at all when keyless
        for (const call of fetchImpl.mock.calls) expect(call.length).toBe(1);
        expect(entries.length).toBeGreaterThan(0);
    });

    it('adds Authorization: Key <falKey> to every request when a key is given, omits it when not', async () => {
        const seen: (RequestInit | undefined)[] = [];
        const withKey = vi.fn(async (_url: string, init?: RequestInit) => {
            seen.push(init);
            return fakeResponse(200, { ...page1, has_more: false, next_cursor: null });
        });
        await fetchFalCatalog(withKey as unknown as typeof fetch, { falKey: 'secret-fal-key' });
        expect(seen.length).toBe(FAL_CATALOG_CATEGORIES.length);
        for (const init of seen) {
            expect((init?.headers as Record<string, string> | undefined)?.Authorization).toBe('Key secret-fal-key');
        }

        const noKey = vi.fn(async (..._args: unknown[]) => fakeResponse(200, { ...page1, has_more: false, next_cursor: null }));
        await fetchFalCatalog(noKey as unknown as typeof fetch);
        for (const call of noKey.mock.calls) expect(call.length).toBe(1); // no init object at all
    });

    it('fetchFalCatalog throws on a non-200 response', async () => {
        const fetchImpl = vi.fn(async () => fakeResponse(500, {}));
        await expect(fetchFalCatalog(fetchImpl as unknown as typeof fetch)).rejects.toThrow(/500/);
    });

    it('fetchFalCatalog throws at maxPages when has_more never goes false', async () => {
        const fetchImpl = vi.fn(async () => fakeResponse(200, { models: [], next_cursor: 'again', has_more: true }));
        await expect(fetchFalCatalog(fetchImpl as unknown as typeof fetch, { maxPages: 3 })).rejects.toThrow(/maxPages|3 pages|has_more/i);
        expect(fetchImpl.mock.calls.length).toBe(3); // dies on the FIRST category — never reaches the rest
    });

    it('honours retry-after once: a 429 then 200 succeeds, sleep is called with retry-after in ms (capped at 60s)', async () => {
        const sleeps: number[] = [];
        const sleep = async (ms: number) => { sleeps.push(ms); };
        let calls = 0;
        const fetchImpl = vi.fn(async () => {
            calls++;
            if (calls === 1) return fakeResponse(429, {}, { 'retry-after': '5' });
            return fakeResponse(200, { ...page1, has_more: false, next_cursor: null });
        });

        const entries = await fetchFalCatalog(fetchImpl as unknown as typeof fetch, { sleep });

        expect(sleeps[0]).toBe(5000);
        expect(entries.length).toBeGreaterThan(0);
    });

    it('caps a huge retry-after at 60s before sleeping', async () => {
        const sleeps: number[] = [];
        const sleep = async (ms: number) => { sleeps.push(ms); };
        let calls = 0;
        const fetchImpl = vi.fn(async () => {
            calls++;
            if (calls === 1) return fakeResponse(429, {}, { 'retry-after': '400' });
            return fakeResponse(200, { ...page1, has_more: false, next_cursor: null });
        });
        await fetchFalCatalog(fetchImpl as unknown as typeof fetch, { sleep });
        expect(sleeps[0]).toBe(60000);
    });

    it('a SECOND 429 (after the one honoured retry) throws the plain rate-limit message, never a bare status', async () => {
        const sleep = async () => {};
        const fetchImpl = vi.fn(async () => fakeResponse(429, {}, { 'retry-after': '7' }));
        await expect(fetchFalCatalog(fetchImpl as unknown as typeof fetch, { sleep }))
            .rejects.toThrow(/fal is rate-limiting the list \(try again in 7 s\)/);
    });
});
