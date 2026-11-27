// LENGTH = FILE (owner 2026-11-13): "if a clip is six seconds, you cannot just keep dragging it eternally —
// it has to be locked to whatever length it really was made." Pure rules, no store, no `@/…` import.
// The max a clip may last = editor-selectors `selectClipMaxDurationFromAssets` (reads `clipFileSecondsFromAsset`).
// Only Speed changes a length: length = (file − trims) / speed. Stills, text and adjustment layers stay free.
import type { Asset, TimelineClip } from '../../types/project-model'

/** Clips with a real media file — video and sound. */
export function isLengthLockedClip(clip: Pick<TimelineClip, 'type'>): boolean {
  return clip.type === 'video' || clip.type === 'audio'
}

/** The SHOWN take's real file length (seconds), or undefined when nobody measured it yet.
 *  A take without its own length borrows `asset.duration` only when it is take 1 (the asset's own
 *  first file — `addAssetTake` never moves `asset.duration`); another take's length is never guessed. */
export function clipFileSecondsFromAsset(asset: Asset | null | undefined, clip: Pick<TimelineClip, 'takeIndex'>): number | undefined {
  if (!asset) return undefined
  const takes = asset.takes
  if (takes && takes.length > 0) {
    const idx = Math.max(0, Math.min(clip.takeIndex ?? asset.activeTakeIndex ?? 0, takes.length - 1))
    const own = takes[idx].duration
    if (own && own > 0) return own
    return idx === 0 && asset.duration && asset.duration > 0 ? asset.duration : undefined
  }
  return asset.duration && asset.duration > 0 ? asset.duration : undefined
}

/** The earliest a clip's START edge may go: never before the file's first frame, never before 0. */
export function clipEarliestStart(clip: Pick<TimelineClip, 'type' | 'startTime' | 'trimStart' | 'speed'>): number {
  if (!isLengthLockedClip(clip)) return 0
  return Math.max(0, clip.startTime - Math.max(0, clip.trimStart) / (clip.speed || 1))
}

/** THE start-edge trim (normal + ripple drag): the out-point stays put, the start goes to `wantStart`
 *  but stops at the file's first frame (and 0), and never closer than `minDur` to the end.
 *  trimStart moves by the same amount × speed. */
export function trimLeftEdgeTo(
  origin: { originalStartTime: number; originalDuration: number; originalTrimStart: number },
  clip: Pick<TimelineClip, 'type' | 'speed'>,
  wantStart: number,
  minDur = 0.5,
): { startTime: number; duration: number; trimStart: number } {
  const speed = clip.speed || 1
  const end = origin.originalStartTime + origin.originalDuration
  const earliest = clipEarliestStart({ type: clip.type, startTime: origin.originalStartTime, trimStart: origin.originalTrimStart, speed })
  const startTime = Math.max(earliest, Math.min(end - minDur, wantStart))
  return {
    startTime,
    duration: end - startTime,
    trimStart: Math.max(0, origin.originalTrimStart + (startTime - origin.originalStartTime) * speed),
  }
}

/** A clip may run one frame (at 48 fps) past its file before it counts as too long — a 6.04 s take is 6.04 s. */
export const FILE_LENGTH_SLACK = 1 / 48

export interface ShortenedClip { id: string; from: number; to: number }

/** REPAIR (owner 2026-11-13): every length-locked clip longer than its file — (file − trims) / speed — is
 *  shortened to the file. Never deleted, never moved (start and trimStart stay). Unknown file length = left as is.
 *  `skip` = clip ids already repaired once (an undone repair is the director's choice — never redone). */
export function fitClipsToFiles(
  clips: TimelineClip[],
  fileSecondsOf: (clip: TimelineClip) => number | undefined,
  skip: ReadonlySet<string> = new Set(),
): { clips: TimelineClip[]; shortened: ShortenedClip[] } {
  const shortened: ShortenedClip[] = []
  const next = clips.map(c => {
    if (!isLengthLockedClip(c) || skip.has(c.id)) return c
    const file = fileSecondsOf(c)
    if (file === undefined) return c
    const fits = Math.max(0.1, (file - Math.max(0, c.trimStart) - Math.max(0, c.trimEnd)) / (c.speed || 1))
    if (c.duration <= fits + FILE_LENGTH_SLACK) return c
    shortened.push({ id: c.id, from: c.duration, to: fits })
    return { ...c, duration: fits }
  })
  return { clips: shortened.length ? next : clips, shortened }
}

/** The plain Bell line when a linked partner freezes a trim at zero movement (owner 2026-11-13). */
export function linkedTrimBlockWords(partner: Pick<TimelineClip, 'type'>, atMinimum: boolean): string {
  const who = partner.type === 'audio' ? "The shot's sound clip" : 'The linked video clip'
  return atMinimum
    ? `${who} is only 0.5 s long — unlink it (Alt-drag) or fix its length.`
    : `${who} has no more file at that edge — unlink it (Alt-drag) or fix its length.`
}

export interface RefitSound { id: string; videoId: string; from: number; to: number }

/** REPAIR (owner 2026-11-13): a shot's linked sound clip made from the SAME file covers the same source range
 *  as its video. "Trimmed alone" is not recorded anywhere, so only the SQUISH SIGNATURE is repaired: a linked
 *  same-asset sound clip at exactly the 0.5 s minimum, starting with its video, shorter than it, with room on its
 *  track → it gets the video's start / length / trims / speed / take. Never deleted, never re-linked. `skip` = already repaired once. */
export function refitSquishedLinkedSound(
  clips: TimelineClip[],
  skip: ReadonlySet<string> = new Set(),
): { clips: TimelineClip[]; refit: RefitSound[] } {
  const byId = new Map(clips.map(c => [c.id, c]))
  const fix = new Map<string, TimelineClip>()
  const refit: RefitSound[] = []
  for (const v of clips) {
    if (v.type !== 'video') continue
    for (const id of v.linkedClipIds ?? []) {
      const s = byId.get(id)
      if (!s || s.type !== 'audio' || skip.has(s.id) || fix.has(s.id)) continue
      if (s.assetId !== v.assetId || !(s.linkedClipIds ?? []).includes(v.id)) continue
      const squished = Math.abs(s.duration - 0.5) < 1e-3 && Math.abs(s.startTime - v.startTime) < 1e-3
      if (!squished || v.duration <= s.duration + FILE_LENGTH_SLACK) continue
      // never stretched over another clip on the sound's track (the director's music stays)
      const end = v.startTime + v.duration
      if (clips.some(o => o.id !== s.id && o.trackIndex === s.trackIndex && o.startTime < end - 1e-3 && o.startTime + o.duration > v.startTime + 1e-3)) continue
      fix.set(s.id, {
        ...s, startTime: v.startTime, duration: v.duration, trimStart: v.trimStart, trimEnd: v.trimEnd, speed: v.speed,
        ...(v.takeIndex !== undefined ? { takeIndex: v.takeIndex } : {}),
      })
      refit.push({ id: s.id, videoId: v.id, from: s.duration, to: v.duration })
    }
  }
  return { clips: refit.length ? clips.map(c => fix.get(c.id) ?? c) : clips, refit }
}
