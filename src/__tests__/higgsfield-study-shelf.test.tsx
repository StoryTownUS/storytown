// @vitest-environment jsdom
/* GRID 5d — Higgsfield's model sheet feeds the same "To study" shelf as fal + OpenRouter.
   Parser unit tests against a real trimmed fixture (src/__tests__/fixtures/higgsfield-catalog/)
   + shelfFromCatalog door-isolation (incl. the model_slug vs manifest-endpoint-id mismatch —
   Genjutsu / Cinema Studio / Soul 2) + loadStudyShelf's THREE independent provider failures +
   the UI door label. No network, no paid calls. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { renderToStaticMarkup } from 'react-dom/server';

import { parseHiggsfieldPricingPage } from '@/lib/studio-bridge/catalog/higgsfield-catalog';
import { shelfFromCatalog, type CatalogEntry } from '@/lib/studio-bridge/catalog/fal-catalog';
import { fetchHiggsfieldCatalog } from '@/lib/studio-bridge/manifests/higgsfield-catalog-door';
import { loadStudyShelf, resetStudyShelfCache } from '@/lib/observability/study-shelf';
import { StudyShelf } from '@/app/observability/ModelsView';
import { MENU_MODELS } from '@/lib/menu-models';
import { GRID, type GridRow } from '@/lib/studio-bridge/grid';

const fixtureDir = join(process.cwd(), 'src/__tests__/fixtures/higgsfield-catalog');
const page1Fixture = JSON.parse(readFileSync(join(fixtureDir, 'pricing-page1.json'), 'utf8'));

describe('higgsfield-catalog — pure parser (real trimmed fixture)', () => {
    it('parses the pricing sheet: right medium per row, unknown output type dropped, next kept', () => {
        const { entries, next } = parseHiggsfieldPricingPage(page1Fixture);
        expect(next).toBe(page1Fixture.next);
        expect(entries.every((e) => e.door === 'higgsfield')).toBe(true);

        const seedance = entries.find((e) => e.endpointId === 'bytedance-seedance-2-5');
        expect(seedance?.medium).toBe('video');
        const marketingStudio = entries.find((e) => e.endpointId === 'marketing-studio-image');
        expect(marketingStudio?.medium).toBe('picture');

        // the synthetic row with output_types: ['3d'] (no mapped medium) must be dropped
        expect(entries.some((e) => e.endpointId === 'synthetic-unmapped-output-TEST-ONLY')).toBe(false);
        expect(entries.length).toBe(page1Fixture.results.length - 1);
    });

    it('carries modeSlugs for the already-studied check (Genjutsu, Cinema Studio, Soul 2)', () => {
        const { entries } = parseHiggsfieldPricingPage(page1Fixture);
        const genjutsu = entries.find((e) => e.endpointId === 'genjutsu');
        expect(genjutsu?.modeSlugs).toContain('higgsfield/genjutsu/motion-transfer/v1.0');
        const cinemaStudio = entries.find((e) => e.endpointId === 'higgsfield/cinema-studio/4.0');
        expect(cinemaStudio?.modeSlugs).toContain('higgsfield/cinema-studio/4.0');
        const soul2 = entries.find((e) => e.endpointId === 'soul-2');
        expect(soul2?.modeSlugs).toContain('higgsfield-ai/soul/v2/standard');
    });
});

const higgsfieldRow = (endpointId: string, name: string, modeSlugs: string[] = []): CatalogEntry => ({
    door: 'higgsfield', endpointId, name, medium: 'video', category: 'video', status: 'available', retiresAt: null, replacement: null, description: '', modeSlugs,
});
const falRow = (endpointId: string, name: string): CatalogEntry => ({
    door: 'fal', endpointId, name, medium: 'video', category: 'video', status: 'active', retiresAt: null, replacement: null, description: '',
});

describe('shelfFromCatalog — Higgsfield door isolation + modeSlugs match (GRID 5d)', () => {
    it('drops a Higgsfield entry already a cell on the Higgsfield door — model_slug "genjutsu" vs manifest id "higgsfield/genjutsu/motion-transfer/v1.0"', () => {
        const genjutsu = GRID.flatMap((r) => r.cells).find((c) => c.doorModelId === 'higgsfield/genjutsu/motion-transfer/v1.0');
        expect(genjutsu).toBeTruthy(); // sanity: the real GRID really does have this cell today

        const entries = [
            higgsfieldRow('genjutsu', 'Genjutsu', ['higgsfield/genjutsu/motion-transfer/v1.0', 'higgsfield/genjutsu/object-swap/v1.0']),
            higgsfieldRow('genjutsu-light', 'Genjutsu Light', ['higgsfield/genjutsu-light/v1.0']), // NOT a cell — kept
            falRow('genjutsu', 'Genjutsu (fal)'), // same model_slug, but fal has no cell for it — kept
        ];
        const shelf = shelfFromCatalog(entries, GRID);
        const ids = shelf.map((r) => `${r.door}:${r.endpointId}`);
        expect(ids).not.toContain('higgsfield:genjutsu');
        expect(ids).toContain('higgsfield:genjutsu-light');
        expect(ids).toContain('fal:genjutsu');
    });

    it('drops Soul 2 (model_slug "soul-2" vs manifest id "higgsfield-ai/soul/v2/standard" — no substring overlap)', () => {
        const entries = [higgsfieldRow('soul-2', 'Soul 2', ['higgsfield-ai/soul/v2/standard', 'higgsfield-ai/soul/v2/image-to-image'])];
        const shelf = shelfFromCatalog(entries, GRID);
        expect(shelf.map((r) => r.endpointId)).not.toContain('soul-2');
    });

    it('drops Cinema Studio (model_slug equals the manifest id exactly)', () => {
        const entries = [higgsfieldRow('higgsfield/cinema-studio/4.0', 'Cinema Studio', ['higgsfield/cinema-studio/4.0'])];
        const shelf = shelfFromCatalog(entries, GRID);
        expect(shelf.map((r) => r.endpointId)).not.toContain('higgsfield/cinema-studio/4.0');
    });

    it('every shelf row is state "not proven yet"; no Higgsfield shelf id appears in MENU_MODELS', () => {
        const entries = [higgsfieldRow('never-studied', 'Never Studied', ['higgsfield/never-studied/v1.0'])];
        const shelf = shelfFromCatalog(entries, GRID);
        expect(shelf.every((r) => r.state === 'not proven yet')).toBe(true);
        const menuIds = new Set((MENU_MODELS as readonly { modelId?: string; id?: string }[]).map((m) => m.modelId ?? m.id));
        for (const row of shelf) expect(menuIds.has(row.endpointId)).toBe(false);
    });
});

describe('fetchHiggsfieldCatalog — door file (mocked fetch)', () => {
    it('follows next across pages and maps to the shared CatalogEntry shape', async () => {
        const page2 = { count: 1, next: null, previous: null, results: [] };
        const f = vi.fn(async (url: string) => {
            if (url.includes('page=2')) return new Response(JSON.stringify(page2), { status: 200 });
            return new Response(JSON.stringify(page1Fixture), { status: 200 });
        });
        const entries = await fetchHiggsfieldCatalog(f as unknown as typeof fetch);
        expect(entries.every((e) => e.door === 'higgsfield')).toBe(true);
        expect(entries.some((e) => e.medium === 'video')).toBe(true);
        expect(entries.some((e) => e.medium === 'picture')).toBe(true);
        expect(f).toHaveBeenCalledTimes(2); // followed the real fixture's `next` once, then stopped
    });

    it('a non-200 throws a loud plain error naming Higgsfield + status', async () => {
        const f = vi.fn(async () => new Response('down', { status: 503 }));
        await expect(fetchHiggsfieldCatalog(f as unknown as typeof fetch)).rejects.toThrow(/Higgsfield .* 503/);
    });

    it('honours a 429 retry-after once, then succeeds', async () => {
        let calls = 0;
        const f = vi.fn(async () => {
            calls += 1;
            if (calls === 1) return new Response('slow down', { status: 429, headers: { 'retry-after': '1' } });
            return new Response(JSON.stringify({ count: 0, next: null, previous: null, results: [] }), { status: 200 });
        });
        const entries = await fetchHiggsfieldCatalog(f as unknown as typeof fetch, { sleep: async () => {} });
        expect(entries).toEqual([]);
        expect(calls).toBe(2);
    });
});

describe('loadStudyShelf — Higgsfield loads independently alongside fal + OpenRouter (GRID 5d)', () => {
    const emptyFal = () => new Response(JSON.stringify({ models: [], has_more: false, next_cursor: null }), { status: 200 });
    const emptyOpenRouterLike = () => new Response(JSON.stringify({ data: [] }), { status: 200 });
    beforeEach(() => resetStudyShelfCache());

    it('Higgsfield fails, fal + OpenRouter OK → their rows + an error naming Higgsfield', async () => {
        const f = vi.fn(async (url: string) => {
            if (url.includes('dash.higgsfield.ai')) return new Response('down', { status: 503 });
            if (url.includes('openrouter.ai')) return emptyOpenRouterLike();
            return emptyFal();
        });
        const r = await loadStudyShelf(f as unknown as typeof fetch, 0);
        expect(r.toStudy.some((row) => row.door === 'higgsfield')).toBe(false);
        expect(r.toStudyError).toContain("Higgsfield's model list did not load:");
    });

    it('all three OK (Higgsfield fixture) → rows from all three doors, no error', async () => {
        const page2 = { count: 1, next: null, previous: null, results: [] };
        const f = vi.fn(async (url: string) => {
            if (url.includes('dash.higgsfield.ai')) {
                if (url.includes('page=2')) return new Response(JSON.stringify(page2), { status: 200 });
                return new Response(JSON.stringify(page1Fixture), { status: 200 });
            }
            if (url.includes('openrouter.ai')) return emptyOpenRouterLike();
            return emptyFal();
        });
        const r = await loadStudyShelf(f as unknown as typeof fetch, 0);
        expect(r.toStudy.some((row) => row.door === 'higgsfield')).toBe(true);
        expect(r.toStudyError).toBeUndefined();
    });
});

describe('StudyShelf UI — Higgsfield door label (GRID 5d)', () => {
    it('shows "via Higgsfield" for a Higgsfield row (reads the door field, never hard-coded)', () => {
        const rows = [{ ...higgsfieldRow('x/y', 'X Model'), state: 'not proven yet' as const }];
        const html = renderToStaticMarkup(<StudyShelf rows={rows} initialOpen />);
        expect(html).toContain('via Higgsfield');
    });
});
