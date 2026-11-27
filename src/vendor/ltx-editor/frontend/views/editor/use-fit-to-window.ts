// Story Town: keep a popup menu fully inside the window, whatever its length and whatever parent
// it sits in. Places it, measures where it REALLY landed (a fixed element under a transformed
// parent is offset), then corrects by the difference. Re-runs whenever the menu changes size
// (rows that appear after the key check). Too tall for the window → it scrolls inside.
import { useLayoutEffect } from 'react'

export function useFitToWindow(ref: React.RefObject<HTMLElement | null>, x: number, y: number, margin = 8): void {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let busy = false
    const fit = () => {
      if (busy) return
      busy = true
      el.style.maxHeight = `${window.innerHeight - margin * 2}px`
      el.style.overflowY = 'auto'
      el.style.left = `${x}px`
      el.style.top = `${y}px`
      for (let i = 0; i < 3; i++) {          // converge even if the parent offset changes once
        const r = el.getBoundingClientRect()
        const wantLeft = Math.max(margin, Math.min(x, window.innerWidth - r.width - margin))
        const wantTop = Math.max(margin, Math.min(y, window.innerHeight - r.height - margin))
        const dx = wantLeft - r.left
        const dy = wantTop - r.top
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) break
        el.style.left = `${parseFloat(el.style.left) + dx}px`
        el.style.top = `${parseFloat(el.style.top) + dy}px`
      }
      busy = false
    }
    fit()
    const ro = new ResizeObserver(() => fit())
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref, x, y, margin])
}
