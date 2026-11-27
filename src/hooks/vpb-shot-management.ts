/* ─── Story Town — VPB Shot Management ─── */
/* Pure shot insert/remove/reorder functions — stateless helpers */

import type { ShotImageState, ShotImageStatus, ShotVideoState } from '@/lib/imageTypes';
import type { ShotFraming, ShotAngle } from '@/lib/imageTypes';
import type React from 'react';

/**
 * Insert a new idle shot state at the given index, re-indexing all shots.
 */
export function insertShotState(
    atIndex: number,
    setShotStates: React.Dispatch<React.SetStateAction<ShotImageState[]>>,
    setVideoStates: React.Dispatch<React.SetStateAction<ShotVideoState[]>>,
): void {
    const newShotState: ShotImageState = {
        shotIndex: atIndex,
        status: 'idle' as ShotImageStatus,
        image: null,
        error: null,
        imageHistory: [],
        activeVersion: -1,
        framing: 3 as ShotFraming,
        angle: 2 as ShotAngle,
    };

    setShotStates((prev) => {
        const next = [...prev];
        next.splice(atIndex, 0, newShotState);
        return next.map((s, i) => ({ ...s, shotIndex: i }));
    });

    setVideoStates((prev) => {
        const next = [...prev];
        next.splice(atIndex, 0, {
            shotIndex: atIndex,
            status: 'idle',
            videoUrl: null,
            error: null,
            durationSeconds: 0,
        });
        return next.map((v, i) => ({ ...v, shotIndex: i }));
    });
}

/**
 * Remove a shot state at the given index, re-indexing all remaining shots.
 */
export function removeShotState(
    atIndex: number,
    setShotStates: React.Dispatch<React.SetStateAction<ShotImageState[]>>,
    setVideoStates: React.Dispatch<React.SetStateAction<ShotVideoState[]>>,
): void {
    setShotStates((prev) => {
        const next = [...prev];
        next.splice(atIndex, 1);
        return next.map((s, i) => ({ ...s, shotIndex: i }));
    });

    setVideoStates((prev) => {
        const next = [...prev];
        next.splice(atIndex, 1);
        return next.map((v, i) => ({ ...v, shotIndex: i }));
    });
}

/**
 * Reorder a shot from one index to another, re-indexing all shots.
 */
export function reorderShotState(
    fromIndex: number,
    toIndex: number,
    setShotStates: React.Dispatch<React.SetStateAction<ShotImageState[]>>,
    setVideoStates: React.Dispatch<React.SetStateAction<ShotVideoState[]>>,
): void {
    if (fromIndex === toIndex) return;

    setShotStates((prev) => {
        const next = [...prev];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(toIndex, 0, moved);
        return next.map((s, i) => ({ ...s, shotIndex: i }));
    });

    setVideoStates((prev) => {
        const next = [...prev];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(toIndex, 0, moved);
        return next.map((v, i) => ({ ...v, shotIndex: i }));
    });
}
