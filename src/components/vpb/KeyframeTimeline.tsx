/* ═══════════════════════════════════════════════════════════════
   KeyframeTimeline — Shared filmstrip + guide-frame component
   
   Used by:
   1. Performance Reimagination — guide frames pinned on the source clip (Luma ≤64)
   2. Future: keyframed-generation node upgrade (first/last → N keyframes)
   
   Props:
   - durationSec: source clip duration
   - keyframes: VideoKeyframe[] — current guide frames
   - maxKeyframes: cap (64 for Luma)
   - onChange: emits updated keyframes on every edit
   - onRequestAdd: callback to open Bin picker at a frame index
   
   DIRECTIVE_PERFORMANCE_REIMAGINATION_UI §3.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React, { useCallback, useRef, useState, useMemo } from 'react';
import type { VideoKeyframe } from '@/lib/ai/perf-transfer-router';
import './KeyframeTimeline.css';

// ─── Props ───

export interface KeyframeTimelineProps {
    /** Source clip duration in seconds. */
    durationSec: number;
    /** Frames per second (default 24). */
    fps?: number;
    /** Current guide frames. */
    keyframes: VideoKeyframe[];
    /** Maximum keyframes allowed (default 64). */
    maxKeyframes?: number;
    /** Fired on every keyframe change (add/remove/reposition). */
    onChange: (keyframes: VideoKeyframe[]) => void;
    /** Request to add a keyframe at a given frame index (opens Bin picker). */
    onRequestAdd?: (frameIndex: number) => void;
    /** Controlled playhead position in seconds (synced to the video monitor). */
    playheadSec?: number;
    /** Fired when the user clicks the track — host seeks the video here. */
    onSeek?: (sec: number) => void;
    /** Whether the timeline is read-only. */
    disabled?: boolean;
}

// ─── Component ───

export default function KeyframeTimeline({
    durationSec,
    fps = 24,
    keyframes,
    maxKeyframes = 64,
    onChange,
    onRequestAdd,
    playheadSec,
    onSeek,
    disabled = false,
}: KeyframeTimelineProps) {
    const trackRef = useRef<HTMLDivElement>(null);
    const [dragging, setDragging] = useState<number | null>(null); // index being dragged
    const [playheadPos, setPlayheadPos] = useState(0); // 0–1 normalized (uncontrolled fallback)

    const totalFrames = Math.max(1, Math.round(durationSec * fps));

    // Controlled by the video monitor when playheadSec is supplied; else internal.
    const controlled = playheadSec != null;
    const pos = controlled
        ? Math.min(1, Math.max(0, (playheadSec as number) / Math.max(0.0001, durationSec)))
        : playheadPos;

    // Convert frame index → percentage position
    const frameToPercent = useCallback((frameIndex: number) => {
        return Math.min(100, Math.max(0, (frameIndex / totalFrames) * 100));
    }, [totalFrames]);

    // Convert mouse X position → frame index
    const xToFrame = useCallback((clientX: number): number => {
        if (!trackRef.current) return 0;
        const rect = trackRef.current.getBoundingClientRect();
        const pct = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
        return Math.round(pct * totalFrames);
    }, [totalFrames]);

    // Sorted keyframes for display
    const sorted = useMemo(
        () => [...keyframes].sort((a, b) => a.frameIndex - b.frameIndex),
        [keyframes],
    );

    // ── Handlers ──

    const handleTrackClick = useCallback((e: React.MouseEvent) => {
        if (disabled || dragging !== null) return;
        const frame = xToFrame(e.clientX);
        if (onSeek) onSeek(frame / fps);   // host seeks the video; playhead follows it
        else setPlayheadPos(frame / totalFrames);
    }, [disabled, dragging, xToFrame, totalFrames, onSeek, fps]);

    const handleAddClick = useCallback(() => {
        if (disabled || keyframes.length >= maxKeyframes) return;
        const frameIndex = Math.round(pos * totalFrames);
        onRequestAdd?.(frameIndex);
    }, [disabled, keyframes.length, maxKeyframes, pos, totalFrames, onRequestAdd]);

    const handleRemove = useCallback((index: number) => {
        if (disabled) return;
        const next = keyframes.filter((_, i) => i !== index);
        onChange(next);
    }, [disabled, keyframes, onChange]);

    // ── Drag to reposition ──

    const handleDragStart = useCallback((index: number) => {
        if (disabled) return;
        setDragging(index);

        const onMove = (e: MouseEvent) => {
            const frame = xToFrame(e.clientX);
            // Check for duplicate frame index
            const hasDuplicate = keyframes.some((k, i) => i !== index && k.frameIndex === frame);
            if (hasDuplicate) return;
            const updated = keyframes.map((k, i) =>
                i === index ? { ...k, frameIndex: frame } : k,
            );
            onChange(updated);
        };

        const onUp = () => {
            setDragging(null);
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
        };

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
    }, [disabled, keyframes, onChange, xToFrame]);

    // ── Drop from external (Bin) ──

    const handleDrop = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        if (disabled || keyframes.length >= maxKeyframes) return;
        const frame = xToFrame(e.clientX);

        // Check for data in the drag event
        const imageUrl = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
        if (!imageUrl) return;

        // Check for duplicate frame
        if (keyframes.some(k => k.frameIndex === frame)) return;

        const newKf: VideoKeyframe = { frameIndex: frame, imageUrl };
        onChange([...keyframes, newKf]);
    }, [disabled, keyframes, maxKeyframes, onChange, xToFrame]);

    const handleDragOver = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
    }, []);

    // ── Render ──

    const formatTime = (frame: number) => {
        const sec = frame / fps;
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        const f = frame % fps;
        return `${m}:${String(s).padStart(2, '0')}.${String(f).padStart(2, '0')}`;
    };

    return (
        <div className={`kf-timeline ${disabled ? 'kf-timeline--disabled' : ''}`}>
            {/* Header */}
            <div className="kf-timeline__header">
                <span className="kf-timeline__label">Guide Frames</span>
                <span className="kf-timeline__count">
                    {keyframes.length}/{maxKeyframes}
                </span>
                <button
                    className="kf-timeline__add-btn"
                    onClick={handleAddClick}
                    disabled={disabled || keyframes.length >= maxKeyframes}
                    title="Add guide frame at playhead"
                >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                    Add
                </button>
            </div>

            {/* Filmstrip Track */}
            <div
                ref={trackRef}
                className="kf-timeline__track"
                onClick={handleTrackClick}
                onDrop={handleDrop}
                onDragOver={handleDragOver}
            >
                {/* Time markers */}
                <div className="kf-timeline__markers">
                    {Array.from({ length: Math.min(11, Math.ceil(durationSec) + 1) }).map((_, i) => {
                        const sec = i * Math.max(1, Math.floor(durationSec / 10));
                        if (sec > durationSec) return null;
                        const pct = (sec / durationSec) * 100;
                        return (
                            <span
                                key={i}
                                className="kf-timeline__marker"
                                style={{ left: `${pct}%` }}
                            >
                                {sec}s
                            </span>
                        );
                    })}
                </div>

                {/* Playhead — synced to the video monitor */}
                <div
                    className="kf-timeline__playhead"
                    style={{ left: `${pos * 100}%` }}
                />

                {/* Keyframe pins */}
                {sorted.map((kf, _idx) => {
                    const realIdx = keyframes.indexOf(kf);
                    const pct = frameToPercent(kf.frameIndex);
                    const isDragging = dragging === realIdx;
                    return (
                        <div
                            key={`${kf.frameIndex}-${realIdx}`}
                            className={`kf-timeline__pin ${isDragging ? 'kf-timeline__pin--dragging' : ''}`}
                            style={{ left: `${pct}%` }}
                            onMouseDown={() => handleDragStart(realIdx)}
                            title={`Frame ${kf.frameIndex} (${formatTime(kf.frameIndex)})`}
                        >
                            {/* Thumbnail */}
                            {(kf.imageUrl || kf.imageData) ? (
                                <img
                                    className="kf-timeline__pin-thumb"
                                    src={kf.imageUrl || `data:${kf.mediaType || 'image/jpeg'};base64,${kf.imageData}`}
                                    alt={`KF ${kf.frameIndex}`}
                                    draggable={false}
                                />
                            ) : (
                                <div className="kf-timeline__pin-empty" />
                            )}
                            {/* Remove button */}
                            {!disabled && (
                                <button
                                    className="kf-timeline__pin-remove"
                                    onClick={(e) => { e.stopPropagation(); handleRemove(realIdx); }}
                                    title="Remove keyframe"
                                >
                                    ×
                                </button>
                            )}
                        </div>
                    );
                })}
            </div>

            {/* Duration info */}
            <div className="kf-timeline__footer">
                <span className="kf-timeline__duration">
                    {durationSec.toFixed(1)}s · {totalFrames} frames · {fps}fps
                </span>
                {durationSec > 30 && (
                    <span className="kf-timeline__warning">⚠ Source exceeds 30s limit</span>
                )}
            </div>
        </div>
    );
}
