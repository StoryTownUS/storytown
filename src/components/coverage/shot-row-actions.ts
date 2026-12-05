/* ═══════════════════════════════════════════════════════════════
   STEP 2 items 7–8 — the shot-row actions (the row × button, the Delete key on a picked row, the row's
   right-click menu, AND the AD tools deleteShot / duplicateShot / showShotOnScript call THESE — never a copy).
   Each is ONE Ctrl+Z step (coverage-undo watches shotRows + coverage). Reads back; throws in plain words.
     · Delete: the shot row goes AND every margin line linked to it (else opening Coverage would give the
       line a fresh row again — STEP 1's settle). A setup built only for that shot goes too.
     · Duplicate: a new row right after it, same words / camera / script link — no picture, no margin line.
     · Link to next: the shot's END is the next shot's START (dance-actions.linkShotToNext, by its margin line).
   ═══════════════════════════════════════════════════════════════ */
import { useProjectStore } from '@/stores/project-store';
import type { ShotRow } from '@/lib/schema';
import { coverageStep } from '@/lib/undo/coverage-undo';
import { aimCamera, currentShotNames, followSize, giveShotACamera, spotToHold } from './coverage-actions';
import { setShotCamera } from './camera-actions';
import { removeCameraKey } from './step-actions';
import { readShot } from '@/lib/shot-read';
import { entityNameKey } from '@/lib/entity-name-key';
import type { ShotFinding } from '@/lib/shot-on-purpose';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { cameraMoveOf } from '@/lib/coverage/dance';
import { coverFields, linesOfShot } from '@/lib/technical-script/tech-lines';
import { disagrees, peopleWords, shotAgreement, shotFindings, shotFixes, splitCast, type ShotOutside } from '@/lib/shot-agreement';
import { linkShotToNext, personOfShot, setShotCameraMove, shotStartOf } from './dance-actions';

function project() {
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('No project open.');
    return p;
}

/** The shot-list name of a shot ("1C"), else "that shot". */
export function shotName(shotId: string): string {
    return currentShotNames().get(shotId) ?? 'that shot';
}

function rowOf(shotId: string): ShotRow {
    const r = project().shotRows.find((x) => x.id === shotId);
    if (!r) throw new Error('That shot is not in this project any more.');
    return r;
}

/** Every margin line linked to this shot, by id (scene → line ids). */
function marginLinesOf(shotId: string): { sceneId: string; lineId: string; setupId: string }[] {
    const out: { sceneId: string; lineId: string; setupId: string }[] = [];
    for (const [sceneId, cov] of Object.entries(project().coverage ?? {})) {
        for (const l of cov.lines) if (l.shotId === shotId) out.push({ sceneId, lineId: l.id, setupId: l.setupId });
    }
    return out.sort((a, b) => (a.lineId < b.lineId ? -1 : 1));
}

/** Delete a shot: its row, its margin lines, and a setup left holding no line. ONE undo step.
 *  `keepMedia`: Coverage (it has Ctrl+Z for this step) keeps the row's picture so undo brings it back;
 *  elsewhere the picture goes as with any shot delete (an AD step holds it itself). */
export function deleteShot(shotId: string, opts?: { keepMedia?: boolean }): { name: string; linesRemoved: number } {
    return coverageStep('Delete a shot', () => {
        const name = shotName(shotId);
        rowOf(shotId);
        const st = useProjectStore.getState();
        const lines = marginLinesOf(shotId);
        for (const { sceneId, lineId, setupId } of lines) {
            st.removeCoverageLine(sceneId, lineId);
            const cov = project().coverage?.[sceneId];
            if (cov && !cov.lines.some((l) => l.setupId === setupId) && cov.setups.some((s) => s.id === setupId)) {
                st.removeCoverageSetup(sceneId, setupId);
            }
        }
        st.deleteShotRow(shotId, { keepMedia: !!opts?.keepMedia });
        if (project().shotRows.some((r) => r.id === shotId)) throw new Error(`Shot ${name} is still in the shot list.`);
        if (marginLinesOf(shotId).length) throw new Error(`Shot ${name}'s line is still on the script.`);
        return { name, linesRemoved: lines.length };
    });
}

/** Duplicate a shot: a new row right after it (same words, camera and script link; no picture). ONE undo step. */
export function duplicateShot(shotId: string): ShotRow {
    return coverageStep('Duplicate a shot', () => {
        const src = rowOf(shotId);
        const st = useProjectStore.getState();
        const copy = st.insertShotRowAt(src.sceneId, src.order + 1, src.action, {
            source: 'user',
            status: 'draft',
            ...(src.shotFraming ? { shotFraming: src.shotFraming } : {}),
            ...(src.shotComposition ? { shotComposition: src.shotComposition } : {}),
            ...(src.cameraAngle ? { cameraAngle: src.cameraAngle } : {}),
            ...(src.movement ? { movement: src.movement } : {}),
            ...(src.focalLength ? { focalLength: src.focalLength } : {}),
            ...(src.aperture ? { aperture: src.aperture } : {}),
            ...(src.viewType ? { viewType: src.viewType } : {}),
            ...(src.characterIds?.length ? { characterIds: [...src.characterIds] } : {}),
            ...(src.castAddIds?.length ? { castAddIds: [...src.castAddIds] } : {}),
            ...(src.sourceLineIds?.length ? { sourceLineIds: [...src.sourceLineIds] } : {}),
            ...(src.sourceSentenceIndex !== undefined ? { sourceSentenceIndex: src.sourceSentenceIndex } : {}),
            ...(src.sourceSentenceEndIndex !== undefined ? { sourceSentenceEndIndex: src.sourceSentenceEndIndex } : {}),
            ...(src.scriptSpans?.length ? { scriptSpans: src.scriptSpans.map((s) => ({ ...s })) } : {}),
        });
        const after = project().shotRows.find((r) => r.id === copy.id);
        if (!after) throw new Error(`The copy of shot ${shotName(shotId)} did not save.`);
        return after;
    });
}

/** One coverageStep that changes everything or nothing: an action that refuses half-way puts the project back as it was. */
function wholeStep<T>(label: string, fn: () => T): T {
    return coverageStep(label, () => {
        const { coverage, shotRows } = project();
        try { return fn(); } catch (e) {
            useProjectStore.getState().restoreProjectFields({ coverage, shotRows });
            throw e;
        }
    });
}

const docLines = () => useScreenplayStore.getState().document?.lines ?? [];
const people = (ids: readonly string[]) => peopleWords(ids, project().bibleEntities);
const isAre = (ids: readonly string[]) => (ids.length === 1 ? 'is' : 'are');

/** The shot as read now, with the one line and camera it is read at. Throws when there is nothing to compare yet. */
function cameraOf(shotId: string, toDo: string) {
    const name = shotName(shotId);
    const row = rowOf(shotId), read = readShot(project(), shotId, docLines()), a = read?.agreement, line = marginLinesOf(shotId)[0];
    if (!read || !a || !line) throw new Error(`${name} has no camera on people yet, so there is nothing to ${toDo}.`);
    const cov = project().coverage![line.sceneId], move = cov.cameraMoves?.[line.lineId];
    return { name, row, read, a, fixes: shotFixes(read), ...line, cov, move, setup: cov.setups.find((x) => x.id === line.setupId)! };
}

/** "Link" cameras start where the shot before ends: their start is that shot's, not their own to change. */
function ownStart(c: ReturnType<typeof cameraOf>): void {
    const from = c.move?.chainFrom && c.cov.cameraMoves?.[c.move.chainFrom] ? c.cov.lines.find((l) => l.id === c.move!.chainFrom) : undefined;
    if (from) throw new Error(`${c.name}'s camera starts where ${from.shotId ? shotName(from.shotId) : 'the shot before'} ends. Unlink it first, then try again.`);
}

/** The copy of a shot that Split makes: right after it, on the same lines, its own camera at this pose, with the same lens. */
function copyWithCamera(src: ShotRow, pose: { x: number; y: number; aim: { x: number; y: number } }, cast: Partial<ShotRow> = {}) {
    const st = useProjectStore.getState();
    const copy = duplicateShot(src.id), on = linesOfShot(src);
    st.updateShotRow(copy.id, { ...cast, ...(on.length ? coverFields(on) : {}) });
    const line = giveShotACamera(src.sceneId, copy.id, []);
    // it takes the original's lens: not the one picked while its own spot was worked out
    if (rowOf(copy.id).focalLength !== src.focalLength) st.updateShotRow(copy.id, { focalLength: src.focalLength });
    st.updateCoverageSetup(src.sceneId, line.setupId, { x: pose.x, y: pose.y, aim: { ...pose.aim }, byHand: true });
    return { id: copy.id, lineId: line.id };
}

/** This shot's people = who its first frame sees (they stay as they are when the words agree already). */
function castFromFrame(shotId: string): void {
    const a = shotAgreement(project(), shotId, docLines());
    if (a && disagrees(a)) useProjectStore.getState().updateShotRow(shotId, splitCast(rowOf(shotId), a));
}

/**
 * shot-agrees-words: "Split into a new shot" (the orange line's button AND the AD's duplicateShot forWhatCameraSees): this
 * shot stays exactly as written, its camera where it is (decision 2); its copy right after it is for what the camera really
 * sees — on the same script lines, its own camera on the same spot, its cast = who that camera sees. Then it OFFERS to
 * reframe the original. ONE undo step; reads back.
 */
export function splitShotByCamera(shotId: string): { shotId: string; words: string } {
    return wholeStep('Split into a new shot', () => {
        const c = cameraOf(shotId, 'split'), { name, a, fixes } = c;
        if (!disagrees(a)) throw new Error(`${name}'s first frame already sees who its words name — nothing to split.`);
        if (!fixes.split) {
            throw new Error(`${name}'s camera sees nobody. ${fixes.aimAt.length
                ? `${fixes.aimAt.map((id) => `Aim at ${people([id])}`).join(', or ')} first, or duplicate the shot.`
                : 'Nobody its words name is in the room when it starts. Duplicate the shot instead.'}`);
        }
        const copy = copyWithCamera(c.row, cameraMoveOf(c.cov, c.lineId)?.start ?? c.setup, splitCast(c.row, a));
        const after = shotAgreement(project(), copy.id, docLines());
        if (!after || disagrees(after)) throw new Error(`The new shot after ${name} did not come out as what the camera sees.`);
        return { shotId: copy.id, words: `${name} stays as written. ${shotName(copy.id)} is a new shot right after it, on ${people(after.cameraSees)}.${fixes.reframe ? ` Reframe ${name} to hold everyone?` : ''}` };
    });
}

/**
 * Step 7 "Reframe to hold everyone" (the orange line's button AND the AD's aimCoverageCamera holdEveryone): THIS shot's
 * camera is placed again by the one placer (blocking placeCameraFor), so its first frame holds everyone the words name.
 * Its words, people and a size the director set stay. A spot that holds no more people than now is not taken: the camera
 * stays and the reason is thrown. ONE undo step; read back.
 */
export function reframeShotToHoldEveryone(shotId: string): { shotId: string; sceneId: string; setupId: string; held: string[]; words: string } {
    return wholeStep('Reframe to hold everyone', () => {
        const c = cameraOf(shotId, 'reframe'), { name, a, sceneId, lineId, setupId, move } = c;
        if (!a.missing.length) throw new Error(`${name}'s first frame already holds everyone its words name.`);
        if (!c.fixes.reframe) throw new Error(`${people(a.missing)} ${isAre(a.missing)} not in the room when ${name} starts, so no camera can hold ${a.missing.length === 1 ? 'that person' : 'them'}.`);
        ownStart(c);
        const st = useProjectStore.getState();
        const { spot, notes } = spotToHold(sceneId, lineId, a.wordsName);
        const pose = { x: spot.x, y: spot.y, aim: spot.aim };
        if (move?.start) setShotCameraMove(sceneId, lineId, { ...move, start: pose });
        else st.updateCoverageSetup(sceneId, setupId, { ...pose, byHand: true });
        if (spot.lens) st.updateShotRow(shotId, { focalLength: spot.lens });   // only ever where the shot had none
        followSize(sceneId);
        const after = shotAgreement(project(), shotId, docLines());
        if (!after) throw new Error(`${name}'s camera could not be read back.`);
        if (after.missing.length >= a.missing.length) {
            throw new Error(`${notes.length ? notes.join(' ') : `No camera spot in this room holds ${people(a.wordsName)} in one frame.`} ${name}'s camera was left where it was.`);
        }
        const held = after.wordsName.filter((id) => after.cameraSees.includes(id));
        const shared = project().coverage![sceneId].lines.filter((l) => l.setupId === setupId && l.shotId && l.shotId !== shotId && !move?.start).map((l) => shotName(l.shotId!));
        return {
            shotId, sceneId, setupId, held,
            words: [
                `${name}'s first frame now holds ${people(held)}.`,
                ...(after.missing.length ? [`It still does not hold ${people(after.missing)}.`] : []),
                ...(after.extra.length ? [`It also sees ${people(after.extra)}.`] : []),
                ...notes,
                ...(shared.length ? [`The same camera films ${shared.join(', ')}, so ${shared.length === 1 ? 'that shot' : 'those shots'} moved too.`] : []),
            ].join(' '),
        };
    });
}

/**
 * Step 7 "Aim at …" (a button per person when the camera sees nobody AND the AD's aimCoverageCamera atShotStart): turns this
 * shot's camera to where that person is when the shot starts, through aimCamera. ONE undo step; read back.
 */
export function aimShotAt(shotId: string, personId: string): { shotId: string; sceneId: string; setupId: string; personId: string; words: string } {
    return wholeStep('Aim a camera', () => {
        const c = cameraOf(shotId, 'aim'), { name, sceneId, lineId, setupId, move } = c;
        const who = people([personId]);
        // a plan's actor key can differ from the Bible id (old saves): matched by id, then by name
        const at = personOfShot(sceneId, lineId, personId) ?? shotStartOf(sceneId, lineId).actors.find((x) => entityNameKey('character', x.name) === entityNameKey('character', who));
        if (!at || !c.read.start?.inRoom.includes(personId)) throw new Error(`${who} is not in the room when ${name} starts, so its camera can't aim there.`);
        ownStart(c);
        const spot = { x: at.start.x, y: at.start.y };
        aimCamera(sceneId, setupId, spot);
        if (move?.start) setShotCameraMove(sceneId, lineId, { ...move, start: { ...move.start, aim: spot } });
        const after = shotAgreement(project(), shotId, docLines());
        if (!after?.cameraSees.includes(personId)) throw new Error(`${name}'s camera still does not see ${who}. It was left as it was.`);
        return { shotId, sceneId, setupId, personId, words: `${name}'s camera now looks at ${who}. Its first frame sees ${people(after.cameraSees)}.` };
    });
}

/**
 * Step 7 "Split at the move" (the dim line's button AND the AD's duplicateShot atTheMove): this shot becomes a still on
 * the move's START; a new shot right after it, on the same lines, is a still on its END; each one's people = who its frame
 * sees. The words stay. A shot that continued from this camera continues from the new still. ONE undo step; read back.
 */
export function splitShotAtMove(shotId: string): { shotId: string; relinked: string[]; words: string } {
    return wholeStep('Split at the move', () => {
        const c = cameraOf(shotId, 'split'), { name, row, sceneId, lineId, setupId } = c, st = useProjectStore.getState();
        if (!c.fixes.atTheMove) throw new Error(`${name}'s camera does not move from some people to other people, so there is no move to split at.`);
        const { start, end } = cameraMoveOf(c.cov, lineId)!;
        const hold = (p: typeof start) => ({ start: p, end: p, path: 'straight' as const });
        const copy = copyWithCamera(row, end);
        setShotCamera(copy.id, { move: 'Static' });
        const next = Object.entries(c.cov.cameraMoves ?? {}).filter(([, m]) => m.chainFrom === lineId).sort(([x], [y]) => (x < y ? -1 : 1));
        if (next.length) st.setCoverageCameraMove(sceneId, copy.lineId, hold(end));
        for (const [id, m] of next) st.setCoverageCameraMove(sceneId, id, { ...m, chainFrom: copy.lineId });
        for (const k of c.cov.cameraKeys?.[lineId] ?? []) removeCameraKey(sceneId, lineId, k.id);
        setShotCamera(shotId, { move: 'Static' });
        // the still stands where the move started; a camera that films other shots too keeps its own spot (this shot holds instead)
        const now = project().coverage![sceneId], setup = now.setups.find((s) => s.id === setupId)!;
        const there = setup.x === start.x && setup.y === start.y && setup.aim.x === start.aim.x && setup.aim.y === start.aim.y;
        if (!there && !now.cameraMoves?.[lineId]) {
            if (now.lines.some((l) => l.setupId === setupId && l.id !== lineId)) st.setCoverageCameraMove(sceneId, lineId, hold(start));
            else st.updateCoverageSetup(sceneId, setupId, { x: start.x, y: start.y, aim: { ...start.aim }, byHand: true });
        }
        for (const id of [shotId, copy.id]) castFromFrame(id);
        followSize(sceneId, new Set([shotId, copy.id]));
        const [one, two] = [shotId, copy.id].map((id) => readShot(project(), id, docLines()));
        for (const r of [one, two]) {
            if (!r?.agreement || disagrees(r.agreement) || !r.agreement.cameraSees.length || shotFixes(r).atTheMove) throw new Error(`${name} did not come out as two stills. Nothing was changed.`);
        }
        return {
            shotId: copy.id, relinked: next.map(([id]) => id),
            words: `${name} is now a still on ${people(one!.agreement!.cameraSees)}. ${shotName(copy.id)} is a new still right after it, on ${people(two!.agreement!.cameraSees)}.`,
        };
    });
}

const FINDING: Record<ShotFinding, string> = { 'first-frame': 'first frame', size: 'size', picture: 'picture', previs: 'previs', lengths: 'lengths' };
/** The shot's list right now (read back by the AD's marks). */
export function findingsOf(shotId: string, outside: ShotOutside = {}) {
    const row = rowOf(shotId);
    return shotFindings(shotName(shotId), row, readShot(project(), shotId, docLines()), project().bibleEntities, outside);
}

/** Decision 10: this shot's warning is "on purpose" (the button AND the AD's markCoverageRuleOnPurpose). It goes quiet for
 *  exactly what it says now. ONE undo step; read back. */
export function markShotOnPurpose(shotId: string, finding: ShotFinding, reason: string | undefined, by: 'director' | 'AD', outside?: ShotOutside): { markId: string; words: string } {
    return coverageStep('Mark a shot warning on purpose', () => {
        const name = shotName(shotId), row = rowOf(shotId), f = findingsOf(shotId, outside).find((x) => x.finding === finding);
        if (!f) throw new Error(`${name} has no ${FINDING[finding]} warning to mark on purpose.`);
        const mark = { id: crypto.randomUUID(), finding, key: f.key, ...(reason?.trim() ? { reason: reason.trim() } : {}), by, at: Date.now() };
        useProjectStore.getState().updateShotRow(shotId, { agreementOnPurpose: [...(row.agreementOnPurpose ?? []).filter((m) => m.finding !== finding), mark] });
        if (findingsOf(shotId, outside).find((x) => x.finding === finding)?.mark?.id !== mark.id) throw new Error(`The "on purpose" mark on ${name} did not save.`);
        return { markId: mark.id, words: `${name} is marked on purpose: ${f.words} The warning stays quiet until that changes.` };
    });
}

/** Undo an "on purpose" mark: the warning comes back. ONE undo step; read back. */
export function clearShotOnPurpose(shotId: string, finding: ShotFinding, outside?: ShotOutside): { words: string } {
    return coverageStep('Clear an on-purpose mark', () => {
        const name = shotName(shotId), row = rowOf(shotId);
        if (!findingsOf(shotId, outside).some((x) => x.finding === finding && x.mark)) throw new Error(`${name}'s ${FINDING[finding]} is not marked on purpose.`);
        const left = (row.agreementOnPurpose ?? []).filter((m) => m.finding !== finding);
        useProjectStore.getState().updateShotRow(shotId, { agreementOnPurpose: left.length ? left : undefined });
        const f = findingsOf(shotId, outside).find((x) => x.finding === finding);
        if (!f || f.mark) throw new Error(`The "on purpose" mark on ${name} is still there.`);
        return { words: `${name} warns again: ${f.words}` };
    });
}

/** Link a shot to the next one (one continuous take) — by its margin line. Throws if it has none. */
export function linkShotRowToNext(shotId: string): string {
    const name = shotName(shotId);
    const line = marginLinesOf(shotId)[0];
    if (!line) throw new Error(`Shot ${name} has no line on the script yet — draw its line in the margin first.`);
    return linkShotToNext(line.sceneId, line.lineId);
}
