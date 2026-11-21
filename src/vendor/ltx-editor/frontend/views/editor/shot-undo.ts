/* ═══════════════════════════════════════════════════════════════
   Shot undo for "Create shots" (t_c68976c0, 2026-10-24).

   The shot-undo stack in useEditorKeyboard only handles DELETED shots
   (restore them on Ctrl+Z). But "Create shots" ADDS new shot boxes, so
   undoing it must REMOVE those new shots. This module tracks both:
   - snapshots of shots that were re-linked (restore on undo)
   - IDs of shots that were newly created (remove on undo)

   Why separate from useEditorKeyboard: the create-shots flow is complex
   and lives in VideoEditor.tsx; this keeps the undo logic isolated and
   testable. The stack is a module-level singleton (like shotUndo in
   useEditorKeyboard).
   ═══════════════════════════════════════════════════════════════ */

import { type SegmentSnapshot } from './segment-selection-bridge'

/** An undo entry for "Create shots": what to remove, what to restore. */
export interface CreateShotsUndoEntry {
  /** Editor undoStack.length right after the create. */
  depth: number
  /** IDs of shots that were newly created — undo removes these. */
  removeIds: string[]
  /** Snapshots of shots that were re-linked — undo restores these. */
  restoreSnapshots: SegmentSnapshot[]
}

const createShotsUndoStack: CreateShotsUndoEntry[] = []

/**
 * Push an undo entry after "Create shots" completes.
 * Called from VideoEditor.tsx after seg.add() calls finish.
 */
export function pushCreateShotsUndo(
  removeIds: readonly string[],
  restoreSnapshots: readonly SegmentSnapshot[],
  editorDepth: number,
): void {
  if (removeIds.length === 0 && restoreSnapshots.length === 0) return
  createShotsUndoStack.push({
    depth: editorDepth,
    removeIds: [...removeIds],
    restoreSnapshots: [...restoreSnapshots],
  })
  // Keep the stack bounded (same limit as useEditorKeyboard)
  if (createShotsUndoStack.length > 50) {
    createShotsUndoStack.splice(0, createShotsUndoStack.length - 50)
  }
}

/**
 * Pop and return the most recent undo entry, if it matches the current depth.
 * Called from useEditorKeyboard.ts in the 'edit.undo' handler.
 * Returns null if there's no matching entry.
 */
export function popCreateShotsUndo(editorDepth: number): CreateShotsUndoEntry | null {
  // Drop stale entries (editor has moved on)
  while (
    createShotsUndoStack.length > 0 &&
    createShotsUndoStack[createShotsUndoStack.length - 1].depth > editorDepth
  ) {
    createShotsUndoStack.pop()
  }
  const top = createShotsUndoStack[createShotsUndoStack.length - 1]
  if (top && top.depth === editorDepth) {
    createShotsUndoStack.pop()
    return top
  }
  return null
}

/** Get all shot IDs that should be removed on undo (for testing/debug). */
export function getPendingRemoveIds(): readonly string[] {
  return createShotsUndoStack.flatMap(e => e.removeIds)
}

/** Clear the stack (for testing / reset). */
export function clearCreateShotsUndo(): void {
  createShotsUndoStack.length = 0
}
