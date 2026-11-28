/* ═══════════════════════════════════════════════════════════════
   Iconly icons as drop-in replacements for lucide icons in menus (2026-10-17).

   The editor's menus pass an icon COMPONENT (`icon={Copy}`) and render it as
   `<Icon className="h-3.5 w-3.5 …" />`. `iconly('copy')` returns a component with
   that same shape, so a menu swaps library by changing the import only — no
   per-row rewiring. Static at rest; plays once when the pointer enters its row.
   ═══════════════════════════════════════════════════════════════ */
'use client';
import React from 'react';
import { ICONLY_PICKS } from './iconly-picks-data';
import { FREE_ICONS, FREE_ICON_PICKS } from './free-icon-picks';

export type IconlyKey = keyof typeof ICONLY_PICKS;

const cache = new Map<IconlyKey, React.ComponentType<{ className?: string }>>();

/** A lucide-shaped icon component for an Iconly pick. Size follows Tailwind h-3 / h-3.5 / h-4. */
export function iconly(key: IconlyKey): React.ComponentType<{ className?: string }> {
    const hit = cache.get(key);
    if (hit) return hit;
    // Unknown name = loud console error + a fallback icon, never a page crash (v1.72 bug).
    const pick = ICONLY_PICKS[key] ?? (console.error(`[iconly] unknown icon "${String(key)}"`), ICONLY_PICKS.sparkle);
    const C = ({ className }: { className?: string }) => {
        const size = /\bh-3\b/.test(className ?? '') ? 12 : /\bh-4\b/.test(className ?? '') ? 16 : 14;
        // Right-click menus use still icons (the owner, Oct 21): no animation in menus.
        // Animated hover icons stay on the page itself (header, bottom bar).
        if (FREE_ICONS) { const Free = FREE_ICON_PICKS[key] ?? FREE_ICON_PICKS.sparkle; return <Free size={size} strokeWidth={1.75} style={{ display: 'inline-block', flexShrink: 0 }} />; }
        return <img src={pick.png} width={size} height={size} alt="" draggable={false} style={{ display: 'inline-block', flexShrink: 0, objectFit: 'contain', pointerEvents: 'none', filter: 'var(--iconly-filter, invert(1) brightness(1.5))' }} />;
    };
    C.displayName = `Iconly(${String(key)})`;
    cache.set(key, C);
    return C;
}
