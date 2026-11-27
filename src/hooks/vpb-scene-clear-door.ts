/**
 * Door registry for "clear a scene's images" — used by the AD tool and the SceneHeader button.
 * Both call the SAME function; the door just exposes it to headless callers.
 * 
 * ARCHITECTURE: The UI (SceneHeader/VisualPromptBuilder) registers a function that already
 * includes askConfirm. The door is just a pass-through — it doesn't import React/askConfirm.
 * This keeps the door file React-free for the AD MCP server.
 */

import type { ShotImageState } from '@/lib/imageTypes';

export type SceneImageClearResult =
  | { ok: true; cleared: number; shotIds: string[] }
  | { ok: false; message: string };

/**
 * The registered clearer function — takes a sceneId and returns the result.
 * The function ALREADY includes askConfirm (wrapped by the UI before registering).
 */
export type SceneImageClearer = (sceneId: string) => Promise<SceneImageClearResult>;

let _registeredClearer: SceneImageClearer | null = null;

/**
 * Register the scene image clearer function. Called by the mounted storyboard/VPB.
 * Only one clearer can be registered at a time. Pass null to unregister.
 */
export function registerSceneImageClearer(clearer: SceneImageClearer | null) {
    _registeredClearer = clearer;
}

/**
 * Get the registered scene image clearer. Returns null if no storyboard is mounted.
 * AD tools should call this and refuse loudly if null.
 */
export function getSceneImageClearer(): SceneImageClearer | null {
    return _registeredClearer;
}

/**
 * Internal helper: snapshot the state of shots that will be cleared.
 * This is what Ctrl+Z restores.
 */
export interface ClearedShotSnapshot {
    shotRowId: string;
    image: ShotImageState['image'];
    imageHistory: ShotImageState['imageHistory'];
    activeVersion: ShotImageState['activeVersion'];
    status: ShotImageState['status'];
}

/**
 * Build a snapshot of shots before clearing. Called by the clearer before wiping state.
 */
export function snapshotShotsForUndo(
    shotStates: ShotImageState[],
    shotIdsToClear: string[]
): ClearedShotSnapshot[] {
    const idSet = new Set(shotIdsToClear);
    return shotStates
        .filter(s => s.shotRowId && idSet.has(s.shotRowId))
        .map(s => ({
            shotRowId: s.shotRowId!,
            image: s.image,
            imageHistory: s.imageHistory,
            activeVersion: s.activeVersion,
            status: s.status,
        }));
}

/**
 * Create the AD door for clearing a scene's images.
 * The storyboard calls this once on mount with a function that ALREADY includes
 * askConfirm (wrapped by the UI). The AD tool calls the returned function when
 * the user asks to clear a scene.
 * 
 * @param clearWithAsk - A function that takes sceneId and handles askConfirm + clearing
 */
export function createSceneImageClearerDoor(
    clearWithAsk: (sceneId: string) => Promise<SceneImageClearResult>
): SceneImageClearer {
    return clearWithAsk;
}
