/**
 * ONE UNDO ORDER for the whole app (owner rule 2026-10-25: one Ctrl+Z undoes the last whole
 * step, wherever it happened). Each undo system marks every step it records; Ctrl+Z goes to
 * the system that holds the NEWEST step. Without this, the timeline and the canvas both
 * listened to Ctrl+Z and one press undid a step in EACH (the double-pop bug).
 *
 *  - 'timeline' — the Muybridge editor history (marked in recordHistoryStep)
 *  - 'canvas'   — the Muybridge canvas (useUndoRedo.takeSnapshot)
 *  - 'ad'       — an AD step on project data (storyboard, scenes, Bible…; ad-step-undo.ts)
 */
/* 'storyboard' (10-25): storyboard picture steps the director takes by hand (Clear a scene's pictures…).
   TRAP: every Ctrl+Z door must list ALL other systems as rivals, or two systems undo on one press. */
/* 'bible' (10-26): a Bible card the director deleted by hand (bible-undo.ts). */
/* 'coverage' (C14): every change on the Coverage page made by hand (coverage-undo.ts). */
/* 'bin' (11-06): a Bin item renamed by hand (bin-undo.ts; key door mounted always by BinDrawer). */
export type UndoSystem = 'timeline' | 'canvas' | 'ad' | 'storyboard' | 'bible' | 'coverage' | 'bin';
export const ALL_UNDO_SYSTEMS: readonly UndoSystem[] = ['timeline', 'canvas', 'ad', 'storyboard', 'bible', 'coverage', 'bin'];
/** Rivals of one system = every other system. */
export const rivalsOf = (s: UndoSystem): UndoSystem[] => ALL_UNDO_SYSTEMS.filter((x) => x !== s);

const MAX = 1000;
/** One step in the order. `group` = the AD request (move) that made it — null for a step made by hand. */
interface Mark { system: UndoSystem; group: number | null }
const seq: Mark[] = [];
/** Dev-only trace of which code marked a step (read via globalThis.__stUndoOrder in the test browser). */
const DEBUG = process.env.NODE_ENV !== 'production';
const debugLog: string[] = [];
if (DEBUG && typeof globalThis !== 'undefined') (globalThis as Record<string, unknown>).__stUndoOrder = { seq, debugLog };
let localMarks = 0; // monotonic count of timeline/canvas steps (never shrinks)

/* ── ONE AD REQUEST = ONE UNDO (owner 2026-11-11). While the AD runs a tool for a director message, every step any
   system marks joins that message's group (ad-executor: beginADStep → openUndoGroup, endADStep → closeUndoGroup).
   When ANY door undoes a grouped step, the rest of the group is undone right after through the systems' registered
   undo doors — five AD steps for one ask, one Ctrl+Z (keyboard or the AD's undoEdit) takes all five back. ── */
let group: number | null = null;
let groupTail: ReturnType<typeof setTimeout> | null = null;
export function openUndoGroup(move: number | null): void {
    if (groupTail) clearTimeout(groupTail);
    groupTail = null;
    group = move;
}
/** ponytail: a 400 ms tail also catches what a tool's edit sets off just after it returns (canvas / shot effects on the
 *  next render). Ceiling: an effect slower than that lands as its own step; upgrade = close the group at the turn's end. */
export function closeUndoGroup(): void {
    if (groupTail) clearTimeout(groupTail);
    groupTail = setTimeout(() => { group = null; groupTail = null; }, 400);
}

type UndoDoor = () => { ok: boolean; message: string } | void;
const doors = new Map<UndoSystem, UndoDoor>();
/** A system's own undo (the same function its Ctrl+Z calls) — used to undo the rest of a group, and by undoNewest. */
export function registerUndoDoor(system: UndoSystem, door: UndoDoor | null): void {
    if (door) doors.set(system, door); else doors.delete(system);
}

/** A system recorded a new undoable step (or a redo put one back). */
export function markUndoable(system: UndoSystem): void {
    if (DEBUG) debugLog.push(`${new Date().toISOString().slice(11, 23)} +${system}${group != null ? ` (AD request ${group})` : ''} ${new Error().stack?.split('\n').slice(2, 6).map((l) => l.trim().replace(/\(.*\/_next\/static\/chunks\//, '(')).join(' < ')}`);
    if (system !== 'ad') localMarks++;
    seq.push({ system, group });
    if (seq.length > MAX) seq.shift();
}

/** A system undid its newest step. `followGroup` false = bookkeeping only (a step re-marked as newest), not an undo. */
export function unmarkUndoable(system: UndoSystem, followGroup = true): void {
    let i = seq.length - 1;
    while (i >= 0 && seq[i].system !== system) i--;
    if (i < 0) return;
    const [m] = seq.splice(i, 1);
    // After the store write that called us (an undo can run inside a store update) — never nested in it.
    if (followGroup && m.group != null) queueMicrotask(() => undoRestOfGroup(m.group!));
}

/** Run a door on the newest step. A door that pops nothing means that system has no step left (its history was
 *  reset — a reload, another project): the mark is STALE, so it is dropped and the next newest is tried. Never a false
 *  "can't undo" (H-RUN-40/44). Returns the door's answer, or null when nothing real was left to undo. */
function popNewest(accept: (m: Mark) => boolean): { mark: Mark; r: ReturnType<UndoDoor> } | { mark: Mark; noDoor: true } | null {
    for (let tries = 0; tries < 50; tries++) {
        const top = seq[seq.length - 1];
        if (!top || !accept(top)) return null;
        const door = doors.get(top.system);
        if (!door) return { mark: top, noDoor: true };
        const n = seq.length;
        const r = door();
        if (seq.length < n) return { mark: top, r };
        if (seq[seq.length - 1] === top) seq.pop(); // stale mark: nothing behind it
    }
    return null;
}

/** The next step of an undone group, through its system's door (that door's own unmark queues the one after). */
function undoRestOfGroup(g: number): void {
    const hit = popNewest((m) => m.group === g);
    if (!hit || !('noDoor' in hit)) return;
    // Loud, never a silent half-undo: say which part of the request is still there.
    const message = `Only part of the AD's request was undone: its ${hit.mark.system} change is still there (the ${hit.mark.system} is not open here). Open it and press Ctrl+Z once more.`;
    console.error(`[undo-order] ${message}`);
    reportUndo({ system: hit.mark.system, kind: 'undo', ok: false, message });
}

/** The AD's undoEdit: the SAME Ctrl+Z as the keyboard — the newest step in the app, whichever system holds it
 *  (a timeline edit, a canvas arrange, an AD project step), and the rest of its AD request with it. */
export function undoNewest(): { ok: boolean; system: UndoSystem | null; message: string } {
    const hit = popNewest(() => true);
    if (!hit) return { ok: false, system: null, message: 'There is no change to undo.' };
    const system = hit.mark.system;
    if ('noDoor' in hit) return { ok: false, system, message: `The newest change is a ${system} change, and its undo is not open here — open the ${system} and press Ctrl+Z there. Nothing was undone.` };
    if (hit.r && !hit.r.ok) return { ok: false, system, message: hit.r.message };
    return { ok: true, system, message: hit.r?.message ?? `Undid the last ${system} change.` };
}

/** One key press = one undo: the door that answered a Ctrl+Z marks the event, so a second window listener for the
 *  same press (timeline and canvas both listen) doesn't pop another step. The rest of an AD request is the group's job. */
const answered = new WeakSet<Event>();
export function answerUndoKey(e: Event): void { answered.add(e); }
export function undoKeyAnswered(e: Event): boolean { return answered.has(e); }

/** Which of these systems holds the newest step (null = none of them has one marked). */
export function newestAmong(systems: readonly UndoSystem[]): UndoSystem | null {
    for (let i = seq.length - 1; i >= 0; i--) if (systems.includes(seq[i].system)) return seq[i].system;
    return null;
}

/** May this system answer Ctrl+Z now? Yes when it holds the newest step among `rivals`,
 *  or when none of the rivals has anything marked (falls back to the old behaviour). */
export function mayUndo(system: UndoSystem, rivals: readonly UndoSystem[]): boolean {
    const top = newestAmong([system, ...rivals]);
    return top === null || top === system;
}

/** Typing places keep their own native undo — Ctrl+Z there is never ours. */
export function isTypingTarget(t: EventTarget | null): boolean {
    const el = t as HTMLElement | null;
    if (!el || typeof el !== 'object') return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
}

/* ── The AD must KNOW about every undo (owner 2026-10-25: "if you do an undo, the AD needs to
   know"). Every undo/redo is reported here; the AD's thread gets a note, so it never claims the
   old state as current. ── */
export interface UndoReport { system: UndoSystem; kind: 'undo' | 'redo'; ok: boolean; message: string }
type UndoListener = (r: UndoReport) => void;
const listeners = new Set<UndoListener>();
export function onUndoReport(fn: UndoListener): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function reportUndo(r: UndoReport): void {
    for (const fn of listeners) { try { fn(r); } catch (e) { console.error('[undo-order] undo listener failed', e); } }
}

/** How many timeline/canvas steps have been recorded so far (to see if an AD step touched them). */
export function localStepCount(): number { return localMarks; }

/** Tests only. */
export function __resetUndoOrder(): void { seq.length = 0; group = null; }
