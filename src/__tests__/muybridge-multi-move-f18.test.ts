/**
 * Bug F18 — Muybridge timeline multi-select MOVE.
 *
 * Premiere behavior: with N clips selected, a plain (no-modifier) mousedown on
 * one of the selected clips must KEEP the whole selection, so dragging it moves
 * every selected clip by the same time delta. Previously the mousedown wiring
 * unconditionally rebuilt the selection from the grabbed clip alone, so grabbing
 * an existing multi-selection collapsed it and only the grabbed clip (+ its
 * linked partner) moved.
 *
 * Reported by the owner while cutting Klotho live.
 *
 * The decision lives in the pure helper `resolveMoveSelection` (extracted the
 * same way F17 extracted `resolveTrimSelection`), so the shipped wiring is the
 * tested wiring — no DOM / testing-library needed.
 */
import { describe, it, expect } from 'vitest'
import { resolveMoveSelection } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils'

/** Minimal clip factory: only the fields the move-selection logic reads. */
function clip(id: string, extra: Partial<any> = {}): any {
  return {
    id,
    assetId: null,
    type: 'video',
    startTime: extra.startTime ?? 0,
    duration: extra.duration ?? 5,
    trimStart: 0,
    trimEnd: 0,
    speed: 1,
    trackIndex: extra.trackIndex ?? 0,
    linkedClipIds: extra.linkedClipIds,
    asset: null,
  }
}

/** Reproduces the wiring step that builds the drag group from the selection. */
function buildOriginalPositions(
  clips: any[],
  effectiveSelection: Set<string>,
  clickedId: string,
): Record<string, { startTime: number; trackIndex: number }> {
  const out: Record<string, { startTime: number; trackIndex: number }> = {}
  for (const c of clips) {
    if (effectiveSelection.has(c.id)) out[c.id] = { startTime: c.startTime, trackIndex: c.trackIndex }
  }
  // "Always ensure the clicked clip is in the group" guard, verbatim from the hook.
  if (!out[clickedId]) {
    const c = clips.find(x => x.id === clickedId)!
    out[clickedId] = { startTime: c.startTime, trackIndex: c.trackIndex }
  }
  return out
}

/** Simulate a group move: apply one shared time delta to every originalPosition. */
function moveBy(
  orig: Record<string, { startTime: number; trackIndex: number }>,
  delta: number,
): Record<string, number> {
  const next: Record<string, number> = {}
  for (const id of Object.keys(orig)) next[id] = orig[id].startTime + delta
  return next
}

describe('F18 multi-select move wiring (mousedown → drag group)', () => {
  it('TEST 1 — plain mousedown on an ALREADY-selected clip keeps the whole selection', () => {
    // Two clips shift-selected (so both are in selectedClipIds).
    const a = clip('a', { startTime: 10, trackIndex: 0 })
    const b = clip('b', { startTime: 4, trackIndex: 1 })
    const clips = [a, b]
    const selected = new Set(['a', 'b'])

    const eff = resolveMoveSelection({
      clips,
      selectedClipIds: selected,
      clipId: 'a', // plain grab of one of the selected clips
      linkExpand: new Set(['a']), // a has no links
      preserveSelect: true, // select tool
      shiftKey: false,
      altKey: false,
    })

    // Regression guard: this used to return just { a }.
    expect([...eff].sort()).toEqual(['a', 'b'])

    // And the drag group contains BOTH clips…
    const orig = buildOriginalPositions(clips, eff, 'a')
    expect(Object.keys(orig).sort()).toEqual(['a', 'b'])

    // …so a drag moves both by the same delta.
    const moved = moveBy(orig, 3)
    expect(moved.a).toBeCloseTo(13, 6)
    expect(moved.b).toBeCloseTo(7, 6)
  })

  it('TEST 1b — same-delta move holds for a 3-clip selection grabbed at any member', () => {
    const a = clip('a', { startTime: 10, trackIndex: 0 })
    const b = clip('b', { startTime: 4, trackIndex: 1 })
    const c = clip('c', { startTime: 0, trackIndex: 2 })
    const clips = [a, b, c]
    const selected = new Set(['a', 'b', 'c'])

    for (const grab of ['a', 'b', 'c']) {
      const eff = resolveMoveSelection({
        clips,
        selectedClipIds: selected,
        clipId: grab,
        linkExpand: new Set([grab]),
        preserveSelect: true,
        shiftKey: false,
        altKey: false,
      })
      expect([...eff].sort()).toEqual(['a', 'b', 'c'])
      const moved = moveBy(buildOriginalPositions(clips, eff, grab), -2)
      expect(moved.a).toBeCloseTo(8, 6)
      expect(moved.b).toBeCloseTo(2, 6)
      expect(moved.c).toBeCloseTo(-2, 6)
    }
  })

  it('TEST 2 — plain mousedown on an UNSELECTED clip collapses to it (+ links) only', () => {
    // Selection lives elsewhere (a, b); we grab an unselected clip x that is
    // linked to its audio half.
    const a = clip('a')
    const b = clip('b', { trackIndex: 1 })
    const x = clip('x', { linkedClipIds: ['x-audio'] })
    const xAudio = clip('x-audio', { type: 'audio', trackIndex: 1 })
    const clips = [a, b, x, xAudio]

    const eff = resolveMoveSelection({
      clips,
      selectedClipIds: new Set(['a', 'b']),
      clipId: 'x',
      linkExpand: new Set(['x', 'x-audio']),
      preserveSelect: true,
      shiftKey: false,
      altKey: false,
    })

    expect([...eff].sort()).toEqual(['x', 'x-audio'])

    // The drag group is only x + its link — the previous selection is gone.
    const orig = buildOriginalPositions(clips, eff, 'x')
    expect(Object.keys(orig).sort()).toEqual(['x', 'x-audio'])
  })

  it('ripple/roll keep single-clip collapse (preserveSelect=false)', () => {
    const a = clip('a')
    const b = clip('b', { trackIndex: 1 })
    const clips = [a, b]

    for (const tool of ['ripple', 'roll']) {
      const eff = resolveMoveSelection({
        clips,
        selectedClipIds: new Set(['a', 'b']),
        clipId: 'b',
        linkExpand: new Set(['b']),
        preserveSelect: tool === 'select', // false for ripple/roll
        shiftKey: false,
        altKey: false,
      })
      expect([...eff].sort()).toEqual(['b'])
    }
  })

  it('shift+click toggles the grabbed clip (+ links) in and out of the selection', () => {
    const a = clip('a')
    const b = clip('b', { trackIndex: 1 })
    const clips = [a, b]

    // b is NOT selected: shift adds it (+links) to {a}.
    const add = resolveMoveSelection({
      clips,
      selectedClipIds: new Set(['a']),
      clipId: 'b',
      linkExpand: new Set(['b']),
      preserveSelect: true,
      shiftKey: true,
      altKey: false,
    })
    expect([...add].sort()).toEqual(['a', 'b'])

    // b IS selected: shift removes it from {a,b}.
    const remove = resolveMoveSelection({
      clips,
      selectedClipIds: new Set(['a', 'b']),
      clipId: 'b',
      linkExpand: new Set(['b']),
      preserveSelect: true,
      shiftKey: true,
      altKey: false,
    })
    expect([...remove].sort()).toEqual(['a'])
  })

  it('shift+click that would empty the selection falls back to the grabbed clip (+links)', () => {
    const a = clip('a', { linkedClipIds: ['a-audio'] })
    const aAudio = clip('a-audio', { type: 'audio', trackIndex: 1 })
    const clips = [a, aAudio]

    const eff = resolveMoveSelection({
      clips,
      selectedClipIds: new Set(['a', 'a-audio']),
      clipId: 'a',
      linkExpand: new Set(['a', 'a-audio']),
      preserveSelect: true,
      shiftKey: true,
      altKey: false,
    })
    // Nothing left to drag after the toggle → anchor on the grabbed clip + links.
    expect([...eff].sort()).toEqual(['a', 'a-audio'])
  })

  it('alt+click on an already-selected clip keeps the selection (alt+drag duplicates the group)', () => {
    const a = clip('a')
    const b = clip('b', { trackIndex: 1 })
    const clips = [a, b]

    const kept = resolveMoveSelection({
      clips,
      selectedClipIds: new Set(['a', 'b']),
      clipId: 'b',
      linkExpand: new Set(['b']),
      preserveSelect: true,
      shiftKey: false,
      altKey: true,
    })
    expect([...kept].sort()).toEqual(['a', 'b'])
  })

  it('alt+click on an UNSELECTED clip isolates it (no links)', () => {
    const x = clip('x', { linkedClipIds: ['x-audio'] })
    const xAudio = clip('x-audio', { type: 'audio', trackIndex: 1 })
    const clips = [x, xAudio]

    const eff = resolveMoveSelection({
      clips,
      selectedClipIds: new Set(),
      clipId: 'x',
      linkExpand: new Set(['x', 'x-audio']),
      preserveSelect: true,
      shiftKey: false,
      altKey: true,
    })
    expect([...eff]).toEqual(['x'])
  })

  it('linked-clip identity is by id, not array position', () => {
    // Same clip ids but the array is reordered — the result must be identical.
    const a = clip('a')
    const b = clip('b', { trackIndex: 1 })
    const clipsForward = [a, b]
    const clipsReversed = [b, a]

    const run = (clips: any[]) =>
      [
        ...resolveMoveSelection({
          clips,
          selectedClipIds: new Set(['a', 'b']),
          clipId: 'b',
          linkExpand: new Set(['b']),
          preserveSelect: true,
          shiftKey: false,
          altKey: false,
        }),
      ].sort()

    expect(run(clipsForward)).toEqual(run(clipsReversed))
    expect(run(clipsForward)).toEqual(['a', 'b'])
  })
})
