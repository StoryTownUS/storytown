// Story Town (2026-10-16) — right-click menus #3 (track header) and #4 (time ruler).
// Same look as LTX's clip menu. Every item calls an existing editor action.
import { removeShot, showShotOnCanvas, unlinkPictureOfShot } from '@/components/vpb/ltx/muybridge-handle'
import React, { useRef } from 'react'
import { useFitToWindow } from './use-fit-to-window'
import { iconly } from '@/components/icons/iconly-component'
/* Iconly icons (licensed set) in place of lucide — same component shape (2026-10-17). */
const Plus = iconly('addTrack')
const Trash2 = iconly('trash')
const Lock = iconly('lock')
const Unlock = iconly('unlock')
const Volume2 = iconly('volume')
const VolumeX = iconly('mute')
const Pencil = iconly('rename')
const LogIn = iconly('markIn')
const LogOut = iconly('markOut')
const X = iconly('clear')
const Maximize2 = iconly('fitTimeline')
const MapPin = iconly('playhead')
const Clapperboard = iconly('menuShot')
import { useSegments } from '@/stores/segment-store'
import { useToastStore } from '@/stores/toast-store'
import { isSoundLinked, removeKeyframe } from '@/lib/segments'
const PictureOff = iconly('imageEdit')
/* ONE action, ONE door: un-linking THIS shot from its sound calls the shared door (the Muybridge
   handle via StoryTownMenuItems) — the same function the AD's unlinkShot tool calls. */
import { unlinkShotFromSound } from '@/components/vpb/ltx/StoryTownMenuItems'
const LinkIcon = iconly('link')
const LinkBroken = iconly('unlink')
import { JOB_LABEL, TOOL_NAME } from '@/lib/capability-map'
import type { Track } from '../../types/project-model'
import { useKeyboardShortcuts } from '../../contexts/KeyboardShortcutsContext'
import { getShortcutLabel } from './video-editor-utils'

export type StMenuState =
  | { kind: 'track'; x: number; y: number; trackIndex: number }
  | { kind: 'ruler'; x: number; y: number; time: number }
  /** `keyframeKey` set = the right-click landed on one of the shot's keyframe markers (KF-4). */
  | { kind: 'segment'; x: number; y: number; segmentId: string; keyframeKey?: string }
  | null

function Item({ icon: Icon, label, shortcut, danger, disabled, onClick }: {
  icon: React.ComponentType<{ className?: string }>; label: string; shortcut?: string; danger?: boolean; disabled?: boolean; onClick: () => void
}) {
  return (
    <button onMouseDown={(e) => e.stopPropagation()} onClick={onClick} disabled={disabled}
      /* Every menu row in the app uses the ONE selection style (st-sel-item, no transition). */
      className={`w-full text-left px-3 py-1.5 flex items-center gap-3 ${disabled ? 'opacity-40 cursor-not-allowed' : 'st-sel-item'} ${danger ? 'text-red-400' : 'text-zinc-300'}`}>
      <Icon className={`h-3.5 w-3.5 flex-shrink-0 ${danger ? '' : 'text-zinc-500'}`} />
      <span className="flex-1 truncate">{label}</span>
      {shortcut && <span className="text-zinc-600 text-[10px] flex-shrink-0">{shortcut}</span>}
    </button>
  )
}
const Line = () => <div className="h-px bg-zinc-700 my-1" />

export function TrackRulerMenu(p: {
  menu: NonNullable<StMenuState>; tracks: Track[]; close: () => void
  onAddTrack: (kind: 'video' | 'audio') => void; onDeleteTrack: (i: number) => void
  onToggleLock: (i: number) => void; onToggleMute: (i: number) => void; onRename: (i: number) => void
  onSetIn: (t: number) => void; onSetOut: (t: number) => void; onClearInOut: () => void
  onFit: () => void; onPlayhead: (t: number) => void
  /** Story Town: ruler → "New segment here" */
  onNewSegment?: (t: number) => void
}) {
  const { activeLayout } = useKeyboardShortcuts()
  const sc = (id: Parameters<typeof getShortcutLabel>[1]) => getShortcutLabel(activeLayout, id)
  const { menu, close } = p
  const ref = useRef<HTMLDivElement>(null)
  useFitToWindow(ref, menu.x, menu.y)
  const run = (f: () => void) => () => { close(); f() }
  const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`
  return (
    <div ref={ref} className="st-menu fixed bg-zinc-800 border border-zinc-700 rounded-xl shadow-2xl py-1.5 z-[60] min-w-[210px] text-xs"
      style={{ left: menu.x, top: menu.y }} onMouseDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
      {menu.kind === 'segment' ? <SegmentMenuItems id={menu.segmentId} keyframeKey={menu.keyframeKey} run={run} /> : menu.kind === 'track' ? (() => {
        const i = menu.trackIndex
        const t = p.tracks[i]
        if (!t) return null
        const isSub = t.type === 'subtitle'
        const sameKind = p.tracks.filter(x => x.kind === t.kind && x.type !== 'subtitle').length
        return (
          <>
            <div className="px-3 pt-1 pb-1 text-[9px] text-zinc-500 font-semibold uppercase tracking-widest select-none">Track {t.name}</div>
            <Item icon={Plus} label="Add video track" onClick={run(() => p.onAddTrack('video'))} />
            <Item icon={Plus} label="Add audio track" onClick={run(() => p.onAddTrack('audio'))} />
            <Line />
            <Item icon={Pencil} label="Rename…" onClick={run(() => p.onRename(i))} />
            <Item icon={t.locked ? Unlock : Lock} label={t.locked ? 'Unlock' : 'Lock'} onClick={run(() => p.onToggleLock(i))} />
            <Item icon={t.muted ? Volume2 : VolumeX} label={isSub ? (t.muted ? 'Show subtitles' : 'Hide subtitles') : t.kind === 'audio' ? (t.muted ? 'Unmute' : 'Mute') : (t.muted ? 'Show track' : 'Hide track')}
              onClick={run(() => p.onToggleMute(i))} />
            <Line />
            <Item icon={Trash2} label="Delete track" danger disabled={!isSub && sameKind <= 1} onClick={run(() => p.onDeleteTrack(i))} />
          </>
        )
      })() : (
        <>
          <div className="px-3 pt-1 pb-1 text-[9px] text-zinc-500 font-semibold uppercase tracking-widest select-none">At {fmt(menu.time)}</div>
          <Item icon={MapPin} label="Move playhead here" onClick={run(() => p.onPlayhead(menu.time))} />
          {p.onNewSegment && <Item icon={Clapperboard} label="New segment here" onClick={run(() => p.onNewSegment!(menu.time))} />}
          <Line />
          <Item icon={LogIn} label="Set In here" shortcut={sc('mark.setIn')} onClick={run(() => p.onSetIn(menu.time))} />
          <Item icon={LogOut} label="Set Out here" shortcut={sc('mark.setOut')} onClick={run(() => p.onSetOut(menu.time))} />
          <Item icon={X} label="Clear In / Out" shortcut={sc('mark.clearInOut')} onClick={run(p.onClearInOut)} />
          <Line />
          <Item icon={Maximize2} label="Fit timeline to window" shortcut={sc('timeline.fitToView')} onClick={run(p.onFit)} />
        </>
      )}
    </div>
  )
}

/** Segment (dashed box) menu. Shot ↔ sound Link/Unlink (t_67a9f769): a linked shot box shows
 *  Unlink; an unlinked/word shot shows Link when one sound clip is on the timeline under it.
 *  `keyframeKey` set (KF-4) = the right-click landed on one of the shot's keyframe markers, so
 *  this menu is about THAT picture: Remove it (the shot falls back to First & Last at 2). */
function SegmentMenuItems({ id, keyframeKey, run }: { id: string; keyframeKey?: string; run: (f: () => void) => () => void }) {
  const seg = useSegments((s) => s.segments.find((x) => x.id === id))
  if (!seg) return null
  const linked = isSoundLinked(seg)
  const clipId = seg.source?.clipId ?? null
  const list = seg.keyframes ?? []
  const kfIndex = keyframeKey ? list.findIndex((k) => k.key === keyframeKey) : -1
  const kf = kfIndex >= 0 ? list[kfIndex] : null
  return (
    <>
      <div className="px-3 pt-1 pb-1 text-[9px] text-zinc-500 font-semibold uppercase tracking-widest select-none">
        {kf ? `Keyframe ${kfIndex + 1} of ${list.length} · ${kf.at.toFixed(1)}s` : `Segment · ${JOB_LABEL[seg.job]} · ${seg.duration.toFixed(1)}s`}
      </div>
      {/* Remove ONE picture (KF-4) — the shot keeps the others, and at 2 it is First & Last again. */}
      {kf && (
        <>
          <Item icon={PictureOff} label="Remove this keyframe" danger onClick={run(() => {
            useSegments.getState().update(seg.id, { keyframes: removeKeyframe(list, kf.key) })
            const left = list.length - 1
            useToastStore.getState().showToast(
              left <= 2 ? `Keyframe removed — ${left} picture${left === 1 ? '' : 's'} left (First & Last).`
                : `Keyframe removed — ${left} pictures left.`, 'success')
          })} />
          <Line />
        </>
      )}
      <Item icon={Clapperboard} label="Show its card" onClick={run(() => showShotOnCanvas(seg.id))} />
      <Line />
      {/* Link / Unlink — the SAME rule as the clip menu (one action, two doors). */}
      {linked && clipId && (
        <Item icon={LinkBroken} label="Unlink from sound" onClick={run(() => {
          const r = unlinkShotFromSound(seg.id)
          useToastStore.getState().showToast(
            r ? `Unlinked — this shot is now ${TOOL_NAME[r.job] ?? JOB_LABEL[r.job]} (deleting the sound piece leaves it).` : 'This shot is not linked to sound.',
            r ? 'success' : 'info')
        })} />
      )}
      {!linked && clipId && (
        <Item icon={LinkIcon} label="Link to its sound" onClick={run(() => {
          useSegments.getState().update(id, { soundUnlinked: false })
          useToastStore.getState().showToast('Linked — deleting either one takes both.', 'success')
        })} />
      )}
      {/* Unlink picture — ONE action, two doors (2026-10-21). Only when this shot HAS a picture
          driving its first frame; the picture card goes back to being just a card on the canvas. */}
      {seg.pictureId && (
        <Item icon={PictureOff} label="Unlink picture" onClick={run(() => {
          const n = unlinkPictureOfShot(seg.id)
          useToastStore.getState().showToast(n ? 'Picture unlinked — the picture stays on the canvas.' : 'This shot has no linked picture.', n ? 'success' : 'info')
        })} />
      )}
      <Line />
      <Item icon={Trash2} label="Delete shot" danger onClick={run(() => removeShot(seg.id))} />
    </>
  )
}
