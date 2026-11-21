/* ═══════════════════════════════════════════════════════════════
   BlockingTimeline.tsx — Camera keyframe timeline for 3D blocking.

   Adapted from the shared KeyframeTimeline pattern, but specialized
   for camera keyframes (diamond markers instead of image thumbnails,
   shows time + focal length info on each pin).

   WO-004 §2.3: "scrub the timeline and see the camera move smoothly."
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React, { useCallback, useRef, useState, useMemo } from 'react';
import type { CameraKeyframe } from './types';

interface BlockingTimelineProps {
    durationSec: number;
    fps: number;
    keyframes: CameraKeyframe[];
    playheadSec: number;
    isPlaying: boolean;
    onChange: (keyframes: CameraKeyframe[]) => void;
    onSeek: (sec: number) => void;
    onTogglePlay: () => void;
    onSetKeyframe: () => void;
}

export default function BlockingTimeline({
    durationSec,
    fps,
    keyframes,
    playheadSec,
    isPlaying,
    onChange,
    onSeek,
    onTogglePlay,
    onSetKeyframe,
}: BlockingTimelineProps) {
    const trackRef = useRef<HTMLDivElement>(null);
    const [dragging, setDragging] = useState<number | null>(null);

    const sorted = useMemo(
        () => [...keyframes].sort((a, b) => a.time - b.time),
        [keyframes],
    );

    const timeToPercent = useCallback(
        (t: number) => Math.min(100, Math.max(0, (t / Math.max(0.001, durationSec)) * 100)),
        [durationSec],
    );

    const xToTime = useCallback(
        (clientX: number): number => {
            if (!trackRef.current) return 0;
            const rect = trackRef.current.getBoundingClientRect();
            const pct = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
            return pct * durationSec;
        },
        [durationSec],
    );

    const handleTrackClick = useCallback(
        (e: React.MouseEvent) => {
            if (dragging !== null) return;
            onSeek(xToTime(e.clientX));
        },
        [dragging, onSeek, xToTime],
    );

    const handleRemove = useCallback(
        (idx: number) => {
            if (keyframes.length <= 1) return; // keep at least 1
            onChange(keyframes.filter((_, i) => i !== idx));
        },
        [keyframes, onChange],
    );

    const handleDragStart = useCallback(
        (index: number) => {
            setDragging(index);
            const onMove = (e: MouseEvent) => {
                const t = xToTime(e.clientX);
                const updated = keyframes.map((kf, i) =>
                    i === index ? { ...kf, time: Math.max(0, Math.min(durationSec, t)) } : kf,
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
        },
        [keyframes, onChange, xToTime, durationSec],
    );

    const formatTime = (sec: number) => {
        const m = Math.floor(sec / 60);
        const s = sec % 60;
        return `${m}:${s.toFixed(1).padStart(4, '0')}`;
    };

    const playheadPct = timeToPercent(playheadSec);

    return (
        <div className="bt-timeline">
            {/* Header */}
            <div className="bt-timeline__header">
                <button
                    className="bt-timeline__play-btn"
                    onClick={onTogglePlay}
                    title={isPlaying ? 'Pause' : 'Play'}
                >
                    {isPlaying ? (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                            <rect x="6" y="4" width="4" height="16" rx="1" />
                            <rect x="14" y="4" width="4" height="16" rx="1" />
                        </svg>
                    ) : (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                            <polygon points="5,3 19,12 5,21" />
                        </svg>
                    )}
                </button>
                <span className="bt-timeline__time">{formatTime(playheadSec)}</span>
                <button
                    className="bt-timeline__set-kf-btn"
                    onClick={onSetKeyframe}
                    title="Set camera keyframe at playhead"
                >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                        <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                    </svg>
                    Set Key
                </button>
                <span className="bt-timeline__count">{keyframes.length} keyframes</span>
            </div>

            {/* Track */}
            <div
                ref={trackRef}
                className="bt-timeline__track"
                onClick={handleTrackClick}
            >
                {/* Time markers */}
                <div className="bt-timeline__markers">
                    {Array.from({ length: Math.min(11, Math.ceil(durationSec) + 1) }).map((_, i) => {
                        const sec = i * Math.max(1, Math.floor(durationSec / 10));
                        if (sec > durationSec) return null;
                        return (
                            <span
                                key={i}
                                className="bt-timeline__marker"
                                style={{ left: `${timeToPercent(sec)}%` }}
                            >
                                {sec}s
                            </span>
                        );
                    })}
                </div>

                {/* Playhead */}
                <div
                    className="bt-timeline__playhead"
                    style={{ left: `${playheadPct}%` }}
                />

                {/* Keyframe pins — diamonds */}
                {sorted.map((kf, _idx) => {
                    const realIdx = keyframes.indexOf(kf);
                    const pct = timeToPercent(kf.time);
                    return (
                        <div
                            key={`kf-${realIdx}`}
                            className={`bt-timeline__pin ${dragging === realIdx ? 'bt-timeline__pin--dragging' : ''}`}
                            style={{ left: `${pct}%` }}
                            onMouseDown={() => handleDragStart(realIdx)}
                            title={`${formatTime(kf.time)} · ${kf.focalLength}mm`}
                        >
                            <div className="bt-timeline__pin-diamond" />
                            {keyframes.length > 1 && (
                                <button
                                    className="bt-timeline__pin-remove"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        handleRemove(realIdx);
                                    }}
                                    title="Remove keyframe"
                                >
                                    ×
                                </button>
                            )}
                        </div>
                    );
                })}
            </div>

            {/* Footer */}
            <div className="bt-timeline__footer">
                <span>{durationSec.toFixed(1)}s · {fps}fps</span>
            </div>
        </div>
    );
}
