/**
 * Send to timeline — the PURE planner (plan approved by the owner, 2026-10-26; job 2 of 7).
 *
 * The gold chain on the Muybridge canvas is a DRAFT of the editing order. "Send to timeline"
 * turns that draft into real timeline clips. This module owns the ONE pure function that decides
 * WHAT lands and WHERE — `planSendToTimeline`. It is pure on purpose: the canvas button, the
 * right-click menu and the 1st AD tool all call the same plan, and the plan is testable without
 * a DOM, a store or a React tree.
 *
 * Two orders, never wired together (owner rule):
 *  - planning order  = the storyboard rows (`ShotRow.order`) — NOT this module's business;
 *  - editing order   = the TIMELINE clips — this module is the one that writes it.
 *
 * Rules baked in here (spec VERBATIM):
 *  - a shot with a video lands as a VIDEO clip; a shot with only a picture lands as a STILL
 *    (asset type `'image'`) lasting `durationSeconds`; on track V1 (trackIndex 0).
 *  - a shot with NEITHER → `{ ok:false }` naming the shot. NEVER a silent skip.
 *  - an empty list → `{ ok:false }`.
 *  - 'end'       — after the last clip of V1; nothing else moves; `covered = []`. When the batch
 *                  has any video its linked sound lands on the batch's audio track, so the start
 *                  is `max(end of V1, end of that audio track)` — 'end' never overlaps anything.
 *  - 'insert'    — at the playhead; every clip on EVERY track starting at/after the playhead is
 *                  pushed later by the total length; a clip SPANNING the playhead is SPLIT at the
 *                  playhead by the editor's OWN `splitClipsAtTime` (head keeps the stretch, tail
 *                  grows its trimStart, video+audio halves stay linked) — never covered.
 *  - 'overwrite' — at the playhead; the block is split at its start AND its end with
 *                  `splitClipsAtTime`, then ONLY the pieces fully inside [start, end) are dropped —
 *                  a 10 s clip overlapped by 1 s loses exactly 1 s, never the whole clip. `covered`
 *                  names every dropped piece (id + seconds + trackIndex); the caller shows
 *                  "This will cover N clips (X s)." A sent VIDEO brings linked sound onto the
 *                  batch's audio track, and that audio range is overwritten and reported the same
 *                  way. Two clips never overlap on one track.
 *
 * Durable media: a shot's `mediaKey` is a durable MediaKey (the vault), never a `blob:`/`data:`
 * URL. `media.url` is the display URL for THIS session and is what the asset's `path` carries —
 * a KEY in `path` is a bug (the timeline can't play a key). The plan hands the pairs back in
 * `rememberKeys` so the caller records durability with `rememberAssetMediaKey`, exactly like
 * `MuybridgeCanvasBridge.addToTimeline` does.
 */
import type { Asset, TimelineClip, Timeline, Track } from '@ltx-editor/types/project-model'
import { DEFAULT_COLOR_CORRECTION } from '@ltx-editor/types/project-model'
import type { EditorState } from '@ltx-editor/views/editor/editor-state'
import { selectActiveTimeline, selectClips } from '@ltx-editor/views/editor/editor-selectors'
import { splitClipsAtTime } from '@ltx-editor/views/editor/editor-actions'

export type SendMode = 'end' | 'insert' | 'overwrite'

/** The media a shot sends: a durable key (the vault) plus the session display URL. */
export interface SendMedia {
  mediaKey: string
  url: string
}

export interface SendShot {
  shotId: string
  label: string
  durationSeconds: number
  video?: SendMedia
  picture?: SendMedia
}

export interface CoveredClip {
  clipId: string
  /** Exactly the seconds that leave the timeline for this clip (a trimmed piece, never more). */
  seconds: number
  /** The track the piece was on — V1 for pictures, the batch's audio track for linked sound. */
  trackIndex: number
}

export interface PlacedClip {
  shotId: string
  clipId: string
  kind: 'video' | 'image'
  start: number
  /** Where the clip really ends (start + its length) — the AD says these times back, never invents them. */
  end: number
  /** The shot's label as sent (the clip's name on the timeline). */
  label: string
}

/** A durability pair the caller must record: asset id → its vault MediaKey. */
export interface RememberKey {
  assetId: string
  mediaKey: string
}

export type SendPlan =
  | {
      ok: true
      nextState: EditorState
      covered: CoveredClip[]
      placed: PlacedClip[]
      rememberKeys: RememberKey[]
    }
  | { ok: false; reason: string }

/** The one video track every sent picture lands on (V1). */
const V1 = 0

/** Float slack — a clip edge exactly on the playhead counts as at-it, never as spanning it. */
const EPS = 1e-6

/** Round to 6 decimals so float noise never leaks into a `start`/`seconds` handed to a caller. */
const round = (n: number): number => Math.round(n * 1e6) / 1e6

/** The kind of media a shot sends: a video if it has one, else its still. Null when it has neither. */
function mediaOf(shot: SendShot): { kind: 'video' | 'image'; media: SendMedia } | null {
  if (shot.video?.mediaKey) return { kind: 'video', media: shot.video }
  if (shot.picture?.mediaKey) return { kind: 'image', media: shot.picture }
  return null
}

/**
 * Build the timeline Asset for one shot. `path` is the SESSION URL (a video/image element can
 * open it); the durable mediaKey travels separately in `rememberKeys` — never in `path`.
 */
function assetForShot(shot: SendShot, kind: 'video' | 'image', url: string): Asset {
  const duration = shot.durationSeconds > 0 ? shot.durationSeconds : 5
  return {
    id: `send-${kind}-${shot.shotId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type: kind === 'video' ? 'video' : 'image',
    path: url,
    prompt: shot.label,
    resolution: '',
    duration,
    createdAt: Date.now(),
  } as Asset
}

/**
 * A timeline clip for one asset. Mirrors the editor's own (private) `createTimelineClipFromAsset`
 * — the same field set and defaults — so a sent clip is indistinguishable from a dropped one.
 * Kept here rather than in the vendor file: the vendor one is module-private, and the bridge
 * route is the one we own.
 */
function clipFromAsset(asset: Asset, trackIndex: number, startTime: number): TimelineClip {
  return {
    id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
    assetId: asset.id,
    type: asset.type === 'adjustment' ? 'adjustment' : asset.type,
    startTime,
    duration: asset.duration || 5,
    trimStart: 0,
    trimEnd: 0,
    speed: 1,
    reversed: false,
    muted: false,
    volume: 1,
    trackIndex,
    asset,
    flipH: false,
    flipV: false,
    transitionIn: { type: 'none', duration: 0 },
    transitionOut: { type: 'none', duration: 0 },
    colorCorrection: { ...DEFAULT_COLOR_CORRECTION },
    opacity: 100,
  } as TimelineClip
}

/** A linked audio clip that mirrors a video clip on the batch's audio track (linked both ways). */
function linkedAudioClip(videoClip: TimelineClip, audioTrackIndex: number): TimelineClip {
  return {
    ...videoClip,
    id: `${videoClip.id}-audio`,
    type: 'audio',
    trackIndex: audioTrackIndex,
    transitionIn: { type: 'none', duration: 0 },
    transitionOut: { type: 'none', duration: 0 },
    linkedClipIds: [videoClip.id],
  } as TimelineClip
}

/** The end of a track = the furthest `start + duration` on it (0 when empty). */
function endOfTrack(timeline: Timeline, trackIndex: number): number {
  let end = 0
  for (const c of timeline.clips) {
    if (c.trackIndex !== trackIndex) continue
    end = Math.max(end, c.startTime + c.duration)
  }
  return end
}

/** Ids of every clip on EVERY track that strictly spans `time` (starts before it, ends after it). */
function clipsSpanning(clips: TimelineClip[], time: number): string[] {
  return clips
    .filter(c => time - c.startTime > EPS && c.startTime + c.duration - time > EPS)
    .map(c => c.id)
}

/** Shift every clip whose start is at/after `from` later by `seconds` (identity preserved). */
function shiftClipsFrom(clips: TimelineClip[], from: number, seconds: number): TimelineClip[] {
  return clips.map(c =>
    c.startTime >= from - EPS ? { ...c, startTime: round(c.startTime + seconds) } : c,
  )
}

/**
 * Decide what "Send to timeline" does. Pure: never touches a store, never writes the vault,
 * never asks a question. Returns the next `EditorState` plus the reports the caller needs
 * (`covered` for the Overwrite confirmation, `placed` for the read-back by clip id, `rememberKeys`
 * for durability).
 */
export function planSendToTimeline(
  state: EditorState,
  shots: SendShot[],
  mode: SendMode,
  playheadSec: number,
): SendPlan {
  if (shots.length === 0) return { ok: false, reason: 'Nothing to send — pick a shot first.' }

  // Every shot must carry media AND an openable URL. Refuse the WHOLE send and name the offender
  // (never skip, never fall back to the key).
  for (const shot of shots) {
    const media = mediaOf(shot)
    if (!media) {
      return { ok: false, reason: `Shot '${shot.label}' has no picture or video yet. Nothing sent.` }
    }
    if (!media.media.url) {
      return { ok: false, reason: `Couldn't open the picture for '${shot.label}' — nothing sent.` }
    }
  }

  const timeline = selectActiveTimeline(state)
  if (!timeline) return { ok: false, reason: 'No timeline is open — nothing to send to.' }

  // The audio track a sent video's sound lands on: the first audio track, else a new one appended.
  const hasVideo = shots.some(s => mediaOf(s)!.kind === 'video')
  let tracks: Track[] = timeline.tracks
  let audioTrackIndex = tracks.findIndex(t => (t.kind ?? 'video') === 'audio')
  if (hasVideo && audioTrackIndex < 0) {
    const audioCount = tracks.filter(t => (t.kind ?? 'video') === 'audio').length
    tracks = [
      ...tracks,
      { id: `track-audio-${Date.now()}`, name: `A${audioCount + 1}`, muted: false, locked: false, kind: 'audio' },
    ]
    audioTrackIndex = tracks.length - 1
  }

  // Build the clips for the shots first: the total length drives 'end' and 'insert'.
  const built: {
    shotId: string
    label: string
    asset: Asset
    kind: 'video' | 'image'
    duration: number
    mediaKey: string
  }[] = []
  for (const shot of shots) {
    const { kind, media } = mediaOf(shot)!
    const asset = assetForShot(shot, kind, media.url)
    built.push({ shotId: shot.shotId, label: shot.label, asset, kind, duration: asset.duration!, mediaKey: media.mediaKey })
  }
  const totalLength = built.reduce((sum, b) => sum + b.duration, 0)

  const placed: PlacedClip[] = []
  const covered: CoveredClip[] = []
  const rememberKeys: RememberKey[] = []
  const newClips: TimelineClip[] = []
  const newAssets: Asset[] = []

  // Where the first new clip starts.
  let cursor: number
  if (mode === 'end') {
    // 'end' promises nothing moves and nothing is covered — so when sound comes along it starts
    // after the FARTHEST of the two tracks the batch touches.
    const v1End = endOfTrack(timeline, V1)
    cursor = hasVideo && audioTrackIndex >= 0
      ? Math.max(v1End, endOfTrack(timeline, audioTrackIndex))
      : v1End
  } else {
    cursor = Math.max(0, playheadSec)
  }
  // The block start must be captured BEFORE the loop advances `cursor` — Insert and Overwrite
  // both act at the playhead, not at the end of the new clips.
  const blockStart = round(cursor)

  for (const b of built) {
    const clip = clipFromAsset(b.asset, V1, cursor)
    clip.duration = b.duration
    newClips.push(clip)
    newAssets.push(b.asset)
    rememberKeys.push({ assetId: b.asset.id, mediaKey: b.mediaKey })

    // A video brings its own sound onto the batch's audio track, linked both ways (the editor does
    // this for a dropped video too). A still is picture-only — no audio clip.
    if (b.kind === 'video' && audioTrackIndex >= 0) {
      const audio = linkedAudioClip(clip, audioTrackIndex)
      clip.linkedClipIds = [audio.id]
      newClips.push(audio)
      rememberKeys.push({ assetId: audio.assetId!, mediaKey: b.mediaKey })
    }

    placed.push({ shotId: b.shotId, clipId: clip.id, kind: b.kind, start: round(cursor), end: round(cursor + b.duration), label: b.label })
    cursor += b.duration
  }

  let nextClips: TimelineClip[]
  let nextTracks: Track[] = tracks

  if (mode === 'end') {
    nextClips = [...timeline.clips, ...newClips]
  } else if (mode === 'insert') {
    const at = blockStart
    // Split first (the editor's own reducer fixes trimEnd/trimStart AND keeps the video+audio
    // halves linked), then push everything that now starts at/after the playhead.
    const before = selectClips(state)
    const splitState = splitClipsAtTime(state, clipsSpanning(before, at), at)
    const splitClips = selectClips(splitState)
    nextClips = [...shiftClipsFrom(splitClips, at, totalLength), ...newClips]
  } else {
    // overwrite — split the block out with the editor's own reducer, then drop ONLY the pieces
    // fully inside [start, end). Never a whole-clip delete for a partial overlap.
    const at = blockStart
    const blockEnd = round(at + totalLength)

    // Only these tracks take the new clips, so only these tracks are overwritten.
    const affectedTracks = new Set<number>([V1])
    if (hasVideo && audioTrackIndex >= 0) affectedTracks.add(audioTrackIndex)

    let work = state
    const beforeInsert = clipsSpanning(selectClips(work), at)
    if (beforeInsert.length) work = splitClipsAtTime(work, beforeInsert, at)
    const beforeEnd = clipsSpanning(selectClips(work), blockEnd)
    if (beforeEnd.length) work = splitClipsAtTime(work, beforeEnd, blockEnd)

    const splitClips = selectClips(work)
    const droppedIds = new Set<string>()
    for (const c of splitClips) {
      if (!affectedTracks.has(c.trackIndex)) continue
      const end = c.startTime + c.duration
      if (c.startTime >= at - EPS && end <= blockEnd + EPS && c.duration > EPS) {
        droppedIds.add(c.id)
        covered.push({ clipId: c.id, seconds: round(c.duration), trackIndex: c.trackIndex })
      }
    }
    nextClips = splitClips
      .filter(c => !droppedIds.has(c.id))
      .map(c => (c.linkedClipIds ? { ...c, linkedClipIds: c.linkedClipIds.filter(id => !droppedIds.has(id)) } : c))
      .concat(newClips)
  }

  return {
    ok: true,
    nextState: {
      ...state,
      editorModel: {
        ...state.editorModel,
        assets: [...newAssets, ...state.editorModel.assets],
        timelines: state.editorModel.timelines.map(tl =>
          tl.id === timeline.id ? { ...tl, tracks: nextTracks, clips: nextClips } : tl,
        ),
      },
    },
    covered,
    placed,
    rememberKeys,
  }
}
