import React, { useState, useRef, useEffect, useCallback, useLayoutEffect, useMemo } from 'react'
import { IconlyHoverIcon } from '@/components/icons/IconlyHoverIcon'
import { ICONLY_PICKS } from '@/components/icons/iconly-picks-data'
import { useProjects } from '../contexts/ProjectContext'
import type { PendingIcLoraUpdate, PendingRetakeUpdate } from '../contexts/ProjectContext'
import { useKeyboardShortcuts } from '../contexts/KeyboardShortcutsContext'
import { useAppSettings } from '../contexts/AppSettingsContext'
import { useGeneration } from '../hooks/use-generation'
import { createLocalGenerationError } from '../lib/generation-errors'
import { logger } from '../lib/logger'
import { Group, Panel, Separator, type PanelImperativeHandle } from 'react-resizable-panels'
import { ExportModal } from '../components/ExportModal'
import { MenuBar, type MenuDefinition } from '../components/MenuBar'
import { HeaderCenter } from '@/lib/header-slot'
import { createPortal } from 'react-dom'
import { useSegments } from '@/stores/segment-store'
import { useCardPanel, isPropertiesKey } from '@/stores/card-panel-store'
import { shotSnapshotOf } from './editor/segment-selection-bridge'
import { segmentFromSound, planSoundPieces, DEFAULT_EVEN_COUNT, GREY_MARKERS_REASON, matchPieceToExisting, linkPieceToSegment, soundSourceIn, pairPiecesWithPictures } from '@/lib/segments'
import { useToastStore } from '@/stores/toast-store'
import FootageReconnectBar from '@/components/vpb/ltx/FootageReconnectBar'
import { useClipAi } from '@/components/vpb/ltx/use-clip-ai'
import { EditorMenusContext, type EditorMenusApi } from '@/components/vpb/ltx/editor-menus-context'
import { useMuybridgeView } from '@/stores/muybridge-view-store'
import CanvasHost from '@/components/vpb/ltx/CanvasHost'
import { registerCreateShots, getStoryboardPictures, registerMediaExportDoor, type CreateShotsResult } from '@/components/vpb/ltx/muybridge-handle'
import { makeMediaExportDoor, type MediaExportHooks } from '@/components/vpb/ltx/media-export-door'
import { pushCreateShotsUndo } from './editor/shot-undo'
import StoryTownClipDialogs from '@/components/vpb/ltx/StoryTownClipDialogs'
import { StoryTownMonitorMenu } from '@/components/vpb/ltx/StoryTownMenuItems'
import { ImportTimelineModal } from '../components/ImportTimelineModal'
import type { Asset, Project, TimelineClip } from '../types/project-model'
import {
  AUTOSAVE_DELAY,
  type EditorLayout,
  DEFAULT_LAYOUT,
  LAYOUT_LIMITS,
  loadLayout, saveLayout,
} from './editor/video-editor-utils'
import { createInitialEditorState } from './editor/editor-state'
import {
  applyPendingClipTakeUpdate,
  newClipId,
} from './editor/editor-actions'
import { getEditorModel, updatedProject } from './editor/editor-project-bridging'
import {
  selectActiveFocusArea,
  selectActiveTimeline,
  selectActiveTimelineInPoint,
  selectActiveTimelineOutPoint,
  selectClipPath,
  selectClips,
  selectCurrentTime,
  selectCurrentTimeFreezeWhilePlaying,
  selectLayout,
  selectLiveAssetForClip,
  selectPixelsPerSecond,
  selectSelectedClipForProperties,
  selectSelectedClipIds,
  selectShowExportModal,
  selectShowImportTimelineModal,
  selectShowSourceMonitor,
  selectSourceSplitPercent,
  selectSubtitles,
  selectSubtitleTrackStyleIdx,
  selectTotalDuration,
} from './editor/editor-selectors'
import { VideoEditorAssetsPanel, type VideoEditorAssetsPanelHandle } from './editor/VideoEditorAssetsPanel'
import { VideoEditorTimelineControlPanel } from './editor/VideoEditorTimelineControlPanel'
import { ClipPropertiesPanel } from './editor/ClipPropertiesPanel'
import { SubtitlePropertiesPanel } from './editor/SubtitlePropertiesPanel'
import {
  VideoEditorSourceMonitor,
  type SourceKeyboardAction,
  type VideoEditorSourceMonitorHandle,
} from './editor/VideoEditorSourceMonitor'
import { ProgramMonitor, type ProgramMonitorHandle } from './editor/ProgramMonitor'
import { VideoEditorTimelineEditingPanel } from './editor/VideoEditorTimelineEditingPanel'
import { VideoEditorLayoutMenu } from './editor/VideoEditorLayoutMenu'
import SegmentSettings from '@/components/vpb/SegmentSettings'
import { PropertiesBar } from './editor/PropertiesBar'
import { useEditorKeyboard } from './editor/useEditorKeyboard'
import { useRegeneration } from './editor/useRegeneration'
import { useBuildMenuDefinitions } from './editor/buildMenuDefinitions'
import { usePlaybackEngine } from './editor/usePlaybackEngine'
import { usePlaybackAudioSync } from './editor/usePlaybackAudioSync'
import { useSubtitleImportExport } from './editor/useSubtitleImportExport'
import { useEditorMediaImport } from './editor/useEditorMediaImport'
import { useTimelineXmlExport } from './editor/useTimelineXmlExport'
import { appToast } from '@/hooks/use-app-toast'
import {
  createEditorStore,
  EditorStoreProvider,
  useEditorActions,
  useEditorGetState,
  useEditorStore,
  type EditorStoreApi,
} from './editor/editor-store'
import { GenerationErrorDialog } from '../components/GenerationErrorDialog'
import { SubtitleTrackStyleEditor } from './editor/SubtitleTrackStyleEditor'

interface VideoEditorProps {
  currentProject: Project
  saveProject: (project: Project) => void
  pendingRetakeUpdate: PendingRetakeUpdate | null
  pendingIcLoraUpdate: PendingIcLoraUpdate | null
  /** Story Town: content hosted in the center pane (Muybridge canvas). Toggles with the monitors. */
  centerContent?: React.ReactNode
}

interface VideoEditorWithStoreProps {
  currentProject: Project
  saveProject: (project: Project) => void
  centerContent?: React.ReactNode
}

export function VideoEditor(props: VideoEditorProps) {
  const { currentProject, pendingRetakeUpdate, pendingIcLoraUpdate } = props
  const editorStoreRef = useRef<EditorStoreApi | null>(null)

  if (!editorStoreRef.current) {
    const initialEditorModel = getEditorModel(currentProject)
    const retakeApplied = applyPendingClipTakeUpdate(initialEditorModel, pendingRetakeUpdate)
    const editorModel = applyPendingClipTakeUpdate(retakeApplied, pendingIcLoraUpdate)
    editorStoreRef.current = createEditorStore(createInitialEditorState(editorModel, loadLayout()))
  }

  const editorStore = editorStoreRef.current
  if (!editorStore) throw new Error('Editor store failed to initialize')

  return (
    <EditorStoreProvider store={editorStore}>
      <VideoEditorWithStore
        currentProject={props.currentProject}
        saveProject={props.saveProject}
        centerContent={props.centerContent}
      />
    </EditorStoreProvider>
  )
}

function VideoEditorWithStore({
  currentProject,
  saveProject,
  centerContent,
}: VideoEditorWithStoreProps) {
  // Story Town: center pane hosts either the LTX monitors ('preview') or an injected canvas ('canvas').
  // Make box phase 1 (owner 2026-11-12): ONE view state for the top-bar switch AND these icons (muybridge-view-store).
  // Default = Preview + timeline; the canvas stays mounted behind it (CanvasHost).
  const storeView = useMuybridgeView(s => s.view)
  const setCenterView = useMuybridgeView(s => s.setView)
  const centerView: 'preview' | 'canvas' = centerContent ? storeView : 'preview'
  // Preview never UNMOUNTS the canvas (it owns every AD door on __stMuybridgeHandle + MuybridgeAutosave) — CanvasHost hides it.
  const canvasHidden = !!centerContent && centerView !== 'canvas'
  // Story Town: "show this shot's card" from the timeline always lands on the canvas, even from Preview.
  useEffect(() => {
    if (!centerContent) return
    const onOpen = () => setCenterView('canvas')
    window.addEventListener('storytown:open-segment', onOpen)
    return () => window.removeEventListener('storytown:open-segment', onOpen)
  }, [centerContent])

  // Story Town (#95 edit-first): the timeline panel is a third toggle alongside
  // Canvas/Preview. Remembered per project so returning to a film keeps the choice.
  // Default: OPEN everywhere — today (pre-#95) the timeline is always visible when
  // centerContent is set, so this keeps existing-user look unchanged while adding the
  // toggle. (Checked: no prior code ever hid editor-timeline-panel.)
  const editorOpenStorageKey = centerContent ? `storytown-muybridge-editor-open:${currentProject.id}` : null
  const [editorOpen, setEditorOpen] = useState(() => {
    if (!editorOpenStorageKey || typeof window === 'undefined') return true
    const saved = window.localStorage.getItem(editorOpenStorageKey)
    return saved === null ? true : saved === '1'
  })
  useEffect(() => {
    if (!editorOpenStorageKey || typeof window === 'undefined') return
    window.localStorage.setItem(editorOpenStorageKey, editorOpen ? '1' : '0')
  }, [editorOpen, editorOpenStorageKey])

  // #95: physically collapse/expand the timeline panel rather than unmounting it —
  // VideoEditorTimelineEditingPanel (and the editor store beneath it) must stay mounted
  // so the cut is never lost or re-saved empty while the panel is hidden.
  useLayoutEffect(() => {
    if (!centerContent) return
    const panel = timelinePanelResizeRef.current
    if (!panel) return
    if (editorOpen) {
      if (panel.isCollapsed()) panel.expand()
    } else {
      if (!panel.isCollapsed()) panel.collapse()
    }
  }, [editorOpen, centerContent])

  // Story Town: toggle the center pane between the Muybridge canvas and the LTX
  // monitors. Tab, Shift+Space, or Premiere's Shift+4. Ignored while typing.
  // Backtick is NOT here: it's Premiere's Maximize Frame (full screen), owned by the shortcut layer.
  useEffect(() => {
    if (!centerContent) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      // Shift+Space is the primary: Space plays the timeline, Shift+Space switches
      // what you're looking at. Cmd/Ctrl+Enter alias.
      // Tab is the owner's key for it (Premiere leaves Tab unbound). Skipped while a button or
      // link has focus, so keyboard users can still Tab through controls there.
      const onControl = !!el && /^(BUTTON|A)$/.test(el.tagName)
      const isToggle = (e.key === 'Tab' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && !onControl)
        || (e.code === 'Space' && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey)
        || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))
      if (isToggle) {
        e.preventDefault()
        setCenterView(v => (v === 'canvas' ? 'preview' : 'canvas'))
        return
      }
      // #95: Shift+E toggles the Editor (timeline) panel — unused by any LTX_DEFAULT /
      // PREMIERE / DAVINCI / AVID preset combo as a shift-modified key.
      if (e.key.toLowerCase() === 'e' && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        setEditorOpen(v => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [centerContent])
  const { 
    setCurrentTab, setGenSpaceEditImagePath, setGenSpaceEditMode, setGenSpaceAudioPath,
    setGenSpaceRetakeSource,
    setGenSpaceIcLoraSource,
  } = useProjects()

  const { activeLayout: kbLayout, isEditorOpen: isKbEditorOpen, setEditorOpen: setKbEditorOpen } = useKeyboardShortcuts()
  const { shouldVideoGenerateWithLtxApi, forceApiGenerations } = useAppSettings()
  const kbLayoutRef = useRef(kbLayout)
  kbLayoutRef.current = kbLayout
  const isKbEditorOpenRef = useRef(isKbEditorOpen)
  isKbEditorOpenRef.current = isKbEditorOpen
  
  // Generation hook for regenerating shots
  const {
    generate: regenGenerate,
    generateImage: regenGenerateImage,
    isGenerating: isRegenerating,
    progress: regenProgress,
    statusMessage: regenStatusMessage,
    videoPath: regenVideoPath,
    imagePath: regenImagePath,
    error: regenError,
    cancel: regenCancel,
    reset: regenReset,
  } = useGeneration()

  const gapGenerationApi = useMemo(() => ({
    generate: regenGenerate,
    generateImage: regenGenerateImage,
    videoPath: regenVideoPath,
    imagePath: regenImagePath,
    isGenerating: isRegenerating,
    progress: regenProgress,
    statusMessage: regenStatusMessage,
    cancel: regenCancel,
    reset: regenReset,
    error: regenError,
  }), [
    isRegenerating,
    regenCancel,
    regenError,
    regenGenerate,
    regenGenerateImage,
    regenImagePath,
    regenProgress,
    regenReset,
    regenStatusMessage,
    regenVideoPath,
  ])
  
  const currentProjectId = currentProject.id
  const actions = useEditorActions()
  const getEditorState = useEditorGetState()
  const editorModel = useEditorStore(state => state.editorModel)
  const subtitles = useEditorStore(selectSubtitles)
  // Frozen while playing — this view is the parent of the whole editor, and nothing
  // here moves during playback (see the "Performance refs" block below).
  const currentTime = useEditorStore(selectCurrentTimeFreezeWhilePlaying)
  const isPlaying = useEditorStore(state => state.session.transport.isPlaying)
  const selectedClipIds = useEditorStore(selectSelectedClipIds)
  const showPropertiesPanel = useEditorStore(state => state.session.ui.showPropertiesPanel)
  const showImportTimelineModal = useEditorStore(selectShowImportTimelineModal)
  const showExportModal = useEditorStore(selectShowExportModal)
  const layout = useEditorStore(selectLayout)
  const showSourceMonitor = useEditorStore(selectShowSourceMonitor)
  const activeFocusArea = useEditorStore(selectActiveFocusArea)
  const sourceSplitPercent = useEditorStore(selectSourceSplitPercent)
  const shuttleSpeed = useEditorStore(state => state.session.transport.shuttleSpeed)
  const selectedSubtitleId = useEditorStore(state => state.session.selection.subtitleId)
  const subtitleTrackStyleIdx = useEditorStore(selectSubtitleTrackStyleIdx)

  const editorModelRef = useRef(editorModel)
  editorModelRef.current = editorModel
  const currentProjectRef = useRef(currentProject)
  currentProjectRef.current = currentProject

  const bladeShiftHeldRef = useRef(false)
  const [bladeShiftHeld, setBladeShiftHeld] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const held = e.shiftKey
      bladeShiftHeldRef.current = held
      setBladeShiftHeld(held)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey) }
  }, [])
  // EFFECTS HIDDEN: const [effectsSearchQuery, setEffectsSearchQuery] = useState('')

  // In/Out points
  // In/Out points stored per-timeline so they don't bleed across timelines
  // Timeline marks and play-in-out now come from the temporary root EditorState compatibility layer.
  
  const inPoint = useEditorStore(selectActiveTimelineInPoint)
  const outPoint = useEditorStore(selectActiveTimelineOutPoint)
  
  const setInPoint = useCallback((updater: (prev: number | null) => number | null) => {
    const currentInPoint = selectActiveTimelineInPoint(getEditorState())
    actions.setTimelineInPoint(updater(currentInPoint))
  }, [actions, getEditorState])
  
  const setOutPoint = useCallback((updater: (prev: number | null) => number | null) => {
    const currentOutPoint = selectActiveTimelineOutPoint(getEditorState())
    actions.setTimelineOutPoint(updater(currentOutPoint))
  }, [actions, getEditorState])
  
  // Dragging IN/OUT markers with mouse
  const [draggingMarker, setDraggingMarker] = useState<'timelineIn' | 'timelineOut' | null>(null)
  const draggingMarkerRef = useRef(draggingMarker)
  draggingMarkerRef.current = draggingMarker
  const markerDragOriginRef = useRef<'timeline' | 'scrubbar' | null>(null)
  const inPointRef = useRef(inPoint)
  inPointRef.current = inPoint
  const outPointRef = useRef(outPoint)
  outPointRef.current = outPoint

  // Clip properties panel collapsible sections

  // Resizable layout
  const leftPanelResizeRef = useRef<PanelImperativeHandle | null>(null)
  const timelinePanelResizeRef = useRef<PanelImperativeHandle | null>(null)
  const assetsPanelResizeRef = useRef<PanelImperativeHandle | null>(null)
  const assetsPanelActionsRef = useRef<VideoEditorAssetsPanelHandle | null>(null)
  const sourceMonitorActionsRef = useRef<VideoEditorSourceMonitorHandle | null>(null)
  const programMonitorActionsRef = useRef<ProgramMonitorHandle | null>(null)
  // JKL shuttle speed: -8, -4, -2, -1, 0, 1, 2, 4, 8

  // Timeline tab UI state
  // Open timeline tabs — only these appear in the tab bar above the timeline.
  // All timelines are always visible in the library panel on the left.
  
  // Dragging state
  const timelineRef = useRef<HTMLDivElement>(null)
  const trackContainerRef = useRef<HTMLDivElement>(null)
  const trackHeadersRef = useRef<HTMLDivElement>(null)
  const rulerScrollRef = useRef<HTMLDivElement>(null)
  const centerOnPlayheadRef = useRef(false) // Flag: center view on playhead after next zoom change
  const initialPanelDefaultsRef = useRef<{
    leftPanelWidth: number
    timelineHeight: number
    assetsHeight: number | string
  } | null>(null)
  if (!initialPanelDefaultsRef.current) {
    initialPanelDefaultsRef.current = {
      leftPanelWidth: layout.leftPanelWidth,
      timelineHeight: layout.timelineHeight,
      assetsHeight: layout.assetsHeight > 0 ? layout.assetsHeight : '60%',
    }
  }

  // --- Performance refs: allow the rAF playback loop to sync video directly ---
  // These mirror React state so the hot loop doesn't depend on re-renders.
  const playbackTimeRef = useRef(0)            // authoritative time during playback
  // Playback-time taps.  Children push a (time) => void here; the engine calls
  // every one of them once per animation frame.  Refs, never state — pushing a
  // subscriber must not re-render the editor.
  const playbackTimeSubscriberRef = useRef<Array<(time: number) => void>>([])
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  
  // Only sync ref ← state when NOT playing (during playback, ref is authoritative)
  useEffect(() => { if (!isPlaying) playbackTimeRef.current = currentTime }, [currentTime, isPlaying])
  
  const applyLayoutToPanels = useCallback((nextLayout: EditorLayout) => {
    leftPanelResizeRef.current?.resize(nextLayout.leftPanelWidth)
    // #95: an explicit resize() call expands a collapsed Panel — skip it while the
    // Editor toggle is closed so this (initial-layout / layout-menu) pass doesn't
    // silently reopen the timeline out from under the toggle's own state.
    if (!centerContent || editorOpen) {
      timelinePanelResizeRef.current?.resize(nextLayout.timelineHeight)
    }
    if (nextLayout.assetsHeight > 0) {
      assetsPanelResizeRef.current?.resize(nextLayout.assetsHeight)
    }
  }, [centerContent, editorOpen])

  const updateLayoutField = useCallback((
    field: 'leftPanelWidth' | 'rightPanelWidth' | 'timelineHeight' | 'assetsHeight',
    inPixels: number,
  ) => {
    const value = Math.round(inPixels)
    const currentLayout = selectLayout(getEditorState())
    if (currentLayout[field] === value) return
    const next = { ...currentLayout, [field]: value }
    saveLayout(next)
    actions.setLayout(next)
  }, [actions, getEditorState])

  const handleApplyLayout = useCallback((nextLayout: EditorLayout) => {
    actions.setLayout(nextLayout)
    saveLayout(nextLayout)
    requestAnimationFrame(() => applyLayoutToPanels(nextLayout))
  }, [actions, applyLayoutToPanels])
  
  const handleResetLayout = useCallback(() => {
    const nextLayout = { ...DEFAULT_LAYOUT }
    actions.resetLayout()
    saveLayout(nextLayout)
    requestAnimationFrame(() => applyLayoutToPanels(nextLayout))
  }, [actions, applyLayoutToPanels])

  const hasAppliedInitialLayoutRef = useRef(false)
  useLayoutEffect(() => {
    if (hasAppliedInitialLayoutRef.current) return
    hasAppliedInitialLayoutRef.current = true
    const currentLayout = selectLayout(getEditorState())
    requestAnimationFrame(() => applyLayoutToPanels(currentLayout))
  }, [applyLayoutToPanels, getEditorState])


  const { subtitleFileInputRef, handleImportSrt, handleExportSrt } = useSubtitleImportExport()
  const { handleExportTimelineXml } = useTimelineXmlExport()
  // H-RUN-52: the menus' door to THE package — a failure is said out loud, never swallowed.
  const exportPackageFromMenu = useCallback(() => {
    handleExportTimelineXml()
      .then((r) => appToast.success('Package exported', `${r.fileName} → the browser's Downloads folder. Unzip it, then open the .xml in Premiere or DaVinci.`, 'Export'))
      .catch((e: unknown) => appToast.error('Package export failed', e instanceof Error ? e.message : String(e), 'Export'))
  }, [handleExportTimelineXml])
  const selectedGapRef = useRef<{ trackIndex: number; startTime: number; endTime: number } | null>(null)
  const gapGenerateModeRef = useRef<'text-to-video' | 'image-to-video' | 'text-to-image' | null>(null)
  const clearSelectedGapRef = useRef<() => void>(() => {})
  const closeSelectedGapRef = useRef<() => void>(() => {})

  const openSourceAsset = useCallback((asset: Asset, opts?: { initialTime?: number; resetMarks?: boolean }) => {
    actions.setShowSourceMonitor(true)
    actions.setActiveFocusArea('source')
    if (sourceMonitorActionsRef.current) {
      sourceMonitorActionsRef.current.openAsset(asset, opts)
      return
    }
    requestAnimationFrame(() => sourceMonitorActionsRef.current?.openAsset(asset, opts))
  }, [actions])

  const pauseSourceMonitor = useCallback(() => {
    sourceMonitorActionsRef.current?.pause()
  }, [])

  const handleActivateSourceFocus = useCallback(() => {
    actions.setActiveFocusArea('source')
  }, [actions])

  const handleActivateTimelineFocus = useCallback(() => {
    actions.setActiveFocusArea('timeline')
  }, [actions])

  const handleSourcePreviewLayoutChanged = useCallback((nextLayout: Record<string, number>) => {
    const nextSourceSplit = nextLayout['editor-source-monitor-panel']
    if (typeof nextSourceSplit !== 'number') return
    if (Math.abs(selectSourceSplitPercent(getEditorState()) - nextSourceSplit) < 0.1) return
    actions.setSourceSplitPercent(nextSourceSplit)
  }, [actions, getEditorState])

  const handleProgramMonitorMarkerDrag = useCallback((v: React.SetStateAction<'timelineIn' | 'timelineOut' | null>) => {
    markerDragOriginRef.current = 'scrubbar'
    setDraggingMarker(v)
  }, [])

  const handleActivateTimelinePanelFocus = useCallback(() => {
    if (selectActiveFocusArea(getEditorState()) !== 'timeline') {
      pauseSourceMonitor()
      actions.setActiveFocusArea('timeline')
    }
  }, [actions, getEditorState, pauseSourceMonitor])

  useEffect(() => {
    if (isPlaying) pauseSourceMonitor()
  }, [isPlaying, pauseSourceMonitor])
  const { fileInputRef, handleImportFile, openImport } = useEditorMediaImport({
    currentProjectId,
  })


  const selectedClip = useEditorStore(selectSelectedClipForProperties)
  const totalDuration = useEditorStore(selectTotalDuration)
  const pixelsPerSecond = useEditorStore(selectPixelsPerSecond)

  // Global mousemove/mouseup for dragging IN/OUT markers
  useEffect(() => {
    if (!draggingMarker) return

    const handleMouseMove = (e: MouseEvent) => {
      const marker = draggingMarkerRef.current
      if (!marker) return

      if (marker === 'timelineIn' || marker === 'timelineOut') {
        let time = 0
        const origin = markerDragOriginRef.current
        const rulerEl = timelineRef.current
        const progScrub = document.getElementById('program-scrub-bar')
        if (origin === 'scrubbar' && progScrub) {
          const rect = progScrub.getBoundingClientRect()
          const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
          time = pct * totalDuration
        } else if (rulerEl) {
          const rect = rulerEl.getBoundingClientRect()
          const scrollLeft = rulerScrollRef.current?.scrollLeft ?? 0
          const px = e.clientX - rect.left + scrollLeft
          time = Math.max(0, px / pixelsPerSecond)
        } else if (progScrub) {
          const rect = progScrub.getBoundingClientRect()
          const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
          time = pct * totalDuration
        }
        if (marker === 'timelineIn' && outPointRef.current !== null) {
          time = Math.min(time, outPointRef.current - 0.01)
        }
        if (marker === 'timelineOut' && inPointRef.current !== null) {
          time = Math.max(time, inPointRef.current + 0.01)
        }
        time = Math.max(0, Math.min(time, totalDuration))
        if (marker === 'timelineIn') {
          setInPoint(() => time)
        } else {
          setOutPoint(() => time)
        }
      }
    }

    const handleMouseUp = () => {
      markerDragOriginRef.current = null
      setDraggingMarker(null)
    }

    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)
    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [draggingMarker, pixelsPerSecond, totalDuration, setInPoint, setOutPoint])

  // Dynamic minimum zoom: at min zoom the whole timeline fits in view
  // Falls back to 0.05 if container isn't mounted yet
  const getMinZoom = useCallback(() => {
    const container = trackContainerRef.current
    if (!container || totalDuration <= 0) return 0.05
    const containerWidth = container.clientWidth - 20
    return Math.min(0.5, Math.max(0.01, containerWidth / (totalDuration * 100)))
  }, [totalDuration])
  const getMinZoomRef = useRef(getMinZoom)
  getMinZoomRef.current = getMinZoom
  
  const hasMountedRef = useRef(false)
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true
      return
    }
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)
    autoSaveTimerRef.current = setTimeout(() => {
      saveProject(updatedProject(currentProjectRef.current, editorModelRef.current))
    }, AUTOSAVE_DELAY)

    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)
    }
  }, [editorModel, saveProject])

  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)
      saveProject(updatedProject(currentProjectRef.current, editorModelRef.current))
    }
  }, [saveProject])
  
  // --- Core timeline logic ---

  const deleteAssetActionRef = useRef<() => void>(() => {})
  const sourceDispatchRef = useRef<(action: SourceKeyboardAction) => void>(() => {})
  const sourcePauseRef = useRef<() => void>(() => {})
  const fitToViewRef = useRef<() => void>(() => {})
  // Story Town (Premiere parity): keyboard actions that live outside the editor store.
  const trackHeightsRef = useRef<((which: 'video' | 'audio' | 'all', delta: number | 'max' | 'min') => void) | null>(null)
  const kbExtraRef = useRef<{
    importMedia?: () => void
    exportMedia?: () => void
    toggleTimeline?: () => void
    toggleProgramMonitor?: () => void
    trackHeights?: (which: 'video' | 'audio' | 'all', delta: number | 'max' | 'min') => void
  }>({})
  const toggleFullscreenRef = useRef<() => void>(() => {})
  const insertEditRef = useRef<() => void>(() => {})
  const overwriteEditRef = useRef<() => void>(() => {})
  const matchFrameRef = useRef<() => void>(() => {})
  

  // Regeneration hook (state + logic extracted)
  const {
    regeneratingAssetId,
    handleRegenerate, handleCancelRegeneration,
    regenerationPreError, dismissRegenerationPreError,
  } = useRegeneration({
    projectId: currentProjectId,
    regenGenerate, regenGenerateImage,
    regenVideoPath, regenImagePath,
    isRegenerating,
    regenCancel, regenReset, regenError,
    shouldVideoGenerateWithLtxApi,
  })
  const canUseIcLora = !forceApiGenerations
  sourceDispatchRef.current = (action) => sourceMonitorActionsRef.current?.dispatchKeyboardAction(action)
  sourcePauseRef.current = () => sourceMonitorActionsRef.current?.pause()
  
  // Story Town (Premiere parity): wire the outside-the-store keyboard actions every render.
  kbExtraRef.current = {
    importMedia: openImport,
    exportMedia: () => actions.openExportModal(),
    toggleTimeline: centerContent ? () => setEditorOpen(v => !v) : undefined,
    toggleProgramMonitor: centerContent ? () => setCenterView(v => (v === 'canvas' ? 'preview' : 'canvas')) : undefined,
    trackHeights: (which, delta) => trackHeightsRef.current?.(which, delta),
  }

  // Story Town (2026-10-16): the right-click menus' tools, shared through context so LTX's
  // menu components don't need new props threaded through them.
  const clipAi = useClipAi()
  const currentTimeRef = useRef(0)
  currentTimeRef.current = currentTime
  const editorActionsApi = useEditorActions()
  const editorMenus: EditorMenusApi = {
    ...clipAi,
    importMedia: openImport,
    toggleMonitor: () => setCenterView(v => (v === 'canvas' ? 'preview' : 'canvas')),
    toggleFullscreen: () => toggleFullscreenRef.current(),
    fitTimeline: () => fitToViewRef.current?.(),
    currentTime: () => currentTimeRef.current,
    // Does a usable In/Out marker pair overlap this clip? The editor keeps ONE pair (no marker
    // list), so "At my markers" is greyed WITH this reason when it returns false (house rule).
    hasMarkersFor: (clipId: string) => {
      const st = getEditorState()
      const tl = selectActiveTimeline(st)
      const clip = tl?.clips.find(c => c.id === clipId)
      if (!clip) return false
      const inP = selectActiveTimelineInPoint(st), outP = selectActiveTimelineOutPoint(st)
      return inP != null && outP != null && outP - inP >= 0.1
        && inP < clip.startTime + clip.duration && outP > clip.startTime
    },
    // Segments: "Make a shot for this sound" — over the In/Out stretch if one is marked inside
    // this sound clip, else the whole clip. The new segment opens in Muybridge.
    segmentFromSound: (clipId: string) => {
      const st = getEditorState()
      const tl = selectActiveTimeline(st)
      const clip = tl?.clips.find(c => c.id === clipId)
      if (!tl || !clip) return
      const inP = selectActiveTimelineInPoint(st), outP = selectActiveTimelineOutPoint(st)
      const inside = inP != null && outP != null && outP - inP >= 0.5 && inP < clip.startTime + clip.duration && outP > clip.startTime
      const seg = useSegments.getState()
      const r = segmentFromSound({
        timelineId: tl.id, tracks: tl.tracks, clips: tl.clips, segments: seg.segments, audioClip: clip,
        range: inside ? { start: inP!, end: outP! } : undefined,
      })
      if (!r.ok) { useToastStore.getState().showToast(r.error, 'warning'); return }
      seg.add(r.segment); seg.open(r.segment.id)
      window.dispatchEvent(new CustomEvent('storytown:open-segment', { detail: r.segment.id }))
    },
    // Create shots (2026-10-20): cut a sound clip → plan pieces → lock + new track + pieces + segments
    // ONE action, two doors: the right-click menu calls this through EditorMenusContext, and the AD
    // calls the SAME function through the muybridge-handle `createShots` handle (registered below).
    // It returns a result so the AD can report the exact reason instead of a silent no-op.
    createShots: (clipId: string, mode: 'every' | 'even' | 'markers', opts?: { seconds?: number; count?: number }): CreateShotsResult => {
      const st = getEditorState()
      const tl = selectActiveTimeline(st)
      const clip = tl?.clips.find(c => c.id === clipId)
      if (!tl || !clip) {
        const error = 'That sound clip is no longer on the timeline.'
        useToastStore.getState().showToast(error, 'warning')
        return { ok: false, error }
      }
      if (clip.type !== 'audio') {
        const error = 'Only sound clips can be turned into shots.'
        useToastStore.getState().showToast(error, 'warning')
        return { ok: false, error }
      }
      // Markers: the editor keeps ONE In/Out pair (no marker list). Relative to the clip start.
      const inP = selectActiveTimelineInPoint(st)
      const outP = selectActiveTimelineOutPoint(st)
      const markers = inP != null && outP != null && outP - inP >= 0.1
        ? { inPoint: inP - clip.startTime, outPoint: outP - clip.startTime }
        : null
      // Plan the pieces (pure). count is only meaningful for 'even'; default is BOTH 3.5 s-safe and
      // long enough to make a video from (MIN_A2V_HANDOFF_SEC), so "N even pieces" gives a valid cut
      // out of the box and 2 is reserved for outright failures.
      const plan = planSoundPieces({
        clipStart: clip.startTime,
        clipDuration: clip.duration,
        mode,
        seconds: opts?.seconds,
        count: mode === 'even' ? (opts?.count ?? DEFAULT_EVEN_COUNT) : undefined,
        markers,
      })
      // Greyed-but-visible with a reason (house rule): "At my markers" needs markers.
      if (!plan.ok && plan.needsMarkers) {
        useToastStore.getState().showToast(GREY_MARKERS_REASON, 'warning')
        return { ok: false, error: GREY_MARKERS_REASON }
      }
      if (!plan.ok) {
        useToastStore.getState().showToast(plan.error, 'warning')
        return { ok: false, error: plan.error }
      }
      // Mint each piece's clip id up front (identity by id, never by position) so each shot can be
      // wired to THAT piece's clip. The action uses these ids verbatim.
      const pieces = plan.pieces.map(p => ({ id: newClipId(), start: p.start, duration: p.duration }))
      // Editor: lock + new track + pieces (one undo step).
      editorActionsApi.createShotsFromSoundClip({ clipId, pieces })
      // Segments: for each piece, LINK a free shot already at that spot instead of making a new one
      // (owner: "there were already overlays on the video tracks — those are the pictures. … if it
      // matches, just link them. If there is nothing, create the cards."). A link keeps the shot's
      // prompt/keys/model and just points its music at THIS piece (card law #5: by piece clip id).
      const seg = useSegments.getState()
      const newTl = selectActiveTimeline(getEditorState())
      if (!newTl) return { ok: false, error: 'The timeline closed before the shots could be made.' }
      // Pure: which free segment (empty/failed, not already claimed) best covers each piece.
      const existing = useSegments.getState().segments.filter(s => s.timelineId === newTl.id)
      const match = matchPieceToExisting(pieces, existing)
      const made: string[] = []
      const linked: string[] = []
      const linkedBeforeSnapshots: { id: string; snapshot: NonNullable<ReturnType<typeof shotSnapshotOf>> }[] = []
      const skipped: string[] = []
      const warnings: string[] = []
      for (const p of pieces) {
        const pieceClip = newTl.clips.find(c => c.id === p.id)
        if (!pieceClip) continue
        const segId = match.get(p.id)
        if (segId) {
          // LINK, don't create: rewrite that shot's job/source/span in place, keep everything else.
          const target = useSegments.getState().segments.find(s => s.id === segId)
          if (target) {
            // Snapshot BEFORE the update (t_c49742f2: Ctrl+Z must restore the before-state, not the linked state)
            const before = shotSnapshotOf(segId)
            const next = linkPieceToSegment(target, {
              ...p,
              clipId: p.id,
              assetId: pieceClip.assetId ?? undefined,
              sourceIn: soundSourceIn(pieceClip),
            })
            seg.update(segId, next)
            if (before) linkedBeforeSnapshots.push({ id: segId, snapshot: before })
            if (next.mediaWarning) warnings.push(next.mediaWarning)
            linked.push(segId)
          } else {
            skipped.push(`shot ${segId} vanished before it could be linked`)
          }
        } else {
          const segR = segmentFromSound({
            timelineId: newTl.id,
            tracks: newTl.tracks,
            clips: newTl.clips,
            segments: useSegments.getState().segments,
            audioClip: pieceClip,
          })
          if (segR.ok) {
            seg.add(segR.segment)
            made.push(segR.segment.id)
          } else {
            skipped.push(segR.error ?? 'unknown reason')
          }
        }
      }
      // Storyboard pictures → first frames (owner rule 2026-10-21, THE priority): piece 1 gets
      // storyboard picture 1, piece 2 picture 2… in STORY order. The picture becomes that shot's
      // FIRST FRAME (firstKey — a durable MediaKey, never blob:). Identity by id (shot-N), never
      // array position. More pieces than pictures → extra boxes stay empty; more pictures →
      // leftovers stay on the canvas. Pictures already used as some shot's first frame are skipped.
      const storyboard = getStoryboardPictures()
      let linkedPictures = 0
      let withoutPicture = 0
      if (storyboard) {
        const pair = pairPiecesWithPictures(
          pieces.map(p => ({ id: p.id, start: p.start })),
          storyboard.pictures.map(pic => ({ id: pic.id, key: pic.key })),
          new Set(useSegments.getState().segments.map(s => s.firstKey).filter((k): k is string => !!k)),
        )
        for (const [pieceId, { pictureId, key }] of pair) {
          const targetId = [...linked, ...made].find(id => {
            const s = useSegments.getState().segments.find(x => x.id === id)
            return s?.source?.clipId === pieceId
          })
          if (!targetId) continue
          const target = useSegments.getState().segments.find(s => s.id === targetId)
          // Never overwrite a first frame someone already set (Properties / a previous pairing).
          if (!target || target.firstKey) continue
          seg.update(targetId, { firstKey: key, pictureId })
          linkedPictures++
        }
        withoutPicture = (linked.length + made.length) - linkedPictures
      } else {
        // Canvas not open / no handle: warn loudly, but the shots are still made (house law).
        useToastStore.getState().showToast(
          'Muybridge is not open — the shots were made, but no first-frame pictures could be linked.',
          'warning',
        )
      }
      // Loud (house law): a picture placeholder that couldn't become the linked shot's first frame.
      if (warnings.length) {
        useToastStore.getState().showToast(warnings[0], 'warning')
      }
      // Both numbers, always (owner rule): how many pictures became first frames, how many shots still
      // have no picture yet.
      if (linkedPictures > 0 || withoutPicture > 0) {
        useToastStore.getState().showToast(
          `Linked ${linkedPictures} picture${linkedPictures === 1 ? '' : 's'} to ${linkedPictures} shot${linkedPictures === 1 ? '' : 's'}, ${withoutPicture} shot${withoutPicture === 1 ? ' has' : 's have'} no picture yet.`,
          'info',
        )
      }
      // Loud, never silent (house law): say how many pieces got no shot, and why.
      if (skipped.length) {
        useToastStore.getState().showToast(`${skipped.length} piece${skipped.length === 1 ? '' : 's'} got no shot: ${skipped[0]}`, 'warning')
      }
      // Open the first shot of the batch in Muybridge (same door the AD uses) — linked or new.
      const batch = [...linked, ...made]
      const allSegs = useSegments.getState().segments
      const firstOfBatch = allSegs
        .filter(s => batch.includes(s.id))
        .sort((a, b) => a.start - b.start)[0]
      if (firstOfBatch) {
        seg.open(firstOfBatch.id)
        window.dispatchEvent(new CustomEvent('storytown:open-segment', { detail: firstOfBatch.id }))
      }
      // Both numbers, always (linked = shots that already existed here; created = the gaps).
      useToastStore.getState().showToast(
        `Linked ${linked.length} existing shot${linked.length === 1 ? '' : 's'}, created ${made.length} new — track locked, pieces on a new muted track.`,
        'info',
      )
      // Push undo entry for Ctrl+Z (t_c68976c0): remove new shots, restore linked ones.
      const st2 = getEditorState()
      const editorDepth = st2.history.undoStack.length
      const restoreSnapshots = linkedBeforeSnapshots.map(x => x.snapshot)
      pushCreateShotsUndo(made, restoreSnapshots, editorDepth)
      // The AD tool's contract is "segment ids this call put on the timeline" — linked shots now
      // hold a piece too, so both go back (the AD names them / opens the first).
      return { ok: true, createdSegmentIds: batch }
    },
  }
  // The AD door (2026-10-20): the SAME createShots above, exposed to the assistant director so
  // "cut the music into shots" and the right-click menu are one action, not two. Registered only
  // while Story Town hosts the editor; the AD tool says "Muybridge is not open" when it's null.
  const createShotsRef = useRef(editorMenus.createShots)
  createShotsRef.current = editorMenus.createShots
  useEffect(() => {
    if (!centerContent) return
    registerCreateShots((clipId, mode, opts) => createShotsRef.current(clipId, mode, opts))
    return () => registerCreateShots(null)
  }, [centerContent])
  // AD-DOOR-3: the AD's export / import / replace / insert-overwrite door — the SAME File / Edit / clip-menu
  // functions (media-export-door.ts). Hooks go through a ref so the door never holds a stale closure.
  const mediaHooksRef = useRef<MediaExportHooks>({ exportEditPackage: handleExportTimelineXml, openImport, replaceFromDisk: clipAi.replaceFromDisk })
  mediaHooksRef.current = { exportEditPackage: handleExportTimelineXml, openImport, replaceFromDisk: clipAi.replaceFromDisk }
  useEffect(() => {
    if (!centerContent) return
    registerMediaExportDoor(makeMediaExportDoor(getEditorState, actions, {
      exportEditPackage: (opts) => mediaHooksRef.current.exportEditPackage(opts),
      openImport: () => mediaHooksRef.current.openImport(),
      replaceFromDisk: (clipId) => mediaHooksRef.current.replaceFromDisk(clipId),
    }))
    return () => registerMediaExportDoor(null)
  }, [centerContent, getEditorState, actions])
  const [monitorMenu, setMonitorMenu] = useState<{ x: number; y: number; empty: boolean } | null>(null)
  useEffect(() => {
    if (!monitorMenu) return
    const close = () => setMonitorMenu(null)
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', close)
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', close) }
  }, [monitorMenu])

  // ONE action, TWO doors: the top menus run the key's own command through this (buildMenuDefinitions runKey).
  const runEditorKey = useEditorKeyboard({
    refs: {
      kbLayoutRef,
      isKbEditorOpenRef,
      getState: getEditorState,
      playbackTimeRef,
      sourceDispatchRef,
      sourcePauseRef,
      centerOnPlayheadRef,
      getMinZoomRef,
      gapGenerateModeRef,
      clearSelectedGapRef,
      closeSelectedGapRef,
      fitToViewRef,
      toggleFullscreenRef,
      insertEditRef,
      overwriteEditRef,
      matchFrameRef,
      extraRef: kbExtraRef,
    },
    context: {
      deleteAssetActionRef,
    },
  })
  
  // Playback engine (extracted hook)
  // Story Town: playback DOM sync runs from ONE place — this per-frame sink list,
  // not the store.  The monitor (frames + timecode) and the timeline (playhead +
  // timecode) register here, so playing never re-renders a big component.
  usePlaybackEngine({
    playbackTimeRef,
    timeSinks: playbackTimeSubscriberRef,
  })

  usePlaybackAudioSync({
    playbackTimeRef,
  })

  deleteAssetActionRef.current = () => {
    assetsPanelActionsRef.current?.deleteAsset()
  }
  
  insertEditRef.current = () => sourceDispatchRef.current('edit.insertEdit')
  overwriteEditRef.current = () => sourceDispatchRef.current('edit.overwriteEdit')

  // --- Match Frame: load clip under playhead into source monitor at corresponding frame ---
  const handleMatchFrame = useCallback(() => {
    const editorState = getEditorState()
    const ct = selectCurrentTime(editorState)
    const timelineClips = selectClips(editorState)
    const currentSelectedClipIds = selectSelectedClipIds(editorState)
    // Find clips under the playhead
    const clipsUnderPlayhead = timelineClips.filter(c =>
      ct >= c.startTime && ct < c.startTime + c.duration &&
      (c.type === 'video' || c.type === 'audio' || c.type === 'image')
    )
    if (clipsUnderPlayhead.length === 0) return

    // Prefer the selected clip if it's under the playhead, otherwise pick the topmost (lowest trackIndex = highest video track)
    let targetClip = clipsUnderPlayhead.find(c => currentSelectedClipIds.has(c.id))
    if (!targetClip) {
      targetClip = clipsUnderPlayhead.sort((a, b) => a.trackIndex - b.trackIndex)[0]
    }

    // Find the source asset
    const asset = selectLiveAssetForClip(editorState, targetClip)
    if (!asset) return

    // Compute source time accounting for trim and speed
    const clipOffset = ct - targetClip.startTime
    const speed = targetClip.speed || 1
    let srcTime: number
    if (targetClip.reversed) {
      const assetDuration = asset.duration || targetClip.duration
      srcTime = assetDuration - (targetClip.trimEnd || 0) - clipOffset * speed
    } else {
      srcTime = (targetClip.trimStart || 0) + clipOffset * speed
    }
    srcTime = Math.max(0, Math.min(srcTime, asset.duration || Infinity))

    openSourceAsset(asset, { initialTime: srcTime, resetMarks: true })
  }, [getEditorState, openSourceAsset])
  matchFrameRef.current = handleMatchFrame

  const handleTimelineTabContextMenu = (e: React.MouseEvent, timelineId: string) => {
    e.preventDefault()
    window.dispatchEvent(new CustomEvent('video-editor:open-timeline-menu', {
      detail: { timelineId, x: e.clientX, y: e.clientY },
    }))
  }
  
  // Extract a frame from a clip at the current playhead position
  // Returns a file:// URL (videos: extracted via ffmpeg, images: already on disk)
  const extractCurrentFrame = useCallback(async (clip: TimelineClip): Promise<string | null> => {
    try {
      const editorState = getEditorState()
      const clipPath = selectClipPath(editorState, clip)
      if (!clipPath) return null

      if (clip.type === 'video') {
        const seekTime = Math.max(0, selectCurrentTime(editorState) - clip.startTime) * clip.speed + clip.trimStart
        const result = await window.electronAPI.extractVideoFrame({ videoPath: clipPath, seekTime, width: 1024, quality: 2 })
        return result.path
      }
      return clipPath
    } catch (err) {
      logger.error(`Failed to extract frame: ${err}`)
      return null
    }
  }, [getEditorState])

  // Capture a frame and send to Gen Space for video generation (I2V)
  const handleCaptureFrameForVideo = useCallback(async (clip: TimelineClip) => {
    const framePath = await extractCurrentFrame(clip)
    if (!framePath) return
    setGenSpaceEditMode('video')
    setGenSpaceEditImagePath(framePath)
    setCurrentTab('gen-space')
  }, [extractCurrentFrame, setGenSpaceEditImagePath, setGenSpaceEditMode, setCurrentTab])

  // Send an image clip directly to Gen Space I2V mode
  const handleCreateVideoFromImage = useCallback((clip: TimelineClip) => {
    const imagePath = selectClipPath(getEditorState(), clip)
    if (!imagePath) return
    setGenSpaceEditMode('video')
    setGenSpaceEditImagePath(imagePath)
    setCurrentTab('gen-space')
  }, [getEditorState, setCurrentTab, setGenSpaceEditImagePath, setGenSpaceEditMode])

  // Navigate to Gen Space with audio pre-populated for A2V
  const handleCreateVideoFromAudio = useCallback((clip: TimelineClip) => {
    const audioPath = selectClipPath(getEditorState(), clip)
    if (!audioPath) return
    setGenSpaceAudioPath(audioPath)
    setCurrentTab('gen-space')
  }, [getEditorState, setCurrentTab, setGenSpaceAudioPath])

  const handleRetakeClip = useCallback((clip: TimelineClip) => {
    const liveAsset = selectLiveAssetForClip(getEditorState(), clip)
    if (!liveAsset) return

    const takeIndex = clip.takeIndex ?? liveAsset.activeTakeIndex
    let takePath = liveAsset.path
    if (liveAsset.takes && liveAsset.takes.length > 0 && takeIndex !== undefined) {
      const idx = Math.max(0, Math.min(takeIndex, liveAsset.takes.length - 1))
      takePath = liveAsset.takes[idx].path
    }

    const linkedIds = new Set(clip.linkedClipIds || [])
    linkedIds.add(clip.id)

    setGenSpaceRetakeSource({
      videoPath: takePath,
      clipId: clip.id,
      assetId: liveAsset.id,
      linkedClipIds: [...linkedIds],
      duration: clip.duration || liveAsset.duration,
    })
    setCurrentTab('gen-space')
  }, [getEditorState, setCurrentTab, setGenSpaceRetakeSource])

  const handleICLoraClip = useCallback((clip: TimelineClip) => {
    if (!canUseIcLora) return
    const liveAsset = selectLiveAssetForClip(getEditorState(), clip)
    if (!liveAsset) return

    const takeIndex = clip.takeIndex ?? liveAsset.activeTakeIndex
    let takePath = liveAsset.path
    if (liveAsset.takes && liveAsset.takes.length > 0 && takeIndex !== undefined) {
      const idx = Math.max(0, Math.min(takeIndex, liveAsset.takes.length - 1))
      takePath = liveAsset.takes[idx].path
    }

    const linkedIds = new Set(clip.linkedClipIds || [])
    linkedIds.add(clip.id)

    setGenSpaceIcLoraSource({
      videoPath: takePath,
      clipId: clip.id,
      assetId: liveAsset.id,
      linkedClipIds: [...linkedIds],
    })
    setCurrentTab('gen-space')
  }, [canUseIcLora, getEditorState, setCurrentTab, setGenSpaceIcLoraSource])

  // Populate fullscreen ref for keyboard handler
  toggleFullscreenRef.current = () => {
    programMonitorActionsRef.current?.toggleFullscreen()
  }

  
  // Menu bar definitions (extracted)
  const menuDefinitions: MenuDefinition[] = useBuildMenuDefinitions({
    kbLayout,
    fileInputRef, openImport, trackHeightsRef, subtitleFileInputRef, playbackTimeRef,
    handleExportTimelineXml: exportPackageFromMenu, handleExportSrt,
    handleInsertEdit: () => insertEditRef.current(),
    handleOverwriteEdit: () => overwriteEditRef.current(),
    handleMatchFrame: () => matchFrameRef.current(),
    setKbEditorOpen,
    fitToViewRef,
    canUseIcLora, onICLoraClip: handleICLoraClip,
    handleResetLayout,
    muybridge: !!centerContent,
    runKey: runEditorKey,
  })

  const renderProgramMonitorPane = (showHeader: boolean) => (
    <div
      className={`flex h-full min-h-0 min-w-0 flex-col ${activeFocusArea === 'timeline' ? 'ring-2 ring-blue-500 ring-inset' : ''}`}
      onMouseDown={handleActivateTimelineFocus}
    >
      {showHeader && (
        <div className="h-7 bg-zinc-900 border-b border-zinc-800 flex items-center px-3 flex-shrink-0">
          <span className="text-[11px] font-semibold text-zinc-400 tracking-wide">Timeline Viewer</span>
        </div>
      )}
      <ProgramMonitor
        ref={programMonitorActionsRef}
        playbackTimeRef={playbackTimeRef}
        playbackTimeSubscriberRef={playbackTimeSubscriberRef}
        setDraggingMarker={handleProgramMonitorMarkerDrag}
        kbLayout={kbLayout}
      />
    </div>
  )

  // --- Render ---
  
  // Properties content — shown in the full-height Properties bar on the left of the work area
  // (PropertiesBar, 2026-11-09: owner "make it a full side bar"; it used to be a 300px drawer inside
  // the timeline). Story Town: an open shot / sound (segment) shows its settings here — the card stays light.
  // PROPERTIES = ONE place for EVERY card (owner GO 2026-11-14, stores/card-panel-store.ts): a canvas SELECT only
  // follows (never opens); a double-click / the shot's own doors ask to OPEN (`openSeq` bumps). The ONE toggle is the
  // Properties button + Shift+5 (isPropertiesKey). A shot / sound shows SegmentSettings; every other kind is drawn by
  // the canvas's CardPanelHost into `setPanelSlot`'s element.
  const openSegmentId = useSegments(st => st.openId)
  const openSegmentExists = useSegments(st => !!st.openId && st.segments.some(x => x.id === st.openId))
  const panelOpenSeq = useCardPanel(st => st.openSeq)
  const panelCard = useCardPanel(st => (st.node && st.node.type !== 'segmentNode' ? st.node.id : null))
  const setPanelSlot = useCardPanel(st => st.setSlot)
  useEffect(() => {
    if (centerContent && panelOpenSeq) actions.setShowPropertiesPanel(true)
  }, [panelOpenSeq, centerContent]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!centerContent) return
    const onKey = (e: KeyboardEvent) => {
      if (!isPropertiesKey(e)) return
      const t = e.target as HTMLElement | null
      if (t?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      e.preventDefault()
      actions.setShowPropertiesPanel(!showPropertiesPanel)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [centerContent, showPropertiesPanel]) // eslint-disable-line react-hooks/exhaustive-deps
  const propertiesContent = centerContent && openSegmentId && openSegmentExists ? (
    <SegmentSettings segmentId={openSegmentId} />
  ) : centerContent && panelCard ? (
    <div ref={setPanelSlot} className="st-card-panel-slot" data-panel-slot="" />
  ) : (
    <>
      {selectedSubtitleId && selectedClipIds.size === 0 && (() => {
        const selectedSub = subtitles.find(s => s.id === selectedSubtitleId)
        if (!selectedSub) return null
        return <SubtitlePropertiesPanel />
      })()}
      {selectedClip ? (
        <ClipPropertiesPanel onCreateVideoFromImage={handleCreateVideoFromImage} />
      ) : !selectedSubtitleId ? (
        <div className="h-full flex flex-col items-center justify-center text-zinc-600 text-[12px]">
          <span>No clip selected</span>
        </div>
      ) : null}
    </>
  )

  return (
    <EditorMenusContext.Provider value={centerContent ? editorMenus : null}>
    <div className="h-full flex flex-col overflow-hidden"
      onContextMenu={(e) => {
        // Story Town: no browser menu inside the editor (Back/Reload/Print are useless here) —
        // except in text fields, where copy/paste/spell-check matter.
        if (!centerContent) return
        const t = e.target as HTMLElement
        if (t.closest('input, textarea, [contenteditable="true"]')) return
        e.preventDefault()
      }}>
      {/* Menu Bar — hosted mode merges it into Story Town's top bar (one menu row, not two).
          ponytail: reuses the existing HeaderCenter portal rather than a new bridge store. */}
      {centerContent ? (
        <HeaderCenter>
          <MenuBar
            className="flex items-center select-none relative z-[60] h-full w-full"
            menus={menuDefinitions}
            // Story Town: no Layout menu here (an LTX-editor leftover; the owner 2026-10-17) — the
            // film's settings are one icon in the app header (FilmTopMenu, next to the Bin).
          />
        </HeaderCenter>
      ) : (
        <MenuBar
          menus={menuDefinitions}
          rightContent={(
            <VideoEditorLayoutMenu
              currentLayout={layout}
              onApplyLayout={handleApplyLayout}
              onResetLayout={handleResetLayout}
            />
          )}
        />
      )}
      {/* Main Content — [Properties bar | canvas + timeline]. The bar is in the flow: opening it pushes. */}
      <div className="flex-1 overflow-hidden min-h-0 flex">
        <PropertiesBar open={showPropertiesPanel} width={layout.rightPanelWidth}
          onWidth={px => updateLayoutField('rightPanelWidth', px)}>
          {propertiesContent}
        </PropertiesBar>
        <div className="flex-1 min-w-0 h-full">
        <Group orientation="horizontal" className="h-full w-full">
          {!centerContent && (<>
          <Panel
            id="editor-left-panel"
            panelRef={leftPanelResizeRef}
            defaultSize={initialPanelDefaultsRef.current.leftPanelWidth}
            minSize={LAYOUT_LIMITS.leftPanelWidth.min}
            maxSize={LAYOUT_LIMITS.leftPanelWidth.max}
            groupResizeBehavior="preserve-pixel-size"
            onResize={(size, _id, prev) => {
              if (!prev) return
              updateLayoutField('leftPanelWidth', size.inPixels)
            }}
          >
            <Group orientation="vertical" className="h-full">
              <Panel
                id="editor-assets-panel"
                panelRef={assetsPanelResizeRef}
                defaultSize={initialPanelDefaultsRef.current.assetsHeight}
                minSize={LAYOUT_LIMITS.assetsHeight.min}
                maxSize={LAYOUT_LIMITS.assetsHeight.max}
                groupResizeBehavior="preserve-pixel-size"
                onResize={(size, _id, prev) => {
                  if (!prev) return
                  updateLayoutField('assetsHeight', size.inPixels)
                }}
                className="min-h-0"
              >
                <VideoEditorAssetsPanel
                  ref={assetsPanelActionsRef}
                  openSourceAsset={openSourceAsset}
                  handleImportFile={handleImportFile}
                  openImport={openImport}
                  handleRegenerate={handleRegenerate}
                  handleCancelRegeneration={handleCancelRegeneration}
                  isRegenerating={isRegenerating}
                  regeneratingAssetId={regeneratingAssetId}
                  regenProgress={regenProgress}
                  regenStatusMessage={regenStatusMessage}
                />
              </Panel>
              <Separator className="h-1 flex-shrink-0 cursor-row-resize bg-transparent hover:bg-blue-500/40 active:bg-blue-500/60 transition-colors relative z-10" />
              <Panel minSize={LAYOUT_LIMITS.assetsHeight.min} className="min-h-0">
                <VideoEditorTimelineControlPanel
                  handleTimelineTabContextMenu={handleTimelineTabContextMenu}
                />
              </Panel>
            </Group>
          </Panel>
          <Separator className="w-1 flex-shrink-0 cursor-col-resize bg-transparent hover:bg-blue-500/40 active:bg-blue-500/60 transition-colors relative z-10" />
          </>)}
          <Panel id="editor-main-panel" className="min-w-0">
      {/* Main Editor Area */}
      <div className="h-full min-w-0 flex flex-col overflow-hidden">
        <Group orientation="vertical" className="h-full min-h-0">
        <Panel minSize={20} className="min-h-0">
        <div className="h-full min-h-0 flex flex-col">
        {/* Preview Area (optionally split into Clip Viewer + Timeline Viewer) */}
        <div className="flex-1 min-h-0 min-w-0 relative"
          onContextMenu={(e) => {
            // Story Town menu #5 — only on the monitors (the Muybridge canvas has its own node menu)
            if (!centerContent) return
            const t = e.target as HTMLElement
            if (t.closest('input, textarea, button, [contenteditable="true"]')) return
            // On the canvas only the empty horse screen gets a menu (Import); the node graph has its own.
            const onHorse = !!t.closest('.muybridge-empty')
            if (centerView === 'canvas' && !onHorse) return
            e.preventDefault()
            setMonitorMenu({ x: e.clientX, y: e.clientY, empty: onHorse })
          }}>
          {/* Story Town: linked footage needs the browser's OK again after a reload */}
          <FootageReconnectBar />
          {/* Canvas strip, left end. ponytail: was three inline React.CSSProperties objects,
              a workaround for the unlayered `*` reset that used to kill utility padding.
              That reset is gone, so this is plain CSS in the .muybridge-chrome-* vocabulary,
              on the same 12px inset as the render settings at the right end of the strip. */}
          {/* View switch moved to the bottom bar (2026-10-17): nothing floats over the canvas. */}
          {/* Canvas stays MOUNTED in Preview (hidden + inert, same size so React Flow keeps its
              measure/viewport) — unmounting it nulled the AD's doors and stopped autosave. */}
          {centerContent && <CanvasHost hidden={canvasHidden}>{centerContent}</CanvasHost>}
          {centerContent && !canvasHidden ? null : showSourceMonitor ? (
            <Group
              id="editor-preview-group"
              orientation="horizontal"
              className="h-full w-full"
              defaultLayout={{
                'editor-source-monitor-panel': sourceSplitPercent,
                'editor-program-monitor-panel': 100 - sourceSplitPercent,
              }}
              onLayoutChanged={handleSourcePreviewLayoutChanged}
            >
              <Panel
                id="editor-source-monitor-panel"
                defaultSize={`${sourceSplitPercent}%`}
                minSize="20%"
                maxSize="80%"
                className="min-h-0 min-w-0"
              >
                <div
                  className={`flex h-full min-h-0 ${activeFocusArea === 'source' ? 'ring-2 ring-blue-500 ring-inset' : 'border-r border-zinc-800'}`}
                  onMouseDown={handleActivateSourceFocus}
                >
                  <VideoEditorSourceMonitor
                    ref={sourceMonitorActionsRef}
                  />
                </div>
              </Panel>
              <Separator className="w-1.5 cursor-col-resize bg-transparent hover:bg-blue-500/40 active:bg-blue-500/60 transition-colors relative z-10" />
              <Panel
                id="editor-program-monitor-panel"
                defaultSize={`${100 - sourceSplitPercent}%`}
                minSize="20%"
                className="min-h-0 min-w-0"
              >
                {renderProgramMonitorPane(true)}
              </Panel>
            </Group>
          ) : (
            renderProgramMonitorPane(false)
          )}
        </div> {/* end split preview area */}
        
        {/* Timeline Info Bar (shuttle indicator only — timecode moved to ruler area) */}
        {shuttleSpeed !== 0 && (
          <div className="h-6 bg-zinc-900 border-t border-zinc-800 flex items-center px-4">
            <div className={`px-2 py-0.5 rounded text-xs font-mono font-bold ${
              shuttleSpeed < 0 ? 'bg-orange-600/20 text-orange-400' : 'bg-blue-600/20 text-blue-400'
            }`}>
              {shuttleSpeed < 0 ? '◀' : '▶'}{' '}{Math.abs(shuttleSpeed)}x
            </div>
          </div>
        )}
        </div>
        </Panel>
        {(!centerContent || editorOpen) && (
          <Separator className="h-1 flex-shrink-0 cursor-row-resize bg-transparent hover:bg-blue-500/40 active:bg-blue-500/60 transition-colors relative z-10" />
        )}
        <Panel
          id="editor-timeline-panel"
          panelRef={timelinePanelResizeRef}
          defaultSize={initialPanelDefaultsRef.current.timelineHeight}
          minSize={LAYOUT_LIMITS.timelineHeight.min}
          maxSize={LAYOUT_LIMITS.timelineHeight.max}
          collapsible={!!centerContent}
          // Story Town 2026-10-17: hiding the timeline keeps its bottom bar (tools + Canvas/Preview/Timeline)
          collapsedSize={centerContent ? '45px' : 0}
          groupResizeBehavior="preserve-pixel-size"
          onResize={(size, _id, prev) => {
            if (!prev) return
            // #95: don't persist the collapsed (0px) height as the remembered timeline
            // size — that would wipe the user's resize the next time Editor reopens.
            if (timelinePanelResizeRef.current?.isCollapsed()) return
            updateLayoutField('timelineHeight', size.inPixels)
          }}
          className="min-h-0"
        >
        <div className="h-full min-h-0" onMouseDown={handleActivateTimelinePanelFocus}>
          <VideoEditorTimelineEditingPanel
            timelineHidden={!!centerContent && !editorOpen}
            currentProjectId={currentProjectId}
            playbackTimeRef={playbackTimeRef}
            playbackTimeSubscriberRef={playbackTimeSubscriberRef}
            centerOnPlayheadRef={centerOnPlayheadRef}
            getMinZoom={getMinZoom}
            canUseIcLora={canUseIcLora}
            handleICLoraClip={handleICLoraClip}
            kbLayout={kbLayout}
            handleExportTimelineXml={exportPackageFromMenu}
            subtitleFileInputRef={subtitleFileInputRef}
            handleImportSrt={handleImportSrt}
            handleExportSrt={handleExportSrt}
            gapGenerationApi={gapGenerationApi}
            selectedGapRefBridge={selectedGapRef}
            gapGenerateModeRefBridge={gapGenerateModeRef}
            clearSelectedGapRefBridge={clearSelectedGapRef}
            closeSelectedGapRefBridge={closeSelectedGapRef}
            timelineRefBridge={timelineRef}
            trackContainerRefBridge={trackContainerRef}
            trackHeadersRefBridge={trackHeadersRef}
            rulerScrollRefBridge={rulerScrollRef}
            markerDragOriginRef={markerDragOriginRef}
            setDraggingMarker={setDraggingMarker}
            bladeShiftHeld={bladeShiftHeld}
            onTimelinePanelContextMenu={handleTimelineTabContextMenu}
            fitToViewRef={fitToViewRef}
            trackHeightsRef={trackHeightsRef}
            onRevealAsset={(assetId) => assetsPanelActionsRef.current?.revealAsset(assetId)}
            onCreateVideoFromImage={handleCreateVideoFromImage}
            onCaptureFrameForVideo={handleCaptureFrameForVideo}
            onCreateVideoFromAudio={handleCreateVideoFromAudio}
            handleRegenerate={handleRegenerate}
            handleRetakeClip={handleRetakeClip}
            handleCancelRegeneration={handleCancelRegeneration}
            isRegenerating={isRegenerating}
            regenProgress={regenProgress}
            bottomBarStart={centerContent ? null : undefined}
            bottomBarEnd={centerContent ? (
              // Canvas / Preview — on the right, beside the timeline's own zoom, styled to match it (2026-10-17)
              <div className="st-viewswitch" role="group" aria-label="Show in the top area">
                {/* ONE two-way switch (2026-10-17: "I don't know what it is"): a framed pair with an icon
                    + word each, the lit half = what the top area shows now. */}
                {/* Icons only (2026-10-18, the owner: "we don't need to read the words — that's why we have the icons").
                    The name lives in the hover label; the lit square = what the top area shows. */}
                <div className="st-viewseg" role="radiogroup" aria-label="Top area shows">
                  {(['canvas', 'preview'] as const).map(v => {
                    const pick = v === 'canvas' ? ICONLY_PICKS.viewCanvas : ICONLY_PICKS.viewPreview
                    return (
                      <button key={v} type="button" role="radio" aria-checked={centerView === v}
                        aria-label={v === 'canvas' ? 'Canvas' : 'Preview'}
                        title={v === 'canvas' ? 'Canvas — the cards (Tab)' : 'Preview — play the edit (Tab)'}
                        onClick={() => setCenterView(v)}
                        className={`st-viewseg__btn st-iconbtn${centerView === v ? ' is-on' : ''}`}>
                        <IconlyHoverIcon gif={pick.gif} png={pick.png} size={16} />
                      </button>
                    )
                  })}
                </div>
                <span className="st-viewswitch__sep" aria-hidden />
                <button type="button" title={editorOpen ? 'Hide Timeline' : 'Show Timeline'} aria-label="Timeline"
                  aria-pressed={editorOpen} onClick={() => setEditorOpen(v => !v)}
                  className={`st-viewswitch__btn st-iconbtn${editorOpen ? ' is-on' : ''}`}>
                  <IconlyHoverIcon gif={ICONLY_PICKS.viewTimeline.gif} png={ICONLY_PICKS.viewTimeline.png} size={16} />
                </button>
              </div>
            ) : undefined}
          />
        </div>
        </Panel>
        </Group>
      </div>
          </Panel>
        </Group>
        </div>
      </div>
      
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,audio/*,image/*"
        multiple
        onChange={handleImportFile}
        className="hidden"
      />
      
      {/* Story Town: dialogs + floating menus are portalled to <body>. Muybridge lives inside a
          sliding carousel (transform: translateX), and a `position: fixed` element inside a
          transformed parent is placed relative to THAT parent — the Import Timeline window
          landed ~6400px off screen. Rendering at body level puts them on the real screen.
          `.ltx-editor` wrapper keeps the editor's theme on them. */}
      {typeof document !== 'undefined' && createPortal(
        <div className="ltx-editor">
      {/* Export Modal */}
          
          {showExportModal && (
            <ExportModal
              projectName={currentProject?.name || 'Untitled'}
            />
          )}
          
          {showImportTimelineModal && (
            <ImportTimelineModal
              projectId={currentProjectId}
            />
          )}
          
          {subtitleTrackStyleIdx !== null && (
            <SubtitleTrackStyleEditor />
          )}

          {(regenError || regenerationPreError) && (
            <GenerationErrorDialog
              error={(regenError || (regenerationPreError ? createLocalGenerationError(regenerationPreError) : null))!}
              onDismiss={() => {
                if (regenError) regenReset()
                if (regenerationPreError) dismissRegenerationPreError()
              }}
            />
          )}
          {centerContent && <StoryTownClipDialogs />}
          {centerContent && monitorMenu && (
            <StoryTownMonitorMenu x={monitorMenu.x} y={monitorMenu.y} empty={monitorMenu.empty} close={() => setMonitorMenu(null)} />
          )}
        </div>,
        document.body,
      )}
      </div>
    </EditorMenusContext.Provider>
  )
}
