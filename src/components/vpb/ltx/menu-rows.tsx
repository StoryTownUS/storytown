'use client';
/* The app's right-click menu rows (StoryTown look: zinc rows, still Iconly icon, red = destroys).
   Moved out of StoryTownMenuItems.tsx (STEP 2, 2026-10-27) so the shot list's row menu (Write AND
   Coverage — components/coverage/ShotRowMenu.tsx) wears the SAME rows without pulling in the video
   editor. StoryTownMenuItems imports them from here — one look, one copy. Wrap rows in `.st-menu`. */
import React from 'react';

export function Row({ icon: Icon, iconClass, label, hint, badge, disabled, danger, onClick }: {
    icon: React.ComponentType<{ className?: string }>; iconClass?: string; label: string; hint?: string; badge?: string;
    disabled?: boolean; danger?: boolean; onClick: () => void;
}) {
    return (
        <button onClick={onClick} disabled={disabled} title={hint}
            className={`w-full text-left px-3 py-1.5 flex items-center gap-3 transition-colors ${disabled ? 'opacity-40 cursor-not-allowed' : 'hover:bg-zinc-700'} ${danger ? 'text-red-400' : 'text-zinc-300'}`}>
            <Icon className={`h-3.5 w-3.5 flex-shrink-0 ${iconClass || 'text-zinc-500'}`} />
            <span className="flex-1 truncate">{label}</span>
            {badge && <span className="text-[10px] font-medium flex-shrink-0 text-zinc-500">{badge}</span>}
        </button>
    );
}
export const Label = ({ children }: { children: React.ReactNode }) => (
    <div className="px-3 pt-1.5 pb-0.5 text-[9px] text-zinc-500 font-semibold uppercase tracking-widest select-none">{children}</div>
);
export const Line = () => <div className="h-px bg-zinc-700 my-1" />;
