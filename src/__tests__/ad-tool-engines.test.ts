/**
 * TOOLS-G3 (Axon live check 2026-11-07: "list every engine the Recast picker offers" — the AD couldn't).
 * The lock: the AD's engine list for a tool or job IS studio-bridge `toolEngines(job, ctx, opts)` —
 * the function the pickers call — same ids, same order, same usable/proven/greyed state, and THE Bridge
 * price (cell-price). An unknown word is a loud refusal that names the valid tools and jobs.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GRID } from '@/lib/studio-bridge/grid';
import { toolEngines } from '@/lib/studio-bridge/tool-engines';
import { cellBaseFacts } from '@/lib/studio-bridge/cell-facts';
import { cellPrice, priceThroughBridge, EXAMPLE_SECONDS } from '@/lib/studio-bridge/cell-price';
import { getProviderById } from '@/lib/studio-bridge/registry';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';
import {
    PICKER_TOOLS, NO_ENGINE_TOOLS, NAMED_JOB_TOOLS, engineRows, gridJobs, resolveToolJob, toolEnginesText, unknownToolMessage, normWords,
} from '@/lib/assistant-director/ad-tool-engines';
import { doorPriceWords, doorTruth } from '@/lib/assistant-director/ad-model-catalog';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';
import { studioNote, foldLimitFor } from '@/lib/assistant-director/ad-loop';

const ROOT = join(__dirname, '..', '..');
const TODAY = '2026-11-07';
const ctx = (fields: Iterable<string>, gpu = false): TruthContext => ({ keyBag: new Set(fields), gpuReachable: gpu, today: TODAY });
const ALL_FIELDS = new Set(GRID.flatMap((r) => r.cells).map((c) => cellBaseFacts(c).keyField).filter((f): f is string => !!f));
const CTXS: [string, TruthContext][] = [['no keys', ctx([])], ['fal only', ctx(['falKey'])], ['every key + GPU', ctx(ALL_FIELDS, true)]];

/** The jobs TOOLS-GRID.md says carry grid cells today (its own first paragraph — the doc is the inventory). */
function docJobs(): string[] {
    const md = readFileSync(join(ROOT, 'src/lib/studio-bridge/TOOLS-GRID.md'), 'utf8');
    const m = md.match(/Jobs WITH at least one GRID cell today[\s\S]*?:\s*`([^`]+)`/);
    if (!m) throw new Error('TOOLS-GRID.md lost its "Jobs WITH at least one GRID cell today" list');
    return m[1].split(',').map((s) => s.trim()).filter(Boolean);
}

describe('TOOLS-G3 lock — AD list == toolEngines list, for every tool job in TOOLS-GRID.md', () => {
    const jobs = docJobs();

    it('the doc lists real jobs and every one resolves by its own name', () => {
        expect(jobs.length).toBeGreaterThan(15);
        for (const j of jobs) {
            const r = resolveToolJob(j);
            expect(r.kind, j).toBe('engines');
            if (r.kind === 'engines') expect(r.queries.map((q) => q.job)).toEqual([j]);
        }
    });

    it.each(CTXS)('ids, order, usable, proven, status and greyed reason are toolEngines\' own (%s)', (_n, c) => {
        for (const j of jobs) {
            const q = { label: j, job: j as never };
            const want = toolEngines(j as never, c);
            const got = engineRows(q, c);
            expect(got.map((r) => r.id), j).toEqual(want.map((e) => e.cell.menuId));
            expect(got.map((r) => [r.usable, r.proven, r.status, r.reason]), j).toEqual(want.map((e) => [e.truth.usable, e.truth.proven, e.truth.status, e.truth.reason]));
        }
    });

    it('price is THE Bridge price (cell-price → cellTruth words, the Models page\'s), never a new number', () => {
        const c = ctx(['falKey']);
        for (const j of jobs) for (const r of engineRows({ label: j, job: j as never }, c)) {
            const cell = GRID.flatMap((x) => x.cells).find((x) => x.menuId === r.id)!;
            expect(r.price, `${j} ${r.id}`).toBe(doorPriceWords(cell, j, doorTruth(cell, j, c)));
            expect(r.price).not.toMatch(/\bfree\b|NaN|undefined|^\$0(\.0+)?\//i);
        }
    });

    it('the text lists the engines in the picker\'s order, one numbered line each', () => {
        const c = ctx(['falKey']);
        for (const j of jobs) {
            const res = toolEnginesText(j, c);
            expect(res.ok).toBe(true);
            if (!res.ok) continue;
            const lines = res.text.split('\n').filter((l) => /^ {2}\d+\. /.test(l));
            const want = toolEngines(j as never, c);
            expect(lines.length, j).toBe(want.length);
            want.forEach((e, i) => expect(lines[i].startsWith(`  ${i + 1}. ${e.name} · `), `${j} #${i + 1}`).toBe(true));
            const note = studioNote('readToolEngines', { ok: true, message: res.text });
            expect(note.length, `${j} note stays whole`).toBeLessThanOrEqual(foldLimitFor('readToolEngines'));
        }
    });
});

describe('TOOLS-G3 — the pickers: the AD asks toolEngines exactly what each picker asks', () => {
    it.each(PICKER_TOOLS.map((t) => [t.label, t] as const))('%s picker source calls the same toolEngines(job, …, {ability})', (_l, t) => {
        const src = readFileSync(join(ROOT, t.pickerFile), 'utf8');
        const ability = t.ability ? `,\\s*\\{\\s*ability:\\s*'${t.ability}'\\s*\\}` : '';
        const call = new RegExp(`toolEngines\\(\\s*'${t.job}'\\s*,\\s*\\w+${ability}\\s*\\)`);
        expect(src, `${t.pickerFile} no longer calls toolEngines('${t.job}'…) the way the AD does — update PICKER_TOOLS`).toMatch(call);
        if (t.auto) expect(src).toMatch(/'auto'/);
    });

    it('"recast", "Recast", "performance transfer", "the Recast picker" → the Recast list (= the pills)', () => {
        for (const w of ['recast', 'Recast', 'performance transfer', 'Performance-Transfer', 'the Recast picker', 'motion transfer']) {
            const r = resolveToolJob(w);
            expect(r.kind, w).toBe('engines');
            if (r.kind === 'engines') expect(r.queries.map((q) => [q.job, q.ability]), w).toEqual([['video-to-video', 'performance-transfer']]);
        }
        const c = ctx(['falKey']);
        const res = toolEnginesText('recast', c);
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        const pills = toolEngines('video-to-video', c, { ability: 'performance-transfer' });
        expect(res.lists[0].rows.map((r) => r.id)).toEqual(pills.map((e) => e.cell.menuId));
        expect(pills.length).toBe(11); // Marey 2026-11-29 added 2, switched OFF same day (fal sunset). VIDEO-GRID 2026-11-11: + Wan 2.2 Animate Replace, LivePortrait, Akool Character Swap (no engine dropped); same-model-doors-tools 2026-11-27: + Wan Replace's fal door LTX-LATEST: TODAY is 2026-11-07, so LTX-2 19B (closed 2026-12-10) is still open here beside LTX-2.3 22B
        expect(res.text).toMatch(/^RECAST — the Recast picker's engines, in its order \(11\)/);
        expect(res.text).toContain('Auto — ');
        // Runway Aleph (plain restyle) is not a Recast engine — the picker doesn't show it, nor does the AD.
        expect(res.text).not.toMatch(/Aleph/);
    });

    it('"matte" → the Matte card\'s list; "restyle a clip" → every video-to-video engine', () => {
        const m = resolveToolJob('matte');
        expect(m.kind === 'engines' && m.queries[0].job).toBe('video-matte');
        const r = resolveToolJob('restyle a clip');
        expect(r.kind === 'engines' && r.queries.map((q) => [q.job, q.ability])).toEqual([['video-to-video', undefined]]);
    });

    it('"upscale" and "background removal" give both the clip and the picture list', () => {
        const u = resolveToolJob('upscale');
        expect(u.kind === 'engines' && u.queries.map((q) => q.job)).toEqual(['upscale-video', 'upscale-image']);
        const b = resolveToolJob('background removal');
        expect(b.kind === 'engines' && b.queries.map((q) => q.job)).toEqual(['remove-background', 'video-matte']);
    });

    it('"merge" says plainly there is no engine to pick (never a guessed list)', () => {
        const r = toolEnginesText('merge', ctx([]));
        expect(r.ok).toBe(true);
        expect(r.text).toMatch(/no engine to pick/);
        expect(r.ok && r.lists).toEqual([]);
        for (const t of NO_ENGINE_TOOLS) expect(resolveToolJob(t.tool).kind, t.tool).toBe('no-engine');
    });

    it('an unknown word is a LOUD refusal naming the valid tools and every job', () => {
        const r = toolEnginesText('teleport', ctx([]));
        expect(r.ok).toBe(false);
        expect(r.text).toContain('"teleport" is not a tool or job the app knows');
        for (const t of PICKER_TOOLS) expect(r.text).toContain(t.label);
        for (const j of gridJobs()) expect(r.text).toContain(j);
        expect(r.text).not.toMatch(/an error occurred|try again/i);
        expect(unknownToolMessage('x')).toContain('Merge');
    });

    it('normWords drops "the", "picker", case and hyphens', () => {
        expect(normWords('The Recast Picker')).toBe('recast');
        expect(normWords('Text-To-Video')).toBe('text to video');
        expect(normWords("the matte tool's")).toBe('matte');
    });
});

describe('TOOLS-G3 — priced for a shot: the same door\'s Bridge price at the shot\'s size × its length', () => {
    it('a 5 s 720p shot: shot price = priceThroughBridge(720p) / 8 s × 5 s (or no price, said)', () => {
        const c = ctx(['falKey']);
        const shot = { name: 'Shot 3', durationSec: 5, resolution: '720p' };
        const rows = engineRows({ label: 'recast', job: 'video-to-video', ability: 'performance-transfer' }, c, shot);
        expect(rows.length).toBe(11); // (Marey Motion / Pose Transfer OFF 2026-11-29); + Wan 2.2 Animate Replace's fal door (same-model-doors-tools) LTX-LATEST: + LTX-2.3 22B (19B still open on TODAY)
        for (const r of rows) {
            const cell = GRID.flatMap((x) => x.cells).find((x) => x.menuId === r.id)!;
            const at = priceThroughBridge(getProviderById(cell.door.manifestId), cell.doorModelId, 'video-to-video', '720p');
            if (at != null) {
                // Marey (2026-11-29): a flat per-video price (ModelSpec.pricedPerRun, "$2.00 per video") is the same at any length.
                const flat = getProviderById(cell.door.manifestId)?.models.find((m) => m.id === cell.doorModelId)?.pricedPerRun;
                expect(r.shotUsd, r.id).toBe(flat ? +at.toFixed(2) : +(at / EXAMPLE_SECONDS * 5).toFixed(2));
                expect(r.shotPrice).toMatch(flat ? /^\$[\d.]+ a run$/ : /^about \$[\d.]+ for this 5 s shot at /);
            } else {
                const base = cellPrice(cell, 'video-to-video');
                expect(r.shotUsd, r.id).toBe(base.price == null ? null : +(base.price * 5).toFixed(2));
            }
        }
        const text = toolEnginesText('recast', c, { shot });
        // TOOLS-H5 / TOOLS-AD4: the label is never printed as the size — no width×height known → said plainly.
        expect(text.ok && text.text).toContain('priced for Shot 3 (5 s, exact size shown after the first take)');
        expect(text.ok && text.text).not.toMatch(/\b720p\b/);
    });
});

describe('TOOLS-G3 — the tools', () => {
    const read = AD_TOOLS.find((t) => t.key === 'readToolEngines')!;
    const list = AD_TOOLS.find((t) => t.key === 'listModels')!;

    it('readToolEngines is registered once, last, reads only, look-only', () => {
        expect(AD_TOOLS.filter((t) => t.key === 'readToolEngines').length).toBe(1);
        expect(AD_TOOLS.at(-144)?.key).toBe('readToolEngines'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk); storyboard-doors-3 +5 2026-11-25; F-9 +switchTimeline 2026-11-24; Finish the film +finishFilm 2026-11-23; AD-FIX F2 +2 (listLineReads, setApproval); S24 +5 voice / line-read tools; Step 3 +11 technical-script tools; Step 2 readScriptAgain +1; gpu-smoke-fixes-2 saveProjectToCloud +1; gpu-activity cancelGpuJob +1; gpu-test-holes lookAtPicture +1; ad-takes-drawer showTakesDrawer +1; muybridge-holes deleteBinItem +1 (openSettings removed by owner); TOOLS-AD6 readToolCards +1; TOOLS-AD5 setToolCard +1; // TOOLS-D2 appended addToolCard + makeToolCard after it; TOOLS-H4 +4; REPORTS-C +1 ; AD-DOOR-1 +9 canvas card tools ; AD-DOOR-2 +17 ; AD-DOOR-3 +10 ; Job 1 Bible-on-canvas +2 ; Job 2 pickLocationRoom +1 ; Job 3 Coverage & Blocking +2 ; clip-move moveClips +1 ; clip-relink relinkShotClip +1 // canvas doors appended readCanvas + cropOnCanvas + exportShotAudio (+3) ; LTX citizens +2 listGpuTools / checkClipTakes ; Training Studio +4 ; Make box p2 +2 (fillMakeBox, readMakeBox) ; Training captionTrainingClips +1; Long trainings +continueTraining 2026-11-19; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        expect(read.reads).toBe(true);
        expect(LOOK_ONLY_TOOLS.has('readToolEngines')).toBe(true);
    });

    it('listModels(job: "Recast") and readToolEngines(tool: "Recast") give the same list (the live miss)', async () => {
        vi.resetModules();
        const a = await list.run({ job: 'Recast' }, {} as never);
        const b = await read.run({ tool: 'Recast' }, {} as never);
        expect(a.ok).toBe(true);
        expect(a.message).toBe(b.message);
        expect(a.message).toMatch(/Recast picker/);
        const c = await list.run({ job: 'restyle a clip' }, {} as never);
        expect(c.ok).toBe(true);
    });

    it('an unknown job / missing tool / missing shot fail loudly with the real reason', async () => {
        const bad = await list.run({ job: 'teleport' }, {} as never);
        expect(bad.ok).toBe(false);
        expect(bad.message).toContain('Tools with an engine picker: Recast, Matte');
        const none = await read.run({}, {} as never);
        expect(none.ok).toBe(false);
        expect(none.message).toContain('Say which tool');
        const noShot = await read.run({ tool: 'recast', shotId: 'seg-nope' }, {} as never);
        expect(noShot.ok).toBe(false);
        expect(noShot.message).toContain('no shot with id "seg-nope"');
    });
});

describe('TOOLS-H1 — "no engine" is DERIVED from the grid, never a hand list that can lie', () => {
    const cellsFor = (job: string) => GRID.flatMap((r) => r.cells).filter((c) => (c.jobs as string[]).includes(job)).length;

    it('every grid job with a cell never answers "no engine" — by its id, its words, or a named tool for it', () => {
        for (const j of gridJobs()) {
            expect(cellsFor(j), j).toBeGreaterThan(0);
            expect(resolveToolJob(j).kind, j).toBe('engines');
            expect(resolveToolJob(normWords(j)).kind, j).toBe('engines');
        }
        for (const t of NAMED_JOB_TOOLS) {
            if (cellsFor(t.job) === 0) continue;
            for (const w of [t.tool, t.label, ...t.words]) {
                const r = resolveToolJob(w);
                expect(r.kind, w).toBe('engines');
                if (r.kind === 'engines') expect(r.queries.map((q) => q.job), w).toEqual([t.job]);
            }
        }
    });

    it.each([
        ['refine', 'refine'], ['refine details', 'refine'], ['Refine Details card', 'refine'],
        ['decompress', 'decompress'], ['decompression', 'decompress'],
        ['clean plate', 'clean-plate'], ['cleanplate', 'clean-plate'], ['remove an object', 'clean-plate'],
        ['grade', 'grade'], ['color grade', 'grade'],
    ])('"%s" → the %s engine list (the grid has cells for it)', (word, job) => {
        expect(cellsFor(job)).toBeGreaterThan(0);
        const r = resolveToolJob(word);
        expect(r.kind, word).toBe('engines');
        if (r.kind === 'engines') expect(r.queries.map((q) => q.job)).toEqual([job]);
        const res = toolEnginesText(word, ctx(['falKey']));
        expect(res.ok && res.text).not.toMatch(/no engine in the app yet/);
        expect(res.ok && res.lists[0].rows.length).toBe(cellsFor(job));
    });

    it('"merge" stays "no engine" (it runs in the browser, no AI)', () => {
        expect(resolveToolJob('merge').kind).toBe('no-engine');
        expect(NO_ENGINE_TOOLS.some((t) => t.tool === 'merge')).toBe(true);
    });

    it('lock: every NO_ENGINE_TOOLS entry other than merge maps to a job with 0 GRID cells', () => {
        for (const t of NO_ENGINE_TOOLS) {
            if (t.tool === 'merge') continue;
            const named = NAMED_JOB_TOOLS.find((n) => n.tool === t.tool);
            expect(named, `${t.tool} must name the grid job it waits for`).toBeTruthy();
            expect(cellsFor(named!.job), `${t.tool} → ${named!.job}`).toBe(0);
            expect(gridJobs()).not.toContain(named!.job);
        }
        for (const t of ['refine', 'decompress', 'clean-plate']) expect(NO_ENGINE_TOOLS.map((x) => x.tool)).not.toContain(t);
    });

    it('relight for clips is "no engine" only because the grid has no clip-relight job', () => {
        const r = NAMED_JOB_TOOLS.find((t) => t.tool === 'relight')!;
        expect(gridJobs()).not.toContain(r.job);
        expect(resolveToolJob('relight a clip').kind).toBe('no-engine');
    });
});
