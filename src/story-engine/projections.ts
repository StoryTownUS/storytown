/* ═══════════════════════════════════════════════════════════════
   Story Projections

   Each writing mode is a PROJECTION of the same StoryGraph.
   The graph is the source of truth.
   Modes are views — not tabs.

   projectBeats()     → structure view  (logic layer)
   projectTreatment() → narrative view  (prose layer)
   projectScript()    → execution view  (formatted layer)
   ═══════════════════════════════════════════════════════════════ */

import type { StoryGraph, Beat, TreatmentSection } from './story-graph';
import type { ScreenplayLine } from '@/lib/screenplay-model';

/* ─── Beat View ─── */

export interface BeatView {
    beats: Beat[];
    totalCount: number;
    actGroups: Map<string, Beat[]>;   // grouped by actLabel
}

/** Project the story graph into a Beat Sheet view. */
export function projectBeats(graph: StoryGraph): BeatView {
    const beats = [...graph.beats].sort((a, b) => a.order - b.order);

    // Group by act label
    const actGroups = new Map<string, Beat[]>();
    for (const beat of beats) {
        const key = beat.actLabel || 'Unassigned';
        const group = actGroups.get(key) || [];
        group.push(beat);
        actGroups.set(key, group);
    }

    return {
        beats,
        totalCount: beats.length,
        actGroups,
    };
}

/* ─── Treatment View ─── */

export interface TreatmentView {
    sections: TreatmentSection[];
    totalCount: number;
    /** Sections with their linked beat texts resolved */
    sectionsWithBeats: Array<{
        section: TreatmentSection;
        linkedBeats: Beat[];
    }>;
}

/** Project the story graph into a Treatment view. */
export function projectTreatment(_graph: StoryGraph): TreatmentView {
    // For now, treatment sections are stored on the writing-store.
    // This projection resolves beat links for display.

    // Treatment sections aren't on the graph yet — they live in the store.
    // This function will evolve once treatment data moves to StoryGraph.
    // For now, return empty — the store provides the data.
    return {
        sections: [],
        totalCount: 0,
        sectionsWithBeats: [],
    };
}

/* ─── Script View ─── */

export interface ScriptView {
    /** Screenplay lines derived from the treatment (or direct from store) */
    lines: ScreenplayLine[];
}

/** Project the story graph into a Script view (derived from treatment). */
export function projectScript(_graph: StoryGraph): ScriptView {
    // Future: derive script from treatment sections on the graph.
    // Currently script lives in screenplay-store (Slate editor owns it).
    // This projection will become the bridge.
    return {
        lines: [],
    };
}
