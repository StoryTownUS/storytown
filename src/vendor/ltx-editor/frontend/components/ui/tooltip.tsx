import React, { useState, useRef, useCallback, useEffect } from 'react'
import ReactDOM from 'react-dom'
import { cn } from '@ltx-editor/lib/utils'

interface TooltipProps {
  content: React.ReactNode
  children: React.ReactNode
  /** Which side of the trigger the tooltip appears on. Default: 'top' */
  side?: 'top' | 'bottom' | 'left' | 'right'
  className?: string
}

const DELAY_MS = 500
const GAP_PX = 6

/**
 * Styled tooltip with 250ms show delay and instant hide.
 * Renders via a portal into document.body so it is never clipped
 * by overflow-hidden ancestors.
 */
export function Tooltip({ content, children, side = 'top', className }: TooltipProps) {
  const [visible, setVisible] = useState(false)
  const [style, setStyle] = useState<React.CSSProperties>({})
  const wrapperRef = useRef<HTMLDivElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const computeStyle = useCallback(() => {
    const rect = wrapperRef.current?.getBoundingClientRect()
    if (!rect) return {}
    switch (side) {
      case 'top':
        return { left: rect.left + rect.width / 2, top: rect.top - GAP_PX, transform: 'translate(-50%, -100%)' }
      case 'bottom':
        return { left: rect.left + rect.width / 2, top: rect.bottom + GAP_PX, transform: 'translate(-50%, 0)' }
      case 'left':
        return { left: rect.left - GAP_PX, top: rect.top + rect.height / 2, transform: 'translate(-100%, -50%)' }
      case 'right':
        return { left: rect.right + GAP_PX, top: rect.top + rect.height / 2, transform: 'translate(0, -50%)' }
    }
  }, [side])

  const handleMouseEnter = useCallback(() => {
    timerRef.current = setTimeout(() => {
      setStyle(computeStyle() ?? {})
      setVisible(true)
    }, DELAY_MS)
  }, [computeStyle])

  const handleMouseLeave = useCallback(() => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null }
    setVisible(false)
  }, [])

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current) }, [])

  // Story Town: a tooltip near the window edge (e.g. "Fit to view" bottom-right) was cut off.
  // After it renders, measure it and nudge it back inside the window (8px margin).
  React.useLayoutEffect(() => {
    const el = tipRef.current
    if (!visible || !el) return
    el.style.translate = ''
    const r = el.getBoundingClientRect()
    const M = 8
    let dx = 0, dy = 0
    if (r.right > window.innerWidth - M) dx = window.innerWidth - M - r.right
    if (r.left + dx < M) dx = M - r.left
    if (r.bottom > window.innerHeight - M) dy = window.innerHeight - M - r.bottom
    if (r.top + dy < M) dy = M - r.top
    if (dx || dy) el.style.translate = `${Math.round(dx)}px ${Math.round(dy)}px`
  }, [visible, style])

  return (
    <div
      ref={wrapperRef}
      className={cn('inline-flex', className)}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {children}
      {visible && ReactDOM.createPortal(
        <div
          ref={tipRef}
          className="st-tip"
          style={style}
        >
          {content}
        </div>,
        document.body,
      )}
    </div>
  )
}
