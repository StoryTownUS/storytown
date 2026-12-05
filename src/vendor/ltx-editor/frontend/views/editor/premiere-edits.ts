// Story Town — Premiere Pro edit commands that LTX didn't have (2026-10-16).
// Pure functions over the clip list, so they're testable and undo as ONE step
// (applied through setTimelineClips).
import type { TimelineClip } from '../../types/project-model'

const EPS = 0.0001

/** Ripple Delete: remove the clips and pull everything after them left to close the gap,
 *  per track. Locked tracks are left alone. Linked clips (picture + its sound) go together. */
export function rippleDeleteClips(clips: TimelineClip[], ids: Set<string>, lockedTracks: Set<number>): TimelineClip[] {
  const del = new Set<string>()
  for (const c of clips) {
    if (!ids.has(c.id) || lockedTracks.has(c.trackIndex)) continue
    del.add(c.id)
    for (const l of c.linkedClipIds ?? []) {
      const linked = clips.find(x => x.id === l)
      if (linked && !lockedTracks.has(linked.trackIndex)) del.add(l)
    }
  }
  if (del.size === 0) return clips
  // the deleted spans, per track, merged so overlapping deletes don't double-shift
  const spans = new Map<number, Array<[number, number]>>()
  for (const c of clips) {
    if (!del.has(c.id)) continue
    const list = spans.get(c.trackIndex) ?? []
    list.push([c.startTime, c.startTime + c.duration])
    spans.set(c.trackIndex, list)
  }
  for (const [t, list] of spans) {
    list.sort((a, b) => a[0] - b[0])
    const merged: Array<[number, number]> = []
    for (const s of list) {
      const last = merged[merged.length - 1]
      if (last && s[0] <= last[1] + EPS) last[1] = Math.max(last[1], s[1])
      else merged.push([s[0], s[1]])
    }
    spans.set(t, merged)
  }
  return clips
    .filter(c => !del.has(c.id))
    .map(c => {
      const merged = spans.get(c.trackIndex)
      if (!merged) {
        return c.linkedClipIds ? { ...c, linkedClipIds: c.linkedClipIds.filter(l => !del.has(l)) } : c
      }
      const shift = merged.filter(([, end]) => end <= c.startTime + EPS).reduce((sum, [s, e]) => sum + (e - s), 0)
      const linkedClipIds = c.linkedClipIds?.filter(l => !del.has(l))
      return {
        ...c,
        startTime: Math.max(0, c.startTime - shift),
        ...(c.linkedClipIds ? { linkedClipIds: linkedClipIds && linkedClipIds.length ? linkedClipIds : undefined } : {}),
      }
    })
}

/** Nudge: move clips by `delta` seconds, never before 0 and never onto a neighbour on the same
 *  track (Premiere stops a nudge at the next clip). Linked clips move with them. */
export function nudgeClips(clips: TimelineClip[], ids: Set<string>, delta: number, lockedTracks: Set<number>): TimelineClip[] {
  const moving = new Set<string>()
  for (const c of clips) {
    if (!ids.has(c.id) || lockedTracks.has(c.trackIndex)) continue
    moving.add(c.id)
    for (const l of c.linkedClipIds ?? []) moving.add(l)
  }
  if (moving.size === 0) return clips
  // the furthest we can go without hitting a non-moving clip on the same track
  let allowed = delta
  for (const c of clips) {
    if (!moving.has(c.id)) continue
    if (delta < 0) allowed = Math.max(allowed, -c.startTime)
    for (const o of clips) {
      if (moving.has(o.id) || o.trackIndex !== c.trackIndex) continue
      if (delta > 0 && o.startTime >= c.startTime + c.duration - EPS) allowed = Math.min(allowed, o.startTime - (c.startTime + c.duration))
      if (delta < 0 && o.startTime + o.duration <= c.startTime + EPS) allowed = Math.max(allowed, o.startTime + o.duration - c.startTime)
    }
  }
  if (Math.abs(allowed) < EPS) return clips
  return clips.map(c => (moving.has(c.id) ? { ...c, startTime: c.startTime + allowed } : c))
}

/** Slip: keep the clip where it is on the timeline but show an earlier/later part of the source. */
export function slipClipBy(clip: TimelineClip, delta: number, sourceDuration: number | undefined): TimelineClip {
  if (clip.type === 'image' || clip.type === 'text' || clip.type === 'adjustment') return clip
  const speed = clip.speed || 1
  const used = clip.duration * speed
  const total = sourceDuration ?? clip.trimStart + used + clip.trimEnd
  const trimStart = Math.min(Math.max(0, clip.trimStart + delta), Math.max(0, total - used))
  return { ...clip, trimStart, trimEnd: Math.max(0, total - used - trimStart) }
}

/** The Speed choices the clip menu offers (single + multi) — the AD's setClipSpeed takes only these. */
export const CLIP_SPEEDS: readonly number[] = [0.25, 0.5, 1, 1.5, 2, 4]

/** The clip menu's Speed rule (AD-DOOR-2: ONE action, TWO doors — the right-click Speed buttons,
 *  single AND multi, and the AD's `setClipSpeed` all use this). The clip keeps the SAME piece of
 *  the source, so its length changes by old/new speed, never longer than the source allows
 *  (`maxDuration` at the NEW speed) and never under half a second. */
export function clipAtSpeed(clip: TimelineClip, speed: number, maxDuration: number): { speed: number; duration: number } {
  let duration = clip.duration * (clip.speed / speed)
  duration = Math.min(duration, maxDuration)
  duration = Math.max(0.5, duration)
  return { speed, duration }
}

/** Link Audio (ONE action, TWO doors — the right-click "Link Audio" and the Clip menu's): the unlinked clips of the
 *  OTHER kind (video ↔ audio) from the same file starting with `clip` (within 0.05 s). Lifted verbatim out of
 *  ClipContextMenu. Empty = nothing to link. */
export function audioLinkCandidates(clips: TimelineClip[], clip: TimelineClip): string[] {
  if (clip.linkedClipIds?.length || (clip.type !== 'video' && clip.type !== 'audio')) return []
  const oppositeType = clip.type === 'video' ? 'audio' : 'video'
  return clips.filter(c =>
    c.type === oppositeType && !c.linkedClipIds?.length &&
    c.assetId === clip.assetId && Math.abs(c.startTime - clip.startTime) < 0.05
  ).map(c => c.id)
}

/** Link `clipId` to `candidateIds` (from audioLinkCandidates) — the clips array after the link. */
export function linkAudioPartners(clips: TimelineClip[], clipId: string, candidateIds: string[]): TimelineClip[] {
  return clips.map(c => {
    if (c.id === clipId) return { ...c, linkedClipIds: candidateIds }
    if (candidateIds.includes(c.id)) return { ...c, linkedClipIds: [clipId] }
    return c
  })
}

/** The clips Add Edit should cut: the selection, else every clip under the playhead
 *  (allTracks=true: every clip under the playhead regardless of selection). */
export function clipsToCut(clips: TimelineClip[], selected: Set<string>, time: number, allTracks: boolean, lockedTracks: Set<number>): string[] {
  const under = (c: TimelineClip) => time > c.startTime + 0.1 && time < c.startTime + c.duration - 0.1 && !lockedTracks.has(c.trackIndex)
  if (!allTracks && selected.size > 0) return clips.filter(c => selected.has(c.id) && under(c)).map(c => c.id)
  return clips.filter(under).map(c => c.id)
}

/** Cross dissolve target: the selected (or under-playhead) clip and the next clip butting
 *  against it on the same track. Returns null when there's no neighbour to dissolve into. */
export function dissolvePair(clips: TimelineClip[], selected: Set<string>, time: number): [string, string] | null {
  const pool = selected.size > 0
    ? clips.filter(c => selected.has(c.id))
    : clips.filter(c => time >= c.startTime && time < c.startTime + c.duration)
  for (const left of pool.filter(c => c.type === 'video' || c.type === 'image')) {
    const end = left.startTime + left.duration
    const right = clips.find(c => c.id !== left.id && c.trackIndex === left.trackIndex && Math.abs(c.startTime - end) < 0.05)
    if (right) return [left.id, right.id]
    // selected the right-hand clip? dissolve from its left neighbour
    const prev = clips.find(c => c.id !== left.id && c.trackIndex === left.trackIndex && Math.abs(c.startTime + c.duration - left.startTime) < 0.05)
    if (prev) return [prev.id, left.id]
  }
  return null
}

/** Mark Clip (X): the topmost clip under the playhead. Mark Selection (/): the span of the selection. */
export function markRange(clips: TimelineClip[], selected: Set<string>, time: number, mode: 'clip' | 'selection'): [number, number] | null {
  const pool = mode === 'selection'
    ? clips.filter(c => selected.has(c.id))
    : clips.filter(c => time >= c.startTime && time < c.startTime + c.duration).sort((a, b) => a.trackIndex - b.trackIndex).slice(0, 1)
  if (pool.length === 0) return null
  return [Math.min(...pool.map(c => c.startTime)), Math.max(...pool.map(c => c.startTime + c.duration))]
}
