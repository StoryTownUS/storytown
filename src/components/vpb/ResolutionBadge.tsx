/* ═══════════════════════════════════════════════════════════════
   ResolutionBadge — the system-wide "below output floor" indicator.

   Quiet when the image meets the current output target; a clickable
   warning when it's below. Clicking offers the fix on the spot —
   Upscale to the floor or Expand the frame (DIRECTIVE_RESOLUTION_FLOOR).
   The fix is always an explicit user choice — never a silent paid spend.

   The fix menu renders through a portal to <body> with computed coords,
   so it never gets clipped by a card's overflow (grid thumbnails) or the
   bottom edge of a viewer caption — it flips up near the bottom.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React, { useState, useCallback, useRef } from 'react';
import ReactDOM from 'react-dom';
import { useOutputTarget } from '@/stores/output-target-store';
import { meetsFloor, targetFloor } from '@/lib/resolution-floor';
import './ResolutionBadge.css';

export type ResolutionFixMode = 'upscale' | 'expand';

export interface ResolutionBadgeProps {
    /** Real pixel dimensions of the image (null/unknown → nothing renders). */
    w?: number | null;
    h?: number | null;
    /** Called when the user picks a fix. If omitted, the badge is informational only. */
    onFix?: (mode: ResolutionFixMode) => void;
    /** Visual size — 'dot' for tiny grid corners, 'chip' for roomier surfaces. */
    variant?: 'dot' | 'chip';
    /** Also show the dims when ABOVE the floor (chip only). Default false = quiet when fine. */
    showWhenOk?: boolean;
}

const MENU_W = 150;
const MENU_H = 84;

function ResolutionBadge({ w, h, onFix, variant = 'chip', showWhenOk = false }: ResolutionBadgeProps) {
    const target = useOutputTarget(s => s.target);
    const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
    const btnRef = useRef<HTMLButtonElement>(null);

    const pick = useCallback((e: React.MouseEvent, mode: ResolutionFixMode) => {
        e.stopPropagation();
        setMenuPos(null);
        onFix?.(mode);
    }, [onFix]);

    const toggle = useCallback((e: React.MouseEvent) => {
        e.stopPropagation();
        if (!onFix) return;
        setMenuPos(prev => {
            if (prev) return null;
            const r = btnRef.current?.getBoundingClientRect();
            if (!r) return null;
            // Align the menu's right edge under the badge; flip up if near the bottom.
            const left = Math.max(8, Math.min(r.right - MENU_W, window.innerWidth - MENU_W - 8));
            const below = r.bottom + 4;
            const top = below + MENU_H > window.innerHeight ? r.top - MENU_H - 4 : below;
            return { top, left };
        });
    }, [onFix]);

    if (!w || !h) return null;
    const ok = meetsFloor(w, h, target);
    // Step 4b (owner law): real pixels, never "1080p" — the floor is the film's short side in px
    const label = `${targetFloor(target)} px short side`;

    // Quiet when fine (unless explicitly asked to show the dims).
    if (ok) {
        if (!showWhenOk || variant === 'dot') return null;
        return <span className="res-floor-badge res-floor-badge--ok">{w}×{h}</span>;
    }

    const clickable = !!onFix;

    return (
        <span className={`res-floor-wrap res-floor-wrap--${variant}`} onClick={(e) => e.stopPropagation()}>
            <button
                ref={btnRef}
                type="button"
                className={`res-floor-badge res-floor-badge--warn${clickable ? ' res-floor-badge--btn' : ''}`}
                onClick={toggle}
                title={`Below the film's size — short side ${Math.min(w, h)} px (needs ${targetFloor(target)} px).${clickable ? ' Click to fix.' : ''}`}
                aria-label={`Below the film's ${label}`}
            >
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 9v4" /><path d="M12 17h.01" />
                    <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
                </svg>
                {variant === 'chip' && <span className="res-floor-badge__text">{w}×{h} · below {label}</span>}
            </button>
            {menuPos && clickable && ReactDOM.createPortal(
                <>
                    <div className="res-floor-backdrop" onClick={(e) => { e.stopPropagation(); setMenuPos(null); }} />
                    <div className="res-floor-menu" style={{ top: menuPos.top, left: menuPos.left, width: MENU_W }} onClick={(e) => e.stopPropagation()}>
                        <div className="res-floor-menu__head">Below {label}</div>
                        <button type="button" className="res-floor-menu__item" onClick={(e) => pick(e, 'upscale')}>
                            Upscale to {label}
                        </button>
                        <button type="button" className="res-floor-menu__item" onClick={(e) => pick(e, 'expand')}>
                            Expand frame
                        </button>
                    </div>
                </>,
                document.body,
            )}
        </span>
    );
}

export default React.memo(ResolutionBadge);
