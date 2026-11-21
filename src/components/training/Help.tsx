'use client';
/** The "?" next to every setting. Opens to the SIDE (owner 2026-11-12) — the LEFT, so it never covers the setting values in the right column; never off-screen. Words: training-choices HELP. */
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { HELP } from '@/lib/training/training-choices';

export function Help({ id, text }: { id?: string; text?: string }) {
  const words = text ?? (id ? HELP[id] : '');
  if (!words) return null;
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" className="trs-q" aria-label="What is this?">?</button>
        </TooltipTrigger>
        <TooltipContent side="left" align="center" sideOffset={10} collisionPadding={12} className="trs-tip">{words}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export function Label({ children, help }: { children: React.ReactNode; help?: string }) {
  return <span className="trs-hint" style={{ display: 'inline-flex', alignItems: 'center' }}>{children}<Help id={help} /></span>;
}
