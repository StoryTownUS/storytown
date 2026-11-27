/* ═══════════════════════════════════════════════════════════════
   Hook: useZoom — Zoom state management for the Screenplay Editor

   Encapsulates zoom level, min/max clamping, and step controls.
   ═══════════════════════════════════════════════════════════════ */

import { useState, useCallback } from 'react';

const MIN_ZOOM = 60;
const MAX_ZOOM = 160;
const ZOOM_STEP = 10;

export interface UseZoomReturn {
    zoom: number;
    setZoom: React.Dispatch<React.SetStateAction<number>>;
    zoomIn: () => void;
    zoomOut: () => void;
    zoomReset: () => void;
    MIN_ZOOM: number;
    MAX_ZOOM: number;
    ZOOM_STEP: number;
}

export function useZoom(initialZoom = 100): UseZoomReturn {
    const [zoom, setZoom] = useState(initialZoom);

    const zoomIn = useCallback(() => setZoom(z => Math.min(z + ZOOM_STEP, MAX_ZOOM)), []);
    const zoomOut = useCallback(() => setZoom(z => Math.max(z - ZOOM_STEP, MIN_ZOOM)), []);
    const zoomReset = useCallback(() => setZoom(100), []);

    return {
        zoom,
        setZoom,
        zoomIn,
        zoomOut,
        zoomReset,
        MIN_ZOOM,
        MAX_ZOOM,
        ZOOM_STEP,
    };
}
