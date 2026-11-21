// Story Town — seamless cuts (owner 2026-11-13). The program monitor pre-loads every video clip
// that starts within the preroll window, on ANY track (a clip stacked on a higher track that starts
// mid-way through another is a cut too) — before, only the clip after the current one's END was
// loaded, so a stacked clip loaded at the cut = a black frame.
import type { TimelineClip } from '../../types/project-model'

/** Video clips (by id, any track) whose start falls in (time, time + windowSec]. Same-track
 *  back-to-back cuts are covered by the same rule: the next clip starts at the current one's end. */
export function clipsToPreload(clips: TimelineClip[], time: number, windowSec: number): TimelineClip[] {
  return clips.filter(c =>
    c.type !== 'audio' && c.type !== 'text' && c.type !== 'adjustment'
    && c.asset?.type === 'video'
    && c.startTime > time && c.startTime <= time + windowSec)
}
