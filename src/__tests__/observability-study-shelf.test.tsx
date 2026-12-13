// @vitest-environment jsdom
/* GRID 5b — the "To study" shelf on the owner's Models page.
   Static renders (react-dom/server renderToStaticMarkup) of the PURE StudyShelf + the matrix with a shelf;
   the server loader is driven with a mocked fetch (fal fixture) — no network, no paid calls. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json', Authorization: 'Bearer t' }) }));
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => ({}) }));

import { StudyShelf, ModelsMatrix, studyRowsFor, closingDay } from '@/app/observability/ModelsView';
import { buildModelMatrix } from '@/lib/observability/model-matrix';
import { loadStudyShelf, resetStudyShelfCache, STUDY_SHELF_TTL_MS } from '@/lib/observability/study-shelf';
import type { StudyShelfRow } from '@/lib/studio-bridge/catalog/fal-catalog';
import { GRID } from '@/lib/studio-bridge/grid';
import { FILTER_STORE_KEY } from '@/lib/observability/model-page-filter';
// models-page-filters: the page remembers filters per tab in localStorage — every test starts clean.
beforeEach(() => { globalThis.localStorage?.removeItem?.(FILTER_STORE_KEY); });

const row = (endpointId: string, name: string, medium: StudyShelfRow['medium'], retiresAt: string | null = null): StudyShelfRow => ({
    door: 'fal', endpointId, name, medium, category: 'x', status: 'active', retiresAt, replacement: null, description: '', state: 'not proven yet',
});
const ROWS: StudyShelfRow[] = [
    row('fal-ai/alpha-video', 'Alpha Video', 'video'),
    row('fal-ai/beta-image', 'Beta Image', 'picture', '2026-12-01T00:00:00.000Z'),
    row('fal-ai/gamma-audio', 'Gamma Audio', 'sound'),
];
const doc = (s: string) => { const d = document.createElement('div'); d.innerHTML = s; return d; };

describe('StudyShelf — static render', () => {
    it('is collapsed by default and titled "To study (3)"', () => {
        const d = doc(renderToStaticMarkup(<StudyShelf rows={ROWS} />));
        expect(d.querySelector('.mx-study-title')!.textContent).toContain('To study (3)');
        expect(d.querySelectorAll('[data-study-row]').length).toBe(0);
        expect(d.querySelector('[data-study-error]')).toBeNull();
    });

    it('open: plain rows with name, kind, via fal.ai, not proven yet, and the closing date', () => {
        const d = doc(renderToStaticMarkup(<StudyShelf rows={ROWS} initialOpen />));
        const rows = [...d.querySelectorAll('[data-study-row]')];
        expect(rows.length).toBe(3);
        const text = d.textContent!;
        expect(text).toContain('To study (3)');
        expect(text).toContain('Alpha Video · Video · via fal.ai · not proven yet');
        expect(text).toContain('Gamma Audio · Sound');
        expect(rows[1].textContent).toContain('Picture');
        expect(rows[1].textContent).toContain('closing 1 Dec 2026');
        expect(rows[0].textContent).not.toContain('closing');
        expect(d.querySelectorAll('[data-study-row] button').length).toBe(0); // never a menu choice / add button
    });

    it('shows the plain error line when toStudyError is set (never a silent empty shelf)', () => {
        const d = doc(renderToStaticMarkup(<StudyShelf rows={[]} error="fal's model list did not load: fal model sheet answered 503" />));
        expect(d.querySelector('.mx-study-title')!.textContent).toContain('To study (0)');
        expect(d.querySelector('[data-study-error]')!.textContent).toBe("fal's model list did not load: fal model sheet answered 503");
    });

    it('follows the page kind filter', () => {
        expect(studyRowsFor(ROWS, 'video').map((r) => r.name)).toEqual(['Alpha Video']);
        expect(studyRowsFor(ROWS, 'pictures').map((r) => r.name)).toEqual(['Beta Image']);
        expect(studyRowsFor(ROWS, 'sound').map((r) => r.name)).toEqual(['Gamma Audio']);
        expect(studyRowsFor(ROWS, 'finishing')).toEqual([]);
        expect(studyRowsFor(ROWS, 'study').length).toBe(3);
        expect(closingDay('2026-12-01')).toBe('1 Dec 2026');
    });

    it('the matrix draws the shelf below it (filtered by kind) and counts all in the summary', () => {
        const matrix = buildModelMatrix(GRID, '2026-11-07');
        const html = renderToStaticMarkup(
            <ModelsMatrix data={{ grid: [], matrix, grades: [], gradesReady: true }} held={{}} today="2026-11-07" initialKind="video"
                onScore={() => {}} onNote={() => {}} onRecommend={() => {}} study={{ toStudy: ROWS }} />,
        );
        const d = doc(html);
        expect(d.querySelector('.mx-study-title')!.textContent).toContain('To study (1)');
        expect(d.querySelector('[data-kindtab="study"]')!.textContent).toContain('3');
        // shelf sits after the matrix table
        expect(html.indexOf('data-study')).toBeGreaterThan(html.indexOf('class="mx"'));
        const onStudyTab = doc(renderToStaticMarkup(
            <ModelsMatrix data={{ grid: [], matrix, grades: [], gradesReady: true }} held={{}} today="2026-11-07" initialKind="study"
                onScore={() => {}} onNote={() => {}} onRecommend={() => {}} study={{ toStudy: ROWS }} />,
        ));
        expect(onStudyTab.querySelectorAll('[data-study-row]').length).toBe(3);
    });
});

describe('study-shelf loader (server) — mocked fal sheet', () => {
    const fixture = JSON.parse(readFileSync(join(process.cwd(), 'src/__tests__/fixtures/fal-models-sample.json'), 'utf8'));
    const pages = fixture.pages as unknown[];
    // GRID 5c/5d: loadStudyShelf now ALSO calls OpenRouter's and Higgsfield's (independent)
    // doors — these tests are scoped to fal behaviour only, so OpenRouter's three sheets and
    // Higgsfield's one sheet always answer a trivial empty 200 here (never touching the fal
    // assertions below). OpenRouter's/Higgsfield's OWN success/failure paths are covered in
    // openrouter-study-shelf.test.tsx / higgsfield-study-shelf.test.tsx.
    const emptyOpenRouter = () => new Response(JSON.stringify({ data: [] }), { status: 200 });
    const emptyHiggsfield = () => new Response(JSON.stringify({ count: 0, next: null, previous: null, results: [] }), { status: 200 });
    const ok = () => vi.fn(async (url: string) => {
        if (url.includes('openrouter.ai')) return emptyOpenRouter();
        if (url.includes('dash.higgsfield.ai')) return emptyHiggsfield();
        return new Response(JSON.stringify(url.includes('cursor=')
            ? { ...(pages[1] as object), has_more: false, next_cursor: null }
            : { ...(pages[0] as object), has_more: true, next_cursor: 'CURSOR2' }), { status: 200 });
    });
    const falDown = () => vi.fn(async (url: string) => {
        if (url.includes('openrouter.ai')) return emptyOpenRouter();
        if (url.includes('dash.higgsfield.ai')) return emptyHiggsfield();
        return new Response('down', { status: 503 });
    });
    beforeEach(() => resetStudyShelfCache());

    it('builds the shelf, then serves it from memory for 1 hour', async () => {
        const f = ok();
        const a = await loadStudyShelf(f as unknown as typeof fetch, 1000);
        expect(a.toStudyError).toBeUndefined();
        expect(a.toStudy.length).toBeGreaterThan(0);
        expect(a.toStudy.every((r) => r.state === 'not proven yet')).toBe(true);
        const calls = f.mock.calls.length;
        await loadStudyShelf(f as unknown as typeof fetch, 1000 + STUDY_SHELF_TTL_MS - 1);
        expect(f.mock.calls.length).toBe(calls);
        await loadStudyShelf(f as unknown as typeof fetch, 1000 + STUDY_SHELF_TTL_MS);
        expect(f.mock.calls.length).toBe(calls * 2);
    });

    it('a fal failure with NO prior good load = empty list + a plain reason (and is not cached)', async () => {
        const bad = falDown();
        const r = await loadStudyShelf(bad as unknown as typeof fetch, 0);
        expect(r.toStudy).toEqual([]);
        expect(r.toStudyError).toBe("fal's model list did not load: fal model sheet answered 503");
        const again = await loadStudyShelf(ok() as unknown as typeof fetch, 1);
        expect(again.toStudyError).toBeUndefined();
    });

    it('GRID 5b review fix: a good load, then a reload past TTL that fails, returns the OLD rows + toStudyError (never an empty shelf)', async () => {
        const good = await loadStudyShelf(ok() as unknown as typeof fetch, 1000);
        expect(good.toStudyError).toBeUndefined();
        expect(good.toStudy.length).toBeGreaterThan(0);

        const bad = falDown();
        const stale = await loadStudyShelf(bad as unknown as typeof fetch, 1000 + STUDY_SHELF_TTL_MS);

        expect(stale.toStudy).toEqual(good.toStudy); // the last-good shelf, not an empty one
        expect(stale.toStudyError).toMatch(/^showing the list from .+; fal's list did not refresh: fal model sheet answered 503$/);

        // and a later GOOD reload clears the error and refreshes normally
        const recovered = await loadStudyShelf(ok() as unknown as typeof fetch, 1000 + STUDY_SHELF_TTL_MS + 1);
        expect(recovered.toStudyError).toBeUndefined();
    });
});
