/* ═══════════════════════════════════════════════════════════════
   ResolutionBadge — a picture's REAL pixels ("2752×1536").

   Shape-not-resolution (owner GO 2026-11-25): there is no film resolution, so there is no "below the film's
   size" floor any more — the badge only says the true size (chip, `showWhenOk`). Upscale / Expand stay in the
   picture editor as the director's own tools. `onFix` is kept so callers don't break; it is no longer offered here.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React from 'react';
import './ResolutionBadge.css';

export type ResolutionFixMode = 'upscale' | 'expand';

export interface ResolutionBadgeProps {
    /** Real pixel dimensions of the image (null/unknown → nothing renders). */
    w?: number | null;
    h?: number | null;
    /** No longer offered (no film floor). Kept for callers. */
    onFix?: (mode: ResolutionFixMode) => void;
    /** Visual size — 'dot' for tiny grid corners (renders nothing now), 'chip' for roomier surfaces. */
    variant?: 'dot' | 'chip';
    /** Show the real pixels (chip only). */
    showWhenOk?: boolean;
}

function ResolutionBadge({ w, h, variant = 'chip', showWhenOk = false }: ResolutionBadgeProps) {
    if (!w || !h || !showWhenOk || variant === 'dot') return null;
    return <span className="res-floor-badge res-floor-badge--ok">{w}×{h}</span>;
}

export default React.memo(ResolutionBadge);
