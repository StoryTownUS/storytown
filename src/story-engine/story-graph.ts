/* ═══════════════════════════════════════════════════════════════
   Story Town — Story Graph

   The StoryGraph is the single source of truth for a story.
   Everything else — Beats view, Treatment view, Script view —
   is a *projection* of this graph.

   Beats  = structure  (logic layer: causal chain of events)
   Treatment = narrative (expanded prose, emotional tone)
   Script = execution  (formatted dialogue, scene headings)

   Editing one projection updates the graph.
   All other projections derive from the graph.
   ═══════════════════════════════════════════════════════════════ */

/* ─── Core Types ─── */

export interface StoryGraph {
    id: string;                       // project/concept ID
    beats: Beat[];                    // causal chain of story events
    characters: Character[];          // extracted or user-defined
    locations: Location[];            // extracted or user-defined
    metadata: StoryMetadata;          // title, logline, theme
    lastModifiedAt: number;
}

/** Atomic story unit — no prose, just logic.
 *  "This happens, therefore this happens." */
export interface Beat {
    id: string;
    text: string;
    act?: number;                     // soft grouping: 1, 2, 3
    actLabel?: string;                // display label: "Act 1", "Midpoint"
    order: number;                    // explicit sortable position
    linkedTreatmentIds: string[];     // treatment sections expanded from this
    linkedSceneIds: string[];         // script scenes fed by this beat
    createdAt: number;
    /* Riders from ingested beat sheets (HANDOFF §10b #2) — authored intent
       that travels with the beat, never dropped. All optional. */
    dramaticPurpose?: string;         // beatsheet "Purpose"
    emotionalTone?: string;           // beatsheet "Audience Feeling"
    voiceOver?: string;               // beatsheet "Voice Over"
}

/** Optional riders carried by an ingested beat. */
export interface BeatExtras {
    dramaticPurpose?: string;
    emotionalTone?: string;
    voiceOver?: string;
}

/** Expanded prose — narrative description of beats.
 *  Still structured, but with emotional tone and detail. */
export interface TreatmentSection {
    id: string;
    text: string;
    linkedBeatIds: string[];          // which beats this section expands
    linkedSceneHeading?: string;      // which script scene this feeds into
    createdAt: number;
}

/** A character in the story — can be auto-extracted from script
 *  or manually defined in the Bible. */
export interface Character {
    id: string;
    name: string;
    firstAppearsBeatId?: string;      // beat where they first appear
    description?: string;
}

/** A location in the story — extracted from scene headings
 *  or manually defined. */
export interface Location {
    id: string;
    name: string;
    interior: boolean;
    description?: string;
}

/** High-level story metadata. */
export interface StoryMetadata {
    title: string;
    logline?: string;
    theme?: string;
    genre?: string;
}

/* ─── Factory ─── */

let _idCounter = 0;

/** Generate a unique ID with a domain prefix. */
export function storyId(prefix: string): string {
    return `${prefix}-${Date.now()}-${_idCounter++}`;
}

/** Create an empty StoryGraph for a new project. */
export function createEmptyGraph(conceptId: string | number, title: string): StoryGraph {
    return {
        id: String(conceptId),
        beats: [],
        characters: [],
        locations: [],
        metadata: { title },
        lastModifiedAt: Date.now(),
    };
}

/** Create a new Beat with defaults. */
export function createBeat(text: string, order: number, actLabel?: string, extras?: BeatExtras): Beat {
    return {
        id: storyId('beat'),
        text,
        order,
        actLabel,
        linkedTreatmentIds: [],
        linkedSceneIds: [],
        createdAt: Date.now(),
        ...extras,
    };
}

/** Create a new TreatmentSection with defaults. */
export function createTreatmentSection(
    text: string,
    linkedBeatIds: string[] = [],
): TreatmentSection {
    return {
        id: storyId('treat'),
        text,
        linkedBeatIds,
        createdAt: Date.now(),
    };
}
