/* ═══════════════════════════════════════════════════════════════
   ScreenplayViewer — read-only screenplay reference panel for the
   Story Bible canvas. Docks RIGHT. Reuses the EXACT Writer's Room
   page geometry (spe-page / spe-line--* from screenplay.css) so the
   industry format is identical. Widening the panel ZOOMS the page
   (same format, bigger text). Reads the same canonical source as the
   Write editor (useScreenplayStore) so edits there reflect here.
   ═══════════════════════════════════════════════════════════════ */

import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { segmentIntoScenes } from '@/lib/screenplay-model';
import '@/styles/screenplay.css';
import { LoadingLine } from '@/components/ui/loading-line';
const NO_LINES: never[] = []; // stable empty — a fresh [] in a store selector loops React forever

interface ScreenplayViewerProps {
    isOpen: boolean;
    onClose: () => void;
}

const PAGE_WIDTH = 816; // px — real screenplay page width (matches Writer's Room .spe-page)

export default function ScreenplayViewer({ isOpen, onClose }: ScreenplayViewerProps) {
    // Reactive read — re-renders if the screenplay changes while open.
    const lines = useScreenplayStore((s) => s.document?.lines ?? NO_LINES);
    const title = useScreenplayStore((s) => s.document?.title ?? '');
    const isHydrated = useScreenplayStore((s) => s.isHydrated);

    const scenes = useMemo(() => {
        try { return segmentIntoScenes(lines || []); } catch { return []; }
    }, [lines]);

    // Resizable width (drag left edge), persisted.
    const [width, setWidth] = useState<number>(() => {
        if (typeof window === 'undefined') return 520;
        const v = parseInt(localStorage.getItem('storytown-bible-screenplay-width') || '', 10);
        return Number.isFinite(v) && v >= 360 && v <= 1100 ? v : 520;
    });

    const startResize = () => {
        let w = width;
        const onMove = (ev: MouseEvent) => { w = Math.min(1100, Math.max(360, window.innerWidth - ev.clientX)); setWidth(w); };
        const onUp = () => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
            try { localStorage.setItem('storytown-bible-screenplay-width', String(w)); } catch { /* ignore */ }
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
    };

    // Esc closes.
    useEffect(() => {
        if (!isOpen) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isOpen, onClose]);

    const [mounted, setMounted] = useState(false);
    useEffect(() => { setMounted(true); }, []);

    if (!isOpen || !mounted) return null;

    const hasContent = (lines?.length ?? 0) > 0;

    // Zoom: fit the 816px page to the panel's inner width. Widening = zoom in.
    // Inner width ≈ panel width minus scrollbar/gutter.
    const zoom = Math.max(0.4, (width - 28) / PAGE_WIDTH);

    return createPortal((
        <div className="sp-viewer" style={{ width }}>
            {/* Header */}
            <div className="sp-viewer-head">
                <div className="sp-viewer-title">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M4 4h16v16H4z" /><path d="M8 8h8M8 12h8M8 16h5" />
                    </svg>
                    <span>Screenplay{title ? ` · ${title}` : ''}</span>
                </div>
                <button className="sp-viewer-close" onClick={onClose} aria-label="Close screenplay">✕</button>
            </div>

            {/* Body — stop wheel from bubbling to the canvas behind us */}
            <div
                className="sp-viewer-body"
                onWheel={(e) => { e.stopPropagation(); }}
            >
                {!isHydrated && (
                    <div className="sp-viewer-empty"><LoadingLine text="Loading screenplay…" /></div>
                )}

                {isHydrated && !hasContent && (
                    <div className="sp-viewer-empty">
                        No screenplay yet. Write or import one in the Write tab, and it will appear here.
                    </div>
                )}

                {isHydrated && hasContent && (
                    // A real screenplay page at fixed 816px geometry, scaled to fit.
                    // The internal format NEVER reflows — zoom only changes scale.
                    <div className="sp-zoom" style={{ zoom }}>
                        <div className="sp-doc">
                            {scenes.length === 0 && lines.map((l, idx) => (
                                <div key={`${l.id ?? 'l'}-${idx}`} className={`spe-line spe-line--${l.type}`}>
                                    <span className="spe-line-text">{l.text || '\u00A0'}</span>
                                </div>
                            ))}

                            {scenes.map((sc, i) => (
                                <React.Fragment key={i}>
                                    {sc.lines.map((l, idx) => (
                                        <div key={`${l.id ?? 'l'}-${i}-${idx}`} className={`spe-line spe-line--${l.type}`}>
                                            <span className="spe-line-text">{l.text || '\u00A0'}</span>
                                        </div>
                                    ))}
                                </React.Fragment>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            {/* Resize handle (left edge) */}
            <div className="sp-viewer-resize" onMouseDown={startResize} title="Drag to resize / zoom" />
        </div>
    ), document.body);
}
