/* ─── Timeline delete — ONE action, TWO doors (2026-10-25) ────────────────────────────────
   The Delete key (useEditorKeyboard `edit.delete`) and the AD's "delete from the timeline"
   both call `deleteTimelineItems` — never an AD-only copy. The body was lifted verbatim out
   of the keyboard handler so the link rules, locked-track skips and Ctrl+Z stay identical.

   Premiere rule (owner): LINKED → deleting either the sound piece or its shot takes both
   (undo brings both back). UN-linked → only what is asked. `keepLinks` = Premiere's Alt.

   Shot undo (t_67a9f769): a SHOT (a Segment) is NOT an editor clip, so a delete that removes
   shots parks them here and Ctrl+Z (edit.undo) puts them back. `depth` = the editor undoStack
   length right AFTER the delete; `pushed` = did the editor itself push a step for it. A LATER
   editor step makes the entry stale, so it is dropped when the depth no longer matches. */
import type { EditorState } from './editor-state'
import type { EditorActions } from './editor-store'
import { selectClips, selectTracks } from './editor-selectors'
import { rippleDeleteClips } from './premiere-edits'
import {
  deleteSegmentsById, linkedShotsOfClip, shotSnapshots, shotSnapshotOf,
  type SegmentSnapshot,
} from './segment-selection-bridge'

/** `marked` = the push itself marked a 'timeline' step in the app-wide undo order (a shot-only edit with no
 *  editor step, e.g. clip-relink) — the undo unmarks it. */
interface ShotUndoEntry { depth: number; pushed: boolean; segs: SegmentSnapshot[]; marked?: boolean }
const shotUndo: ShotUndoEntry[] = []

/** Park the shots a delete removed. `depth` = editor undoStack length right AFTER the delete. */
export function pushShotUndo(segs: readonly SegmentSnapshot[], depth: number, pushed: boolean, marked = false): void {
  shotUndo.push({ depth, pushed, segs: [...segs], ...(marked ? { marked } : {}) })
  if (shotUndo.length > 50) shotUndo.splice(0, shotUndo.length - 50)
}

/** Ctrl+Z: the parked shots for THIS editor depth (stale entries above it are dropped), or null. */
export function popShotUndo(depth: number): ShotUndoEntry | null {
  while (shotUndo.length && shotUndo[shotUndo.length - 1].depth > depth) shotUndo.pop()
  const top = shotUndo[shotUndo.length - 1]
  if (top && top.depth === depth) { shotUndo.pop(); return top }
  return null
}

export interface TimelineDeleteReport {
  /** shot ids really gone (read back after the delete). */
  removedShotIds: string[]
  /** clip ids handed to the editor's delete (incl. linked pieces). */
  deletedClipIds: string[]
  /** asked-for clips skipped because their track is locked. */
  lockedClipIds: string[]
}

export function deleteTimelineItems(
  getState: () => EditorState,
  editorActions: Pick<EditorActions, 'deleteClips'>,
  ask: { clipIds: Iterable<string>; shotIds: readonly string[]; keepLinks?: boolean },
): TimelineDeleteReport {
  const state = getState()
  const keepLinks = !!ask.keepLinks
  const sel = new Set(ask.clipIds)
  const boxIds = [...ask.shotIds]
  const clips = selectClips(state)
  const tracks = selectTracks(state)
  const isLocked = (clipId: string) => {
    const c = clips.find(cl => cl.id === clipId)
    return !!c && !!tracks[c.trackIndex]?.locked
  }
  // 1. clips asked for (old rule for clip↔clip links kept as-is)
  const deleteIds = new Set<string>()
  const lockedClipIds: string[] = []
  for (const id of sel) {
    if (isLocked(id)) { lockedClipIds.push(id); continue }
    deleteIds.add(id)
    const clip = clips.find(cl => cl.id === id)
    if (clip?.linkedClipIds) {
      const allLinkedSelected = clip.linkedClipIds.every(lid => sel.has(lid))
      if (allLinkedSelected) clip.linkedClipIds.forEach(lid => deleteIds.add(lid))
    }
  }
  // 2. shots: the asked boxes + every shot still linked to a sound piece being deleted
  const shotIds = new Set<string>(boxIds)
  if (!keepLinks) {
    for (const id of deleteIds) {
      if (clips.find(cl => cl.id === id)?.type !== 'audio') continue
      for (const sid of linkedShotsOfClip(id) ?? []) shotIds.add(sid)
    }
  }
  // 3. snapshot shots BEFORE they go (Ctrl+Z needs their JSON), then delete them. Locked /
  //    still-making shots are skipped by removeShot's door (it toasts) — they stay.
  const depthBefore = getState().history.undoStack.length
  const snaps: SegmentSnapshot[] = []
  for (const id of shotIds) { const sn = shotSnapshotOf(id); if (sn) snaps.push(sn) }
  if (shotIds.size > 0) deleteSegmentsById([...shotIds])
  const alive = new Set(shotSnapshots().map(sn => sn.id))
  const removed = snaps.filter(sn => !alive.has(sn.id))
  // 4. a deleted, linked shot BOX takes its sound piece (not if that track is locked)
  if (!keepLinks) {
    for (const sn of removed) {
      const seg = sn as unknown as { id: string; source?: { kind?: string; clipId?: string }; soundUnlinked?: boolean }
      if (!boxIds.includes(seg.id)) continue
      const cid = seg.source?.kind === 'sound' && !seg.soundUnlinked ? seg.source.clipId : undefined
      if (cid && !isLocked(cid) && clips.some(cl => cl.id === cid)) deleteIds.add(cid)
    }
  }
  // 5. ONE editor step for all the clips
  if (deleteIds.size > 0) editorActions.deleteClips([...deleteIds])
  const depthAfter = getState().history.undoStack.length
  if (removed.length > 0) pushShotUndo(removed, depthAfter, depthAfter > depthBefore)
  return { removedShotIds: removed.map(r => r.id), deletedClipIds: [...deleteIds], lockedClipIds }
}

/* ─── Ripple Delete — ONE action, TWO doors (AD-DOOR-2, 2026-11-08) ─────────────────────────
   The Ripple Delete key (useEditorKeyboard `edit.rippleDelete`) and the AD's `rippleDelete`
   both call this — lifted verbatim out of the key handler: `rippleDeleteClips` (premiere-edits)
   removes the clips (+ their linked pieces) and pulls everything after them left, per track;
   locked tracks are left alone. ONE editor step (setTimelineClips). Reports what really went,
   read back from the editor state AFTER the write. */
export interface RippleDeleteReport {
  /** clip ids really gone (asked + their linked pieces), read back after the write. */
  deletedClipIds: string[]
  /** asked-for clips kept because their track is locked. */
  lockedClipIds: string[]
}

export function rippleDeleteTimelineItems(
  getState: () => EditorState,
  editorActions: Pick<EditorActions, 'setTimelineClips' | 'clearClipSelection'>,
  clipIds: Iterable<string>,
): RippleDeleteReport {
  const state = getState()
  const sel = new Set(clipIds)
  const before = selectClips(state)
  const tracks = selectTracks(state)
  const locked = new Set<number>()
  tracks.forEach((t, i) => { if (t.locked) locked.add(i) })
  editorActions.setTimelineClips(rippleDeleteClips(before, sel, locked))
  editorActions.clearClipSelection()
  const after = new Set(selectClips(getState()).map(c => c.id))
  return {
    deletedClipIds: before.filter(c => !after.has(c.id)).map(c => c.id),
    lockedClipIds: before.filter(c => sel.has(c.id) && after.has(c.id) && locked.has(c.trackIndex)).map(c => c.id),
  }
}
