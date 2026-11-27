/**
 * Shot delete undo door — snapshot a deleted shot so Ctrl+Z restores it.
 * 
 * Owner rule (2026-10-26): deleting a shot by hand gets one Ctrl+Z.
 * - Snapshot the full ShotRow (id, sceneId, order, all fields) + shot image state.
 * - Push onto the storyboard undo stack.
 * - Ctrl+Z calls restoreDeletedShot to put it back.
 * 
 * One door: the same undo stack handles both Clear and Delete steps.
 */

import type { ShotRow } from '@/lib/schema';
import type { ShotImageState } from '@/lib/imageTypes';

/** Snapshot of a deleted shot — everything needed to restore it. */
export interface DeletedShotSnapshot {
    /** The full ShotRow (we own the id, sceneId, order, all narrative/camera fields). */
    shotRow: ShotRow;
    /** The shot's image state from vpb.shotStatesRef (image, history, activeVersion, status). */
    imageState: ShotImageState | null;
    /** When this snapshot was taken (for debugging). */
    timestamp: number;
}

/**
 * Snapshot a shot before deletion — captures the ShotRow and its image state.
 * @param shotRow The shot row about to be deleted
 * @param imageState The current image state for this shot (from vpb.shotStatesRef)
 * @returns A snapshot ready for the undo stack
 */
export function snapshotDeletedShot(shotRow: ShotRow, imageState: ShotImageState | null): DeletedShotSnapshot {
    return {
        shotRow: structuredClone(shotRow), // deep copy — arrays like characterIds are cloned, not shared
        imageState: imageState ? structuredClone(imageState) : null,
        timestamp: Date.now(),
    };
}

/**
 * Restore a deleted shot — puts the ShotRow back, then hands its picture state to `queuePicture`.
 * TRAP: the shot's picture state can NOT be written straight away — the row is not in the picture
 * list until the screen refreshes, and that refresh would create a fresh EMPTY state and wipe it.
 * So the hook queues it by shotRowId and the refresh picks it up (use-vpb-generation init effect).
 * @returns true if the row was put back, false if a shot with that id already exists
 */
export function restoreDeletedShot(
    snapshot: DeletedShotSnapshot,
    projectStore: { restoreShotRow: (shot: ShotRow) => void; shotRowExists: (id: string) => boolean },
    queuePicture: (shotRowId: string, state: ShotImageState) => void,
): boolean {
    const { shotRow, imageState } = snapshot;
    if (projectStore.shotRowExists(shotRow.id)) {
        console.warn('[shot-delete-door] restore refused — shot id already exists', shotRow.id);
        return false;
    }
    if (imageState) queuePicture(shotRow.id, structuredClone(imageState)); // queue FIRST so the refresh finds it
    projectStore.restoreShotRow(structuredClone(shotRow));
    return true;
}
