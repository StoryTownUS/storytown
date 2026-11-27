'use client';

/* ═══════════════════════════════════════════════════════════════
   Shot Compare Overlay — A/B Wipe Comparison
   ═══════════════════════════════════════════════════════════════
   Side-by-side comparison of two shot versions using a
   draggable slider. Opens in a modal overlay from the version
   picker. Supports:
     - Click-drag wipe slider
     - Version label A/B
     - Keyboard: ← / → to nudge, Escape to close
   ═══════════════════════════════════════════════════════════════ */

import React, { useState, useRef, useCallback, useEffect } from 'react';

interface ShotCompareOverlayProps {
    /** Left image (typically the older version) */
    imageA: { url: string; label: string };
    /** Right image (typically the current/newer version) */
    imageB: { url: string; label: string };
    /** Called when closing the overlay */
    onClose: () => void;
    /** Shot number for header */
    shotNumber: number;
}

export function ShotCompareOverlay({ imageA, imageB, onClose, shotNumber }: ShotCompareOverlayProps) {
    const [splitPosition, setSplitPosition] = useState(50); // 0-100%
    const containerRef = useRef<HTMLDivElement>(null);
    const isDragging = useRef(false);

    // Handle mouse/touch drag
    const updatePosition = useCallback((clientX: number) => {
        if (!containerRef.current) return;
        const rect = containerRef.current.getBoundingClientRect();
        const x = clientX - rect.left;
        const pct = Math.max(2, Math.min(98, (x / rect.width) * 100));
        setSplitPosition(pct);
    }, []);

    const handleMouseDown = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        isDragging.current = true;
        updatePosition(e.clientX);
    }, [updatePosition]);

    useEffect(() => {
        const handleMouseMove = (e: MouseEvent) => {
            if (isDragging.current) updatePosition(e.clientX);
        };
        const handleMouseUp = () => { isDragging.current = false; };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'ArrowLeft') setSplitPosition(p => Math.max(2, p - 2));
            if (e.key === 'ArrowRight') setSplitPosition(p => Math.min(98, p + 2));
        };

        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [onClose, updatePosition]);

    return (
        <div className="shot-compare-backdrop" onClick={onClose}>
            <div className="shot-compare-modal" onClick={e => e.stopPropagation()}>
                {/* Header */}
                <div className="shot-compare-header">
                    <span className="shot-compare-title">
                        Shot {shotNumber} — Compare Versions
                    </span>
                    <button className="shot-compare-close" onClick={onClose} title="Close (Escape)">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                            <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                    </button>
                </div>

                {/* Wipe Container */}
                <div
                    ref={containerRef}
                    className="shot-compare-viewport"
                    onMouseDown={handleMouseDown}
                    style={{ cursor: isDragging.current ? 'grabbing' : 'col-resize' }}
                >
                    {/* Image B (full, underneath) */}
                    <img
                        src={imageB.url}
                        alt={imageB.label}
                        className="shot-compare-img shot-compare-img--full"
                        draggable={false}
                    />

                    {/* Image A (clipped, on top) */}
                    <div
                        className="shot-compare-clip"
                        style={{ width: `${splitPosition}%` }}
                    >
                        <img
                            src={imageA.url}
                            alt={imageA.label}
                            className="shot-compare-img"
                            draggable={false}
                        />
                    </div>

                    {/* Slider handle */}
                    <div
                        className="shot-compare-slider"
                        style={{ left: `${splitPosition}%` }}
                    >
                        <div className="shot-compare-slider-line" />
                        <div className="shot-compare-slider-handle">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
                                <polyline points="15 18 9 12 15 6" />
                            </svg>
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
                                <polyline points="9 18 15 12 9 6" />
                            </svg>
                        </div>
                    </div>

                    {/* Version labels */}
                    <span className="shot-compare-label shot-compare-label--a">{imageA.label}</span>
                    <span className="shot-compare-label shot-compare-label--b">{imageB.label}</span>
                </div>

                {/* Footer hint */}
                <div className="shot-compare-footer">
                    Drag slider or use ← → arrow keys to compare
                </div>
            </div>
        </div>
    );
}
