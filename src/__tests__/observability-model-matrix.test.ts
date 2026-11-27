// GRID 4f — the Models matrix builder (model-matrix.ts): rows per GRID row per kind, one column per door,
// prices through the Bridge price door, Seedance 2.0 on fal + OpenRouter at their own prices.
import { describe, it, expect } from 'vitest';
import { GRID } from '@/lib/studio-bridge/grid';
import { buildModelMatrix, matrixAccepts, familyOf, KIND_JOBS, cellGradeKey, gradeTool } from '@/lib/observability/model-matrix';

const TODAY = '2026-11-07';
const m = buildModelMatrix(GRID, TODAY);
const kind = (k: string) => m.kinds.find((v) => v.kind === k)!;

describe('model matrix (GRID 4f)', () => {
    it('has one row per GRID row per kind (a row shows under every kind it has a job in)', () => {
        for (const v of m.kinds) {
            const jobs = new Set<string>(KIND_JOBS[v.kind]);
            const want = GRID.filter((r) => r.cells.some((c) => c.jobs.some((j) => jobs.has(j)))).map((r) => r.rowId).sort();
            expect(v.rows.map((r) => r.rowId).sort()).toEqual(want);
        }
        expect(kind('video').rows.length).toBeGreaterThan(5);
    });

    it('Seedance 2.0 shows fal + OpenRouter, each with its own price', () => {
        const row = kind('video').rows.find((r) => r.name === 'Seedance 2.0')!;
        expect(row).toBeTruthy();
        const fal = row.cells.falKey, or = row.cells.openrouterKey;
        expect(fal && or).toBeTruthy();
        expect(fal.price).not.toBeNull();
        expect(or.price).not.toBeNull();
        expect(fal.manifestId).not.toBe(or.manifestId);
        // Each priced through ITS door's own estimator — every size carries a per-second and an 8 s example.
        for (const c of [fal, or]) for (const s of c.sizes.filter((x) => x.perUnit != null && x.unit === 's')) {
            expect(s.example).toBeCloseTo(s.perUnit! * 8, 2);
        }
    });

    it('columns are doors keyed by the browser key field; no door sells nothing', () => {
        const v = kind('video');
        expect(v.columns.map((c) => c.colId)).toContain('falKey');
        for (const c of v.columns) expect(v.rows.some((r) => r.cells[c.colId])).toBe(true);
    });

    it('a cell says what this door can not do of the row\'s jobs', () => {
        for (const r of kind('video').rows) for (const c of Object.values(r.cells)) {
            for (const j of c.cantDo) expect(c.jobs).not.toContain(j);
            expect([...c.jobs, ...c.cantDo].sort()).toEqual([...r.jobs].sort());
        }
    });

    it('accepts per-cell grade keys for a tool the model does, refuses others', () => {
        const row = kind('video').rows.find((r) => r.name === 'Seedance 2.0')!;
        const tool = gradeTool(row.jobs[0]);
        expect(matrixAccepts(m, tool, cellGradeKey(row.modelKey, 'falKey'))).toBe(true);
        expect(matrixAccepts(m, tool, cellGradeKey(row.modelKey, 'nobodyKey'))).toBe(false);
        expect(matrixAccepts(m, 'no-such-tool', cellGradeKey(row.modelKey, 'falKey'))).toBe(false);
    });

    it('family/version reading for the Older fold', () => {
        expect(familyOf('Kling v2.6 Pro')).toEqual({ family: 'kling pro', version: 2.6 });
        expect(familyOf('Veo 3.1')).toEqual({ family: 'veo', version: 3.1 });
        expect(familyOf('Wan')).toBeNull();
    });
});

// GRID 4f review fix — owner honesty rule: sizes are REAL PIXELS (pixel-table sizeText), never '720p'/'2K'/'4K'.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ModelsMatrix } from '@/app/observability/ModelsView';
import { pixelSize, SIZE_NOT_MEASURED } from '@/lib/studio-bridge/pixel-table';
import type { MatrixKind } from '@/lib/observability/model-matrix-shape';

const WORD = /^\d{3,4}p$|^[24]k$/i;
const allCells = () => m.kinds.flatMap((v) => v.rows.flatMap((r) => Object.values(r.cells).map((c) => ({ v, r, c }))));
const detailHtml = (kindId: MatrixKind, rowId: string, colId: string) => renderToStaticMarkup(createElement(ModelsMatrix, {
    data: { grid: [], matrix: m, grades: [], gradesReady: true }, held: { [colId]: true }, today: TODAY,
    initialKind: kindId, initialOpen: { rowId, colId }, onScore: () => {}, onNote: () => {}, onRecommend: () => {},
}));
const sizeSpans = (html: string) => {
    const box = html.match(/<div class="mx-sz">([\s\S]*?)<\/div>/)?.[1] ?? '';
    return [...box.matchAll(/<span>([^<]*)<\/span>/g)].map((x) => x[1]).filter((_, i) => i % 3 === 0);
};

describe('model matrix sizes are real pixels (owner rule)', () => {
    it('no size label or smallest-size label is a 720p/2K/4K word', () => {
        for (const { c } of allCells()) {
            for (const s of c.sizes) if (s.label != null) expect(s.label).not.toMatch(WORD);
            if (c.priceSizeLabel != null) expect(c.priceSizeLabel).not.toMatch(WORD);
        }
    });

    it('a size pixel-table knows shows its pixels (Flux 3 on fal, 720p → the table\'s pixels)', () => {
        const hit = allCells().find(({ c }) => c.manifestId === 'fal-flux3' && c.sizes.some((s) => s.size === '720p'));
        expect(hit).toBeTruthy();
        const s = hit!.c.sizes.find((x) => x.size === '720p')!;
        const p = pixelSize('fal-flux3', s.modelId, '720p', '16:9')!;
        expect(p).toBeTruthy();
        expect(s.label).toBe(`${p.w}×${p.h}`);
        expect(s.label).toBe('1280×704');
        // The open detail row prints those pixels and never the word.
        const html = detailHtml(hit!.v.kind, hit!.r.rowId, hit!.c.colId);
        const spans = sizeSpans(html);
        expect(spans.join('|')).toContain('1280×704');
        for (const t of spans) expect(t.replace(/^.* · /, '')).not.toMatch(WORD);
    });

    it('a declared size with no known pixels says "not measured"', () => {
        const hit = allCells().find(({ c }) => c.sizes.some((s) => s.size != null && !pixelSize(c.manifestId, s.modelId, s.size, '16:9')));
        expect(hit).toBeTruthy();
        const s = hit!.c.sizes.find((x) => x.size != null && !pixelSize(hit!.c.manifestId, x.modelId, x.size, '16:9'))!;
        expect(s.label).toBe(SIZE_NOT_MEASURED);
        expect(s.label).toMatch(/after the first take/);
    });

    it('every rendered detail row: size column never shows a setting word', () => {
        const seen = new Set<string>();
        for (const { v, r, c } of allCells()) {
            if (seen.has(`${v.kind}|${c.manifestId}`) || !c.sizes.some((s) => s.perUnit != null)) continue;
            seen.add(`${v.kind}|${c.manifestId}`);
            const html = detailHtml(v.kind, r.rowId, c.colId);
            for (const t of sizeSpans(html)) expect(t.replace(/^.* · /, '')).not.toMatch(WORD);
            if (c.price != null && c.priceSizeLabel) expect(html).toContain(`smallest size: ${c.priceSizeLabel}`);
        }
        expect(seen.size).toBeGreaterThan(3);
    });
});
