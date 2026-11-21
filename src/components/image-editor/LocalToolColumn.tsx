'use client';
/**
 * Job 24 — the image editor's tool column, Photoshop-style (owner-approved mockup compose-photoshop.html):
 *  - `AiLocalSwitch`: the big two-part AI | Local switch across the top (both words always shown, picked side gold).
 *  - `LocalToolColumn`: every Local tool its own button (icon + word + shortcut key) under small grey headings
 *    COMPOSE · PAINT · PICTURE. Layout only — the lightbox's `pickLocalTool` runs the same functions as before.
 */
import React from 'react';
import { LOCAL_TOOL_GROUPS, type LocalToolId } from './ComposeLayers';

export function AiLocalSwitch({ tab, onPick }: { tab: 'ai' | 'local'; onPick: (t: 'ai' | 'local') => void }) {
    return (
        <div className="iel-aisw" role="tablist" aria-label="AI or Local tools">
            <button
                role="tab"
                aria-selected={tab === 'ai'}
                className={tab === 'ai' ? 'is-on' : ''}
                onClick={() => onPick('ai')}
                title="AI tools — Generate, Recreate, Inpaint, Change, Expand, Angle, Coverage, Face, Relight, Upscale, Rem BG, Extras"
            >AI</button>
            <button
                role="tab"
                aria-selected={tab === 'local'}
                className={tab === 'local' ? 'is-on' : ''}
                onClick={() => onPick('local')}
                title="Local tools — free, run on this computer"
            >Local</button>
        </div>
    );
}

const S = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
const ICONS: Record<LocalToolId, React.ReactNode> = {
    move: <svg {...S}><path d="M12 2v20M2 12h20M12 2l-3 3M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3" /></svg>,
    marquee: <svg {...S}><rect x="4" y="5" width="16" height="14" strokeDasharray="3 2.5" /></svg>,
    lasso: <svg {...S}><path d="M7 18.5c-3-1.3-4.5-3.6-4.5-6.3C2.5 7.6 6.8 4 12 4s9.5 3.6 9.5 8.2-4.3 8.2-9.5 8.2c-1.2 0-2.3-.2-3.3-.5M7 18.5c0 1.4 1 2.5 2.3 2.5M7 18.5c.4-1.2 1.4-1.8 2.7-1.6" /></svg>,
    wand: <svg {...S}><path d="M4 20 15 9M13 4v2M18 4.5 16.6 6M20 9h-2M18 13.5 16.6 12M9.5 4.5 11 6" /></svg>,
    crop: <svg {...S}><path d="M6 2v14a2 2 0 0 0 2 2h14M18 22V8a2 2 0 0 0-2-2H2" /></svg>,
    adjust: <svg {...S}><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" /></svg>,
    eraser: <svg {...S}><path d="m7 21-4-4 11-11 7 7-8 8H7ZM22 21H7M5 15l6 6" /></svg>,
    restore: <svg {...S}><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5" /></svg>,
    blur: <svg {...S}><path d="M12 2.7s6 6.3 6 11.3a6 6 0 0 1-12 0c0-5 6-11.3 6-11.3Z" /></svg>,
    clone: <svg {...S}><path d="M9 9h11v11H9zM5 15H4V4h11v1" /></svg>,
    remove: <svg {...S}><path d="m4.5 19.5 6-6M14 4l1 2.5L17.5 7.5 15 8.5 14 11l-1-2.5L10.5 7.5 13 6.5ZM19 13l.6 1.4L21 15l-1.4.6L19 17l-.6-1.4L17 15l1.4-.6Z" /></svg>,
    cutout: <svg {...S}><circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12" /></svg>,
    match: <svg {...S}><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 0 0 18Z" fill="currentColor" /></svg>,
    depth: <svg {...S}><path d="M2 20h20M5 20l4-9 3 5 2-3 5 7M8 7.5a2 2 0 1 0 0-.01" /></svg>,
};

/** Job 38 — the thin Photoshop TOOL STRIP: small icon buttons only (click to pick, one active), the tool's name +
 *  key letter in the tooltip. A hairline between the tool groups (Compose · Paint · Picture); no headings, no words. */
export function LocalToolColumn({ picked, onPick }: { picked: LocalToolId | null; onPick: (t: LocalToolId) => void }) {
    return (
        <div className="iel-ltools" role="toolbar" aria-orientation="vertical" aria-label="Local tools">
            {LOCAL_TOOL_GROUPS.map((g, gi) => (
                <React.Fragment key={g.heading}>
                    {gi > 0 && <span className="iel-ltools-sep" aria-hidden />}
                    {g.tools.map(t => (
                        <button
                            key={t.id}
                            data-local-tool={t.id}
                            aria-label={t.label}
                            aria-pressed={picked === t.id}
                            title={`${t.label}${t.key ? ` (${t.key})` : ''} — ${t.line}`}
                            className={`iel-ltool${picked === t.id ? ' is-on' : ''}`}
                            onClick={() => onPick(t.id)}
                        >
                            <span className="iel-ltool-ic">{ICONS[t.id]}</span>
                        </button>
                    ))}
                </React.Fragment>
            ))}
        </div>
    );
}
