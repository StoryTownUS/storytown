import React from 'react'
import { useEditorActions, useEditorGetState } from './editor-store'
import { deleteTimelineItems, rippleDeleteTimelineItems } from './timeline-delete'
import { segmentSelectedIds } from './segment-selection-bridge'
import { iconly } from '@/components/icons/iconly-component'
/* Iconly icons (licensed set) in place of lucide — same component shape (2026-10-17). */
const Clipboard = iconly('paste')
const Copy = iconly('copy')
const Scissors = iconly('cut')
const Trash2 = iconly('trash')
const Layers = iconly('selectAll')
const Type = iconly('addText')
const X = iconly('clear')
const Eye = iconly('reveal')
const FolderOpen = iconly('folderOpen')
const RotateCcw = iconly('reverse')
const Volume2 = iconly('volume')
const VolumeX = iconly('mute')
const FlipHorizontal2 = iconly('flipH')
const FlipVertical2 = iconly('flipV')
const Link2 = iconly('link')
const Unlink2 = iconly('unlink')
const DuplicateIcon = iconly('menuDuplicate')
const SplitIcon = iconly('blade')
import type { Asset, TimelineClip, Track, TextOverlayStyle } from '../../types/project-model'
import { TEXT_PRESETS } from '../../types/project'
import { COLOR_LABELS, getShortcutLabel } from './video-editor-utils'
import { useKeyboardShortcuts } from '../../contexts/KeyboardShortcutsContext'
import type { ActionId } from '../../lib/keyboard-shortcuts'
import { clipAtSpeed, CLIP_SPEEDS, audioLinkCandidates, linkAudioPartners } from './premiere-edits'
import { useFitToWindow } from './use-fit-to-window'
import { StoryTownClipTools, StoryTownReplace, StoryTownBackgroundTools, StoryTownSoundLink, StoryTownTakeRow } from '@/components/vpb/ltx/StoryTownMenuItems'
import { ToolButton, MenuFolder } from '@/components/vpb/ltx/menu-rows'

export type ClipContextMenuState =
  | { kind: 'background'; x: number; y: number }
  | { kind: 'clip'; clipId: string; x: number; y: number; atTime?: number }  // atTime = timeline seconds under the right-click

export interface ClipContextMenuProps {
  clipContextMenu: ClipContextMenuState
  contextClip: TimelineClip | null
  clipContextMenuRef: React.RefObject<HTMLDivElement | null>
  clips: TimelineClip[]
  tracks: Track[]
  selectedClipIds: Set<string>
  setSelectedClipIds: React.Dispatch<React.SetStateAction<Set<string>>>
  currentTime: number
  hasClipboard: boolean
  isRegenerating: boolean
  currentProjectId: string | null
  updateAsset: (projectId: string, assetId: string, updates: Partial<Asset>) => void
  handleCopy: () => void
  handleCut: () => void
  handlePaste: () => void
  setClipContextMenu: React.Dispatch<React.SetStateAction<ClipContextMenuState | null>>
  addTextClip: (style?: Partial<TextOverlayStyle>, startTime?: number) => void
  setClips: React.Dispatch<React.SetStateAction<TimelineClip[]>>
  handleRegenerate: (assetId: string, clipId: string) => void
  handleCancelRegeneration: () => void
  handleClipTakeChange: (clipId: string, direction: 'prev' | 'next') => void
  handleDeleteTake: (clipId: string) => void
  duplicateClip: (clipId: string) => void
  splitClipAtPlayhead: (clipId: string, atTime?: number, batchClipIds?: string[]) => void
  removeClip: (clipId: string) => void
  updateClip: (clipId: string, updates: Partial<TimelineClip>) => void
  getLiveAsset: (clip: TimelineClip) => Asset | null | undefined
  getMaxClipDuration: (clip: TimelineClip) => number
  onRevealAsset: (assetId: string) => void
  onCreateVideoFromImage: (clip: TimelineClip) => void
  onRetakeClip: (clip: TimelineClip) => void
  onICLoraClip: (clip: TimelineClip) => void
  canUseIcLora: boolean
  onCaptureFrameForVideo: (clip: TimelineClip) => void
  onCreateVideoFromAudio: (clip: TimelineClip) => void
}

// Reusable menu item component
function MenuItem({ icon: Icon, iconClass, label, shortcut, badge, badgeClass, disabled, danger, title, onClick }: {
  icon: any; iconClass?: string; label: string; shortcut?: string; badge?: string; badgeClass?: string
  disabled?: boolean; danger?: boolean; title?: string; onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`w-full text-left px-3 py-1.5 flex items-center gap-3 ${
        disabled ? 'opacity-40 cursor-not-allowed' : 'st-sel-item'
      } ${danger ? 'text-red-400' : 'text-zinc-300'}`}
    >
      <Icon className={`h-3.5 w-3.5 flex-shrink-0 ${iconClass || (danger ? '' : 'text-zinc-500')}`} />
      <span className="flex-1 truncate">{label}</span>
      {badge && <span className={`text-[10px] font-medium flex-shrink-0 ${badgeClass || 'text-zinc-500'}`}>{badge}</span>}
      {shortcut && <span className="text-zinc-600 text-[10px] flex-shrink-0">{shortcut}</span>}
    </button>
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-3 pt-1.5 pb-0.5 text-[9px] text-zinc-500 font-semibold uppercase tracking-widest select-none">
      {children}
    </div>
  )
}

function Divider() {
  return <div className="h-px bg-zinc-700 my-1" />
}

export function ClipContextMenu({
  clipContextMenu,
  contextClip,
  clipContextMenuRef,
  clips,
  tracks,
  selectedClipIds,
  setSelectedClipIds,
  currentTime,
  hasClipboard,
  isRegenerating,
  currentProjectId,
  updateAsset,
  handleCopy,
  handleCut,
  handlePaste,
  setClipContextMenu,
  addTextClip,
  setClips,
  handleRegenerate,
  handleCancelRegeneration,
  handleClipTakeChange,
  handleDeleteTake,
  duplicateClip,
  splitClipAtPlayhead,
  removeClip,
  updateClip,
  getLiveAsset,
  getMaxClipDuration,
  onRevealAsset,
  onCreateVideoFromImage,
  onRetakeClip,
  onICLoraClip,
  canUseIcLora,
  onCaptureFrameForVideo,
  onCreateVideoFromAudio,
}: ClipContextMenuProps) {
  const close = () => setClipContextMenu(null)
  useFitToWindow(clipContextMenuRef, clipContextMenu.x, clipContextMenu.y)
  const isBackground = clipContextMenu.kind === 'background'

  // Check if all selected clips are in the same linked group — if so, treat as single selection
  const multiSelected = (() => {
    if (selectedClipIds.size <= 1) return false
    if (!contextClip) return clipContextMenu.kind === 'background'
    // Expand the linked group of the context clip
    const linkedGroup = new Set([contextClip.id])
    const queue = [contextClip.id]
    while (queue.length > 0) {
      const id = queue.pop()!
      const c = clips.find(cl => cl.id === id)
      if (c?.linkedClipIds) {
        for (const lid of c.linkedClipIds) {
          if (!linkedGroup.has(lid)) { linkedGroup.add(lid); queue.push(lid) }
        }
      }
    }
    // If every selected clip is in this linked group, it's a single logical selection
    for (const sid of selectedClipIds) {
      if (!linkedGroup.has(sid)) return true
    }
    return false
  })()

  return (
    <div
      ref={clipContextMenuRef}
      className="st-menu fixed bg-zinc-800 border border-zinc-700 rounded-xl shadow-2xl py-1.5 z-[60] min-w-[220px] max-w-[280px] text-xs overflow-y-auto"
      // Story Town: a long clip menu must never run off the window (15" laptop). Start at the
      // click, then FitToWindow measures the real menu and moves/shrinks it (scrolls inside).
      style={{ left: clipContextMenu.x, top: clipContextMenu.y }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* ════════════════════════════════════════════════
          BACKGROUND CONTEXT MENU (empty area right-click)
          ════════════════════════════════════════════════ */}
      {isBackground ? (
        <>
          <MenuItem icon={Clipboard} label="Paste here" shortcut="Ctrl+V" disabled={!hasClipboard}
            onClick={() => { handlePaste(); close() }} />
          <StoryTownBackgroundTools close={close} />
          <Divider />
          <MenuItem icon={Type} iconClass="text-cyan-400" label="Add Text"
            onClick={() => { addTextClip(undefined, currentTime); close() }} />
          {TEXT_PRESETS.slice(0, 4).map(preset => (
            <button
              key={preset.id}
              onClick={() => { addTextClip(preset.style, currentTime); close() }}
              className="w-full text-left px-3 py-1.5 text-zinc-400 st-sel-item flex items-center gap-3 pl-9"
            >
              <span className="text-[10px] text-cyan-500/70 flex-shrink-0">T</span>
              <span className="flex-1 truncate">{preset.name}</span>
            </button>
          ))}
          <Divider />
          <MenuItem icon={Layers} label="Select All" shortcut="Ctrl+A"
            onClick={() => { setSelectedClipIds(new Set(clips.map(c => c.id))); close() }} />
        </>
      ) : multiSelected ? (
        /* ════════════════════════════════════════════════
           MULTI-CLIP CONTEXT MENU
           ════════════════════════════════════════════════ */
        <MultiClipMenu
          clips={clips}
          selectedClipIds={selectedClipIds} setSelectedClipIds={setSelectedClipIds}
          hasClipboard={hasClipboard}
          currentProjectId={currentProjectId}
          updateAsset={updateAsset}
          handleCopy={handleCopy} handleCut={handleCut} handlePaste={handlePaste}
          setClips={setClips}
          getMaxClipDuration={getMaxClipDuration}
          close={close}
        />
      ) : contextClip ? (
        /* ════════════════════════════════════════════════
           SINGLE CLIP CONTEXT MENU
           (For linked groups treated as single, prefer the video/image clip)
           ════════════════════════════════════════════════ */
        <SingleClipMenu
          contextClip={(() => {
            if (contextClip.type !== 'audio') return contextClip
            if (contextClip.linkedClipIds?.length) {
              const primary = clips.find(c => contextClip.linkedClipIds!.includes(c.id) && (c.type === 'video' || c.type === 'image'))
              if (primary) return primary
            }
            return contextClip
          })()}
          clips={clips}
          tracksForRipple={tracks}
          hasClipboard={hasClipboard}
          isRegenerating={isRegenerating}
          currentProjectId={currentProjectId}
          updateAsset={updateAsset}
          handleCopy={handleCopy} handleCut={handleCut} handlePaste={handlePaste}
          setClips={setClips}
          handleRegenerate={handleRegenerate}
          handleCancelRegeneration={handleCancelRegeneration}
          handleClipTakeChange={handleClipTakeChange}
          handleDeleteTake={handleDeleteTake}
          duplicateClip={duplicateClip}
          splitClipAtPlayhead={splitClipAtPlayhead}
          removeClip={removeClip}
          updateClip={updateClip}
          getLiveAsset={getLiveAsset}
          getMaxClipDuration={getMaxClipDuration}
          onRevealAsset={onRevealAsset}
          onCreateVideoFromImage={onCreateVideoFromImage}
          onRetakeClip={onRetakeClip}
          onICLoraClip={onICLoraClip}
          canUseIcLora={canUseIcLora}
          onCaptureFrameForVideo={onCaptureFrameForVideo}
          onCreateVideoFromAudio={onCreateVideoFromAudio}
          clickTime={clipContextMenu.kind === 'clip' ? clipContextMenu.atTime : undefined}
          close={close}
        />
      ) : null}
    </div>
  )
}

/* ──────────────────────────────────────────────
   Single Clip Menu
   Layout — Story Town CLIP MENU SHORT (owner GO 2026-12-11, mockups research/clip-menu-mockup v1–v3):
   v4 (owner GO 2026-12-11, research/clip-menu-mockup/clip-menu-v4.html):
   1. Take             (StoryTownTakeRow, on its own at the top)
   2. Edit row         (Copy / Paste / Copy+ / Split / Replace — icon + word buttons)
   3. Speed row        (speed chips + Reverse)
   4. Clip row         (Mute / Disable / Unlink·Link / Flip H / Flip V — lit when on) + "Label" colour dots
   5. AI tools         (side folders: Make it again … Sound, Use this frame · <frame time>)
   6. File folder      (Relink… / Reveal in Assets / Show in folder)
   7. Delete · Ripple Delete (side by side; Ripple red). Cut stays on Ctrl+X.
   ────────────────────────────────────────────── */
function SingleClipMenu({
  contextClip, clips, hasClipboard, tracksForRipple,
  isRegenerating,
  currentProjectId, updateAsset,
  handleCopy, handleCut, handlePaste, setClips, handleCancelRegeneration,
  handleClipTakeChange, handleDeleteTake,
  duplicateClip, splitClipAtPlayhead, removeClip, updateClip,
  getLiveAsset, getMaxClipDuration,
  onCreateVideoFromAudio,
  clickTime,
  close,
}: {
  contextClip: TimelineClip
  clips: TimelineClip[]
  tracksForRipple: Track[]
  hasClipboard: boolean
  isRegenerating: boolean
  currentProjectId: string | null
  updateAsset: (projectId: string, assetId: string, updates: Partial<Asset>) => void
  handleCopy: () => void; handleCut: () => void; handlePaste: () => void
  setClips: React.Dispatch<React.SetStateAction<TimelineClip[]>>
  handleRegenerate: (assetId: string, clipId: string) => void
  handleCancelRegeneration: () => void
  handleClipTakeChange: (clipId: string, direction: 'prev' | 'next') => void
  handleDeleteTake: (clipId: string) => void
  duplicateClip: (clipId: string) => void
  splitClipAtPlayhead: (clipId: string, atTime?: number, batchClipIds?: string[]) => void
  removeClip: (clipId: string) => void
  updateClip: (clipId: string, updates: Partial<TimelineClip>) => void
  getLiveAsset: (clip: TimelineClip) => Asset | null | undefined
  getMaxClipDuration: (clip: TimelineClip) => number
  onRevealAsset: (assetId: string) => void
  onCreateVideoFromImage: (clip: TimelineClip) => void
  onRetakeClip: (clip: TimelineClip) => void
  onICLoraClip: (clip: TimelineClip) => void
  canUseIcLora: boolean
  onCaptureFrameForVideo: (clip: TimelineClip) => void
  onCreateVideoFromAudio: (clip: TimelineClip) => void
  clickTime?: number
  close: () => void
}) {
  const { activeLayout } = useKeyboardShortcuts()
  const sc = (id: ActionId) => getShortcutLabel(activeLayout, id)
  // ONE action, TWO doors (muybridge-menus-one-action): Ripple Delete / Delete = the keys' own functions
  // (timeline-delete: linked picture + sound + the shot boxes made from it go together; locked tracks stay; one Ctrl+Z).
  const getEditorState = useEditorGetState()
  const editorActions = useEditorActions()
  const rippleDelete = (clip: TimelineClip) => {
    rippleDeleteTimelineItems(getEditorState, editorActions, [clip.id])
  }
  const deleteOne = (clip: TimelineClip) => {
    deleteTimelineItems(getEditorState, editorActions, { clipIds: [clip.id, ...(clip.linkedClipIds ?? [])], shotIds: [] })
  }
  const liveAsset = getLiveAsset(contextClip)
  const isAdjustment = contextClip.type === 'adjustment'
  const hasAI = liveAsset && !isAdjustment

  const [fileOpen, setFileOpen] = React.useState(false)
  const isAV = contextClip.type === 'video' || contextClip.type === 'audio'
  const linkCandidates = audioLinkCandidates(clips, contextClip)
  const isLinked = !!contextClip.linkedClipIds?.length
  const tip = (name: string, id: ActionId) => { const k = sc(id); return k ? `${name}  ${k}` : name }
  const speedWord = (v: number) => (v < 1 ? String(v).replace(/^0/, '') : Number.isInteger(v) ? `${v}x` : String(v))
  const setLabel = (colorLabel: string | undefined) => {
    if (contextClip.assetId) {
      // Update ALL clips that share this asset
      setClips(prev => prev.map(c => c.assetId === contextClip.assetId ? { ...c, colorLabel } : c))
      if (currentProjectId) updateAsset(currentProjectId, contextClip.assetId, { colorLabel })
    } else {
      updateClip(contextClip.id, { colorLabel })
    }
    close()
  }

  return (
    <>
      {/* ── 1. Take (owner GO 2026-12-11 v4: on its own, at the very top) ── */}
      {hasAI && (<>
        {/* StoryTownTakeRow draws its own "TAKE · <name>" header (the name moved up from the row, owner 2026-12-11). */}
        <StoryTownTakeRow contextClip={contextClip} liveAsset={liveAsset!}
          handleClipTakeChange={handleClipTakeChange} handleDeleteTake={handleDeleteTake} close={close} />
        <Divider />
      </>)}

      {/* ── 2. Edit row (Story Town: icon + word buttons; hover = name + shortcut) ── */}
      <SectionLabel>Edit</SectionLabel>
      <div className="flex gap-0.5 px-1" data-row="edit">
        <ToolButton icon={Copy} label="Copy" testId="copy" tip={tip('Copy', 'edit.copy')} onClick={() => { handleCopy(); close() }} />
        <ToolButton icon={Clipboard} label="Paste" testId="paste" tip={hasClipboard ? tip('Paste', 'edit.paste') : 'Paste — nothing copied yet'} disabled={!hasClipboard} onClick={() => { handlePaste(); close() }} />
        <ToolButton icon={DuplicateIcon} label="Copy+" testId="duplicate" tip={tip('Duplicate', 'edit.duplicate')} onClick={() => { duplicateClip(contextClip.id); close() }} />
        <ToolButton icon={SplitIcon} label="Split" testId="split" tip={tip('Split at Playhead', 'edit.addEdit')} onClick={() => { splitClipAtPlayhead(contextClip.id); close() }} />
        <StoryTownReplace contextClip={contextClip} close={close} />
      </div>

      {/* ── 3. Speed row ── (only for clips that play in time) */}
      {isAV && (<>
      <SectionLabel>Speed</SectionLabel>
      <div className="flex items-center gap-0.5 px-1" data-row="speed">
        {CLIP_SPEEDS.map(speed => (
          <button
            key={speed}
            title={`${speed}x`}
            onClick={() => {
              // ONE action, TWO doors (AD-DOOR-2): premiere-edits clipAtSpeed (the AD's setClipSpeed uses it too).
              updateClip(contextClip.id, clipAtSpeed(contextClip, speed, getMaxClipDuration({ ...contextClip, speed })))
              close()
            }}
            className={`st-menu__chip ${(contextClip.speed ?? 1) === speed ? 'st-sel-on' : ''}`}
          >
            {speedWord(speed)}
          </button>
        ))}
        <button title="Reverse" aria-pressed={!!contextClip.reversed} data-tool="reverse"
          onClick={() => { updateClip(contextClip.id, { reversed: !contextClip.reversed }); close() }}
          className={`st-menu__chip ml-auto flex items-center gap-1 ${contextClip.reversed ? 'st-sel-on' : ''}`}>
          <RotateCcw className="h-3 w-3" />Reverse
        </button>
      </div>
      </>)}

      {/* ── 4. Clip row (+ Label dots): toggles lit when ON (the clip's real state) ── */}
      <SectionLabel>Clip</SectionLabel>
      <div className="flex gap-0.5 px-1" data-row="clip">
        {isAV && (
          <ToolButton icon={contextClip.muted ? VolumeX : Volume2} label="Mute" testId="mute" on={!!contextClip.muted}
            tip={contextClip.muted ? 'Unmute' : 'Mute'}
            onClick={() => { updateClip(contextClip.id, { muted: !contextClip.muted }); close() }} />
        )}
        {/* StoryTown rehearsal 4: Premiere's Clip → Enable — a switched-off clip stays put but plays / exports nothing. */}
        <ToolButton icon={Eye} label="Disable" testId="disable" on={contextClip.enabled === false}
          tip={contextClip.enabled === false ? 'Enable' : 'Disable'}
          onClick={() => { updateClip(contextClip.id, { enabled: contextClip.enabled === false ? undefined : false }); close() }} />
        {/* Unlink lit = not linked. Linked → Unlink Audio; unlinked with a partner under it → Link Audio (same code as before). */}
        <ToolButton icon={isLinked ? Unlink2 : Link2} label="Unlink" testId="unlink" on={!isLinked && linkCandidates.length > 0}
          disabled={!isLinked && !linkCandidates.length}
          tip={isLinked ? 'Unlink Audio' : linkCandidates.length ? 'Link Audio — this clip is unlinked' : 'Nothing linked to this clip'}
          onClick={() => {
            if (isLinked) {
              const allLinked = new Set(contextClip.linkedClipIds!)
              setClips(prev => prev.map(c => {
                if (c.id === contextClip.id) return { ...c, linkedClipIds: undefined }
                if (allLinked.has(c.id)) {
                  const remaining = (c.linkedClipIds || []).filter(lid => lid !== contextClip.id)
                  return { ...c, linkedClipIds: remaining.length ? remaining : undefined }
                }
                return c
              }))
            } else {
              setClips(prev => linkAudioPartners(prev, contextClip.id, linkCandidates))
            }
            close()
          }} />
        {contextClip.type !== 'audio' && (<>
          <ToolButton icon={FlipHorizontal2} label="Flip H" testId="flipH" on={!!contextClip.flipH} tip="Flip Horizontal"
            onClick={() => { updateClip(contextClip.id, { flipH: !contextClip.flipH }); close() }} />
          <ToolButton icon={FlipVertical2} label="Flip V" testId="flipV" on={!!contextClip.flipV} tip="Flip Vertical"
            onClick={() => { updateClip(contextClip.id, { flipV: !contextClip.flipV }); close() }} />
        </>)}
      </div>

      {/* ── 3b. Shot ↔ sound Link / Unlink (t_67a9f769) ──
             The shot BOX made from this piece follows it unless un-linked. */}
      {contextClip.type === 'audio' && (
        <StoryTownSoundLink clipId={contextClip.id} clip={contextClip} close={close} />
      )}

      {/* Label (owner GO 2026-12-11 v4): ONE row of small dots under the Clip buttons — never wraps. */}
      <div className="px-3 py-1.5 flex items-center gap-1 flex-nowrap" data-testid="clip-label-dots">
        <span className="text-[9px] text-zinc-500 mr-1 select-none">Label</span>
        <button
          onClick={() => setLabel(undefined)}
          className={`w-3 h-3 shrink-0 rounded-full border-2 flex items-center justify-center transition-all ${
            !contextClip.colorLabel ? 'border-white scale-110' : 'border-zinc-600 hover:border-zinc-400'
          }`}
          title="No label"
        >
          <X className="h-2 w-2 text-zinc-400" />
        </button>
        {COLOR_LABELS.map(cl => (
          <button
            key={cl.id}
            onClick={() => setLabel(cl.id)}
            className={`w-3 h-3 shrink-0 rounded-full transition-all ${
              contextClip.colorLabel === cl.id ? 'ring-2 ring-white ring-offset-1 ring-offset-zinc-800 scale-110' : 'hover:scale-125'
            }`}
            style={{ backgroundColor: cl.color }}
            title={cl.label}
          />
        ))}
      </div>

      {/* ── 5. Story Town tools (2026-10-16) ──
             LTX's AI items opened LTX Desktop's "Gen Space" or its local backend — neither exists on
             the web. They're re-pointed to Story Town's tools through Studio Bridge, with the user's
             own keys. No key for a job → the item stays VISIBLE, greyed, with the reason. Results land
             as a new Take (Take ‹ › above), nothing overwritten. Everything stays in Muybridge.
             Owner GO 2026-12-11: each group is a side folder (hover). */}
      {hasAI && (<>
        <Divider />
        <SectionLabel>AI tools</SectionLabel>
        <StoryTownClipTools contextClip={contextClip} liveAsset={liveAsset!} close={close} clickTime={clickTime}
          isRegenerating={isRegenerating} handleCancelRegeneration={handleCancelRegeneration}
          createVideoFromAudio={() => { onCreateVideoFromAudio(contextClip); close() }} />
      </>)}

      {/* ── 6. File folder ── kept visible as Coming soon (the owner: very useful with video) */}
      {(contextClip.assetId || liveAsset?.path) && (
        <>
          <Divider />
          <MenuFolder title="File" count={3} open={fileOpen} onOpen={setFileOpen}>
            <MenuItem icon={FolderOpen} label="Relink…"
              title="Point this clip (and any other offline clips) at its file — pick the folder it's in"
              onClick={() => { window.dispatchEvent(new Event('st:relink-offline')); close() }} />
            <MenuItem icon={Eye} label="Reveal in Assets" badge="Coming soon" disabled
              title="Coming soon — show this clip's file in the media list" onClick={() => {}} />
            <MenuItem icon={FolderOpen} label="Show in folder" badge="Coming soon" disabled
              title="Coming soon — open the folder on your computer that holds this file" onClick={() => {}} />
          </MenuFolder>
        </>
      )}

      {/* ── 7. Delete · Ripple Delete (side by side, last) ── */}
      <Divider />
      <div className="flex gap-0.5 px-1" data-row="delete">
        <ToolButton icon={Trash2} label="Delete" testId="delete" danger tip="Delete  Del"
          onClick={() => { deleteOne(contextClip); close() }} />
        <ToolButton icon={Trash2} label="Ripple Delete" testId="rippleDelete" danger tip={tip('Ripple Delete — delete and close the gap', 'edit.rippleDelete')}
          onClick={() => { rippleDelete(contextClip); close() }} />
      </div>
    </>
  )
}

/* ──────────────────────────────────────────────
   Multi-Clip Menu
   Layout:
   1. Header           (N clips selected)
   2. Clipboard        (Cut / Copy / Paste)
   3. Properties       (Speed / Mute / Reverse)
   4. Transform        (Flip H / Flip V)
   5. Structure        (Link / Unlink / Move Track)
   6. Delete           (always last, red)
   ────────────────────────────────────────────── */
function MultiClipMenu({
  clips, selectedClipIds, setSelectedClipIds, hasClipboard,
  currentProjectId, updateAsset,
  handleCopy, handleCut, handlePaste, setClips, getMaxClipDuration, close,
}: {
  clips: TimelineClip[]
  selectedClipIds: Set<string>; setSelectedClipIds: React.Dispatch<React.SetStateAction<Set<string>>>
  hasClipboard: boolean
  currentProjectId: string | null
  updateAsset: (projectId: string, assetId: string, updates: Partial<Asset>) => void
  handleCopy: () => void; handleCut: () => void; handlePaste: () => void
  setClips: React.Dispatch<React.SetStateAction<TimelineClip[]>>
  getMaxClipDuration: (clip: TimelineClip) => number
  close: () => void
}) {
  const n = selectedClipIds.size
  const getEditorState = useEditorGetState()
  const editorActions = useEditorActions()
  const selectedClips = clips.filter(c => selectedClipIds.has(c.id))
  const allMuted = selectedClips.every(c => c.muted)
  const allReversed = selectedClips.every(c => c.reversed)
  const allFlipH = selectedClips.every(c => c.flipH)
  const allFlipV = selectedClips.every(c => c.flipV)
  const batchUpdate = (updates: Partial<TimelineClip>) => {
    setClips(prev => prev.map(c => selectedClipIds.has(c.id) ? { ...c, ...updates } : c))
    close()
  }

  const anyLinked = selectedClips.some(c => c.linkedClipIds?.length)
  const hasVideoAndAudio = selectedClips.some(c => c.type === 'video') && selectedClips.some(c => c.type === 'audio')
  const allFullyLinked = selectedClips.every(c => {
    const others = [...selectedClipIds].filter(id => id !== c.id)
    return others.every(oid => c.linkedClipIds?.includes(oid))
  })

  return (
    <>
      {/* ── Header ── */}
      <SectionLabel>{n} Clips Selected</SectionLabel>

      {/* ── 1. Clipboard ── */}
      <MenuItem icon={Scissors} label={`Cut ${n} Clips`} shortcut="Ctrl+X" onClick={() => { handleCut(); close() }} />
      <MenuItem icon={Copy} label={`Copy ${n} Clips`} shortcut="Ctrl+C" onClick={() => { handleCopy(); close() }} />
      <MenuItem icon={Clipboard} label="Paste" shortcut="Ctrl+V" disabled={!hasClipboard} onClick={() => { handlePaste(); close() }} />

      <Divider />

      {/* ── 2. Properties ── */}
      <SectionLabel>Speed</SectionLabel>
      <div className="flex items-center gap-1 px-3 py-1">
        {CLIP_SPEEDS.map(speed => (
          <button
            key={speed}
            onClick={() => {
              setClips(prev => prev.map(c => {
                if (!selectedClipIds.has(c.id)) return c
                return { ...c, ...clipAtSpeed(c, speed, getMaxClipDuration({ ...c, speed })) }
              }))
              close()
            }}
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors ${
              selectedClips.every(c => c.speed === speed)
                ? 'st-sel-on'
                : 'bg-zinc-700 text-zinc-400 hover:bg-zinc-600 hover:text-white'
            }`}
          >
            {speed}x
          </button>
        ))}
      </div>
      <MenuItem icon={allMuted ? VolumeX : Volume2} label={allMuted ? 'Unmute All' : 'Mute All'}
        badge={allMuted ? 'ALL MUTED' : undefined} badgeClass="text-red-400"
        onClick={() => batchUpdate({ muted: !allMuted })} />
      <MenuItem icon={RotateCcw} label={allReversed ? 'Un-reverse All' : 'Reverse All'}
        badge={allReversed ? 'ALL ON' : undefined} badgeClass="text-blue-400"
        onClick={() => batchUpdate({ reversed: !allReversed })} />

      <Divider />

      {/* ── 3. Transform ── */}
      <MenuItem icon={FlipHorizontal2} label={allFlipH ? 'Un-flip All Horizontal' : 'Flip All Horizontal'}
        badge={allFlipH ? 'ALL ON' : undefined} badgeClass="text-cyan-400"
        onClick={() => batchUpdate({ flipH: !allFlipH })} />
      <MenuItem icon={FlipVertical2} label={allFlipV ? 'Un-flip All Vertical' : 'Flip All Vertical'}
        badge={allFlipV ? 'ALL ON' : undefined} badgeClass="text-cyan-400"
        onClick={() => batchUpdate({ flipV: !allFlipV })} />

      <Divider />

      {/* ── 4. Structure ── */}
      {anyLinked && (
        <MenuItem icon={Unlink2} label="Unlink" onClick={() => {
          const selIds = new Set(selectedClipIds)
          setClips(prev => prev.map(c => {
            if (!selIds.has(c.id)) return c
            const remaining = (c.linkedClipIds || []).filter(lid => !selIds.has(lid))
            return { ...c, linkedClipIds: remaining.length ? remaining : undefined }
          }))
          close()
        }} />
      )}
      {/* Shot ↔ sound (t_67a9f769): the selected shot boxes follow the one SELECTED sound clip. */}
      {selectedClips.some((c) => c.type === 'audio') && (
        <StoryTownSoundLink
          clipId={(selectedClips.find((c) => c.type === 'audio')!).id}
          clip={(selectedClips.find((c) => c.type === 'audio')!)}
          close={close} />
      )}
      {hasVideoAndAudio && !allFullyLinked && (
        <MenuItem icon={Link2} label="Link" onClick={() => {
          const selIds = [...selectedClipIds]
          setClips(prev => prev.map(c => {
            if (!selectedClipIds.has(c.id)) return c
            const otherIds = selIds.filter(id => id !== c.id)
            const existingLinks = new Set(c.linkedClipIds || [])
            otherIds.forEach(id => existingLinks.add(id))
            return { ...c, linkedClipIds: [...existingLinks] }
          }))
          close()
        }} />
      )}

      {/* ── 5. Color Label ── */}
      <Divider />
      <SectionLabel>Label</SectionLabel>
      <div className="px-3 py-1.5 flex items-center gap-1 flex-wrap">
        <button
          onClick={() => {
            const affectedAssetIds = new Set(selectedClips.map(c => c.assetId).filter(Boolean) as string[])
            // Update selected clips AND all other clips sharing the same assets
            setClips(prev => prev.map(c => {
              if (selectedClipIds.has(c.id) || (c.assetId && affectedAssetIds.has(c.assetId))) {
                return { ...c, colorLabel: undefined }
              }
              return c
            }))
            if (currentProjectId) {
              affectedAssetIds.forEach(id => updateAsset(currentProjectId!, id, { colorLabel: undefined }))
            }
            close()
          }}
          className="w-4 h-4 rounded-full border-2 border-zinc-600 hover:border-zinc-400 flex items-center justify-center transition-all"
          title="No label"
        >
          <X className="h-2 w-2 text-zinc-400" />
        </button>
        {COLOR_LABELS.map(cl => (
          <button
            key={cl.id}
            onClick={() => {
              const affectedAssetIds = new Set(selectedClips.map(c => c.assetId).filter(Boolean) as string[])
              // Update selected clips AND all other clips sharing the same assets
              setClips(prev => prev.map(c => {
                if (selectedClipIds.has(c.id) || (c.assetId && affectedAssetIds.has(c.assetId))) {
                  return { ...c, colorLabel: cl.id }
                }
                return c
              }))
              if (currentProjectId) {
                affectedAssetIds.forEach(id => updateAsset(currentProjectId!, id, { colorLabel: cl.id }))
              }
              close()
            }}
            className="w-4 h-4 rounded-full hover:scale-125 transition-all"
            style={{ backgroundColor: cl.color }}
            title={cl.label}
          />
        ))}
      </div>

      {/* ── 6. Delete ── */}
      <Divider />
      <MenuItem icon={Trash2} label={`Delete ${n} Clips`} shortcut="Del" danger onClick={() => {
        // the Delete key's own function (timeline-delete deleteTimelineItems), with the selected shot boxes too
        deleteTimelineItems(getEditorState, editorActions, { clipIds: selectedClipIds, shotIds: segmentSelectedIds() })
        setSelectedClipIds(new Set())
        close()
      }} />
    </>
  )
}
