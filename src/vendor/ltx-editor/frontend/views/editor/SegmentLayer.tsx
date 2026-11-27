// Story Town (2026-10-16) — segments on the timeline: a dashed amber box on a video track over the
// exact range a segment covers, until its first take lands (then it's a normal clip). Click = open its
// card in Muybridge. Right-click = segment menu. Identity by segment id; the track by its id.
// 2026-10-17 (the owner: "by dragging … that already puts information of how long I need that clip to be"):
// drag the middle = move it; drag either edge = set its length. The length IS the shot's length, so the
// model list in Properties re-ranks by what can make it.
import React, { useRef, useEffect, useState } from 'react'
import { useSegments, lockedDurationOf } from '@/stores/segment-store'
import { showShotOnCanvas } from '@/components/vpb/ltx/muybridge-handle'
import { getMediaUrl } from '@/lib/media-store'
import { placeholders, isSoundJob, isSoundLinked, keyframePx, keyframeAtFromPx, setKeyframe, MAX_KEYFRAMES, boxOverClip, boxFreeSpan, boxEdgeDrag, type Segment, type Keyframe } from '@/lib/segments'
import { iconly } from '@/components/icons/iconly-component'
const LinkMark = iconly('link')
import { useSegmentWired } from '@/stores/segment-wired-store'
import { shotJobLabel } from '@/lib/shot-video-plan'
import { VersionBadge } from '@/components/vpb/ltx/muybridge-version-badge'
import type { Track, TimelineClip } from '../../types/project-model'
import { resolveOverlaps } from './video-editor-utils'
import { bell } from '@/stores/error-log-store'
import { inWindow, type TimeWindow } from './timeline-window'

// The shot's first frame, drawn from its durable MediaKey. getMediaUrl resolves a stored key to an
// object URL (or null when the bytes aren't in this browser yet) — null renders nothing, never a
// broken image, and never a blob: URL kept as durable state (house law).
function FirstFrameThumb({ mediaKey }: { mediaKey: string }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    if (mediaKey.startsWith('blob:')) { setUrl(null); return }
    void getMediaUrl(mediaKey).then((u) => { if (alive) setUrl(u) }).catch(() => { if (alive) setUrl(null) })
    return () => { alive = false }
  }, [mediaKey])
  if (!url) return null
  return (
    <img
      src={url}
      alt=""
      aria-hidden
      draggable={false}
      data-first-frame="true"
      className="absolute inset-0 h-full w-full object-cover opacity-60 pointer-events-none"
    />
  )
}

/** A marker's own little picture, from its durable MediaKey — the same rule as the shot's
 *  first frame (blob: / unresolved = nothing, never a broken image). */
function MarkerThumb({ mediaKey }: { mediaKey: string }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    if (mediaKey.startsWith('blob:')) { setUrl(null); return }
    void getMediaUrl(mediaKey).then((u) => { if (alive) setUrl(u) }).catch(() => { if (alive) setUrl(null) })
    return () => { alive = false }
  }, [mediaKey])
  if (!url) return null
  return <img src={url} alt="" aria-hidden draggable={false} className="h-full w-full object-cover" />
}

/**
 * The pictures a KEYFRAMES shot travels through, drawn ON its own box (Card KF-4, 2026-10-22):
 * one marker per picture at its time — a thin vertical tick with a ~16 px thumbnail, the same
 * dark timeline look. NO new strip: the markers live inside the shot box.
 *
 *   drag a marker  → its time moves, snapped to the models' frame (1/24 s), and it stops at the
 *                    box's edges and at its neighbours (`setKeyframe` owns those bounds — the
 *                    drag only says WHERE, never what is allowed).
 *   hover          → "2 · 3.3s" (its number in the shot, and its time).
 *   right-click    → Remove, through the timeline's own segment menu (TrackRulerMenu).
 *
 * The drag previews in the DOM and commits ONCE on release, like every other gesture here
 * (the store write is the one undo step).
 */
function KeyframeMarkers({ seg, width, onMenu, update }: {
  seg: Segment; width: number; onMenu: (seg: Segment, x: number, y: number, keyframeKey: string) => void
  update: (id: string, patch: Partial<Segment>) => void
}) {
  const list = seg.keyframes ?? []
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ key: string; x0: number; at: number; moved: boolean } | null>(null)
  const [preview, setPreview] = useState<{ key: string; at: number } | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  if (!list.length || width <= 0) return null
  const pps = width / Math.max(seg.duration, 0.001)
  const at = (k: Keyframe) => (preview && preview.key === k.key ? preview.at : k.at)
  /** Missing bytes must never break a marker: an empty key still draws its tick. */
  const thumbKey = (k: Keyframe) => (k.key.startsWith('blob:') ? '' : k.key)

  const onDown = (e: React.PointerEvent<HTMLDivElement>, k: Keyframe) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    drag.current = { key: k.key, x0: e.clientX, at: k.at, moved: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x0
    if (!d.moved && Math.abs(dx) < 3) return
    d.moved = true
    // the px inside the box → a time on the models' frame; the store's setKeyframe then holds
    // it between its neighbours (never past them) — the drag cannot reorder the film.
    setPreview({ key: d.key, at: keyframeAtFromPx(keyframePx(d.at, pps) + dx, pps, seg.duration) })
  }
  const onUp = (e: React.PointerEvent<HTMLDivElement>, k: Keyframe) => {
    const d = drag.current
    drag.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    if (!d) return
    const p = preview
    setPreview(null)
    if (!d.moved || !p || p.key !== k.key) return
    // one store write = one undo step (the same path every other shot edit uses)
    update(seg.id, { keyframes: setKeyframe(list, k.key, p.at, seg.duration) })
  }
  return (
    <div ref={box} className="absolute inset-0 pointer-events-none" data-keyframe-markers="true">
      {list.map((k, i) => {
        const x = keyframePx(at(k), pps)
        return (
          <div
            key={k.key}
            data-keyframe-key={k.key}
            data-keyframe-at={at(k)}
            className="absolute top-0 bottom-0 w-[3px] -translate-x-1/2 pointer-events-auto cursor-ew-resize"
            style={{ left: x, zIndex: 8, touchAction: 'none' }}
            title={`${i + 1} · ${at(k).toFixed(1)}s`}
            onPointerDown={(e) => onDown(e, k)}
            onPointerMove={onMove}
            onPointerUp={(e) => onUp(e, k)}
            onPointerCancel={() => { drag.current = null; setPreview(null) }}
            onMouseEnter={() => setHover(k.key)}
            onMouseLeave={() => setHover((h) => (h === k.key ? null : h))}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onMenu(seg, e.clientX, e.clientY, k.key) }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* the tick + its little picture, in the box's own dark look */}
            <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-px bg-amber-300/80" aria-hidden />
            <div className={`absolute top-1 left-1/2 -translate-x-1/2 h-4 w-4 overflow-hidden rounded-sm border border-amber-300/80 bg-black/70 ${hover === k.key || preview?.key === k.key ? 'ring-1 ring-white' : ''}`}>
              <MarkerThumb mediaKey={thumbKey(k)} />
            </div>
            {(hover === k.key || preview?.key === k.key) && (
              <div className="absolute top-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-black/85 px-1 py-0.5 text-[9px] text-amber-200">
                {i + 1} · {at(k).toFixed(1)}s
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function SegmentLayer({
  timelineId, tracks, pixelsPerSecond, trackTopPx, getTrackHeight, onMenu, clips, setClips, timeWin,
}: {
  /** open-speed (2026-11-13): draw only boxes in this time range (+ selected / dragged); omitted = all */
  timeWin?: TimeWindow
  /** the timeline's clips — a LINKED shot's sound piece moves with it, and the wire is drawn to it */
  clips: TimelineClip[]
  setClips: (fn: (prev: TimelineClip[]) => TimelineClip[]) => void
  timelineId: string
  tracks: Track[]
  pixelsPerSecond: number
  trackTopPx: (realTrackIndex: number, padding?: number) => number
  getTrackHeight: (trackIndex: number) => number
  /** Right-click on the box itself (no key) or ON one of its keyframe markers (key set). */
  onMenu: (seg: Segment, x: number, y: number, keyframeKey?: string) => void
}) {
  const segments = useSegments((s) => s.segments)
  const openId = useSegments((s) => s.openId)
  const open = useSegments((s) => s.open)
  const update = useSegments((s) => s.update)
  // Boxes are not clips: their selection lives in the segment store, by id (t_134bc6b6).
  const selectedIds = useSegments((s) => s.selectedIds)
  const select = useSegments((s) => s.select)
  const selected = React.useMemo(() => new Set(selectedIds), [selectedIds])
  const labels = useSegmentWired((s) => s.byId)
  const drag = useRef<{ id: string; mode: 'move' | 'left' | 'right'; x0: number; start: number; dur: number; moved: boolean
    /** LINKED MOVE: the sound piece (and its own linked clips) + sibling shots that ride along */
    clipIds: string[]; clipStarts: Record<string, number>; shotStarts: Record<string, number>; dt: number
    /** the free stretch on the box's track (between placed clips) — an edge drag never leaves it */
    span: { lo: number; hi: number }; trackIndex: number } | null>(null)
  // Live offset of the riding sound piece, so its wire follows during the drag.
  const [ride, setRide] = useState<{ clipIds: string[]; dt: number } | null>(null)
  const pending = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null)
  const EDGE = 7
  const MIN = 0.5
  const snap = (t: number) => Math.round(t * 10) / 10
  const onDown = (e: React.PointerEvent<HTMLDivElement>, seg: Segment) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const r = e.currentTarget.getBoundingClientRect()
    const mode = e.clientX - r.left < EDGE ? 'left' : r.right - e.clientX < EDGE ? 'right' : 'move'
    // A LINKED shot moves WITH its sound piece (owner 2026-10-21: "linked … they have to move together").
    const clipIds: string[] = []
    const clipStarts: Record<string, number> = {}
    const shotStarts: Record<string, number> = { [seg.id]: seg.start }
    const cid = mode === 'move' && isSoundLinked(seg) ? seg.source.clipId! : null
    const piece = cid ? clips.find((c) => c.id === cid) : undefined
    if (cid && piece) {
      if (tracks[piece.trackIndex]?.locked) {
        bell('This shot is linked to a sound piece on a locked track — unlock the track to move them, or unlink the shot.', 'warning', undefined, 'Timeline')
        return
      }
      for (const id of [piece.id, ...(piece.linkedClipIds ?? [])]) {
        const c = clips.find((x) => x.id === id)
        if (c) { clipIds.push(c.id); clipStarts[c.id] = c.startTime }
      }
      for (const s of segments) if (s.id !== seg.id && isSoundLinked(s) && s.source.clipId === cid) shotStarts[s.id] = s.start
    }
    const trackIndex = tracks.findIndex((t) => t.id === seg.trackId)
    const span = boxFreeSpan(clips, trackIndex, seg.start, seg.duration)
    drag.current = { id: seg.id, mode, x0: e.clientX, start: seg.start, dur: seg.duration, moved: false, clipIds, clipStarts, shotStarts, dt: 0, span, trackIndex }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x0
    if (!d.moved && Math.abs(dx) < 3) return
    d.moved = true
    const dt = dx / pixelsPerSecond
    if (d.mode === 'move' && d.clipIds.length) {
      // never slide anything of the group before 0
      const floor = Math.min(...Object.values(d.shotStarts), ...Object.values(d.clipStarts))
      const g = Math.max(-floor, snap(dt))
      d.dt = g
      for (const [id, s0] of Object.entries(d.shotStarts)) update(id, { start: snap(s0 + g) })
      // the piece slides on screen now; the timeline itself changes once, on drop (one undo step)
      for (const id of d.clipIds) {
        const el = document.querySelector(`[data-clip-id="${id}"]`) as HTMLElement | null
        if (el) el.style.transform = `translate3d(${g * pixelsPerSecond}px, 0, 0)`
      }
      setRide({ clipIds: d.clipIds, dt: g })
    }
    else if (d.mode === 'move') update(d.id, { start: Math.max(0, snap(d.start + dt)) })
    else {
      // EDGES (owner 2026-11-13): stay in the free stretch between placed clips, and a shot whose engine
      // locks its length only ever shows one of that engine's lengths (the shot store's own LENGTH LOCK rule).
      const seg = segments.find((x) => x.id === d.id)
      if (!seg) return
      const asked = d.mode === 'right' ? snap(d.start + d.dur + dt) : snap(d.start + dt)
      const next = boxEdgeDrag({ start: d.start, duration: d.dur }, d.mode, asked, d.span, (w) => lockedDurationOf(seg, snap(w)), MIN)
      update(d.id, d.mode === 'right' ? { duration: next.duration } : { start: next.start, duration: next.duration })
    }
  }
  const endRide = (d: NonNullable<typeof drag.current>, commit: boolean) => {
    if (!d.clipIds.length) return
    for (const id of d.clipIds) {
      const el = document.querySelector(`[data-clip-id="${id}"]`) as HTMLElement | null
      if (el) el.style.transform = ''
    }
    setRide(null)
    if (commit && d.moved && d.dt !== 0) {
      const moved = new Set(d.clipIds)
      setClips((prev) => resolveOverlaps(prev.map((c) => (moved.has(c.id) ? { ...c, startTime: Math.max(0, d.clipStarts[c.id] + d.dt) } : c)), moved))
    } else if (!commit) {
      for (const [id, s0] of Object.entries(d.shotStarts)) update(id, { start: s0 })
    }
  }
  const onUp = (e: React.PointerEvent<HTMLDivElement>, seg: Segment) => {
    const d = drag.current
    drag.current = null
    if (d) endRide(d, true)
    // A plain (unlinked) box dropped ON a placed clip goes back where it was — a placed clip owns its spot.
    if (d && d.moved && d.mode === 'move' && !d.clipIds.length) {
      const now = useSegments.getState().segments.find((x) => x.id === d.id)
      if (now && boxOverClip(clips, d.trackIndex, now.start, now.duration)) {
        update(d.id, { start: d.start })
        bell('A shot box can\'t sit on top of a clip — drop it on an empty stretch of the track.', 'warning', undefined, 'Timeline')
      }
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    if (d && !d.moved) {
      // Click = SELECT the box (Shift/Ctrl-click adds or toggles, 2026-10-21). The selection
      // still opens its card below, exactly as before — only now Delete can take a whole
      // group of them at once (the owner's "I cannot select them all and delete").
      select([seg.id], e.shiftKey || e.ctrlKey || e.metaKey ? 'toggle' : 'replace')
      // click = select it (Properties); DOUBLE-click = jump to its card on the canvas (2026-10-18).
      // The single click WAITS 250 ms: opening Properties slides the timeline, so the second click of a
      // double-click used to land beside the box ("sometimes it does, sometimes it doesn't").
      if (pending.current && pending.current.id === seg.id) {
        clearTimeout(pending.current.timer); pending.current = null
        showShotOnCanvas(seg.id)
      } else {
        if (pending.current) clearTimeout(pending.current.timer)
        const id = seg.id
        pending.current = { id, timer: setTimeout(() => { pending.current = null; open(id) }, 250) }
      }
    }
  }
  /**
   * A picture dropped ON a keyframes box (KF-4). It may come from the Bin (`application/x-bin-asset`,
   * whose `mediaKey` is a durable MediaKey) or be a picture card dragged off the Muybridge canvas.
   * Only a picture carries a usable key; anything else is ignored (the drop is not ours).
   */
  const dropPictureKey = (e: React.DragEvent): string | null => {
    try {
      const bin = e.dataTransfer.getData('application/x-bin-asset')
      if (bin) {
        const a = JSON.parse(bin) as { mediaKey?: string; type?: string }
        if (a.type === 'image' && a.mediaKey && !a.mediaKey.startsWith('blob:')) return a.mediaKey
        return null
      }
      const pic = e.dataTransfer.getData('application/x-muybridge-picture')
      if (pic) {
        const p = JSON.parse(pic) as { mediaKey?: string }
        if (p.mediaKey && !p.mediaKey.startsWith('blob:')) return p.mediaKey
      }
    } catch { /* not our payload — let the timeline handle it */ }
    return null
  }
  /** Put the dropped picture at the drop time (snapped to 1/24 s). Full box → Bell, no silent drop. */
  const addPictureAtDrop = (e: React.DragEvent, seg: Segment, _leftPx: number, boxWidth: number) => {
    const key = dropPictureKey(e)
    if (!key) return
    e.preventDefault()
    e.stopPropagation()
    const list = seg.keyframes ?? []
    const already = list.some((k) => k.key === key)
    if (!already && list.length >= MAX_KEYFRAMES) {
      bell(`This shot already carries ${MAX_KEYFRAMES} pictures — the most a keyframes shot can hold.`, 'warning', undefined, 'Timeline')
      return
    }
    const px = Math.max(0, Math.min(boxWidth, e.clientX - e.currentTarget.getBoundingClientRect().left))
    update(seg.id, { keyframes: setKeyframe(list, key, keyframeAtFromPx(px, boxWidth / Math.max(seg.duration, 0.001), seg.duration), seg.duration) })
  }
  const all = placeholders(segments, timelineId)
  const items = timeWin === undefined ? all
    : inWindow(all, timeWin, (seg) => [seg.start, seg.start + seg.duration], (seg) => selected.has(seg.id) || drag.current?.id === seg.id)
  if (!items.length) return null
  // THE WIRE (2026-10-21): every linked shot is visibly tied to its sound piece — a line from the
  // shot box to the piece, like a cable. Unlink = the wire goes away.
  const clipById = new Map(clips.map((c) => [c.id, c]))
  const wires = items.flatMap((seg) => {
    if (!isSoundLinked(seg)) return []
    const c = clipById.get(seg.source.clipId!)
    const ti = tracks.findIndex((t) => t.id === seg.trackId)
    if (!c || ti < 0) return []
    const off = ride && ride.clipIds.includes(c.id) ? ride.dt : 0
    const sTop = trackTopPx(ti, 4), sBot = sTop + getTrackHeight(ti) - 8
    const cTop = trackTopPx(c.trackIndex, 4), cBot = cTop + getTrackHeight(c.trackIndex) - 8
    const below = cTop >= sBot
    const x1 = seg.start * pixelsPerSecond + 9
    const x2 = (c.startTime + off) * pixelsPerSecond + 9
    return [{ id: seg.id, x1, y1: below ? sBot : sTop, x2, y2: below ? cTop : cBot }]
  })
  return (
    <>
      {wires.length > 0 && (
        <svg className="absolute left-0 top-0 overflow-visible pointer-events-none" width={1} height={1} style={{ zIndex: 6 }} aria-hidden>
          {wires.map((w) => (
            <g key={w.id} data-wire-shot={w.id} className="text-emerald-300">
              <line x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke="currentColor" strokeWidth={1.5} strokeOpacity={0.85} />
              <circle cx={w.x1} cy={w.y1} r={2.5} fill="currentColor" />
              <circle cx={w.x2} cy={w.y2} r={2.5} fill="currentColor" />
            </g>
          ))}
        </svg>
      )}
      {items.map((seg) => {
        const trackIndex = tracks.findIndex((t) => t.id === seg.trackId)
        if (trackIndex < 0) return null
        const left = seg.start * pixelsPerSecond
        const width = Math.max(6, seg.duration * pixelsPerSecond)
        const isOpen = openId === seg.id
        const isSelected = selected.has(seg.id)
        const busy = seg.status === 'generating'
        const sound = isSoundJob(seg.job)
        const name = labels[seg.id]?.label
        // A box lying over a placed clip on its track never takes the mouse: the clip owns its edges and grip
        // (the stray "6.0s"/"12.0 s" boxes, owner 2026-11-13). Still selectable by marquee / Ctrl+A / Delete.
        // (the box being dragged keeps the mouse until the drop decides.)
        const underClip = drag.current?.id !== seg.id && boxOverClip(clips, trackIndex, seg.start, seg.duration)
        return (
          <div
            key={seg.id}
            data-segment-id={seg.id}
            data-selected={isSelected ? 'true' : undefined}
            data-under-clip={underClip ? 'true' : undefined}
            aria-selected={isSelected || undefined}
            className={`group absolute rounded border-2 border-dashed select-none overflow-hidden cursor-grab active:cursor-grabbing ${
              // SELECTED = a bright white ring, exactly how a selected clip reads (2026-10-21);
              // the box stays dashed because it is a placeholder, not media yet.
              isSelected ? 'ring-2 ring-white ring-offset-1 ring-offset-black/40 ' : ''
            }${
              // one colour per kind, everywhere (2026-10-18): picture = blue, sound = green; red only when it failed
              seg.status === 'failed' ? 'border-red-400/70 bg-red-500/10'
                : sound ? (isOpen ? 'border-emerald-300 bg-emerald-400/20' : 'border-emerald-400/60 bg-emerald-400/10 hover:bg-emerald-400/15')
                : (isOpen ? 'border-blue-300 bg-blue-400/20' : 'border-blue-400/60 bg-blue-400/10 hover:bg-blue-400/15')
            }`}
            style={{ left, width, top: trackTopPx(trackIndex, 4), height: getTrackHeight(trackIndex) - 8, zIndex: 5, touchAction: 'none', ...(underClip ? { pointerEvents: 'none' as const, opacity: 0.5 } : {}) }}
            title={`${name ? `${name} · ` : ''}${shotJobLabel(seg)} · ${seg.duration.toFixed(1)} s — double-click: show its card`}
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => onDown(e, seg)}
            onPointerMove={onMove}
            onPointerUp={(e) => onUp(e, seg)}
            onPointerCancel={() => { const d = drag.current; drag.current = null; if (d) endRide(d, false) }}
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onMenu(seg, e.clientX, e.clientY) }}
            /* Drop a picture (a Bin asset, or a picture card dragged off the canvas) straight onto
               a KEYFRAMES shot: it lands at the drop time, snapped to the models' frame (KF-4). */
            onDragOver={(e) => { if (seg.job === 'keyframes' && dropPictureKey(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }}
            onDrop={(e) => { if (seg.job !== 'keyframes') return; addPictureAtDrop(e, seg, left, width) }}
          >
            {/* FIRST FRAME (2026-10-21, picture link B): when "Create shots" paired a storyboard picture
                with this shot, the picture IS the shot's first frame — so the box shows it. The key is a
                durable MediaKey, so the thumbnail survives a reload; no key / no blob yet = no image. */}
            {seg.firstKey && <FirstFrameThumb mediaKey={seg.firstKey} />}
            {/* KEYFRAME MARKERS (KF-4) — the pictures this shot travels through, ON the box. */}
            <KeyframeMarkers seg={seg} width={width} onMenu={onMenu} update={update} />
            {/* VERSION BADGE (TOOLS-A) — count + switch menu, only once a tool result has landed. */}
            <VersionBadge seg={seg} />
            <div className={`px-1.5 py-0.5 text-[10px] leading-tight whitespace-nowrap ${sound ? 'text-emerald-200' : 'text-blue-200'}`}>
              {name && <span className="font-bold mr-1">{name}</span>}
              <span className="font-medium">{busy ? 'Making…' : seg.status === 'failed' ? 'Failed — click' : shotJobLabel(seg)}</span>
              <span className="opacity-70"> · {seg.duration.toFixed(1)}s</span>
              {/* A LINKED shot (its source is a live sound piece) carries a tiny link mark,
                  exactly like a linked clip; an un-linked one doesn't (t_67a9f769). */}
              {isSoundLinked(seg) && (
                <LinkMark className="inline-block h-2.5 w-2.5 ml-1 -mt-0.5 opacity-80" />
              )}
              {seg.prompt && <div className="opacity-70 truncate">{seg.prompt}</div>}
            </div>
            {/* edge grips: drag to set the length */}
            <div className={`absolute inset-y-0 left-0 w-[7px] cursor-ew-resize ${sound ? 'group-hover:bg-emerald-300/40' : 'group-hover:bg-blue-300/40'}`} aria-hidden />
            <div className={`absolute inset-y-0 right-0 w-[7px] cursor-ew-resize ${sound ? 'group-hover:bg-emerald-300/40' : 'group-hover:bg-blue-300/40'}`} aria-hidden />
          </div>
        )
      })}
    </>
  )
}
