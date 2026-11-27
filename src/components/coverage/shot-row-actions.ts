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
import { currentShotNames } from './coverage-actions';
import { linkShotToNext } from './dance-actions';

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

/** Link a shot to the next one (one continuous take) — by its margin line. Throws if it has none. */
export function linkShotRowToNext(shotId: string): string {
    const name = shotName(shotId);
    const line = marginLinesOf(shotId)[0];
    if (!line) throw new Error(`Shot ${name} has no line on the script yet — draw its line in the margin first.`);
    return linkShotToNext(line.sceneId, line.lineId);
}
