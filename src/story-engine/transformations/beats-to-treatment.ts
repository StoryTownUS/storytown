/* ═══════════════════════════════════════════════════════════════
   Transformation: Beats → Treatment

   Pure function — deterministic, no side effects.
   Same beats always produce the same treatment seed.

   This is the FIRST transformation in the pipeline:
   Beats (structure) → Treatment (narrative)
   ═══════════════════════════════════════════════════════════════ */

import type { Beat, TreatmentSection } from '../story-graph';
import { storyId } from '../story-graph';

/**
 * Expand selected beats into treatment sections.
 *
 * Each beat becomes a treatment section with:
 * - The beat text as a narrative seed
 * - A back-link to the originating beat(s)
 *
 * The user (or AI) will then expand the prose.
 * This function just creates the causal connection.
 */
export function beatsToTreatment(beats: Beat[]): TreatmentSection[] {
    return beats.map((beat) => ({
        id: storyId('treat'),
        text: beat.text,
        linkedBeatIds: [beat.id],
        createdAt: Date.now(),
    }));
}

/**
 * Expand multiple beats into a SINGLE merged treatment section.
 * Useful when the user selects several beats and says "combine into one section."
 */
export function beatsToMergedTreatment(beats: Beat[]): TreatmentSection {
    return {
        id: storyId('treat'),
        text: beats.map((b) => b.text).join('\n\n'),
        linkedBeatIds: beats.map((b) => b.id),
        createdAt: Date.now(),
    };
}
