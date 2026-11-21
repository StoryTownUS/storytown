/* ═══════════════════════════════════════════════════════════════
   Coverage C15 §6 — THE camera-card action (two doors: the camera card under a shot in Write's AND
   Coverage's shot list, and the AD tool setShotCamera). Same function for both — never an AD copy.
   Saves only fields the shot already has (shotFraming, shotComposition, cameraAngle, movement,
   focalLength, aperture). ONE Ctrl+Z step per call (coverage-undo). Reads back; throws in plain words.
   STEP 1: a size/lens change writes the SHOT ROW only — the lined script and the Blocking diagram read it from
   there (withShotList), so there is no line/setup copy to keep in step.
   ═══════════════════════════════════════════════════════════════ */
import { useProjectStore } from '@/stores/project-store';
import type { ShotRow } from '@/lib/schema';
import { coverageStep } from '@/lib/undo/coverage-undo';
import {
    cameraPatch, chosenValue, framingLabel, parseMoveTerm, parseMoveWithDirection, moveTermInfo, cameraMoveOf, moveDirection, MOVE_TERMS,
    type CameraFields, type CameraRowId, type MoveTerm, type MoveDirection,
} from '@/lib/coverage';
import { currentShotNames, followCone } from './coverage-actions';
import { applyMoveTerm, flipShotCameraMove } from './dance-actions';

export type CameraPicks = Partial<Record<CameraRowId, string>>;

function project() {
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('No project open.');
    return p;
}

/** A shot by its id or its shot-list name ("1C" — the same name the shot list, the lined script and the
 *  Storyboard show; STEP 1: there is no separate setup name). Throws in plain words. */
export function findShot(ref: string): ShotRow {
    const p = project();
    const want = String(ref ?? '').trim();
    if (!want) throw new Error('Say which shot (its number, like "1C", or its id).');
    const byId = p.shotRows.find((r) => r.id === want);
    if (byId) return byId;
    const labels = currentShotNames();
    const byLabel = p.shotRows.filter((r) => labels.get(r.id)?.toUpperCase() === want.toUpperCase());
    if (byLabel.length === 1) return byLabel[0];
    throw new Error(`There is no shot "${want}" in this project.`);
}

const NAME: Record<CameraRowId, string> = { size: 'size', inFrame: 'in frame', angle: 'angle', move: 'move', lens: 'lens', aperture: 'aperture' };
const ORDER: CameraRowId[] = ['size', 'inFrame', 'angle', 'move', 'lens', 'aperture'];

/** Set one or more camera settings of a shot (one card click = one pick). ONE undo step; reads it back. */
export function setShotCamera(shotId: string, picks: CameraPicks): ShotRow {
    return coverageStep('Change the camera', () => {
        const rows = ORDER.filter((r) => picks[r] !== undefined && picks[r] !== '');
        if (!rows.length) throw new Error('Pick a setting to change (size, in frame, angle, move, lens or aperture).');
        const before = project().shotRows.find((r) => r.id === shotId);
        if (!before) throw new Error('That shot is not in this project any more.');
        const patch: Partial<CameraFields> = {};
        for (const r of rows) Object.assign(patch, cameraPatch(r, picks[r]!));
        const st = useProjectStore.getState();
        // STEP 1: the size lives on the shot row only — the lined script reads it from there (no line copy to sync)
        const setBy = patch.shotFraming || patch.cameraAngle || patch.focalLength ? { cameraSetBy: 'user' as const } : {};
        st.updateShotRow(shotId, { ...patch, ...setBy });
        // C16c: a crew move word on a shot in Coverage also sets its camera move (ghost END to drag; Static = none).
        const term = picks.move ? parseMoveTerm(picks.move) : null;
        if (term) for (const line of linesOfShot(shotId)) applyMoveTerm(line.sceneId, line.lineId, term);
        // t_4dcfdfab: a new lens widens or narrows the cone → who THIS shot is on (and its size) follows, same step.
        // H-RT-4 (2026-11-13): ONLY this shot — the old whole-scene follow re-saved 2B's size / subjects on a 2A lens pick.
        // H-RT-4b (2026-11-13, owner): lens and size are SEPARATE fields — a lens write never re-saves the size
        // (2A 35→85mm turned Wide into Full). `shots` empty = followSize touches no shot; who-is-on still follows.
        if (patch.focalLength) {
            const mine = linesOfShot(shotId);
            const only = { setups: new Set(mine.map((l) => l.setupId)), shots: new Set<string>() };
            for (const sceneId of new Set(mine.map((l) => l.sceneId))) followCone(sceneId, only);
        }
        const after = project().shotRows.find((r) => r.id === shotId);
        if (!after) throw new Error('That shot is not in this project any more.');
        for (const r of rows) {
            const want = chosenValue(patch as CameraFields, r, 'advanced');
            if (chosenValue(after, r, 'advanced') !== want) {
                throw new Error(`The shot's ${NAME[r]} did not change${r === 'size' && patch.shotFraming ? ` to ${framingLabel(patch.shotFraming)}` : ''}.`);
            }
        }
        return after;
    });
}

/** STEP 5 — "push in from where it is now", "pan left", "arc counter-clockwise": a move said in words on one
 *  shot's line. It STARTS where the camera is now (no question asked — the move's own start if it has one, else
 *  the camera's spot); the crew word goes through setShotCamera (the camera card's Move pull-down = the same
 *  door), and a said direction is the Flip (flipShotCameraMove, the diagram's Flip button). ONE undo step. */
export function setShotMoveFromHere(sceneId: string, lineId: string, words: string): { term: MoveTerm; direction: MoveDirection | null } {
    return coverageStep('Change the camera move', () => {
        const said = parseMoveWithDirection(words);
        if (!said) throw new Error(`"${String(words ?? '').trim()}" is not a camera move I know. Try: ${MOVE_TERMS.map((t) => t.label).join(', ')}.`);
        const line = (project().coverage?.[sceneId]?.lines ?? []).find((l) => l.id === lineId);
        if (!line) throw new Error('That shot is not on this scene\'s lined script.');
        const label = moveTermInfo(said.term).label;
        if (line.shotId) setShotCamera(line.shotId, { move: label });
        else applyMoveTerm(sceneId, lineId, said.term);
        const cov = project().coverage![sceneId];
        const m = cameraMoveOf(cov, lineId);
        let direction = m ? moveDirection(m) : null;
        if (said.direction && m && direction !== said.direction) {
            direction = flipShotCameraMove(sceneId, lineId).direction;
            if (direction !== said.direction) throw new Error(`A ${label.toLowerCase()} can't go ${said.direction}.`);
        }
        return { term: said.term, direction };
    });
}

/** Every lined-script line this shot came from (a shot's size = its lines' size). */
function linesOfShot(shotId: string): { sceneId: string; lineId: string; setupId: string }[] {
    const out: { sceneId: string; lineId: string; setupId: string }[] = [];
    for (const [sceneId, cov] of Object.entries(project().coverage ?? {})) {
        for (const l of cov.lines) if (l.shotId === shotId) out.push({ sceneId, lineId: l.id, setupId: l.setupId });
    }
    return out;
}
