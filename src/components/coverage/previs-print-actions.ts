/* ═══════════════════════════════════════════════════════════════
   previs-3-print (owner GO + autopilot 2026-11-30) — PRINT a previs take. ONE function per action, the room's Print
   button AND the AD:
     printShotPrevis(shot)    Print in Shot mode AND the AD's printShotPrevis: snapshots the shot's Blocking NOW, queues
                              ONE print at a time (a second one says "In line"), records it in the background (offscreen,
                              lib/set3d/print-previs) with a job chip "Printing Previs 1A · take 3" + "40 of 96 frames",
                              saves both files with putMediaToBin + MediaKey.shotPrevis (never a blob:), adds the take ON
                              THE SHOT ROW (by shot id; newest = picked), reads it back, then a toast. Failure = red chip +
                              toast in plain words; nothing saved. Returns at once with the take number and `done`.
     listPrevisTakes(shot)    the shot's takes in words (picked marked) — the AD's listPrevisTakes
     pickPrevisTake(shot, n)  pick an older (or newer) take — never deletes one
     previsStatusOf(sceneId, lineId)  the picked take + "Blocking changed since take N — Print to update" (the room's bar)
   Closing the room / editing never prints by itself: only these doors call printShotPrevis.
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { failJob, finishJob, reportJob, startJob } from '@/stores/job-status-store';
import { appToast } from '@/hooks/use-app-toast';
import { MediaKey, type ShotRow } from '@/lib/schema';
import {
    changedSinceWords, nextPrevisTakeNumber, pickedPrevisTake, previsBlockingKey, previsFps, previsPixels, previsTakeName,
    printFrameTimes, withPrevisTake, type PrevisTake,
} from '@/lib/set3d/previs-print';
import { previsLengthOf } from '@/lib/set3d/previs';
import { previsCardLine } from '@/lib/bin-previs';
import { findShot } from './camera-actions';
import { roomFigures, roomShotName, seeInRoomBlocker } from './blocking-3d-actions';
import { previsContextOf } from './previs-play-actions';
import { followPrevisLength } from './shot-length-actions';
import { previsLengthOfRow } from '@/lib/shot-lengths';
import { readShotBackgroundCrop } from './background-crop-actions';
import { readSceneCoverage } from './coverage-actions';

export const PRINT_JOB_KIND = 'previs-print';
export const PRINT_ENGINE = 'this browser (3D room)';

function project() {
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('No project open.');
    return p;
}

/** Everything a print needs, read NOW (the take = the Blocking as it is when Print is pressed). Throws in plain words. */
/** `aspect` = print at this frame shape (previs-4-card "Print for 9:16"); default = the shot's / the project's. */
export function printInputsOf(sceneId: string, lineId: string, aspect?: string) {
    const block = seeInRoomBlocker(sceneId);
    if (block) throw new Error(block.words);
    const { cov, ctx } = previsContextOf(sceneId, lineId);
    const view = readShotBackgroundCrop(sceneId, lineId, 'start');
    const p = project();
    const line = cov.lines.find((l) => l.id === lineId);
    const row = line?.shotId ? p.shotRows.find((r) => r.id === line.shotId) : undefined;
    if (!row) throw new Error('This shot has no storyboard shot yet — a previs is saved on its storyboard shot.');
    if (!view.crop.worldRef || !view.set3d) throw new Error('This scene has no 3D set walk-in file to print the previs in.');
    const loc = p.bibleEntities.find((e) => e.id === ctx.locationId);
    const { width, height } = previsPixels(aspect ?? row.aspectRatioOverride ?? p.outputAspect ?? '16:9');
    const fps = previsFps(undefined); // ponytail: no project / shot frame rate is saved yet → 24
    const people = roomFigures(sceneId, lineId, ['cameras']).people;
    const bodies = Object.fromEntries(people.map((x) => [x.id, x.body]));
    const lengthS = previsLengthOf(ctx).seconds;
    return {
        row, cov, ctx, people, width, height, fps, lengthS, times: printFrameTimes(lengthS, fps),
        worldRef: view.crop.worldRef, set: view.set3d, roomShapeKey: loc?.media?.colliderRef,
        blockingKey: previsBlockingKey(cov, lineId, ctx, { width, height, fps, worldRef: view.crop.worldRef, bodies }),
    };
}

/* ─── one print at a time ─── */
let printLine: Promise<unknown> = Promise.resolve();
let printing: string | null = null; // the take being drawn now ("Previs 1A · take 3")
let waiting = 0;
/** Take numbers handed out this session (shot id → highest): a queued take keeps its number. */
const reserved = new Map<string, number>();

/** Tests only. */
export function __resetPrintLineForTests(): void { printLine = Promise.resolve(); printing = null; waiting = 0; reserved.clear(); }
/** Is a print running or waiting? (the room's Print button shows "In line" wording) */
export const printsBusy = () => printing !== null || waiting > 0;

/** The drawing + encoding (injected in tests; the app = lib/set3d/print-previs). */
export type PrintRenderer = (job: import('@/lib/set3d/print-previs').PrintJob) => Promise<{ previs: Blob; guide: Blob; guideOf: PrevisTake['guideOf'] }>;
let renderTake: PrintRenderer = async (job) => (await import('@/lib/set3d/print-previs')).renderPrevisTake(job);
export function __setPrintRendererForTests(r: PrintRenderer | null): void {
    renderTake = r ?? (async (job) => (await import('@/lib/set3d/print-previs')).renderPrevisTake(job));
}

const newTakeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

/** Print AND the AD. Returns at once (the take number + words); `done` settles when it is saved (or fails, loudly). */
export function printShotPrevis(shot: string, opts: { aspect?: string } = {}): { shotId: string; sceneId: string; lineId: string; n: number; name: string; words: string; done: Promise<PrevisTake> } {
    const row0 = findShot(shot);
    const cov = readSceneCoverage(row0.sceneId);
    const line = cov?.lines.find((l) => l.shotId === row0.id);
    if (!line?.setupId) throw new Error('This shot has no camera on the floor plan yet — place it in Blocking first.');
    const sceneId = row0.sceneId, lineId = line.id;
    const input = printInputsOf(sceneId, lineId, opts.aspect); // loud before anything is queued
    const shotName = roomShotName(sceneId, lineId);
    const n = Math.max(nextPrevisTakeNumber(input.row), (reserved.get(input.row.id) ?? 0) + 1);
    reserved.set(input.row.id, n);
    const name = previsTakeName(shotName, n);
    const jobId = `${PRINT_JOB_KIND}:${input.row.id}:${n}`;
    const ahead = printing;
    startJob({
        id: jobId, kind: PRINT_JOB_KIND, engine: PRINT_ENGINE, what: `Printing ${name}`,
        target: { kind: 'storyboard-shot', id: input.row.id }, phase: ahead || waiting ? 'waiting' : 'making',
        note: `${input.times.length} frames · ${input.width}×${input.height}`,
    });
    if (ahead || waiting) reportJob(jobId, { ahead: `waiting for ${ahead ?? 'the print before it'} — one print at a time` });
    waiting++;
    const run = async (): Promise<PrevisTake> => {
        waiting--;
        printing = name;
        try {
            const total = input.times.length;
            reportJob(jobId, { phase: 'making', step: 0, of: total * 2, note: `Previs — 0 of ${total} frames` });
            const out = await renderTake({
                cov: input.cov, lineId, ctx: input.ctx, worldRef: input.worldRef, set: input.set, roomShapeKey: input.roomShapeKey,
                people: input.people, width: input.width, height: input.height, fps: input.fps, times: input.times,
                onFrame: (file, done) => reportJob(jobId, {
                    step: (file === 'guide' ? total : 0) + done, of: total * 2,
                    note: `${file === 'previs' ? 'Previs' : 'Motion guide'} — ${done} of ${total} frames`,
                }),
            });
            reportJob(jobId, { phase: 'saving', note: 'saving both files to the Bin and the shot' });
            const take = await saveTake(input.row.id, n, out, {
                shotName, sceneId, lineId, width: input.width, height: input.height, fps: input.fps, frames: total,
                lengthS: input.lengthS, blockingKey: input.blockingKey,
            });
            finishJob(jobId);
            appToast.success(`${name} printed`, `${previsCardLine(take)} — saved on shot ${shotName} and in the Bin.`, 'Previs');
            return take;
        } catch (err) {
            const why = err instanceof Error ? err.message : String(err);
            failJob(jobId, why, 'no');
            appToast.error(`${name} did not print.`, why, 'Previs');
            throw new Error(why);
        } finally {
            printing = null;
        }
    };
    const done = printLine.then(run, run);
    printLine = done.catch(() => undefined); // the line goes on; the failure went to its chip, toast and `done`
    const words = ahead || waiting > 1
        ? `${name} is in line — one print at a time (waiting for ${ahead ?? 'the print before it'}). ${input.times.length} frames at ${input.width}×${input.height}, ${input.fps} fps.`
        : `Printing ${name} in the background — ${input.times.length} frames at ${input.width}×${input.height}, ${input.fps} fps (Previs + Motion guide).`;
    return { shotId: input.row.id, sceneId, lineId, n, name, words, done };
}

/** Both files to the Bin (putMediaToBin + MediaKey — never a blob: URL), then the take on the shot row, read back. */
async function saveTake(
    shotId: string, n: number, out: { previs: Blob; guide: Blob; guideOf: PrevisTake['guideOf'] },
    meta: Pick<PrevisTake, 'shotName' | 'sceneId' | 'lineId' | 'width' | 'height' | 'fps' | 'frames' | 'lengthS' | 'blockingKey'>,
): Promise<PrevisTake> {
    if (!out.previs?.size || !out.guide?.size) throw new Error('The print came back empty — nothing was saved.');
    const { putMediaToBin } = await import('@/lib/bin-media');
    const { getMedia } = await import('@/lib/media-store');
    const pid = project().id;
    const takeId = newTakeId();
    const name = previsTakeName(meta.shotName, n);
    const previsKey = MediaKey.shotPrevis(pid, shotId, 'previs', takeId);
    const guideKey = MediaKey.shotPrevis(pid, shotId, 'guide', takeId);
    const previsAssetId = await putMediaToBin(out.previs, { mediaKey: previsKey, type: 'previs', label: name, shotRowId: shotId, tags: ['previs'] });
    const guideAssetId = await putMediaToBin(out.guide, { mediaKey: guideKey, type: 'previs', label: `${name} — Motion guide`, shotRowId: shotId, tags: ['previs', 'motion-guide'] });
    const take: PrevisTake = { n, previsKey, guideKey, previsAssetId, guideAssetId, madeAt: Date.now(), guideOf: out.guideOf, ...meta };
    const row = project().shotRows.find((r) => r.id === shotId);
    if (!row) throw new Error('The storyboard shot was removed while it printed — the files are in the Bin, not on a shot.');
    useProjectStore.getState().updateShotRow(shotId, withPrevisTake(row, take));
    // read back: the take is on the row, picked, and both files are in the media vault
    const back = project().shotRows.find((r) => r.id === shotId);
    if (pickedPrevisTake(back)?.n !== n) throw new Error('The take did not land on the shot — check the Bin for its files.');
    for (const k of [previsKey, guideKey]) if (!(await getMedia(k))?.size) throw new Error('A printed file is not in the Bin after saving — nothing to play.');
    followPrevisLength(shotId); // shot-lengths: a Muybridge shot that follows takes the picked take's length
    return take;
}

function rowOf(shot: string): ShotRow { return findShot(shot); }

/** "take 1 (4.0 s · 1280×704 · 24 fps), take 2 — picked" for the AD and the room. */
export function listPrevisTakes(shot: string): { shotId: string; takes: PrevisTake[]; picked: number | null; words: string } {
    const row = rowOf(shot);
    const takes = row.previsTakes ?? [];
    const picked = pickedPrevisTake(row)?.n ?? null;
    const len = previsLengthOfRow(row); // shot-lengths: the previs length read back with the takes
    const lengthWords = `The previs length is ${len.set ? `${len.seconds} s` : `not set (${len.seconds} s)`}.`;
    if (!takes.length) return { shotId: row.id, takes, picked, words: `This shot has no printed previs yet — Print it in the 3D room (Shot mode). ${lengthWords}` };
    const words = takes.map((t) => `${previsTakeName(t.shotName, t.n)} (${previsCardLine(t)})${t.n === picked ? ' — picked' : ''}`).join('; ');
    return { shotId: row.id, takes, picked, words: `${takes.length} previs take${takes.length === 1 ? '' : 's'}: ${words}. ${lengthWords}` };
}

/** Pick a take by number. Never deletes one. */
export function pickPrevisTake(shot: string, n: number): string {
    const row = rowOf(shot);
    const take = (row.previsTakes ?? []).find((t) => t.n === n);
    if (!take) throw new Error(`This shot has no previs take ${n}. ${listPrevisTakes(row.id).words}`);
    useProjectStore.getState().updateShotRow(row.id, { previsPicked: n });
    followPrevisLength(row.id); // shot-lengths: the picked take's length wins for a following Muybridge shot
    return `${previsTakeName(take.shotName, n)} is now the picked previs of this shot.`;
}

/** The room's bar: the picked take of the shot on this line + the quiet hint (null when it still matches). */
export function previsStatusOf(sceneId: string, lineId: string): { take: PrevisTake; changed: string | null } | null {
    const cov = readSceneCoverage(sceneId);
    const shotId = cov?.lines.find((l) => l.id === lineId)?.shotId;
    const row = shotId ? project().shotRows.find((r) => r.id === shotId) : undefined;
    const take = pickedPrevisTake(row);
    if (!take) return null;
    let key: string | null = null;
    // at the take's own shape (a 9:16 take vs a 16:9 film); can't be printed now → no hint (the bar says why)
    try { key = printInputsOf(sceneId, lineId, `${take.width}:${take.height}`).blockingKey; } catch { key = null; }
    return { take, changed: changedSinceWords(take, key) };
}
