/* ═══════════════════════════════════════════════════════════════
   Project Derivation — Canonical Phase Source of Truth
   
   Pure function. Zero store imports. Zero side-effects.
   
   Every surface that needs to know "which phase are we in?" calls
   derivePhase(project). The result is the single canonical answer.
   
   SUNSET: The toLegacyPhase / fromLegacyPhase bridge helpers can
   be deleted when wizard-store is removed (Slice 6).
   ═══════════════════════════════════════════════════════════════ */

import type { Project, PipelinePhase } from '@/lib/schema';

/**
 * Derive the current pipeline phase from project state.
 * 
 * Decision matrix:
 *   finishStartedAt set  → 'produce'
 *   shotRows.length > 0  → 'design'
 *   else                 → 'write'
 * 
 * finishStartedAt wins because the user explicitly entered Finish.
 * An empty shotRows array with finishStartedAt set is a UX bug
 * upstream (shouldn't have let them click Finish), not a reason
 * to override intent.
 * 
 * Handles null project (cold boot) → 'write'.
 * Handles undefined finishStartedAt (legacy project pre-migration) →
 *   treated as falsy, same as null.
 */
export function derivePhase(project: Project | null): PipelinePhase {
    if (!project) return 'write';
    if (project.finishStartedAt) return 'produce';
    if (project.shotRows.length > 0) return 'design';
    return 'write';
}

/* ─── Legacy Phase Bridge ─── */

/** Wizard-store's phase vocabulary (generate/review/edit). */
export type LegacyPhase = 'generate' | 'review' | 'edit';

/**
 * Map canonical phase → legacy wizard-store phase.
 * DELETE when wizard-store is removed (Slice 6).
 */
export function toLegacyPhase(phase: PipelinePhase): LegacyPhase {
    switch (phase) {
        case 'write':   return 'generate';
        case 'design':  return 'review';
        case 'produce': return 'edit';
    }
}

/**
 * Map legacy wizard-store phase → canonical phase.
 * DELETE when wizard-store is removed (Slice 6).
 */
export function fromLegacyPhase(legacy: LegacyPhase): PipelinePhase {
    switch (legacy) {
        case 'generate': return 'write';
        case 'review':   return 'design';
        case 'edit':     return 'produce';
    }
}
