/* ═══════════════════════════════════════════════════════════════
   Project ↔ ConsoleFormState Adapter
   
   Transitional bridge: reconstitutes the legacy ConsoleFormState
   blob from flat Project fields for the generation API.
   
   SUNSET CRITERION: Delete this file when /api/generate accepts
   individual fields directly (Slice 5). This adapter is
   transitional debt — it must not survive past Slice 5.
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

/* ─── Adapter: Project → ConsoleFormState ─── */

/**
 * Reconstitute a ConsoleFormState from flat Project fields.
 * Used by the generation API until it's migrated to flat fields (Slice 5).
 * 
 * @deprecated Will be removed in Slice 5 when /api/generate accepts flat fields.
 */
export function toConsoleFormState(project: Project): ConsoleFormState {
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

/* ─── Migration: wizardSnapshot.form → flat Project fields ─── */

/**
 * Idempotent migration: extracts form data from the legacy
 * wizardSnapshot blob and writes it to flat Project fields.
 * 
 * Rules:
 *   - If _formMigratedAt is already set → no-op
 *   - Only writes if target field is empty/default → never clobbers user edits
 *   - Stamps _formMigratedAt on completion
 * 
 * Call this during project load (in project-store or repository layer).
 * Returns a new Project object (never mutates the input).
 */
export function migrateFormToFlat(project: Project): Project {
    // Already migrated → no-op
    if (project._formMigratedAt) return project;

    const snap = project.wizardSnapshot;
    if (!snap?.form) {
        // No snapshot to migrate from — just stamp and return
        return { ...project, _formMigratedAt: Date.now() };
    }

    const form = snap.form as Record<string, any>;
    const anchor = form.anchor || {};
    const production = form.production || form.constraints || {};
    const creative = form.creative || {};
    const sliders = creative.sliders || {};

    // Helper: only write if the target field is empty/default
    const migrated = { ...project };

    // ── Anchor fields ──
    if (!migrated.name && anchor.projectName) {
        migrated.name = anchor.projectName;
    }
    if (!migrated.storyVision && anchor.storyVision) {
        migrated.storyVision = anchor.storyVision || anchor.topic || '';
    }
    if (!migrated.storyWorld && anchor.storyWorld) {
        migrated.storyWorld = anchor.storyWorld;
    }
    if (!migrated.contentType && anchor.contentType) {
        migrated.contentType = anchor.contentType;
    }
    if (!migrated.emotionalArc && anchor.emotionalArc) {
        migrated.emotionalArc = anchor.emotionalArc;
    }
    // emotionalArc migration: old projects stored it on creative
    if (!migrated.emotionalArc && creative.emotionalArc) {
        migrated.emotionalArc = creative.emotionalArc;
    }
    if (!migrated.storyScale && anchor.storyScale) {
        migrated.storyScale = anchor.storyScale;
    }
    if (!migrated.writerVoice && anchor.writerVoice) {
        migrated.writerVoice = anchor.writerVoice;
    }
    if (!migrated.sourceMode && anchor.sourceMode) {
        migrated.sourceMode = anchor.sourceMode;
    }
    if ((!migrated.keywords || migrated.keywords.length === 0) && anchor.keywords?.length) {
        migrated.keywords = [...anchor.keywords];
    }
    if ((!migrated.antiKeywords || migrated.antiKeywords.length === 0) && anchor.antiKeywords?.length) {
        migrated.antiKeywords = [...anchor.antiKeywords];
    }
    if (!migrated.visualTone && anchor.visualTone) {
        migrated.visualTone = anchor.visualTone;
    }

    // ── Production fields ──
    if (migrated.platform === 'vertical' && production.platform && production.platform !== 'vertical') {
        migrated.platform = production.platform;
    }
    if ((!migrated.mustIncludeFacts || migrated.mustIncludeFacts.length === 0) && production.mustIncludeFacts?.length) {
        migrated.mustIncludeFacts = [...production.mustIncludeFacts];
    }

    // ── Creative fields ──
    // Only migrate sliders if they're still at factory defaults
    const isDefaultSliders = migrated.sliders &&
        migrated.sliders.voice === 50 &&
        migrated.sliders.tension === 50 &&
        migrated.sliders.poetics === 30 &&
        migrated.sliders.wit === 10 &&
        migrated.sliders.texture === 50;

    if (isDefaultSliders && sliders && Object.keys(sliders).length > 0) {
        // Handle old slider key names (tone→voice, energy→tension, etc.)
        migrated.sliders = {
            voice: sliders.voice ?? sliders.tone ?? 50,
            tension: sliders.tension ?? sliders.energy ?? 50,
            poetics: sliders.poetics ?? sliders.style ?? 30,
            wit: sliders.wit ?? sliders.humor ?? 10,
            texture: sliders.texture ?? sliders.detail ?? 50,
        };
    }

    if (migrated.structureType === 'classic-three-acts' && creative.structureType && creative.structureType !== 'classic-three-acts') {
        migrated.structureType = creative.structureType;
    }
    if (migrated.riskMode === 'standard' && creative.riskMode && creative.riskMode !== 'standard') {
        migrated.riskMode = creative.riskMode;
    }
    if (migrated.pacing === 'moderate' && creative.pacing && creative.pacing !== 'moderate') {
        migrated.pacing = creative.pacing;
    }

    // ── Message type ──
    if (!migrated.messageType && form.messageType) {
        migrated.messageType = form.messageType;
    }

    // ── Stamp ──
    migrated._formMigratedAt = Date.now();

    console.log('[project-form-adapter] Migrated form data from wizardSnapshot → flat fields');
    return migrated;
}

/* ─── Additive Field Defaults ─── */

/**
 * Ensure a project loaded from IDB has all required flat form fields.
 * Called during project load before migration.
 * 
 * This is NOT a schema migration — it's a default-fill for additive fields.
 * The schema version stays at 2. A formal v2→v3 migration will ship
 * when the API contract changes (Slice 5).
 * 
 * Returns a new object (never mutates input).
 */
export function ensureFormDefaults(project: Project): Project {
    const p = { ...project };
    if (!p.keywords) p.keywords = [];
    if (!p.antiKeywords) p.antiKeywords = [];
    if (!p.platform) p.platform = 'vertical';
    if (!p.mustIncludeFacts) p.mustIncludeFacts = [];
    if (!p.sliders) p.sliders = { ...DEFAULT_SLIDERS };
    if (!p.structureType) p.structureType = 'classic-three-acts';
    if (!p.riskMode) p.riskMode = 'standard';
    if (!p.pacing) p.pacing = 'moderate';
    // Slice 3: finishStartedAt — undefined → null for legacy projects
    if (p.finishStartedAt === undefined) p.finishStartedAt = null;

    // ── Slice 6: guarantee generation fields exist ──
    // Always initialize — even for legacy projects with no wizardSnapshot.
    // This makes the schema's required types truthful post-hydration.
    if (!p.concepts) p.concepts = [];
    if (!p.validationResults) p.validationResults = [];
    if (p.selectedConceptId === undefined) p.selectedConceptId = null;

    // ── Slice 6: concept hydration from wizardSnapshot ──
    // Legacy projects store concepts in wizardSnapshot.output.
    // Hydrate them into the new flat fields on first load.
    if (p.concepts.length === 0 && p.wizardSnapshot?.output) {
        const snapOutput = p.wizardSnapshot.output as Record<string, unknown>;
        if (Array.isArray(snapOutput.concepts) && snapOutput.concepts.length > 0) {
            p.concepts = snapOutput.concepts as import('@/lib/types').GeneratedConcept[];
            console.log(`[project-form-adapter] Hydrated ${p.concepts.length} concepts from wizardSnapshot`);
        }
        if (Array.isArray(snapOutput.validationResults)) {
            p.validationResults = snapOutput.validationResults as import('@/lib/types').ValidationResult[];
        }
    }
    if (p.selectedConceptId === null) {
        const snapId = p.wizardSnapshot?.selectedConceptId;
        if (snapId != null) {
            p.selectedConceptId = snapId as number;
        }
    }

    // NOTE: No version bump. These fields are additive.
    return p;
}
