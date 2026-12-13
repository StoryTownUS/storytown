// @vitest-environment jsdom
/* GRID 4f — the Models tab is ONE matrix (models × doors, kind tabs, tool filter, detail row).
   Static renders use react-dom/server renderToStaticMarkup on the REAL matrix (built from GRID);
   the click tests drive ModelsView against a fake /api/observability/models (fetch mocked) that
   holds the grades, so each click is a real POST + re-load round trip through model-grades-actions. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json', Authorization: 'Bearer t' }) }));
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ falKey: 'fal-xxx', openrouterKey: '' }) }));

import { ModelsView, ModelsMatrix, heldKeysFromConfig, type HeldKeys } from '@/app/observability/ModelsView';
import { OBS_TABS } from '@/app/observability/ObservabilityClient';
import * as actions from '@/lib/observability/model-grades-actions';
import type { ModelGrade, ModelsData } from '@/lib/observability/model-grades-actions';
import { buildModelMatrix, matrixCellTruth, type MatrixKind } from '@/lib/observability/model-matrix';
import { GRID } from '@/lib/studio-bridge/grid';
import { FILTER_STORE_KEY } from '@/lib/observability/model-page-filter';
// models-page-filters: the page remembers filters per tab in localStorage — every test starts clean.
beforeEach(() => { globalThis.localStorage?.removeItem?.(FILTER_STORE_KEY); });

const TODAY = '2026-11-07';
const MATRIX = buildModelMatrix(GRID, TODAY);
const data = (over: Partial<ModelsData> = {}): ModelsData => ({ grid: [], matrix: MATRIX, grades: [], gradesReady: true, ...over });
const noop = () => {};
const html = (props: Partial<Parameters<typeof ModelsMatrix>[0]> = {}, held: HeldKeys = { falKey: true }) =>
    renderToStaticMarkup(<ModelsMatrix data={data()} held={held} today={TODAY} onScore={noop} onNote={noop} onRecommend={noop} {...props} />);
const doc = (s: string) => { const d = document.createElement('div'); d.innerHTML = s; return d; };

describe('Models matrix — static render', () => {
    it('is still the 4th tab', () => {
        expect(OBS_TABS.map((t) => t.id)).toEqual(['ad', 'conversations', 'guests', 'models', 'authorship', 'runmap', 'xray']);
    });

    it('renders one row per GRID row per kind (older ones folded into "Older (n)")', () => {
        for (const k of ['video', 'pictures', 'sound', 'finishing'] as MatrixKind[]) {
            const view = MATRIX.kinds.find((v) => v.kind === k)!;
            const d = doc(html({ initialKind: k }));
            const shown = [...d.querySelectorAll('[data-row]')].map((e) => e.getAttribute('data-row'));
            expect(new Set(shown).size).toBe(shown.length);
            const folded = [...d.querySelectorAll('.mx-older .mx-link')].reduce((n, e) => n + Number(/Older \((\d+)\)/.exec(e.textContent ?? '')![1]), 0);
            expect(shown.length + folded).toBe(view.rows.length);
            expect(shown.sort()).toEqual(view.rows.filter((r) => !r.older).map((r) => r.rowId).sort());
        }
    });

    it('GRID-HONEST: a door header says "key in this browser" / "no key in this browser", tooltip: keys stay in each browser', () => {
        const d = doc(html({}, { falKey: true }));
        expect(d.querySelector('[data-col="falKey"]')!.textContent).toContain('key in this browser');
        expect(d.querySelector('[data-col="falKey"]')!.textContent).not.toContain('no key in this browser');
        const or = d.querySelector('[data-col="openrouterKey"]')!;
        expect(or.textContent).toContain('no key in this browser');
        expect(or.getAttribute('title')).toBe('Keys stay in each browser — Settings → Keys');
        expect(doc(html({}, {})).querySelector('[data-col="falKey"]')!.textContent).toContain('no key in this browser');
    });

    it('key bag reads strings from the provider config (empty = no key)', () => {
        expect(heldKeysFromConfig({ falKey: 'x', openrouterKey: ' ', comfyEnabled: true })).toEqual({ falKey: true, openrouterKey: false, comfyEnabled: true });
    });

    it('the tool filter greys a model without that job, and the cells that can not do it', () => {
        const view = MATRIX.kinds.find((v) => v.kind === 'video')!;
        const tool = 'first-last-frame' as const;
        const without = view.rows.find((r) => !r.older && !r.jobs.includes(tool))!;
        const withIt = view.rows.find((r) => !r.older && r.jobs.includes(tool))!;
        const d = doc(html({ initialTool: tool }));
        expect(d.querySelector(`[data-row="${without.rowId}"]`)!.className).toContain('mx-row--dim');
        expect(d.querySelector(`[data-row="${withIt.rowId}"]`)!.className).not.toContain('mx-row--dim');
        expect(d.textContent).toContain("greyed = can't do First + last frame there");
        // a door of a doing-row that can't do it is greyed on its own
        const partial = view.rows.find((r) => !r.older && r.jobs.includes(tool) && Object.values(r.cells).some((c) => !c.jobs.includes(tool)));
        if (partial) {
            const colId = Object.values(partial.cells).find((c) => !c.jobs.includes(tool))!.colId;
            expect(d.querySelector(`[data-cell="${partial.rowId}|${colId}"]`)!.className).toContain('mx-td--dim');
        }
    });

    it('Seedance 2.0 shows fal + OpenRouter, each with its own Bridge price (cellTruth priceLabel)', () => {
        const d = doc(html());
        const fal = d.querySelector('[data-cell="seedance-2-0|falKey"]')!.textContent!;
        const or = d.querySelector('[data-cell="seedance-2-0|openrouterKey"]')!.textContent!;
        const row = MATRIX.kinds[0].rows.find((r) => r.rowId === 'seedance-2-0')!;
        const ctx = { keyBag: new Set(['falKey']), gpuReachable: false, today: TODAY };
        expect(fal).toMatch(/\$\d/);
        expect(or).toMatch(/\$\d/);
        expect(fal).toContain(matrixCellTruth(row.cells.falKey, ctx).priceLabel);
        expect(or).toContain(matrixCellTruth(row.cells.openrouterKey, ctx).priceLabel);
        // GRID-HONEST: no proof on file for fal-seedance|seedance-2.0 → "not tested yet", never "proven".
        expect(fal).toContain(matrixCellTruth(row.cells.falKey, ctx).label);
        expect(or).toContain('add your OpenRouter key to use');
    });

    it('GRID-HONEST: a proven cell without its key says "proven · add your <door> key to use"', () => {
        const ctx = { keyBag: new Set<string>(), gpuReachable: false, today: TODAY };
        const v = MATRIX.kinds[0];
        const r = v.rows.find((x) => !x.older && Object.values(x.cells).some((c) => !c.facts[0].gpu && c.facts.some((f) => f.proven)))!;
        const c = Object.values(r.cells).find((x) => !x.facts[0].gpu && x.facts.some((f) => f.proven))!;
        const t = matrixCellTruth(c, ctx);
        expect(t.usable).toBe(false);
        expect(t.label).toMatch(/^proven · add your .+ key to use$/);
        const cell = doc(html({}, {})).querySelector(`[data-cell="${r.rowId}|${c.colId}"]`)!;
        expect(cell.textContent).toContain(t.label);
        expect(cell.getAttribute('data-usable')).toBe('no');
    });

    it('GRID-HONEST: GPU rows sit in "Your GPU (ComfyUI)" at the bottom, "your GPU time", "GPU not connected" while it does not answer', () => {
        const d = doc(html({ gpuReachable: false }));
        const groups = [...d.querySelectorAll('tr.mx-grp')].map((e) => e.textContent ?? '');
        expect(groups.at(-1)).toContain('Your GPU (ComfyUI)');
        expect(d.textContent).not.toMatch(/\bFree\b/);
        const gpuCells = [...d.querySelectorAll('[data-cell]')].filter((e) => (e.textContent ?? '').includes('your GPU time'));
        expect(gpuCells.length).toBeGreaterThan(0);
        for (const e of gpuCells) expect(e.getAttribute('data-usable')).toBe('no');
        expect(d.textContent).toContain('GPU not connected');
    });

    it('a door that does not sell the model shows "—"', () => {
        const view = MATRIX.kinds[0];
        const r = view.rows.find((x) => !x.older && view.columns.some((c) => !x.cells[c.colId]))!;
        const col = view.columns.find((c) => !r.cells[c.colId])!;
        expect(doc(html()).querySelector(`[data-cell="${r.rowId}|${col.colId}"]`)!.textContent).toBe('—');
    });

    it('the detail row: sizes with per-second + 8 s example, last proof, rating, note, recommend', () => {
        const d = doc(html({ initialOpen: { rowId: 'seedance-2-0', colId: 'falKey' } }));
        const det = d.querySelector('[data-detail="seedance-2-0|falKey"]')!;
        expect(det.textContent).toContain('Seedance 2.0 via fal — sizes and real price');
        expect(det.textContent).toMatch(/8 s ≈ \$\d/);
        // GRID-HONEST: no proof on file for this door → the detail says so (never "Proven").
        expect(det.textContent).toContain('Not tested');
        expect(det.querySelectorAll('.mx-sq').length).toBe(5);
        expect(det.querySelector('input.mx-fld')).toBeTruthy();
        expect(det.textContent).toContain('☆ Recommend for');
        // A door with a recorded run shows its date + real pixel size.
        const v = MATRIX.kinds[0];
        const r = v.rows.find((x) => Object.values(x.cells).some((c) => c.lastProof))!;
        const c = Object.values(r.cells).find((x) => x.lastProof)!;
        const d2 = doc(html({ initialOpen: { rowId: r.rowId, colId: c.colId } }));
        expect(d2.querySelector('[data-detail]')!.textContent).toMatch(/Proven \d+ \w{3}/);
        expect(d2.querySelector('[data-detail]')!.textContent).toContain(c.lastProof!.result);
    });

    it('To study tab shows the shelf (loading until its own request lands — GRID 5b)', () => {
        expect(html({ initialKind: 'study' })).toContain('Loading fal&#x27;s model list…');
    });

    it('before migration 023: one quiet line, no rating/note/recommend controls', () => {
        const s = renderToStaticMarkup(<ModelsMatrix data={data({ gradesReady: false })} held={{}} today={TODAY} initialOpen={{ rowId: 'seedance-2-0', colId: 'falKey' }} onScore={noop} onNote={noop} onRecommend={noop} />);
        expect(s).toContain('Scores switch on after migration 023 is run.');
        const d = doc(s);
        expect(d.querySelectorAll('.mx-sq, .mx-fld, .mx-recb').length).toBe(0);
    });
});

/* ── clicks through the real actions ── */
let grades: ModelGrade[];
let posts: Record<string, unknown>[];
let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
    grades = [];
    posts = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST' && url.endsWith('/study')) {
            // GRID 5b review fix: loadStudyShelf() now POSTs { providerKeys } to its own
            // endpoint — distinct from the grade-save POSTs below, never counted as one.
            return new Response(JSON.stringify({ ok: true, toStudy: [] }), { status: 200 });
        }
        if (init?.method === 'POST') {
            const b = JSON.parse(String(init.body)) as Record<string, unknown> & { tool: string; modelKey: string };
            posts.push(b);
            let g = grades.find((x) => x.tool === b.tool && x.modelKey === b.modelKey);
            if (!g) { g = { tool: b.tool, modelKey: b.modelKey, score: null, note: null, recommended: false }; grades.push(g); }
            if ('score' in b) g.score = b.score as number | null;
            if ('note' in b) g.note = b.note as string | null;
            if (b.recommended === true) for (const x of grades) if (x.tool === b.tool) x.recommended = false;
            if ('recommended' in b) g.recommended = b.recommended as boolean;
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true, grid: [], matrix: MATRIX, grades, gradesReady: true }), { status: 200 });
    }));
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});
afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const flush = async () => { await act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); }); };
const q = (sel: string) => host.querySelector(sel) as HTMLElement;
const btn = (el: ParentNode, text: string | RegExp) => [...el.querySelectorAll('button')].find((b) => (typeof text === 'string' ? b.textContent === text : text.test(b.textContent ?? ''))) as HTMLButtonElement;
const click = async (el: HTMLElement) => { await act(async () => { el.click(); }); await flush(); };

describe('Models matrix — clicks', () => {
    it('the key row reads the browser key bag', async () => {
        await act(async () => root.render(<ModelsView />));
        await flush();
        expect(q('[data-col="falKey"]').textContent).toContain('key in this browser');
        expect(q('[data-col="openrouterKey"]').textContent).toContain('no key in this browser');
    });

    it('a recommend click stores per tool + per cell, and the ★ shows in that cell for that tool', async () => {
        const spy = vi.spyOn(actions, 'setRecommended');
        await act(async () => root.render(<ModelsView />));
        await flush();
        await click(q('[data-group="make"]')); // models-page-filters: Make opens its job chips
        await click(q('[data-tool="image-to-video"]'));
        await click(q('[data-cell="seedance-2-0|falKey"] button'));
        await click(btn(q('[data-detail="seedance-2-0|falKey"]'), '☆ Recommend for Picture'));
        expect(spy).toHaveBeenCalledWith('image-to-video', 'seedance-2-0@falKey', true);
        expect(posts).toEqual([{ tool: 'image-to-video', modelKey: 'seedance-2-0@falKey', recommended: true }]);
        expect(q('[data-detail="seedance-2-0|falKey"]').textContent).toContain('★ Recommended for Picture');
        expect(q('[data-cell="seedance-2-0|falKey"]').textContent).toContain('★ Picture');

        // Another tool keeps its own pick: Text has none yet.
        await click(q('[data-tool="text-to-video"]'));
        expect(q('[data-cell="seedance-2-0|falKey"]').textContent).not.toContain('★');
        await click(q('[data-cell="seedance-2-0|openrouterKey"] button'));
        await click(btn(q('[data-detail="seedance-2-0|openrouterKey"]'), '☆ Recommend for Text'));
        expect(posts[1]).toEqual({ tool: 'text-to-video', modelKey: 'seedance-2-0@openrouterKey', recommended: true });
        expect(grades.filter((g) => g.recommended).map((g) => `${g.tool}:${g.modelKey}`).sort())
            .toEqual(['image-to-video:seedance-2-0@falKey', 'text-to-video:seedance-2-0@openrouterKey']);
    });

    it('a rating square saves per tool + cell and turns gold', async () => {
        await act(async () => root.render(<ModelsView />));
        await flush();
        await click(btn(q('[data-row="seedance-2-0"]'), 'Seedance 2.0'));
        const det = () => q('[data-detail]');
        await click(btn(det(), '4'));
        expect(posts).toHaveLength(1);
        expect(posts[0]).toMatchObject({ modelKey: expect.stringMatching(/^seedance-2-0@/), score: 4 });
        expect(btn(det(), '4').className).toContain('mx-sq--on');
        expect(btn(det(), '3').className).toContain('mx-sq--on');
        expect(btn(det(), '5').className).not.toContain('mx-sq--on');
    });

    it('a note saves on blur', async () => {
        await act(async () => root.render(<ModelsView />));
        await flush();
        await click(q('[data-cell="seedance-2-0|falKey"] button'));
        const input = q('[data-detail] input') as HTMLInputElement;
        await act(async () => {
            const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
            set.call(input, 'great faces');
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.focus();
            input.blur();
        });
        await flush();
        expect(posts[0]).toMatchObject({ modelKey: 'seedance-2-0@falKey', note: 'great faces' });
    });

    it('a failed action shows the server words (no silent catch)', async () => {
        await act(async () => root.render(<ModelsView />));
        await flush();
        await click(q('[data-cell="seedance-2-0|falKey"] button'));
        (fetch as unknown as ReturnType<typeof vi.fn>).mockImplementationOnce(async () => new Response(JSON.stringify({ ok: false, error: 'Saving the grade failed: boom' }), { status: 502 }));
        await click(btn(q('[data-detail]'), '2'));
        expect(host.textContent).toContain('Saving the grade failed: boom');
    });

    it('the actions throw on a 404 (not the owner)', async () => {
        (fetch as unknown as ReturnType<typeof vi.fn>).mockImplementationOnce(async () => new Response('Not Found', { status: 404 }));
        await expect(actions.setScore('text-to-video', 'kling-4-0', 3)).rejects.toThrow(actions.NOT_OWNER);
    });
});
