// LOCK (owner 2026-11-13): a placed clip owns its edges — the shot-box layer never starts a drag over a placed
// clip (the stray dashed "6.0s" / "12.0 s" boxes), and a shot box whose engine locks its length can only be
// dragged to a length that engine makes. Pure rules in src/lib/segments.ts; SegmentLayer must use them.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { boxOverClip, boxFreeSpan, boxEdgeDrag, type ClipLike } from '@/lib/segments'
import { nearestLength } from '@/lib/studio-bridge/reference-images'

const clip = (id: string, trackIndex: number, startTime: number, duration: number): ClipLike =>
  ({ id, trackIndex, startTime, duration, type: 'video' })

describe('a placed clip owns its edges', () => {
  const clips = [clip('shotB', 3, 6, 4.2), clip('other', 2, 0, 20)]

  it('a box over a placed clip on its track is detected (and only on that track)', () => {
    expect(boxOverClip(clips, 3, 6, 6)).toBe(true)      // the shot box lying on Shot B's clip
    expect(boxOverClip(clips, 3, 0, 6)).toBe(false)     // butting up to it is fine
    expect(boxOverClip(clips, 4, 6, 6)).toBe(false)     // another track
  })

  it('an edge drag never leaves the free stretch between clips (no box dragged out over a clip)', () => {
    const span = boxFreeSpan(clips, 3, 12, 6)            // box after Shot B
    expect(span).toEqual({ lo: 10.2, hi: Infinity })
    const left = boxEdgeDrag({ start: 12, duration: 6 }, 'left', 0, span, (d) => d)
    expect(left.start).toBeCloseTo(10.2)                 // stops at Shot B's end, never 0
    expect(left.start + left.duration).toBeCloseTo(18)   // the end stays put
  })

  it('SegmentLayer wires the rules: boxes over clips take no mouse; edges use the shot store length lock', () => {
    const src = readFileSync('src/vendor/ltx-editor/frontend/views/editor/SegmentLayer.tsx', 'utf8')
    expect(src).toMatch(/boxOverClip\(clips, trackIndex/)
    expect(src).toMatch(/pointerEvents: 'none'/)
    expect(src).toMatch(/boxEdgeDrag\(/)
    expect(src).toMatch(/lockedDurationOf\(seg/)
  })
})

describe('an engine-locked shot box is only ever an engine length', () => {
  const lengths = [6, 8, 10]
  const lock = (d: number) => nearestLength(lengths, d)
  const free = { lo: 0, hi: Infinity }

  it('right edge: any drag lands on 6, 8 or 10', () => {
    for (const asked of [1, 4.3, 7, 9.1, 13, 40]) {
      const r = boxEdgeDrag({ start: 2, duration: 6 }, 'right', asked, free, lock)
      expect(lengths).toContain(r.duration)
    }
  })

  it('left edge: any drag lands on an engine length with the end fixed', () => {
    for (const asked of [0, 3, 5.5, 7.9]) {
      const r = boxEdgeDrag({ start: 4, duration: 6 }, 'left', asked, free, lock)
      expect(lengths).toContain(r.duration)
      expect(r.start + r.duration).toBeCloseTo(10)
      expect(r.start).toBeGreaterThanOrEqual(0)
    }
  })

  it('a room smaller than the shortest engine length leaves the box unchanged', () => {
    const r = boxEdgeDrag({ start: 2, duration: 6 }, 'right', 6.5, { lo: 0, hi: 7 }, lock)
    expect(r).toEqual({ start: 2, duration: 6 })
  })

  it('no engine lock = a free planning box', () => {
    const r = boxEdgeDrag({ start: 2, duration: 6 }, 'right', 9.3, free, (d) => d)
    expect(r.duration).toBeCloseTo(7.3)
  })
})
