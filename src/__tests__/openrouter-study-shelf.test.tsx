// @vitest-environment jsdom
/* GRID 5c — OpenRouter's model sheets feed the same "To study" shelf as fal. Parser unit tests
   against real trimmed fixtures (src/__tests__/fixtures/openrouter-catalog/) + shelfFromCatalog
   door-isolation + loadStudyShelf's independent fal/OpenRouter failure handling + the UI door
   label. No network, no paid calls. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { renderToStaticMarkup } from 'react-dom/server';

import {
    parseOpenRouterImagesPage, parseOpenRouterModelsPage, parseOpenRouterVideosPage,
} from '@/lib/studio-bridge/catalog/openrouter-catalog';
import { shelfFromCatalog, type CatalogEntry } from '@/lib/studio-bridge/catalog/fal-catalog';
import { fetchOpenRouterCatalog } from '@/lib/studio-bridge/manifests/openrouter-catalog-door';
import { loadStudyShelf, resetStudyShelfCache } from '@/lib/observability/study-shelf';
import { StudyShelf } from '@/app/observability/ModelsView';
import { MENU_MODELS } from '@/lib/menu-models';
import { GRID, type GridRow } from '@/lib/studio-bridge/grid';

const fixtureDir = join(process.cwd(), 'src/__tests__/fixtures/openrouter-catalog');
const videosFixture = JSON.parse(readFileSync(join(fixtureDir, 'videos-sample.json'), 'utf8'));
const imagesFixture = JSON.parse(readFileSync(join(fixtureDir, 'images-sample.json'), 'utf8'));
const modelsFixture = JSON.parse(readFileSync(join(fixtureDir, 'models-sample.json'), 'utf8'));

describe('openrouter-catalog — pure parsers (real trimmed fixtures)', () => {
    it('parses the videos sheet as medium "video"', () => {
        const entries = parseOpenRouterVideosPage(videosFixture);
        expect(entries.length).toBeGreaterThan(0);
        expect(entries.every((e) => e.medium === 'video' && e.door === 'openrouter')).toBe(true);
        expect(entries.every((e) => e.endpointId.length > 0 && e.name.length > 0)).toBe(true);
    });

    it('parses the images sheet as medium "picture"', () => {
        const entries = parseOpenRouterImagesPage(imagesFixture);
        expect(entries.length).toBeGreaterThan(0);
        expect(entries.every((e) => e.medium === 'picture' && e.door === 'openrouter')).toBe(true);
    });

    it('the /models sheet keeps ONLY audio-output rows as "sound" — a text-only chat LLM is dropped', () => {
        const entries = parseOpenRouterModelsPage(modelsFixture);
        expect(entries.length).toBeGreaterThan(0);
        expect(entries.every((e) => e.medium === 'sound' && e.door === 'openrouter')).toBe(true);

        const rawRows = modelsFixture.data as Array<{ id: string; architecture?: { output_modalities?: string[] } }>;
        const textOnlyIds = rawRows.filter((m) => m.architecture?.output_modalities?.join(',') === 'text').map((m) => m.id);
        expect(textOnlyIds.length).toBeGreaterThan(0); // the fixture really does carry a chat-only row to prove the drop
        const keptIds = entries.map((e) => e.endpointId);
        for (const id of textOnlyIds) expect(keptIds).not.toContain(id);

        const audioOutIds = rawRows.filter((m) => m.architecture?.output_modalities?.includes('audio')).map((m) => m.id);
        for (const id of audioOutIds) expect(keptIds).toContain(id);
    });
});

const openRouterRow = (endpointId: string, name: string): CatalogEntry => ({
    door: 'openrouter', endpointId, name, medium: 'video', category: 'video', status: 'active', retiresAt: null, replacement: null, description: '',
});
const falRow = (endpointId: string, name: string): CatalogEntry => ({
    door: 'fal', endpointId, name, medium: 'video', category: 'video', status: 'active', retiresAt: null, replacement: null, description: '',
});

const fakeGrid = (rowId: string, name: string, doorName: string, doorModelId: string): GridRow[] => [{
    rowId, name, maker: doorName,
    cells: [{
        door: { manifestId: `${doorName}-fake`, doorName, keyField: 'fakeKey' },
        doorModelId, menuId: `${doorName}-fake|${doorModelId}`, jobs: [], price: null, except: [], proven: false, wired: false, sourceIndex: 0,
    }],
}];

describe('shelfFromCatalog — door isolation (GRID 5c)', () => {
    it('drops an OpenRouter entry already a cell on an OpenRouter door; the SAME id on fal is kept', () => {
        const grid = fakeGrid('studied-video', 'Studied Video', 'OpenRouter', 'studied/model');
        const entries = [
            openRouterRow('studied/model', 'Studied Model'), // already a cell on the OpenRouter door — dropped
            openRouterRow('fresh/model', 'Fresh Model'), // not a cell anywhere — kept
            falRow('studied/model', 'Studied Model (fal)'), // same id, but on fal's OWN door — fal has no cell for it — kept
        ];
        const shelf = shelfFromCatalog(entries, grid);
        const ids = shelf.map((r) => `${r.door}:${r.endpointId}`);
        expect(ids).not.toContain('openrouter:studied/model');
        expect(ids).toContain('openrouter:fresh/model');
        expect(ids).toContain('fal:studied/model'); // other door, not hidden by the OpenRouter cell
    });

    it('every shelf row is state "not proven yet"; none of these ids are in MENU_MODELS', () => {
        const entries = [openRouterRow('never/studied', 'Never Studied')];
        const shelf = shelfFromCatalog(entries, GRID);
        expect(shelf.every((r) => r.state === 'not proven yet')).toBe(true);
        const menuIds = new Set((MENU_MODELS as readonly { modelId?: string; id?: string }[]).map((m) => m.modelId ?? m.id));
        for (const row of shelf) expect(menuIds.has(row.endpointId)).toBe(false);
    });
});

describe('fetchOpenRouterCatalog — door file (mocked fetch)', () => {
    it('fetches all three sheets and maps them to the shared CatalogEntry shape', async () => {
        const f = vi.fn(async (url: string) => {
            if (url.includes('/videos/models')) return new Response(JSON.stringify(videosFixture), { status: 200 });
            if (url.includes('/images/models')) return new Response(JSON.stringify(imagesFixture), { status: 200 });
            return new Response(JSON.stringify(modelsFixture), { status: 200 });
        });
        const entries = await fetchOpenRouterCatalog(f as unknown as typeof fetch);
        expect(entries.some((e) => e.medium === 'video')).toBe(true);
        expect(entries.some((e) => e.medium === 'picture')).toBe(true);
        expect(entries.some((e) => e.medium === 'sound')).toBe(true);
        expect(entries.every((e) => e.door === 'openrouter')).toBe(true);
    });

    it('a non-200 throws a loud plain error naming OpenRouter + status', async () => {
        const f = vi.fn(async () => new Response('down', { status: 503 }));
        await expect(fetchOpenRouterCatalog(f as unknown as typeof fetch)).rejects.toThrow(/OpenRouter .* 503/);
    });
});

describe('loadStudyShelf — fal and OpenRouter load independently (GRID 5c)', () => {
    const emptyFal = () => new Response(JSON.stringify({ models: [], has_more: false, next_cursor: null }), { status: 200 });
    beforeEach(() => resetStudyShelfCache());

    it('fal fails, OpenRouter OK → OpenRouter rows + an error naming fal', async () => {
        const f = vi.fn(async (url: string) => {
            if (url.includes('openrouter.ai')) {
                if (url.includes('/videos/models')) return new Response(JSON.stringify(videosFixture), { status: 200 });
                if (url.includes('/images/models')) return new Response(JSON.stringify(imagesFixture), { status: 200 });
                return new Response(JSON.stringify(modelsFixture), { status: 200 });
            }
            return new Response('down', { status: 503 });
        });
        const r = await loadStudyShelf(f as unknown as typeof fetch, 0);
        expect(r.toStudy.some((row) => row.door === 'openrouter')).toBe(true);
        expect(r.toStudy.some((row) => row.door === 'fal')).toBe(false);
        expect(r.toStudyError).toContain("fal's model list did not load:");
    });

    it('OpenRouter fails, fal OK → fal rows + an error naming OpenRouter', async () => {
        const f = vi.fn(async (url: string) => {
            if (url.includes('openrouter.ai')) return new Response('down', { status: 503 });
            return emptyFal();
        });
        const r = await loadStudyShelf(f as unknown as typeof fetch, 0);
        expect(r.toStudy.some((row) => row.door === 'openrouter')).toBe(false);
        expect(r.toStudyError).toContain("OpenRouter's model list did not load:");
    });
});

describe('StudyShelf UI — OpenRouter door label (GRID 5c)', () => {
    it('shows "via OpenRouter" for an OpenRouter row (reads the door field, never hard-coded)', () => {
        const rows = [{ ...openRouterRow('x/y', 'X Model'), state: 'not proven yet' as const }];
        const html = renderToStaticMarkup(<StudyShelf rows={rows} initialOpen />);
        expect(html).toContain('via OpenRouter');
    });
});
