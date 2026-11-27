/* ═══════════════════════════════════════════════════════════════
   id-patch — the smallest honest undo record for a step on project data (C14, Coverage undo).
   diffById(before, after) → the changes, down to single fields; arrays of rows with an `id`
   are matched BY ID (never position). applyPatch(value, ops, 'undo' | 'redo') puts back only
   those changes, so a change made elsewhere since (an automatic fill, another scene) stays.
   PURE: no store, no React. Same input = same answer.
   ═══════════════════════════════════════════════════════════════ */

/** A path step: an object key, or a row in an id-array (with its place before / after, for re-insert). */
export type PathSeg = string | { id: string; beforeIndex: number; afterIndex: number };
export interface PatchOp {
    path: PathSeg[];
    /** undefined = was not there */
    before?: unknown;
    /** undefined = is not there now */
    after?: unknown;
}

const json = (v: unknown) => JSON.stringify(v);
const copy = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isIdArray = (v: unknown): v is { id: string }[] =>
    Array.isArray(v) && v.every((x) => isObj(x) && typeof x.id === 'string') && new Set(v.map((x) => (x as { id: string }).id)).size === v.length;

function diff(b: unknown, a: unknown, path: PathSeg[], out: PatchOp[]): void {
    if (json(b) === json(a)) return;
    if (isObj(b) && isObj(a)) {
        for (const k of new Set([...Object.keys(b), ...Object.keys(a)])) diff(b[k], a[k], [...path, k], out);
        return;
    }
    if (isIdArray(b) && isIdArray(a)) {
        const ids = [...new Set([...b.map((x) => x.id), ...a.map((x) => x.id)])];
        for (const id of ids) {
            const bi = b.findIndex((x) => x.id === id), ai = a.findIndex((x) => x.id === id);
            const seg: PathSeg = { id, beforeIndex: bi, afterIndex: ai };
            if (bi >= 0 && ai >= 0) diff(b[bi], a[ai], [...path, seg], out);
            else out.push({ path: [...path, seg], before: bi >= 0 ? copy(b[bi]) : undefined, after: ai >= 0 ? copy(a[ai]) : undefined });
        }
        return;
    }
    out.push({ path, before: copy(b), after: copy(a) });
}

/** Every change from `before` to `after` (empty = nothing changed). */
export function diffById(before: unknown, after: unknown): PatchOp[] {
    const out: PatchOp[] = [];
    diff(before, after, [], out);
    return out;
}

/** Put the ops back (undo → before values, redo → after values) on a COPY of `value`.
 *  `missed` = ops whose place is gone now (e.g. the whole scene was removed since). */
export function applyPatch<T>(value: T, ops: readonly PatchOp[], dir: 'undo' | 'redo'): { value: T; missed: number } {
    const root = { v: copy(value) as unknown };
    let missed = 0;
    for (const op of dir === 'undo' ? [...ops].reverse() : ops) {
        const want = dir === 'undo' ? op.before : op.after;
        const path: PathSeg[] = ['v', ...op.path];
        let box: unknown = root;
        let ok = true;
        for (const seg of path.slice(0, -1)) {
            if (typeof seg === 'string') {
                if (!isObj(box)) { ok = false; break; }
                box = box[seg];
            } else {
                if (!Array.isArray(box)) { ok = false; break; }
                box = box.find((x) => isObj(x) && x.id === seg.id);
            }
            if (box === undefined || box === null) { ok = false; break; }
        }
        const last = path[path.length - 1];
        if (ok && typeof last === 'string') {
            if (!isObj(box)) ok = false;
            else if (want === undefined) delete box[last];
            else box[last] = copy(want);
        } else if (ok && typeof last !== 'string') {
            if (!Array.isArray(box)) ok = false;
            else {
                const i = box.findIndex((x) => isObj(x) && x.id === last.id);
                if (want === undefined) { if (i >= 0) box.splice(i, 1); }
                else if (i >= 0) box[i] = copy(want);
                else {
                    const at = dir === 'undo' ? last.beforeIndex : last.afterIndex;
                    box.splice(Math.max(0, Math.min(at, box.length)), 0, copy(want));
                }
            }
        }
        if (!ok) missed++;
    }
    return { value: root.v as T, missed };
}

/** Does `value` still hold this step's result (redo) / its starting point (undo)? Used to say plainly when it no longer does. */
export function patchHolds(value: unknown, ops: readonly PatchOp[], side: 'before' | 'after'): boolean {
    return ops.every((op) => json(readAt(value, op.path)) === json(side === 'before' ? op.before : op.after));
}

function readAt(value: unknown, path: readonly PathSeg[]): unknown {
    let box: unknown = value;
    for (const seg of path) {
        if (typeof seg === 'string') box = isObj(box) ? box[seg] : undefined;
        else box = Array.isArray(box) ? box.find((x) => isObj(x) && x.id === seg.id) : undefined;
        if (box === undefined) return undefined;
    }
    return box;
}
