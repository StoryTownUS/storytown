'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type MotionTarget = 'camera' | 'subject';
export interface MotionPath {
    pts: { x: number; y: number }[];
    /** What this stroke drives. Stored PER STROKE so subject and camera moves can
     *  coexist in one shot and keep their own colour. */
    target: MotionTarget;
}
/** A drawn motion path, stored as NORMALIZED points (0..1) so it is
 *  resolution-independent. One MotionTrackData holds one or more strokes. */
export interface MotionTrackData {
    paths: MotionPath[];
    strength: number;                 // 0..1
    smoothing: number;                // 0..1
    /** The target NEW strokes are drawn as (each stroke also stores its own). */
    target: MotionTarget;
}

/** Colour per target — a shared legend between the canvas and the toggle. */
const TARGET_COLOR: Record<MotionTarget, string> = { subject: '#ff9030', camera: '#64a0ff' };

/** Tolerate the legacy shape ({x,y}[][] with one global target) from nodes saved
 *  before strokes carried their own target. */
function normalizePaths(raw: unknown, fallback: MotionTarget): MotionPath[] {
    if (!Array.isArray(raw)) return [];
    return raw.map(p => {
        if (Array.isArray(p)) return { pts: p as { x: number; y: number }[], target: fallback };
        const mp = p as MotionPath;
        return { pts: mp?.pts ?? [], target: mp?.target ?? fallback };
    }).filter(p => p.pts.length > 0);
}

/** Moving-average smoothing. window grows with `smoothing` (0 -> raw, 1 -> soft). */
export function smoothPath(pts: { x: number; y: number }[], smoothing: number): { x: number; y: number }[] {
    if (pts.length < 3 || smoothing <= 0) return pts;
    const half = Math.max(1, Math.round(smoothing * 6));
    return pts.map((_, i) => {
        let sx = 0, sy = 0, n = 0;
        for (let j = i - half; j <= i + half; j++) {
            if (j < 0 || j >= pts.length) continue;
            sx += pts[j].x; sy += pts[j].y; n++;
        }
        return { x: sx / n, y: sy / n };
    });
}

export default function MuybridgeMotionTrackEditor({
    imageUrl,
    value,
    onSave,
    onClose,
}: {
    imageUrl?: string;
    value?: MotionTrackData;
    onSave: (v: MotionTrackData) => void;
    onClose: () => void;
}) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const imgRef = useRef<HTMLImageElement | null>(null);
    const [imgReady, setImgReady] = useState(false);
    /** The picture's own shape — the canvas takes it, so you draw on the real image, never a squeezed 16:9 box. */
    const [imgAspect, setImgAspect] = useState(16 / 9);

    const [paths, setPaths] = useState<MotionPath[]>(() => normalizePaths(value?.paths, value?.target ?? 'subject'));
    const [strength, setStrength] = useState(value?.strength ?? 1);
    const [smoothing, setSmoothing] = useState(value?.smoothing ?? 0.5);
    const [target, setTarget] = useState<'camera' | 'subject'>(value?.target ?? 'subject');
    const drawing = useRef(false);

    // Load backdrop image
    useEffect(() => {
        if (!imageUrl) { imgRef.current = null; setImgReady(false); return; }
        const img = new Image();
        img.onload = () => { imgRef.current = img; setImgAspect(img.width / img.height); setImgReady(true); };
        img.onerror = () => { imgRef.current = null; setImgReady(false); };
        img.src = imageUrl;
    }, [imageUrl]);

    // Redraw whenever anything visual changes
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        // Respect dpr for crisp lines
        if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
            canvas.width = Math.round(rect.width * dpr);
            canvas.height = Math.round(rect.height * dpr);
        }
        const W = rect.width, H = rect.height;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);

        // Backdrop (object-fit: contain)
        ctx.fillStyle = '#0a0a0f';
        ctx.fillRect(0, 0, W, H);
        const img = imgRef.current;
        if (img) {
            const s = Math.min(W / img.width, H / img.height);
            const dw = img.width * s, dh = img.height * s;
            ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
        }

        // Paths (normalized -> canvas px)
        ctx.lineWidth = 3;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        for (const path of paths) {
            // Each stroke paints in its own target's colour, so a subject move and a
            // camera move never read as the same thing.
            const col = TARGET_COLOR[path.target] ?? TARGET_COLOR.subject;
            ctx.strokeStyle = col;
            ctx.fillStyle = col;
            const pts = smoothPath(path.pts, smoothing).map(p => ({ x: p.x * W, y: p.y * H }));
            if (pts.length < 2) {
                if (pts.length === 1) { ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, 4, 0, Math.PI * 2); ctx.fill(); }
                continue;
            }
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
            ctx.stroke();

            // Direction chevrons at ~40% and ~70%. Needs >=3 points: with exactly 2,
            // the old clamp produced idx 0 and read pts[-1] (undefined) — a crash on
            // any quick click-drag.
            if (pts.length >= 3) {
                for (const frac of [0.4, 0.7]) {
                    const idx = Math.min(pts.length - 1, Math.max(1, Math.round(frac * (pts.length - 1))));
                    drawChevron(ctx, pts[idx - 1], pts[idx]);
                }
            }
            // Arrowhead at end
            drawArrow(ctx, pts[pts.length - 2], pts[pts.length - 1]);
        }
    }, [paths, smoothing, imgReady]);

    /** Pointer -> normalized 0..1. Returns null if the canvas is gone or has no
     *  layout yet (a 0-sized rect would divide by zero and poison every point). */
    const norm = useCallback((e: React.PointerEvent) => {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        return {
            x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
            y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
        };
    }, []);

    const onDown = useCallback((e: React.PointerEvent) => {
        e.stopPropagation();
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        const p = norm(e);
        if (!p) return;
        drawing.current = true;
        setPaths(prev => [...prev, { pts: [p], target }]);
    }, [norm, target]);

    const onMove = useCallback((e: React.PointerEvent) => {
        e.stopPropagation();
        if (!drawing.current) return;
        const p = norm(e);
        if (!p) return;
        setPaths(prev => {
            if (prev.length === 0) return prev;
            const next = prev.slice();
            const last = next[next.length - 1];
            next[next.length - 1] = { ...last, pts: [...last.pts, p] };
            return next;
        });
    }, [norm]);

    const onUp = useCallback((e: React.PointerEvent) => {
        e.stopPropagation();
        drawing.current = false;
    }, []);

    const stop = (e: React.SyntheticEvent) => e.stopPropagation();

    // React Flow's viewport uses a CSS transform; a position:fixed child of a
    // transformed ancestor anchors to that ancestor, not the viewport. Portal to
    // <body> so the modal is truly screen-fixed and outside the pan/zoom pane.
    if (typeof document === 'undefined') return null;
    return createPortal((
        <div className="muybridge-mt-overlay nodrag nopan" onPointerDown={stop} onMouseDown={stop} onClick={onClose}>
            <div className="muybridge-mt-panel" onClick={stop}>
                <div className="muybridge-mt-header">
                    <span className="muybridge-mt-title">Motion track</span>
                    <span className="muybridge-mt-sub">on the first picture — draw where the camera (blue) or the subject (orange) goes</span>
                </div>

                <canvas
                    ref={canvasRef}
                    className="muybridge-mt-canvas nodrag nopan"
                    style={{ aspectRatio: String(imgAspect) }}
                    onPointerDown={onDown}
                    onPointerMove={onMove}
                    onPointerUp={onUp}
                    onPointerLeave={onUp}
                />

                <div className="muybridge-mt-controls">
                    <div className="muybridge-mt-row">
                        <span className="muybridge-mt-label">Strength</span>
                        <input type="range" className="muybridge-mt-slider" min={0} max={1} step={0.05}
                            value={strength} onChange={e => setStrength(Number(e.target.value))} />
                        <span className="muybridge-mt-value">{strength.toFixed(2)}</span>
                    </div>
                    <div className="muybridge-mt-row">
                        <span className="muybridge-mt-label">Smoothing</span>
                        <input type="range" className="muybridge-mt-slider" min={0} max={1} step={0.05}
                            value={smoothing} onChange={e => setSmoothing(Number(e.target.value))} />
                        <span className="muybridge-mt-value">{smoothing.toFixed(2)}</span>
                    </div>
                    <div className="muybridge-mt-row">
                        <span className="muybridge-mt-label">Target</span>
                        <div className="muybridge-mt-toggle">
                            {(['subject', 'camera'] as const).map(t => (
                                <button key={t} type="button"
                                    className={`muybridge-mt-toggle-btn${target === t ? ' muybridge-mt-toggle-btn--active' : ''}`}
                                    style={target === t ? { background: TARGET_COLOR[t], borderColor: TARGET_COLOR[t], color: '#12151c' } : { color: TARGET_COLOR[t] }}
                                    onClick={() => setTarget(t)}>
                                    <span className="muybridge-mt-swatch" style={{ background: TARGET_COLOR[t] }} />
                                    {t === 'subject' ? 'Subject' : 'Camera'}
                                </button>
                            ))}
                        </div>
                        <span className="muybridge-mt-hint">new strokes use this — each line keeps its own colour</span>
                    </div>
                </div>

                <div className="muybridge-mt-actions">
                    <button type="button" className="muybridge-mt-btn"
                        onClick={() => setPaths(p => p.slice(0, -1))} disabled={paths.length === 0}>Undo</button>
                    <button type="button" className="muybridge-mt-btn"
                        onClick={() => setPaths([])} disabled={paths.length === 0}>Clear</button>
                    <span className="muybridge-mt-spacer" />
                    <button type="button" className="muybridge-mt-btn" onClick={onClose}>Cancel</button>
                    <button type="button" className="muybridge-mt-btn muybridge-mt-btn--primary"
                        onClick={() => onSave({ paths, strength, smoothing, target })}>Save</button>
                </div>
            </div>
        </div>
    ), document.body);
}

function drawArrow(ctx: CanvasRenderingContext2D, a: { x: number; y: number }, b: { x: number; y: number }) {
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const len = 12;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - len * Math.cos(ang - Math.PI / 6), b.y - len * Math.sin(ang - Math.PI / 6));
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - len * Math.cos(ang + Math.PI / 6), b.y - len * Math.sin(ang + Math.PI / 6));
    ctx.stroke();
}

function drawChevron(ctx: CanvasRenderingContext2D, a: { x: number; y: number }, b: { x: number; y: number }) {
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const len = 7;
    ctx.beginPath();
    ctx.moveTo(b.x - len * Math.cos(ang - Math.PI / 5), b.y - len * Math.sin(ang - Math.PI / 5));
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(b.x - len * Math.cos(ang + Math.PI / 5), b.y - len * Math.sin(ang + Math.PI / 5));
    ctx.stroke();
}
