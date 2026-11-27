/* ═══════════════════════════════════════════════════════════════
   Delete gap — the PURE planner (t_c11f8c70).

   Owner's rule (plan `muybridge-send-to-timeline.md` rules 11–13):
   a Delete-gap closes the hole on ITS track only, DaVinci style.

     1. Only clips ON THE GAP'S TRACK that start at/after `gap.endTime` slide
        left by the gap length. Clips on other tracks are left where they are.
     2. A slid clip's LINKED partner slides with it, wherever it lives (a shot's
        own sound on A1 slides with its V1 clip). The link is asked of the
        caller through `linkedOf` — this file must not know Story Town types.
        Music/score that is not linked does NOT move.
     3. Every shot box (a Segment) whose clip slid moves by the same amount.
     4. REFUSE (return a reason — never silently do nothing) when a slide would
        land a moved clip on top of a clip on another track that does not move.

   Pure: no React, no store, no `@/…` import (this file is a vendor FORK — its
   build does not resolve the app's aliases). Everything it needs is an argument.
   ═══════════════════════════════════════════════════════════════ */

/** The slice of a timeline clip this planner needs (identity is `id`). */
export interface GapClip {
  id: string
  trackIndex: number
  startTime: number
  duration: number
}

/** The slice of a Story Town segment (shot box) this planner needs. */
export interface GapSegment {
  id: string
  /** the clip this shot box belongs to (the generated take / the sound source). */
  clipId?: string
  start: number
  duration: number
}

/** The selected gap: the hole on ONE track, [startTime, endTime). */
export interface GapRange {
  trackIndex: number
  startTime: number
  endTime: number
}

/** A shot box's new position, by id (never array position). */
export interface SegmentMove {
  id: string
  start: number
  end: number
}

export type CloseGapResult =
  | { ok: true; clips: GapClip[]; segmentMoves: SegmentMove[] }
  | { ok: false; reason: string }

const EPS = 1e-6

/** Two time ranges touch/overlap (half-open, EPS-tolerant). */
function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd - EPS && aEnd > bStart + EPS
}

/**
 * Ask the caller which clips are linked to `clipId` (its partners, any track).
 * The editor wires this to its own clip link rule + Story Town's shot↔sound
 * `isSoundLinked`/`linkedShotsOfClip`. Must return [] for an unknown clip.
 */
export type LinkedOf = (clipId: string) => readonly string[]

/**
 * Plan a Delete-gap. Returns the new clip array (only the clips that moved are
 * replaced) plus the shot-box moves the caller must apply to the segment store.
 * Never mutates its arguments. A refusal carries a human reason.
 */
export function planCloseGap(
  clips: readonly GapClip[],
  segments: readonly GapSegment[],
  gap: GapRange,
  linkedOf: LinkedOf,
): CloseGapResult {
  const gapDuration = gap.endTime - gap.startTime
  if (!(gapDuration > 0)) return { ok: false, reason: 'the gap has no length' }

  const byId = new Map(clips.map((c) => [c.id, c]))

  // ── Which clips move? On the gap's track, at/after the gap's end ────────────
  const moving = new Set<string>()
  for (const clip of clips) {
    if (clip.trackIndex === gap.trackIndex && clip.startTime >= gap.endTime - EPS) {
      moving.add(clip.id)
    }
  }
  if (moving.size === 0) {
    // Nothing to slide — closing an already-empty tail is a valid no-op.
    return { ok: true, clips: [...clips], segmentMoves: [] }
  }

  // ── A slid clip drags its linked partners (any track) ──────────────────────
  for (const id of [...moving]) {
    for (const partnerId of linkedOf(id)) {
      if (byId.has(partnerId)) moving.add(partnerId)
    }
  }
  // A partner added above may itself be linked (chains) — walk to a fixed point.
  let grew = true
  while (grew) {
    grew = false
    for (const id of [...moving]) {
      for (const partnerId of linkedOf(id)) {
        if (byId.has(partnerId) && !moving.has(partnerId)) {
          moving.add(partnerId)
          grew = true
        }
      }
    }
  }

  // ── New positions, then the overlap check ─────────────────────────────────
  const shifted = new Map<string, GapClip>()
  for (const id of moving) {
    const clip = byId.get(id)!
    shifted.set(id, { ...clip, startTime: Math.max(0, clip.startTime - gapDuration) })
  }

  // Every clip that STAYS PUT must not be run over by one that moves onto its track.
  // (Clips on other tracks are parallel lanes, so they never collide.) A linked partner
  // dragged across tracks is checked on the track it lands on.
  for (const id of moving) {
    const next = shifted.get(id)!
    const nextEnd = next.startTime + next.duration
    for (const other of clips) {
      if (moving.has(other.id)) continue
      if (other.trackIndex !== next.trackIndex) continue
      if (overlaps(next.startTime, nextEnd, other.startTime, other.startTime + other.duration)) {
        return {
          ok: false,
          reason: `Moving “${id}” would overlap another clip on track ${next.trackIndex + 1}.`,
        }
      }
    }
  }

  // ── Shot boxes (segments): the ones whose clip slid move the same amount ──
  const segmentMoves: SegmentMove[] = []
  for (const seg of segments) {
    if (!seg.clipId || !moving.has(seg.clipId)) continue
    const start = Math.max(0, seg.start - gapDuration)
    segmentMoves.push({ id: seg.id, start, end: start + seg.duration })
  }

  const nextClips = clips.map((c) => shifted.get(c.id) ?? c)
  return { ok: true, clips: nextClips, segmentMoves }
}
