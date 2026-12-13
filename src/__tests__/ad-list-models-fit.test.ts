/**
 * Axon's AD grid check (2026-11-07) + GRID-HONEST — listModels stays whole and honest:
 *  1. FOLDED: a shelf is a COMPACT table (one line per model) under the listModels fold limit — measured.
 *  3. GPU: a GPU door reads "GPU not connected" until the ComfyUI health check ANSWERS (not just an address),
 *     costs "your GPU time" (never free / $0), and the GPU stays its own group at the bottom.
 *  4. KEYS: every door says whether its key is in THIS browser (keys stay in each browser).
 */
import { describe, it, expect } from 'vitest';
import { GRID } from '@/lib/studio-bridge/grid';
import { cellBaseFacts } from '@/lib/studio-bridge/cell-facts';
import { GPU_GROUP, KEY_HELD, KEY_MISSING, type TruthContext } from '@/lib/studio-bridge/cell-truth';
import {
    catalogModels, catalogText, listModelsText, doorTruth, isGpuDoor, shortPrice, statusWord, gpuHeading, jobWords,
    isFinishingOnly, FINISHING_JOBS, SHELF_FOLD_JOBS, compactStatus, COMPACT_LEGEND, GPU_PRICE, GPU_NOT_CONNECTED, GPU_CONNECTED, type CatalogModel,
} from '@/lib/assistant-director/ad-model-catalog';
import type { GridRow } from '@/lib/studio-bridge/grid';
import { EARLIER_MARK, FOLD_OVER_CHARS, foldForModel, foldLimitFor, noteTool, studioNote, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { LIST_MODELS_FOLD } from '@/lib/assistant-director/ad-model-tools';

const MEDIA = ['video', 'picture', 'sound', 'upscale', 'lipsync'] as const;
const TODAY = '2026-12-10'; // LTX-LATEST: the grid now has dated rows (fal closed LTX-2 19B 2026-12-10) — measure today's shelf
const ctx = (fields: Iterable<string>, gpu = false): TruthContext => ({ keyBag: new Set(fields), gpuReachable: gpu, today: TODAY });
const ALL_FIELDS = new Set(GRID.flatMap((r) => r.cells).map((c) => cellBaseFacts(c).keyField).filter((f): f is string => !!f));
const FAL = ctx(['falKey']);
const gpuCells = GRID.flatMap((r) => r.cells).filter(isGpuDoor);

describe('1 · a shelf never folds: compact by default, under the measured fold limit', () => {
    it('the listModels note has its own fold limit, bigger than the default, read from the registry', () => {
        expect(foldLimitFor('listModels')).toBe(LIST_MODELS_FOLD);
        expect(LIST_MODELS_FOLD).toBeGreaterThan(FOLD_OVER_CHARS);
        expect(foldLimitFor('readScene')).toBe(FOLD_OVER_CHARS);
        expect(foldLimitFor(undefined)).toBe(FOLD_OVER_CHARS);
        expect(noteTool('[studio] listModels done: VIDEO — 52 models')).toBe('listModels');
        expect(noteTool('[studio] readScene FAILED: no scene')).toBe('readScene');
        expect(noteTool('[studio:continue] …')).toBeUndefined();
    });

    it.each(MEDIA)('the whole %s shelf (as the studio note the AD gets) fits under the fold limit, with any keys', (medium) => {
        for (const c of [ctx([]), FAL, ctx(ALL_FIELDS, true)]) {
            const { text, models } = listModelsText(c, { medium });
            const note = studioNote('listModels', { ok: true, message: text, data: { models: models.length } });
            expect(note.length, `${medium} with ${c.keyBag.size} keys`).toBeLessThanOrEqual(foldLimitFor('listModels'));
            for (const m of models) expect(text).toContain(m.name);
        }
    });

    it('the video shelf survives the director\'s next message whole (it is NOT folded)', () => {
        const { text } = listModelsText(FAL, { medium: 'video' });
        const note = studioNote('listModels', { ok: true, message: text });
        expect(note.length).toBeGreaterThan(FOLD_OVER_CHARS);
        const turns: ADLoopTurn[] = [
            { role: 'user', content: 'List every video model.' },
            { role: 'user', hidden: true, content: note },
            { role: 'assistant', content: 'Here they are.' },
            { role: 'user', content: 'Now the sound ones.' },
        ];
        expect(foldForModel(turns)[1].content).toBe(`${note}\n${EARLIER_MARK}`); // FIX R1 (KC13-4): whole, marked earlier
    });

    it('compact = one line per model, grouped by maker, a keys line and a totals line', () => {
        const { text, models } = listModelsText(FAL, { medium: 'video' });
        const lines = text.split('\n');
        expect(lines[0]).toMatch(/^VIDEO — \d+ models \(\d+ by API key, \d+ on your GPU\)$/);
        expect(lines[1]).toMatch(/^Keys \(they stay in each browser — Settings → Keys\): /);
        expect(lines.at(-1)).toMatch(/^Totals: \d+ models, \d+ doors — \d+ proven, \d+ untested, \d+ unconnected.*; \d+ can run in this browser now$/);
        // Main generators: one line each. Finishing-only engines: named on their job's ONE line (section 5).
        for (const m of models.filter((x) => !isFinishingOnly(x) || x.doors.every((d) => d.gpu))) {
            expect(lines.filter((l) => l.replace('(older) ', '').startsWith(`  ${m.name} — `)).length, m.name).toBeGreaterThanOrEqual(1);
        }
        expect(text).not.toMatch(/at \d+×\d+/);
        expect(listModelsText(FAL, { maker: 'Seedance' }).text).toMatch(/ at (\d+×\d+|the smallest size \(exact size shown after the first take\))/);
    });

    it('maker groups follow the Models page order (ByteDance before Google before Kling …)', () => {
        const { text } = listModelsText(FAL, { medium: 'video' });
        const makers = text.split('\n').filter((l) => /^ \S/.test(l)).map((l) => l.trim());
        const at = (m: string) => makers.indexOf(m);
        for (const [a, b] of [['ByteDance', 'Google'], ['Google', 'Kling']]) if (at(a) >= 0 && at(b) >= 0) expect(at(a), `${a} before ${b}`).toBeLessThan(at(b));
    });

    it('short price and one status word come from cellTruth\'s own words, never a new number', () => {
        expect(shortPrice('$0.17/s at 1280×704')).toBe('$0.17/s');
        expect(shortPrice('$0.04/picture at 1024×1024')).toBe('$0.04/picture');
        expect(shortPrice('no price yet')).toBe('no price');
        expect(shortPrice(GPU_PRICE)).toBe('GPU time');
        expect(statusWord({ status: 'proven', state: 'proven' })).toBe('proven');
        expect(statusWord({ status: 'not-tested', state: 'not tested yet' })).toBe('untested');
        expect(statusWord({ status: 'needs-key', state: 'proven · add your fal key to use' })).toBe('proven, needs key');
        expect(statusWord({ status: 'proven', state: 'proven', closesOn: 'Nov 17' })).toBe('proven, closes Nov 17');
        expect(statusWord({ status: 'closed', state: 'closed', closesOn: 'Nov 1' })).toBe('closed');
    });
});

describe('3 · GPU rows are honest: answers now or not connected, never free, their own group', () => {
    it('the grid has GPU doors (else this check proves nothing)', () => {
        expect(gpuCells.length).toBeGreaterThan(5);
    });

    it('GPU down → not usable; GPU answering → usable (unless not wired / closed)', () => {
        for (const c of gpuCells) {
            const down = doorTruth(c, c.jobs[0], ctx(ALL_FIELDS, false));
            expect(down.usable, c.menuId).toBe(false);
            expect(['needs-gpu', 'not-connected', 'closed'], c.menuId).toContain(down.status);
            // DFR (2026-11-12): the GPU answering is not enough — usable only once its gate's Fidelity door answered (dfr-engine-lock).
            const up = doorTruth(c, c.jobs[0], c.menuId === 'comfyui|ltx-2.5-dfr' ? { ...ctx([], true), dfrBlocked: null } : ctx([], true));
            if (up.status !== 'not-connected' && up.status !== 'closed') expect(up.usable, c.menuId).toBe(true);
            if (c.menuId === 'comfyui|ltx-2.5-dfr') expect(doorTruth(c, c.jobs[0], ctx([], true)).usable).toBe(false);
        }
    });

    it('a GPU door costs "your GPU time", never "free"', () => {
        for (const c of gpuCells) expect(doorTruth(c, c.jobs[0], FAL).priceLabel).toBe(GPU_PRICE);
        for (const medium of MEDIA) {
            const { text } = listModelsText(FAL, { medium });
            expect(text.replace(/, not free/g, ''), medium).not.toMatch(/\bfree\b/i);
        }
        expect(gpuHeading(false)).toContain(GPU_NOT_CONNECTED);
        expect(gpuHeading(true)).toContain(GPU_CONNECTED);
        expect(gpuHeading(false)).toContain(`${GPU_PRICE}, not free`);
    });

    it('GPU models are a separate group at the bottom, never mixed into an API maker', () => {
        const head = GPU_GROUP.toUpperCase();
        for (const medium of MEDIA) {
            const models = catalogModels(GRID, FAL, { medium });
            const { text } = listModelsText(FAL, { medium });
            const gpuNames = models.filter((m) => m.doors.some((d) => d.gpu)).map((m) => m.name);
            if (!gpuNames.length) continue;
            const i = text.indexOf(`\n ${head}`);
            expect(i, `${medium} has a GPU group`).toBeGreaterThan(0);
            const api = text.slice(0, i);
            const gpu = text.slice(i);
            for (const n of gpuNames) {
                expect(gpu, n).toContain(n);
                const gpuOnly = models.find((m) => m.name === n)!.doors.every((d) => d.gpu);
                if (gpuOnly) expect(api.split('\n').some((l) => l.startsWith(`  ${n} — `)), `${n} in an API group`).toBe(false);
            }
            expect(api.split('\n').slice(2).join('\n')).not.toMatch(/your GPU|GPU time/);
        }
    });

    it('the short default list keeps the GPU apart and says whether it answers, and that it is not free', () => {
        const { text } = listModelsText(FAL);
        expect(text).toMatch(/ On your GPU: /);
        expect(text).toContain(`Your GPU: ${GPU_NOT_CONNECTED}; it costs ${GPU_PRICE}, not free.`);
        expect(listModelsText(ctx([], true)).text).toContain(`Your GPU: ${GPU_CONNECTED}`);
    });
});

describe('4 · every door says whether its key is in this browser', () => {
    it('the compact keys line names each API door once', () => {
        const { text, models } = listModelsText(FAL, { medium: 'video' });
        const keys = text.split('\n')[1];
        expect(keys).toMatch(/key in this browser: [^·]*fal\.ai/);
        expect(keys).toMatch(/no key in this browser: [^·]*OpenRouter/);
        const doors = new Set(models.flatMap((m) => m.doors).filter((d) => !d.gpu).map((d) => d.door));
        for (const d of doors) expect(keys, d).toContain(d);
    });

    it('the detail view says the key on every door line', () => {
        const { text } = listModelsText(FAL, { maker: 'Seedance' });
        const doorLines = text.split('\n').filter((l) => l.startsWith('    · '));
        expect(doorLines.length).toBeGreaterThan(1);
        for (const l of doorLines) expect([KEY_HELD, KEY_MISSING, GPU_NOT_CONNECTED, GPU_CONNECTED].some((w) => l.endsWith(`— ${w}`)), l).toBe(true);
    });
});

/* t_70c88719: every new finishing engine used to add a line, so the video shelf crossed the fold limit as engines
 * landed (4531 > 4500 with 4 more). Finishing-only engines now share ONE line per job; detail stays on request. */
describe('5 · the shelf scales: finishing engines share one line per job, every model still findable', () => {
    /** The real grid + `n` synthetic finishing-only video rows, cloned from the grid's own finishing rows. */
    function gridWithExtraFinishers(n: number): GridRow[] {
        const sources = catalogModels(GRID, FAL, { medium: 'video' }).filter((m) => isFinishingOnly(m) && m.doors.every((d) => !d.gpu));
        expect(sources.length, 'the grid has finishing-only video engines to clone').toBeGreaterThan(2);
        const extra = Array.from({ length: n }, (_, i) => {
            const src = GRID.find((r) => r.rowId === sources[i % sources.length].rowId)!;
            return { ...src, rowId: `test-extra-finisher-${i + 1}`, name: `Test Finisher ${i + 1}` };
        });
        return [...GRID, ...extra];
    }
    const shelfOf = (grid: readonly GridRow[], c: TruthContext) => {
        const models = catalogModels(grid, c, { medium: 'video' });
        return { models, text: catalogText(models, { medium: 'video' }, c) };
    };
    const finishLines = (text: string) => text.split('\n').filter((l) => /^ {2}[a-z ]+: \d+ engines?( \(\d+ can run now\))? — /.test(l));

    it('the real video shelf: a finishing-only engine has no line of its own, only its job line', () => {
        const { text, models } = shelfOf(GRID, ctx([]));
        const finishers = models.filter((m) => isFinishingOnly(m) && m.doors.every((d) => !d.gpu));
        expect(finishers.length).toBeGreaterThan(2);
        const lines = text.split('\n');
        for (const m of finishers) {
            expect(lines.some((l) => l.replace('(older) ', '').startsWith(`  ${m.name} — `)), `${m.name} has its own line`).toBe(false);
            expect(finishLines(text).some((l) => l.includes(m.name)), `${m.name} on a job line`).toBe(true);
        }
        // A main generator keeps its own line with its price.
        expect(text).toMatch(/^ {2}Seedance 2\.5 — fal\.ai \$/m);
    });

    it('one line per finishing job, with its real engine count', () => {
        const { text, models } = shelfOf(GRID, ctx([]));
        const lines = finishLines(text);
        const jobsSeen = lines.map((l) => l.trim().split(':')[0]);
        expect(new Set(jobsSeen).size, 'no job said twice').toBe(jobsSeen.length);
        for (const l of lines) {
            const word = l.trim().split(':')[0];
            const job = [...SHELF_FOLD_JOBS].find((j) => jobWords(j) === word)!;
            expect(job, word).toBeTruthy();
            const n = models.filter((m) => isFinishingOnly(m) && m.doors.some((d) => !d.gpu) && m.jobs.includes(job)).length;
            expect(l, word).toMatch(new RegExp(`^  ${word}: ${n} engines?( \\(\\d+ can run now\\))? — `));
        }
    });

    it.each([['no keys', ctx([])], ['every key + GPU', ctx(ALL_FIELDS, true)]] as const)(
        'with 15 more finishing engines the video shelf still fits under the fold limit (%s)', (_label, c) => {
            const { text, models } = shelfOf(gridWithExtraFinishers(15), c);
            expect(models.filter((m) => m.name.startsWith('Test Finisher ')).length).toBe(15);
            const note = studioNote('listModels', { ok: true, message: text, data: { models: models.length } });
            expect(note.length).toBeLessThanOrEqual(LIST_MODELS_FOLD);
            expect(LIST_MODELS_FOLD).toBe(4_500); // never raised to make this pass
            expect(FOLD_OVER_CHARS).toBeLessThan(LIST_MODELS_FOLD);
            for (const m of models) expect(text, m.name).toContain(m.name);
        });

    it('every model on the shelf (the 15 extra included) is in the detailed listing on request, with its door and price', () => {
        const grid = gridWithExtraFinishers(15);
        for (const c of [ctx([]), ctx(ALL_FIELDS, true)]) {
            const { models } = shelfOf(grid, c);
            for (const m of models as CatalogModel[]) {
                const detail = catalogText(catalogModels(grid, c, { maker: m.name }), { maker: m.name }, c);
                expect(detail, m.name).toMatch(new RegExp(`^ {2}${m.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} — `, 'm'));
                for (const d of m.doors) expect(detail, `${m.name} via ${d.door}`).toContain(`· ${d.door}: ${d.price} — ${d.state}`);
            }
        }
    });
});

describe('5b · repeated words are said once in a legend, never dropped as facts', () => {
    it('the compact door leaves out only what the keys line and the legend already say', () => {
        const none = new Set<string>();
        const fal = new Set(['fal.ai']);
        expect(compactStatus({ door: 'fal.ai', status: 'not-tested', state: 'not tested yet' }, fal)).toBe('');
        expect(compactStatus({ door: 'fal.ai', status: 'proven', state: 'proven' }, fal)).toBe('proven');
        // No key for that door anywhere here: the keys line says so; the door keeps "proven".
        expect(compactStatus({ door: 'fal.ai', status: 'needs-key', state: 'proven · add your fal key to use' }, none)).toBe('proven');
        expect(compactStatus({ door: 'fal.ai', status: 'needs-key', state: 'not tested yet · add your fal key to use' }, none)).toBe('');
        // The keys line says the door HAS a key, but this door still lacks one: it must say so itself.
        expect(compactStatus({ door: 'fal.ai', status: 'needs-key', state: 'proven · add your x key to use' }, fal)).toBe('proven, needs key');
        expect(compactStatus({ door: 'LTX', status: 'not-connected', state: 'not connected' }, none)).toBe('unconnected');
        expect(compactStatus({ door: 'fal.ai', status: 'proven', state: 'proven', closesOn: 'Nov 17' }, fal)).toBe('proven, closes Nov 17');
        expect(compactStatus({ door: 'fal.ai', status: 'closed', state: 'closed', closesOn: 'Nov 1' }, fal)).toBe('closed');
    });

    it('every compact shelf says the legend once, right under the keys line', () => {
        for (const medium of MEDIA) {
            const lines = listModelsText(FAL, { medium }).text.split('\n');
            expect(lines[2], medium).toBe(COMPACT_LEGEND);
            expect(lines.filter((l) => l === COMPACT_LEGEND).length, medium).toBe(1);
        }
    });
});
