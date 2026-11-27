/**
 * AD STEP UNDO (stage 1) — one Ctrl+Z undoes one whole AD step on the PROJECT data:
 * storyboard shots, scenes, Bible cards, concepts, treatment… (everything in project-store,
 * which has no undo of its own). The executor opens a step before an AD action runs and
 * closes it after; if the project changed, the step is kept with the BEFORE value of every
 * field it changed.
 *
 * Honesty rules:
 *  - Undo restores ONLY the fields the AD changed. If the user changed one of those fields
 *    after the AD did, the undo is REFUSED loudly (never silently wipe the user's own edit).
 *  - Media the AD's step would delete (e.g. a deleted storyboard shot's picture) is HELD, not
 *    deleted, while the step can still be undone — so Ctrl+Z brings back the picture too.
 *    Held media is deleted when the step falls off the end of the history.
 *  - Money spent by the AD can't be undone; undo only takes the result out of the project.
 * Stage 2 (part): a shot box's WORDS (segment-store `prompt`, by segment id) — setShotPrompt's
 * change is a real step; undo refuses loudly if the words changed since, and reads them back.
 * Stage 2 (not here yet): the other small stores (look, frame shape, picture engine, budget),
 * the shot boxes' other fields / boxes made or removed, and merging a step that ALSO touched the
 * timeline/canvas.
 */
import { markMoveUndone } from '@/lib/assistant-director/ad-action-log';
import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { shotName } from '@/lib/assistant-director/ad-plain-names';
import type { Project } from '@/lib/schema';
import { markUndoable, unmarkUndoable, newestAmong, isTypingTarget, localStepCount, reportUndo, ALL_UNDO_SYSTEMS, openUndoGroup, closeUndoGroup, registerUndoDoor } from './undo-order';

type Fields = Record<string, unknown>;
interface ADStep {
    label: string;
    projectId: string;
    before: Fields; // changed fields, value before the AD step
    after: Fields;  // same fields, value right after it
    heldMedia: string[];
    /** Shot-box words (segment-store `prompt`) the step changed, by segment id. */
    words: Record<string, { before: string; after: string }>;
    segProjectId: string;
    /** The director message (AD "move") this step belongs to — steps of one move undo together. */
    moveId?: number;
    count: number;
    labels: string[];
}

const MAX_STEPS = 30;
/* ONE MOVE = ONE Ctrl+Z (owner's list #6: "Undo that" rolls back the whole AD move). Every tool
   step the AD takes while answering ONE director message — including steps he approves on an ask
   card — folds into the same undo step. A move begins at his message and lasts until the next. */
let moveSeq = 0;
let currentMove: number | null = null;
export function beginADMove(): number { currentMove = ++moveSeq; return currentMove; }
export function endADMove(): void { currentMove = null; }
export function currentADMove(): number | null { return currentMove; }
const steps: ADStep[] = [];
let open: { label: string; project: Project | null; heldMedia: string[]; local: number; segProjectId: string; words: Map<string, string> } | null = null;

/** Fields that change on every write and must not count as "the AD changed something".
 *  `muybridgeCut` is only a MIRROR of segment-store + the editor's cut (syncMuybridgeCut): putting
 *  the mirror back changed nothing the director sees, yet said "Undid" (the setShotPrompt lie,
 *  2026-11-09). The shot words are recorded from segment-store itself instead. */
const IGNORED = new Set(['updatedAt', 'lastModified', 'revision', 'muybridgeCut']);

const wordsNow = () => new Map(useSegments.getState().segments.map((s) => [s.id, s.prompt ?? '']));

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Deep copy: some store actions edit row objects IN PLACE, so a kept reference would change
 *  under us (the "after" would silently follow the user's later edits). */
const copy = <T,>(v: T): T => (v == null ? v : JSON.parse(JSON.stringify(v)));

export function beginADStep(label: string): void {
    openUndoGroup(currentMove); // every step marked while this tool runs belongs to this director message (one undo)
    open = { label, project: copy(useProjectStore.getState().project), heldMedia: [], local: localStepCount(), segProjectId: useSegments.getState().projectId, words: wordsNow() };
}

/** Called by a delete that would remove media. True = held by the open AD step (caller must
 *  NOT delete now). False = no AD step open — delete as usual. */
export function holdMediaForADStep(key: string | undefined | null): boolean {
    if (!open || !key) return false;
    open.heldMedia.push(key);
    return true;
}

/** Is an AD step recording right now? (A hand-door undo like bible-undo records nothing then.) */
export function isADStepOpen(): boolean { return open !== null; }

export function endADStep(): void {
    const o = open;
    open = null;
    if (!o) return;
    closeUndoGroup();
    const now = useProjectStore.getState().project;
    const was = o.project;
    if (!was || !now || was.id !== now.id) { releaseMedia(o.heldMedia); return; }
    // STAGE 1 LIMIT: the step ALSO changed the timeline/canvas (Muybridge make/add tools). One
    // Ctrl+Z can't yet take back both halves together, so we record no AD step here — the
    // timeline/canvas keep their own undo exactly as before. Merging both halves = stage 2.
    if (localStepCount() !== o.local) { releaseMedia(o.heldMedia); return; }
    const before: Fields = {}, after: Fields = {};
    const keys = new Set([...Object.keys(was), ...Object.keys(now)]);
    for (const k of keys) {
        if (IGNORED.has(k)) continue;
        const b = (was as unknown as Fields)[k], a = (now as unknown as Fields)[k];
        if (!same(b, a)) { before[k] = b; after[k] = copy(a); }
    }
    // Shot words, by segment id (a box made or removed in the step is not this — only words changed in place).
    const words: ADStep['words'] = {};
    const segs = useSegments.getState();
    if (segs.projectId === o.segProjectId) {
        for (const s of segs.segments) {
            const b = o.words.get(s.id);
            if (b !== undefined && b !== (s.prompt ?? '')) words[s.id] = { before: b, after: s.prompt ?? '' };
        }
    }
    if (!Object.keys(before).length && !Object.keys(words).length) { releaseMedia(o.heldMedia); return; }
    const last = steps[steps.length - 1];
    if (currentMove != null && last && last.moveId === currentMove && last.projectId === now.id && last.segProjectId === o.segProjectId) {
        // Same move: keep the EARLIEST before-value of each field, the LATEST after-value.
        for (const k of Object.keys(before)) if (!(k in last.before)) last.before[k] = before[k];
        Object.assign(last.after, after);
        for (const [id, w] of Object.entries(words)) last.words[id] = { before: last.words[id]?.before ?? w.before, after: w.after };
        last.heldMedia.push(...o.heldMedia);
        last.count++;
        last.labels.push(o.label);
        unmarkUndoable('ad', false); markUndoable('ad'); // the move is the newest step again (bookkeeping, not an undo)
        return;
    }
    steps.push({ label: o.label, projectId: now.id, before, after, heldMedia: o.heldMedia, words, segProjectId: o.segProjectId, moveId: currentMove ?? undefined, count: 1, labels: [o.label] });
    markUndoable('ad');
    while (steps.length > MAX_STEPS) releaseMedia(steps.shift()!.heldMedia);
}

export type UndoResult = { ok: true; message: string } | { ok: false; message: string };

/** Undo the newest AD step. */
export function undoLastADStep(): UndoResult {
    const s = steps.pop();
    if (!s) return { ok: false, message: 'Nothing from the AD to undo.' };
    unmarkUndoable('ad');
    const st = useProjectStore.getState();
    const cur = st.project;
    if (!cur || cur.id !== s.projectId) {
        releaseMedia(s.heldMedia);
        return { ok: false, message: `Can't undo the AD's ${s.count > 1 ? 'whole move' : `"${s.label}"`} — a different project is open.` };
    }
    const what = s.count > 1 ? `whole move (${s.count} steps)` : `"${s.label}"`;
    const wordIds = Object.keys(s.words);
    const segs = useSegments.getState();
    if (wordIds.length && segs.projectId !== s.segProjectId) {
        releaseMedia(s.heldMedia);
        return { ok: false, message: `Can't undo the AD's ${what} — the shots it changed belong to a different project than the one open now.` };
    }
    const gone = wordIds.filter((id) => !segs.segments.some((x) => x.id === id));
    if (gone.length) {
        releaseMedia(s.heldMedia);
        return { ok: false, message: `Can't undo the AD's ${what} — ${gone.length === 1 ? 'the shot whose words it changed is' : `${gone.length} shots whose words it changed are`} gone now. Nothing was changed.` };
    }
    const wordClash = wordIds.filter((id) => (segs.segments.find((x) => x.id === id)!.prompt ?? '') !== s.words[id].after);
    const clash = [
        ...Object.keys(s.after).filter((k) => !same((cur as unknown as Fields)[k], s.after[k])).map(plainField),
        ...wordClash.map((id) => `${shotName(id, segs.segments)}'s words`),
    ];
    if (clash.length) {
        releaseMedia(s.heldMedia);
        return { ok: false, message: `Can't undo the AD's ${s.count > 1 ? `whole move (${s.count} steps)` : `"${s.label}"`} — you've changed ${clash.join(', ')} since, and undo won't wipe your own edit.` };
    }
    if (Object.keys(s.before).length) st.restoreProjectFields(s.before as Partial<Project>);
    // Shot words go back through the SAME write the words box makes, by segment id.
    for (const id of wordIds) useSegments.getState().update(id, { prompt: s.words[id].before });
    markMoveUndone(s.moveId); // the action record never pretends an undone change still stands
    // AD-F1: READ BACK what came back. Anything that re-derives the project as the fields return (a store
    // subscription, a scene/shot rebuild) and changes them means the undo did NOT give back what was there —
    // say so plainly, never a green "Undid".
    const missed = readBackMisses(s.before);
    const segsNow = useSegments.getState().segments;
    for (const id of wordIds) {
        if (segsNow.find((x) => x.id === id)?.prompt !== s.words[id].before) missed.push(`${shotName(id, segsNow)}'s words did not come back as they were`);
    }
    if (missed.length) {
        return { ok: false, message: `Tried to undo the AD's ${what}, but ${missed.join('; ')}. Look it over before you go on.` };
    }
    if (s.count > 1) {
        const tally = new Map<string, number>();
        for (const l of s.labels) tally.set(l, (tally.get(l) ?? 0) + 1);
        const names = [...tally].map(([l, n]) => (n > 1 ? `${l} ×${n}` : l)).join(', ');
        return { ok: true, message: `Undid the AD's whole move (${s.count} steps: ${names}).${wordsBack(wordIds, s.words)}` };
    }
    return { ok: true, message: `Undid the AD's "${s.label}".${wordsBack(wordIds, s.words)}` };
}

export function hasADStep(): boolean { return steps.length > 0; }

/** Plain sentences for every restored field that is not what it was before the step ([] = all came back). */
function readBackMisses(before: Fields): string[] {
    const now = useProjectStore.getState().project as unknown as Fields | null;
    if (!now) return ['the project closed while it was being put back'];
    const out: string[] = [];
    for (const k of Object.keys(before)) {
        if (same(now[k], before[k])) continue;
        if (k === 'shotRows' && Array.isArray(before[k]) && Array.isArray(now[k])) {
            const want = (before[k] as Array<{ id: string }>).map((r) => r.id);
            const have = new Set((now[k] as Array<{ id: string }>).map((r) => r.id));
            const back = want.filter((id) => have.has(id)).length;
            out.push(back === want.length && have.size === want.length
                ? 'the storyboard did not come back as it was: every shot is back, but some changed or moved'
                : `the storyboard did not come back as it was: ${back} of ${want.length} shots are back`);
            continue;
        }
        out.push(`${plainField(k)} did not come back as it was`);
    }
    return out;
}

/** Read-back line: the words each shot shows again (cut long). */
function wordsBack(ids: string[], words: ADStep['words']): string {
    const segs = useSegments.getState().segments;
    return ids.map((id) => {
        const w = words[id].before;
        return ` ${shotName(id, segs)}'s words are back: “${w.length > 80 ? `${w.slice(0, 80)}…` : w}”.`;
    }).join('');
}

function plainField(k: string): string {
    const m: Record<string, string> = { shotRows: 'the storyboard', scenes: 'the scenes', bibleEntities: 'the Bible', concepts: 'the concepts' };
    return m[k] ?? k;
}

function releaseMedia(keys: string[]): void {
    if (!keys.length) return;
    import('@/lib/media-store')
        .then(({ deleteMedia }) => Promise.all(keys.map((k) => deleteMedia(k))))
        .catch((e) => console.error('[ad-step-undo] held media delete failed', e));
}

/** The ONE Ctrl+Z door for AD steps: capture phase on window, so it runs before the timeline
 *  and canvas listeners. Takes the key only when an AD step is the newest step in the app. */
export function handleADUndoKey(e: KeyboardEvent, notify: (r: UndoResult) => void): boolean {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return false;
    if (isTypingTarget(e.target)) return false;
    if (newestAmong(ALL_UNDO_SYSTEMS) !== 'ad' || !hasADStep()) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    const r = undoLastADStep();
    reportUndo({ system: 'ad', kind: 'undo', ok: r.ok, message: r.message });
    notify(r);
    return true;
}

/* The 'ad' system's undo door (the rest of an AD request's group, and the AD's own undoEdit). */
registerUndoDoor('ad', () => {
    const r = undoLastADStep();
    reportUndo({ system: 'ad', kind: 'undo', ok: r.ok, message: r.message });
    return r;
});

/** Tests only. */
export function __resetADSteps(): void { steps.length = 0; open = null; currentMove = null; }
