/* ═══════════════════════════════════════════════════════════════
   coverage-undo — Ctrl+Z / Ctrl+Shift+Z for EVERY change on the Coverage page (C14).
   Every coverage action (coverage-actions / background-actions) runs inside coverageStep(label, fn):
   the change it made to the project's coverage (and shot sizes) is kept as an id-patch
   (id-patch.ts: rows matched by id, single fields) = ONE undo step, marked 'coverage' in the
   app-wide undo order (undo-order.ts).
     · Inside an open AD step it records NOTHING: ad-step-undo already folds the AD's whole
       move into one step (TRAP: recording both = two Ctrl+Z's for one change).
     · Nested actions (drawLine opens the scene first) = ONE step (only the outermost records).
     · Automatic fills (first open of a scene, setting up the floor plan) are not wrapped:
       undoing them would just make them run again.
     · Undo puts back only what the step changed; a change made elsewhere since stays.
       If the step's things are gone now, it says so plainly (never a silent "done").
   ═══════════════════════════════════════════════════════════════ */
import { useProjectStore } from '@/stores/project-store';
import type { BibleEntity, Project } from '@/lib/schema';
import { markUndoable, unmarkUndoable, mayUndo, rivalsOf, isTypingTarget, reportUndo, onUndoReport } from './undo-order';
import { isADStepOpen } from './ad-step-undo';
import { applyPatch, diffById, type PatchOp } from './id-patch';
import { watchAgreement } from '@/lib/shot-agreement-news';

/** The project fields a coverage step may change. t_6e5c9cf8: + each location's measured set room (set3d.room) —
 *  "Read the room" moves the set camera's spot together with the plans (one step, or backgrounds stop lining up). */
type Watched = { coverage: Project['coverage']; shotRows: Project['shotRows']; setRooms: Record<string, unknown>; techLines: Record<string, unknown>; bodies: Record<string, unknown> };
interface CoverageStep { projectId: string; label: string; ops: PatchOp[] }

const MAX = 100;
const done: CoverageStep[] = [];
const undone: CoverageStep[] = [];
let depth = 0;
/** True after a coverage undo until another system undoes — then Ctrl+Shift+Z is ours. */
let lastUndoMine = false;
let version = 0;
const subs = new Set<() => void>();
const changed = () => { version++; for (const fn of subs) fn(); };

const setRoomsOf = (p: Project): Record<string, unknown> =>
    Object.fromEntries((p.bibleEntities ?? []).filter((e) => !!e.set3d).map((e) => [e.id, e.set3d?.room ?? null]));
/** Step 3: each scene's technical-script lines (edit / split / join / who's here = ONE Ctrl+Z with the shots they move). */
const techLinesOf = (p: Project): Record<string, unknown> =>
    Object.fromEntries((p.scenes ?? []).filter((s) => !!s.techLines).map((s) => [s.id, s.techLines]));
/** previs-1b-bodies: each person's saved body (Bible `body`; null = automatic) — the Body row's change = ONE Ctrl+Z. */
const bodiesOf = (p: Project): Record<string, unknown> =>
    Object.fromEntries((p.bibleEntities ?? []).filter((e) => e.type === 'character').map((e) => [e.id, e.body ?? null]));
const watched = (p: Project): Watched => ({ coverage: p.coverage ?? {}, shotRows: p.shotRows, setRooms: setRoomsOf(p), techLines: techLinesOf(p), bodies: bodiesOf(p) });
/** The open step's starting point (null when no step is open). An auto fill inside the step moves it forward. */
let stepBefore: Watched | null = null;

/**
 * STEP 2: run an AUTOMATIC fill (first open's seed, the open-time settle that joins duplicate shots) so it is never
 * part of an undo step — even when it runs inside one (drawLine opens the scene first). Ctrl+Z of that step then
 * puts back only the step's own change; the fill stays (undoing it would only make it run again).
 */
export function autoFill<T>(fn: () => T): T {
    if (depth === 0 || !stepBefore) return fn();
    const p0 = useProjectStore.getState().project;
    const pre = p0 ? (JSON.parse(JSON.stringify(watched(p0))) as Watched) : null;
    const out = fn();
    const p1 = useProjectStore.getState().project;
    if (pre && p1 && p0 && p1.id === p0.id) {
        const ops = diffById(pre, watched(p1));
        if (ops.length) stepBefore = applyPatch(stepBefore, ops, 'redo').value;
    }
    return out;
}

/** Run one coverage change as ONE undo step (label = film words: "Add a line", "Move a camera"…). */
export function coverageStep<T>(label: string, fn: () => T): T {
    return watchAgreement(() => undoStep(label, fn));   // shot-agrees-words: who each shot sees changed → it is said
}

function undoStep<T>(label: string, fn: () => T): T {
    if (depth > 0 || isADStepOpen()) return fn();
    const p0 = useProjectStore.getState().project;
    if (!p0) return fn();
    stepBefore = JSON.parse(JSON.stringify(watched(p0))) as Watched;
    depth++;
    try {
        return fn();
    } finally {
        depth--;
        const before = stepBefore;
        stepBefore = null;
        const p1 = useProjectStore.getState().project;
        if (p1 && p1.id === p0.id) {
            const ops = diffById(before, watched(p1));
            if (ops.length) {
                done.push({ projectId: p1.id, label, ops });
                if (done.length > MAX) done.shift();
                undone.length = 0;
                lastUndoMine = false;
                markUndoable('coverage');
                changed();
            }
        }
    }
}

export type CoverageUndoResult = { ok: boolean; message: string };

function put(step: CoverageStep, dir: 'undo' | 'redo'): CoverageUndoResult {
    const st = useProjectStore.getState();
    const p = st.project;
    const verb = dir === 'undo' ? 'undo' : 'redo';
    if (!p || p.id !== step.projectId) return { ok: false, message: `Can't ${verb} "${step.label}" — a different project is open.` };
    const { value, missed } = applyPatch(watched(p), step.ops, dir);
    const fields: Partial<Project> = {};
    if (step.ops.some((o) => o.path[0] === 'coverage')) fields.coverage = value.coverage;
    if (step.ops.some((o) => o.path[0] === 'shotRows')) fields.shotRows = value.shotRows;
    if (step.ops.some((o) => o.path[0] === 'setRooms')) {
        fields.bibleEntities = p.bibleEntities.map((e) => {
            if (!e.set3d || !(e.id in value.setRooms)) return e;
            const room = value.setRooms[e.id] as NonNullable<typeof e.set3d>['room'] | null;
            const { room: _old, ...rest } = e.set3d;
            void _old;
            return { ...e, set3d: room ? { ...rest, room } : rest };
        });
    }
    if (step.ops.some((o) => o.path[0] === 'bodies')) {
        fields.bibleEntities = (fields.bibleEntities ?? p.bibleEntities).map((e) => {
            if (!(e.id in value.bodies)) return e;
            const body = value.bodies[e.id] as BibleEntity['body'] | null;
            const { body: _old, ...rest } = e;
            void _old;
            return body ? { ...rest, body } : rest;
        });
    }
    if (step.ops.some((o) => o.path[0] === 'techLines')) {
        fields.scenes = p.scenes.map((sc) => (sc.id in value.techLines ? { ...sc, techLines: value.techLines[sc.id] as typeof sc.techLines } : sc));
    }
    st.restoreProjectFields(fields);
    const word = dir === 'undo' ? 'Undid' : 'Redid';
    if (missed === step.ops.length) return { ok: false, message: `Can't ${verb} "${step.label}" in Coverage — what it changed is gone now.` };
    if (missed) return { ok: true, message: `${word} "${step.label}" in Coverage (part of it was already gone).` };
    return { ok: true, message: `${word} "${step.label}" in Coverage.` };
}

/** Undo the newest Coverage step (the ↶ arrow and Ctrl+Z call this). */
export function undoCoverage(): CoverageUndoResult {
    const s = done.pop();
    if (!s) return { ok: false, message: 'Nothing in Coverage to undo.' };
    unmarkUndoable('coverage');
    const r = put(s, 'undo');
    undone.push(s);
    lastUndoMine = true;
    changed();
    return r;
}

/** Redo the newest undone Coverage step (the ↷ arrow and Ctrl+Shift+Z call this). */
export function redoCoverage(): CoverageUndoResult {
    const s = undone.pop();
    if (!s) return { ok: false, message: 'Nothing in Coverage to redo.' };
    const r = put(s, 'redo');
    done.push(s);
    markUndoable('coverage');
    changed();
    return r;
}

export const hasCoverageUndo = (): boolean => done.length > 0;
export const hasCoverageRedo = (): boolean => undone.length > 0;
/** What the arrows would undo / redo (their tooltips). */
export function coverageUndoLabels(): { undo: string | null; redo: string | null } {
    return { undo: done[done.length - 1]?.label ?? null, redo: undone[undone.length - 1]?.label ?? null };
}
/** For the arrows (useSyncExternalStore). */
export function subscribeCoverageUndo(fn: () => void): () => void { subs.add(fn); return () => { subs.delete(fn); }; }
export const coverageUndoVersion = (): number => version;

// Another system's undo ends our redo turn (Ctrl+Shift+Z must not redo a Coverage step after a timeline undo).
onUndoReport((r) => { if (r.system !== 'coverage') lastUndoMine = false; });

/** THE door for the ↶ ↷ arrows AND the keys: undo/redo, tell the AD (reportUndo), say it (notify). */
export function coverageUndoDoor(kind: 'undo' | 'redo', notify: (r: CoverageUndoResult) => void): CoverageUndoResult {
    const r = kind === 'undo' ? undoCoverage() : redoCoverage();
    reportUndo({ system: 'coverage', kind, ok: r.ok, message: r.message });
    notify(r);
    return r;
}

/** The Coverage Ctrl+Z / Ctrl+Shift+Z (and Ctrl+Y) door: capture phase; takes the key only when
 *  a Coverage step is the newest step in the app (undo), or the last undo was a Coverage one (redo). */
export function handleCoverageUndoKey(e: KeyboardEvent, notify: (r: CoverageUndoResult) => void): boolean {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
    const k = e.key.toLowerCase();
    const redo = (k === 'z' && e.shiftKey) || (k === 'y' && !e.shiftKey);
    const undo = k === 'z' && !e.shiftKey;
    if (!undo && !redo) return false;
    if (isTypingTarget(e.target)) return false;
    if (undo && (!mayUndo('coverage', rivalsOf('coverage')) || !hasCoverageUndo())) return false;
    if (redo && (!lastUndoMine || !hasCoverageRedo())) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    coverageUndoDoor(undo ? 'undo' : 'redo', notify);
    return true;
}

/** Tests only. */
export function __resetCoverageUndo(): void { done.length = 0; undone.length = 0; depth = 0; stepBefore = null; lastUndoMine = false; changed(); }
