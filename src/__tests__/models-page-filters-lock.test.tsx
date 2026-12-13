// @vitest-environment jsdom
/* models-page-filters LOCK (owner GO 2026-12-11): the Models page's Job chips read the app's OWN lists.
   1. every Change it card (the canvas menu's full card list — Edit Video too) / picture tool / sound tool / finishing card has a chip;
   2. each chip's model list == the list that card's own menu shows (called here through the app's function);
   3. every model a chip lists has a row on that tab, or is named in its "not on this tab" line;
   3b. no video-output model in any picture editor list (2026-12-11: Generate listed Wan2.1 + Wan 2.2 Animate Replace);
   3c. change-chips-both (2026-12-11): a Change it card's sub-chips == the clip menu's rows for it (Day to Night = its menu row's models);
   4. the filters: status, Only my keys, search, empty columns/rows hide, one chip = its menu order, remembered per tab. */
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/lib/providerStore', async (orig) => {
    const real = await orig<typeof import('@/lib/providerStore')>();
    const { CLIENT_KEY_TO_ENV } = await import('@/lib/ai/key-bag');
    // EVERY key in the bag: the picture editor then lists every engine (what the page shows).
    return { ...real, getProviderConfig: () => ({ ...Object.fromEntries(Object.keys(CLIENT_KEY_TO_ENV).map((k) => [k, `${k}-real-value-123456`])), comfyUrl: 'http://gpu.local:8188' }) };
});

import { buildModelMatrix, type MatrixKind } from '@/lib/observability/model-matrix';
import { NO_KEYS, PICTURE_TOOLS, buildPageJobs } from '@/lib/observability/model-page-jobs';
import { FILTER_STORE_KEY, NO_FILTER, filterView, loadFilters, saveFilters, validFilter, type PageFilter } from '@/lib/observability/model-page-filter';
import { matrixCellTruth } from '@/lib/observability/model-matrix-shape';
import { CLIP_MENU_TOOLS } from '@/lib/clip-tools';
import { TOOL_BY_KEY } from '@/components/vpb/tool-manifest';
import { changeEngineRows } from '@/components/vpb/change-card-facts';
import { toolEnginePicks } from '@/components/vpb/tool-engine-picks';
import { rankModels } from '@/lib/capability-map';
import { CAPABILITY_MAP } from '@/lib/menu-models';
import { soundOptions, SOUND_GRID_JOB, type SoundJob } from '@/lib/studio-bridge/sound-cell';
import { toolEngines } from '@/lib/studio-bridge/tool-engines';
import { getEditorProviderOptions } from '@/components/image-editor-providers';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { CAPABILITY_CATEGORY, type Capability } from '@/lib/studio-bridge/types';
import { FINISHING_CARDS } from '@/components/vpb/finishing-cards';
import { ModelsMatrix } from '@/app/observability/ModelsView';

const TODAY = '2026-12-11';
const ctx = NO_KEYS(TODAY);
const M = buildModelMatrix();
const JOBS = M.jobs!;
const chipOf = (kind: MatrixKind, id: string) => JOBS[kind]!.flatMap((g) => g.chips).find((c) => c.id === id);
const ids = (xs: { manifestId: string; modelId: string }[]) => xs.map((e) => `${e.manifestId}|${e.modelId}`);

beforeEach(() => { globalThis.localStorage?.removeItem?.(FILTER_STORE_KEY); });

describe('models-page-filters lock — every app tool has a chip with ITS list', () => {
    it('Video · Change it: one chip per Change it CARD the canvas menu shows (every card, Edit Video too) = that card\'s Model menu', () => {
        // The canvas shot card's clip menu (GraphContextMenu ClipToolGroups) = CLIP_MENU_TOOLS rows on video; a Change it
        // row lands its `modifier` card. The full card list = those modifiers = the ChangeCardKey union in clip-tools.ts.
        expect(readFileSync('src/components/vpb/GraphContextMenu.tsx', 'utf8')).toContain("CLIP_MENU_TOOLS.filter(t => t.on === 'video'");
        const rows = CLIP_MENU_TOOLS.filter((t) => t.on === 'video' && t.group === 'Change it');
        const cards = [...new Set(rows.map((t) => t.modifier!))];
        const union = /export type ChangeCardKey = ([^;]+);/.exec(readFileSync('src/lib/clip-tools.ts', 'utf8'))![1].match(/'([\w-]+)'/g)!.map((q) => q.slice(1, -1));
        expect(cards.sort()).toEqual(union.sort());
        expect(cards).toContain('edit-video');
        const change = JOBS.video.find((g) => g.id === 'change')!.chips;
        expect(change.map((c) => c.id).sort()).toEqual([...cards].sort());
        for (const key of cards) {
            const c = chipOf('video', key)!;
            expect(c.label).toBe(TOOL_BY_KEY[key].label);
            const landing = rows.filter((t) => t.modifier === key);
            expect(c.engines).toEqual([...new Set(landing.flatMap((t) => changeEngineRows(TOOL_BY_KEY[key], ctx, t.engine ?? '').map((r) => r.id)))]);
            expect(c.engines.length, TOOL_BY_KEY[key].label).toBeGreaterThan(0);
        }
        expect(chipOf('video', 'edit-video')!.label).toBe('Edit Video');
    });

    it('Change it sub-chips (change-chips-both, owner GO 2026-12-11): a card\'s sub-chips == the clip menu\'s rows for that card, each = the Model menu that row opens', () => {
        const rows = CLIP_MENU_TOOLS.filter((t) => t.on === 'video' && t.group === 'Change it');
        for (const c of JOBS.video.find((g) => g.id === 'change')!.chips) {
            const landing = rows.filter((t) => t.modifier === c.id);
            expect(c.rows!.map((r) => [r.id, r.label]), c.label).toEqual(landing.map((t) => [t.id, t.name]));
            for (const t of landing) expect(c.rows!.find((r) => r.id === t.id)!.engines).toEqual(changeEngineRows(TOOL_BY_KEY[c.id], ctx, t.engine ?? '').map((r) => r.id));
        }
        // Day to Night = the Relight card opened on its preset engine — exactly that row's Model menu.
        const dtn = rows.find((t) => t.id === 'day-to-night')!;
        expect(dtn.modifier).toBe('relight');
        const sub = chipOf('video', 'relight')!.rows!.find((r) => r.id === 'day-to-night')!;
        expect(sub.label).toBe('Day to Night');
        expect(sub.engines).toEqual(changeEngineRows(TOOL_BY_KEY.relight, ctx, dtn.engine!).map((r) => r.id));
        expect(sub.engines).toContain(dtn.engine);
    });

    it('Pictures: no video-output model in the picture editor\'s lists (Generate had Wan2.1 + Wan 2.2 Animate Replace)', () => {
        for (const t of PICTURE_TOOLS) {
            for (const o of getEditorProviderOptions(t.capability)) {
                const m = PROVIDERS.find((p) => p.id === o.providerId)?.models.find((x) => x.id === o.modelId);
                if (!m) continue; // a model-less door (the manifest itself is the engine)
                const where = `${t.label}: ${o.providerId}|${o.modelId}`;
                expect(m.unit, where).not.toBe('per-second');
                if (m.capabilities?.length) expect(m.capabilities.some((c) => CAPABILITY_CATEGORY[c] === 'image'), where).toBe(true);
                const feats = (m.supportedFeatures ?? []).filter((f) => f in CAPABILITY_CATEGORY) as Capability[];
                if (!m.capabilities?.length && feats.length) expect(feats.some((c) => CAPABILITY_CATEGORY[c] !== 'video'), where).toBe(true);
            }
        }
        const gen = getEditorProviderOptions('text-to-image').map((o) => `${o.providerId}|${o.modelId}`);
        expect(gen).not.toContain('wan-replicate|wan-2.1');
        expect(gen).not.toContain('wan-replicate|wan-2.2-animate-replace');
        expect(gen.length).toBeGreaterThan(3);
    });

    it('Video · Make: one chip per shot job = the shot Model menu (rankModels); Extend = its card\'s Engine row', () => {
        for (const j of ['text-to-video', 'image-to-video', 'first-last-frame', 'keyframes', 'audio-to-video'] as const) {
            expect(chipOf('video', j)!.engines).toEqual(rankModels(CAPABILITY_MAP, j, ctx).map((r) => `${r.model.manifestId}|${r.model.modelId}`));
        }
        expect(chipOf('video', 'extend-video')!.engines).toEqual(toolEnginePicks('extend', ctx, 'auto').filter((p) => p.id !== 'auto').map((p) => p.id));
    });

    it('Pictures: the picture editor\'s tools (its own buttons + MODE_CAPABILITY) = the editor\'s engine list with every key', () => {
        const src = readFileSync('src/components/ImageEditLightbox.tsx', 'utf8');
        const block = /const MODE_CAPABILITY[^{]*\{([\s\S]*?)\n\};/.exec(src)![1];
        const modes = [...block.matchAll(/^\s*(\w+):\s*'([\w-]+)'/gm)].map((m) => [m[1], m[2]]);
        const labels = Object.fromEntries([...src.matchAll(/aria-label="([^"]+)"[^\n]*pickTool\('(\w+)'\)/g)].map((m) => [m[2], m[1]]));
        expect(PICTURE_TOOLS.map((t) => [t.mode, t.capability]).sort()).toEqual(modes.sort());
        for (const t of PICTURE_TOOLS) {
            expect(t.label).toBe(labels[t.mode]);
            expect(chipOf('pictures', t.mode)!.engines).toEqual(getEditorProviderOptions(t.capability).map((o) => `${o.providerId}|${o.modelId}`));
        }
    });

    it('Sound: one chip per sound job = soundOptions (the sound menus)', () => {
        for (const s of Object.keys(SOUND_GRID_JOB) as SoundJob[]) {
            expect(chipOf('sound', s)!.engines).toEqual(soundOptions(s, { characters: 1000, seconds: 8 }, ctx).map((o) => o.cellId));
        }
    });

    it('Finishing: one chip per finishing card on the clip menu = that card\'s toolEngines call (read from its source)', () => {
        const cards = CLIP_MENU_TOOLS.filter((t) => t.card && t.card !== 'merge'); // Merge runs no model (in this browser)
        expect(cards.length).toBeGreaterThanOrEqual(5);
        const want: Record<string, string[]> = {
            upscale: ids(toolEngines(FINISHING_CARDS.upscale.job, ctx)), refine: ids(toolEngines(FINISHING_CARDS.refine.job, ctx)),
            decompress: ids(toolEngines(FINISHING_CARDS.decompress.job, ctx)), matte: ids(toolEngines('video-matte', ctx)),
            grade: ids(toolEngines('grade', ctx, { medium: 'video' })),
        };
        for (const t of cards) expect(chipOf('finishing', t.id)?.engines, t.name).toEqual(want[t.card!]);
        // …and those ARE the calls the cards make.
        expect(readFileSync('src/components/vpb/MuybridgeFinishingNode.tsx', 'utf8')).toContain('toolEngines(spec.job, truthCtx)');
        expect(readFileSync('src/components/vpb/MuybridgeMatteNode.tsx', 'utf8')).toContain("toolEngines('video-matte', truthCtx)");
        expect(readFileSync('src/components/vpb/MuybridgeGradeNode.tsx', 'utf8')).toContain("toolEngines(GRADE_CARD.job, truthCtx, { medium: 'video' })");
    });

    it('every chip model has a row on its tab, or is named in the chip\'s "not on this tab" line (never dropped)', () => {
        for (const v of M.kinds) {
            const here = new Set(v.rows.flatMap((r) => Object.values(r.cells).flatMap((c) => c.engineIds ?? [])));
            for (const c of JOBS[v.kind]!.flatMap((g) => g.chips)) {
                const missing = c.engines.filter((e) => !here.has(e));
                if (missing.length) expect(c.offGrid.length, `${v.kind} · ${c.label}: ${missing.join(', ')}`).toBeGreaterThan(0);
                else expect(c.offGrid, `${v.kind} · ${c.label}`).toEqual([]);
            }
        }
        expect(buildPageJobs(ctx).video.map((g) => g.label)).toEqual(['Make', 'Extend', 'Change it']);
    });
});

describe('models-page-filters — the filters', () => {
    const video = M.kinds.find((k) => k.kind === 'video')!;
    const truthCtx = { keyBag: new Set(['falKey']), gpuReachable: false, today: TODAY };
    const truth = (c: Parameters<typeof matrixCellTruth>[0]) => matrixCellTruth(c, truthCtx);
    const run = (f: Partial<PageFilter>) => filterView(video, JOBS.video, { ...NO_FILTER, ...f }, truth, truthCtx);

    it('no filter = every row and column', () => {
        const r = run({});
        expect(r.rows.length).toBe(video.rows.length);
        expect(r.columns.length).toBe(video.columns.length);
    });

    it('one Change it chip → only its models, in its menu order (usable first), columns with no cell hide', () => {
        const relight = chipOf('video', 'relight')!;
        const r = run({ group: 'change', chip: 'relight' });
        expect(r.ordered).toBe(true);
        for (const row of r.rows) for (const c of Object.values(row.cells)) expect(c.engineIds!.some((id) => relight.engines.includes(id))).toBe(true);
        for (const col of r.columns) expect(r.rows.some((row) => row.cells[col.colId])).toBe(true);
        expect(r.columns.length).toBeLessThan(video.columns.length);
        const usable = r.rows.map((row) => Object.values(row.cells).some((c) => truth(c).usable));
        expect(usable).toEqual([...usable].sort((a, b) => Number(b) - Number(a)));
    });

    it('a Change it sub-chip → only the models that row lands, in its menu order; "All <card>" = the whole card', () => {
        const sub = chipOf('video', 'relight')!.rows!.find((r) => r.id === 'day-to-night')!;
        const r = run({ group: 'change', chip: 'relight', row: 'day-to-night' });
        expect(r.ordered).toBe(true);
        expect(r.rows.length).toBeGreaterThan(0);
        for (const row of r.rows) for (const c of Object.values(row.cells)) expect(c.engineIds!.some((id) => sub.engines.includes(id))).toBe(true);
        expect(run({ group: 'change', chip: 'relight', row: null }).rows.length).toBeGreaterThanOrEqual(r.rows.length);
    });

    it('an old saved row-chip pick maps to its card + row; a one-row card has no sub-pick', () => {
        expect(validFilter({ group: 'change', chip: 'day-to-night' }, JOBS.video)).toMatchObject({ group: 'change', chip: 'relight', row: 'day-to-night' });
        expect(validFilter({ group: 'change', chip: 'layout-to-render' }, JOBS.video)).toMatchObject({ chip: 'restyle', row: 'layout-to-render' });
        expect(validFilter({ group: 'change', chip: 'water' }, JOBS.video)).toMatchObject({ chip: 'vfx', row: null });
        expect(validFilter({ group: 'change', chip: 'relight', row: 'gone-row' }, JOBS.video)).toMatchObject({ chip: 'relight', row: null });
    });

    it('page: a picked card with 2+ rows shows its sub-line (All <card> + the rows) at the head of the Show row; one-row card none', () => {
        const page = (chip: string, row: string | null = null) => {
            const d = document.createElement('div');
            d.innerHTML = renderToStaticMarkup(<ModelsMatrix data={{ grid: [], matrix: M, grades: [], gradesReady: true }} held={{ falKey: true }} today={TODAY}
                initialFilters={{ video: { ...NO_FILTER, group: 'change', chip, row } }} onScore={() => {}} onNote={() => {}} onRecommend={() => {}} />);
            return d;
        };
        const d = page('relight', 'day-to-night');
        expect([...d.querySelectorAll('[data-rows] [data-row]')].map((b) => b.textContent)).toEqual(['All Relight', 'Relight', 'Day to Night']);
        expect(d.querySelector('[data-row="day-to-night"]')!.getAttribute('aria-pressed')).toBe('true');
        expect(d.querySelector('[data-filters] [data-rows]')).not.toBeNull(); // inside the existing second row
        expect(d.querySelectorAll('tr.mx-row').length).toBe(run({ group: 'change', chip: 'relight', row: 'day-to-night' }).rows.length);
        expect(page('vfx').querySelector('[data-rows]')).toBeNull();
    });

    it('status: Proven keeps only proven cells; Retired only closed ones; combinable with a job', () => {
        for (const row of run({ status: ['proven'] }).rows) for (const c of Object.values(row.cells)) expect(truth(c).proven).toBe(true);
        for (const row of run({ status: ['retired'], group: 'change' }).rows) for (const c of Object.values(row.cells)) expect(truth(c).status).toBe('closed');
        const both = run({ status: ['proven', 'not-tested'] }).rows.length;
        expect(both).toBeGreaterThanOrEqual(run({ status: ['proven'] }).rows.length);
    });

    it('Only my keys hides doors with no key here; search matches model or maker', () => {
        expect(run({ mine: true }).columns.map((c) => c.colId)).toEqual(['falKey']);
        const g = run({ q: 'google' });
        expect(g.rows.length).toBeGreaterThan(0);
        for (const row of g.rows) expect(`${row.name} ${row.maker}`.toLowerCase()).toContain('google');
        expect(run({ q: 'zzz-no-such-model' }).rows).toHaveLength(0);
    });

    it('remembers per tab; a saved tool the app no longer has falls back to all', () => {
        saveFilters({ video: { ...NO_FILTER, group: 'change', chip: 'relight' }, sound: { ...NO_FILTER, mine: true } });
        expect(loadFilters().video?.chip).toBe('relight');
        expect(loadFilters().sound?.mine).toBe(true);
        expect(validFilter({ group: 'change', chip: 'gone-tool' }, JOBS.video)).toMatchObject({ group: 'change', chip: null });
        expect(validFilter({ group: 'gone-group', chip: 'x' }, JOBS.video)).toMatchObject({ group: null, chip: null });
    });

    it('page: a chip filters the table, header counts follow, the off-grid line names your-GPU recipes', () => {
        const html = renderToStaticMarkup(<ModelsMatrix data={{ grid: [], matrix: M, grades: [], gradesReady: true }} held={{ falKey: true }} today={TODAY}
            initialFilters={{ video: { ...NO_FILTER, group: 'change', chip: 'relight' } }} onScore={() => {}} onNote={() => {}} onRecommend={() => {}} />);
        const d = document.createElement('div'); d.innerHTML = html;
        const r = run({ group: 'change', chip: 'relight' });
        expect(d.querySelectorAll('tr.mx-row').length).toBe(r.rows.length);
        expect(d.querySelector('.mx-sum b')!.textContent).toBe(String(r.rows.length));
        expect(d.querySelectorAll('thead th').length).toBe(r.columns.length + 1);
        expect(d.querySelector('[data-off-grid]')!.textContent).toContain('LTX Relight (your GPU)');
        expect(d.querySelector('[data-chip="relight"]')!.getAttribute('aria-pressed')).toBe('true');
        expect(d.querySelector('[data-filters]')!.textContent).not.toMatch(/\$/); // no prices in the filter rows
    });
});
