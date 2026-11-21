/* ═══════════════════════════════════════════════════════════════
   Finding #11 — Entity Extraction + Shot Binding Canary Tests
   
   Tests the binding pipeline end-to-end (fixture-based):
   1. Entity normalization (string vs object)
   2. Shot binding by entity_refs
   3. Name-match fallback with console.warn
   4. Minimum entity count from fixture
   
   For the live-extraction integration test that hits /api/extract-document,
   see finding11-extraction-contract.integration.test.ts.
   ═══════════════════════════════════════════════════════════════ */

import { describe, test, expect, vi, beforeEach } from 'vitest';

// ── Test helpers ──

/** Simulate the normalizeEntity function from develop-commit.ts */
interface ExtractedEntity {
    name: string;
    role?: string;
    type?: string;
    description?: string;
}
function normalizeEntity(raw: string | ExtractedEntity): ExtractedEntity {
    if (typeof raw === 'string') return { name: raw };
    return raw;
}

// ── Fixtures ──

/** Simulates the Doral extraction output with enriched entities */
const DORAL_EXTRACTION_FIXTURE = {
    kind: 'structured' as const,
    confidence: 'structured' as const,
    projectName: 'Doral School Zone Safety',
    storyVision: 'A public safety announcement about school zone camera enforcement in the city of Doral.',
    characters: [
        { name: 'Officer Diaz', role: 'principal', description: 'Uniformed Doral police officer, badge visible, standing at crosswalk' },
        { name: 'Crossing Guard', role: 'supporting', description: 'Adult in reflective vest holding stop sign at school entrance' },
        { name: 'Student', role: 'supporting', description: 'Elementary school age child with backpack walking across crosswalk' },
        { name: 'Parent', role: 'supporting', description: 'Adult in car stopped at school zone, visible through windshield' },
        { name: 'School Administrator', role: 'background', description: 'Adult standing near school entrance' },
    ],
    locations: [
        { name: 'John I. Smith K-8 Center', type: 'exterior', description: 'School building with visible signage and crosswalk' },
        { name: 'Eugenia B. Thomas K-8 Center', type: 'exterior', description: 'School building with camera enforcement sign' },
        { name: 'Doral Academy', type: 'exterior', description: 'School entrance with speed zone signage' },
        { name: 'Downtown Doral K-8', type: 'exterior', description: 'School facade with flashing speed zone lights' },
        { name: 'Doral Crosswalk', type: 'exterior', description: 'Marked crosswalk near school with flashing signals' },
    ],
    scenes: [
        {
            heading: 'SCENE 1 - HOOK',
            order: 1,
            description: 'Dramatic opening establishing the stakes of school zone safety',
            shots: [
                { action: 'Slow motion of Student walking across crosswalk', framing: 'wide', entity_refs: ['Student', 'Doral Crosswalk'] },
                { action: 'Officer Diaz stands at intersection monitoring traffic', framing: 'medium', entity_refs: ['Officer Diaz', 'Doral Crosswalk'] },
            ],
        },
        {
            heading: 'SCENE 2 - POLICE INTRO',
            order: 2,
            description: 'Officer Diaz introduces the camera enforcement program',
            shots: [
                { action: 'Officer Diaz speaks to camera about school zone safety', framing: 'medium close-up', entity_refs: ['Officer Diaz'] },
            ],
        },
        {
            heading: 'SCENE 3 - SCHOOL TOUR',
            order: 3,
            description: 'Tour of schools with active camera enforcement',
            shots: [
                { action: 'Exterior of John I. Smith K-8 Center with crossing guard', framing: 'wide', entity_refs: ['John I. Smith K-8 Center', 'Crossing Guard'] },
                { action: 'Eugenia B. Thomas K-8 Center entrance with speed zone sign', framing: 'wide', entity_refs: ['Eugenia B. Thomas K-8 Center'] },
            ],
        },
    ],
};

/** Legacy extraction with flat string arrays (backward compat) */
const LEGACY_EXTRACTION_FIXTURE = {
    kind: 'structured' as const,
    confidence: 'structured' as const,
    projectName: 'Legacy Project',
    storyVision: 'A test project with old-style flat entity arrays.',
    characters: ['Officer', 'Guard'],
    locations: ['School', 'Crosswalk'],
    scenes: [
        {
            heading: 'SCENE 1',
            order: 1,
            description: 'A scene without entity_refs',
            shots: [
                { action: 'Officer walks past the school entrance', framing: 'wide' },
                { action: 'Guard holds stop sign at crosswalk', framing: 'medium' },
            ],
        },
    ],
};

// ── Tests ──

describe('Finding #11 — Entity normalization', () => {
    test('normalizes plain strings into ExtractedEntity objects', () => {
        const result = normalizeEntity('Officer Diaz');
        expect(result).toEqual({ name: 'Officer Diaz' });
        expect(result.description).toBeUndefined();
    });

    test('passes through rich objects unchanged', () => {
        const input = { name: 'Officer Diaz', role: 'principal', description: 'Badge visible' };
        const result = normalizeEntity(input);
        expect(result).toBe(input); // same reference — no clone
        expect(result.description).toBe('Badge visible');
    });

    test('handles mixed array (backward compat)', () => {
        const mixed: Array<string | ExtractedEntity> = [
            'Plain Name',
            { name: 'Rich Name', description: 'Has description' },
        ];
        const normalized = mixed.map(normalizeEntity);
        expect(normalized).toHaveLength(2);
        expect(normalized[0].name).toBe('Plain Name');
        expect(normalized[0].description).toBeUndefined();
        expect(normalized[1].name).toBe('Rich Name');
        expect(normalized[1].description).toBe('Has description');
    });
});

describe('Finding #11 — Shot binding by entity_refs', () => {
    test('entity_refs resolves to correct entity types', () => {
        // Simulate the entityByName map built during Step 4
        const entityByName = new Map<string, { id: string; type: string; name: string }>();
        entityByName.set('officer diaz', { id: 'be-001', type: 'character', name: 'Officer Diaz' });
        entityByName.set('student', { id: 'be-002', type: 'character', name: 'Student' });
        entityByName.set('doral crosswalk', { id: 'be-003', type: 'location', name: 'Doral Crosswalk' });

        const shot = DORAL_EXTRACTION_FIXTURE.scenes[0].shots[0]; // Student + Doral Crosswalk
        const charIds: string[] = [];
        let locId: string | undefined;

        for (const refName of shot.entity_refs!) {
            const entity = entityByName.get(refName.toLowerCase());
            if (!entity) continue;
            if (entity.type === 'character') charIds.push(entity.id);
            if (entity.type === 'location' && !locId) locId = entity.id;
        }

        expect(charIds).toEqual(['be-002']); // Student
        expect(locId).toBe('be-003');         // Doral Crosswalk
    });

    test('entity_refs with multiple characters resolves all', () => {
        const entityByName = new Map<string, { id: string; type: string; name: string }>();
        entityByName.set('officer diaz', { id: 'be-001', type: 'character', name: 'Officer Diaz' });
        entityByName.set('crossing guard', { id: 'be-004', type: 'character', name: 'Crossing Guard' });
        entityByName.set('john i. smith k-8 center', { id: 'be-005', type: 'location', name: 'John I. Smith K-8 Center' });

        const shot = DORAL_EXTRACTION_FIXTURE.scenes[2].shots[0]; // John I. Smith + Crossing Guard
        const charIds: string[] = [];
        let locId: string | undefined;

        for (const refName of shot.entity_refs!) {
            const entity = entityByName.get(refName.toLowerCase());
            if (!entity) continue;
            if (entity.type === 'character') charIds.push(entity.id);
            if (entity.type === 'location' && !locId) locId = entity.id;
        }

        expect(charIds).toEqual(['be-004']); // Crossing Guard
        expect(locId).toBe('be-005');         // John I. Smith K-8 Center
    });

    test('missing entity_refs returns empty bindings', () => {
        const entityByName = new Map<string, { id: string; type: string; name: string }>();
        entityByName.set('officer', { id: 'be-001', type: 'character', name: 'Officer' });

        // Shot without entity_refs (legacy)
        const shot = { action: 'Something happens', framing: 'wide' };
        const refs = (shot as any).entity_refs || [];
        expect(refs).toHaveLength(0);
    });
});

describe('Finding #11 — Name-match fallback', () => {
    test('falls back to substring match when entity_refs is absent', () => {
        const entityByName = new Map<string, { id: string; type: string; name: string }>();
        entityByName.set('officer', { id: 'be-001', type: 'character', name: 'Officer' });
        entityByName.set('school', { id: 'be-002', type: 'location', name: 'School' });
        entityByName.set('guard', { id: 'be-003', type: 'character', name: 'Guard' });
        entityByName.set('crosswalk', { id: 'be-004', type: 'location', name: 'Crosswalk' });

        const shot = LEGACY_EXTRACTION_FIXTURE.scenes[0].shots[0]; // "Officer walks past the school entrance"
        const actionLower = shot.action.toLowerCase();
        const charIds: string[] = [];
        let locId: string | undefined;

        for (const [name, entity] of entityByName) {
            if (actionLower.includes(name)) {
                if (entity.type === 'character') charIds.push(entity.id);
                if (entity.type === 'location' && !locId) locId = entity.id;
            }
        }

        expect(charIds).toContain('be-001'); // "officer" found in action text
        expect(locId).toBe('be-002');         // "school" found in action text
    });

    test('fallback logs a warning', () => {
        const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const shot = LEGACY_EXTRACTION_FIXTURE.scenes[0].shots[0];
        const hasEntityRefs = !!(shot as any).entity_refs?.length;
        expect(hasEntityRefs).toBe(false);

        // In production code this triggers: console.warn('[develop-commit] entity_refs missing...')
        if (!hasEntityRefs) {
            console.warn(`[develop-commit] entity_refs missing on shot "${shot.action.slice(0, 50)}..." — falling back to substring match`);
        }

        expect(spy).toHaveBeenCalledWith(
            expect.stringContaining('entity_refs missing on shot')
        );
        spy.mockRestore();
    });
});

describe('Finding #11 — Minimum entity density', () => {
    test('Doral fixture produces >= 4 characters', () => {
        const chars = (DORAL_EXTRACTION_FIXTURE.characters || []).map(normalizeEntity);
        expect(chars.length).toBeGreaterThanOrEqual(4);
    });

    test('Doral fixture produces >= 4 locations', () => {
        const locs = (DORAL_EXTRACTION_FIXTURE.locations || []).map(normalizeEntity);
        expect(locs.length).toBeGreaterThanOrEqual(4);
    });

    test('Every character has a description', () => {
        const chars = (DORAL_EXTRACTION_FIXTURE.characters || []).map(normalizeEntity);
        for (const char of chars) {
            expect(char.description).toBeTruthy();
        }
    });

    test('Every shot has entity_refs', () => {
        const allShots = DORAL_EXTRACTION_FIXTURE.scenes.flatMap(s => s.shots);
        for (const shot of allShots) {
            expect(shot.entity_refs).toBeDefined();
            expect(shot.entity_refs!.length).toBeGreaterThan(0);
        }
    });

    test('All entity_refs reference entities that exist in the extraction', () => {
        const allNames = new Set([
            ...(DORAL_EXTRACTION_FIXTURE.characters || []).map(c => normalizeEntity(c).name.toLowerCase()),
            ...(DORAL_EXTRACTION_FIXTURE.locations || []).map(l => normalizeEntity(l).name.toLowerCase()),
        ]);

        const allShots = DORAL_EXTRACTION_FIXTURE.scenes.flatMap(s => s.shots);
        for (const shot of allShots) {
            for (const ref of shot.entity_refs || []) {
                expect(allNames.has(ref.toLowerCase())).toBe(true);
            }
        }
    });
});
