/**
 * HONESTY: the AD must know about every Ctrl+Z (owner 2026-10-25). Each undo/redo leaves
 * (a) a visible line in the AD thread ("Ctrl+Z · Undid the AD's “Delete a storyboard shot”") and
 * (b) a hidden studio note to the model, so it never reports the old state as current.
 * Repeated timeline/canvas presses fold into ONE line + ONE note (no flood).
 */
import { useADConversationStore, type ADTurn } from '@/stores/ad-conversation-store';
import type { UndoReport } from './undo-order';

const TAG = '[studio:undo]';

export function undoNoteFor(r: UndoReport, count: number): string {
    const times = count > 1 ? ` (${count} times in a row)` : '';
    const what = r.system === 'ad' ? r.message : `${r.message}${times}`;
    if (!r.ok) return `${TAG} The director pressed Ctrl+Z but it did NOT undo: ${r.message} Nothing changed.`;
    return `${TAG} The director pressed Ctrl+Z — ${what} The app is changed back; anything you reported about that change is no longer true. Re-read before you say what is there.`;
}

export function stepLineFor(r: UndoReport, count: number): string {
    const key = r.kind === 'redo' ? 'Ctrl+Shift+Z' : 'Ctrl+Z';
    return `${key} · ${r.message}${count > 1 ? ` ×${count}` : ''}`;
}

/** Add (or fold into the previous) undo note + line. Pure on the turns array, for tests. */
export function withUndoNote(turns: ADTurn[], r: UndoReport): ADTurn[] {
    const n = turns.length;
    const lastLine = turns[n - 2], lastNote = turns[n - 1];
    const sameRun = r.system !== 'ad' && lastNote?.hidden && lastNote.content.startsWith(TAG)
        && lastLine?.step?.startsWith(stepLineFor(r, 1).split(' ×')[0]);
    if (sameRun) {
        const m = /×(\d+)$/.exec(lastLine.step ?? '');
        const count = (m ? Number(m[1]) : 1) + 1;
        return [...turns.slice(0, n - 2),
            { role: 'assistant', content: '', step: stepLineFor(r, count) },
            { role: 'user', hidden: true, content: undoNoteFor(r, count) }];
    }
    return [...turns,
        { role: 'assistant', content: '', step: stepLineFor(r, 1) },
        { role: 'user', hidden: true, content: undoNoteFor(r, 1) }];
}

export function recordUndoInADThread(r: UndoReport): void {
    useADConversationStore.setState((s) => {
        const turns = withUndoNote(s.turns, r);
        // keep the per-project copy in step, exactly like addTurn does
        const byProject = s.activeProjectId ? { ...s.byProject, [s.activeProjectId]: turns } : s.byProject;
        return { turns, byProject };
    });
}
