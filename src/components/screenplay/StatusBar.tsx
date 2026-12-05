'use client';

/* ═══════════════════════════════════════════════════════════════
   StatusBar — Read-only feedback layer at bottom of editor.
   
   Displays: page count, current scene, keyboard hints,
   save status, word count, zoom level.
   STEP 2b: also Coverage's bottom bar (inside ScriptBottomBar) — Coverage fills the slots
   (counter / sceneSlot / center) with its scene picker and tools; Write leaves them empty.
   
   Rule: Never add hooks or store connections here.
   ═══════════════════════════════════════════════════════════════ */

import React from 'react';
import type { ScreenplayElement } from '@/lib/screenplay-model';
import { ELEMENT_LABELS, NEXT_ELEMENT } from '@/lib/screenplay-model';

export type StatusBarAction =
    | { type: 'jump-to-scene' }
    | { type: 'change-zoom' }
    | { type: 'view-history' };

export interface StatusBarProps {
    pageCount: number;
    currentScene: string;
    /** STEP 2b: the "N of M" words. Left out = Write's page count. */
    counter?: string;
    /** STEP 2b: shown in place of the scene name (Coverage: its scene picker). */
    sceneSlot?: React.ReactNode;
    /** STEP 2b: shown in place of the Tab / Enter hints (Coverage: its tools). */
    center?: React.ReactNode;
    currentElement?: ScreenplayElement;
    defaultElement?: ScreenplayElement;
    isDirty: boolean;
    lastSavedLabel: string | null;
    /** Left out = not shown (Coverage). */
    totalWords?: number;
    /** Left out = no zoom shown (Coverage: the app header's zoom, owner 2026-12-04). */
    zoom?: number;
    /** v1.11: zoom lives here (moved down from the top bar). */
    onZoomIn?: () => void;
    onZoomOut?: () => void;
    onZoomReset?: () => void;
    isLight: boolean;
    /** Future-proof action hook — not yet wired */
    onAction?: (action: StatusBarAction) => void;
}

export default function StatusBar({
    pageCount,
    currentScene,
    counter,
    sceneSlot,
    center,
    currentElement,
    defaultElement,
    isDirty,
    lastSavedLabel,
    totalWords,
    zoom,
    onZoomIn,
    onZoomOut,
    onZoomReset,
    isLight,
}: StatusBarProps) {
    return (
        <div className={`spe-statusbar ${isLight ? 'spe-statusbar--light' : ''}`}>
            <div className="spe-statusbar-left">
                <span className="spe-statusbar-item">{counter ?? `${pageCount} of ${Math.max(pageCount, 1)}`}</span>
                {sceneSlot ?? <span className="spe-statusbar-item">{currentScene}</span>}
            </div>
            <div className="spe-statusbar-center">
                {center ?? (currentElement && (
                    <>
                        <span className="spe-statusbar-item"><kbd>Tab</kbd> {ELEMENT_LABELS[currentElement]}</span>
                        <span className="spe-statusbar-item"><kbd>Enter</kbd> {ELEMENT_LABELS[NEXT_ELEMENT[currentElement] || defaultElement || 'action']}</span>
                    </>
                ))}
            </div>
            <div className="spe-statusbar-right">
                {lastSavedLabel && (
                    <span className="spe-statusbar-item spe-statusbar-saved">
                        {isDirty ? '● Unsaved' : `Saved ${lastSavedLabel}`}
                    </span>
                )}
                {totalWords !== undefined && <span className="spe-statusbar-item">{totalWords} words</span>}
                {onZoomIn && onZoomOut ? (
                    <span className="spe-statusbar-zoom">
                        <button type="button" onClick={onZoomOut} title="Zoom out (Ctrl −)" aria-label="Zoom out">−</button>
                        <button type="button" className="spe-statusbar-zoom-label" onClick={onZoomReset} title="Reset zoom">{zoom}%</button>
                        <button type="button" onClick={onZoomIn} title="Zoom in (Ctrl +)" aria-label="Zoom in">+</button>
                    </span>
                ) : zoom !== undefined && (
                    <span className="spe-statusbar-item">{zoom}%</span>
                )}
            </div>
        </div>
    );
}
