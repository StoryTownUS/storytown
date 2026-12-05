/* ═══════════════════════════════════════════════════════════════
   previs-2-play (owner GO 2026-11-30) — PLAY a shot (or a whole scene) in the 3D room. ONE function per action, the
   set viewer's buttons AND the AD:
     previsContextOf    what lib/set3d/previs previsFrameAt needs for one shot, read from the project (script order,
                        the shot row's seconds, its background camera's lens / height / tilt, the set, each body's height)
     playShotInRoom     ▶ Play in Shot mode AND the AD's playShotInRoom: opens the room at the shot (seeShotInRoom) and
                        plays it from the start. Resolves only once the viewer is ACTUALLY playing it.
     playSceneInRoom    "Play the scene" AND the AD's playSceneInRoom: every shot with a camera, in shot-list order, cut
                        to cut. Resolves once the first shot plays.
   Play writes NOTHING (a view): no coverage, no shot row, no undo step. Edits stay the Blocking's own actions.
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { useSetViewer } from '@/stores/set-viewer-store';
import type { SceneCoverage } from '@/lib/coverage/model';
import { personBody } from '@/lib/set3d/bodies';
import { previsLengthOf, type PrevisContext } from '@/lib/set3d/previs';
import { readSceneCoverage, sceneScriptOf } from './coverage-actions';
import { readShotBackgroundCrop } from './background-crop-actions';
import { roomShotName, roomShotsOf, seeInRoomBlocker, seeShotInRoom } from './blocking-3d-actions';

/** How long the AD / a button waits for the room to start playing (the set may still be loading). */
export const PLAY_WAIT_MS = 120_000;

function project() {
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('No project open.');
    return p;
}

/** One shot's inputs for previsFrameAt (+ the coverage it reads). Throws in plain words. */
export function previsContextOf(sceneId: string, lineId: string): { cov: SceneCoverage; ctx: PrevisContext } {
    const cov = readSceneCoverage(sceneId);
    if (!cov) throw new Error('This scene has no coverage yet — open it in Coverage first.');
    const view = readShotBackgroundCrop(sceneId, lineId, 'start');
    const p = project();
    if (!view.set3d || !view.crop.locationId) throw new Error('This scene has no 3D set to play the shot in.');
    const line = cov.lines.find((l) => l.id === lineId);
    const row = line?.shotId ? p.shotRows.find((r) => r.id === line.shotId) : undefined;
    const heights: Record<string, number> = {};
    for (const id of Object.keys(cov.actorPositions ?? {})) heights[id] = personBody(p.bibleEntities.find((e) => e.id === id)).heightM;
    return {
        cov,
        ctx: {
            scriptLineIds: sceneScriptOf(sceneId).lines.map((l) => l.id),
            lengthS: row?.previsLengthS ?? row?.durationSeconds ?? null, // shot-lengths: the set previs length, else the script-read seconds (= lib/shot-lengths previsLengthOfRow)
            lensMm: view.crop.lensMm, heightM: view.crop.heightM, tiltDeg: view.crop.tiltDeg,
            ...(view.crop.aimHeightM !== undefined ? { aimHeightM: view.crop.aimHeightM } : {}),
            set: view.set3d, locationId: view.crop.locationId, heights,
        },
    };
}

/** "4.0 s" / "5 s (no length set)". */
export function previsLengthWords(ctx: Pick<PrevisContext, 'lengthS'>): string {
    const l = previsLengthOf(ctx);
    return l.set ? `${l.seconds.toFixed(1)} s` : `${l.seconds} s (no length set)`;
}

/** Resolves when the open viewer is playing `lineId` (store `playing`), rejects in plain words when it closes, fails or
 *  takes too long. */
export function waitForRoomPlaying(lineId: string, timeoutMs = PLAY_WAIT_MS): Promise<void> {
    return new Promise((resolve, reject) => {
        let stop = () => {};
        const check = (s = useSetViewer.getState()) => {
            if (!s.locationId) { stop(); reject(new Error('The 3D room was closed before the shot started playing.')); return; }
            if (s.error) { stop(); reject(new Error(s.error)); return; }
            if (s.playError) { stop(); reject(new Error(s.playError)); return; }
            if (s.playing === lineId) { stop(); resolve(); }
        };
        const unsub = useSetViewer.subscribe((s) => check(s));
        const timer = setTimeout(() => { stop(); reject(new Error('The 3D room took too long to start playing the shot.')); }, timeoutMs);
        stop = () => { unsub(); clearTimeout(timer); };
        check();
    });
}

/** ▶ Play AND the AD: the room at this shot (its name "1C" or id), playing from the start. */
export async function playShotInRoom(shot: string): Promise<{ sceneId: string; lineId: string; locationId: string; words: string }> {
    const out = seeShotInRoom(shot); // loud: no camera / no set / plan not the set's room
    const { ctx } = previsContextOf(out.sceneId, out.lineId); // loud before anything plays
    useSetViewer.getState().requestPlay({ sceneId: out.sceneId, lineIds: [out.lineId] });
    await waitForRoomPlaying(out.lineId);
    const name = roomShotName(out.sceneId, out.lineId);
    return { ...out, words: `${name} is playing in the 3D room — ${previsLengthWords(ctx)}, the camera move and everyone's walk as blocked.` };
}

/** "Play the scene" AND the AD: every shot of the scene that has a camera, in shot-list order, cut to cut. */
export async function playSceneInRoom(sceneId: string): Promise<{ sceneId: string; lineIds: string[]; locationId: string; words: string }> {
    const block = seeInRoomBlocker(sceneId);
    if (block) throw new Error(block.words);
    const shots = roomShotsOf(sceneId);
    if (!shots.length) throw new Error('No shot of this scene has a camera on the floor plan yet — place one in Blocking first.');
    const lineIds = shots.map((s) => s.lineId);
    for (const id of lineIds) previsContextOf(sceneId, id); // every shot can be played, or say which can't — before anything plays
    const out = seeShotInRoom(shots[0].shotId);
    useSetViewer.getState().requestPlay({ sceneId, lineIds });
    await waitForRoomPlaying(lineIds[0]);
    const total = lineIds.reduce((s, id) => s + previsLengthOf(previsContextOf(sceneId, id).ctx).seconds, 0);
    return { sceneId, lineIds, locationId: out.locationId, words: `The scene is playing in the 3D room — ${shots.length} shot${shots.length === 1 ? '' : 's'} (${shots.map((s) => s.name).join(', ')}), ${total.toFixed(1)} s, cut to cut.` };
}
