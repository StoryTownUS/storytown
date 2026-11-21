import React, { createContext, useCallback, useContext, useMemo } from 'react'
import { createStore, type StoreApi } from 'zustand/vanilla'
import { useStoreWithEqualityFn } from 'zustand/traditional'
import type { EditorState, EditorUndoSnapshot } from './editor-state'
import { equalUndoSnapshot, getUndoSnapshot } from './editor-state'
import * as editorActions from './editor-actions'
import { markUndoable } from '@/lib/undo/undo-order'

const MAX_UNDO_HISTORY = 50

type EditorSetStateAction = React.SetStateAction<EditorState>

interface EditorStore {
  state: EditorState
  setStateWithHistory: (value: EditorSetStateAction) => void
  setStateWithoutHistory: (value: EditorSetStateAction) => void
  /** Open a gesture batch: writes no longer push undo steps. Idempotent while open. */
  beginHistoryGesture: () => void
  /** Close the batch: push ONE undo step (the snapshot taken at begin), skipped if nothing changed. */
  endHistoryGesture: () => void
}

export type EditorStoreApi = StoreApi<EditorStore>

function resolveStateAction(value: EditorSetStateAction, prev: EditorState): EditorState {
  return typeof value === 'function'
    ? (value as (prevState: EditorState) => EditorState)(prev)
    : value
}

/**
 * ONE history step for `next`, whose "before" snapshot is `beforeSnapshot`.
 *
 * Nothing changed between the snapshot and `next` → `next` is returned untouched
 * (no step pushed). Otherwise the snapshot is appended and the redo stack drops.
 * `MAX_UNDO_HISTORY` is a hard cap: only the newest 50 steps are kept.
 */
export function recordHistoryStep(
  prev: EditorState,
  next: EditorState,
  beforeSnapshot: EditorUndoSnapshot = getUndoSnapshot(prev),
): EditorState {
  if (next === prev) return prev
  if (equalUndoSnapshot(beforeSnapshot, getUndoSnapshot(next))) return next

  markUndoable('timeline') // one app-wide undo order (lib/undo/undo-order.ts)
  return {
    ...next,
    history: {
      undoStack: [
        ...prev.history.undoStack.slice(-(MAX_UNDO_HISTORY - 1)),
        beforeSnapshot,
      ],
      redoStack: [],
    },
  }
}

export function createEditorStore(initialState: EditorState): EditorStoreApi {
  // Gesture batch: while a multi-move gesture (drag / trim / roll / slip / slide / lasso)
  // is open, writes do NOT push undo steps — the snapshot below is the single step.
  // It lives in the store closure (NOT in EditorState) so it is invisible to undo/redo.
  let gestureSnapshot: EditorUndoSnapshot | null = null

  return createStore<EditorStore>()((set, get) => ({
    state: initialState,
    setStateWithHistory: (value) => {
      set((prev) => ({
        // Gesture open → NO step per write; endHistoryGesture() pushes the single step.
        state: gestureSnapshot
          ? resolveStateAction(value, prev.state)
          : recordHistoryStep(prev.state, resolveStateAction(value, prev.state)),
      }))
    },
    setStateWithoutHistory: (value) => {
      set((prev) => ({
        state: resolveStateAction(value, prev.state),
      }))
    },
    beginHistoryGesture: () => {
      // Idempotent while open: keep the ORIGINAL start snapshot (a mousedown fires once,
      // but a stray begin mid-gesture must not move the undo target).
      if (gestureSnapshot) return
      gestureSnapshot = getUndoSnapshot(get().state)
    },
    endHistoryGesture: () => {
      const before = gestureSnapshot
      if (!before) return
      gestureSnapshot = null
      if (equalUndoSnapshot(before, getUndoSnapshot(get().state))) return // nothing moved — no step
      // ONE step for the whole gesture: state is unchanged, the snapshot becomes the undo target.
      markUndoable('timeline')
      set((prev) => ({
        state: {
          ...prev.state,
          history: {
            undoStack: [...prev.state.history.undoStack.slice(-(MAX_UNDO_HISTORY - 1)), before],
            redoStack: [],
          },
        },
      }))
    },
  }))
}

const EditorStoreContext = createContext<EditorStoreApi | null>(null)

export interface EditorStoreProviderProps {
  store: EditorStoreApi
  children: React.ReactNode
}

export function EditorStoreProvider({ store, children }: EditorStoreProviderProps) {
  return (
    <EditorStoreContext.Provider value={store}>
      {children}
    </EditorStoreContext.Provider>
  )
}

function useEditorStoreContext(): EditorStoreApi {
  const store = useContext(EditorStoreContext)
  if (!store) throw new Error('EditorStoreProvider is missing')
  return store
}

export function useEditorStore<T>(
  selector: (state: EditorState) => T,
  equalityFn?: (left: T, right: T) => boolean,
): T {
  const store = useEditorStoreContext()
  return useStoreWithEqualityFn(store, state => selector(state.state), equalityFn)
}

export function useEditorGetState(): () => EditorState {
  const store = useEditorStoreContext()
  return useCallback(() => store.getState().state, [store])
}

/**
 * The gesture batch is store-level (NOT React state) so any component can open/close it
 * without prop threading — that matters because the drag handlers live four levels below
 * the panel that renders them.
 *
 * `useTimelineDrag` takes `beginHistoryGesture` / `endHistoryGesture` as params; the panel
 * passes these. Every drag/trim/roll/slip/slide/lasso path calls `begin` at mousedown and
 * `end` at mouseup (and on unmount / Esc), so a 20-move drag is ONE undo step.
 */
export function useEditorHistoryGesture(): HistoryGestureApi {
  const store = useEditorStoreContext()
  return useMemo<HistoryGestureApi>(() => ({
    begin: () => store.getState().beginHistoryGesture(),
    end: () => store.getState().endHistoryGesture(),
  }), [store])
}

export type HistoryGestureApi = {
  begin: () => void
  end: () => void
}

export function useEditorStoreSetStateWithHistory(): (value: EditorSetStateAction) => void {
  const store = useEditorStoreContext()
  return useCallback((value: EditorSetStateAction) => {
    store.getState().setStateWithHistory(value)
  }, [store])
}

export function useEditorStoreSetStateWithoutHistory(): (value: EditorSetStateAction) => void {
  const store = useEditorStoreContext()
  return useCallback((value: EditorSetStateAction) => {
    store.getState().setStateWithoutHistory(value)
  }, [store])
}

type EditorActionModule = typeof editorActions

type ReducerActionKeys = {
  [K in keyof EditorActionModule]:
    EditorActionModule[K] extends (state: EditorState, ...args: any[]) => EditorState ? K : never
}[keyof EditorActionModule]

export type EditorActions = {
  [K in ReducerActionKeys]:
    EditorActionModule[K] extends (state: EditorState, ...args: infer A) => EditorState
      ? (...args: A) => void
      : never
}

export function useEditorActions(): EditorActions {
  const setStateWithHistory = useEditorStoreSetStateWithHistory()
  const setStateWithoutHistory = useEditorStoreSetStateWithoutHistory()
  return useMemo(() => {
    const actions = {} as EditorActions
    const source = editorActions as Record<string, (...args: any[]) => any>

    for (const [key, action] of Object.entries(source)) {
      ;(actions as Record<string, (...args: any[]) => void>)[key] = (...args: any[]) => {
        const apply = key === 'undo' || key === 'redo'
          ? setStateWithoutHistory
          : setStateWithHistory
        apply(prev => action(prev, ...args))
      }
    }
    return actions
  }, [setStateWithHistory, setStateWithoutHistory])
}
