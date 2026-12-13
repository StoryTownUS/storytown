/**
 * GRID 4e + GRID-HONEST — listModels: the AD knows every model in the app's model grid, and says about
 * each door EXACTLY what the Models page says (cellTruth over the cell's Bridge facts, with THIS browser's
 * keys and the live GPU answer). No AD-only key, GPU, closing or price rule.
 */
import { describe, it, expect, vi } from 'vitest';
import { GRID, type GridCell } from '@/lib/studio-bridge/grid';
import { cellTruth, KEY_HELD, KEY_MISSING, NO_PRICE_LABEL, type TruthContext } from '@/lib/studio-bridge/cell-truth';
import { cellBaseFacts } from '@/lib/studio-bridge/cell-facts';
import { cellFacts } from '@/lib/studio-bridge/cell-price';
import {
    catalogModels, catalogText, listModelsText, doorPriceWords, doorTruth, jobShelf, CATALOG_FIT,
} from '@/lib/assistant-director/ad-model-catalog';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';
import { listVideoEngines } from '@/lib/assistant-director/ad-muybridge-tools';

const TODAY = '2026-11-07';
const ctx = (fields: string[], gpu = false): TruthContext => ({ keyBag: new Set(fields), gpuReachable: gpu, today: TODAY });
const FAL = ctx(['falKey']);
const NONE = ctx([]);
const row = (name: string) => GRID.find((r) => r.name === name)!; // throws below if a row is renamed

describe('listModels — every grid row, once per shelf', () => {
    it('every GRID row appears exactly once on each shelf it has jobs on', () => {
        const models = catalogModels(GRID, FAL);
        for (const r of GRID) {
            const shelves = new Set(r.cells.flatMap((c) => c.jobs.map(jobShelf)));
            expect(shelves.size, `${r.name} has no jobs`).toBeGreaterThan(0);
            for (const shelf of shelves) {
                expect(models.filter((m) => m.rowId === r.rowId && m.medium === shelf).length, `${r.name} on ${shelf}`).toBe(1);
            }
            expect(models.filter((m) => m.rowId === r.rowId).length).toBe(shelves.size);
        }
    });

    it('the short default list names every row by its maker\'s name, and fits one studio note', () => {
        const { text } = listModelsText(FAL);
        for (const r of GRID) expect(text, r.name).toContain(r.name);
        expect(text.length).toBeLessThanOrEqual(CATALOG_FIT);
        expect(text).toMatch(/older: /);
    });

    it('a filtered shelf names every model on it, whole (never a silent cut)', () => {
        for (const medium of ['video', 'picture', 'sound', 'upscale', 'lipsync'] as const) {
            const { text, models } = listModelsText(FAL, { medium });
            expect(text).not.toMatch(/cut|not shown/);
            for (const m of models) expect(text, `${medium}: ${m.name}`).toContain(m.name);
        }
    });

    it('older versions fold under "older" (Seedance 2.0 under 2.5, same maker)', () => {
        const video = catalogModels(GRID, FAL, { medium: 'video' });
        expect(video.find((m) => m.name === 'Seedance 2.0')?.older).toBe(true);
        expect(video.find((m) => m.name === 'Seedance 2.5')?.older).toBe(false);
    });
});

describe('listModels — doors: key, state, price (all from cellTruth)', () => {
    it('every door\'s status, usable and key words are cellTruth\'s, for every cell', () => {
        for (const c of [FAL, NONE, ctx(['falKey', 'openrouterKey'], true)]) {
            for (const m of catalogModels(GRID, c)) for (const d of m.doors) {
                const cell = GRID.find((r) => r.rowId === m.rowId)!.cells.find((x) => x.menuId === d.menuId)!;
                const t = cellTruth(cellFacts(cell, d.job as never), c);
                expect(d.status, `${m.name} via ${d.door}`).toBe(t.status);
                expect(d.open, `${m.name} via ${d.door}`).toBe(t.usable);
                expect(d.state).toBe(t.label);
                expect(d.price.startsWith(t.priceLabel), `${m.name} via ${d.door}: ${d.price}`).toBe(true);
            }
        }
    });

    it('a door with no key in this browser says so; one with its key says "key in this browser"', () => {
        const { text } = listModelsText(NONE, { maker: 'Veo' });
        expect(text).toContain(KEY_MISSING);
        expect(text).not.toMatch(/— key in this browser$/m);
        expect(listModelsText(FAL, { maker: 'Veo' }).text).toMatch(/fal\.ai: .* — key in this browser$/m);
    });

    it('Seedance 2.0 lists both fal and OpenRouter, each with its own Bridge price', () => {
        const sd = catalogModels(GRID, FAL, { medium: 'video', maker: 'Seedance' }).find((m) => m.name === 'Seedance 2.0')!;
        const fal = sd.doors.find((d) => d.door === 'fal.ai')!;
        const or = sd.doors.find((d) => d.door === 'OpenRouter')!;
        expect(fal && or).toBeTruthy();
        // fal prices Seedance 2.0 at its smallest size; pixel-table has no pixels for it yet, so it says so.
        expect(fal.price).toMatch(/^\$\d+(\.\d+)?\/s at (\d+×\d+|the smallest size \(exact size shown after the first take\))$/);
        expect(fal.price).not.toBe(or.price);
        expect(fal.key).toBe(KEY_HELD);
        expect(or.key).toBe(KEY_MISSING);
        expect(or.open).toBe(false);
    });

    it('OpenRouter Veo 3.1 Fast (a same-model door with no menu row) is listed with its own key', () => {
        const cell = GRID.flatMap((r) => r.cells).find((c) => c.routedOnly && c.doorModelId === 'google/veo-3.1-fast')!;
        expect(cell, 'OpenRouter Veo 3.1 Fast cell is on the grid').toBeTruthy();
        expect(cell.menuModel).toBeUndefined();
        const fast = catalogModels(GRID, ctx(['openrouterKey']), { medium: 'video', maker: 'Veo' }).find((m) => m.name === 'Veo 3.1 Fast')!;
        const door = fast.doors.find((d) => d.menuId === cell.menuId)!;
        expect(door.door).toBe('OpenRouter');
        expect(door.key).toBe(KEY_HELD);
    });

    it('every same-model door (Veo 3.1 Fast/Lite, Kling, Seedance, Wan, Omni on OpenRouter) is listed', () => {
        const routed = GRID.flatMap((r) => r.cells).filter((c) => c.routedOnly);
        expect(routed.length).toBeGreaterThan(0);
        const listed = new Set(catalogModels(GRID, FAL).flatMap((m) => m.doors.map((d) => d.menuId)));
        for (const c of routed) expect(listed.has(c.menuId), c.menuId).toBe(true);
        const orListed = catalogModels(GRID, FAL, { medium: 'video' }).flatMap((m) => m.doors).filter((d) => d.door === 'OpenRouter').map((d) => d.menuId);
        for (const id of ['google/veo-3.1-fast', 'google/veo-3.1-lite', 'kwaivgi/kling-v3.0-pro', 'bytedance/seedance-2.0', 'alibaba/wan-3.0', 'google/gemini-omni-1.2-flash']) {
            expect(orListed.some((m) => m.endsWith(`|${id}`)), id).toBe(true);
        }
    });

    it('no grid cell throws', () => {
        for (const r of GRID) for (const c of r.cells) for (const j of c.jobs) {
            expect(() => doorTruth(c, j, FAL), `${r.name} via ${c.door.doorName}`).not.toThrow();
        }
    });

    it('a closing date shows on the cell, and a passed date closes it', () => {
        // RETIRED-MODELS-SWAP (2026-11-24): fal still sells Veo 3.1 (no banner) — its passed 2026-11-17 date was removed,
        // so it is open again. The date rule itself is still locked on a dated copy of that cell.
        const cell = row('Veo 3.1').cells.find((c) => c.door.manifestId.startsWith('fal'))!;
        expect(cell.retiringAt).toBeUndefined();
        expect(doorTruth(cell, cell.jobs[0], FAL).status).not.toBe('closed');
        const dated = { ...cell, retiringAt: '2026-11-17' };
        expect(doorTruth(dated, dated.jobs[0], { ...FAL, today: '2026-11-01' }).closesOn).toBe('2026-11-17');
        expect(doorTruth(dated, dated.jobs[0], { ...FAL, today: '2099-01-01' })).toMatchObject({ status: 'closed', usable: false });
    });

    it('"proven" only where proofs.ts holds a run for that exact door + model id', () => {
        for (const m of catalogModels(GRID, FAL)) for (const d of m.doors) {
            const cell = GRID.find((r) => r.rowId === m.rowId)!.cells.find((x) => x.menuId === d.menuId)!;
            expect(d.state.startsWith('proven'), `${m.name} via ${d.door}`).toBe(cellBaseFacts(cell).proven);
        }
    });

    it('never invents a price: a door with no price function says "no price yet"; no $0, no "free"', () => {
        const cell: GridCell = { ...row('Veo 3.1').cells[0], price: undefined, door: { ...row('Veo 3.1').cells[0].door, manifestId: 'no-such-door' } };
        const t = doorTruth(cell, 'text-to-video', FAL);
        expect(doorPriceWords(cell, 'text-to-video', t)).toBe(NO_PRICE_LABEL);
        for (const m of catalogModels(GRID, FAL)) for (const d of m.doors) {
            expect(d.price, `${m.name} via ${d.door}`).toMatch(/^(your GPU time$|\$[\d.]+\/(s|picture|run|1k characters)( listed)?( at (\d+×\d+|the smallest size \(exact size shown after the first take\)))?$|no price yet$|price not published by [A-Za-z. ]+( \([^)]*\))?$)/);
            expect(d.price, `${m.name} via ${d.door}`).not.toMatch(/^\$0(\.0+)?\/|NaN|undefined|\bfree\b/i);
        }
    });
});

describe('listModels — the tool', () => {
    const tool = AD_TOOLS.find((t) => t.key === 'listModels')!;

    it('is registered once, reads only, and counts as look-only for the honesty check', () => {
        expect(AD_TOOLS.filter((t) => t.key === 'listModels').length).toBe(1);
        expect(tool.reads).toBe(true);
        expect(LOOK_ONLY_TOOLS.has('listModels')).toBe(true);
        expect(AD_TOOLS[AD_TOOLS.length - 145].key).toBe('listModels'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk); storyboard-doors-3 +5 2026-11-25; F-9 +switchTimeline 2026-11-24; Finish the film +finishFilm 2026-11-23; AD-FIX F2 +2 (listLineReads, setApproval); S24 +5 voice / line-read tools; Step 3 +11 technical-script tools; Step 2 readScriptAgain +1; gpu-smoke-fixes-2 saveProjectToCloud +1; gpu-activity cancelGpuJob +1; gpu-test-holes lookAtPicture +1; ad-takes-drawer showTakesDrawer +1; muybridge-holes deleteBinItem +1 (openSettings removed by owner); TOOLS-AD6 readToolCards +1; TOOLS-AD5 setToolCard +1; // TOOLS-G3 readToolEngines + TOOLS-D2 appended addToolCard + makeToolCard after it; TOOLS-H4 +4; REPORTS-C +1 ; AD-DOOR-1 +9 canvas card tools ; AD-DOOR-3 +10 ; Job 1 Bible-on-canvas +2 ; Job 2 pickLocationRoom +1 ; Job 3 Coverage & Blocking +2 ; clip-move moveClips +1 ; clip-relink relinkShotClip +1 // canvas doors appended readCanvas + cropOnCanvas + exportShotAudio (+3) ; LTX citizens +2 listGpuTools / checkClipTakes ; Training Studio +4 ; Make box p2 +2 (fillMakeBox, readMakeBox) ; Training captionTrainingClips +1 ; Project LoRAs +3; Long trainings +continueTraining 2026-11-19; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
    });

    it('runs with filters and says the real reason when nothing matches', async () => {
        vi.resetModules();
        const ok = await tool.run({ maker: 'Seedance', medium: 'video' }, {} as never);
        expect(ok.ok).toBe(true);
        expect(ok.message).toContain('Seedance 2.0');
        const none = await tool.run({ maker: 'Nobody Films' }, {} as never);
        expect(none.ok).toBe(false);
        expect(none.message).toContain('named "Nobody Films"');
        const bad = await tool.run({ medium: 'smell' }, {} as never);
        expect(bad.ok).toBe(false);
        expect(bad.message).toContain('picture, video, sound, upscale, lipsync');
    });

    it('listVideoEngines points at listModels for non-video questions', () => {
        expect(listVideoEngines.description).toContain('use listModels');
    });

    it('catalogText: no filter = names only; a filter = prices', () => {
        const models = catalogModels(GRID, FAL);
        expect(catalogText(models, {}, FAL)).not.toMatch(/\$\d/);
        expect(catalogText(models.filter((m) => m.medium === 'video'), { medium: 'video' }, FAL)).toMatch(/\$\d[\d.]*\/s/);
        expect(catalogText(models.filter((m) => /Kling/.test(m.maker)), { maker: 'Kling' }, FAL)).toMatch(/at \d+×\d+/);
    });
});
