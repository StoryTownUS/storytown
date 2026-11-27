/* ═══════════════════════════════════════════════════════════════
   Slice 2 Verification — Three Pre-Commit Checks
   
   1. IDB Idempotency: load → ensureFormDefaults → migrateFormToFlat
      run twice → identical output
   2. Cold boot from baseline: a v2 project with wizardSnapshot
      gets flat fields populated correctly
   3. Schema version stays at 2 throughout the pipeline
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { ensureFormDefaults, migrateFormToFlat, toConsoleFormState } from '@/lib/project-form-adapter';
import { createProject, PROJECT_SCHEMA_VERSION } from '@/lib/schema';
import type { Project } from '@/lib/schema';

describe('Slice 2 Verification', () => {

    /* ─── Check 1: IDB idempotency cycle ─── */

    it('idempotency: two passes produce identical output', () => {
        const base = createProject('Idempotency Test');
        // Simulate a project saved at v2 with a wizardSnapshot
        const v2Project: Project = {
            ...base,
            version: 2,
            storyVision: 'A hero rises',
            wizardSnapshot: {
                form: {
                    anchor: {
                        projectName: 'Idempotency Test',
                        storyVision: 'A hero rises',
                        contentType: 'story',
                        emotionalArc: 'wonder',
                        keywords: ['hero', 'journey'],
                    },
                    production: {
                        platform: 'cinema',
                        mustIncludeFacts: ['The hero is 12 years old'],
                    },
                    creative: {
                        sliders: { voice: 70, tension: 30, poetics: 40, wit: 20, texture: 60 },
                        structureType: 'five-acts',
                        riskMode: 'experimental',
                        pacing: 'fast',
                    },
                },
                output: null,
                currentStep: 3,
                selectedConceptId: 0,
            },
        };

        // First pass
        const pass1 = migrateFormToFlat(ensureFormDefaults(v2Project));
        // Second pass (simulating a re-load)
        const pass2 = migrateFormToFlat(ensureFormDefaults(pass1));

        // Core flat fields must be identical
        expect(pass2.contentType).toBe(pass1.contentType);
        expect(pass2.emotionalArc).toBe(pass1.emotionalArc);
        expect(pass2.keywords).toEqual(pass1.keywords);
        expect(pass2.platform).toBe(pass1.platform);
        expect(pass2.mustIncludeFacts).toEqual(pass1.mustIncludeFacts);
        expect(pass2.sliders).toEqual(pass1.sliders);
        expect(pass2.structureType).toBe(pass1.structureType);
        expect(pass2.riskMode).toBe(pass1.riskMode);
        expect(pass2.pacing).toBe(pass1.pacing);
        expect(pass2.version).toBe(pass1.version);

        // _formMigratedAt should be set after first pass and unchanged after second
        expect(pass1._formMigratedAt).toBeDefined();
        expect(pass2._formMigratedAt).toBe(pass1._formMigratedAt);
    });

    /* ─── Check 2: Cold boot from baseline-tagged v2 project ─── */

    it('cold boot: baseline v2 project gets flat fields from wizardSnapshot', () => {
        const baseline: Project = {
            ...createProject('Baseline Cold Boot'),
            version: 2,
            storyVision: 'Noir detective story',
            storyWorld: '1940s Los Angeles',
            wizardSnapshot: {
                form: {
                    anchor: {
                        contentType: 'story',
                        emotionalArc: 'tension',
                        storyScale: 'feature',
                        writerVoice: 'chandler',
                        sourceMode: 'from-scratch',
                        keywords: ['noir', 'mystery', 'rain'],
                        antiKeywords: ['comedy'],
                        visualTone: 'dark',
                    },
                    production: {
                        platform: 'cinema',
                        mustIncludeFacts: ['Set in 1947'],
                    },
                    creative: {
                        sliders: { voice: 80, tension: 90, poetics: 60, wit: 5, texture: 70 },
                        structureType: 'classic-three-acts',
                        riskMode: 'standard',
                        pacing: 'slow',
                    },
                    messageType: 'drama',
                },
                output: null,
                currentStep: 5,
                selectedConceptId: 1,
            },
        };

        // Simulate the load path: ensureFormDefaults → migrateFormToFlat
        const loaded = migrateFormToFlat(ensureFormDefaults(baseline));

        // Flat fields should be populated from wizardSnapshot
        expect(loaded.contentType).toBe('story');
        expect(loaded.emotionalArc).toBe('tension');
        expect(loaded.storyScale).toBe('feature');
        expect(loaded.writerVoice).toBe('chandler');
        expect(loaded.sourceMode).toBe('from-scratch');
        expect(loaded.keywords).toEqual(['noir', 'mystery', 'rain']);
        expect(loaded.antiKeywords).toEqual(['comedy']);
        expect(loaded.visualTone).toBe('dark');
        expect(loaded.platform).toBe('cinema');
        expect(loaded.mustIncludeFacts).toEqual(['Set in 1947']);
        expect(loaded.sliders).toEqual({ voice: 80, tension: 90, poetics: 60, wit: 5, texture: 70 });
        expect(loaded.pacing).toBe('slow');
        expect(loaded.messageType).toBe('drama');

        // Original fields must survive
        expect(loaded.storyVision).toBe('Noir detective story');
        expect(loaded.storyWorld).toBe('1940s Los Angeles');
        expect(loaded.name).toBe('Baseline Cold Boot');
    });

    /* ─── Check 3: Schema version stays at 2 ─── */

    it('schema version stays at the current version through the entire pipeline', () => {
        // Was a literal 2; the schema is now v3. What matters is that no step changes it.
        const project: Project = { ...createProject('Version Check'), version: PROJECT_SCHEMA_VERSION };
        const withDefaults = ensureFormDefaults(project);
        expect(withDefaults.version).toBe(PROJECT_SCHEMA_VERSION);
        const migrated = migrateFormToFlat(withDefaults);
        expect(migrated.version).toBe(PROJECT_SCHEMA_VERSION);
        expect(createProject('Fresh').version).toBe(PROJECT_SCHEMA_VERSION);
    });

    /* ─── Bonus: round-trip through toConsoleFormState ─── */

    it('toConsoleFormState reconstructs form from flat fields', () => {
        const project = migrateFormToFlat(ensureFormDefaults({
            ...createProject('Round Trip'),
            version: 2,
            contentType: 'story' as any,
            emotionalArc: 'wonder' as any,
            keywords: ['magic'],
            sliders: { voice: 60, tension: 40, poetics: 50, wit: 15, texture: 55 },
        }));

        const form = toConsoleFormState(project);

        expect(form.anchor.contentType).toBe('story');
        expect(form.anchor.emotionalArc).toBe('wonder');
        expect(form.anchor.keywords).toEqual(['magic']);
        expect(form.creative.sliders.voice).toBe(60);
        expect(form.creative.sliders.tension).toBe(40);
    });
});
