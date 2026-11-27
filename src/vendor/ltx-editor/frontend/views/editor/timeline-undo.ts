/* ─── Timeline undo — ONE action, TWO doors (AD-DOOR-2, 2026-11-08) ─────────────────────────
   Ctrl+Z on the timeline (useEditorKeyboard `edit.undo`) and the AD's `undoEdit` both call
   `undoTimelineEdit` — never an AD-only copy. The body was lifted verbatim out of the keyboard
   handler, so the "Create shots" undo, the shot-delete undo and the app-wide undo order stay
   identical for both doors.

   Returns what happened so a caller can say it plainly:
     'undone'       — the editor (and any parked shots) went back one step
     'nothing'      — the timeline has no step to undo
     'canvas-newer' — the newest change in the app is on the CANVAS, so a timeline undo now
                      would be out of order (Ctrl+Z belongs to the canvas there) — nothing done */
import { mayUndo, rivalsOf, unmarkUndoable } from '@/lib/undo/undo-order'
import type { EditorState } from './editor-state'
import type { EditorActions } from './editor-store'
import { deleteSegmentsById, restoreShots } from './segment-selection-bridge'
import { popShotUndo } from './timeline-delete'
import { popCreateShotsUndo } from './shot-undo'

export type TimelineUndoOutcome = 'undone' | 'nothing' | 'canvas-newer'

export function undoTimelineEdit(
  getState: () => EditorState,
  editorActions: Pick<EditorActions, 'undo'>,
): TimelineUndoOutcome {
  // One app-wide undo order: if the CANVAS holds the newer step, Ctrl+Z is the canvas's
  // (fixes one press undoing a step in both). AD project steps are taken earlier, in capture.
  if (!mayUndo('timeline', rivalsOf('timeline'))) return 'canvas-newer'
  const state = getState()
  // "Create shots" adds NEW shot boxes — undo must remove them (t_c68976c0).
  // Check for a create-shots undo entry first.
  const depth = state.history.undoStack.length
  const createEntry = popCreateShotsUndo(depth)
  if (createEntry) {
    // Remove newly created shots first
    if (createEntry.removeIds.length > 0) {
      deleteSegmentsById(createEntry.removeIds)
    }
    // Restore re-linked shots to their pre-create state
    if (createEntry.restoreSnapshots.length > 0) {
      restoreShots(createEntry.restoreSnapshots)
    }
    // Then undo the editor's clip/track changes
    editorActions.undo()
    return 'undone'
  }
  // Normal shot-delete undo (existing behavior)
  const top = popShotUndo(depth)
  if (top) {
    restoreShots(top.segs)
    if (top.pushed) editorActions.undo()
    else if (top.marked) unmarkUndoable('timeline')   // clip-relink: a shot-only step, no editor step to pop
    return 'undone'
  }
  if (depth === 0) return 'nothing'
  editorActions.undo()
  return 'undone'
}
