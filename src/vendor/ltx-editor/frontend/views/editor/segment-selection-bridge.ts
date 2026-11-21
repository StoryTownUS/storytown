/* ═══════════════════════════════════════════════════════════════
   Segment-selection bridge (t_134bc6b6, 2026-10-21).

   The dashed SHOT BOXES on the timeline are Segments (Story Town, src/stores/segment-store.ts),
   NOT clips — so the editor's own clip selection can never hold them. Their selection and
   deletion live in Story Town, and this module is the ONE seam the editor needs.

   Why a bridge and not an import: the editor is a FORK under src/vendor/ and its build does
   not resolve the app's `@/…` aliases. MuybridgeCanvasBridge (which CAN import both sides)
   registers the hooks here while the canvas is mounted. Unregistered = no boxes, and every
   call is a safe no-op (an editor mounted with no Story Town behind it must not crash).
   ═══════════════════════════════════════════════════════════════ */

/** What a delete of shot boxes did, in the numbers the toast needs. */
export interface ShotDeleteReport {
  deleted: number
  locked: number
  generating: number
}

/** Opaque shot JSON for the shot-undo stack — the editor can't import Segment (vendor/FORK). */
export interface SegmentSnapshot { id: string }

export interface SegmentSelectionHooks {
  /** ids of every shot box currently selected (empty when nothing is). */
  selectedIds: () => readonly string[]
  /** replace the box selection wholesale ([] = clear). */
  select: (ids: readonly string[]) => void
  /** every shot on the open timeline, as plain objects — the shot-undo stack reads it. */
  snapshots: () => readonly SegmentSnapshot[]
  /** put deleted shots BACK (Ctrl+Z). Returns how many came back. */
  restore: (segs: readonly SegmentSnapshot[]) => number
  /** one shot's current JSON, or null. Read BEFORE a delete that removes it. */
  snapshotOf: (segmentId: string) => SegmentSnapshot | null
  /* ── Shot ↔ sound link (t_67a9f769, 2026-10-21) — delete follows the link ────────────
     The SAME story as the clip menu: a sound piece and the shot made from it delete
     together unless the director un-linked them. These three doors are the editor's only
     view of it; the rules themselves live in src/lib/segments.ts (pure, tested). */
  /** shots still linked to this sound clip id. Null = the canvas is gone (keep the clips path). */
  linkedShotIdsOf: (clipId: string) => readonly string[] | null
  /** the sound clip a shot box is linked to (null when it isn't linked, or the canvas is gone). */
  linkedSoundClipIdOf: (segmentId: string) => string | null
  /** click a shot box; `opts.alt` = Premiere's Alt: the shot's sound piece is left alone. */
  deleteSelected: (ids: readonly string[], opts?: { altHeld?: boolean }) => ShotDeleteReport | null
  /** marquee: box ids whose range the rectangle touches. */
  hits: (start: number, end: number, topPx: number, bottomPx: number) => readonly string[]
  /** every box's [start, end) seconds + its track's row band, for the marquee in useTimelineDrag. */
  boxes: () => readonly { id: string; trackId: string; start: number; end: number; topPx: number; bottomPx: number }[]
  /** rows the marquee must not take boxes from (locked tracks). */
  lockedTrackIds: () => readonly string[]
  /** is this track's row locked? (Delete skips a box on a locked track, like a clip). */
  isTrackLocked: (trackId: string) => boolean
  /** LINKED MOVE (2026-10-21, owner: "linked means they move together"): slide these shots by
   *  `dt` seconds — called once when a dragged sound piece is dropped. */
  shiftShots?: (ids: readonly string[], dt: number) => void
}

let hooks: SegmentSelectionHooks | null = null

export function registerSegmentSelection(h: SegmentSelectionHooks | null): void { hooks = h }
export const hasSegmentSelection = (): boolean => hooks !== null
export const segmentSelectedIds = (): readonly string[] => hooks?.selectedIds() ?? []
export const selectSegments = (ids: readonly string[]): void => { hooks?.select(ids) }
export const segmentsTouchedBy = (start: number, end: number, top: number, bottom: number): readonly string[] =>
  hooks?.hits(start, end, top, bottom) ?? []
export const segmentBoxes = (): readonly { id: string; trackId: string; start: number; end: number; topPx: number; bottomPx: number }[] =>
  hooks?.boxes() ?? []
/** ids of every shot box on the open timeline (what Ctrl+A selects). */
export const segmentBoxIds = (): readonly string[] => (hooks?.boxes() ?? []).map((b) => b.id)
export const lockedSegmentTrackIds = (): readonly string[] => hooks?.lockedTrackIds() ?? []
export const deleteSegmentsById = (ids: readonly string[], opts?: { altHeld?: boolean }): ShotDeleteReport | null =>
  hooks ? hooks.deleteSelected(ids, opts) : null
export const isSegmentTrackLocked = (trackId: string): boolean => hooks?.isTrackLocked(trackId) ?? false
/* ── Shot ↔ sound link (t_67a9f769) — the editor's two questions about a delete ────────── */
/** Shots still linked to this sound clip. Null = no canvas (caller keeps the plain clips path). */
export const linkedShotsOfClip = (clipId: string): readonly string[] | null =>
  hooks ? (hooks.linkedShotIdsOf(clipId) ?? []) : null
/** The sound clip a shot box is linked to; null = not linked (or no canvas). */
export const linkedClipOfShot = (segmentId: string): string | null =>
  hooks?.linkedSoundClipIdOf(segmentId) ?? null
/* ── Shot-undo doors (t_67a9f769) — segments are OUTSIDE the editor's undo stack ────────── */
export const shotSnapshots = (): readonly SegmentSnapshot[] => hooks?.snapshots() ?? []
export const shotSnapshotOf = (id: string): SegmentSnapshot | null => hooks?.snapshotOf(id) ?? null
export const restoreShots = (segs: readonly SegmentSnapshot[]): number => hooks?.restore(segs) ?? 0
/** Slide shots by dt seconds (a linked sound piece moved). No canvas = no-op. */
export const shiftShots = (ids: readonly string[], dt: number): void => {
  if (ids.length && dt !== 0) hooks?.shiftShots?.(ids, dt)
}
/** A clip MOVE's shot follow-up (the drag's mouseup AND the AD's moveClips door): every moved clip's
 *  linked shots slide by that clip's own dt. */
export const shiftLinkedShots = (movedIds: Iterable<string>, dtOf: (clipId: string) => number): void => {
  for (const id of movedIds) {
    const dt = dtOf(id)
    if (Math.abs(dt) > 1e-6) shiftShots(linkedShotsOfClip(id) ?? [], dt)
  }
}
