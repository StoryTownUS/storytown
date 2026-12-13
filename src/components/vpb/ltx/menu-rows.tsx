'use client';
/* The app's right-click menu rows (StoryTown look: zinc rows, still Iconly icon, red = destroys).
   Moved out of StoryTownMenuItems.tsx (STEP 2, 2026-10-27) so the shot list's row menu (Write AND
   Coverage — components/coverage/ShotRowMenu.tsx) wears the SAME rows without pulling in the video
   editor. StoryTownMenuItems imports them from here — one look, one copy. Wrap rows in `.st-menu`. */
import React, { useRef, useState } from 'react';
import { useFitToWindow } from '@ltx-editor/views/editor/use-fit-to-window';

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

/** CLIP MENU SHORT (owner GO 2026-12-11): an icon + its word, side by side in a row (Copy · Paste · … / Mute · Disable · …).
 *  `on` = lit (the clip's real state); `tip` = hover words (name + shortcut). Same handler as the old row. */
export function ToolButton({ icon: Icon, label, tip, on, disabled, danger, onClick, testId }: {
    icon: React.ComponentType<{ className?: string }>; label: string; tip?: string; on?: boolean; disabled?: boolean;
    danger?: boolean; onClick: () => void; testId?: string;
}) {
    return (
        <button type="button" onClick={onClick} disabled={disabled} title={tip ?? label} aria-pressed={on} data-tool={testId}
            className={`st-menu__tool flex flex-1 min-w-0 flex-col items-center gap-0.5 ${disabled ? 'opacity-40 cursor-not-allowed' : ''} ${on ? 'st-sel-on' : ''} ${danger ? 'text-red-400' : ''}`}>
            <Icon className="h-3.5 w-3.5 flex-shrink-0" />
            <span className="truncate max-w-full">{label}</span>
        </button>
    );
}

/** A folder row that opens its rows TO THE SIDE on hover (or click), flipping left near the window's right edge.
 *  The side list is DOM-inside the menu (fixed position, so the menu's scroll box can't clip it) — a click in it is
 *  a click in the menu. Controlled: `open` / `onOpen` (one folder of a group open at a time). */
export function MenuFolder({ title, count, open, onOpen, children, width = 280 }: {
    title: string; count?: number; open: boolean; onOpen: (open: boolean) => void; children: React.ReactNode; width?: number;
}) {
    const head = useRef<HTMLButtonElement>(null);
    const fly = useRef<HTMLDivElement>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [at, setAt] = useState({ x: 0, y: 0 });
    const show = () => {
        if (timer.current) clearTimeout(timer.current);
        const h = head.current;
        if (h && !open) {
            const r = h.getBoundingClientRect();
            const menu = (h.closest('.st-menu') as HTMLElement | null)?.getBoundingClientRect() ?? r;
            setAt({ x: menu.right + width + 8 > window.innerWidth ? Math.max(8, menu.left - width) : menu.right, y: r.top - 6 });
        }
        onOpen(true);
    };
    const hide = () => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => onOpen(false), 180); };
    return (
        <div onMouseEnter={show} onMouseLeave={hide}>
            <button ref={head} type="button" className="st-menu__group st-menu__folder" aria-expanded={open} aria-haspopup="true"
                onClick={(e) => { e.stopPropagation(); show(); }}>
                <span>{title}</span>{count !== undefined && <span className="st-menu__group-count">{count}</span>}
            </button>
            {open && <FolderList at={at} width={width} flyRef={fly}>{children}</FolderList>}
        </div>
    );
}

function FolderList({ at, width, flyRef, children }: { at: { x: number; y: number }; width: number; flyRef: React.RefObject<HTMLDivElement | null>; children: React.ReactNode }) {
    useFitToWindow(flyRef, at.x, at.y);
    return (
        <div ref={flyRef} data-menu-folder="" className="st-menu fixed bg-zinc-800 border border-zinc-700 rounded-xl shadow-2xl py-1.5 z-[61] text-xs"
            style={{ left: at.x, top: at.y, width }}>
            {children}
        </div>
    );
}
