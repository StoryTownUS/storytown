// Story Town open-speed (owner GO 2026-11-13): the timeline draws only what's on screen.
// A 1000-clip film drew ~59k DOM elements (every clip + thumb + cut marker). The panel now renders the clips,
// cut points, gaps and shot boxes that overlap the VISIBLE time range ± overscan; everything else stays in the
// store (state), so every edit, key and AD door works on all clips — they read state, never the DOM.
// The range moves in half-viewport steps, so scrolling re-renders the panel once per half screen, not per frame.
import { useCallback, useLayoutEffect, useState, type RefObject } from 'react'

/** Seconds [start, end] the timeline draws. `null` = not measured yet → draw nothing beyond what's kept. */
export type TimeWindow = { start: number; end: number } | null

/** Half-viewport buckets: the drawn span = [bucket·W/2 − W, bucket·W/2 + 2W] px, which always holds the viewport
 *  [scrollLeft, scrollLeft + W] with ≥ W/2 overscan on both sides. */
export function windowFor(scrollLeft: number, viewportPx: number, pixelsPerSecond: number): { start: number; end: number } {
  const w = Math.max(1, viewportPx)
  const half = w / 2
  const base = Math.floor(Math.max(0, scrollLeft) / half) * half
  const pps = Math.max(1e-6, pixelsPerSecond)
  return { start: Math.max(0, (base - w) / pps), end: (base + 2 * w) / pps }
}

/** Items overlapping the window, plus every item whose id is in `keep` (selected / being dragged / trimmed). */
export function inWindow<T>(items: readonly T[], win: TimeWindow, span: (t: T) => [number, number],
  keep?: (t: T) => boolean): T[] {
  if (!win) return keep ? items.filter(keep) : []
  return items.filter((t) => {
    const [a, b] = span(t)
    return (b >= win.start && a <= win.end) || (keep ? keep(t) : false)
  })
}

/** The window of the scroll box `ref` at `pixelsPerSecond`; re-measured on scroll (only commits a NEW bucket),
 *  on resize and on zoom. `onScroll` must be called from the box's own scroll handler. */
export function useTimeWindow(ref: RefObject<HTMLElement | null>, pixelsPerSecond: number): [TimeWindow, () => void] {
  const [win, setWin] = useState<TimeWindow>(null)
  const measure = useCallback(() => {
    const el = ref.current
    if (!el) return
    const next = windowFor(el.scrollLeft, el.clientWidth, pixelsPerSecond)
    setWin((prev) => (prev && prev.start === next.start && prev.end === next.end ? prev : next))
  }, [ref, pixelsPerSecond])
  useLayoutEffect(() => {
    measure()
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [measure, ref])
  return [win, measure]
}
