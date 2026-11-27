import * as React from 'react'
import { StSelect, type StSelectProps } from '@/components/ui/select'

/* The editor's labelled drop-down = the app's ONE drop-down (StSelect, owner GO 2026-11-14). Only the label
   and badge are its own; the button and the list wear the shared look. */
interface SelectProps extends StSelectProps {
  label?: string
  badge?: string
}

function Select({ label, badge, ...props }: SelectProps) {
  return (
    <div className="relative">
      {label && (
        <label className="flex items-center gap-2 text-[12px] font-semibold text-zinc-500 mb-2 uppercase leading-4 h-4">
          {label}
          {badge && (
            <span className="px-1.5 py-0.5 text-[10px] bg-zinc-700 text-zinc-300 rounded border border-zinc-600 font-semibold leading-none">
              {badge}
            </span>
          )}
        </label>
      )}
      <StSelect style={{ width: '100%' }} {...props} />
    </div>
  )
}

export { Select }
