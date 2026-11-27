import { useState, useRef, useEffect, useCallback } from 'react'
import type { Asset, TimelineClip, Track } from '../../types/project-model'
import {
  resolveOverlaps,
  commitClipMove,
  migrateClip,
  computeGroupTrim,
  groupTrimBlocker,
  resolveTrimSelection,
  resolveMoveSelection,
  buildTrimGroup,
  type ToolType,
  type TrimGroupMember,
} from './video-editor-utils'
import { clipFileSeconds } from './editor-selectors'
import { isLengthLockedClip, trimLeftEdgeTo, linkedTrimBlockWords } from './clip-length'
import { bell } from '@/stores/error-log-store'
import { waveformLayerLeftPx } from '../../components/audio-waveform-geometry'
import { selectSegments, segmentSelectedIds, lockedSegmentTrackIds, segmentBoxes, linkedShotsOfClip, shiftLinkedShots } from './segment-selection-bridge'

interface DragPreviewPosition {
  startTime: number
  trackIndex: number
}

/** Geometry a trim preview writes to one clip element (DOM-only, never the store). */
interface ResizePreviewStyle {
  leftPx: number
  widthPx: number
  /**
   * Source-time waveform layer offset for this clip (task t_1f5d5511). The waveform is
   * pinned to source time: its CSS `left` is `−trimStart / speed × pixelsPerSecond`, so a
   * LEFT-edge trim must move it by the same delta as the clip box or the visible sound
   * would slide out from under the mouse. Undefined = leave the layer where it is.
   */
  waveformLeftPx?: number
}

/** Cached pre-gesture inline styles of a clip element, so a cancelled trim can restore them. */
interface ResizePreviewNode {
  el: HTMLElement
  left: string
  width: string
  transition: string
  /** The clip's source-time waveform layer (if any) — see ResizePreviewStyle.waveformLeftPx. */
  waveformEl?: HTMLElement | null
  waveformLeft?: string
}

interface DragPreviewNode {
  el: HTMLElement
  transform: string
  zIndex: string
  willChange: string
}

export interface DraggingClipState {
  clipId: string
  startX: number
  startY: number
  originalStartTime: number
  originalTrackIndex: number
  originalPositions: Record<string, { startTime: number; trackIndex: number }>
  isDuplicate?: boolean
  altHeld?: boolean
}

export interface ResizingClipState {
  clipId: string
  edge: 'left' | 'right'
  startX: number
  originalStartTime: number
  originalDuration: number
  originalTrimStart: number
  originalTrimEnd: number
  tool: ToolType
  adjacentClipId?: string
  adjacentOrigDuration?: number
  adjacentOrigTrimStart?: number
  adjacentOrigTrimEnd?: number
  adjacentOrigStartTime?: number
  /**
   * Snapshot of every clip this trim should move, captured at mousedown from the
   * effective selection (mirrors DraggingClipState.originalPositions). When this
   * holds more than the grabbed clip, the whole group trims by the same delta
   * (Premiere behavior) — F17. Empty/undefined for legacy single-clip path.
   */
  group?: TrimGroupMember[]
  /** A linked partner froze this gesture at zero movement and the Bell already said why (once per gesture). */
  blockSaid?: boolean
  /**
   * Pending store changes for the in-flight trim (task t_05293f67). While the mouse
   * moves, the geometry goes to the DOM (writeResizePreviewDom) and the intent lands
   * here instead of setClips — so nothing subscribed to `clips` re-renders per frame.
   * handleMouseUp applies this map in ONE setClips inside the open history gesture.
   * `linked: true` marks a member that follows the primary clip's delta.
   */
  preview?: Record<string, PreviewClipPatch>
}

/** One clip's pending change at the end of a trim gesture (applied once on mouseup). */
interface PreviewClipPatch {
  startTime?: number
  duration?: number
  trimStart?: number
  linked?: boolean
}

export interface SlipSlideClipState {
  clipId: string
  tool: 'slip' | 'slide'
  startX: number
  originalTrimStart: number
  originalTrimEnd: number
  originalStartTime: number
  originalDuration: number
  prevClipId?: string
  prevOrigDuration?: number
  nextClipId?: string
  nextOrigStartTime?: number
  nextOrigDuration?: number
  nextOrigTrimStart?: number
}

interface UseTimelineDragParams {
  activeTool: ToolType
  setActiveTool: (tool: ToolType) => void
  lastTrimTool: ToolType
  setLastTrimTool: (tool: ToolType) => void
  pixelsPerSecond: number
  totalDuration: number
  clips: TimelineClip[]
  setClips: React.Dispatch<React.SetStateAction<TimelineClip[]>>
  tracks: Track[]
  selectedClipIds: Set<string>
  setSelectedClipIds: React.Dispatch<React.SetStateAction<Set<string>>>
  currentTime: number
  setCurrentTime: (time: number) => void
  setIsPlaying: (playing: boolean) => void
  snapEnabled: boolean
  resolveClipPath: (clip: TimelineClip | null) => string
  getMaxClipDuration: (clip: TimelineClip) => number
  addClipToTimeline: (asset: Asset, trackIndex: number, startTime?: number) => void
  assets: Asset[]
  timelines: any[]
  activeTimeline: any
  currentProjectId: string | null
  timelineRef: React.RefObject<HTMLDivElement | null>
  trackContainerRef: React.RefObject<HTMLDivElement | null>
  orderedTracks: { track: Track; realIndex: number; displayRow: number }[]
  getTrackHeight: (trackIndex: number) => number
  trackTopPx: (realTrackIndex: number, padding?: number) => number
  cutPoints: any[]
  splitClipAtPlayhead: (clipId: string, atTime?: number, batchClipIds?: string[]) => void
  setSelectedSubtitleId: (id: string | null) => void
  setSelectedGap: (gap: any) => void
  audioTrackHeight: number
  videoTrackHeight: number
  subtitleTrackHeight: number
  /**
   * Undo batching: open ONE history step for the whole gesture.
   * `beginHistoryGesture()` at mousedown of any drag/resize/trim/roll/slip/slide/lasso-move,
   * `endHistoryGesture()` at mouseup (and on unmount / Esc cancel). While a gesture is open the
   * store pushes NO undo steps, so 20 mousemoves = ONE Ctrl+Z, not 20.
   */
  beginHistoryGesture: () => void
  endHistoryGesture: () => void
}

export function useTimelineDrag(params: UseTimelineDragParams) {
  const {
    activeTool,
    pixelsPerSecond, totalDuration,
    clips, setClips, tracks,
    selectedClipIds, setSelectedClipIds,
    currentTime, setCurrentTime, setIsPlaying,
    snapEnabled, getMaxClipDuration, addClipToTimeline,
    assets, timelines, activeTimeline,
    timelineRef, trackContainerRef,
    orderedTracks, getTrackHeight, trackTopPx,
    splitClipAtPlayhead, setSelectedSubtitleId, setSelectedGap,
    audioTrackHeight, videoTrackHeight, subtitleTrackHeight,
    beginHistoryGesture, endHistoryGesture,
  } = params

  const [draggingClip, setDraggingClip] = useState<DraggingClipState | null>(null)
  const [resizingClip, setResizingClip] = useState<ResizingClipState | null>(null)
  const [slipSlideClip, setSlipSlideClip] = useState<SlipSlideClipState | null>(null)
  const [lassoRect, setLassoRect] = useState<{ startX: number; startY: number; currentX: number; currentY: number } | null>(null)
  const lassoOriginRef = useRef<{ scrollLeft: number; containerLeft: number; containerTop: number } | null>(null)
  /**
   * handleMouseUp writes selection state, so handleMouseMove (declared above it) cannot close
   * over it without a TDZ crash. The ref breaks that cycle and lets a lost mouseup be finished
   * from a mousemove whose button is already up (the "lasso never sticks" guard).
   */
  const handleMouseUpRef = useRef<(e?: MouseEvent | Event) => void>(() => {})
  const dragPreviewRef = useRef<Record<string, DragPreviewPosition> | null>(null)
  const dragPreviewNodesRef = useRef<Map<string, DragPreviewNode>>(new Map())
  const dragPreviewRafRef = useRef<number | null>(null)

  // Resize/trim DOM preview (task t_05293f67). Same idea as the move preview, but the
  // geometry is left/width instead of a transform, so it needs its own refs.
  const resizePreviewRef = useRef<Record<string, ResizePreviewStyle> | null>(null)
  const resizePreviewNodesRef = useRef<Map<string, ResizePreviewNode>>(new Map())
  const resizePreviewRafRef = useRef<number | null>(null)

  /** Restore every clip element touched by a trim preview to its pre-gesture inline styles. */
  const clearResizePreviewDom = useCallback(() => {
    if (resizePreviewRafRef.current !== null) {
      cancelAnimationFrame(resizePreviewRafRef.current)
      resizePreviewRafRef.current = null
    }
    for (const node of resizePreviewNodesRef.current.values()) {
      node.el.style.left = node.left
      node.el.style.width = node.width
      node.el.style.transition = node.transition
      // The source-time waveform layer is a child we moved; put it back too.
      if (node.waveformEl && node.waveformEl.isConnected) {
        node.waveformEl.style.left = node.waveformLeft ?? ''
      }
    }
    resizePreviewNodesRef.current.clear()
    resizePreviewRef.current = null
  }, [])

  /**
   * Write the pending resize preview styles in ONE rAF. Never touches the store, so
   * nothing subscribed to clips re-renders while the mouse moves.
   */
  const writeResizePreviewDom = useCallback((preview: Record<string, ResizePreviewStyle>) => {
    resizePreviewRef.current = preview
    if (resizePreviewRafRef.current !== null) return
    resizePreviewRafRef.current = requestAnimationFrame(() => {
      resizePreviewRafRef.current = null
      const container = trackContainerRef.current
      const pending = resizePreviewRef.current
      if (!container || !pending) return
      for (const [clipId, style] of Object.entries(pending)) {
        let node = resizePreviewNodesRef.current.get(clipId)
        if (!node || !node.el.isConnected) {
          // Overwrite the current inline value so redos survive (the value we read
          // on the first frame still reflects the pre-gesture style).
          const el = container.querySelector<HTMLElement>(`[data-clip-id="${clipId}"]`)
          if (!el) continue
          const waveformEl = el.querySelector<HTMLElement>('[data-waveform-layer="source"]')
          node = {
            el,
            left: el.style.left,
            width: el.style.width,
            transition: el.style.transition,
            waveformEl,
            waveformLeft: waveformEl?.style.left,
          }
          resizePreviewNodesRef.current.set(clipId, node)
        }
        // transition-all on the clip element would animate every frame of the drag —
        // kill it for the duration of the gesture (restored by clearResizePreviewDom).
        node.el.style.transition = 'none'
        node.el.style.left = `${style.leftPx}px`
        node.el.style.width = `${style.widthPx}px`
        // Left-edge trim: move the source-time waveform layer by the same delta, in THIS
        // frame, so the sound stays under the mouse (right-edge/roll leave it alone).
        if (style.waveformLeftPx !== undefined && node.waveformEl && node.waveformEl.isConnected) {
          node.waveformEl.style.left = `${style.waveformLeftPx}px`
        }
      }
    })
  }, [])

  const clearDragPreviewDom = useCallback(() => {
    if (dragPreviewRafRef.current !== null) {
      cancelAnimationFrame(dragPreviewRafRef.current)
      dragPreviewRafRef.current = null
    }
    for (const node of dragPreviewNodesRef.current.values()) {
      node.el.style.transform = node.transform
      node.el.style.zIndex = node.zIndex
      node.el.style.willChange = node.willChange
    }
    dragPreviewNodesRef.current.clear()
    dragPreviewRef.current = null
  }, [])

  // --- Ruler scrub: click + drag to scrub playhead ---
  

  const isScrubbing = useRef(false)
  const scrubFromEvent = useCallback((clientX: number) => {
    if (!timelineRef.current) return
    const rect = timelineRef.current.getBoundingClientRect()
    // getBoundingClientRect already accounts for the parent's scroll offset,
    // so clientX - rect.left gives the correct position within the timeline.
    const x = clientX - rect.left
    const time = x / pixelsPerSecond
    setCurrentTime(Math.max(0, Math.min(time, totalDuration)))
  }, [pixelsPerSecond, totalDuration])
  
  const handleRulerMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return // only left button
    e.preventDefault() // prevent text selection
    isScrubbing.current = true
    setIsPlaying(false) // pause playback while scrubbing
    scrubFromEvent(e.clientX)
    
    const onMove = (ev: MouseEvent) => {
      if (!isScrubbing.current) return
      ev.preventDefault()
      scrubFromEvent(ev.clientX)
    }
    const onUp = () => {
      isScrubbing.current = false
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [activeTool, scrubFromEvent])
  
  
  
  // Helper: expand a set of clip IDs to include their linked counterparts (audio ↔ video)
  // Uses transitive expansion so all members of a linked group are found,
  // e.g. clicking A2 → finds Video → finds A1, selecting all three.
  const expandWithLinkedClips = useCallback((ids: Set<string>): Set<string> => {
    const expanded = new Set(ids)
    const queue = [...ids]
    while (queue.length > 0) {
      const id = queue.pop()!
      const c = clips.find(cl => cl.id === id)
      if (c?.linkedClipIds) {
        for (const lid of c.linkedClipIds) {
          if (!expanded.has(lid) && clips.some(cl => cl.id === lid)) {
            expanded.add(lid)
            queue.push(lid)
          }
        }
      }
    }
    return expanded
  }, [clips])
  
  const handleClipMouseDown = (e: React.MouseEvent, clip: TimelineClip) => {
    e.stopPropagation()
    
    // Prevent all interactions on locked tracks (except selection)
    const clipTrack = tracks[clip.trackIndex]
    if (clipTrack?.locked) {
      // Still allow selecting the clip visually
      setSelectedClipIds(expandWithLinkedClips(new Set([clip.id])))
      return
    }
    
    if (activeTool === 'blade') {
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
      const clickX = e.clientX - rect.left
      const clickTime = clip.startTime + (clickX / rect.width) * clip.duration
      
      setCurrentTime(clickTime)
      
      if (e.shiftKey) {
        // Shift+blade: cut ALL clips at this time across all unlocked tracks
        const clipIds = clips
          .filter(c =>
            clickTime > c.startTime + 0.1 &&
            clickTime < c.startTime + c.duration - 0.1 &&
            !tracks[c.trackIndex]?.locked
          )
          .map(c => c.id)
        if (clipIds.length > 0) {
          splitClipAtPlayhead(clipIds[0], clickTime, clipIds)
        }
      } else {
        // Normal blade: cut only the clicked clip
        splitClipAtPlayhead(clip.id, clickTime)
      }
      return
    }
    
    // --- Slip tool: shift source content within clip ---
    if (activeTool === 'slip') {
      setSelectedClipIds(expandWithLinkedClips(new Set([clip.id])))
      beginHistoryGesture()
      setSlipSlideClip({
        clipId: clip.id,
        tool: 'slip',
        startX: e.clientX,
        originalTrimStart: clip.trimStart,
        originalTrimEnd: clip.trimEnd,
        originalStartTime: clip.startTime,
        originalDuration: clip.duration,
      })
      return
    }
    
    // --- Slide tool: move clip, adjust neighbors ---
    if (activeTool === 'slide') {
      setSelectedClipIds(expandWithLinkedClips(new Set([clip.id])))
      
      // Find the previous and next clips on the same track
      const sameTrack = clips
        .filter(c => c.trackIndex === clip.trackIndex && c.id !== clip.id)
        .sort((a, b) => a.startTime - b.startTime)
      const prevClip = sameTrack.filter(c => c.startTime + c.duration <= clip.startTime + 0.05).pop()
      const nextClip = sameTrack.find(c => c.startTime >= clip.startTime + clip.duration - 0.05)
      
      beginHistoryGesture()
      setSlipSlideClip({
        clipId: clip.id,
        tool: 'slide',
        startX: e.clientX,
        originalTrimStart: clip.trimStart,
        originalTrimEnd: clip.trimEnd,
        originalStartTime: clip.startTime,
        originalDuration: clip.duration,
        prevClipId: prevClip?.id,
        prevOrigDuration: prevClip?.duration,
        nextClipId: nextClip?.id,
        nextOrigStartTime: nextClip?.startTime,
        nextOrigDuration: nextClip?.duration,
        nextOrigTrimStart: nextClip?.trimStart,
      })
      return
    }
    
    // --- Track Select Forward: select this clip + all clips to the right ---
    if (activeTool === 'trackForward') {
      const forwardClips = clips.filter(c => {
        if (e.shiftKey) {
          // Shift held: select forward on SAME track only
          return c.trackIndex === clip.trackIndex && c.startTime >= clip.startTime
        } else {
          // Default: select forward on ALL tracks (like Premiere)
          return c.startTime >= clip.startTime
        }
      })
      const forwardIds = expandWithLinkedClips(new Set(forwardClips.map(c => c.id)))
      setSelectedClipIds(forwardIds)
      setSelectedSubtitleId(null)
      setSelectedGap(null)
      
      // Start drag so the user can slide the whole forward selection
      beginHistoryGesture()
      const originalPositions: Record<string, { startTime: number; trackIndex: number }> = {}
      clips.filter(c => forwardIds.has(c.id)).forEach(c => {
        originalPositions[c.id] = { startTime: c.startTime, trackIndex: c.trackIndex }
      })
      setDraggingClip({
        clipId: clip.id,
        startX: e.clientX,
        startY: e.clientY,
        originalStartTime: clip.startTime,
        originalTrackIndex: clip.trackIndex,
        originalPositions,
      })
      return
    }
    
    if (activeTool === 'select' || activeTool === 'ripple' || activeTool === 'roll') {
      // --- Effective selection (F18) ---------------------------------------
      // A plain (no-modifier) mousedown on a clip that is ALREADY part of a
      // multi-selection must keep the whole selection so the drag moves every
      // member (Premiere semantics). Previously this branch unconditionally
      // rebuilt the selection from the grabbed clip alone, so grabbing an
      // existing selection collapsed it and only one clip (+ its links) moved.
      //
      // The preserve rule is scoped to the select tool: ripple/roll are
      // inherently single-clip operations, so they keep the old collapse
      // behavior. Shift toggles, Alt isolates (both unchanged here).
      //
      // The decision lives in the pure, unit-tested helper `resolveMoveSelection`
      // (see video-editor-utils.ts) so the mousedown wiring is testable without
      // a DOM — mirroring the F17 trim path's `resolveTrimSelection`.
      const linkExpand = expandWithLinkedClips(new Set([clip.id]))
      const effectiveSelection = resolveMoveSelection({
        clips,
        selectedClipIds,
        clipId: clip.id,
        linkExpand,
        preserveSelect: activeTool === 'select',
        shiftKey: e.shiftKey,
        altKey: e.altKey,
      })
      setSelectedClipIds(effectiveSelection)
      
      // Only drag clips that are in the effective (visual) selection.
      // This allows moving just the video or audio part of a linked clip
      // when only that part is selected (e.g. via Alt+lasso). Links are preserved.
      const originalPositions: Record<string, { startTime: number; trackIndex: number }> = {}
      for (const c of clips) {
        if (effectiveSelection.has(c.id)) {
          originalPositions[c.id] = { startTime: c.startTime, trackIndex: c.trackIndex }
        }
      }
      // Always ensure the clicked clip is in the group
      if (!originalPositions[clip.id]) {
        originalPositions[clip.id] = { startTime: clip.startTime, trackIndex: clip.trackIndex }
      }
      
      // Set up dragging. Alt+drag duplication is deferred to first mouseMove
      // so that Alt+click (no drag) only changes selection without creating duplicates.
      beginHistoryGesture()
      setDraggingClip({
        clipId: clip.id,
        startX: e.clientX,
        startY: e.clientY,
        originalStartTime: clip.startTime,
        originalTrackIndex: clip.trackIndex,
        originalPositions,
        altHeld: e.altKey || undefined,
      })
    }
  }
  
  const handleMouseMove = useCallback((e: MouseEvent) => {
    // Handle lasso dragging
    if (lassoRect) {
      // A lasso that ends outside the window (or over something that eats the mouseup) would
      // otherwise stay drawn on screen FOR EVER — Esc did not release it either. The button
      // being up while the pointer still moves is proof the gesture is over: finish it here.
      if (e.buttons === 0) { handleMouseUpRef.current(e); return }
      setLassoRect(prev => prev ? { ...prev, currentX: e.clientX, currentY: e.clientY } : null)
      return
    }
    
    if (draggingClip && e.buttons === 0) { handleMouseUpRef.current(e); return }
    if (!draggingClip || !trackContainerRef.current) return

    // Alt+drag: create duplicates on first significant movement (deferred from mouseDown)
    if (draggingClip.altHeld && !draggingClip.isDuplicate) {
      const dx = e.clientX - draggingClip.startX
      const dy = e.clientY - draggingClip.startY
      if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return

      const idMap = new Map<string, string>()
      const duplicateClips: TimelineClip[] = []
      for (const c of clips) {
        if (!draggingClip.originalPositions[c.id]) continue
        const newId = `clip-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
        idMap.set(c.id, newId)
        duplicateClips.push({ ...c, id: newId, isRegenerating: false })
      }
      setClips(prev => [...prev, ...duplicateClips])

      const dupOrigPositions: Record<string, { startTime: number; trackIndex: number }> = {}
      for (const [oldId, pos] of Object.entries(draggingClip.originalPositions)) {
        const newId = idMap.get(oldId)
        if (newId) dupOrigPositions[newId] = { ...pos }
      }
      const newPrimaryId = idMap.get(draggingClip.clipId) || draggingClip.clipId
      setSelectedClipIds(new Set(Object.keys(dupOrigPositions)))
      setDraggingClip({
        ...draggingClip,
        clipId: newPrimaryId,
        originalPositions: dupOrigPositions,
        isDuplicate: true,
        altHeld: false,
      })
      return
    }
    
    const primaryClip = clips.find(c => c.id === draggingClip.clipId)
    if (!primaryClip) return
    
    const deltaX = e.clientX - draggingClip.startX
    const deltaY = e.clientY - draggingClip.startY
    
    // Compute the primary clip's new position
    let newStartTime = draggingClip.originalStartTime + deltaX / pixelsPerSecond
    newStartTime = Math.max(0, newStartTime)
    
    // Snap the primary clip (skip other clips in the drag group for snapping)
    const origPositions = draggingClip.originalPositions
    if (snapEnabled) {
      const snapThreshold = 0.2
      for (const otherClip of clips) {
        if (origPositions[otherClip.id]) continue // skip clips in the drag group
        
        if (Math.abs(newStartTime - otherClip.startTime) < snapThreshold) {
          newStartTime = otherClip.startTime
        }
        const otherEnd = otherClip.startTime + otherClip.duration
        if (Math.abs(newStartTime - otherEnd) < snapThreshold) {
          newStartTime = otherEnd
        }
        const clipEnd = newStartTime + primaryClip.duration
        if (Math.abs(clipEnd - otherClip.startTime) < snapThreshold) {
          newStartTime = otherClip.startTime - primaryClip.duration
        }
      }
      if (Math.abs(newStartTime - currentTime) < snapThreshold) {
        newStartTime = currentTime
      }
      if (Math.abs(newStartTime + primaryClip.duration - currentTime) < snapThreshold) {
        newStartTime = currentTime - primaryClip.duration
      }
    }
    
    // Use average track height for drag delta computation
    const avgTrackH = orderedTracks.length > 0
      ? orderedTracks.reduce((s, e) => s + (e.track.type === 'subtitle' ? subtitleTrackHeight : e.track.kind === 'audio' ? audioTrackHeight : videoTrackHeight), 0) / orderedTracks.length
      : 56
    const rawDisplayDelta = Math.round(deltaY / avgTrackH)
    
    // Convert display-row delta to real-trackIndex delta for the primary clip.
    // orderedTracks maps displayRow → realIndex, so we find the primary clip's
    // current display row, offset it by the Y-delta, and look up the real index.
    const primaryRealIndex = draggingClip.originalTrackIndex
    // (primaryDisplayRow, targetDisplayRow, targetRealIndex used for debugging; trackIndexDelta removed — per-clip resolution below)
    
    
    // Compute raw deltas relative to primary clip's original position
    let timeDelta = newStartTime - draggingClip.originalStartTime
    
    // Clamp time delta so no clip goes before time 0
    for (const orig of Object.values(origPositions)) {
      if (orig.startTime + timeDelta < 0) {
        timeDelta = -orig.startTime
      }
    }
    
    // Premiere-style linked clip movement (mirrored around divider):
    //
    // Display layout (orderedTracks):
    //   row 0: V3  (top)       ← away from divider
    //   row 1: V2
    //   row 2: V1              ← nearest to divider
    //   --- divider ---
    //   row 3: A1              ← nearest to divider
    //   row 4: A2
    //   row 5: A3  (bottom)    ← away from divider
    //
    // The video and audio sections MIRROR around the divider. When you drag a
    // video clip "down" (toward divider), the linked audio should move "up"
    // (also toward divider). When you drag "up" (away from divider), audio
    // moves "down" (also away from divider). They move symmetrically relative
    // to the divider, not in the same screen direction.
    //
    // Implementation: the primary clip (being dragged) uses rawDisplayDelta.
    // Linked clips of the OPPOSITE kind get the delta INVERTED.
    // Each clip is independently clamped within its kind — if one hits its
    // boundary the other can still move.
    
    const primaryTrack = tracks[primaryRealIndex]
    const primaryKind = primaryTrack?.kind || 'video'
    
    // Build per-kind ordered lists (in display order)
    const videoDisplayRows = orderedTracks
      .filter(e => e.track.kind === 'video' && e.track.type !== 'subtitle')
      .map(e => ({ displayRow: e.displayRow, realIndex: e.realIndex }))
    const audioDisplayRows = orderedTracks
      .filter(e => e.track.kind === 'audio')
      .map(e => ({ displayRow: e.displayRow, realIndex: e.realIndex }))
    
    // Helper: resolve a clip's target track within its own kind
    const resolveTrackForClip = (origTrackIndex: number): number => {
      if (rawDisplayDelta === 0) return origTrackIndex
      
      const origTrack = tracks[origTrackIndex]
      const clipKind = origTrack?.kind || 'video'
      const kindRows = clipKind === 'audio' ? audioDisplayRows : videoDisplayRows
      
      // Find this clip's position within its kind's ordered list
      const posInKind = kindRows.findIndex(r => r.realIndex === origTrackIndex)
      if (posInKind === -1) return origTrackIndex
      
      // Primary kind follows the drag direction; opposite kind mirrors (inverted delta)
      const effectiveDelta = clipKind === primaryKind ? rawDisplayDelta : -rawDisplayDelta
      
      const newPosInKind = Math.max(0, Math.min(kindRows.length - 1, posInKind + effectiveDelta))
      const newTrackIndex = kindRows[newPosInKind].realIndex
      
      // Check if target track is locked
      if (tracks[newTrackIndex]?.locked) return origTrackIndex
      
      return newTrackIndex
    }
    
    const previewById: Record<string, DragPreviewPosition> = {}
    for (const [clipId, orig] of Object.entries(origPositions)) {
      previewById[clipId] = {
        startTime: orig.startTime + timeDelta,
        trackIndex: resolveTrackForClip(orig.trackIndex),
      }
    }
    dragPreviewRef.current = previewById

    if (dragPreviewRafRef.current === null) {
      dragPreviewRafRef.current = requestAnimationFrame(() => {
        dragPreviewRafRef.current = null
        if (!trackContainerRef.current) return
        const preview = dragPreviewRef.current
        if (!preview) return

        for (const [clipId, target] of Object.entries(preview)) {
          const original = origPositions[clipId]
          if (!original) continue

          let node = dragPreviewNodesRef.current.get(clipId)
          if (!node || !node.el.isConnected) {
            const el = trackContainerRef.current.querySelector(`[data-clip-id="${clipId}"]`) as HTMLElement | null
            if (!el) continue
            node = {
              el,
              transform: el.style.transform,
              zIndex: el.style.zIndex,
              willChange: el.style.willChange,
            }
            dragPreviewNodesRef.current.set(clipId, node)
          }

          const xPx = (target.startTime - original.startTime) * pixelsPerSecond
          const yPx = trackTopPx(target.trackIndex, 4) - trackTopPx(original.trackIndex, 4)
          node.el.style.transform = `translate3d(${xPx}px, ${yPx}px, 0)`
          node.el.style.zIndex = '40'
          node.el.style.willChange = 'transform'
          // LINKED SHOTS ride along (2026-10-21): their boxes and the wire slide with the piece.
          for (const shotId of linkedShotsOfClip(clipId) ?? []) {
            for (const sel of [`[data-segment-id="${shotId}"]`, `[data-wire-shot="${shotId}"]`]) {
              const el = trackContainerRef.current.querySelector(sel) as HTMLElement | null
              if (!el) continue
              const k = `shot:${sel}`
              if (!dragPreviewNodesRef.current.has(k)) {
                dragPreviewNodesRef.current.set(k, { el, transform: el.style.transform, zIndex: el.style.zIndex, willChange: el.style.willChange })
              }
              el.style.transform = `translate3d(${xPx}px, 0, 0)`
            }
          }
        }
      })
    }
  }, [draggingClip, clips, pixelsPerSecond, snapEnabled, tracks, currentTime, lassoRect, orderedTracks, trackContainerRef, trackTopPx])
  
  const handleMouseUp = useCallback((e?: MouseEvent | Event) => {
    // Finalize lasso selection
    if (lassoRect && trackContainerRef.current) {
      const origin = lassoOriginRef.current
      if (origin) {
        const container = trackContainerRef.current
        const scrollLeft = container.scrollLeft
        const scrollTop = container.scrollTop
        
        // Compute lasso rectangle in timeline-local coordinates
        const lx1 = Math.min(lassoRect.startX, lassoRect.currentX) - origin.containerLeft + scrollLeft
        const lx2 = Math.max(lassoRect.startX, lassoRect.currentX) - origin.containerLeft + scrollLeft
        const ly1 = Math.min(lassoRect.startY, lassoRect.currentY) - origin.containerTop + scrollTop
        const ly2 = Math.max(lassoRect.startY, lassoRect.currentY) - origin.containerTop + scrollTop
        
        // Convert to time/track
        const timeStart = lx1 / pixelsPerSecond
        const timeEnd = lx2 / pixelsPerSecond
        const newSelection = new Set<string>()
        for (const clip of clips) {
          const clipLeft = clip.startTime
          const clipRight = clip.startTime + clip.duration
          const th = getTrackHeight(clip.trackIndex)
          const clipTop = trackTopPx(clip.trackIndex) + 4
          const clipBottom = clipTop + (th - 8) // clip height = trackHeight - 8px padding
          
          // Check overlap between lasso rect and clip rect
          if (clipRight > timeStart && clipLeft < timeEnd && clipBottom > ly1 && clipTop < ly2) {
            newSelection.add(clip.id)
          }
        }
        // Alt/Option held: select only what's in the lasso (skip linked clips)
        const altHeld = e instanceof MouseEvent && e.altKey
        setSelectedClipIds(altHeld ? newSelection : expandWithLinkedClips(newSelection))
        // The SAME drag-box takes every shot BOX it touches (they are segments, not clips —
        // t_134bc6b6). Geometry comes from the box layer itself, so a box is only taken when
        // the rectangle visibly covers its row. Shift adds to the existing box selection.
        // Rows come from the SAME geometry the clips above use (trackTopPx/getTrackHeight by
        // the box's track id) — the DOM has no per-track row attribute to measure.
        const boxes = segmentBoxes()
        const touched = boxes.filter((b) => {
          const ti = tracks.findIndex((t) => t.id === b.trackId)
          if (ti < 0) return false
          const top = trackTopPx(ti) + 4
          const bottom = top + (getTrackHeight(ti) - 8)
          return b.end > timeStart && b.start < timeEnd && bottom > ly1 && top < ly2
        }).map((b) => b.id)
        const lockedRows = new Set(lockedSegmentTrackIds())
        const allowed = touched.filter((id) => {
          const b = boxes.find((x) => x.id === id)
          return b ? !lockedRows.has(b.trackId ?? '') : true
        })
        if (touched.length > 0 || !altHeld) {
          const keep = (e instanceof MouseEvent && e.shiftKey) ? segmentSelectedIds() : []
          selectSegments([...keep, ...allowed])
        }
      }
      setLassoRect(null)
      lassoOriginRef.current = null
    }
    
    // Commit drag result once (positions + overlap resolution) so history records one drag step.
    if (draggingClip) {
      const preview = dragPreviewRef.current
      const originalPositions = draggingClip.originalPositions
      const movedIds = new Set(Object.keys(originalPositions))
      setClips(prev => commitClipMove(prev, preview, movedIds))
      // LINKED SHOTS follow the sound piece they were made from (one move, by id).
      if (preview) shiftLinkedShots(movedIds, id => (preview[id]?.startTime ?? originalPositions[id].startTime) - originalPositions[id].startTime)
      clearDragPreviewDom()
    }
    if (resizingClip) {
      // The whole trim/roll/ripple preview was written to the DOM only (no store writes
      // during the drag). Apply it NOW — a single store write inside the open history
      // gesture, so 20 mousemoves still cost exactly ONE undo step.
      const preview = resizingClip.preview
      if (preview && Object.keys(preview).length > 0) {
        setClips(prev => {
          const next = prev.map(clip => {
            const patch = preview[clip.id]
            if (!patch) return clip
            return {
              ...clip,
              ...(patch.startTime !== undefined ? { startTime: patch.startTime } : {}),
              ...(patch.duration !== undefined ? { duration: patch.duration } : {}),
              ...(patch.trimStart !== undefined ? { trimStart: patch.trimStart } : {}),
            }
          })
          // Resolve overlaps against the whole trim group (F17) so a multi-trim
          // doesn't leave collisions with the non-primary members' new edges.
          const movedIds = new Set<string>([resizingClip.clipId])
          if (resizingClip.group) for (const m of resizingClip.group) movedIds.add(m.id)
          return resolveOverlaps(next, movedIds)
        })
      }
      clearResizePreviewDom()
    }
    
    setDraggingClip(null)
    setResizingClip(null)
    // Close the undo batch: the whole gesture (drag + any Alt-duplicate) is ONE step.
    // Also ends whatever gesture state this mouseup didn't otherwise hold (slip/slide
    // have their own mouseup, but a lost event must never leave the batch open).
    endHistoryGesture()
  }, [lassoRect, clips, pixelsPerSecond, draggingClip, resizingClip, setClips, getTrackHeight, trackTopPx, tracks, clearDragPreviewDom, clearResizePreviewDom, endHistoryGesture])
  
  /**
   * Pure geometry for the in-flight trim preview. No store, no DOM — the caller writes it.
   * Everything else (snapping, clamps, linked clips) is already resolved by the time we
   * get here; this only turns seconds into pixels.
   *
   * `waveformLeftPx` (task t_1f5d5511): the source-time waveform layer's `left` for a
   * LEFT-edge trim, where the source in-point moves with the clip's start. Without it the
   * pinned waveform would stay put while the box slides, and the sound would drift out from
   * under the mouse. Right-edge trims keep the in-point, so the layer must not move.
   */
  const resizePreviewFor = (
    ids: Iterable<string>,
    startTime: number,
    duration: number,
    pps: number,
    waveformLeftPx?: number,
  ): Record<string, ResizePreviewStyle> => {
    const style: ResizePreviewStyle = { leftPx: startTime * pps, widthPx: duration * pps, waveformLeftPx }
    const preview: Record<string, ResizePreviewStyle> = {}
    for (const id of ids) preview[id] = style
    return preview
  }

  /**
   * `left` for the pinned waveform layer at a given source in-point. Delegates to the SAME
   * helper ClipWaveform uses (audio-waveform-geometry.ts) so the live layer and the
   * in-gesture preview can never drift apart — a drift slides the sound out from under
   * the mouse during a left-edge trim (task t_1f5d5511).
   */
  const waveformLeftFor = useCallback(
    (trimStart: number, speed: number | undefined, pps: number) =>
      waveformLayerLeftPx(trimStart, speed, pps),
    [],
  )

  const handleResizeMove = useCallback((e: MouseEvent) => {
    if (!resizingClip) return
    
    const clip = clips.find(c => c.id === resizingClip.clipId)
    if (!clip) return
    
    const deltaX = e.clientX - resizingClip.startX
    const deltaTime = deltaX / pixelsPerSecond
    const tool = resizingClip.tool
    
    // --- ROLL TRIM: move the edit point between two adjacent clips ---
    if (tool === 'roll' && resizingClip.adjacentClipId) {
      const adjClip = clips.find(c => c.id === resizingClip.adjacentClipId)
      if (!adjClip) return
      
      // HONEST PREVIEW (2026-11-13): only the two clips roll on commit — never draw their linked partners
      // moving (that lie let a shot's sound silently fall out of step with its picture).
      const linkedIds = new Set<string>()
      const adjLinkedIds = new Set<string>()
      let dt = deltaTime
      
      if (resizingClip.edge === 'right') {
        // LENGTH = FILE: this clip's out-point can't pass its file's end; the neighbour's in-point
        // can't go before its file's first frame.
        const maxExtend = Math.min(
          getMaxClipDuration(clip) - resizingClip.originalDuration,
          (resizingClip.adjacentOrigDuration ?? adjClip.duration) - 0.5,
        )
        const adjOrigTrimStart = resizingClip.adjacentOrigTrimStart ?? adjClip.trimStart
        const maxShrink = Math.min(
          resizingClip.originalDuration - 0.5,
          isLengthLockedClip(adjClip) ? Math.max(0, adjOrigTrimStart) / (adjClip.speed || 1) : Infinity,
        )
        dt = Math.max(-maxShrink, Math.min(maxExtend, dt))
        
        const finalDur = Math.max(0.5, resizingClip.originalDuration + dt)
        const adjStart = (resizingClip.adjacentOrigStartTime ?? adjClip.startTime) + dt
        const adjDur = Math.max(0.5, (resizingClip.adjacentOrigDuration ?? adjClip.duration) - dt)
        const adjSpeed = adjClip.speed || 1
        const adjTrimStart = Math.max(0, (resizingClip.adjacentOrigTrimStart ?? adjClip.trimStart) + dt * adjSpeed)
        
        // Preview geometry only — the store commit happens once, on mouseup.
        writeResizePreviewDom({
          ...resizePreviewFor([clip.id, ...linkedIds], clip.startTime, finalDur, pixelsPerSecond),
          ...resizePreviewFor([adjClip.id, ...adjLinkedIds], adjStart, adjDur, pixelsPerSecond),
        })
        resizingClip.preview = {
          [clip.id]: { duration: finalDur },
          [adjClip.id]: { startTime: adjStart, duration: adjDur, trimStart: adjTrimStart },
        }
      } else {
        // LENGTH = FILE: this clip's in-point can't go before its file's first frame; the left
        // neighbour's out-point can't pass ITS file's end.
        const adjOrigDuration = resizingClip.adjacentOrigDuration ?? adjClip.duration
        const maxExtend = Math.min(
          isLengthLockedClip(clip) ? Math.max(0, resizingClip.originalTrimStart) / (clip.speed || 1) : Infinity,
          adjOrigDuration - 0.5,
        )
        const maxShrink = Math.min(
          resizingClip.originalDuration - 0.5,
          Math.max(0, getMaxClipDuration({ ...adjClip, duration: adjOrigDuration }) - adjOrigDuration),
        )
        dt = Math.max(-maxExtend, Math.min(maxShrink, dt))
        
        const newStart = resizingClip.originalStartTime + dt
        const newDur = Math.max(0.5, resizingClip.originalDuration - dt)
        const newTrimStart = Math.max(0, resizingClip.originalTrimStart + dt * clip.speed)
        const adjFinalDur = Math.max(0.5, (resizingClip.adjacentOrigDuration ?? adjClip.duration) + dt)
        
        // Roll-left also moves the primary clip's in-point → its pinned waveform follows.
        writeResizePreviewDom({
          ...resizePreviewFor(
            [clip.id, ...linkedIds], newStart, newDur, pixelsPerSecond,
            waveformLeftFor(newTrimStart, clip.speed, pixelsPerSecond),
          ),
          ...resizePreviewFor([adjClip.id, ...adjLinkedIds], adjClip.startTime, adjFinalDur, pixelsPerSecond),
        })
        resizingClip.preview = {
          [clip.id]: { startTime: newStart, duration: newDur, trimStart: newTrimStart, linked: true },
          [adjClip.id]: { duration: adjFinalDur, linked: true },
        }
      }
      return
    }
    
    // --- RIPPLE TRIM: trim edge and shift all subsequent clips ---
    if (tool === 'ripple' && !resizingClip.group) {
      // No group = no movable partner (or Alt): only this clip commits, so only this clip is drawn moving.
      const linkedIds = new Set<string>()
      if (resizingClip.edge === 'left') {
        const edgeTrim = trimLeftEdgeTo(resizingClip, clip, resizingClip.originalStartTime + deltaTime)
        const newStartTime = edgeTrim.startTime
        const finalDuration = edgeTrim.duration
        const finalTrimStart = edgeTrim.trimStart
        
        // Preview geometry only — commit once on mouseup.
        // Ripple-left moves the in-point too → the pinned waveform follows it.
        writeResizePreviewDom(resizePreviewFor(
          [clip.id, ...linkedIds],
          newStartTime,
          finalDuration,
          pixelsPerSecond,
          waveformLeftFor(finalTrimStart, clip.speed, pixelsPerSecond),
        ))
        resizingClip.preview = {
          [clip.id]: { startTime: newStartTime, duration: finalDuration, trimStart: finalTrimStart, linked: true },
        }
      } else {
        let newDuration = resizingClip.originalDuration + deltaTime
        newDuration = Math.max(0.5, newDuration)
        const maxDur = getMaxClipDuration(clip)
        newDuration = Math.min(newDuration, maxDur)
        
        const finalDuration = Math.max(0.5, newDuration)
        
        // Preview geometry only — commit once on mouseup.
        writeResizePreviewDom(resizePreviewFor(
          [clip.id, ...linkedIds],
          resizingClip.originalStartTime,
          finalDuration,
          pixelsPerSecond,
        ))
        resizingClip.preview = {
          [clip.id]: { duration: finalDuration, linked: true },
        }
      }
      return
    }
    
    // --- MULTI-SELECT TRIM (F17, Premiere behavior) ----------------------
    // When the drag started with N clips selected, EVERY selected clip trims by
    // the same delta. Delta is clamped once for the whole group (min duration,
    // time 0, source-handle room) so members never drift apart.
    if (resizingClip.group && resizingClip.group.length > 1) {
      const requested = deltaTime
      const groupParams = {
        clips,
        group: resizingClip.group,
        primaryId: resizingClip.clipId,
        edge: resizingClip.edge,
        deltaTime: requested,
        getMaxClipDuration,
      }
      const result = computeGroupTrim(groupParams)
      // Premiere stops a linked trim at its tightest member — but never SILENTLY at zero (owner 2026-11-13).
      if (!resizingClip.blockSaid) {
        const blocker = groupTrimBlocker(groupParams)
        const partner = blocker && clips.find(c => c.id === blocker.id)
        if (blocker && partner && (clip.linkedClipIds ?? []).includes(partner.id)) {
          resizingClip.blockSaid = true
          bell(linkedTrimBlockWords(partner, blocker.atMinimum), 'warning', `clip ${partner.id}`, 'Timeline')
        }
      }
      // Snap is disabled for group drags on purpose: snapping per-clip would
      // break the shared delta. (Matches the move path, which snaps only the
      // primary and moves the rest rigidly — here rigidity is exact.)
      const previewById: Record<string, ResizePreviewStyle> = {}
      const commitById: Record<string, PreviewClipPatch> = {}
      for (const next of result.clips) {
        const prevClipForSpeed = clips.find(c => c.id === next.id)
        previewById[next.id] = {
          leftPx: next.startTime * pixelsPerSecond,
          widthPx: next.duration * pixelsPerSecond,
          // A LEFT-edge group trim moves every member's in-point → each pinned waveform follows.
          waveformLeftPx: resizingClip.edge === 'left'
            ? waveformLeftFor(next.trimStart, prevClipForSpeed?.speed, pixelsPerSecond)
            : undefined,
        }
        const prev = clips.find(c => c.id === next.id)
        if (!prev) continue
        // Only send what actually moved/dur-changed so the commit stays a thin map.
        commitById[next.id] = {
          startTime: next.startTime,
          duration: next.duration,
          trimStart: next.trimStart,
        }
        if (prev.startTime === next.startTime && prev.duration === next.duration && prev.trimStart === next.trimStart) {
          delete commitById[next.id]
        }
      }
      // Preview geometry only — commit once on mouseup.
      writeResizePreviewDom(previewById)
      resizingClip.preview = commitById
      return
    }
    
    // --- NORMAL TRIM (select tool or any tool without special handling) ---
    if (resizingClip.edge === 'left') {
      let wantStart = resizingClip.originalStartTime + deltaTime
      if (snapEnabled) {
        const snapThreshold = 0.2
        if (Math.abs(wantStart - currentTime) < snapThreshold) wantStart = currentTime
        for (const otherClip of clips) {
          if (otherClip.id === clip.id) continue
          const otherEnd = otherClip.startTime + otherClip.duration
          if (Math.abs(wantStart - otherEnd) < snapThreshold) wantStart = otherEnd
          if (Math.abs(wantStart - otherClip.startTime) < snapThreshold) wantStart = otherClip.startTime
        }
      }
      // LENGTH = FILE: the start stops at the file's first frame (and at 0), never past the end − 0.5 s.
      const edgeTrim = trimLeftEdgeTo(resizingClip, clip, wantStart)
      const newStartTime = edgeTrim.startTime

      // Single path = no movable partner (Alt / locked track): only this clip commits, only it is drawn moving.
      const linkedIds = new Set<string>()
      const finalDuration = edgeTrim.duration
      const finalTrimStart = edgeTrim.trimStart
      
      // Preview geometry only — every consumer (clip element, guide lines, duration
      // label) derives from these two numbers, so one write moves them all together.
      // The store commit happens once, on mouseup, inside the gesture batch.
      // The pinned waveform layer follows the NEW source in-point (task t_1f5d5511).
      writeResizePreviewDom(resizePreviewFor(
        [clip.id, ...linkedIds],
        newStartTime,
        finalDuration,
        pixelsPerSecond,
        waveformLeftFor(finalTrimStart, clip.speed, pixelsPerSecond),
      ))
      resizingClip.preview = {
        [clip.id]: { startTime: newStartTime, duration: finalDuration, trimStart: finalTrimStart, linked: true },
      }
    } else {
      let newDuration = resizingClip.originalDuration + deltaTime
      newDuration = Math.max(0.5, newDuration)
      
      if (snapEnabled) {
        const snapThreshold = 0.2
        const newEndTime = clip.startTime + newDuration
        
        if (Math.abs(newEndTime - currentTime) < snapThreshold) {
          newDuration = currentTime - clip.startTime
        }
        for (const otherClip of clips) {
          if (otherClip.id === clip.id) continue
          if (Math.abs(newEndTime - otherClip.startTime) < snapThreshold) {
            newDuration = otherClip.startTime - clip.startTime
          }
          const otherEnd = otherClip.startTime + otherClip.duration
          if (Math.abs(newEndTime - otherEnd) < snapThreshold) {
            newDuration = otherEnd - clip.startTime
          }
        }
      }
      
      const maxDur = getMaxClipDuration(clip)
      newDuration = Math.min(newDuration, maxDur)
      
      const linkedIds = new Set<string>() // single path: see the left edge
      const finalDuration = Math.max(0.5, newDuration)
      
      // Preview geometry only — commit once on mouseup.
      writeResizePreviewDom(resizePreviewFor(
        [clip.id, ...linkedIds],
        clip.startTime,
        finalDuration,
        pixelsPerSecond,
      ))
      resizingClip.preview = {
        [clip.id]: { duration: finalDuration, linked: true },
      }
    }
  }, [resizingClip, clips, pixelsPerSecond, snapEnabled, currentTime, getMaxClipDuration, waveformLeftFor])
  
  const handleResizeStart = (e: React.MouseEvent, clip: TimelineClip, edge: 'left' | 'right') => {
    e.stopPropagation()
    e.preventDefault()
    
    // Prevent resizing clips on locked tracks
    if (tracks[clip.trackIndex]?.locked) return
    
    // --- Effective selection (F17) ---------------------------------------
    // Dragging a trim edge must act on the VISUAL selection, exactly like the
    // move path does. Previously this unconditionally collapsed the selection to
    // just the grabbed clip, so a multi-selection was destroyed on mousedown and
    // the trim was always single-clip. We now preserve a multi-selection and
    // capture every selected clip as a group member so they all trim together.
    //
    // A plain click on an UNSELECTED clip still selects just it (+ links), which
    // keeps single-clip behavior identical. Shift/Alt clicks preserve/modify the
    // existing selection (Alt = this clip only, ignoring links).
    const linkExpand = expandWithLinkedClips(new Set([clip.id]))
    const effectiveSelection = resolveTrimSelection({
      selectedClipIds,
      clipId: clip.id,
      linkExpand,
      preserve: e.shiftKey || e.altKey || selectedClipIds.has(clip.id),
      altKey: e.altKey,
    })
    setSelectedClipIds(effectiveSelection)

    // Capture the trim group from the effective selection. Roll/ripple have
    // their own semantics and stay single-clip (see buildTrimGroup).
    // RIPPLE keeps the grabbed clip + its LINKED pieces together (Premiere: a shot's sound ripples with it);
    // before, the sound was drawn following but never committed — the pair fell out of step (owner 2026-11-13).
    const trimGroup = buildTrimGroup({
      clips,
      selected: activeTool === 'ripple' ? (e.altKey ? new Set([clip.id]) : linkExpand) : effectiveSelection,
      clipId: clip.id,
      tool: activeTool === 'ripple' ? 'select' : activeTool,
      isTrackLocked: (ti) => !!tracks[ti]?.locked,
    })
    
    // For Roll trim, find the adjacent clip at the edit point
    let adjacentClip: TimelineClip | undefined
    if (activeTool === 'roll') {
      const clipEnd = clip.startTime + clip.duration
      if (edge === 'right') {
        // Find clip that starts right at (or very near) this clip's end on the same track
        adjacentClip = clips.find(c => c.id !== clip.id && c.trackIndex === clip.trackIndex && Math.abs(c.startTime - clipEnd) < 0.05)
      } else {
        // Find clip that ends right at (or very near) this clip's start on the same track
        adjacentClip = clips.find(c => c.id !== clip.id && c.trackIndex === clip.trackIndex && Math.abs((c.startTime + c.duration) - clip.startTime) < 0.05)
      }
    }
    
    // ONE undo step for the whole trim/roll gesture (the hot path: setClips fires per
    // mousemove, so without this a single edge drag leaves 20+ History steps).
    beginHistoryGesture()
    setResizingClip({
      clipId: clip.id,
      edge,
      startX: e.clientX,
      originalStartTime: clip.startTime,
      originalDuration: clip.duration,
      originalTrimStart: clip.trimStart,
      originalTrimEnd: clip.trimEnd,
      tool: activeTool,
      adjacentClipId: adjacentClip?.id,
      adjacentOrigDuration: adjacentClip?.duration,
      adjacentOrigTrimStart: adjacentClip?.trimStart,
      adjacentOrigTrimEnd: adjacentClip?.trimEnd,
      adjacentOrigStartTime: adjacentClip?.startTime,
      group: trimGroup,
    })
  }
  
  useEffect(() => {
    if (draggingClip || lassoRect) {
      window.addEventListener('mousemove', handleMouseMove)
      window.addEventListener('mouseup', handleMouseUp)
      return () => {
        window.removeEventListener('mousemove', handleMouseMove)
        window.removeEventListener('mouseup', handleMouseUp)
      }
    }
  }, [draggingClip, lassoRect, handleMouseMove, handleMouseUp])

  useEffect(() => {
    return () => {
      clearDragPreviewDom()
      // A drag can be interrupted by an unmount (route change, Esc teardown, crash):
      // close the undo batch so it can never stay open forever and swallow later edits.
      endHistoryGesture()
    }
  }, [clearDragPreviewDom, endHistoryGesture])

  /** drop the lasso rectangle + its origin without touching any selection (Esc / blur). */
  const cancelLasso = useCallback(() => {
    setLassoRect(null)
    lassoOriginRef.current = null
  }, [])

  /** The ONE up-handler, reachable from mousemove (see handleMouseUpRef). */
  handleMouseUpRef.current = handleMouseUp

  // Safety net: a mouseup that lands outside the window (or a lost event) must still close
  // the batch. `blur` covers the "user cmd-tabbed away mid-drag" case.
  useEffect(() => {
    const close = () => endHistoryGesture()
    window.addEventListener('blur', close)
    return () => window.removeEventListener('blur', close)
  }, [endHistoryGesture])

  // Esc must NEVER leave the drag-box painted on the screen. Cancelling the lasso only
  // forgets the rectangle — it does not clear the clip selection (Esc's deselect stays
  // the keyboard hook's job, exactly as before).
  useEffect(() => {
    if (!lassoRect) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') cancelLasso() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lassoRect, cancelLasso])

  // A lost mouseup (window switched away mid-lasso) must not leave the rectangle behind.
  useEffect(() => {
    if (!lassoRect) return
    window.addEventListener('blur', cancelLasso)
    return () => window.removeEventListener('blur', cancelLasso)
  }, [lassoRect, cancelLasso])
  
  useEffect(() => {
    if (resizingClip) {
      window.addEventListener('mousemove', handleResizeMove)
      window.addEventListener('mouseup', handleMouseUp)
      return () => {
        window.removeEventListener('mousemove', handleResizeMove)
        window.removeEventListener('mouseup', handleMouseUp)
      }
    }
  }, [resizingClip, handleResizeMove, handleMouseUp])
  
  // --- Slip/Slide mouse move handler ---
  const handleSlipSlideMove = useCallback((e: MouseEvent) => {
    if (!slipSlideClip) return
    
    const clip = clips.find(c => c.id === slipSlideClip.clipId)
    if (!clip) return
    
    const deltaX = e.clientX - slipSlideClip.startX
    const deltaTime = deltaX / pixelsPerSecond
    
    if (slipSlideClip.tool === 'slip') {
      // SLIP: shift source content within the clip (change trimStart/trimEnd, keep position)
      // Moving right = shift source earlier = increase trimStart, decrease trimEnd
      // LENGTH = FILE: the SHOWN take's real length (not the clip's stale asset copy). Unknown = no slip yet.
      const mediaDuration = isLengthLockedClip(clip) ? clipFileSeconds(assets, clip) : undefined
      if (mediaDuration === undefined) return
      const shiftAmount = deltaTime * clip.speed // convert to media time
      
      let newTrimStart = slipSlideClip.originalTrimStart + shiftAmount
      let newTrimEnd = slipSlideClip.originalTrimEnd - shiftAmount
      
      // Clamp so neither goes negative
      if (newTrimStart < 0) {
        newTrimEnd += newTrimStart
        newTrimStart = 0
      }
      if (newTrimEnd < 0) {
        newTrimStart += newTrimEnd
        newTrimEnd = 0
      }
      
      // Ensure trimStart + trimEnd + visible media ≤ total media duration
      const visibleMedia = clip.duration * clip.speed
      if (newTrimStart + visibleMedia + newTrimEnd > mediaDuration) {
        return // Can't slip further
      }
      
      setClips(prev => prev.map(c =>
        c.id === clip.id ? { ...c, trimStart: Math.max(0, newTrimStart), trimEnd: Math.max(0, newTrimEnd) } : c
      ))
    } else {
      // SLIDE: move clip in time, adjust neighbor durations to fill the space
      let newStartTime = slipSlideClip.originalStartTime + deltaTime
      
      // Clamp: can't go before prevClip's start (or 0)
      const minStart = slipSlideClip.prevClipId
        ? clips.find(c => c.id === slipSlideClip.prevClipId)?.startTime ?? 0
        : 0
      // Clamp: can't go past nextClip's end (or infinity)
      const nextEnd = slipSlideClip.nextClipId
        ? (slipSlideClip.nextOrigStartTime ?? 0) + (slipSlideClip.nextOrigDuration ?? 0)
        : Infinity
      newStartTime = Math.max(minStart, Math.min(nextEnd - clip.duration, newStartTime))
      // LENGTH = FILE: sliding right grows the left neighbour (≤ its file's end); sliding left grows the
      // right neighbour at its start (≥ its file's first frame).
      const prevClip = slipSlideClip.prevClipId ? clips.find(c => c.id === slipSlideClip.prevClipId) : undefined
      if (prevClip) {
        const prevOrigDur = slipSlideClip.prevOrigDuration ?? prevClip.duration
        const room = getMaxClipDuration({ ...prevClip, duration: prevOrigDur }) - prevOrigDur
        newStartTime = Math.min(newStartTime, slipSlideClip.originalStartTime + Math.max(0, room))
      }
      const nextClip = slipSlideClip.nextClipId ? clips.find(c => c.id === slipSlideClip.nextClipId) : undefined
      if (nextClip && isLengthLockedClip(nextClip)) {
        const nextTrim = slipSlideClip.nextOrigTrimStart ?? nextClip.trimStart
        newStartTime = Math.max(newStartTime, slipSlideClip.originalStartTime - Math.max(0, nextTrim) / (nextClip.speed || 1))
      }
      
      const actualDelta = newStartTime - slipSlideClip.originalStartTime
      
      setClips(prev => prev.map(c => {
        if (c.id === clip.id) {
          return { ...c, startTime: newStartTime }
        }
        // Adjust previous clip: extend its duration
        if (slipSlideClip.prevClipId && c.id === slipSlideClip.prevClipId) {
          const newDur = (slipSlideClip.prevOrigDuration ?? c.duration) + actualDelta
          return { ...c, duration: Math.max(0.5, newDur) }
        }
        // Adjust next clip: shift start and extend duration
        if (slipSlideClip.nextClipId && c.id === slipSlideClip.nextClipId) {
          const newStart = (slipSlideClip.nextOrigStartTime ?? c.startTime) + actualDelta
          const newDur = (slipSlideClip.nextOrigDuration ?? c.duration) - actualDelta
          const newTrimStart = (slipSlideClip.nextOrigTrimStart ?? c.trimStart) + actualDelta * c.speed
          return { ...c, startTime: newStart, duration: Math.max(0.5, newDur), trimStart: Math.max(0, newTrimStart) }
        }
        return c
      }))
    }
  }, [slipSlideClip, clips, pixelsPerSecond, assets, getMaxClipDuration])
  
  const handleSlipSlideUp = useCallback(() => {
    setSlipSlideClip(null)
    // Slip/slide have their own mouseup listener, so the batch closes here too.
    endHistoryGesture()
  }, [endHistoryGesture])
  
  useEffect(() => {
    if (slipSlideClip) {
      window.addEventListener('mousemove', handleSlipSlideMove)
      window.addEventListener('mouseup', handleSlipSlideUp)
      return () => {
        window.removeEventListener('mousemove', handleSlipSlideMove)
        window.removeEventListener('mouseup', handleSlipSlideUp)
      }
    }
  }, [slipSlideClip, handleSlipSlideMove, handleSlipSlideUp])
  
  const handleTrackDrop = (e: React.DragEvent, trackIndex: number) => {
    e.preventDefault()
    
    // Check if it's a timeline being dropped (flatten on drop)
    const timelineData = e.dataTransfer.getData('timeline')
    if (timelineData && trackContainerRef.current) {
      const droppedTimeline = JSON.parse(timelineData) as { id: string; name: string }
      const sourceTimeline = timelines.find(t => t.id === droppedTimeline.id)
      if (!sourceTimeline || sourceTimeline.id === activeTimeline?.id) return
      if (sourceTimeline.clips.length === 0) return
      
      const rect = trackContainerRef.current.getBoundingClientRect()
      const scrollLeft = trackContainerRef.current.scrollLeft
      const x = e.clientX - rect.left + scrollLeft
      const dropTime = Math.max(0, x / pixelsPerSecond)
      
      // Flatten: copy all clips from the source timeline, offset to drop position
      // Find the earliest clip start in the source to compute relative offsets
      const earliestStart = sourceTimeline.clips.reduce(
        (min: number, c: any) => Math.min(min, c.startTime), Infinity
      )
      
      const newClips = sourceTimeline.clips.map((srcClip: any) => migrateClip({
        ...srcClip,
        id: `clip-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        startTime: dropTime + (srcClip.startTime - earliestStart),
        // Remap trackIndex: offset by the drop track, but keep relative spacing
        trackIndex: Math.min(trackIndex + srcClip.trackIndex, tracks.length - 1),
      }))
      
      setClips(prev => [...prev, ...newClips])
      return
    }
    
    // Multi-asset drop (from multi-select drag) — add sequentially using addClipToTimeline
    const assetIdsJson = e.dataTransfer.getData('assetIds')
    if (assetIdsJson && trackContainerRef.current) {
      try {
        const ids: string[] = JSON.parse(assetIdsJson)
        const droppedAssets = ids.map(id => assets.find(a => a.id === id)).filter(Boolean) as Asset[]
        if (droppedAssets.length > 0) {
          const rect = trackContainerRef.current.getBoundingClientRect()
          const scrollLeft = trackContainerRef.current.scrollLeft
          const x = e.clientX - rect.left + scrollLeft
          let nextStart = Math.max(0, x / pixelsPerSecond)
          for (const a of droppedAssets) {
            addClipToTimeline(a, trackIndex, nextStart)
            nextStart += a.duration || 5
          }
          return
        }
      } catch { /* ignore parse errors */ }
    }
    
    // Single asset drop
    const assetId = e.dataTransfer.getData('assetId')
    const assetData = e.dataTransfer.getData('asset')
    
    let asset: Asset | undefined
    if (assetData) {
      asset = JSON.parse(assetData)
    } else if (assetId) {
      asset = assets.find(a => a.id === assetId)
    }
    
    if (asset && trackContainerRef.current) {
      const rect = trackContainerRef.current.getBoundingClientRect()
      const scrollLeft = trackContainerRef.current.scrollLeft
      const x = e.clientX - rect.left + scrollLeft
      const startTime = Math.max(0, x / pixelsPerSecond)
      addClipToTimeline(asset, trackIndex, startTime)
    }
  }
  

  return {
    draggingClip, setDraggingClip,
    resizingClip, setResizingClip,
    slipSlideClip, setSlipSlideClip,
    lassoRect, setLassoRect,
    isScrubbing,
    scrubFromEvent,
    handleRulerMouseDown,
    expandWithLinkedClips,
    handleClipMouseDown,
    handleMouseMove,
    handleMouseUp,
    handleResizeMove,
    handleResizeStart,
    handleSlipSlideMove,
    handleSlipSlideUp,
    handleTrackDrop,
    lassoOriginRef,
    cancelLasso,
  }
}
