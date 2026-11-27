/* ═══════════════════════════════════════════════════════════════
   Transformation: Treatment → Script

   Pure function — deterministic, no side effects.
   Converts a treatment section (narrative prose) into
   formatted screenplay lines (scene heading + action).

   This is the SECOND transformation in the pipeline:
   Treatment (narrative) → Script (execution)
   ═══════════════════════════════════════════════════════════════ */

import type { TreatmentSection } from '../story-graph';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { nextLineId } from '@/lib/screenplay-model';

/**
 * Convert a treatment section into screenplay lines.
 *
 * Produces:
 * 1. A scene heading (INT. [LOCATION] - DAY)
 * 2. The treatment text as an action block
 *
 * The user will refine this in the Script editor —
 * breaking prose into dialogue, adding characters, etc.
 * This is just the structural seed.
 */
export function treatmentToScript(section: TreatmentSection): ScreenplayLine[] {
    const lines: ScreenplayLine[] = [];

    // Scene heading — placeholder, user will fill in
    lines.push({
        id: nextLineId(),
        type: 'scene-heading',
        text: section.linkedSceneHeading || 'INT. [LOCATION] - DAY',
    });

    // Treatment prose as action block
    // Split on double-newlines to preserve paragraph breaks
    const paragraphs = section.text.split(/\n\n+/).filter(p => p.trim());

    for (const para of paragraphs) {
        lines.push({
            id: nextLineId(),
            type: 'action',
            text: para.trim(),
        });
    }

    return lines;
}

/**
 * Convert multiple treatment sections into a sequence of screenplay lines.
 * Each section becomes a scene.
 */
export function treatmentSectionsToScript(sections: TreatmentSection[]): ScreenplayLine[] {
    return sections.flatMap(treatmentToScript);
}
