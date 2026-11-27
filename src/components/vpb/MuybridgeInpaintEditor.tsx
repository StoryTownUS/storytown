'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** One brush stroke, NORMALIZED to 0..1 so it is resolution-independent.
 *  `r` is the radius as a fraction of the mask WIDTH. */
export interface MaskStroke {
    pts: { x: number; y: number }[];
    r: number;
    erase: boolean;
}

/** Inpaint/outpaint settings persisted on the node.
 *  `strokes` is the editable source of truth; `maskDataUrl` is the flattened
 *  white-on-black PNG the ComfyUI workflow consumes. Both are saved: strokes so
 *  reopening is lossless and undoable, the PNG so the render side needs no replay. */
export interface InpaintData {
    maskDataUrl: string;
    strokes?: MaskStroke[];
    mode: 'inpaint' | 'outpaint';
    replacePrompt: string;
}

/** The mask paints one colour, red — the conventional mask/rubylith tint, and the
 *  only red in the node, so a masked region can't be mistaken for anything else.
 *  Mode is exclusive, so the toggle alone says which operation is active. */
const MASK_COLOR = '#ff3b30';
/** Longest side of the exported mask. ponytail: 1024 is plenty; raise only if the
 *  model ever needs finer mask detail. */
const MASK_MAX = 1024;

/** Rasterize strokes onto a context sized w x h. Paint = opaque white,
 *  erase = destination-out. Shared by the on-screen preview and the export. */
function rasterize(ctx: CanvasRenderingContext2D, strokes: MaskStroke[], w: number, h: number) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#fff';
    ctx.fillStyle = '#fff';
    for (const s of strokes) {
        if (!s.pts.length) continue;
        ctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
        const r = Math.max(0.5, s.r * w);
        ctx.lineWidth = r * 2;
        ctx.beginPath();
        ctx.moveTo(s.pts[0].x * w, s.pts[0].y * h);
        for (let i = 1; i < s.pts.length; i++) ctx.lineTo(s.pts[i].x * w, s.pts[i].y * h);
        if (s.pts.length === 1) {
            // A single tap is a dot, not a zero-length line.
            ctx.arc(s.pts[0].x * w, s.pts[0].y * h, r, 0, Math.PI * 2);
            ctx.fill();
        } else {
            ctx.stroke();
        }
    }
    ctx.restore();
}

export default function MuybridgeInpaintEditor({
    imageUrl,
    value,
    onSave,
    onClose,
}: {
    imageUrl?: string;
    value?: InpaintData;
    onSave: (v: InpaintData) => void;
    onClose: () => void;
}) {
    const viewRef = useRef<HTMLCanvasElement>(null);
    const imgRef = useRef<HTMLImageElement | null>(null);
    const [imgReady, setImgReady] = useState(false);
    const [aspect, setAspect] = useState(16 / 9);

    const [strokes, setStrokes] = useState<MaskStroke[]>(value?.strokes ?? []);
    const [brush, setBrush] = useState(40);
    const [erase, setErase] = useState(false);
    const [mode, setMode] = useState<'inpaint' | 'outpaint'>(value?.mode ?? 'inpaint');
    const [replacePrompt, setReplacePrompt] = useState(value?.replacePrompt ?? '');
    const drawing = useRef(false);

    // Backdrop image. Only its aspect matters to the mask geometry.
    useEffect(() => {
        if (!imageUrl) { imgRef.current = null; setImgReady(false); return; }
        const img = new Image();
        img.onload = () => {
            imgRef.current = img;
            if (img.width && img.height) setAspect(img.width / img.height);
            setImgReady(true);
        };
        img.onerror = () => { imgRef.current = null; setImgReady(false); };
        img.src = imageUrl;
    }, [imageUrl]);

    /** Contain-fit box for the image aspect inside a W x H canvas. */
    const fitBox = useCallback((W: number, H: number) => {
        let w = W, h = W / aspect;
        if (h > H) { h = H; w = H * aspect; }
        return { x: (W - w) / 2, y: (H - h) / 2, w, h };
    }, [aspect]);

    // Redraw: backdrop + amber-tinted mask, rebuilt from strokes every time.
    useEffect(() => {
        const canvas = viewRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const dpr = window.devicePixelRatio || 1;
        if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
            canvas.width = Math.round(rect.width * dpr);
            canvas.height = Math.round(rect.height * dpr);
        }
        const W = rect.width, H = rect.height;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = '#0a0a0f';
        ctx.fillRect(0, 0, W, H);

        const box = fitBox(W, H);
        const img = imgRef.current;
        if (img) ctx.drawImage(img, box.x, box.y, box.w, box.h);

        if (strokes.length) {
            // Rasterize at the on-screen box size, tint amber, composite at 45%.
            const layer = document.createElement('canvas');
            layer.width = Math.max(1, Math.round(box.w));
            layer.height = Math.max(1, Math.round(box.h));
            const lc = layer.getContext('2d');
            if (lc) {
                rasterize(lc, strokes, layer.width, layer.height);
                lc.globalCompositeOperation = 'source-in';
                lc.fillStyle = MASK_COLOR;
                lc.fillRect(0, 0, layer.width, layer.height);
                ctx.save();
                ctx.globalAlpha = 0.45;
                ctx.drawImage(layer, box.x, box.y, box.w, box.h);
                ctx.restore();
            }
        }
    }, [strokes, imgReady, fitBox]);

    /** Pointer -> normalized 0..1 inside the fitted image box (null if outside). */
    const norm = useCallback((e: React.PointerEvent) => {
        const canvas = viewRef.current;
        if (!canvas) return null;
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        const box = fitBox(rect.width, rect.height);
        if (!box.w || !box.h) return null;
        return {
            x: (e.clientX - rect.left - box.x) / box.w,
            y: (e.clientY - rect.top - box.y) / box.h,
            boxW: box.w,
        };
    }, [fitBox]);

    const onDown = useCallback((e: React.PointerEvent) => {
        e.stopPropagation();
        const p = norm(e);
        if (!p) return;
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        drawing.current = true;
        const r = (brush / 2) / p.boxW;   // on-screen px -> fraction of width
        setStrokes(prev => [...prev, { pts: [{ x: p.x, y: p.y }], r, erase }]);
    }, [norm, brush, erase]);

    const onMove = useCallback((e: React.PointerEvent) => {
        e.stopPropagation();
        if (!drawing.current) return;
        const p = norm(e);
        if (!p) return;
        setStrokes(prev => {
            if (!prev.length) return prev;
            const next = prev.slice();
            const last = next[next.length - 1];
            next[next.length - 1] = { ...last, pts: [...last.pts, { x: p.x, y: p.y }] };
            return next;
        });
    }, [norm]);

    const onUp = useCallback((e: React.PointerEvent) => {
        e.stopPropagation();
        drawing.current = false;
    }, []);

    const save = useCallback(() => {
        // Flatten strokes onto black -> the standard white-on-black mask PNG.
        const w = Math.round(aspect >= 1 ? MASK_MAX : MASK_MAX * aspect);
        const h = Math.round(aspect >= 1 ? MASK_MAX / aspect : MASK_MAX);
        const flat = document.createElement('canvas');
        flat.width = Math.max(1, w); flat.height = Math.max(1, h);
        const fc = flat.getContext('2d');
        let maskDataUrl = '';
        if (fc) {
            rasterize(fc, strokes, flat.width, flat.height);
            // Composite the white paint over black without eating it.
            fc.globalCompositeOperation = 'destination-over';
            fc.fillStyle = '#000';
            fc.fillRect(0, 0, flat.width, flat.height);
            maskDataUrl = flat.toDataURL('image/png');
        }
        onSave({ maskDataUrl, strokes, mode, replacePrompt });
    }, [strokes, aspect, mode, replacePrompt, onSave]);

    const stop = (e: React.SyntheticEvent) => e.stopPropagation();

    if (typeof document === 'undefined') return null;
    return createPortal((
        <div className="muybridge-inp-overlay nodrag nopan" onPointerDown={stop} onMouseDown={stop} onClick={onClose}>
            <div className="muybridge-inp-panel" onClick={stop}>
                <div className="muybridge-inp-header">
                    <span className="muybridge-inp-title">Mask a region</span>
                    <span className="muybridge-inp-sub">paint the area to {mode === 'inpaint' ? 'replace' : 'extend'}</span>
                </div>

                <canvas
                    ref={viewRef}
                    className="muybridge-inp-canvas nodrag nopan"
                    onPointerDown={onDown}
                    onPointerMove={onMove}
                    onPointerUp={onUp}
                    onPointerCancel={onUp}
                />

                <div className="muybridge-inp-controls">
                    <div className="muybridge-inp-row">
                        <span className="muybridge-inp-label">Brush</span>
                        <input type="range" className="muybridge-inp-slider" min={8} max={120} step={1}
                            value={brush} onChange={e => setBrush(Number(e.target.value))} />
                        <span className="muybridge-inp-value">{brush}px</span>
                    </div>
                    <div className="muybridge-inp-row">
                        <span className="muybridge-inp-label">Erase</span>
                        <div className="muybridge-inp-toggle">
                            {([false, true] as const).map(v => (
                                <button key={String(v)} type="button"
                                    className={`muybridge-inp-toggle-btn${erase === v ? ' muybridge-inp-toggle-btn--active' : ''}`}
                                    onClick={() => setErase(v)}>
                                    {v ? 'Erase' : 'Paint'}
                                </button>
                            ))}
                        </div>
                        <button type="button" className="muybridge-inp-btn"
                            onClick={() => setStrokes(s => s.slice(0, -1))} disabled={strokes.length === 0}>Undo</button>
                        <button type="button" className="muybridge-inp-btn"
                            onClick={() => setStrokes([])} disabled={strokes.length === 0}>Clear</button>
                    </div>
                    <div className="muybridge-inp-row">
                        <span className="muybridge-inp-label">Mode</span>
                        <div className="muybridge-inp-toggle">
                            {(['inpaint', 'outpaint'] as const).map(m => (
                                <button key={m} type="button"
                                    className={`muybridge-inp-toggle-btn${mode === m ? ' muybridge-inp-toggle-btn--active' : ''}`}
                                    onClick={() => setMode(m)}>
                                    {m === 'inpaint' ? 'Inpaint' : 'Outpaint'}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div className="muybridge-inp-row">
                        <span className="muybridge-inp-label">Replace with</span>
                        <input type="text" className="muybridge-inp-text"
                            value={replacePrompt}
                            placeholder="describe the masked region…"
                            onChange={e => setReplacePrompt(e.target.value)} />
                    </div>
                </div>

                <div className="muybridge-inp-actions">
                    <span className="muybridge-inp-spacer" />
                    <button type="button" className="muybridge-inp-btn" onClick={onClose}>Cancel</button>
                    <button type="button" className="muybridge-inp-btn muybridge-inp-btn--primary" onClick={save}>Save</button>
                </div>
            </div>
        </div>
    ), document.body);
}
