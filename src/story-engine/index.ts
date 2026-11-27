/* ═══════════════════════════════════════════════════════════════
   Story Engine — Public API

   The Story Engine is the domain layer between UI and data.
   It defines how stories are structured, transformed, and projected.

   Import from '@/story-engine' for all story operations.
   ═══════════════════════════════════════════════════════════════ */

// Core types + factories
export type {
    StoryGraph,
    Beat,
    TreatmentSection,
    Character,
    Location,
    StoryMetadata,
} from './story-graph';

export {
    storyId,
    createEmptyGraph,
    createBeat,
    createTreatmentSection,
} from './story-graph';

// Transformations (pure functions)
export { beatsToTreatment, beatsToMergedTreatment } from './transformations/beats-to-treatment';
export { treatmentToScript, treatmentSectionsToScript } from './transformations/treatment-to-script';

// Projections (graph → view)
export type { BeatView, TreatmentView, ScriptView } from './projections';
export { projectBeats, projectTreatment, projectScript } from './projections';
