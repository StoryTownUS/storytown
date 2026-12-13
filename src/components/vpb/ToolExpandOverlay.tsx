/* ═══════════════════════════════════════════════════════════════
   ToolExpandOverlay — "⤢ Expand" on EVERY tool card (owner GO 2026-12-09, change-cards mockup v1).
   The SAME card, big: a near-full-screen window over the Canvas. Same data, same settings, more room:
     big monitor (the source take; once made, a Before / After switch) →
     Guide Frames strip (GuideFramesStrip, drawn by the card) — ONLY when the picked engine takes guide frames; this window
     lends it the monitor (`ExpandMonitor`: playhead, seek, the exact source frame as a PNG) →
     the card's own controls (children — the SAME components the card draws, so card and window are ONE state) →
     the foot (Make it).
   Frame, close button, monitor and the guide-frame grab are copied from the Performance reimagination window
   (PerfReimagineBody + MuybridgeModifierNode PerfReimaginePassiveChip). Esc / ✕ / a click outside closes.
   ═══════════════════════════════════════════════════════════════ */
'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { ExpandMonitor } from './GuideFramesTimeline';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import './PerfReimagineBody.css';
import './ToolExpandOverlay.css';

export interface ToolExpandOverlayProps {
    name: string;
    onClose: () => void;
    /** What the card works on (a playable URL, display only). */
    sourceUrl?: string;
    sourceLabel?: string;
    /** The card's result, once made (a playable URL, display only). */
    resultUrl?: string;
    resultKind?: 'video' | 'image';
    /** The Guide Frames strip (only for an engine that takes them — grid `guideFramesOf`), given this window's monitor. */
    guide?: (monitor: ExpandMonitor) => ReactNode;
    /** The source's length when the card knows it (else the loaded file's). */
    durationSec?: number;
    children: ReactNode;
    foot?: ReactNode;
}

export default function ToolExpandOverlay({ name, onClose, sourceUrl, sourceLabel, resultUrl, resultKind = 'video', guide, durationSec, children, foot }: ToolExpandOverlayProps) {
    const [side, setSide] = useState<'before' | 'after'>(resultUrl ? 'after' : 'before');
    const [playhead, setPlayhead] = useState(0);
    const [loaded, setLoaded] = useState(0);
    const videoRef = useRef<HTMLVideoElement>(null);
    // The Bin drawer sits ABOVE every overlay (BinDrawer.css z 10001) — this window stops at its left edge, never under it
    // (copied from ImageEditLightbox `.iel-backdrop.bin-open`). Live 2026-12-09: the open Bin covered "+ Add" → a dead click.
    const binOpen = usePipelineUIStore(s => s.showBin);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);
    useEffect(() => { if (resultUrl) setSide('after'); }, [resultUrl]);

    const showing = side === 'after' && resultUrl ? resultUrl : sourceUrl;
    const showsImage = side === 'after' && resultUrl && resultKind === 'image';

    const seek = useCallback((sec: number) => {
        const v = videoRef.current;
        if (v) { try { v.currentTime = sec; } catch { /* not seekable yet */ } }
        setPlayhead(sec);
    }, []);
    // "+ Add" a guide frame = the frame under the playhead of the SOURCE, at its real pixels (copied from PerfReimagineBody
    // handleRequestAdd — now a lossless PNG, the card saves it to the Bin). Loud: every refusal is a thrown reason.
    const grab = useCallback(async (): Promise<Blob> => {
        const v = videoRef.current;
        if (!v || !v.videoWidth) throw new Error('the clip is not loaded in the monitor yet');
        if (side !== 'before') throw new Error('switch the monitor to Before (the source take) first');
        v.pause();
        const c = document.createElement('canvas');
        c.width = v.videoWidth; c.height = v.videoHeight;
        const ctx = c.getContext('2d');
        if (!ctx) throw new Error('the browser could not draw the frame');
        ctx.drawImage(v, 0, 0, c.width, c.height);
        const blob = await new Promise<Blob | null>(ok => c.toBlob(ok, 'image/png'));
        if (!blob) throw new Error('the browser could not save the frame');
        return blob;
    }, [side]);
    const monitor: ExpandMonitor = {
        playhead, duration: durationSec || loaded || 0, seek, grab,
        cantGrab: !sourceUrl ? 'Wire a clip into this card first.' : side !== 'before' ? 'Switch the monitor to Before (the source take) to pin a frame.' : null,
    };

    const target = typeof document !== 'undefined' ? (document.fullscreenElement ?? document.body) : null;
    if (!target) return null;
    return createPortal(
        <div className={`muybridge-crop-overlay tool-expand-backdrop${binOpen ? ' bin-open' : ''}`} onClick={onClose} role="dialog" aria-label={`${name} — expanded`} data-testid="tool-expand">
            <div className="muybridge-crop-overlay__content muybridge-perf-overlay__content tool-expand nodrag nowheel"
                onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
                <button className="muybridge-perf-overlay__close nodrag" onClick={onClose} title="Close (Esc)" aria-label="Close">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
                <div className="perf-body tool-expand__body">
                    <div className="perf-body__header"><span className="perf-body__title">{name}</span></div>
                    <div className="perf-body__monitor">
                        <div className="perf-body__monitor-bar">
                            <span className="perf-body__source-tag">{side === 'after' && resultUrl ? 'result' : <>source{sourceLabel ? <> · <b>{sourceLabel}</b></> : null}</>}</span>
                            {resultUrl && (
                                <span className="tool-expand__switch" data-testid="before-after">
                                    <button type="button" className={side === 'before' ? 'is-on' : ''} onClick={() => setSide('before')}>Before</button>
                                    <button type="button" className={side === 'after' ? 'is-on' : ''} onClick={() => setSide('after')}>After</button>
                                </span>
                            )}
                        </div>
                        <div className="perf-body__screen tool-expand__screen">
                            {!showing ? <div className="perf-body__screen-empty">Wire a clip into this card first</div>
                                : showsImage ? <img className="perf-body__video" src={showing} alt="" />
                                : <video key={showing} ref={videoRef} className="perf-body__video" src={showing} controls playsInline preload="metadata"
                                    onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d)) setLoaded(d); }}
                                    onTimeUpdate={(e) => setPlayhead(e.currentTarget.currentTime)} />}
                        </div>
                        {guide?.(monitor)}
                    </div>
                    <div className="tool-expand__controls">{children}</div>
                    {foot && <div className="tool-expand__foot">{foot}</div>}
                </div>
            </div>
        </div>,
        target,
    );
}
