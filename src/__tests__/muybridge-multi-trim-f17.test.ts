/**
 * Bug F17 — Muybridge timeline multi-select TRIM.
 *
 * Premiere behavior: with N clips selected, dragging the edge of ONE of them
 * trims EVERY selected clip by the same *delta* (the time the dragged edge moved),
 * not by the same absolute new start/end. Single-clip (group of 1) behavior must
 * be byte-identical to the legacy single-clip trim path.
 *
 * Reported by the owner while cutting Klotho live.
 */
import { describe, it, expect } from 'vitest'
import {
  computeGroupTrim,
  resolveTrimSelection,
  buildTrimGroup,
  type TrimGroupMember,
} from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils'

const PPS = 100 // pixels per second — 1px == 0.01s

/** Minimal TimelineClip factory (only fields the trim math touches). */
function clip(id: string, startTime: number, duration: number, extra: Partial<any> = {}): any {
  return {
    id,
    assetId: null,
    type: 'video',
    startTime,
    duration,
    trimStart: extra.trimStart ?? 0,
    trimEnd: extra.trimEnd ?? 0,
    speed: extra.speed ?? 1,
    trackIndex: extra.trackIndex ?? 0,
    linkedClipIds: extra.linkedClipIds,
    asset: extra.asset ?? null,
  }
}

/** Tiny fake so the helper can read a clip's max possible duration. */
const maxDuration = (c: { asset?: { duration?: number } | null }) =>
  c.asset?.duration ?? 1e9

function member(c: any, trackIndex = c.trackIndex): TrimGroupMember {
  return {
    id: c.id,
    startTime: c.startTime,
    duration: c.duration,
    trimStart: c.trimStart,
    speed: c.speed,
    trackIndex,
  }
}

describe('F17 multi-select trim', () => {
  it('trims ALL selected clips by the same delta on a LEFT edge drag', () => {
    // Two selected clips on different tracks, both 5s long.
    const a = clip('a', 10, 5)
    const b = clip('b', 10, 5)
    const clips = [a, b]

    // Drag A's left edge 1 second to the right (deltaTime = +1).
    const res = computeGroupTrim({
      clips,
      group: [member(a), member(b)],
      primaryId: 'a',
      edge: 'left',
      deltaTime: 1,
      getMaxClipDuration: maxDuration,
    })

    const A = res.clips.find(c => c.id === 'a')!
    const B = res.clips.find(c => c.id === 'b')!

    // Both move their start +1 and shrink duration by 1 — SAME delta.
    expect(A.startTime).toBeCloseTo(11, 6)
    expect(A.duration).toBeCloseTo(4, 6)
    expect(B.startTime).toBeCloseTo(11, 6)
    expect(B.duration).toBeCloseTo(4, 6)

    // Group-of-1 equivalence: helper reports each clip's effective signed delta.
    expect(res.deltas.get('a')).toBeCloseTo(1, 6)
    expect(res.deltas.get('b')).toBeCloseTo(1, 6)
  })

  it('trims ALL selected clips by the same delta on a RIGHT edge drag', () => {
    const a = clip('a', 10, 5)
    const b = clip('b', 2, 4, { trackIndex: 1 })
    const res = computeGroupTrim({
      clips: [a, b],
      group: [member(a), member(b)],
      primaryId: 'a',
      edge: 'right',
      deltaTime: -1.5, // shrink by 1.5s
      getMaxClipDuration: maxDuration,
    })

    const A = res.clips.find(c => c.id === 'a')!
    const B = res.clips.find(c => c.id === 'b')!

    expect(A.duration).toBeCloseTo(3.5, 6)
    expect(B.duration).toBeCloseTo(2.5, 6)
    // Right-edge trim must NOT move starts.
    expect(A.startTime).toBeCloseTo(10, 6)
    expect(B.startTime).toBeCloseTo(2, 6)
    expect(res.deltas.get('a')).toBeCloseTo(-1.5, 6)
    expect(res.deltas.get('b')).toBeCloseTo(-1.5, 6)
  })

  it('clamps the shared delta to the most-constrained selected clip (left edge, time 0)', () => {
    // B starts at 1s, and the shared delta is NEGATIVE (dragging the left edge
    // LEFT, extending leftward). B can only go -1s before crossing time 0.
    // (LENGTH = FILE, owner 2026-11-13: both have 5 s of source before their in-point, so only time 0 limits.)
    const a = clip('a', 10, 5, { trimStart: 5 })
    const b = clip('b', 1, 5, { trimStart: 5 })
    const res = computeGroupTrim({
      clips: [a, b],
      group: [member(a), member(b)],
      primaryId: 'a',
      edge: 'left',
      deltaTime: -3, // wants -3 but B can only do -1
      getMaxClipDuration: maxDuration,
    })

    expect(res.deltas.get('a')).toBeCloseTo(-1, 6)
    expect(res.deltas.get('b')).toBeCloseTo(-1, 6)
    expect(res.clips.find(c => c.id === 'a')!.startTime).toBeCloseTo(9, 6)
    expect(res.clips.find(c => c.id === 'b')!.startTime).toBeCloseTo(0, 6)
    // No clip may cross time 0.
    for (const c of res.clips) expect(c.startTime).toBeGreaterThanOrEqual(-1e-9)
    expect(res.constrainedBy).toBe('time0')
  })

  it('clamps to the 0.5s minimum duration and reports which clip constrained it', () => {
    const a = clip('a', 10, 3)
    const b = clip('b', 10, 1.2) // can only shrink by 0.7s
    const res = computeGroupTrim({
      clips: [a, b],
      group: [member(a), member(b)],
      primaryId: 'a',
      edge: 'right',
      deltaTime: -5,
      getMaxClipDuration: maxDuration,
    })

    expect(res.deltas.get('a')).toBeCloseTo(-0.7, 6)
    expect(res.deltas.get('b')).toBeCloseTo(-0.7, 6)
    expect(res.clips.find(c => c.id === 'b')!.duration).toBeCloseTo(0.5, 6)
    expect(res.constrainedBy === 'minDuration' || res.constrainedBy === 'clip').toBe(true)
  })

  it('is byte-identical to the legacy single-clip path for a group of one', () => {
    const a = clip('a', 10, 5, { trimStart: 1.25 })
    const res = computeGroupTrim({
      clips: [a],
      group: [member(a)],
      primaryId: 'a',
      edge: 'left',
      deltaTime: 0.75,
      getMaxClipDuration: maxDuration,
    })
    const A = res.clips.find(c => c.id === 'a')!
    // Legacy math: newStart = orig + dt; newDur = orig - dt; trimStart += dt * speed
    expect(A.startTime).toBeCloseTo(10.75, 6)
    expect(A.duration).toBeCloseTo(4.25, 6)
    expect(A.trimStart).toBeCloseTo(1.25 + 0.75, 6)
  })

  it('respects per-clip speed when updating trimStart', () => {
    const a = clip('a', 10, 5, { speed: 2 })
    const res = computeGroupTrim({
      clips: [a],
      group: [member(a)],
      primaryId: 'a',
      edge: 'left',
      deltaTime: 1,
      getMaxClipDuration: maxDuration,
    })
    // trimStart advances by dt * speed = 2
    expect(res.clips.find(c => c.id === 'a')!.trimStart).toBeCloseTo(2, 6)
  })

  it('caps a RIGHT-edge extend at the tightest source-handle limit for the whole group', () => {
    // a has 6s of source left after its visible 5s; b has only 5.5s total.
    const a = clip('a', 10, 5, { asset: { duration: 11 } })
    const b = clip('b', 10, 5, { asset: { duration: 5.5 } })
    const res = computeGroupTrim({
      clips: [a, b],
      group: [member(a), member(b)],
      primaryId: 'a',
      edge: 'right',
      deltaTime: 3, // wants +3, but b can only grow 0.5s
      getMaxClipDuration: maxDuration,
    })

    // Shared delta capped at +0.5 so b never runs past its source.
    expect(res.deltas.get('a')).toBeCloseTo(0.5, 6)
    expect(res.deltas.get('b')).toBeCloseTo(0.5, 6)
    expect(res.clips.find(c => c.id === 'a')!.duration).toBeCloseTo(5.5, 6)
    expect(res.clips.find(c => c.id === 'b')!.duration).toBeCloseTo(5.5, 6)
    expect(res.constrainedBy).toBe('clip')
  })

  it('does not clamp when the primary is missing from the group (defensive)', () => {
    const a = clip('a', 10, 5)
    const res = computeGroupTrim({
      clips: [a],
      group: [member(a)],
      primaryId: 'does-not-exist',
      edge: 'right',
      deltaTime: 1,
      getMaxClipDuration: maxDuration,
    })
    // Falls back to the first group member's math rather than throwing.
    expect(res.clips.find(c => c.id === 'a')!.duration).toBeCloseTo(6, 6)
  })

  it('PPS guard: delta in seconds, not pixels', () => {
    // Sanity: helper receives seconds. 1px @100pps == 0.01s.
    const a = clip('a', 0, 5)
    const res = computeGroupTrim({
      clips: [a],
      group: [member(a)],
      primaryId: 'a',
      edge: 'right',
      deltaTime: 100 / PPS, // 1 second
      getMaxClipDuration: maxDuration,
    })
    expect(res.clips.find(c => c.id === 'a')!.duration).toBeCloseTo(6, 6)
  })
})

// ---------------------------------------------------------------------------
// The mousedown wiring: this is where F17 actually bit. handleResizeStart used
// to clobber the selection, so the group never survived to handleResizeMove.
// These two helpers are the pure core of that wiring.
// ---------------------------------------------------------------------------
describe('F17 trim wiring (mousedown → group capture)', () => {
  it('PRESERVES an existing multi-selection when grabbing an already-selected clip', () => {
    const sel = resolveTrimSelection({
      selectedClipIds: new Set(['a', 'b', 'c']),
      clipId: 'b',
      linkExpand: new Set(['b']), // b has no links
      preserve: true,
      altKey: false,
    })
    // Regression guard: this used to return just { b }.
    expect([...sel].sort()).toEqual(['a', 'b', 'c'])
  })

  it('collapses to the grabbed clip (+ links) on a plain click of an unselected clip', () => {
    const sel = resolveTrimSelection({
      selectedClipIds: new Set(['a', 'b']),
      clipId: 'x',
      linkExpand: new Set(['x', 'x-audio']),
      preserve: false,
      altKey: false,
    })
    expect([...sel].sort()).toEqual(['x', 'x-audio'])
  })

  it('Alt+click acts on the grabbed clip only (no links)', () => {
    const sel = resolveTrimSelection({
      selectedClipIds: new Set(['a', 'b']),
      clipId: 'b',
      linkExpand: new Set(['b', 'b-audio']),
      preserve: true,
      altKey: true,
    })
    expect([...sel].sort()).toEqual(['a', 'b'])
  })

  it('buildTrimGroup returns undefined for a single clip (legacy path preserved)', () => {
    const a = clip('a', 10, 5)
    expect(buildTrimGroup({ clips: [a], selected: new Set(['a']), clipId: 'a', tool: 'select' })).toBeUndefined()
  })

  it('buildTrimGroup collects the whole multi-selection', () => {
    const a = clip('a', 10, 5)
    const b = clip('b', 10, 5, { trackIndex: 1 })
    const g = buildTrimGroup({ clips: [a, b], selected: new Set(['a', 'b']), clipId: 'a', tool: 'select' })!
    expect(g.map(m => m.id).sort()).toEqual(['a', 'b'])
  })

  it('buildTrimGroup keeps roll and ripple single-clip (edit-point semantics)', () => {
    const a = clip('a', 10, 5)
    const b = clip('b', 10, 5, { trackIndex: 1 })
    for (const tool of ['roll', 'ripple']) {
      expect(buildTrimGroup({ clips: [a, b], selected: new Set(['a', 'b']), clipId: 'a', tool })).toBeUndefined()
    }
  })

  it('buildTrimGroup skips locked-track members but keeps the grabbed clip', () => {
    const a = clip('a', 10, 5)
    const b = clip('b', 10, 5, { trackIndex: 1 })
    const g = buildTrimGroup({
      clips: [a, b],
      selected: new Set(['a', 'b']),
      clipId: 'a',
      tool: 'select',
      isTrackLocked: (ti) => ti === 1, // track 1 (b) is locked
    })
    // Only `a` remains → not a group.
    expect(g).toBeUndefined()
  })

  it('end-to-end: a preserved 3-clip selection yields a same-delta trim for all three', () => {
    const a = clip('a', 10, 5)
    const b = clip('b', 4, 8, { trackIndex: 1 })
    const c = clip('c', 2, 3, { trackIndex: 2 })
    const clips = [a, b, c]
    const selected = resolveTrimSelection({
      selectedClipIds: new Set(['a', 'b', 'c']),
      clipId: 'a',
      linkExpand: new Set(['a']),
      preserve: true,
      altKey: false,
    })
    const group = buildTrimGroup({ clips, selected, clipId: 'a', tool: 'select' })!
    const res = computeGroupTrim({
      clips,
      group,
      primaryId: 'a',
      edge: 'right',
      deltaTime: 2,
      getMaxClipDuration: maxDuration,
    })
    for (const id of ['a', 'b', 'c']) {
      const before = clips.find(c => c.id === id)!
      expect(res.clips.find(c => c.id === id)!.duration).toBeCloseTo(before.duration + 2, 6)
    }
  })
})
