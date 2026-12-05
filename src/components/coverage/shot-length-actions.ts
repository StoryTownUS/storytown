/* ═══════════════════════════════════════════════════════════════
   shot-lengths (owner 2026-12-01) — THE doors for a shot's two lengths (rules: lib/shot-lengths.ts). One function per
   action, every door calls it:
     setPrevisLength(shot, s)   the 3D room's play-bar "Length" field AND the AD's setPrevisLength. Writes the storyboard
                                shot's `previsLengthS`, reads it back, moves every FOLLOWING Muybridge shot, says which
                                steps fall past the end.
     setClipLength(segId, s)    the Muybridge shot's Duration picker AND the AD's setShotFormat seconds. Writes the shot's
                                `duration` + `durationAuto: false` (now the director's), reads it back. Never the previs.
     followPrevisLength(rowId)  the Muybridge shots made from a storyboard shot (by `shotRowId`) that still follow take
                                its previs length (also after a Print / a take pick).
     stepsPastLengthOf / clipLengthsOf   (read) the step warnings; both lengths of a Muybridge shot + the plain note.
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { canonicalLength } from '@/lib/segments';
import { movementOf } from '@/lib/set3d/movements';
import { clipFollowS, clipFollows, lengthsNote, previsLengthOfRow, stepsPastLength } from '@/lib/shot-lengths';
import { findShot } from './camera-actions';
import { readSceneCoverage } from './coverage-actions';
import { shotStepLanes } from './step-actions';

/** The longest previs the field takes (a long take is cut later, not refused now). */
export const PREVIS_MAX_S = 600;

const rowById = (id: string) => useProjectStore.getState().project?.shotRows.find((r) => r.id === id);

/** (read) "Maya's Sitting step at 3.0 s is at the very end of a 3 s previs — …", one line per hidden step. */
export function stepsPastLengthOf(sceneId: string, lineId: string): string[] {
    const lanes = shotStepLanes(sceneId, lineId);
    return stepsPastLength(lanes.people.map((p) => ({
        name: p.name, steps: p.steps.map((s) => ({ atS: s.atS, movementName: movementOf(s.movementId)?.name ?? s.movementId })),
    })), lanes.lengthS);
}

/** The following Muybridge shots of a storyboard shot take its previs length. Returns the ids moved. */
export function followPrevisLength(rowId: string): string[] {
    const row = rowById(rowId);
    if (!row) return [];
    const want = clipFollowS(row);
    const moved: string[] = [];
    for (const seg of useSegments.getState().segments) {
        if (seg.shotRowId !== rowId || !clipFollows(seg)) continue;
        const d = canonicalLength(seg.job, want);
        if (Math.abs(seg.duration - d) < 1e-6) continue;
        // ponytail: no durationAuto in the patch — it stays "follows"; the engine LENGTH LOCK may still snap it (and mark it chosen).
        useSegments.getState().update(seg.id, { duration: d });
        moved.push(seg.id);
    }
    return moved;
}

/** The play bar's "Length" AND the AD: the storyboard shot's previs length (its name "1A" or id). Loud; read back. */
export function setPrevisLength(shot: string, seconds: number): { shotId: string; seconds: number; followed: string[]; warnings: string[]; words: string } {
    const s = Math.round(Number(seconds) * 10) / 10;
    if (!Number.isFinite(s) || s < 0.5) throw new Error('A previs is at least half a second long.');
    if (s > PREVIS_MAX_S) throw new Error(`A previs is at most ${PREVIS_MAX_S} seconds long.`);
    const row = findShot(shot);
    useProjectStore.getState().updateShotRow(row.id, { previsLengthS: s });
    const back = rowById(row.id)?.previsLengthS;
    if (back !== s) throw new Error(`The previs length did not save — the shot still says ${previsLengthOfRow(rowById(row.id)).seconds} s.`);
    const followed = followPrevisLength(row.id);
    const line = readSceneCoverage(row.sceneId)?.lines.find((l) => l.shotId === row.id);
    // A shot not lined in Coverage has no steps to warn about (line = undefined). Any OTHER failure of the step check is
    // said out loud — the length IS saved, so it doesn't throw, but it never hides behind "no warnings" (loud-errors law).
    let warnings: string[] = [];
    if (line) {
        try { warnings = stepsPastLengthOf(row.sceneId, line.id); }
        catch (e) { warnings = [`Couldn't check the steps against the new length: ${e instanceof Error ? e.message : String(e)}`]; }
    }
    const words = [`The previs is now ${s} s.`,
        followed.length ? `${followed.length} Muybridge shot${followed.length === 1 ? '' : 's'} that follow it now ask for ${s} s.` : '',
        ...warnings].filter(Boolean).join(' ');
    return { shotId: row.id, seconds: s, followed, warnings, words };
}

/** (read) Both lengths of a Muybridge shot: its clip, and its storyboard shot's previs (when it has one) + the note. */
export function clipLengthsOf(segId: string): { clipS: number; chosen: boolean; previsS: number | null; note: string | null; words: string } | null {
    const seg = useSegments.getState().segments.find((x) => x.id === segId);
    if (!seg) return null;
    const row = seg.shotRowId ? rowById(seg.shotRowId) : undefined;
    const chosen = seg.durationAuto === false;
    if (!row) return { clipS: seg.duration, chosen, previsS: null, note: null, words: `clip ${seg.duration} s` };
    const previsS = clipFollowS(row);
    const note = lengthsNote(previsS, seg.duration);
    return { clipS: seg.duration, chosen, previsS, note, words: `clip ${seg.duration} s${chosen ? ' (set)' : ' (follows the previs)'}, previs ${previsS} s${note ? ` — ${note}` : ''}` };
}

/** The Duration picker AND the AD's setShotFormat seconds: the Muybridge shot's own length — now the director's (it no
 *  longer follows the previs, and the previs never moves). Read back. */
export function setClipLength(segId: string, seconds: number): { seconds: number; note: string | null } {
    const n = Number(seconds);
    if (!Number.isFinite(n) || n < 0.1) throw new Error('Seconds must be a positive number (at least 0.1 s).');
    const seg = useSegments.getState().segments.find((x) => x.id === segId);
    if (!seg) throw new Error('That shot is not on the Muybridge timeline any more.');
    useSegments.getState().update(seg.id, { duration: canonicalLength(seg.job, n), durationAuto: false });
    const back = useSegments.getState().segments.find((x) => x.id === segId);
    if (!back || back.durationAuto !== false) throw new Error('The shot\'s length did not save.');
    return { seconds: back.duration, note: clipLengthsOf(segId)?.note ?? null };
}
