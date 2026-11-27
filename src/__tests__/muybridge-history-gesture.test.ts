/**
 * Timeline feel — ONE drag = ONE undo step (task t_51764cb6).
 *
 * Owner's words: "when I press undo it's one step at a time — I have to undo 20 times to
 * undo one drag." Every store write used to push an undo step, and the trim/drag handlers
 * call setClips() on EVERY mousemove.
 *
 * The fix is the gesture batch in editor-store.tsx: beginHistoryGesture() at mousedown,
 * endHistoryGesture() at mouseup. While open, writes push NO steps; at end, exactly ONE
 * step (the snapshot from the gesture start) is pushed — and only if something changed.
 *
 * These tests exercise the real store, with a real (tiny) EditorState.
 */
import { describe, it, expect } from 'vitest'
import { createEditorStore } from '../vendor/ltx-editor/frontend/views/editor/editor-store'
import {
  createInitialEditorState,
  type EditorState,
} from '../vendor/ltx-editor/frontend/views/editor/editor-state'
import { DEFAULT_LAYOUT } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils'
import { undo, redo } from '../vendor/ltx-editor/frontend/views/editor/editor-actions'
import type { TimelineClip } from '../vendor/ltx-editor/frontend/types/project-model'

function clip(id: string, startTime: number, duration: number): TimelineClip {
  return {
    id, assetId: null, type: 'video', startTime, duration,
    trimStart: 0, trimEnd: 0, speed: 1, trackIndex: 0,
  } as unknown as TimelineClip
}

function modelWith(clips: TimelineClip[]) {
  return {
    assets: [],
    bins: {},
    timelines: [{
      id: 'tl-1', name: 'Timeline', createdAt: 0,
      tracks: [
        { id: 'track-v1', name: 'V1', muted: false, locked: false, sourcePatched: true, kind: 'video' as const },
      ],
      clips, subtitles: [],
    }],
    activeTimelineId: 'tl-1',
  } as unknown as EditorState['editorModel']
}

function newStore(clips: TimelineClip[]) {
  return createEditorStore(createInitialEditorState(modelWith(clips), { ...DEFAULT_LAYOUT }))
}

/** The store's clips for the active timeline. */
function clipsOf(store: ReturnType<typeof newStore>): TimelineClip[] {
  const s = store.getState().state
  return s.editorModel.timelines.find(t => t.id === 'tl-1')!.clips
}

/** A write that changes the clips (what a trim mousemove does). */
function resizeFirstClip(store: ReturnType<typeof newStore>, duration: number) {
  store.getState().setStateWithHistory(prev => ({
    ...prev,
    editorModel: {
      ...prev.editorModel,
      timelines: prev.editorModel.timelines.map(t => t.id !== 'tl-1' ? t : {
        ...t,
        clips: t.clips.map((c, i) => (i === 0 ? { ...c, duration } : c)),
      }),
    },
  }))
}

const undoDepth = (store: ReturnType<typeof newStore>) => store.getState().state.history.undoStack.length

describe('history gesture batch (one drag = one undo)', () => {
  it('20 writes inside one gesture grow the undo stack by EXACTLY 1', () => {
    const store = newStore([clip('c1', 0, 5)])
    const before = undoDepth(store)
    expect(before).toBe(0)

    store.getState().beginHistoryGesture()
    // 20 mousemoves of a right-edge stretch: 5s → 5 → 9 in 0.2s steps
    for (let i = 1; i <= 20; i++) resizeFirstClip(store, 5 + i * 0.2)
    store.getState().endHistoryGesture()

    expect(undoDepth(store)).toBe(before + 1)
  })

  it('the single step restores the clip to its EXACT original duration', () => {
    const store = newStore([clip('c1', 0, 5)])

    store.getState().beginHistoryGesture()
    for (let i = 1; i <= 20; i++) resizeFirstClip(store, 5 + i * 0.2)
    store.getState().endHistoryGesture()

    expect(clipsOf(store)[0].duration).toBeCloseTo(9, 6)

    // Ctrl+Z ONCE → back to the original duration, not one 0.2s step of the drag.
    store.getState().setStateWithoutHistory(prev => {
      return undo(prev)
    })
    expect(clipsOf(store)[0].duration).toBeCloseTo(5, 6)
  })

  it('a second undo goes to the edit BEFORE the drag (not into the drag)', () => {
    const store = newStore([clip('c1', 0, 5)])

    // Edit 1 — an ordinary single write: the clip moves to t=1.
    store.getState().setStateWithHistory(prev => ({
      ...prev,
      editorModel: {
        ...prev.editorModel,
        timelines: prev.editorModel.timelines.map(t => t.id !== 'tl-1' ? t : {
          ...t, clips: t.clips.map(c => ({ ...c, startTime: 1 })),
        }),
      },
    }))
    expect(undoDepth(store)).toBe(1)

    // Edit 2 — the drag (one gesture, many writes).
    store.getState().beginHistoryGesture()
    for (let i = 1; i <= 20; i++) resizeFirstClip(store, 5 + i * 0.2)
    store.getState().endHistoryGesture()
    expect(undoDepth(store)).toBe(2)

    store.getState().setStateWithoutHistory(prev => undo(prev))
    expect(clipsOf(store)[0].duration).toBeCloseTo(5, 6)   // drag undone
    expect(clipsOf(store)[0].startTime).toBeCloseTo(1, 6)  // edit 1 still applied

    store.getState().setStateWithoutHistory(prev => undo(prev))
    expect(clipsOf(store)[0].startTime).toBeCloseTo(0, 6)  // edit 1 undone
  })

  it('a gesture with no net change pushes NO step', () => {
    const store = newStore([clip('c1', 0, 5)])
    store.getState().beginHistoryGesture()
    store.getState().endHistoryGesture()
    expect(undoDepth(store)).toBe(0) // a click, not a drag
  })

  // equalUndoSnapshot compares by reference, so drag-out-and-back still counts as a change:
  // at most ONE (harmless, no-op) step — never one per mouse move.
  it('a gesture that writes then returns to the start value pushes at most ONE step', () => {
    const store = newStore([clip('c1', 0, 5)])
    store.getState().beginHistoryGesture()
    resizeFirstClip(store, 8)   // drag out…
    resizeFirstClip(store, 5)   // …and back to the original duration
    store.getState().endHistoryGesture()
    expect(undoDepth(store)).toBeLessThanOrEqual(1)
  })

  it('an unbalanced begin (missing end) leaves later undo unchanged until end is called', () => {
    const store = newStore([clip('c1', 0, 5)])
    store.getState().beginHistoryGesture()
    store.getState().beginHistoryGesture() // idempotent: a stray second begin must not re-anchor
    resizeFirstClip(store, 7)
    store.getState().endHistoryGesture()
    expect(undoDepth(store)).toBe(1)

    store.getState().setStateWithoutHistory(prev => undo(prev))
    expect(clipsOf(store)[0].duration).toBeCloseTo(5, 6)
  })

  it('undo/redo themselves never grow the undo stack (they are not user edits)', () => {
    const store = newStore([clip('c1', 0, 5)])
    store.getState().beginHistoryGesture()
    resizeFirstClip(store, 8)
    store.getState().endHistoryGesture()
    expect(undoDepth(store)).toBe(1)

    store.getState().setStateWithoutHistory(prev => undo(prev))
    expect(undoDepth(store)).toBe(0)
    store.getState().setStateWithoutHistory(prev => redo(prev))
    expect(undoDepth(store)).toBe(1)
  })
})
