/* ═══════════════════════════════════════════════════════════════
   bible-undo — ONE Ctrl+Z brings back a Bible card the director deleted BY HAND (owner law 2026-10-26:
   "Ctrl+Z always needs to work … in a Bible").
   The AD's own deletes are already undone by ad-step-undo (whole AD step) — so a delete that runs INSIDE
   an open AD step records NOTHING here (TRAP: recording both = two Ctrl+Z's for one delete).
   Restore is TARGETED, never a whole-field rollback: the card goes back at its old place (by id), and its
   id goes back onto the SAME shots/scenes (by id) that held it — so edits made since are never wiped.
   Media: deleteBibleEntity frees no media (the card's picture key stays in the bin), nothing to hold.
   ═══════════════════════════════════════════════════════════════ */
import { useProjectStore } from '@/stores/project-store';
import { markUndoable, unmarkUndoable, newestAmong, isTypingTarget, reportUndo, ALL_UNDO_SYSTEMS } from './undo-order';
import { isADStepOpen } from './ad-step-undo';
import type { Project } from '@/lib/schema';

type Entity = Project['bibleEntities'][number];
interface BibleStep {
    projectId: string;
    entity: Entity;
    index: number;
    rowChars: string[];   // shot ids whose characterIds held it
    rowProps: string[];   // shot ids whose propIds held it
    rowLoc: string[];     // shot ids whose locationId was it
    sceneChars: string[]; // scene ids whose characterIds held it
}
const MAX = 30;
const steps: BibleStep[] = [];
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

/** Call JUST BEFORE deleteBibleEntity(id). No-op inside an AD step (ad-step-undo owns that one). */
export function recordBibleDelete(id: string): void {
    if (isADStepOpen()) return;
    const p = useProjectStore.getState().project;
    const index = p?.bibleEntities.findIndex((e) => e.id === id) ?? -1;
    if (!p || index < 0) return;
    steps.push({
        projectId: p.id,
        entity: copy(p.bibleEntities[index]),
        index,
        rowChars: p.shotRows.filter((r) => r.characterIds?.includes(id)).map((r) => r.id),
        rowProps: p.shotRows.filter((r) => r.propIds?.includes(id)).map((r) => r.id),
        rowLoc: p.shotRows.filter((r) => r.locationId === id).map((r) => r.id),
        sceneChars: p.scenes.filter((s) => s.characterIds?.includes(id)).map((s) => s.id),
    });
    if (steps.length > MAX) steps.shift();
    markUndoable('bible');
}

export type BibleUndoResult = { ok: boolean; message: string };

/** Put the newest hand-deleted card back (same id, same place, same shots/scenes). */
export function undoLastBibleDelete(): BibleUndoResult {
    const s = steps.pop();
    if (!s) return { ok: false, message: 'Nothing in the Bible to undo.' };
    unmarkUndoable('bible');
    const st = useProjectStore.getState();
    const p = st.project;
    const name = s.entity.name || 'that card';
    if (!p || p.id !== s.projectId) return { ok: false, message: `Can't bring back "${name}" — a different project is open.` };
    if (p.bibleEntities.some((e) => e.id === s.entity.id)) return { ok: false, message: `"${name}" is already in the Bible — nothing to bring back.` };
    const bibleEntities = [...p.bibleEntities];
    bibleEntities.splice(Math.min(s.index, bibleEntities.length), 0, copy(s.entity));
    const id = s.entity.id;
    const shotRows = p.shotRows.map((r) => {
        let row = r;
        if (s.rowChars.includes(r.id) && !r.characterIds?.includes(id)) row = { ...row, characterIds: [...(row.characterIds ?? []), id] };
        if (s.rowProps.includes(r.id) && !r.propIds?.includes(id)) row = { ...row, propIds: [...(row.propIds ?? []), id] };
        if (s.rowLoc.includes(r.id) && !r.locationId) row = { ...row, locationId: id };
        return row;
    });
    const scenes = p.scenes.map((sc) => (s.sceneChars.includes(sc.id) && !sc.characterIds?.includes(id)
        ? { ...sc, characterIds: [...(sc.characterIds ?? []), id] } : sc));
    st.restoreProjectFields({ bibleEntities, shotRows, scenes } as Partial<Project>);
    const back = useProjectStore.getState().project?.bibleEntities.some((e) => e.id === id);
    if (!back) return { ok: false, message: `Tried to bring back "${name}" but it is not in the Bible.` };
    return { ok: true, message: `Brought back the ${s.entity.type} card "${name}".` };
}

export function hasBibleStep(): boolean { return steps.length > 0; }

/** The Bible's Ctrl+Z door: capture phase, takes the key only when a Bible delete is the newest step in the app. */
export function handleBibleUndoKey(e: KeyboardEvent, notify: (r: BibleUndoResult) => void): boolean {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return false;
    if (isTypingTarget(e.target)) return false;
    if (newestAmong(ALL_UNDO_SYSTEMS) !== 'bible' || !hasBibleStep()) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    const r = undoLastBibleDelete();
    reportUndo({ system: 'bible', kind: 'undo', ok: r.ok, message: r.message });
    notify(r);
    return true;
}

export function __resetBibleUndo(): void { steps.length = 0; }
