/**
 * ModifierBodies.tsx
 *
 * Phase 2 Steps 2–3 — sub-body components for the unified Modifier shell.
 * Each body is the config UI for one modifier kind, extracted from the old
 * standalone node files. They receive the same `data` props they always did,
 * but render WITHOUT handles or outer wrapper — the shell provides those.
 *
 * HARD RULE: preserve every existing CSS class name so styling stays intact.
 */

'use client';

import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import type { CropPath } from '@/lib/schema';
import { useBibleMentionBox } from '@/components/BibleMentions';
import type { MentionLink } from '@/lib/bible-mentions';
import {
    // Emotion
    EMOTIONS,
    EMOTION_CATEGORIES,
    INTENSITY_LABELS,
    type EmotionDef,
    type EmotionNodeData,
    // FX
    FX_PRESETS,
    FX_CATEGORY_LABELS as CATEGORY_LABELS,
    type FxNodeData,
    // Transition
    TRANSITION_PRESETS,
    type TransitionNodeData,
    // Reframe
    ASPECT_PRESETS,
    computeDefaultCrop,
    type ReframeNodeData,
    // Prompt
    type PromptNodeData,
} from './modifier-presets';

/* ═══════════════════════════════════════════════════════════════════════════
   PROMPT BODY
   (from MuybridgePromptNode.tsx — the simplest body)
   ═══════════════════════════════════════════════════════════════════════════ */

interface PromptBodyProps {
    nodeId: string;
    data: PromptNodeData;
}

export function PromptBody({ nodeId, data }: PromptBodyProps) {
    const [text, setText] = useState(data.text || '');
    // Properties (CardPanel) draws this same card: follow the saved value when it changes there.
    useEffect(() => { setText(data.text || ''); }, [data.text]);
    const [links, setLinks] = useState<MentionLink[]>(data.mentions ?? []);
    const textRef = useRef(text);
    textRef.current = text;
    // "@" → the Story Bible list; picks kept by id on the card (data.mentions), resolved by directionOf.
    const mentionBox = useBibleMentionBox({
        value: text,
        setValue: v => { setText(v); data.onTextChange?.(nodeId, v); },
        links,
        setLinks: l => { setLinks(l); data.onTextChange?.(nodeId, textRef.current, l); },
        note: 'sent with the shot it is wired into',
    });

    return (
        <>
            <textarea
                className="muybridge-prompt-textarea nodrag"
                value={text}
                onChange={mentionBox.onChange}
                onKeyDown={mentionBox.onKeyDown}
                onBlur={mentionBox.onBlur}
                placeholder={'Type a modifier...\ne.g. "heavy rain and fog"\nor "golden hour lighting"'}
                rows={4}
                spellCheck
                // Let the browser's native spell-correct menu show on right-click instead of
                // ReactFlow's node context menu. stopPropagation only — never preventDefault.
                onContextMenu={(e) => e.stopPropagation()}
            />

            {mentionBox.menu}
            {mentionBox.sends}
            <div className="muybridge-prompt-hint">
                Connect → Shot&apos;s Prompt In port
            </div>
        </>
    );
}

/* ═══════════════════════════════════════════════════════════════════════════
   EMOTION BODY
   (from MuybridgeEmotionNode.tsx — picker + intensity slider + preview)
   ═══════════════════════════════════════════════════════════════════════════ */

interface EmotionBodyProps {
    nodeId: string;
    data: EmotionNodeData;
}

export function EmotionBody({ nodeId, data }: EmotionBodyProps) {
    const [emotionId, setEmotionId] = useState(data.emotionId || 'joy');
    const [intensity, setIntensity] = useState(data.intensity ?? 1);
    // Properties (CardPanel) draws this same card: follow the saved value when it changes there.
    useEffect(() => { setEmotionId(data.emotionId || 'joy'); setIntensity(data.intensity ?? 1); }, [data.emotionId, data.intensity]);
    const [isExpanded, setIsExpanded] = useState(false);

    const selectedEmotion = EMOTIONS.find(e => e.id === emotionId) || EMOTIONS[0];
    const promptText = selectedEmotion.prompts[intensity];

    const handleSelect = (eid: string) => {
        setEmotionId(eid);
        setIsExpanded(false);
        data.onEmotionChange?.(nodeId, eid, intensity);
    };

    const handleIntensity = (newVal: number) => {
        setIntensity(newVal);
        data.onEmotionChange?.(nodeId, emotionId, newVal);
    };

    // Group emotions by category
    const grouped = useMemo(() => {
        const map: Record<string, EmotionDef[]> = {};
        for (const e of EMOTIONS) {
            (map[e.category] ??= []).push(e);
        }
        return map;
    }, []);

    return (
        <>
            {/* Selected emotion button */}
            <button
                className="muybridge-emotion-selected"
                onClick={() => setIsExpanded(!isExpanded)}
            >
                <span className="muybridge-emotion-selected-name">{selectedEmotion.name}</span>
                <span className="muybridge-emotion-selected-arrow">{isExpanded ? '▲' : '▼'}</span>
            </button>

            {/* Expanded picker */}
            {isExpanded && (
                <div className="muybridge-emotion-picker">
                    {Object.entries(grouped).map(([cat, emotions]) => (
                        <div key={cat} className="muybridge-emotion-picker-group">
                            <div
                                className="muybridge-emotion-picker-cat"
                                style={{ color: EMOTION_CATEGORIES[cat as keyof typeof EMOTION_CATEGORIES]?.color }}
                            >
                                {EMOTION_CATEGORIES[cat as keyof typeof EMOTION_CATEGORIES]?.label}
                            </div>
                            <div className="muybridge-emotion-picker-grid">
                                {emotions.map(e => (
                                    <button
                                        key={e.id}
                                        className={`muybridge-emotion-picker-btn ${e.id === emotionId ? 'active' : ''}`}
                                        onClick={() => handleSelect(e.id)}
                                        title={e.name}
                                    >
                                        {e.name.slice(0, 3)}
                                    </button>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Intensity slider */}
            <div className="muybridge-emotion-intensity">
                <label className="muybridge-emotion-intensity-label">
                    Intensity: <strong>{INTENSITY_LABELS[intensity]}</strong>
                </label>
                <input
                    type="range"
                    min={0}
                    max={2}
                    step={1}
                    value={intensity}
                    onChange={e => handleIntensity(parseInt(e.target.value))}
                    className="muybridge-emotion-slider"
                />
                <div className="muybridge-emotion-ticks">
                    <span>Subtle</span>
                    <span>Moderate</span>
                    <span>Intense</span>
                </div>
            </div>

            {/* Prompt preview */}
            <div className="muybridge-emotion-preview">
                <div className="muybridge-emotion-preview-label">Generated Prompt:</div>
                <div className="muybridge-emotion-preview-text">{promptText}</div>
            </div>
        </>
    );
}

/* ═══════════════════════════════════════════════════════════════════════════
   FX BODY
   (from MuybridgeFxNode.tsx — preset picker + param sliders + prompt preview)
   ═══════════════════════════════════════════════════════════════════════════ */

interface FxBodyProps {
    nodeId: string;
    data: FxNodeData;
}

export function FxBody({ nodeId, data }: FxBodyProps) {
    const [selectedPreset, setSelectedPreset] = useState(data.presetId || 'warm-grade');
    // Properties (CardPanel) draws this same card: follow the saved value when it changes there.
    useEffect(() => { setSelectedPreset(data.presetId || 'warm-grade'); }, [data.presetId]);
    const [showPicker, setShowPicker] = useState(false);
    const [params, setParams] = useState<Record<string, number>>(data.params || {});

    const preset = FX_PRESETS.find(p => p.id === selectedPreset) || FX_PRESETS[0];

    const handleSelect = useCallback((presetId: string) => {
        setSelectedPreset(presetId);
        const p = FX_PRESETS.find(fx => fx.id === presetId);
        const defaults: Record<string, number> = {};
        p?.params.forEach(param => { defaults[param.key] = param.default; });
        setParams(defaults);
        setShowPicker(false);
        data.onFxChange?.(nodeId, presetId, defaults);
    }, [nodeId, data]);

    const handleParamChange = useCallback((key: string, value: number) => {
        setParams(prev => {
            const next = { ...prev, [key]: value };
            data.onFxChange?.(nodeId, selectedPreset, next);
            return next;
        });
    }, [nodeId, selectedPreset, data]);

    // Build the prompt with intensity modifier
    const buildPrompt = () => {
        let prompt = preset.prompt;
        for (const p of preset.params) {
            const val = params[p.key] ?? p.default;
            if (val < 30) prompt = `subtle ${prompt}`;
            else if (val > 70) prompt = `intense dramatic ${prompt}`;
        }
        return prompt;
    };

    return (
        <>
            {/* Selected FX button */}
            <button className="muybridge-fx-selected" onClick={() => setShowPicker(!showPicker)}>
                <span className="muybridge-fx-selected-name">{preset.name}</span>
                <span className="muybridge-fx-selected-arrow">{showPicker ? '▲' : '▼'}</span>
            </button>

            {/* FX picker */}
            {showPicker && (
                <div className="muybridge-fx-picker">
                    {Object.entries(CATEGORY_LABELS).map(([catKey, catVal]) => (
                        <React.Fragment key={catKey}>
                            <div className="muybridge-fx-picker-cat" style={{ color: catVal.color }}>{catVal.label}</div>
                            <div className="muybridge-fx-picker-grid">
                                {FX_PRESETS.filter(p => p.category === catKey).map(p => (
                                    <button
                                        key={p.id}
                                        className={`muybridge-fx-picker-btn ${p.id === selectedPreset ? 'active' : ''}`}
                                        onClick={() => handleSelect(p.id)}
                                        title={p.name}
                                    >
                                        {p.name}
                                    </button>
                                ))}
                            </div>
                        </React.Fragment>
                    ))}
                </div>
            )}

            {/* Parameter sliders */}
            {preset.params.map(p => (
                <div key={p.key} className="muybridge-fx-param">
                    <div className="muybridge-fx-param-label">
                        {p.label}: <strong>{params[p.key] ?? p.default}%</strong>
                    </div>
                    <input
                        type="range"
                        min={p.min}
                        max={p.max}
                        step={p.step}
                        value={params[p.key] ?? p.default}
                        onChange={e => handleParamChange(p.key, Number(e.target.value))}
                        className="muybridge-fx-slider"
                    />
                </div>
            ))}

            {/* Prompt preview */}
            <div className="muybridge-fx-preview">
                <div className="muybridge-fx-preview-label">PROMPT OUTPUT</div>
                <div className="muybridge-fx-preview-text">{buildPrompt()}</div>
            </div>
        </>
    );
}

/* ═══════════════════════════════════════════════════════════════════════════
   TRANSITION BODY
   (from MuybridgeTransitionNode.tsx — preset picker + duration slider)
   ═══════════════════════════════════════════════════════════════════════════ */

interface TransitionBodyProps {
    nodeId: string;
    data: TransitionNodeData;
}

export function TransitionBody({ nodeId, data }: TransitionBodyProps) {
    const [selectedId, setSelectedId] = useState(data.transitionId || 'dissolve');
    const [duration, setDuration] = useState(data.duration ?? 1.5);
    // Properties (CardPanel) draws this same card: follow the saved value when it changes there.
    useEffect(() => { setSelectedId(data.transitionId || 'dissolve'); setDuration(data.duration ?? 1.5); }, [data.transitionId, data.duration]);
    const [showPicker, setShowPicker] = useState(false);

    const preset = TRANSITION_PRESETS.find(p => p.id === selectedId) || TRANSITION_PRESETS[1];

    const handleSelect = useCallback((presetId: string) => {
        const p = TRANSITION_PRESETS.find(t => t.id === presetId);
        setSelectedId(presetId);
        const dur = p?.defaultDuration ?? 1;
        setDuration(dur);
        setShowPicker(false);
        data.onTransitionChange?.(nodeId, presetId, dur);
    }, [nodeId, data]);

    const handleDurationChange = useCallback((dur: number) => {
        setDuration(dur);
        data.onTransitionChange?.(nodeId, selectedId, dur);
    }, [nodeId, selectedId, data]);

    return (
        <>
            {/* Compact diamond body */}
            <div className="muybridge-transition-body">
                <span className="muybridge-transition-name-badge">{preset.name}</span>

                <button className="muybridge-transition-select" onClick={() => setShowPicker(!showPicker)}>
                    {preset.name} <span className="muybridge-transition-arrow">{showPicker ? '▲' : '▼'}</span>
                </button>

                {/* Transition picker grid */}
                {showPicker && (
                    <div className="muybridge-transition-picker">
                        {TRANSITION_PRESETS.map(p => (
                            <button
                                key={p.id}
                                className={`muybridge-transition-picker-btn ${p.id === selectedId ? 'active' : ''}`}
                                onClick={() => handleSelect(p.id)}
                                title={`${p.name}: ${p.prompt}`}
                            >
                                <span className="muybridge-transition-picker-name">{p.name}</span>
                            </button>
                        ))}
                    </div>
                )}

                {/* Duration control */}
                {preset.defaultDuration > 0 && (
                    <div className="muybridge-transition-duration">
                        <span>{duration.toFixed(1)}s</span>
                        <input
                            type="range"
                            min="0.5"
                            max="4"
                            step="0.5"
                            value={duration}
                            onChange={(e) => handleDurationChange(Number(e.target.value))}
                            className="muybridge-transition-slider"
                        />
                    </div>
                )}
            </div>
        </>
    );
}

/* ═══════════════════════════════════════════════════════════════════════════
   REFRAME BODY
   (from MuybridgeReframeNode.tsx — aspect pills + canvas crop + readout)
   Keeps the full canvas crop logic including drag-to-reposition.
   ═══════════════════════════════════════════════════════════════════════════ */

const PREVIEW_SIZE = 700; // px — max width of the preview; it fills the (wider) modal, aspect-locked

interface ReframeBodyProps {
    nodeId: string;
    data: ReframeNodeData;
}

export function ReframeBody({ nodeId, data }: ReframeBodyProps) {
    const crop = data.crop;
    const sourceUrl = data.sourceImageUrl;

    const [selectedAspect, setSelectedAspect] = useState(crop?.aspectRatio || 'free');
    const [localCrop, setLocalCrop] = useState<Pick<CropPath, 'x' | 'y' | 'w' | 'h'>>({
        x: crop?.x ?? 0.1,
        y: crop?.y ?? 0.1,
        w: crop?.w ?? 0.8,
        h: crop?.h ?? 0.8,
    });
    const [isDragging, setIsDragging] = useState(false);
    const [sourceAspect, setSourceAspect] = useState(1);
    const [sourceRes, setSourceRes] = useState<{ w: number; h: number } | null>(null);

    const previewRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const imgRef = useRef<HTMLImageElement | null>(null);

    // Sync from external data when it changes
    useEffect(() => {
        if (crop) {
            setLocalCrop({ x: crop.x, y: crop.y, w: crop.w, h: crop.h });
            setSelectedAspect(crop.aspectRatio);
        }
    }, [crop?.x, crop?.y, crop?.w, crop?.h, crop?.aspectRatio]);

    // Preview-only: persist crop rect to node data (NO Bin write)
    const emitCrop = useCallback((newCrop: Pick<CropPath, 'x' | 'y' | 'w' | 'h'>, aspect?: string) => {
        const full: CropPath = {
            id: crop?.id || nodeId,
            aspectRatio: aspect || selectedAspect,
            ...newCrop,
            endKeyframe: crop?.endKeyframe,
            easing: crop?.easing,
            rotation: crop?.rotation ?? 0,
        };
        data.onCropChange?.(nodeId, full);
    }, [nodeId, crop, selectedAspect, data]);

    // Explicit Run: render canvas → dataUrl → persist to Bin
    const [isRunning, setIsRunning] = useState(false);
    const [justRan, setJustRan] = useState(false);
    const handleRun = useCallback(() => {
        const img = imgRef.current;
        const canvas = canvasRef.current;
        if (!img || !canvas || !sourceUrl) return;

        setIsRunning(true);
        try {
            const c = localCrop;
            const sw = Math.round(img.naturalWidth * c.w);
            const sh = Math.round(img.naturalHeight * c.h);
            const sx = Math.round(img.naturalWidth * c.x);
            const sy = Math.round(img.naturalHeight * c.y);
            const MAX_DIM = 1024;
            const actualRatio = sw / sh;
            const outW = actualRatio >= 1 ? Math.min(sw, MAX_DIM) : Math.round(Math.min(sh, MAX_DIM) * actualRatio);
            const outH = actualRatio >= 1 ? Math.round(Math.min(sw, MAX_DIM) / actualRatio) : Math.min(sh, MAX_DIM);
            canvas.width = outW;
            canvas.height = outH;
            const ctx = canvas.getContext('2d');
            if (ctx) {
                ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
                const dataUrl = canvas.toDataURL('image/png');
                const full: CropPath = {
                    id: crop?.id || nodeId,
                    aspectRatio: selectedAspect,
                    ...c,
                    endKeyframe: crop?.endKeyframe,
                    easing: crop?.easing,
                    rotation: crop?.rotation ?? 0,
                };
                data.onCropRun?.(nodeId, full, dataUrl);
                // Visible confirmation — the crop went to the Bin. Then close the overlay.
                setJustRan(true);
                window.setTimeout(() => {
                    setJustRan(false);
                    (data as { onCropDone?: () => void }).onCropDone?.();
                }, 1000);
            }
        } catch { /* tainted canvas — non-fatal */ }
        setIsRunning(false);
    }, [nodeId, localCrop, crop, selectedAspect, sourceUrl, data]);

    const handleAspectChange = useCallback((aspect: string) => {
        setSelectedAspect(aspect);
        const newCrop = computeDefaultCrop(aspect, sourceAspect);
        setLocalCrop(newCrop);
        emitCrop(newCrop, aspect);
    }, [emitCrop, sourceAspect]);

    // ── Resolve locked aspect ratio (0 = freeform) ──
    const lockedRatio = useMemo(() => {
        const preset = ASPECT_PRESETS.find(p => p.value === selectedAspect);
        return preset?.ratio ?? 0;
    }, [selectedAspect]);

    // Drag to reposition crop rect (mousedown on the crop body)
    const handleMouseDown = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const preview = previewRef.current;
        if (!preview) return;

        setIsDragging(true);
        const rect = preview.getBoundingClientRect();
        const startX = e.clientX;
        const startY = e.clientY;
        const startCropX = localCrop.x;
        const startCropY = localCrop.y;

        const onMove = (ev: MouseEvent) => {
            ev.stopPropagation();
            const dx = (ev.clientX - startX) / rect.width;
            const dy = (ev.clientY - startY) / rect.height;
            const newX = Math.max(0, Math.min(1 - localCrop.w, startCropX + dx));
            const newY = Math.max(0, Math.min(1 - localCrop.h, startCropY + dy));
            setLocalCrop(prev => ({ ...prev, x: newX, y: newY }));
        };

        const onUp = (ev: MouseEvent) => {
            ev.stopPropagation();
            setIsDragging(false);
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
            setLocalCrop(prev => {
                emitCrop(prev);
                return prev;
            });
        };

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
    }, [localCrop, emitCrop]);

    // ── Resize handles (8 directions: 4 corners + 4 edges) ──
    const MIN_SIZE = 0.05; // 5% minimum
    const handleResizeStart = useCallback((e: React.MouseEvent, anchor: string) => {
        e.preventDefault();
        e.stopPropagation();
        const preview = previewRef.current;
        if (!preview) return;

        setIsDragging(true);
        const rect = preview.getBoundingClientRect();
        const startMouseX = e.clientX;
        const startMouseY = e.clientY;
        const startCrop = { ...localCrop };
        const ratio = lockedRatio; // 0 = free

        const onMove = (ev: MouseEvent) => {
            ev.stopPropagation();
            const dx = (ev.clientX - startMouseX) / rect.width;
            const dy = (ev.clientY - startMouseY) / rect.height;

            let { x, y, w, h } = startCrop;

            // Apply delta based on which edge/corner is being dragged
            const isLeft   = anchor.includes('l');
            const isRight  = anchor.includes('r');
            const isTop    = anchor.includes('t');
            const isBottom = anchor.includes('b');

            if (isLeft)   { x += dx; w -= dx; }
            if (isRight)  { w += dx; }
            if (isTop)    { y += dy; h -= dy; }
            if (isBottom) { h += dy; }

            // Enforce minimum size
            if (w < MIN_SIZE) { if (isLeft) x = startCrop.x + startCrop.w - MIN_SIZE; w = MIN_SIZE; }
            if (h < MIN_SIZE) { if (isTop)  y = startCrop.y + startCrop.h - MIN_SIZE; h = MIN_SIZE; }

            // Enforce aspect ratio lock (corners only — edges stay free for repositioning)
            if (ratio > 0 && (isLeft || isRight) && (isTop || isBottom)) {
                // Lock ratio: adjust h from w (or vice versa), keep anchor edge fixed
                const targetH = (w * sourceAspect) / ratio;
                if (targetH >= MIN_SIZE && (isBottom ? y + targetH <= 1 : y + h - targetH >= 0)) {
                    if (isBottom) { h = targetH; }
                    else { const dh = h - targetH; y += dh; h = targetH; }
                } else {
                    // Can't fit by adjusting h — adjust w instead
                    const targetW = (h * ratio) / sourceAspect;
                    if (isLeft) { const dw = w - targetW; x += dw; w = targetW; }
                    else { w = targetW; }
                }
            }

            // Clamp to 0..1 bounds
            x = Math.max(0, x);
            y = Math.max(0, y);
            w = Math.min(w, 1 - x);
            h = Math.min(h, 1 - y);

            setLocalCrop({ x, y, w, h });
        };

        const onUp = (ev: MouseEvent) => {
            ev.stopPropagation();
            setIsDragging(false);
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
            // Read the latest crop via the updater, but emit to the parent graph AFTER
            // this render settles. Calling emitCrop (parent setNodes) inside the updater
            // fires "setState during render" — defer it one microtask.
            setLocalCrop(prev => { queueMicrotask(() => emitCrop(prev)); return prev; });
        };

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
    }, [localCrop, emitCrop, lockedRatio, sourceAspect]);

    // Load source image + detect its actual aspect ratio
    useEffect(() => {
        if (!sourceUrl) return;
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            imgRef.current = img;
            const aspect = img.naturalWidth / img.naturalHeight;
            setSourceAspect(aspect);
            setSourceRes({ w: img.naturalWidth, h: img.naturalHeight });
            renderCrop(img, localCrop);
        };
        img.src = sourceUrl;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sourceUrl]);

    // Re-render crop when local crop changes
    useEffect(() => {
        if (imgRef.current) {
            renderCrop(imgRef.current, localCrop);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [localCrop.x, localCrop.y, localCrop.w, localCrop.h]);

    /** Render the cropped region to a canvas for visual preview. */
    const renderCrop = useCallback((img: HTMLImageElement, c: Pick<CropPath, 'x' | 'y' | 'w' | 'h'>) => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const sw = Math.round(img.naturalWidth * c.w);
        const sh = Math.round(img.naturalHeight * c.h);
        const sx = Math.round(img.naturalWidth * c.x);
        const sy = Math.round(img.naturalHeight * c.y);

        const MAX_DIM = 1024;
        const actualRatio = sw / sh;
        const outW = actualRatio >= 1 ? Math.min(sw, MAX_DIM) : Math.round(Math.min(sh, MAX_DIM) * actualRatio);
        const outH = actualRatio >= 1 ? Math.round(Math.min(sw, MAX_DIM) / actualRatio) : Math.min(sh, MAX_DIM);

        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
    }, []);

    const cropStyle = {
        left: `${localCrop.x * 100}%`,
        top: `${localCrop.y * 100}%`,
        width: `${localCrop.w * 100}%`,
        height: `${localCrop.h * 100}%`,
    };

    // Preview container matches the SOURCE aspect via aspect-ratio — so the crop rectangle reads
    // true-to-ratio AND stays correct when bounded by max-width/max-height (no distortion on clamp).
    const previewDims: React.CSSProperties = {
        aspectRatio: String(sourceAspect),
        width: '100%',
        maxHeight: '70vh',
    };
    // Wrap caps the width; the preview AND the Run button both fill it, so they always match.
    const cropWrapStyle: React.CSSProperties = { width: '100%', maxWidth: PREVIEW_SIZE };

    // LIVE output resolution of the current crop region (real pixels), so the user can see how
    // much they're cropping away and whether they'll need to upscale to hit the target.
    const outW = sourceRes ? Math.round(sourceRes.w * localCrop.w) : 0;
    const outH = sourceRes ? Math.round(sourceRes.h * localCrop.h) : 0;
    const outLong = Math.max(outW, outH);
    const outClass = outLong >= 3840 ? '4K' : outLong >= 2560 ? '2K' : outLong >= 1280 ? '1K' : `${outLong}px`;

    const onCropDone = (data as { onCropDone?: () => void }).onCropDone;

    return (
        <>
            {/* ONE header: title · aspect pills · live resolution · Done */}
            <div className="muybridge-reframe-header">
                <span className="muybridge-reframe-header__title">Crop</span>
                <div className="muybridge-reframe-aspect-pills">
                    {ASPECT_PRESETS.map(p => (
                        <button
                            key={p.value}
                            className={`muybridge-reframe-pill${selectedAspect === p.value ? ' active' : ''}`}
                            onClick={() => handleAspectChange(p.value)}
                            title={`Crop to ${p.label}`}
                        >
                            <span className="muybridge-reframe-pill-icon">{p.icon}</span> {p.label}
                        </button>
                    ))}
                </div>
                <span className="muybridge-reframe-header__spacer" />
                {sourceRes && (
                    <span className="muybridge-reframe-readout">
                        <span className="muybridge-reframe-res">{outW} × {outH}</span>
                        <span className={`muybridge-reframe-res-chip muybridge-reframe-res-chip--${outClass.replace(/[^a-z0-9]/gi, '')}`}>{outClass}</span>
                    </span>
                )}
                {onCropDone && (
                    <button className="muybridge-reframe-done" onClick={() => onCropDone()}>Done</button>
                )}
            </div>

            {/* Stage: image centered; the Run button below matches the image width */}
            <div className="muybridge-reframe-stage">
              <div className="muybridge-reframe-cropwrap" style={cropWrapStyle}>
                <div
                    ref={previewRef}
                    className="muybridge-reframe-preview nodrag nowheel"
                    style={previewDims}
                    onMouseDown={e => e.stopPropagation()}
                    onWheel={e => e.stopPropagation()}
                >
                {sourceUrl ? (
                    <>
                        <img
                            src={sourceUrl}
                            alt="Source"
                            className="muybridge-reframe-master-img"
                            draggable={false}
                            style={{ width: '100%', height: '100%', objectFit: 'fill' }}
                        />
                        <div
                            className={`muybridge-reframe-crop-rect${isDragging ? ' dragging' : ''}`}
                            style={cropStyle}
                            onMouseDown={handleMouseDown}
                            title="Drag to reposition crop"
                        >
                            <div className="muybridge-reframe-grid">
                                <div className="muybridge-reframe-grid-h" style={{ top: '33.33%' }} />
                                <div className="muybridge-reframe-grid-h" style={{ top: '66.66%' }} />
                                <div className="muybridge-reframe-grid-v" style={{ left: '33.33%' }} />
                                <div className="muybridge-reframe-grid-v" style={{ left: '66.66%' }} />
                            </div>
                            {/* 8 resize handles: 4 corners + 4 edges */}
                            <div className="muybridge-reframe-handle muybridge-reframe-handle--tl" onMouseDown={(e) => handleResizeStart(e, 'tl')} />
                            <div className="muybridge-reframe-handle muybridge-reframe-handle--tr" onMouseDown={(e) => handleResizeStart(e, 'tr')} />
                            <div className="muybridge-reframe-handle muybridge-reframe-handle--bl" onMouseDown={(e) => handleResizeStart(e, 'bl')} />
                            <div className="muybridge-reframe-handle muybridge-reframe-handle--br" onMouseDown={(e) => handleResizeStart(e, 'br')} />
                            <div className="muybridge-reframe-handle muybridge-reframe-handle--t"  onMouseDown={(e) => handleResizeStart(e, 't')}  />
                            <div className="muybridge-reframe-handle muybridge-reframe-handle--b"  onMouseDown={(e) => handleResizeStart(e, 'b')}  />
                            <div className="muybridge-reframe-handle muybridge-reframe-handle--l"  onMouseDown={(e) => handleResizeStart(e, 'l')}  />
                            <div className="muybridge-reframe-handle muybridge-reframe-handle--r"  onMouseDown={(e) => handleResizeStart(e, 'r')}  />
                        </div>
                    </>
                ) : (
                    <div className="muybridge-reframe-empty">
                        <span className="muybridge-reframe-empty-icon">🔗</span>
                        <span className="muybridge-reframe-empty-text">Wire a shot&apos;s frame here</span>
                    </div>
                )}
                </div>

                {/* Worker canvas for the Run output ONLY — never shown (the crop rect is the WYSIWYG). */}
                <canvas
                    ref={canvasRef}
                    className="muybridge-reframe-output-canvas"
                    style={{ display: 'none' }}
                />

                {/* Run button — full width of the wrap, so it matches the image width. */}
                {sourceUrl && (
                    <button
                        className={`muybridge-reframe-run-btn nodrag${isRunning ? ' muybridge-reframe-run-btn--busy' : ''}${justRan ? ' muybridge-reframe-run-btn--done' : ''}`}
                        onClick={handleRun}
                        disabled={isRunning || justRan}
                        title="Commit this crop to the Bin"
                    >
                        {justRan ? '✓ Added to Bin' : isRunning ? 'Running…' : '▶ Run Crop'}
                    </button>
                )}
              </div>
            </div>
        </>
    );
}

/* ═══════════════════════════════════════════════════════════════════════════
   EDIT BODY — the mask canvas (Area Edit / inpaint) + Describe (reimagine)
   Mirrors the Crop overlay. Two protocols:
     • Describe  → whole-image reimagination (no painted mask; the run handler
                   synthesizes a full-frame mask).
     • Area Edit → paint a mask; only the painted region is regenerated.
   The painted mask is exported at the source's NATURAL resolution (the crop
   WYSIWYG lesson) and passed as params.mask to onModifierRun → /api/generate-image.
   ═══════════════════════════════════════════════════════════════════════════ */

interface EditBodyProps {
    nodeId: string;
    data: Record<string, unknown>;
    /** When hosted inside the Image Lab, hide our own title + Done (the Lab provides them). */
    embedded?: boolean;
}

export function EditBody({ nodeId, data, embedded }: EditBodyProps) {
    const sourceUrl = data.sourceImageUrl as string | undefined;
    const savedParams = data.toolParams as Record<string, string | number> | undefined;

    const [prompt, setPrompt] = useState<string>(String(savedParams?.prompt ?? ''));
    const [mode, setMode] = useState<'describe' | 'area'>('describe');
    const [brushTool, setBrushTool] = useState<'brush' | 'eraser'>('brush');
    const [brushSize, setBrushSize] = useState(40);
    const [hasPaint, setHasPaint] = useState(false);
    const [runStatus, setRunStatus] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
    const [runMsg, setRunMsg] = useState<string | null>(null);

    const imgRef = useRef<HTMLImageElement>(null);
    const maskRef = useRef<HTMLCanvasElement>(null);
    const drawing = useRef(false);

    // Size the mask canvas to the image's NATURAL resolution so the exported mask
    // is pixel-accurate to the source.
    const handleImgLoad = useCallback(() => {
        const img = imgRef.current;
        const cv = maskRef.current;
        if (!img || !cv) return;
        const w = img.naturalWidth || 1024;
        const h = img.naturalHeight || 1024;
        if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    }, []);

    // "@" picks are kept by id on the card (toolParams.mentions) so a renamed Bible entry still resolves.
    // One ref holds the latest words + picks: a pick writes the words then the links in the same tick.
    const [links, setLinks] = useState<MentionLink[]>((savedParams?.mentions as unknown as MentionLink[] | undefined) ?? []);
    const latest = useRef({ prompt, links });
    const persist = useCallback((next: { prompt: string; links: MentionLink[] }) => {
        latest.current = next;
        setPrompt(next.prompt);
        setLinks(next.links);
        const cb = data.onToolParamsChange as ((id: string, p: Record<string, unknown>) => void) | undefined;
        cb?.(nodeId, { ...(savedParams ?? {}), prompt: next.prompt, mentions: next.links });
    }, [data, nodeId, savedParams]);

    const editMention = useBibleMentionBox({
        value: prompt,
        setValue: v => persist({ ...latest.current, prompt: v }),
        links,
        setLinks: l => persist({ ...latest.current, links: l }),
        note: mode === 'area' ? 'sent as name + look' : 'sent as reference pictures',
    });

    // ── Mask painting (display coords → natural coords) ──
    const paintAt = useCallback((clientX: number, clientY: number) => {
        const cv = maskRef.current;
        if (!cv) return;
        const rect = cv.getBoundingClientRect();
        if (rect.width === 0) return;
        const scaleX = cv.width / rect.width;
        const scaleY = cv.height / rect.height;
        const x = (clientX - rect.left) * scaleX;
        const y = (clientY - rect.top) * scaleY;
        const ctx = cv.getContext('2d');
        if (!ctx) return;
        ctx.globalCompositeOperation = brushTool === 'eraser' ? 'destination-out' : 'source-over';
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(x, y, brushSize * scaleX, 0, Math.PI * 2);
        ctx.fill();
        if (brushTool === 'brush') setHasPaint(true);
    }, [brushSize, brushTool]);

    const onPointerDown = useCallback((e: React.PointerEvent) => {
        if (mode !== 'area') return;
        e.stopPropagation();
        drawing.current = true;
        try { (e.target as HTMLElement).setPointerCapture?.(e.pointerId); } catch { /* noop */ }
        paintAt(e.clientX, e.clientY);
    }, [mode, paintAt]);

    const onPointerMove = useCallback((e: React.PointerEvent) => {
        if (!drawing.current || mode !== 'area') return;
        paintAt(e.clientX, e.clientY);
    }, [mode, paintAt]);

    const onPointerUp = useCallback(() => { drawing.current = false; }, []);

    const clearMask = useCallback(() => {
        const cv = maskRef.current;
        const ctx = cv?.getContext('2d');
        if (cv && ctx) ctx.clearRect(0, 0, cv.width, cv.height);
        setHasPaint(false);
    }, []);

    // Export painted strokes → black bg + white strokes PNG at natural resolution.
    const exportMask = useCallback((): string | undefined => {
        const cv = maskRef.current;
        if (!cv || !hasPaint) return undefined;
        const out = document.createElement('canvas');
        out.width = cv.width;
        out.height = cv.height;
        const ctx = out.getContext('2d');
        if (!ctx) return undefined;
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, out.width, out.height);
        ctx.drawImage(cv, 0, 0);
        return out.toDataURL('image/png');
    }, [hasPaint]);

    const handleRun = useCallback(async () => {
        const onModifierRun = data.onModifierRun as
            | ((id: string, params: Record<string, unknown>) => Promise<{ ok: boolean; error?: string; needsKey?: { provider: string; url: string } }>)
            | undefined;
        if (!onModifierRun) { setRunStatus('error'); setRunMsg('Run is not wired yet.'); return; }
        if (!prompt.trim()) { setRunStatus('error'); setRunMsg('Describe the edit first.'); return; }
        const mask = mode === 'area' ? exportMask() : undefined;
        if (mode === 'area' && !mask) { setRunStatus('error'); setRunMsg('Paint a region to edit, or switch to Describe.'); return; }
        setRunStatus('running'); setRunMsg(null);
        try {
            const outcome = await onModifierRun(nodeId, { prompt: prompt.trim(), mask, mentions: links });
            if (outcome.ok) {
                setRunStatus('done');
                window.setTimeout(() => {
                    setRunStatus('idle');
                    (data.onEditDone as (() => void) | undefined)?.();
                }, 1200);
            } else if (outcome.needsKey) {
                setRunStatus('error');
                setRunMsg(`Add your ${outcome.needsKey.provider} key in Settings to run this.`);
            } else {
                setRunStatus('error');
                setRunMsg(outcome.error || 'Edit failed.');
            }
        } catch (err) {
            setRunStatus('error');
            setRunMsg(err instanceof Error ? err.message : 'Edit failed.');
        }
    }, [data, nodeId, prompt, links, mode, exportMask]);

    return (
        <div className="muybridge-edit-canvas nodrag" onPointerDown={(e) => e.stopPropagation()}>
            {/* Header: (title) · mode toggle · (Done). Title + Done hidden when embedded in the Lab. */}
            <div className="muybridge-edit-header">
                {!embedded && <span className="muybridge-edit-title">Edit Image</span>}
                <div className="muybridge-edit-modes">
                    <button type="button" className={`muybridge-edit-mode${mode === 'describe' ? ' is-active' : ''}`} onClick={() => setMode('describe')}>Describe</button>
                    <button type="button" className={`muybridge-edit-mode${mode === 'area' ? ' is-active' : ''}`} onClick={() => setMode('area')}>Area Edit</button>
                </div>
                {!embedded && <button type="button" className="muybridge-edit-done" onClick={() => (data.onEditDone as (() => void) | undefined)?.()}>Done</button>}
            </div>

            {/* Stage: image + mask overlay canvas */}
            <div className="muybridge-edit-stage">
                {sourceUrl ? (
                    <div className="muybridge-edit-imgwrap">
                        <img ref={imgRef} src={sourceUrl} alt="" className="muybridge-edit-img" draggable={false} onLoad={handleImgLoad} />
                        <canvas
                            ref={maskRef}
                            className={`muybridge-edit-mask${mode === 'area' ? ' is-paintable' : ''}`}
                            onPointerDown={onPointerDown}
                            onPointerMove={onPointerMove}
                            onPointerUp={onPointerUp}
                            onPointerLeave={onPointerUp}
                        />
                    </div>
                ) : (
                    <div className="muybridge-edit-nosource">Wire an image into this tool first.</div>
                )}
            </div>

            {/* Paint toolbar — Area mode only */}
            {mode === 'area' && (
                <div className="muybridge-edit-tools">
                    <button type="button" className={`muybridge-edit-tool${brushTool === 'brush' ? ' is-active' : ''}`} onClick={() => setBrushTool('brush')}>✎ Brush</button>
                    <button type="button" className={`muybridge-edit-tool${brushTool === 'eraser' ? ' is-active' : ''}`} onClick={() => setBrushTool('eraser')}>⌫ Eraser</button>
                    <label className="muybridge-edit-size">Size
                        <input type="range" min={6} max={120} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} />
                    </label>
                    <button type="button" className="muybridge-edit-clear" onClick={clearMask}>Clear</button>
                </div>
            )}

            {/* Instruction — "@" = the Story Bible list (names resolve at run: run-modifier → mentionReferenceImages) */}
            <textarea
                className="muybridge-edit-prompt nodrag"
                value={prompt}
                onChange={editMention.onChange}
                onKeyDown={editMention.onKeyDown}
                onBlur={editMention.onBlur}
                placeholder={mode === 'area' ? 'Describe what to put in the painted region…' : 'Describe the change to the whole image…'}
                rows={2}
                spellCheck
                onContextMenu={(e) => e.stopPropagation()}
            />
            {editMention.menu}
            {editMention.sends}

            {/* Run */}
            <button
                type="button"
                className={`muybridge-edit-run nodrag${runStatus === 'running' ? ' is-busy' : ''}${runStatus === 'done' ? ' is-done' : ''}`}
                onClick={handleRun}
                disabled={runStatus === 'running' || runStatus === 'done' || !sourceUrl}
            >
                {runStatus === 'done' ? '✓ Added to Bin' : runStatus === 'running' ? 'Generating…' : (mode === 'area' ? '▶ Generate (masked)' : '▶ Generate')}
            </button>
            {runStatus === 'error' && runMsg && <div className="muybridge-edit-error">{runMsg}</div>}
        </div>
    );
}
