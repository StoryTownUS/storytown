import { type MenuDefinition } from '../../components/MenuBar'
import { TEXT_PRESETS } from '../../types/project'
import type { TimelineClip } from '../../types/project-model'
import type { KeyboardLayout } from '../../lib/keyboard-shortcuts'
import { useMemo } from 'react'
import { shallow } from 'zustand/vanilla/shallow'
import {
  selectCanInsertEdit,
  selectCanRedo,
  selectCanUndo,
  selectCanOverwriteEdit,
  selectCanUseClipboard,
  selectCurrentTime,
  selectCurrentTimeFreezeWhilePlaying,
  selectMenuState,
} from './editor-selectors'
import { useEditorActions, useEditorGetState, useEditorStore } from './editor-store'
import { getShortcutLabel } from './video-editor-utils'
import { rippleDeleteClips } from './premiere-edits'
import { unlinkShotsOfClip } from '@/components/vpb/ltx/StoryTownMenuItems'
import { useToastStore } from '@/stores/toast-store'

export interface MenuDepsParams {
  kbLayout: KeyboardLayout
  fileInputRef: React.RefObject<HTMLInputElement | null>
  /** Story Town: link files from the user's drive on the web (falls back to fileInputRef). */
  openImport?: () => void
  /** Story Town: Premiere track-height commands (View menu). */
  trackHeightsRef?: React.RefObject<((which: 'video' | 'audio' | 'all', delta: number | 'max' | 'min') => void) | null>
  subtitleFileInputRef: React.RefObject<HTMLInputElement | null>
  handleExportTimelineXml: () => void
  handleExportSrt: () => void
  handleInsertEdit: () => void
  handleOverwriteEdit: () => void
  handleMatchFrame: () => void
  setKbEditorOpen: (v: boolean) => void
  fitToViewRef: React.RefObject<() => void>
  handleResetLayout: () => void
  canUseIcLora: boolean
  onICLoraClip: (clip: TimelineClip) => void
  /** Story Town: live playhead while playing (store time is frozen during playback). */
  playbackTimeRef?: React.RefObject<number>
  /** Story Town: true when the editor sits inside Muybridge (adds the canvas commands). */
  muybridge?: boolean
}

/** Story Town: ask the Muybridge canvas to run one of its commands (it listens for this). */
function muybridgeMenu(cmd: 'import-shot' | 'save-layout' | 'fullscreen' | 'help' | 'look-workshop' | 'arrange') {
  window.dispatchEvent(new CustomEvent('muybridge:menu', { detail: cmd }))
}

export function useBuildMenuDefinitions(p: MenuDepsParams): MenuDefinition[] {
  const actions = useEditorActions()
  const menuState = useEditorStore(selectMenuState, shallow)
  const canUseClipboard = useEditorStore(selectCanUseClipboard)
  const canUndo = useEditorStore(selectCanUndo)
  const canRedo = useEditorStore(selectCanRedo)
  const canInsertEdit = useEditorStore(selectCanInsertEdit)
  const canOverwriteEdit = useEditorStore(selectCanOverwriteEdit)
  // Story Town: this hook is re-run by VideoEditor, so it must not subscribe to time
  // during playback.  The menu DEFINITIONS are built from `currentTimeAtBuild`, which is
  // frozen while playing; the one action that needs the real playhead (Split at Playhead)
  // reads the live store time at CLICK time via getState() instead.
  const getEditorState = useEditorGetState()
  const currentTimeAtBuild = useEditorStore(selectCurrentTimeFreezeWhilePlaying)

  return useMemo(() => ([
    {
      id: 'file',
      label: 'File',
      items: [
        { id: 'new-timeline', label: 'New Timeline', action: () => actions.createTimeline() },
        {
          id: 'duplicate-timeline',
          label: 'Duplicate Active Timeline',
          action: () => {
            if (menuState.activeTimeline) {
              actions.duplicateTimeline(menuState.activeTimeline.id)
            }
          },
          disabled: !menuState.activeTimeline,
        },
        { id: 'sep-0', label: '', separator: true },
        { id: 'import-media', label: 'Import Media...', shortcut: getShortcutLabel(p.kbLayout, 'file.import'), action: () => (p.openImport ? p.openImport() : p.fileInputRef.current?.click()) },
        { id: 'import-timeline', label: 'Import Timeline (XML)...', action: () => actions.openImportTimelineModal() },
        { id: 'import-srt', label: 'Import Subtitles (SRT)...', action: () => p.subtitleFileInputRef.current?.click() },
        { id: 'sep-1', label: '', separator: true },
        { id: 'export-timeline', label: 'Export Timeline...', shortcut: getShortcutLabel(p.kbLayout, 'file.export'), action: () => actions.openExportModal() },
        { id: 'export-xml', label: 'Export for Premiere / DaVinci (zip)...', action: () => p.handleExportTimelineXml() },
        { id: 'export-srt', label: 'Export Subtitles (SRT)...', action: () => p.handleExportSrt(), disabled: menuState.subtitles.length === 0 },
        // Story Town: put back an earlier save of this timeline (LtxEditorMount listens)
        { id: 'sep-earlier', label: '', separator: true },
        { id: 'relink-offline', label: 'Relink Offline Media...', action: () => window.dispatchEvent(new Event('st:relink-offline')) },
        { id: 'earlier-saves', label: 'Earlier Saves...', action: () => window.dispatchEvent(new Event('st:ltx-earlier-saves')) },
        // Story Town: Muybridge canvas commands (were in the canvas Tools drawer)
        ...(p.muybridge ? [
          { id: 'sep-mb', label: '', separator: true },
          { id: 'mb-import-shot', label: 'Import Picture as Shot...', action: () => muybridgeMenu('import-shot') },
          { id: 'mb-save-layout', label: 'Save Canvas Layout...', action: () => muybridgeMenu('save-layout') },
        ] : []),
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      items: [
        { id: 'undo', label: 'Undo', shortcut: getShortcutLabel(p.kbLayout, 'edit.undo'), action: () => actions.undo(), disabled: !canUndo },
        { id: 'redo', label: 'Redo', shortcut: getShortcutLabel(p.kbLayout, 'edit.redo'), action: () => actions.redo(), disabled: !canRedo },
        { id: 'sep-1', label: '', separator: true },
        { id: 'cut', label: 'Cut', shortcut: getShortcutLabel(p.kbLayout, 'edit.cut'), action: () => actions.cutSelection() },
        { id: 'copy', label: 'Copy', shortcut: getShortcutLabel(p.kbLayout, 'edit.copy'), action: () => actions.copySelection() },
        { id: 'paste', label: 'Paste', shortcut: getShortcutLabel(p.kbLayout, 'edit.paste'), action: () => actions.pasteSelection(), disabled: !canUseClipboard },
        { id: 'sep-2', label: '', separator: true },
        { id: 'select-all', label: 'Select All', shortcut: getShortcutLabel(p.kbLayout, 'edit.selectAll'), action: () => actions.selectAllClips() },
        { id: 'deselect-all', label: 'Deselect All', shortcut: getShortcutLabel(p.kbLayout, 'edit.deselect'), action: () => actions.clearClipSelection() },
        { id: 'sep-3', label: '', separator: true },
        { id: 'insert-edit', label: 'Insert Edit', shortcut: getShortcutLabel(p.kbLayout, 'edit.insertEdit'), action: () => p.handleInsertEdit(), disabled: !canInsertEdit },
        { id: 'overwrite-edit', label: 'Overwrite Edit', shortcut: getShortcutLabel(p.kbLayout, 'edit.overwriteEdit'), action: () => p.handleOverwriteEdit(), disabled: !canOverwriteEdit },
        { id: 'match-frame', label: 'Match Frame', shortcut: getShortcutLabel(p.kbLayout, 'edit.matchFrame'), action: () => p.handleMatchFrame() },
        { id: 'sep-4', label: '', separator: true },
        { id: 'keyboard-shortcuts', label: 'Keyboard Shortcuts...', action: () => p.setKbEditorOpen(true) },
      ],
    },
    {
      id: 'clip',
      label: 'Clip',
      items: [
        {
          id: 'split',
          label: 'Add Edit (Split at Playhead)',
          shortcut: getShortcutLabel(p.kbLayout, 'edit.addEdit'),
          action: () => {
            if (menuState.selectedClip) {
              // Live playhead at click time — `currentTimeAtBuild` is frozen while playing.
              actions.splitClipsAtTime([menuState.selectedClip.id], (() => { const st = getEditorState(); return st.session.transport.isPlaying && p.playbackTimeRef ? p.playbackTimeRef.current : selectCurrentTime(st) })())
            }
          },
          disabled: !menuState.selectedClip,
        },
        {
          id: 'duplicate',
          label: 'Duplicate Clip',
          shortcut: getShortcutLabel(p.kbLayout, 'edit.duplicate'),
          action: () => {
            if (menuState.selectedClip) {
              actions.duplicateClips([menuState.selectedClip.id])
            }
          },
          disabled: !menuState.selectedClip,
        },
        {
          id: 'delete',
          label: 'Delete',
          shortcut: getShortcutLabel(p.kbLayout, 'edit.delete'),
          action: () => actions.deleteClips([...menuState.selectedClipIds]),
          disabled: menuState.selectedClipIds.size === 0,
        },
        {
          id: 'ripple-delete',
          label: 'Ripple Delete',
          shortcut: getShortcutLabel(p.kbLayout, 'edit.rippleDelete'),
          action: () => {
            const locked = new Set<number>()
            menuState.tracks.forEach((t, i) => { if (t.locked) locked.add(i) })
            actions.setTimelineClips(rippleDeleteClips(menuState.clips, menuState.selectedClipIds, locked))
            actions.clearClipSelection()
          },
          disabled: menuState.selectedClipIds.size === 0,
        },
        { id: 'sep-1', label: '', separator: true },
        {
          id: 'flip-h',
          label: 'Flip Horizontal',
          action: () => {
            if (menuState.selectedClip) {
              actions.updateClip(menuState.selectedClip.id, { flipH: !menuState.selectedClip.flipH })
            }
          },
          disabled: !menuState.selectedClip,
        },
        {
          id: 'flip-v',
          label: 'Flip Vertical',
          action: () => {
            if (menuState.selectedClip) {
              actions.updateClip(menuState.selectedClip.id, { flipV: !menuState.selectedClip.flipV })
            }
          },
          disabled: !menuState.selectedClip,
        },
        {
          id: 'reverse',
          label: 'Reverse',
          action: () => {
            if (menuState.selectedClip) {
              actions.toggleClipReverse(menuState.selectedClip.id)
            }
          },
          disabled: !menuState.selectedClip,
        },
        { id: 'sep-2', label: '', separator: true },
        {
          id: 'mute',
          label: menuState.selectedClip?.muted ? 'Unmute Clip' : 'Mute Clip',
          action: () => {
            if (menuState.selectedClip) {
              actions.toggleClipMute(menuState.selectedClip.id)
            }
          },
          disabled: !menuState.selectedClip,
        },
        {
          id: 'link-audio',
          label: menuState.selectedClip?.linkedClipIds?.length ? 'Unlink Audio' : 'Link Audio',
          action: () => {
            if (menuState.selectedClip?.linkedClipIds?.length) {
              actions.unlinkClipGroup(menuState.selectedClip.id)
            }
          },
          disabled: !menuState.selectedClip,
        },
        // Shot ↔ sound (t_67a9f769): the Clip menu carries the SAME Link/Unlink as the
        // right-click menu (one action, two doors). A sound clip un-links the shots it was
        // cut into; a shot box + one sound clip selected re-links by clip id.
        {
          id: 'link-shot',
          label: 'Unlink Shot from Sound',
          action: () => {
            const id = menuState.selectedClip?.id
            if (id) {
              const n = unlinkShotsOfClip(id)
              useToastStore.getState().showToast(n ? `Unlinked ${n} shot${n === 1 ? '' : 's'}.` : 'This sound piece has no linked shot.', n ? 'success' : 'info')
            }
          },
          disabled: !menuState.selectedClip,
        },
        { id: 'sep-3', label: '', separator: true },
        { id: 'speed-025', label: 'Speed: 0.25x', action: () => menuState.selectedClip && actions.updateClip(menuState.selectedClip.id, { speed: 0.25 }), disabled: !menuState.selectedClip },
        { id: 'speed-050', label: 'Speed: 0.5x', action: () => menuState.selectedClip && actions.updateClip(menuState.selectedClip.id, { speed: 0.5 }), disabled: !menuState.selectedClip },
        { id: 'speed-100', label: 'Speed: 1x (Normal)', action: () => menuState.selectedClip && actions.updateClip(menuState.selectedClip.id, { speed: 1 }), disabled: !menuState.selectedClip },
        { id: 'speed-150', label: 'Speed: 1.5x', action: () => menuState.selectedClip && actions.updateClip(menuState.selectedClip.id, { speed: 1.5 }), disabled: !menuState.selectedClip },
        { id: 'speed-200', label: 'Speed: 2x', action: () => menuState.selectedClip && actions.updateClip(menuState.selectedClip.id, { speed: 2 }), disabled: !menuState.selectedClip },
        { id: 'speed-400', label: 'Speed: 4x', action: () => menuState.selectedClip && actions.updateClip(menuState.selectedClip.id, { speed: 4 }), disabled: !menuState.selectedClip },
      ],
    },
    {
      id: 'sequence',
      label: 'Sequence',
      items: [
        { id: 'add-video-track', label: 'Add Video Track', action: () => actions.addTrack('video') },
        { id: 'add-audio-track', label: 'Add Audio Track', action: () => actions.addTrack('audio') },
        { id: 'add-subtitle-track', label: 'Add Subtitle Track', action: () => actions.addSubtitleTrack() },
        { id: 'sep-1', label: '', separator: true },
        { id: 'add-adjustment', label: 'Add Adjustment Layer', action: () => actions.createAdjustmentLayerAsset() },
        { id: 'sep-2', label: '', separator: true },
        { id: 'add-text', label: 'Add Text Overlay', action: () => actions.addTextClip() },
        { id: 'add-text-lower', label: 'Add Lower Third', action: () => actions.addTextClip({ style: TEXT_PRESETS.find(pr => pr.id === 'lower-third-basic')?.style }) },
        { id: 'add-text-subtitle', label: 'Add Caption', action: () => actions.addTextClip({ style: TEXT_PRESETS.find(pr => pr.id === 'subtitle-style')?.style }) },
        { id: 'sep-3', label: '', separator: true },
        { id: 'snap-toggle', label: menuState.snapEnabled ? 'Disable Snapping' : 'Enable Snapping', shortcut: getShortcutLabel(p.kbLayout, 'timeline.toggleSnap'), action: () => actions.toggleSnap() },
        // Story Town: Finish the Film… — the same finishing chain on every V1 shot, as ONE batch, into "<name> — Finished"
        // (owner GO 2026-11-23; FinishFilmPanel listens).
        ...(p.muybridge ? [
          { id: 'sep-finish', label: '', separator: true },
          { id: 'finish-film', label: 'Finish the Film...', action: () => window.dispatchEvent(new Event('st:finish-film')) },
        ] : []),
      ],
    },
    {
      id: 'tools',
      label: 'Tools',
      items: [
        { id: 'tool-select', label: 'Selection Tool', shortcut: getShortcutLabel(p.kbLayout, 'tool.select'), action: () => actions.setActiveTool('select') },
        { id: 'tool-blade', label: 'Blade Tool', shortcut: getShortcutLabel(p.kbLayout, 'tool.blade'), action: () => actions.setActiveTool('blade') },
        { id: 'sep-1', label: '', separator: true },
        { id: 'tool-ripple', label: 'Ripple Trim', shortcut: getShortcutLabel(p.kbLayout, 'tool.ripple'), action: () => { actions.setActiveTool('ripple'); actions.setLastTrimTool('ripple') } },
        { id: 'tool-roll', label: 'Roll Trim', shortcut: getShortcutLabel(p.kbLayout, 'tool.roll'), action: () => { actions.setActiveTool('roll'); actions.setLastTrimTool('roll') } },
        { id: 'tool-slip', label: 'Slip Tool', shortcut: getShortcutLabel(p.kbLayout, 'tool.slip'), action: () => { actions.setActiveTool('slip'); actions.setLastTrimTool('slip') } },
        { id: 'tool-slide', label: 'Slide Tool', shortcut: getShortcutLabel(p.kbLayout, 'tool.slide'), action: () => { actions.setActiveTool('slide'); actions.setLastTrimTool('slide') } },
        ...(p.muybridge ? [{ id: 'mb-look', label: 'Look Workshop...', action: () => muybridgeMenu('look-workshop') }] : []),
        { id: 'sep-2', label: '', separator: true },
        ...(p.canUseIcLora ? [{
          id: 'ic-lora',
          label: 'IC-LoRA Style Transfer...',
          action: () => {
            if (menuState.selectedClip?.type === 'video') {
              p.onICLoraClip(menuState.selectedClip)
            }
          },
          disabled: menuState.selectedClip?.type !== 'video',
        }] : []),
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: [
        { id: 'clip-viewer', label: menuState.showSourceMonitor ? 'Hide Clip Viewer' : 'Show Clip Viewer', action: () => actions.setShowSourceMonitor(!menuState.showSourceMonitor) },
        { id: 'properties-panel', label: menuState.showPropertiesPanel ? 'Hide Properties Panel' : 'Show Properties Panel', action: () => actions.setShowPropertiesPanel(!menuState.showPropertiesPanel) },
        { id: 'sep-1', label: '', separator: true },
        { id: 'fit-to-view', label: 'Zoom to Fit', shortcut: getShortcutLabel(p.kbLayout, 'timeline.fitToView'), action: () => p.fitToViewRef.current?.() },
        { id: 'zoom-in', label: 'Zoom In', shortcut: getShortcutLabel(p.kbLayout, 'timeline.zoomIn'), action: () => actions.zoomIn() },
        { id: 'zoom-out', label: 'Zoom Out', shortcut: getShortcutLabel(p.kbLayout, 'timeline.zoomOut'), action: () => actions.zoomOut() },
        { id: 'sep-tracks', label: '', separator: true },
        { id: 'tracks-expand', label: 'Expand All Tracks', shortcut: getShortcutLabel(p.kbLayout, 'timeline.expandAllTracks'), action: () => p.trackHeightsRef?.current?.('all', 'max') },
        { id: 'tracks-minimize', label: 'Minimize All Tracks', shortcut: getShortcutLabel(p.kbLayout, 'timeline.minimizeAllTracks'), action: () => p.trackHeightsRef?.current?.('all', 'min') },
        { id: 'video-taller', label: 'Taller Video Tracks', shortcut: getShortcutLabel(p.kbLayout, 'timeline.videoTracksTaller'), action: () => p.trackHeightsRef?.current?.('video', 12) },
        { id: 'video-shorter', label: 'Shorter Video Tracks', shortcut: getShortcutLabel(p.kbLayout, 'timeline.videoTracksShorter'), action: () => p.trackHeightsRef?.current?.('video', -12) },
        { id: 'audio-taller', label: 'Taller Audio Tracks', shortcut: getShortcutLabel(p.kbLayout, 'timeline.audioTracksTaller'), action: () => p.trackHeightsRef?.current?.('audio', 12) },
        { id: 'audio-shorter', label: 'Shorter Audio Tracks', shortcut: getShortcutLabel(p.kbLayout, 'timeline.audioTracksShorter'), action: () => p.trackHeightsRef?.current?.('audio', -12) },
        { id: 'sep-2', label: '', separator: true },
        { id: 'reset-layout', label: 'Reset Layout', action: () => p.handleResetLayout() },
        ...(p.muybridge ? [
          { id: 'sep-mb', label: '', separator: true },
          { id: 'mb-fullscreen', label: 'Full Screen Canvas', action: () => muybridgeMenu('fullscreen') },
          // Story Town: Arrange is ONE action — the storyboard wall (owner 2026-11-13, no presets).
          // The DIRECTION (▲ inputs above / ▼ below) is set by the ▲/▼ button on the canvas.
          // Old preset commands ('arrange-timeline' etc.) still resolve on the bus to the same wall.
          { id: 'mb-arrange', label: 'Arrange Canvas', action: () => muybridgeMenu('arrange') },
        ] : []),
      ],
    },
    {
      id: 'help',
      label: 'Help',
      items: [
        { id: 'shortcuts', label: 'Editor Keyboard Shortcuts...', action: () => p.setKbEditorOpen(true) },
        // Story Town: one Help for the whole Muybridge (was split between this menu and the canvas drawer).
        ...(p.muybridge ? [{ id: 'mb-help', label: 'Muybridge Canvas Shortcuts...', shortcut: '?', action: () => muybridgeMenu('help') }] : []),
      ],
    },
  ]), [
    actions,
    canInsertEdit,
    canOverwriteEdit,
    canUseClipboard,
    currentTimeAtBuild,
    getEditorState,
    menuState,
    p.canUseIcLora,
    p.fileInputRef,
    p.openImport,
    p.trackHeightsRef,
    p.fitToViewRef,
    p.handleExportSrt,
    p.handleExportTimelineXml,
    p.handleInsertEdit,
    p.handleMatchFrame,
    p.handleOverwriteEdit,
    p.handleResetLayout,
    p.kbLayout,
    p.onICLoraClip,
    p.setKbEditorOpen,
    p.subtitleFileInputRef,
  ])
}
