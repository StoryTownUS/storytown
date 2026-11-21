/* GRID-HONEST — THE LOCK (owner 2026-11-07: "what we see on the grid is what we have in the app").
 * Every GRID cell, under every key-bag fixture × GPU up/down, gets ONE answer from cellTruth, and the
 * Models page, the AD's listModels, the shot menus and the run gate all say exactly that answer.
 * Any mismatch fails with the cell named. Also run by `npm run check:grid-honest` (check:bridge). */
import { describe, it, expect } from 'vitest';
import { GRID, type GridCell, type GridJob } from '@/lib/studio-bridge/grid';
import { MODEL_PROOFS } from '@/lib/studio-bridge/proofs';
import { cellTruth, keyFieldOf, GPU_PRICE_LABEL, type TruthContext } from '@/lib/studio-bridge/cell-truth';
import { cellBaseFacts, hasProof, isGpuCell } from '@/lib/studio-bridge/cell-facts';
import { cellFacts, cellPrice } from '@/lib/studio-bridge/cell-price';
import { runGate } from '@/lib/studio-bridge/key-access';
import { buildModelMatrix, matrixCellTruth } from '@/lib/observability/model-matrix';
import { catalogModels } from '@/lib/assistant-director/ad-model-catalog';
import { MENU_MODELS, gridCellOfMenuRow } from '@/lib/menu-models';
import { rankModels, type Job } from '@/lib/capability-map';

const TODAY = new Date().toISOString().slice(0, 10);
const ALL_FIELDS = new Set<string>();
for (const r of GRID) for (const c of r.cells) { const f = cellBaseFacts(c).keyField; if (f) ALL_FIELDS.add(f); }

const BAGS: Record<string, ReadonlySet<string>> = {
    'all keys': ALL_FIELDS,
    'no keys': new Set(),
    'only fal': new Set([keyFieldOf('fal')]),
};
const CTXS: Array<[string, TruthContext]> = [];
for (const [bag, keyBag] of Object.entries(BAGS)) for (const gpu of [true, false]) {
    CTXS.push([`${bag}, GPU ${gpu ? 'up' : 'down'}`, { keyBag, gpuReachable: gpu, today: TODAY }]);
}

const name = (row: { name: string }, c: GridCell) => `${row.name} @ ${c.door.doorName} (${c.door.manifestId}|${c.doorModelId})`;

/** Proofs (proofs.ts, 2026-11-06 sound runs) written against the MANIFEST model id, while GRID's sound
 *  cells carry the research endpoint path / another manifest id (grid.ts, bridgedev's lane). Until
 *  grid.ts or proofs.ts names the same id, these cells honestly read "not tested". Written up for
 *  Axon in studio-bridge/MAP.md. This list may ONLY shrink (the test fails when one is fixed). */
const KNOWN_ORPHAN_PROOFS = [
    'fal-elevenlabs-v4|eleven-v4', 'fal-elevenlabs-v3|eleven-v3', 'fal-elevenlabs-sfx|sound-effects-v2',
    'fal-stable-audio-25|stable-audio-25', 'fal-elevenlabs-music|music', 'fal-cassette-sfx|sound-effects-generator',
    'sync-labs|sync-lipsync-v2',
];
const CELLS = GRID.flatMap((row) => row.cells.map((cell) => ({ row, cell })));
const MATRIX = buildModelMatrix(GRID);

describe('GRID-HONEST a — page == listModels == menu == run gate, for every cell', () => {
    for (const [label, ctx] of CTXS) {
        it(`every cell agrees (${label})`, () => {
            const bad: string[] = [];
            const ad = catalogModels(GRID, ctx);
            const menuByJob = new Map<string, ReturnType<typeof rankModels>>();
            const ranked = (job: Job) => { if (!menuByJob.has(job)) menuByJob.set(job, rankModels(MENU_MODELS, job, ctx)); return menuByJob.get(job)!; };
            for (const { row, cell } of CELLS) {
                const truth = cellTruth(cellBaseFacts(cell), ctx);
                const who = name(row, cell);
                // run gate
                const gate = runGate(cell.door.manifestId, cell.doorModelId, ctx);
                if (gate.allowed !== truth.usable) bad.push(`${who}: run gate ${gate.allowed} ≠ truth ${truth.usable}`);
                // page: the matrix cell that carries this door's facts
                const pageTruths = MATRIX.kinds.flatMap((k) => k.rows).filter((r) => r.rowId === row.rowId)
                    .flatMap((r) => Object.values(r.cells)).flatMap((mc) => mc.facts)
                    .filter((f) => f.manifestId === cell.door.manifestId && f.modelId === cell.doorModelId)
                    .map((f) => cellTruth(f, ctx));
                for (const p of pageTruths) if (p.status !== truth.status || p.usable !== truth.usable) bad.push(`${who}: page ${p.status} ≠ truth ${truth.status}`);
                // AD listModels
                const doors = ad.filter((m) => m.rowId === row.rowId).flatMap((m) => m.doors)
                    .filter((d) => d.manifestId === cell.door.manifestId && d.modelId === cell.doorModelId);
                if (!doors.length) bad.push(`${who}: missing from listModels`);
                for (const d of doors) if (d.status !== truth.status || d.open !== truth.usable) bad.push(`${who}: listModels ${d.status} ≠ truth ${truth.status}`);
                // menus
                if (cell.menuModel) {
                    for (const js of cell.menuModel.jobs) {
                        const hit = ranked(js.job as Job).find((r) => r.model.manifestId === cell.menuModel!.manifestId && r.model.modelId === cell.menuModel!.modelId);
                        if (truth.status === 'closed') { if (hit) bad.push(`${who}: closed but the ${js.job} menu offers it`); continue; }
                        if (!hit) { bad.push(`${who}: missing from the ${js.job} menu`); continue; }
                        if (hit.unlocked !== truth.usable) bad.push(`${who}: ${js.job} menu offers=${hit.unlocked} ≠ truth ${truth.usable}`);
                    }
                }
            }
            expect(bad, bad.slice(0, 30).join('\n')).toEqual([]);
        });
    }
    it('the page shows every GRID cell somewhere', () => {
        const onPage = new Set(MATRIX.kinds.flatMap((k) => k.rows).flatMap((r) => Object.values(r.cells)).flatMap((c) => c.facts).map((f) => `${f.manifestId}|${f.modelId}`));
        const missing = CELLS.filter(({ cell }) => !onPage.has(`${cell.door.manifestId}|${cell.doorModelId}`)).map(({ row, cell }) => name(row, cell));
        expect(missing, missing.join('\n')).toEqual([]);
    });
});

describe('GRID-HONEST b — "proven" comes only from proofs.ts', () => {
    it('a cell is proven exactly when proofs.ts holds a run for its model id + door', () => {
        const bad = CELLS.filter(({ cell }) => cellBaseFacts(cell).proven !== MODEL_PROOFS.some((p) => p.manifestId === cell.door.manifestId && p.modelId === cell.doorModelId))
            .map(({ row, cell }) => name(row, cell));
        expect(bad, bad.join('\n')).toEqual([]);
        for (const [, ctx] of CTXS) for (const { row, cell } of CELLS) {
            if (cellTruth(cellBaseFacts(cell), ctx).proven && !hasProof(cell)) throw new Error(`${name(row, cell)} says proven with no proof on file`);
        }
    });
    it('every proof maps to a GRID cell (no orphan proofs; the known list may only shrink)', () => {
        const ids = new Set(CELLS.map(({ cell }) => `${cell.door.manifestId}|${cell.doorModelId}`));
        const orphans = MODEL_PROOFS.filter((p) => !ids.has(`${p.manifestId}|${p.modelId}`)).map((p) => `${p.manifestId}|${p.modelId}`);
        const fresh = orphans.filter((o) => !KNOWN_ORPHAN_PROOFS.includes(o));
        expect(fresh, `proofs with no GRID cell (a proof must name the GRID cell's exact door + model id):\n${fresh.join('\n')}`).toEqual([]);
        const fixed = KNOWN_ORPHAN_PROOFS.filter((o) => !orphans.includes(o));
        expect(fixed, `these proofs now match a GRID cell — delete them from KNOWN_ORPHAN_PROOFS:\n${fixed.join('\n')}`).toEqual([]);
    });
});

describe('GRID-HONEST c — every price is the Bridge price function\'s value', () => {
    it('the page facts and the AD price equal cellPrice for that cell', () => {
        const bad: string[] = [];
        const ctx = CTXS[0][1];
        const ad = catalogModels(GRID, ctx);
        for (const { row, cell } of CELLS) {
            for (const mc of MATRIX.kinds.flatMap((k) => k.rows).filter((r) => r.rowId === row.rowId).flatMap((r) => Object.values(r.cells))) {
                for (const f of mc.facts.filter((x) => x.manifestId === cell.door.manifestId && x.modelId === cell.doorModelId)) {
                    const job = cell.jobs.find((j) => cellPrice(cell, j).price === f.price && cellPrice(cell, j).priceUnit === f.priceUnit);
                    if (!job) bad.push(`${name(row, cell)}: page price ${f.price}/${f.priceUnit} is not the Bridge price for any of its jobs`);
                }
            }
            for (const d of ad.filter((m) => m.rowId === row.rowId).flatMap((m) => m.doors).filter((x) => x.manifestId === cell.door.manifestId && x.modelId === cell.doorModelId)) {
                const label = cellTruth(cellFacts(cell, d.job as GridJob), ctx).priceLabel;
                if (!d.price.startsWith(label)) bad.push(`${name(row, cell)}: listModels price "${d.price}" ≠ Bridge "${label}"`);
            }
        }
        expect(bad, bad.slice(0, 30).join('\n')).toEqual([]);
    });
});

describe('GRID-HONEST d — menus offer exactly the GRID\'s usable cells', () => {
    it('every menu row is a GRID cell', () => {
        const stray = MENU_MODELS.filter((m) => !gridCellOfMenuRow(m)).map((m) => `${m.manifestId}|${m.modelId}`);
        expect(stray, stray.join('\n')).toEqual([]);
    });
    for (const [label, ctx] of CTXS) {
        it(`offered rows == usable GRID cells (${label})`, () => {
            const jobs = [...new Set(MENU_MODELS.flatMap((m) => m.jobs.map((j) => j.job)))] as Job[];
            const offered = new Set(jobs.flatMap((j) => rankModels(MENU_MODELS, j, ctx).filter((r) => r.unlocked).map((r) => `${r.model.manifestId}|${r.model.modelId}`)));
            const usable = new Set(CELLS.filter(({ cell }) => cell.menuModel && cellTruth(cellBaseFacts(cell), ctx).usable).map(({ cell }) => `${cell.menuModel!.manifestId}|${cell.menuModel!.modelId}`));
            expect([...offered].filter((x) => !usable.has(x)), 'offered but not usable').toEqual([]);
            expect([...usable].filter((x) => !offered.has(x)), 'usable but not offered').toEqual([]);
        });
    }
});

describe('GRID-HONEST e — no "Free" or $0 on a paid or GPU cell', () => {
    it('price labels never say Free or $0', () => {
        const bad: string[] = [];
        for (const { row, cell } of CELLS) for (const job of cell.jobs) {
            const t = cellTruth(cellFacts(cell, job), CTXS[0][1]);
            if (/\bfree\b/i.test(t.priceLabel) || /\$0(\.0+)?(?!\.\d*[1-9])\b/.test(t.priceLabel)) bad.push(`${name(row, cell)} [${job}]: "${t.priceLabel}"`);
            if (isGpuCell(cell) && t.priceLabel !== GPU_PRICE_LABEL) bad.push(`${name(row, cell)}: GPU cell priced "${t.priceLabel}"`);
        }
        expect(bad, bad.join('\n')).toEqual([]);
    });
    it('a GPU cell is never usable while the GPU does not answer', () => {
        const down = CTXS.find(([l]) => l === 'all keys, GPU down')![1];
        const bad = CELLS.filter(({ cell }) => isGpuCell(cell) && cellTruth(cellBaseFacts(cell), down).usable).map(({ row, cell }) => name(row, cell));
        expect(bad, bad.join('\n')).toEqual([]);
    });
});

describe('GRID-HONEST — the words', () => {
    const facts = { manifestId: 'm', modelId: 'x', doorName: 'OpenRouter', keyField: 'openrouterKey', gpu: false, wired: true, proven: true, closesOn: null, price: 0.25, priceUnit: 's' as const, priceListed: false };
    it('a proven cell without its key says so and is not usable', () => {
        const t = cellTruth(facts, { keyBag: new Set(), gpuReachable: false, today: TODAY });
        expect(t).toMatchObject({ usable: false, status: 'needs-key', label: 'proven · add your OpenRouter key to use' });
    });
    it('a passed closing date closes the cell', () => {
        const t = cellTruth({ ...facts, closesOn: '2000-01-01' }, { keyBag: new Set(['openrouterKey']), gpuReachable: true, today: TODAY });
        expect(t).toMatchObject({ usable: false, status: 'closed' });
    });
    it('a GPU cell: "GPU not connected" when the health check does not answer, "your GPU time" always', () => {
        const g = { ...facts, gpu: true, keyField: 'comfyUrl', price: 0 };
        expect(cellTruth(g, { keyBag: new Set(['comfyUrl']), gpuReachable: false, today: TODAY })).toMatchObject({ usable: false, status: 'needs-gpu', priceLabel: 'your GPU time' });
        expect(cellTruth(g, { keyBag: new Set(), gpuReachable: true, today: TODAY })).toMatchObject({ usable: true, priceLabel: 'your GPU time' });
    });
    it('matrixCellTruth fails loudly on a cell with no facts', () => {
        expect(() => matrixCellTruth({ colId: 'x', modelIds: ['y'], facts: [] } as never, CTXS[0][1])).toThrow(/no door facts/);
    });
});
