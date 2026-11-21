/* ═══════════════════════════════════════════════════════════════
   Coverage C9: "By moment" view — pure helper for moment rows.

   PURE: no React, no store, no randomness, no AI, no network.
   Same input = same output. Identity by id, never array position.
   ═══════════════════════════════════════════════════════════════ */

import type { SceneCoverage } from './model';
import type { ShotRow } from '@/lib/schema';

/** The text shown on an uncovered row (from C7 uncovered-lines rule). */
export const UNCOVERED_ROW_TEXT = 'No shot covers this';

/** One row in the "By moment" view. */
export interface MomentRow {
    /** The script line id this row represents. */
    scriptLineId: string;
    /** All shot ids whose Coverage line spans this script line (in Muybridge cut order). */
    shotIds: string[];
    /** The shot id that "plays" for this moment (default = first in cut order). */
    playsShotId: string | null;
    /** True when this is an uncovered row (no shot covers this script line). */
    uncovered: boolean;
}

/**
 * Build the moment rows for a scene from its Coverage + shots.
 *
 * - One row per script line that ANY Coverage line touches.
 * - Rows in script order (the order of first appearance in CoverageLine.start.lineId).
 * - Each row's `shotIds` = all shots whose Coverage line spans that script line.
 * - `playsShotId` = the saved pick from `coverage.playsBySceneLine[scriptLineId]` if it is still
 *   in this row's shotIds; otherwise default = first in Muybridge cut order.
 * - `uncovered` = true when no Coverage line covers this script line (show "No shot covers this").
 *
 * @param sceneCoverage The scene's Coverage data (lines with shotId references).
 * @param scriptLineIds All script line ids in the scene, in script order.
 * @param shots All shots in the scene (for cut order via ShotRow.order).
 * @returns MomentRow[] in script order.
 */
export function momentRows(
    sceneCoverage: SceneCoverage,
    scriptLineIds: readonly string[],
    shots: readonly Pick<ShotRow, 'id' | 'order'>[],
): MomentRow[] {
    if (!sceneCoverage?.sceneId) {
        throw new Error('momentRows: sceneCoverage is missing or has no sceneId.');
    }
    if (!scriptLineIds || scriptLineIds.length === 0) {
        throw new Error('momentRows: scriptLineIds is empty or missing.');
    }
    if (!shots) {
        throw new Error('momentRows: shots is missing.');
    }

    // Build a map of shot id → shot for cut order lookup.
    const shotMap = new Map<string, Pick<ShotRow, 'id' | 'order'>>();
    for (const shot of shots) {
        shotMap.set(shot.id, shot);
    }

    // Collect which script lines are covered, and which shots cover them.
    // Map: scriptLineId → Set<shotId>
    const coveredLines = new Map<string, Set<string>>();

    for (const line of sceneCoverage.lines) {
        if (!line.shotId) {
            // A Coverage line without a shotId is a proposed line without a storyboard shot yet.
            // Still mark the script lines as covered (by this proposed line).
            continue;
        }

        // Determine the range of script line ids this Coverage line spans.
        const startId = line.start.lineId;
        const endId = line.end.lineId;

        // If either endpoint is UNPLACED (''), skip spanning logic.
        if (startId === '' || endId === '') {
            continue;
        }

        // Find the indices of start and end in scriptLineIds.
        const startIndex = scriptLineIds.indexOf(startId);
        const endIndex = scriptLineIds.indexOf(endId);

        if (startIndex === -1 || endIndex === -1) {
            // Script changed: the line references a deleted script line.
            // Still include the endpoints that exist.
            if (startIndex !== -1) {
                if (!coveredLines.has(startId)) {
                    coveredLines.set(startId, new Set());
                }
                coveredLines.get(startId)!.add(line.shotId);
            }
            if (endIndex !== -1 && endIndex !== startIndex) {
                if (!coveredLines.has(endId)) {
                    coveredLines.set(endId, new Set());
                }
                coveredLines.get(endId)!.add(line.shotId);
            }
            continue;
        }

        // Span from startIndex to endIndex (inclusive), in script order.
        const from = Math.min(startIndex, endIndex);
        const to = Math.max(startIndex, endIndex);

        for (let i = from; i <= to; i++) {
            const scriptLineId = scriptLineIds[i];
            if (!coveredLines.has(scriptLineId)) {
                coveredLines.set(scriptLineId, new Set());
            }
            coveredLines.get(scriptLineId)!.add(line.shotId);
        }
    }

    // Build rows in script order.
    const rows: MomentRow[] = [];

    for (const scriptLineId of scriptLineIds) {
        const shotIdSet = coveredLines.get(scriptLineId);

        if (!shotIdSet || shotIdSet.size === 0) {
            // Uncovered row.
            rows.push({
                scriptLineId,
                shotIds: [],
                playsShotId: null,
                uncovered: true,
            });
        } else {
            // Covered row: sort shotIds by Muybridge cut order (ShotRow.order, then id for ties).
            const shotIds = Array.from(shotIdSet)
                .map((id) => shotMap.get(id))
                .filter((s): s is Pick<ShotRow, 'id' | 'order'> => s !== undefined)
                .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
                .map((s) => s.id);

            // Default plays = first in cut order.
            let playsShotId: string | null = shotIds.length > 0 ? shotIds[0] : null;

            // FIX #2: Use the saved pick from playsBySceneLine if it is still in this row's shotIds.
            const savedPick = sceneCoverage.playsBySceneLine?.[scriptLineId];
            if (savedPick !== undefined && savedPick !== null && shotIds.includes(savedPick)) {
                playsShotId = savedPick;
            }

            rows.push({
                scriptLineId,
                shotIds,
                playsShotId,
                uncovered: false,
            });
        }
    }

    return rows;
}

/**
 * Get the text to show for an uncovered row (from C7 uncovered-lines rule).
 */
export function uncoveredRowText(): string {
    return UNCOVERED_ROW_TEXT;
}

/** One script line as the By moment row shows it: its id + its own words. */
export interface MomentLineWords {
    id: string;
    /** "VIOLA: I can't hear the strings…" for speech, the line's own words otherwise (≤ ~80 chars). */
    text: string;
}

/** Longest words shown for one row, before the "…". */
export const MOMENT_WORDS_MAX = 80;

/** "VIOLA (CONT'D)" / "Viola (V.O.)" → "VIOLA". */
function cueName(text: string): string {
    return (text ?? '').replace(/\(.*?\)/g, '').replace(/\^/g, '').trim().toUpperCase();
}

function clip(s: string): string {
    const t = (s ?? '').replace(/\s+/g, ' ').trim();
    return t.length > MOMENT_WORDS_MAX ? `${t.slice(0, MOMENT_WORDS_MAX).trimEnd()}…` : t;
}

/**
 * The words each script line shows in its By moment row, from the scene's real screenplay lines
 * (in script order). Dialogue + parentheticals carry their speaker ("VIOLA: …"), taken from the
 * nearest character cue above them. PURE; identity by id.
 */
export function momentLineWords(lines: readonly { id: string; type: string; text: string }[]): MomentLineWords[] {
    let speaker = '';
    const out: MomentLineWords[] = [];
    for (const l of lines) {
        if (l.type === 'character') {
            speaker = cueName(l.text);
            out.push({ id: l.id, text: clip(speaker) });
            continue;
        }
        if (l.type === 'dialogue' || l.type === 'parenthetical') {
            out.push({ id: l.id, text: clip(speaker ? `${speaker}: ${l.text}` : l.text) });
            continue;
        }
        speaker = '';
        out.push({ id: l.id, text: clip(l.text) });
    }
    return out;
}
