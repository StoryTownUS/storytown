import { useRef, useState, type ReactNode } from 'react'
import { LAYOUT_LIMITS, clampVal } from './video-editor-utils'
import { isPropertiesKey } from '@/stores/card-panel-store'

/** Story Town (2026-11-09, owner: "make it a full side bar"): the Properties bar. A full-height column on the
 *  LEFT of the editor's work area (canvas + timeline together), in the flow — opening it PUSHES the canvas and
 *  the timeline narrower, never covers them. Closed = width 0 (fully collapsed). Width = the editor layout's
 *  `rightPanelWidth` (the old right column's remembered width, saved by `saveLayout`); dragging the right edge
 *  changes it, committed once on release. */
export const clampPropsWidth = (px: number) => clampVal(Math.round(px), LAYOUT_LIMITS.rightPanelWidth)

export function PropertiesBar({ open, width, onWidth, children }: {
  open: boolean
  width: number
  onWidth: (px: number) => void
  children: ReactNode
}) {
  const [dragW, setDragW] = useState<number | null>(null)
  const startRef = useRef<{ x: number; w: number } | null>(null)
  const w = clampPropsWidth(dragW ?? width)

  return (
    <aside className="st-props-bar" aria-label="Properties" aria-hidden={!open} data-open={open ? '' : undefined}
      style={{ width: open ? w : 0 }}
      // Keys pressed in the bar (a picker, a button, a tab) never reach the canvas / timeline shortcuts on the
      // window (Delete would cut a clip, Space would play). Ctrl/⌘ combos and Esc still pass: Ctrl+Z keeps ONE
      // undo order (lib/undo/undo-order.ts), and text fields already keep their own native undo there. Shift+5 (the
      // Properties toggle) passes too.
      onKeyDown={e => { if (!e.ctrlKey && !e.metaKey && e.key !== 'Escape' && !isPropertiesKey(e)) e.stopPropagation() }}>
      <div className="st-props-bar__inner" style={{ width: w }}>{children}</div>
      {open && (
        <div className="st-props-bar__edge" role="separator" aria-orientation="vertical" aria-label="Drag to resize Properties"
          onPointerDown={e => {
            e.preventDefault()
            e.currentTarget.setPointerCapture?.(e.pointerId)
            startRef.current = { x: e.clientX, w }
            setDragW(w)
          }}
          onPointerMove={e => {
            if (startRef.current) setDragW(clampPropsWidth(startRef.current.w + e.clientX - startRef.current.x))
          }}
          onPointerUp={e => {
            if (!startRef.current) return
            const next = clampPropsWidth(startRef.current.w + e.clientX - startRef.current.x)
            startRef.current = null
            setDragW(null)
            onWidth(next)
          }}
          onPointerCancel={() => { startRef.current = null; setDragW(null) }} />
      )}
    </aside>
  )
}
