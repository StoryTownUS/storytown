// Display-only track labels for the timeline track headers (plan rule 9,
// muybridge-send-to-timeline.md): the FIRST video track is named "Storyline"
// on screen — it is the film as it should be: the base.
//
// Pure helpers: they NEVER mutate or write track.name — the stored name stays
// "V1" for the saved project, the AD and exports. Rename-only on screen.

import type { Track } from '../../types/project-model'

/** Default video track name produced by addTrack/editor-actions (e.g. V1, V2). */
const DEFAULT_VIDEO_NAME = /^V\d+$/

/**
 * Video classification mirrors the timeline's own ordering
 * (VideoEditorTimelineEditingPanel orderedTracks): a track is a video track
 * when it is not a subtitle track and its kind is not 'audio'.
 */
export function isVideoTrack(track: Track): boolean {
  return track.type !== 'subtitle' && track.kind !== 'audio'
}

/** The first (lowest) video track in stored order, by id. */
export function firstVideoTrackId(tracks: Track[]): string | null {
  return tracks.find(isVideoTrack)?.id ?? null
}

/**
 * The label shown in the track header. Audio and subtitle tracks always show
 * their stored name; the first video track shows "Storyline" UNLESS the user
 * renamed it away from the default `V<n>` pattern — then their name wins.
 */
export function trackLabel(track: Track, tracks: Track[]): string {
  if (!isVideoTrack(track)) return track.name
  if (firstVideoTrackId(tracks) !== track.id) return track.name
  return DEFAULT_VIDEO_NAME.test(track.name) ? 'Storyline' : track.name
}
