'use client';

/* set-viewer-loading (owner 2026-11-29: "if it needs 30 seconds to load, put the Muybridge loading screen").
   Owner 2026-11-30: ONE loading horse in the app — the orange film strip (page-loader). Muybridge's empty canvas and the
   3D set viewer both draw OrangeHorse — never a copy. (The old grey gif is retired.)
     OrangeHorse      the horse alone
     HorseLoading     the horse + one plain line + an optional real-progress line, or a loud failure + Try again */

import React from 'react';
import './horse-loading.css';
import './page-loader.css';

/** Owner 2026-11-30: "we have another loading horse, orange with numbers — use that one instead". The room's wait screen
 *  draws THE page-switch horse (PageLoader: public/loader/horse-film.jpg, Muybridge 1878 original, numbers kept, orange,
 *  galloping by transform so it keeps moving while the room is busy) — the same classes, never a copy. */
export function OrangeHorse() {
    return <div className="st-page-loader-horse" aria-hidden="true" data-orange-horse=""><div className="st-page-loader-strip" /></div>;
}

/** `error` set = the failure screen (the reason in plain words + Try again), never an endless horse. `sub` = real
 *  progress only (e.g. "4.1 of 7.4 MB") — never a made-up %. */
export function HorseLoading({ line, sub, error, onRetry }: { line: string; sub?: string; error?: string | null; onRetry?: () => void }) {
    if (error) {
        return (
            <div className="st-horse-loading is-failed" role="alert" data-horse-loading="failed">
                <div className="st-horse-loading__error">{error}</div>
                {onRetry && <button type="button" className="st-btn" onClick={onRetry} data-horse-retry="">Try again</button>}
            </div>
        );
    }
    return (
        <div className="st-horse-loading" role="status" aria-live="polite" data-horse-loading="">
            <OrangeHorse />
            <div className="st-horse-loading__line">{line}</div>
            {sub && <div className="st-horse-loading__sub" data-horse-progress="">{sub}</div>}
        </div>
    );
}
