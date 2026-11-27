'use client';

/* ═══════════════════════════════════════════════════════════════
   Blocking v2 (a) — the Blocking diagram's right-click menu. t_acff128a: it wears MUYBRIDGE's menu
   (owner: "use the fonts and menu we use in Muybridge so everything looks the same"): the `.st-menu` surface
   (src/styles/st-design.css — #232326, 6px corners, 12px type, 26px rows, gold hover bar) with the rows of
   vpb/ltx/menu-rows (the shot row menu + StoryTownMenuItems use the same). The app's body font, nothing else.
   It opens at a point (a person, a light, a camera, the empty floor, the "+ Light" button), so it is a small
   positioned list, not Radix's trigger-bound menu.
   A ▸ row opens its list IN PLACE (one branch at a time — a fly-out gets clipped on a laptop screen; ShotRowMenu
   does the same). The open state is a PATH (t_5ea0789b): a list inside a list keeps its parent open
   (isMenuRowOpen / menuOpenAfter). maxHeight (placeMenu) = the room left in the window; the menu scrolls inside.
   The items are pure data (lib/coverage/blocking-controls personMenu / lightMenu / floorMenu …);
   picking one calls onPick(id) and the diagram runs the SAME page action the AD calls.
   ═══════════════════════════════════════════════════════════════ */

import React, { useState } from 'react';
import { isMenuRowOpen, menuOpenAfter, type MenuNode } from '@/lib/coverage/blocking-controls';
import { Label, Line } from '@/components/vpb/ltx/menu-rows';

export interface HouseMenuProps {
    items: readonly MenuNode[];
    title?: string;
    onPick: (id: string) => void;
    /** The tallest the menu may be (px) — beyond it the menu scrolls inside itself. */
    maxHeight?: number;
    /** Tests: every ▸ list drawn open. */
    openAll?: boolean;
}

/** Muybridge's thin grey menu scrollbar (the picker lists in st-design.css). */
export const MENU_SCROLL: React.CSSProperties = { scrollbarWidth: 'thin', scrollbarColor: 'rgba(255,255,255,.18) transparent' };

export function HouseMenu({ items, title, onPick, maxHeight, openAll }: HouseMenuProps) {
    const [open, setOpen] = useState<string | null>(null);
    const row = (n: MenuNode, key: string, depth: number): React.ReactNode => {
        const sub = !!n.children;
        const isOpen = sub && (openAll || isMenuRowOpen(open, key));
        return (
            <React.Fragment key={key}>
                {n.sep && <Line />}
                <button type="button" role="menuitem" tabIndex={-1} disabled={n.disabled} aria-disabled={n.disabled || undefined}
                    className={`flex w-full items-center gap-2 px-3 py-1.5 text-left ${n.disabled ? 'cursor-not-allowed opacity-40' : ''} ${n.danger ? 'text-red-400' : 'text-zinc-300'}`}
                    style={depth ? { paddingLeft: 8 + depth * 12 } : undefined}
                    data-menu-item={n.id || n.label} data-state={isOpen ? 'open' : undefined} aria-expanded={sub ? isOpen : undefined}
                    onClick={(e) => {
                        e.stopPropagation();
                        if (n.disabled) return;
                        if (sub) { setOpen((o) => menuOpenAfter(o, key)); return; }
                        if (n.id) onPick(n.id);
                    }}>
                    <span className="w-3 shrink-0 text-center">{n.checked ? '✓' : ''}</span>
                    <span className="flex-1 whitespace-nowrap">{n.label}</span>
                    {n.hint && <span className="whitespace-nowrap text-[10px] font-medium text-zinc-500">{n.hint}</span>}
                    {sub && <span className="text-zinc-500">{isOpen ? '▾' : '▸'}</span>}
                </button>
                {isOpen && n.children!.map((c, i) => row(c, `${key}/${c.id || c.label}:${i}`, depth + 1))}
            </React.Fragment>
        );
    };
    return (
        <div className="st-menu st-ctx z-50 min-w-[15rem] overflow-x-hidden overflow-y-auto overscroll-contain" role="menu" data-house-menu=""
            style={{ ...MENU_SCROLL, ...(maxHeight !== undefined ? { maxHeight } : {}) }}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => e.stopPropagation()}>
            {title && <div data-menu-title=""><Label>{title}</Label></div>}
            {items.map((n, i) => row(n, `${n.id || n.label}:${i}`, 0))}
        </div>
    );
}

export default HouseMenu;
