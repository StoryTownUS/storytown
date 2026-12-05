/* ═══════════════════════════════════════════════════════════════
   Shot Labeling — Scene/Shot/Take Hierarchy
   
   Production-standard naming:
     Scene (number) → Shot (letter) → Take (number)
   
   Examples:
     1A        = Scene 1, Shot A
     2C        = Scene 2, Shot C
     2C T3     = Scene 2, Shot C, Take 3
   
   Data sources:
     Scene number  = Scene.order + 1  (via ShotRow.sceneId FK)
     Shot letter   = ShotRow.order → A, B, C, D...
     Take number   = activeImageVersion index + 1
   ═══════════════════════════════════════════════════════════════ */

import type { Scene, ShotRow } from './schema';
import { getActiveImageVersionIdx, getImageVersionCount } from './shot-display';
import { sceneShotLetters } from './shot-letters';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * Convert a 0-based index to a letter sequence: 0→A, 25→Z, 26→AA, 27→AB...
 */
function indexToLetter(index: number): string {
    if (index < 0) return '?';
    if (index < 26) return LETTERS[index];
    // Beyond Z: AA, AB, AC...
    return LETTERS[Math.floor(index / 26) - 1] + LETTERS[index % 26];
}

/**
 * Format a shot label from scene number + shot position.
 * 
 * @param sceneNumber - 1-based scene number
 * @param shotOrderInScene - 0-based position within the scene
 * @param take - optional take number (1-based). Omitted if 1 or undefined.
 * @returns "1A", "2C", "2C T3"
 */
export function formatShotLabel(
    sceneNumber: number,
    shotOrderInScene: number | string,
    take?: number,
): string {
    // shot-box-tie Part 3: a STORED letter (string) wins; a number = the old place-based letter
    const letter = typeof shotOrderInScene === 'string' ? shotOrderInScene : indexToLetter(shotOrderInScene);
    const base = `${sceneNumber}${letter}`;
    if (take && take > 1) return `${base} T${take}`;
    return base;
}

/**
 * Build a label map for all shots in a project.
 * 
 * @param shotRows - all ShotRows in the project
 * @param scenes - all Scenes in the project
 * @returns Map<shotRowId, label> e.g. { "sr-001": "1A", "sr-002": "1B", "sr-005": "2A" }
 */
export function buildShotLabelMap(
    shotRows: ShotRow[],
    scenes: Scene[],
): Map<string, string> {
    const labelMap = new Map<string, string>();

    // Build scene order lookup: sceneId → 1-based scene number
    const sceneNumberMap = new Map<string, number>();
    const sortedScenes = [...scenes].sort((a, b) => a.order - b.order);
    for (let i = 0; i < sortedScenes.length; i++) {
        sceneNumberMap.set(sortedScenes[i].id, i + 1);
    }

    // Group shots by scene, sorted by order within each scene
    const shotsByScene = new Map<string, ShotRow[]>();
    for (const row of shotRows) {
        const group = shotsByScene.get(row.sceneId) ?? [];
        group.push(row);
        shotsByScene.set(row.sceneId, group);
    }

    // Sort each group by order and assign labels
    for (const [sceneId, rows] of shotsByScene) {
        const sceneNumber = sceneNumberMap.get(sceneId) ?? 0;
        const letters = sceneShotLetters(rows);
        for (const row of rows) {
            const take = getImageVersionCount(row) > 0 ? getActiveImageVersionIdx(row) + 1 : undefined;
            labelMap.set(row.id, formatShotLabel(sceneNumber, letters.get(row.id)!, take));
        }
    }

    return labelMap;
}

/**
 * Get the short label for a single shot (no take number).
 * Useful when you don't have the full project context.
 * Falls back to flat index if scene data is missing.
 */
export function getShotLabel(
    shotRow: ShotRow,
    scenes: Scene[],
    allShotRows: ShotRow[],
): string {
    const scene = scenes.find(s => s.id === shotRow.sceneId);
    if (!scene) {
        // Fallback: use flat index
        const idx = allShotRows.findIndex(r => r.id === shotRow.id);
        return `${idx + 1}`;
    }

    const sceneNumber = [...scenes].sort((a, b) => a.order - b.order).findIndex(s => s.id === scene.id) + 1;
    const sceneShotRows = allShotRows
        .filter(r => r.sceneId === shotRow.sceneId)
        .sort((a, b) => a.order - b.order);
    const shotOrder = sceneShotRows.findIndex(r => r.id === shotRow.id);

    return formatShotLabel(sceneNumber, sceneShotLetters(sceneShotRows).get(shotRow.id) ?? (shotOrder >= 0 ? shotOrder : 0));
}

/**
 * Format a label for display in a compact badge.
 * Same as formatShotLabel but without take number.
 */
export function formatShotBadge(sceneNumber: number, shotOrderInScene: number): string {
    return `${sceneNumber}${indexToLetter(shotOrderInScene)}`;
}
