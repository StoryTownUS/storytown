/* Coverage C13: hover the script → light its shot. The SAME shared store Write uses
   (@/stores/shot-link-store): the pointer on a script line sets hoveredShotId to the shot of
   the coverage line it belongs to (pure pick: lineAtScriptLine), so the shot list lights the
   row and the script lights the words — exactly as in the Writer's Room. */

import { lineAtScriptLine, type CoverageLineState } from '@/lib/coverage';
import { useShotLinkStore } from '@/stores/shot-link-store';
import type { ShotRow } from '@/lib/schema';
import { shotAtTechLine } from '@/lib/technical-script/tech-lines';

/** Pointer on script line `scriptLineId` (null = left the script). Returns the coverage line picked. */
export function hoverScriptLine(
    lines: CoverageLineState[],
    scriptLineIds: string[],
    scriptLineId: string | null,
    shotSpans: Map<string, { lineId: string }[] | null>,
): CoverageLineState | null {
    const line = scriptLineId ? lineAtScriptLine(lines, scriptLineIds, scriptLineId, shotSpans) : null;
    useShotLinkStore.getState().setHovered(line?.shotId ?? null);
    return line;
}

/** Step 3: pointer on a TECHNICAL-script line (null = left it) → its shot lights (the one with the fewest lines on
 *  it — an insert before its wide). Same shared store. Returns the shot picked. */
export function hoverTechLine(rows: readonly ShotRow[], techLineId: string | null): ShotRow | null {
    const shot = techLineId ? shotAtTechLine(rows, techLineId) : null;
    useShotLinkStore.getState().setHovered(shot?.id ?? null);
    return shot;
}
