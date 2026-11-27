'use client';

import React, { useMemo, useCallback, useRef, useState } from 'react';
import type { FinishClipData } from '@/lib/finish/sequence-engine';

interface FinishClipProps {
    clip: FinishClipData;
    clipIndex: number;
    isSelected: boolean;
    isPlaying: boolean;
    isDragOver: boolean;
    onClick: (shotId: string) => void;
    onDragStart: (clipIndex: number) => void;
    onDragOver: (clipIndex: number) => void;
    onDragEnd: () => void;
    onDrop: (clipIndex: number) => void;
    onTrimChange: (shotId: string, trimIn: number, trimOut: number) => void;
}

export function FinishClip({
    clip,
    clipIndex,
    isSelected,
    isPlaying,
    isDragOver,
    onClick,
    onDragStart,
    onDragOver,
    onDragEnd,
    onDrop,
    onTrimChange,
}: FinishClipProps) {
    const clipRef = useRef<HTMLDivElement>(null);
    const [isTrimming, setIsTrimming] = useState<'in' | 'out' | null>(null);

    const className = useMemo(() => {
        const base = 'finish-clip';
        const mods: string[] = [];
        if (isSelected) mods.push('finish-clip--selected');
        if (isPlaying) mods.push('finish-clip--playing');
        if (isDragOver) mods.push('finish-clip--drag-over');
        if (isTrimming) mods.push('finish-clip--trimming');
        return [base, ...mods].join(' ');
    }, [isSelected, isPlaying, isDragOver, isTrimming]);

    /* ─── Drag Handlers ─── */

    const handleDragStart = useCallback(
        (e: React.DragEvent) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', String(clipIndex));
            // Make the drag image the clip card itself
            if (clipRef.current) {
                e.dataTransfer.setDragImage(clipRef.current, 60, 40);
            }
            onDragStart(clipIndex);
        },
        [clipIndex, onDragStart],
    );

    const handleDragOver = useCallback(
        (e: React.DragEvent) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            onDragOver(clipIndex);
        },
        [clipIndex, onDragOver],
    );

    const handleDrop = useCallback(
        (e: React.DragEvent) => {
            e.preventDefault();
            onDrop(clipIndex);
        },
        [clipIndex, onDrop],
    );

    /* ─── Trim Handle Drag ─── */

    const handleTrimStart = useCallback(
        (e: React.PointerEvent, side: 'in' | 'out') => {
            e.stopPropagation();
            e.preventDefault();
            setIsTrimming(side);

            const startX = e.clientX;
            const startTrimIn = clip.trimIn;
            const startTrimOut = clip.trimOut;
            // Rough mapping: 2px = 0.1s
            const PIXELS_PER_SECOND = 20;
            const MIN_DURATION = 0.3; // minimum clip duration

            const onMove = (me: PointerEvent) => {
                const dx = me.clientX - startX;
                const dtSec = dx / PIXELS_PER_SECOND;

                if (side === 'in') {
                    const newTrimIn = Math.max(0, Math.min(startTrimIn + dtSec, startTrimOut - MIN_DURATION));
                    onTrimChange(clip.shotId, newTrimIn, startTrimOut);
                } else {
                    // For trimOut, we need the full clip duration as upper bound
                    // Use trimOut + remaining duration as approximation
                    const maxOut = startTrimOut + 10; // generous upper bound
                    const newTrimOut = Math.max(startTrimIn + MIN_DURATION, Math.min(startTrimOut + dtSec, maxOut));
                    onTrimChange(clip.shotId, startTrimIn, newTrimOut);
                }
            };

            const onUp = () => {
                setIsTrimming(null);
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
            };

            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
        },
        [clip.shotId, clip.trimIn, clip.trimOut, onTrimChange],
    );

    return (
        <div
            ref={clipRef}
            className={className}
            onClick={() => onClick(clip.shotId)}
            draggable
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDragEnd={onDragEnd}
            onDrop={handleDrop}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onClick(clip.shotId);
                }
            }}
            title={`${clip.sceneHeading} — ${clip.action}`}
        >
            {/* Trim Handle — Left (trimIn) */}
            <div
                className="finish-clip__trim-handle finish-clip__trim-handle--in"
                onPointerDown={(e) => handleTrimStart(e, 'in')}
                title="Trim In"
            >
                <div className="finish-clip__trim-handle-bar" />
            </div>

            {/* Trim Handle — Right (trimOut) */}
            <div
                className="finish-clip__trim-handle finish-clip__trim-handle--out"
                onPointerDown={(e) => handleTrimStart(e, 'out')}
                title="Trim Out"
            >
                <div className="finish-clip__trim-handle-bar" />
            </div>

            {/* Drop indicator */}
            {isDragOver && <div className="finish-clip__drop-indicator" />}

            {/* Thumbnail */}
            <div className="finish-clip__thumbnail">
                {clip.thumbnailSrc ? (
                    <img
                        src={clip.thumbnailSrc}
                        alt={clip.beatLabel || 'Shot'}
                        draggable={false}
                    />
                ) : clip.videoSrc ? (
                    <video
                        src={clip.videoSrc}
                        muted
                        playsInline
                        preload="metadata"
                        style={{ pointerEvents: 'none' }}
                    />
                ) : (
                    <div className="finish-clip__thumbnail-placeholder">
                        🎬
                    </div>
                )}
                {isPlaying && <div className="finish-clip__playing-indicator" />}
            </div>

            {/* Body */}
            <div className="finish-clip__body">
                {clip.beatLabel && (
                    <div className="finish-clip__beat">{clip.beatLabel}</div>
                )}
                <div className="finish-clip__duration">
                    {clip.effectiveDuration.toFixed(1)}s
                </div>
                
                {/* Mini audio indicators */}
                <div className="finish-clip__audio-indicators">
                    <div className="finish-clip__audio-bar finish-clip__audio-bar--dialogue">
                        <div
                            className="finish-clip__audio-bar-fill"
                            style={{ width: `${clip.dialogueGain * 100}%` }}
                        />
                    </div>
                    <div className="finish-clip__audio-bar finish-clip__audio-bar--ambient">
                        <div
                            className="finish-clip__audio-bar-fill"
                            style={{ width: `${clip.ambientGain * 100}%` }}
                        />
                    </div>
                    <div className="finish-clip__audio-bar finish-clip__audio-bar--music">
                        <div
                            className="finish-clip__audio-bar-fill"
                            style={{ width: `${clip.musicGain * 100}%` }}
                        />
                    </div>
                </div>
            </div>
        </div>
    );
}
