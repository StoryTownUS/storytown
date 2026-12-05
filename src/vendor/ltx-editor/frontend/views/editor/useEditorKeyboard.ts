import { useCallback, useEffect, useRef } from 'react'
import { resolveAction, type ActionId } from '../../lib/keyboard-shortcuts'
import type { EditorState } from './editor-state'
import type { SourceKeyboardAction } from './VideoEditorSourceMonitor'
import {
  selectActiveFocusArea,
  selectActiveTimelineInPoint,
  selectActiveTimelineOutPoint,
  selectAssets,
  clipFileSeconds,
  selectClips,
  selectKeyboardCommandContext,
  selectSelectedGap,
  selectSelectedSubtitleId,
  selectShuttleSpeed,
  selectTracks,
} from './editor-selectors'
import { useEditorActions } from './editor-store'
import { nudgeClips, slipClipBy, clipsToCut, dissolvePair, markRange } from './premiere-edits'
import {
  segmentSelectedIds, segmentBoxIds, selectSegments,
} from './segment-selection-bridge'
import { deleteTimelineItems, rippleDeleteTimelineItems } from './timeline-delete'
import { undoTimelineEdit } from './timeline-undo'
import { answerUndoKey, undoKeyAnswered, undoNewest } from '@/lib/undo/undo-order'
import { useToastStore } from '@/stores/toast-store'

// Frame duration at 24fps
const FRAME_DURATION = 1 / 24

const FORWARD_SPEEDS = [1, 2, 4, 8]
const REVERSE_SPEEDS = [-1, -2, -4, -8]

/* Shot undo + the delete body live in ./timeline-delete (ONE action, TWO doors: key + AD). */

interface KeyboardRefs {
  kbLayoutRef: React.MutableRefObject<any>
  isKbEditorOpenRef: React.MutableRefObject<boolean>
  getState: () => EditorState
  playbackTimeRef: React.MutableRefObject<number>
  sourceDispatchRef: React.MutableRefObject<(action: SourceKeyboardAction) => void>
  sourcePauseRef: React.MutableRefObject<() => void>
  centerOnPlayheadRef: React.MutableRefObject<boolean>
  getMinZoomRef: React.MutableRefObject<() => number>
  gapGenerateModeRef: React.MutableRefObject<'text-to-video' | 'image-to-video' | 'text-to-image' | null>
  clearSelectedGapRef: React.MutableRefObject<() => void>
  closeSelectedGapRef: React.MutableRefObject<() => void>
  fitToViewRef: React.MutableRefObject<() => void>
  toggleFullscreenRef: React.MutableRefObject<() => void>
  insertEditRef: React.MutableRefObject<() => void>
  overwriteEditRef: React.MutableRefObject<() => void>
  matchFrameRef: React.MutableRefObject<() => void>
  /** Story Town (Premiere parity): actions that live outside the editor store. Optional. */
  extraRef?: React.MutableRefObject<{
    importMedia?: () => void
    exportMedia?: () => void
    toggleTimeline?: () => void
    toggleProgramMonitor?: () => void
    trackHeights?: (which: 'video' | 'audio' | 'all', delta: number | 'max' | 'min') => void
  }>
}

interface KeyboardContext {
  deleteAssetActionRef: React.MutableRefObject<() => void>
}

export interface UseEditorKeyboardParams {
  refs: KeyboardRefs
  context: KeyboardContext
}

function lockedTrackSet(state: EditorState): Set<number> {
  const out = new Set<number>()
  selectTracks(state).forEach((t, i) => { if (t.locked) out.add(i) })
  return out
}

export function useEditorKeyboard(params: UseEditorKeyboardParams) {
  const { refs, context } = params
  const actions = useEditorActions()
  const kHeldRef = useRef(false)
  const contextRef = useRef(context)
  const actionsRef = useRef(actions)
  const commandRef = useRef<((action: ActionId) => void) | null>(null)
  contextRef.current = context
  actionsRef.current = actions

  useEffect(() => {
    /* ONE action, TWO doors (muybridge-menus-one-action, owner 2026-11-29): the key press AND the top menu item run
       THIS body. `e` = the key press; null = the menu (no Alt; Undo with a newer canvas step goes through the app's
       one undo order instead of waiting for the canvas key listener). */
    const run = (action: ActionId, e: KeyboardEvent | null) => {
      const context = contextRef.current
      const state = refs.getState()
      const commandContext = selectKeyboardCommandContext(state)
      const sel = commandContext.selectedClipIds
      const td = commandContext.totalDuration
      const focusArea = selectActiveFocusArea(state)
      const editorActions = actionsRef.current

      switch (action) {
        // Tools
        case 'tool.select':       editorActions.setActiveTool('select'); break
        case 'tool.blade':        editorActions.setActiveTool('blade'); break
        case 'tool.ripple':       editorActions.setActiveTool('ripple'); editorActions.setLastTrimTool('ripple'); break
        case 'tool.roll':         editorActions.setActiveTool('roll'); editorActions.setLastTrimTool('roll'); break
        case 'tool.slide':        editorActions.setActiveTool('slide'); editorActions.setLastTrimTool('slide'); break
        case 'tool.slip':         editorActions.setActiveTool('slip'); editorActions.setLastTrimTool('slip'); break
        case 'tool.trackForward': editorActions.setActiveTool('trackForward'); break

        // Transport — panel-aware
        case 'transport.playPause':
          if (focusArea === 'source') {
            editorActions.pause()
            editorActions.stopShuttle()
            refs.sourceDispatchRef.current('transport.playPause')
          } else {
            refs.sourcePauseRef.current()
            const wasPlaying = state.session.transport.isPlaying
            const hadShuttle = state.session.transport.shuttleSpeed !== 0
            editorActions.stopShuttle()
            if (wasPlaying || hadShuttle) editorActions.pause()
            else editorActions.play()
          }
          break

        case 'transport.shuttleReverse':
          if (focusArea === 'source') {
            refs.sourceDispatchRef.current('transport.shuttleReverse')
          } else {
            refs.sourcePauseRef.current()
            if (kHeldRef.current) {
              editorActions.pause()
              editorActions.stopShuttle()
              editorActions.stepCurrentTime(-FRAME_DURATION)
            } else {
              const currentSpeed = selectShuttleSpeed(state)
              const nextSpeed = currentSpeed > 0
                ? -1
                : REVERSE_SPEEDS[Math.max(0, Math.min(REVERSE_SPEEDS.length - 1, REVERSE_SPEEDS.indexOf(currentSpeed) + 1 || 0))]
              editorActions.setShuttleSpeed(nextSpeed)
              editorActions.play()
            }
          }
          break

        case 'transport.shuttleStop':
          if (focusArea === 'source') {
            refs.sourceDispatchRef.current('transport.shuttleStop')
          } else {
            kHeldRef.current = true
            editorActions.pause()
            editorActions.stopShuttle()
          }
          break

        case 'transport.shuttleForward':
          if (focusArea === 'source') {
            refs.sourceDispatchRef.current(kHeldRef.current ? 'transport.stepForward' : 'transport.shuttleForward')
          } else {
            refs.sourcePauseRef.current()
            if (kHeldRef.current) {
              editorActions.pause()
              editorActions.stopShuttle()
              editorActions.stepCurrentTime(FRAME_DURATION)
            } else {
              const currentSpeed = selectShuttleSpeed(state)
              const nextSpeed = currentSpeed < 0
                ? 1
                : FORWARD_SPEEDS[Math.max(0, Math.min(FORWARD_SPEEDS.length - 1, FORWARD_SPEEDS.indexOf(currentSpeed) + 1 || 0))]
              editorActions.setShuttleSpeed(nextSpeed)
              editorActions.play()
            }
          }
          break

        case 'transport.stepBackward':
          if (focusArea === 'source') {
            refs.sourceDispatchRef.current('transport.stepBackward')
          } else {
            editorActions.stepCurrentTime(-FRAME_DURATION)
          }
          break

        case 'transport.stepForward':
          if (focusArea === 'source') {
            refs.sourceDispatchRef.current('transport.stepForward')
          } else {
            const nextTime = Math.min(commandContext.totalDuration, commandContext.currentTime + FRAME_DURATION)
            editorActions.setCurrentTime(nextTime)
          }
          break

        case 'transport.jumpBackward':
          if (focusArea === 'source') {
            refs.sourceDispatchRef.current('transport.jumpBackward')
          } else {
            editorActions.stepCurrentTime(-1)
          }
          break

        case 'transport.jumpForward':
          if (focusArea === 'source') {
            refs.sourceDispatchRef.current('transport.jumpForward')
          } else {
            const nextTime = Math.min(commandContext.totalDuration, commandContext.currentTime + 1)
            editorActions.setCurrentTime(nextTime)
          }
          break

        case 'transport.goToStart':
          editorActions.pause()
          editorActions.stopShuttle()
          editorActions.setCurrentTime(0)
          break
        case 'transport.goToEnd':
          editorActions.pause()
          editorActions.stopShuttle()
          editorActions.setCurrentTime(td)
          break
        case 'transport.goToIn': {
          const { inPoint, clips } = commandContext
          const target = inPoint ?? (clips.length > 0 ? Math.min(...clips.map(c => c.startTime)) : 0)
          editorActions.pause()
          editorActions.stopShuttle()
          editorActions.setCurrentTime(target)
          break
        }
        case 'transport.goToOut': {
          const { outPoint, clips: clipsOut, totalDuration: tdOut } = commandContext
          const target = outPoint ?? (clipsOut.length > 0 ? Math.max(...clipsOut.map(c => c.startTime + c.duration)) : tdOut)
          editorActions.pause()
          editorActions.stopShuttle()
          editorActions.setCurrentTime(target)
          break
        }

        // Editing
        case 'edit.undo':
          // ONE action, TWO doors (AD-DOOR-2): the body lives in ./timeline-undo (the AD's undoEdit calls it too).
          // One press = one undo: a door that already answered this press (the canvas listener) wins.
          if (e) {
            if (!undoKeyAnswered(e) && undoTimelineEdit(refs.getState, editorActions) === 'undone') answerUndoKey(e)
          } else if (undoTimelineEdit(refs.getState, editorActions) === 'canvas-newer') {
            // the menu: no canvas key listener answers a click — the app's one undo order takes the newest step
            const r = undoNewest()
            if (!r.ok) useToastStore.getState().showToast(r.message, 'error')
          }
          break
        case 'edit.redo':    editorActions.redo(); break
        case 'edit.cut':     editorActions.cutSelection(); break
        case 'edit.copy':    editorActions.copySelection(); break
        case 'edit.paste':   editorActions.pasteSelection(); break
        case 'edit.selectAll':
          // Ctrl+A takes clips AND shot boxes: the boxes are segments, not clips, so the
          // editor's own select-all can never see them (t_134bc6b6).
          editorActions.selectAllClips()
          selectSegments(segmentBoxIds())
          break
        case 'edit.deselect':
          if (refs.gapGenerateModeRef.current) {
            refs.clearSelectedGapRef.current()
          } else {
            editorActions.clearClipSelection()
            // Esc clears the BOX selection too — a lasso/box selection must not outlive it.
            // (The drag-box itself is cancelled inside useTimelineDrag; this is the deselect.)
            selectSegments([])
          }
          break
        case 'edit.delete': {
          // Premiere rule (owner): LINKED → deleting either the sound piece or its shot takes both
          // (undo brings both back). UN-linked → only what is selected. Alt = only the selection.
          const boxIds = segmentSelectedIds()
          deleteTimelineItems(refs.getState, editorActions, { clipIds: sel, shotIds: boxIds, keepLinks: !!e?.altKey })
          if (sel.size === 0 && boxIds.length === 0) {
            if (selectSelectedGap(state)) {
              refs.closeSelectedGapRef.current()
            } else if (selectSelectedSubtitleId(state)) {
              editorActions.deleteSubtitle(selectSelectedSubtitleId(state)!)
            } else {
              context.deleteAssetActionRef.current()
            }
          }
          break
        }
        case 'edit.insertEdit':    refs.insertEditRef.current(); break
        case 'edit.overwriteEdit': refs.overwriteEditRef.current(); break
        case 'edit.matchFrame':    refs.matchFrameRef.current(); break

        // Marking — panel-aware
        case 'mark.setIn':
          if (focusArea === 'source') {
            refs.sourceDispatchRef.current('mark.setIn')
          } else {
            const ct = commandContext.currentTime
            const currentIn = selectActiveTimelineInPoint(state)
            editorActions.setTimelineInPoint(currentIn !== null && Math.abs(currentIn - ct) < 0.01 ? null : ct)
          }
          break
        case 'mark.setOut':
          if (focusArea === 'source') {
            refs.sourceDispatchRef.current('mark.setOut')
          } else {
            const ct = commandContext.currentTime
            const currentOut = selectActiveTimelineOutPoint(state)
            editorActions.setTimelineOutPoint(currentOut !== null && Math.abs(currentOut - ct) < 0.01 ? null : ct)
          }
          break
        case 'mark.clearIn':
          if (focusArea === 'source') {
            refs.sourceDispatchRef.current('mark.clearIn')
          } else {
            editorActions.clearTimelineInPoint()
          }
          break
        case 'mark.clearOut':
          if (focusArea === 'source') {
            refs.sourceDispatchRef.current('mark.clearOut')
          } else {
            editorActions.clearTimelineOutPoint()
          }
          break
        case 'mark.clearInOut':
          if (focusArea === 'source') {
            refs.sourceDispatchRef.current('mark.clearInOut')
          } else {
            editorActions.clearTimelineMarks()
          }
          break

        // Timeline
        case 'timeline.zoomIn':
          refs.centerOnPlayheadRef.current = true
          editorActions.setZoom(Math.min(4, +(state.session.tools.zoom + 0.25).toFixed(2)))
          break
        case 'timeline.zoomOut':
          refs.centerOnPlayheadRef.current = true
          editorActions.setZoom(Math.max(refs.getMinZoomRef.current(), +(state.session.tools.zoom - 0.25).toFixed(2)))
          break
        case 'timeline.fitToView':
          refs.fitToViewRef.current()
          break
        case 'timeline.toggleSnap':
          editorActions.toggleSnap()
          break
        case 'nav.prevEdit':
          editorActions.pause()
          editorActions.goToPrevEdit(state.session.transport.isPlaying ? refs.playbackTimeRef.current : state.session.transport.currentTime)
          break
        case 'nav.nextEdit':
          editorActions.pause()
          editorActions.goToNextEdit(state.session.transport.isPlaying ? refs.playbackTimeRef.current : state.session.transport.currentTime)
          break
        case 'view.fullscreen':
          refs.toggleFullscreenRef.current()
          break

        // ── Story Town: Premiere Pro parity ──
        case 'transport.stepBackward5':
          if (focusArea === 'source') { refs.sourceDispatchRef.current('transport.jumpBackward'); break }
          editorActions.stepCurrentTime(-5 * FRAME_DURATION)
          break
        case 'transport.stepForward5':
          if (focusArea === 'source') { refs.sourceDispatchRef.current('transport.jumpForward'); break }
          editorActions.setCurrentTime(Math.min(td, commandContext.currentTime + 5 * FRAME_DURATION))
          break
        case 'transport.playInToOut':
          editorActions.togglePlayInOut()
          break
        case 'edit.rippleDelete':
          // ONE action, TWO doors (AD-DOOR-2): ./timeline-delete rippleDeleteTimelineItems (the AD's rippleDelete calls it too).
          if (sel.size === 0) break
          rippleDeleteTimelineItems(refs.getState, editorActions, sel)
          break
        case 'edit.duplicate':
          if (sel.size > 0) editorActions.duplicateClips([...sel])
          break
        case 'edit.addEdit':
        case 'edit.addEditAllTracks': {
          // the LIVE playhead while playing (the store time is frozen during playback)
          const at = state.session.transport.isPlaying ? refs.playbackTimeRef.current : commandContext.currentTime
          const ids = clipsToCut(selectClips(state), sel, at, action === 'edit.addEditAllTracks', lockedTrackSet(state))
          if (ids.length) editorActions.splitClipsAtTime(ids, at)
          break
        }
        case 'edit.applyTransition': {
          const pair = dissolvePair(selectClips(state), sel, commandContext.currentTime)
          if (pair) editorActions.addCrossDissolve(pair[0], pair[1])
          break
        }
        case 'edit.nudgeLeft':
        case 'edit.nudgeRight':
        case 'edit.nudgeLeft5':
        case 'edit.nudgeRight5': {
          if (sel.size === 0) break
          const frames = action.endsWith('5') ? 5 : 1
          const dir = action.startsWith('edit.nudgeLeft') ? -1 : 1
          editorActions.setTimelineClips(nudgeClips(selectClips(state), sel, dir * frames * FRAME_DURATION, lockedTrackSet(state)))
          break
        }
        case 'edit.slipLeft':
        case 'edit.slipRight': {
          if (sel.size === 0) break
          const delta = (action === 'edit.slipLeft' ? -1 : 1) * FRAME_DURATION
          editorActions.setTimelineClips(selectClips(state).map(c => (sel.has(c.id) ? slipClipBy(c, delta, clipFileSeconds(selectAssets(state), c)) : c)))
          break
        }
        case 'mark.clip':
        case 'mark.selection': {
          const range = markRange(selectClips(state), sel, commandContext.currentTime, action === 'mark.clip' ? 'clip' : 'selection')
          if (!range) break
          editorActions.clearTimelineMarks()
          editorActions.setTimelineOutPoint(range[1])
          editorActions.setTimelineInPoint(range[0])
          break
        }
        case 'timeline.videoTracksTaller':  refs.extraRef?.current.trackHeights?.('video', +12); break
        case 'timeline.videoTracksShorter': refs.extraRef?.current.trackHeights?.('video', -12); break
        case 'timeline.audioTracksTaller':  refs.extraRef?.current.trackHeights?.('audio', +12); break
        case 'timeline.audioTracksShorter': refs.extraRef?.current.trackHeights?.('audio', -12); break
        case 'timeline.expandAllTracks':    refs.extraRef?.current.trackHeights?.('all', 'max'); break
        case 'timeline.minimizeAllTracks':  refs.extraRef?.current.trackHeights?.('all', 'min'); break
        case 'file.import':                 refs.extraRef?.current.importMedia?.(); break
        case 'file.export':                 refs.extraRef?.current.exportMedia?.(); break
        case 'view.toggleTimeline':         refs.extraRef?.current.toggleTimeline?.(); break
        case 'view.toggleProgramMonitor':   refs.extraRef?.current.toggleProgramMonitor?.(); break
      }
    }
    commandRef.current = (action) => run(action, null)

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (refs.isKbEditorOpenRef.current) return
      const action: ActionId | null = resolveAction(refs.kbLayoutRef.current, e)
      if (!action) return
      e.preventDefault()
      run(action, e)
    }

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k') {
        kHeldRef.current = false
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp)
      commandRef.current = null
    }
  }, []) // stable - uses refs for latest state

  // The menu's door into `run` (stable for the hook's life).
  return useCallback((action: ActionId) => { commandRef.current?.(action) }, [])
}

/** What a top-menu item calls to do EXACTLY what its key does (useBuildMenuDefinitions `runKey`). */
export type RunEditorKey = (action: ActionId) => void
