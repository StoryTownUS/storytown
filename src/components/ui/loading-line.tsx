'use client';

/**
 * LoadingLine — the SMALL-spot loader (owner 2026-11-29): a thin orange running line, with an optional short
 * plain text next to it. For a picture slot, a short list in a menu, a number in a Settings row. Pages and
 * windows use the horse (page-loader.tsx) instead — never a horse inside a picture.
 * The run is copied from src/app/director-tab.css `.dbb-progress-fill.indeterminate` (see loading-line.css).
 */

import React from 'react';
import './loading-line.css';

export function LoadingLine({ text, className, style }: { text?: string; className?: string; style?: React.CSSProperties }) {
    return (
        <span className={className ? `st-loading-line ${className}` : 'st-loading-line'} style={style}
            role="status" aria-live="polite" aria-label={text ?? 'Loading'} data-loading-line="">
            <span className="st-loading-line-track" aria-hidden="true"><span className="st-loading-line-fill" /></span>
            {text && <span className="st-loading-line-text">{text}</span>}
        </span>
    );
}
