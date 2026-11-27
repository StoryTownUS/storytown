/* ═══════════════════════════════════════════════════════════════
   Story Town — Engine Entry Point (v0.2 Clean)

   Exports only the modules that remain after the clean sweep.
   Removed: shot-grammar, beat-composer, beat-validator,
   sentence-decomposer, visual-layer-builder, camera-trajectory,
   cinematic-state-machine, critic-agent, etc.
   ═══════════════════════════════════════════════════════════════ */

// ── Prompt Building ──
export { buildPrompt } from './prompt-builder';

// ── Story Planning ──
export { mapParametersToConfig } from './story-planner';

// ── Prompt Compiler (simplified — still useful for bible injection) ──
export {
    compilePrompt,
    compileAllPrompts,
    buildCompileContext,
    buildCharacterAnchor,
    resolveLocationAngle,
} from './prompt-compiler';

// ── Muybridge (video) ──
// Muybridge utils are imported directly from './muybridge-utils' where needed

// ── Prompt Router ──
export { routePrompt } from './prompt-router';

// ── Orchestration ──

import type { ConsoleFormState, UploadedPhoto } from '@/lib/types';
import { mapParametersToConfig } from './story-planner';
import { buildPrompt } from './prompt-builder';
import type { NarrativeConfig } from '@/lib/types';

export interface NarrativeStructure {
    /** The full narrative config used for prompt building */
    config: NarrativeConfig;
    /** System + user prompts ready for the LLM */
    prompts: { systemPrompt: string; userPrompt: string };
}

/**
 * Single orchestration entry point: form → narrative structure.
 * Runs the pipeline: config mapping → prompt building.
 */
export function buildNarrativeStructure(input: {
    form: ConsoleFormState;
    photos?: UploadedPhoto[];
}): NarrativeStructure {
    const { form } = input;

    // Step 1: Form → NarrativeConfig
    const config = mapParametersToConfig(form);

    // Step 2: Config → System + User prompts
    const prompts = buildPrompt(config);

    return { config, prompts };
}
