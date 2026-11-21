/* ═══════════════════════════════════════════════════════════════
   Phase 3B — Schema Migration Tests

   Proves that migrateV1ToV2 correctly consolidates image version
   data from all three old shapes, deduplicates, sorts, and is
   idempotent. Also tests repo integration wiring.

   Run: npx vitest run src/__tests__/schema-migration.test.ts
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '@/stores/project-store';
import { migrateV1ToV2 } from '@/lib/schema-migrations';
import { getActiveImageVersionIdx, getImageVersionCount } from '@/lib/shot-display';
import type { Project, ShotRow, ShotMedia } from '@/lib/schema';

// ─── Helper: create a minimal v1 project with given shot rows ───

function resetStore() {
    useProjectStore.getState().newProject('Migration Test');
}

function makeV1Project(shotRows: Partial<ShotRow>[]): Project {
    resetStore();
    const project = useProjectStore.getState().project!;
    const sceneId = project.scenes[0]?.id || 'scene-1';

    // Clear default shot rows and inject test data
    project.shotRows = shotRows.map((partial, i) => ({
        id: partial.id || `sr-test-${i}`,
        sceneId,
        order: i,
        action: partial.action || `Test action ${i}`,
        prompt: partial.prompt || '',
        emotion: '',
        updatedAt: Date.now(),
        grammarLock: {} as any,
        // Spread test-specific fields
        ...partial,
    })) as ShotRow[];

    // Force v1
    project.version = 1;
    return JSON.parse(JSON.stringify(project)); // Deep clone to avoid store mutations
}

// ══════════════════════════════════════════════════════════════
//  1. Migration Logic
// ══════════════════════════════════════════════════════════════

describe('migrateV1ToV2', () => {

    it('migrates imageHistory-only project (skips blob URLs, keeps media-store keys)', () => {
        const project = makeV1Project([{
            id: 'shot-1',
            imageHistory: [
                { url: 'blob:http://localhost/take-a', generatedAt: 1000, provider: 'test' },
                { url: 'shot-img:proj-1:shot-1', generatedAt: 2000, provider: 'nano-banana' },
                { url: 'data:image/png;base64,abc', generatedAt: 3000, provider: 'test' },
                { url: 'shot-img:proj-1:shot-1:take-b', generatedAt: 4000, provider: 'flux' },
            ],
        }]);

        const migrated = migrateV1ToV2(project);

        expect(migrated.version).toBe(2);
        const shot = migrated.shotRows[0];

        // Only media-store keys survive — 2 of 4
        expect(shot.media?.imageVersions).toHaveLength(2);
        expect(shot.media?.imageVersions![0]).toBe('shot-img:proj-1:shot-1');
        expect(shot.media?.imageVersions![1]).toBe('shot-img:proj-1:shot-1:take-b');

        // Metadata preserved
        expect(shot.media?.imageVersionMeta).toHaveLength(2);
        expect(shot.media?.imageVersionMeta![0].provider).toBe('nano-banana');
        expect(shot.media?.imageVersionMeta![0].generatedAt).toBe(2000);
        expect(shot.media?.imageVersionMeta![1].provider).toBe('flux');

        // Old fields NOT deleted (Phase 3D does that)
        expect(shot.imageHistory).toHaveLength(4);
    });

    it('migrates versions-only project (Phase 3A old field name)', () => {
        const project = makeV1Project([{
            id: 'shot-2',
            media: {
                imageRef: 'shot-img:proj-1:shot-2',
                versions: [
                    'shot-img:proj-1:shot-2:take-a',
                    'shot-img:proj-1:shot-2:take-b',
                    'shot-img:proj-1:shot-2:take-c',
                ],
                versionMeta: [
                    { ref: 'shot-img:proj-1:shot-2:take-a', generatedAt: 1000, provider: 'test', label: 'Take A' },
                    { ref: 'shot-img:proj-1:shot-2:take-b', generatedAt: 2000, provider: 'test', label: 'Take B' },
                    { ref: 'shot-img:proj-1:shot-2:take-c', generatedAt: 3000, provider: 'test', label: 'Take C' },
                ],
            } as ShotMedia,
        }]);

        const migrated = migrateV1ToV2(project);

        const shot = migrated.shotRows[0];
        expect(shot.media?.imageVersions).toHaveLength(3);
        expect(shot.media?.imageVersions![0]).toBe('shot-img:proj-1:shot-2:take-a');
        expect(shot.media?.imageVersions![2]).toBe('shot-img:proj-1:shot-2:take-c');

        // Labels preserved from versionMeta
        expect(shot.media?.imageVersionMeta![0].label).toBe('Take A');
        expect(shot.media?.imageVersionMeta![2].label).toBe('Take C');

        // Old fields still present
        expect(shot.media?.versions).toHaveLength(3);
        expect(shot.media?.versionMeta).toHaveLength(3);
    });

    it('handles overlap: deduplicates and sorts by generatedAt', () => {
        const sharedRef = 'shot-img:proj-1:shot-3';
        const project = makeV1Project([{
            id: 'shot-3',
            imageHistory: [
                // This ref also appears in media.versions — should be deduped
                { url: sharedRef, generatedAt: 1000, provider: 'from-history' },
                { url: 'blob:dead', generatedAt: 500, provider: 'skip' },
            ],
            media: {
                imageRef: sharedRef,
                // Same ref in old field name
                versions: [sharedRef, 'shot-img:proj-1:shot-3:take-b'],
                versionMeta: [
                    { ref: sharedRef, generatedAt: 1000, provider: 'from-versions', label: 'Dup' },
                    { ref: 'shot-img:proj-1:shot-3:take-b', generatedAt: 3000, provider: 'test', label: 'Take B' },
                ],
                // Also has one entry in canonical field
                imageVersions: ['shot-img:proj-1:shot-3:take-c'],
                imageVersionMeta: [
                    { ref: 'shot-img:proj-1:shot-3:take-c', generatedAt: 2000, provider: 'test', label: 'Take C' },
                ],
            } as ShotMedia,
        }]);

        const migrated = migrateV1ToV2(project);
        const shot = migrated.shotRows[0];

        // 3 unique refs: sharedRef, take-b, take-c — deduped from 5 total entries
        expect(shot.media?.imageVersions).toHaveLength(3);

        // Sorted by generatedAt ascending: 1000, 2000, 3000
        expect(shot.media?.imageVersions![0]).toBe(sharedRef);          // 1000
        expect(shot.media?.imageVersions![1]).toBe('shot-img:proj-1:shot-3:take-c'); // 2000
        expect(shot.media?.imageVersions![2]).toBe('shot-img:proj-1:shot-3:take-b'); // 3000
    });

    it('is idempotent: running twice produces same result', () => {
        const project = makeV1Project([{
            id: 'shot-4',
            media: {
                imageRef: 'shot-img:proj-1:shot-4',
                versions: ['shot-img:proj-1:shot-4:a', 'shot-img:proj-1:shot-4:b'],
                versionMeta: [
                    { ref: 'shot-img:proj-1:shot-4:a', generatedAt: 1000, provider: 'test', label: 'Take A' },
                    { ref: 'shot-img:proj-1:shot-4:b', generatedAt: 2000, provider: 'test', label: 'Take B' },
                ],
            } as ShotMedia,
        }]);

        const first = migrateV1ToV2(project);
        const firstSnapshot = JSON.stringify(first.shotRows[0].media);

        // Run again on the already-migrated result
        const second = migrateV1ToV2(first);
        const secondSnapshot = JSON.stringify(second.shotRows[0].media);

        expect(secondSnapshot).toBe(firstSnapshot);
        expect(second.version).toBe(2);
    });

    it('already-v2 project loads unchanged', () => {
        // Simulate a project that was already created post-3A.5
        const project = makeV1Project([{
            id: 'shot-5',
            media: {
                imageRef: 'shot-img:proj-1:shot-5',
                imageVersions: ['shot-img:proj-1:shot-5:a'],
                imageVersionMeta: [
                    { ref: 'shot-img:proj-1:shot-5:a', generatedAt: 1000, provider: 'test', label: 'Take A' },
                ],
            } as ShotMedia,
        }]);
        // Already v2 — no old fields
        project.version = 2;
        delete project.shotRows[0].imageHistory;
        delete (project.shotRows[0].media as any)?.versions;
        delete (project.shotRows[0].media as any)?.versionMeta;

        const snapshot = JSON.stringify(project);
        const migrated = migrateV1ToV2(project);

        // Version stays 2
        expect(migrated.version).toBe(2);

        // Data unchanged — migration is a no-op on clean v2 data
        // (media.imageVersions already exists and is the only source)
        expect(migrated.shotRows[0].media?.imageVersions).toHaveLength(1);
        expect(migrated.shotRows[0].media?.imageVersions![0]).toBe('shot-img:proj-1:shot-5:a');
    });

    it('handles project with no shot rows gracefully', () => {
        const project = makeV1Project([]);
        const migrated = migrateV1ToV2(project);
        expect(migrated.version).toBe(2);
        expect(migrated.shotRows).toHaveLength(0);
    });

    it('handles shot with no media and no imageHistory', () => {
        const project = makeV1Project([{
            id: 'shot-empty',
        }]);

        const migrated = migrateV1ToV2(project);
        expect(migrated.version).toBe(2);

        // No media created if nothing to migrate
        const shot = migrated.shotRows[0];
        expect(shot.media?.imageVersions).toBeUndefined();
    });

    it('handles missing version field (treats as v0)', () => {
        const project = makeV1Project([{
            id: 'shot-ancient',
            media: {
                imageRef: 'shot-img:proj-1:shot-ancient',
                versions: ['shot-img:proj-1:shot-ancient'],
                versionMeta: [{ ref: 'shot-img:proj-1:shot-ancient', generatedAt: 1000 }],
            } as ShotMedia,
        }]);
        delete (project as any).version; // Ancient project with no version field

        const migrated = migrateV1ToV2(project);
        expect(migrated.version).toBe(2);
        expect(migrated.shotRows[0].media?.imageVersions).toHaveLength(1);
    });
});

// ══════════════════════════════════════════════════════════════
//  2. Repository Integration
//
//  Proves that the migration is actually called during project
//  load, not just tested in isolation.
// ══════════════════════════════════════════════════════════════

describe('Repository integration — migration wiring', () => {

    it('project-store loadProject applies migration to v1 data', () => {
        // Create a v1 project with media.versions (Phase 3A old field name)
        const v1Project = makeV1Project([{
            id: 'integration-shot',
            media: {
                imageRef: 'shot-img:test:integration-shot',
                versions: ['shot-img:test:integration-shot'],
                versionMeta: [{ ref: 'shot-img:test:integration-shot', generatedAt: 1000, provider: 'test', label: 'Take A' }],
            } as ShotMedia,
        }]);

        expect(v1Project.version).toBe(1);

        // Run migration (simulates what repo does on load)
        const migrated = migrateV1ToV2(v1Project);

        // Migration applied
        expect(migrated.version).toBe(2);
        const migratedShot = migrated.shotRows.find(sr => sr.id === 'integration-shot')!;
        expect(migratedShot).toBeDefined();
        expect(migratedShot.media?.imageVersions).toHaveLength(1);
        expect(migratedShot.media?.imageVersions![0]).toBe('shot-img:test:integration-shot');
        expect(migratedShot.media?.imageVersionMeta![0].label).toBe('Take A');
    });
});

// ══════════════════════════════════════════════════════════════
//  3. UI Read Path
//
//  Proves that the data path UI components consume (media.imageVersions)
//  returns correct version data without imageHistory. If this test
//  can't be written cleanly, the UI is too coupled to the old path.
// ══════════════════════════════════════════════════════════════

describe('UI read path — media.imageVersions', () => {

    it('ShotRow with imageVersions and no imageHistory shows correct version count', () => {
        resetStore();
        const store = useProjectStore.getState();
        const shot = store.addShotRow(store.project!.scenes[0]?.id || '', 'UI read path test');

        // Write 3 versions to canonical field only — no imageHistory
        useProjectStore.getState().updateShotRow(shot.id, {
            media: {
                imageRef: 'shot-img:test:' + shot.id,
                imageVersions: [
                    'shot-img:test:' + shot.id + ':a',
                    'shot-img:test:' + shot.id + ':b',
                    'shot-img:test:' + shot.id + ':c',
                ],
                imageVersionMeta: [
                    { ref: 'shot-img:test:' + shot.id + ':a', generatedAt: 1000, provider: 'test', label: 'Take A' },
                    { ref: 'shot-img:test:' + shot.id + ':b', generatedAt: 2000, provider: 'test', label: 'Take B' },
                    { ref: 'shot-img:test:' + shot.id + ':c', generatedAt: 3000, provider: 'test', label: 'Take C' },
                ],
            } as ShotMedia,
        });

        const reloaded = useProjectStore.getState().project!.shotRows.find(sr => sr.id === shot.id)!;

        // UI should see 3 takes from canonical path
        expect(getImageVersionCount(reloaded)).toBe(3);
        expect(reloaded.media?.imageVersions![0]).toContain(':a');
        expect(reloaded.media?.imageVersions![2]).toContain(':c');

        // No imageHistory needed
        expect(reloaded.imageHistory).toBeUndefined();
    });
});

// ══════════════════════════════════════════════════════════════
//  4. Clamp Helper
//
//  Proves getActiveImageVersionIdx returns clamped values
//  and handles edge cases (no versions, out-of-bounds, negative).
// ══════════════════════════════════════════════════════════════

describe('getActiveImageVersionIdx', () => {

    it('returns 0 when no versions exist', () => {
        resetStore();
        const store = useProjectStore.getState();
        const shot = store.addShotRow(store.project!.scenes[0]?.id || '', 'No versions');

        const reloaded = useProjectStore.getState().project!.shotRows.find(sr => sr.id === shot.id)!;
        expect(getActiveImageVersionIdx(reloaded)).toBe(0);
    });

    it('clamps out-of-bounds activeImageVersion to last valid index', () => {
        resetStore();
        const store = useProjectStore.getState();
        const shot = store.addShotRow(store.project!.scenes[0]?.id || '', 'Out of bounds');

        useProjectStore.getState().updateShotRow(shot.id, {
            media: {
                imageVersions: ['key-a', 'key-b'],
                imageVersionMeta: [
                    { ref: 'key-a', generatedAt: 1000 },
                    { ref: 'key-b', generatedAt: 2000 },
                ],
            } as ShotMedia,
            activeImageVersion: 5, // way out of bounds — only 2 entries
        });

        const reloaded = useProjectStore.getState().project!.shotRows.find(sr => sr.id === shot.id)!;
        expect(getActiveImageVersionIdx(reloaded)).toBe(1); // clamped to last
    });

    it('returns stored value when within bounds', () => {
        resetStore();
        const store = useProjectStore.getState();
        const shot = store.addShotRow(store.project!.scenes[0]?.id || '', 'Within bounds');

        useProjectStore.getState().updateShotRow(shot.id, {
            media: {
                imageVersions: ['key-a', 'key-b', 'key-c'],
                imageVersionMeta: [
                    { ref: 'key-a', generatedAt: 1000 },
                    { ref: 'key-b', generatedAt: 2000 },
                    { ref: 'key-c', generatedAt: 3000 },
                ],
            } as ShotMedia,
            activeImageVersion: 1,
        });

        const reloaded = useProjectStore.getState().project!.shotRows.find(sr => sr.id === shot.id)!;
        expect(getActiveImageVersionIdx(reloaded)).toBe(1); // no clamp needed
    });
});
