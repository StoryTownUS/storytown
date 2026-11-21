/* ═══════════════════════════════════════════════════════════════
   Build Generation Payload — Project → ConsoleFormState bridge
   
   Reads flat Project fields and assembles a ConsoleFormState
   for the downstream engine (mapParametersToConfig).
   
   This is the INVERSE of project-form-adapter.ts.
   Unlike the adapter, this function always reads from the SSoT
   (project-store flat fields) — never from a wizard snapshot.
   
   SUNSET: Delete this file + project-form-adapter.ts when
   mapParametersToConfig is refactored to accept flat fields
   directly (Slice 6).
   ═══════════════════════════════════════════════════════════════ */

import type { Project } from '@/lib/schema';
import type {
    ConsoleFormState,
    ProjectAnchor,
    ProductionSettings,
    CreativeControls,
    SliderValues,
} from '@/lib/types';

/* ─── Default Slider Values ─── */

const DEFAULT_SLIDERS: SliderValues = {
    voice: 50,
    tension: 50,
    poetics: 30,
    wit: 10,
    texture: 50,
};

/**
 * Build a ConsoleFormState from flat Project fields.
 * Used by the generation pipeline to feed mapParametersToConfig().
 * 
 * This is the canonical path for generation: Project → payload → engine.
 * The legacy wizard-store form blob is NOT consulted — project-store is SSoT.
 */
export function buildGenerationPayload(project: Project): ConsoleFormState {
    const anchor: ProjectAnchor = {
        projectName: project.name,
        writtenBy: project.writtenBy,
        storyVision: project.storyVision,
        storyWorld: project.storyWorld,
        contentType: project.contentType,
        emotionalArc: project.emotionalArc,
        storyScale: project.storyScale,
        writerVoice: project.writerVoice,
        sourceMode: project.sourceMode,
        sequenceMode: project.sequenceMode,
        keywords: project.keywords ?? [],
        antiKeywords: project.antiKeywords ?? [],
        visualTone: project.visualTone as ProjectAnchor['visualTone'],
        projectMode: (project.projectMode === 'standard' ? 'single' : project.projectMode) as ProjectAnchor['projectMode'],
    };

    const production: ProductionSettings = {
        platform: project.platform ?? 'vertical',
        mustIncludeFacts: project.mustIncludeFacts ?? [],
        pinnedFactIndices: [],  // derived at generation time, not stored flat
    };

    const creative: CreativeControls = {
        sliders: project.sliders ?? { ...DEFAULT_SLIDERS },
        structureType: project.structureType ?? 'classic-three-acts',
        riskMode: project.riskMode ?? 'standard',
        pacing: project.pacing ?? 'moderate',
    };

    return {
        anchor,
        production,
        creative,
        messageType: project.messageType,
    };
}
