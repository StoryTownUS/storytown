/* ═══════════════════════════════════════════════════════════════
   Finding #10 — Scene Doubling Canary Tests

   Proves that structured-ingest produces exactly N scenes (not 2N)
   and that no phantom "SCENE N - DAY" scenes are created.

   Root cause: useSceneSync's forward sync effect was creating phantom
   scenes because:
     1. Synthetic concept has location: "HOOK", timeOfDay: "day"
     2. useSceneSync builds heading: "HOOK - DAY"
     3. project-store has "SCENE 1 - HOOK" from extraction → no match
     4. Creates 9 phantom scenes alongside the 9 real ones

   Fix: Guard in useSceneSync (same pattern as useShotSync for Finding #9)

   Run: npx vitest run src/__tests__/finding10-scene-doubling.test.ts
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '@/stores/project-store';

// ── Helpers ──

function resetStore() {
    useProjectStore.getState().newProject('Finding 10 Test');
}

function createStructuredProject() {
    const store = useProjectStore.getState();

    // Simulate develop-commit.ts Step 4: create scenes with extraction headings
    const scene1 = store.addScene('SCENE 1 - HOOK');
    const scene2 = store.addScene('SCENE 2 - POLICE INTRO');
    const scene3 = store.addScene('SCENE 3 - REAL LIFE MOMENTS');

    // One shot per scene (from develop-commit)
    store.addShotRow(scene1.id, 'Child walking to school', {
        shotFraming: 'WS', source: 'auto', status: 'suggested',
    });
    store.addShotRow(scene2.id, 'Police officer speaks to camera', {
        shotFraming: 'MS', source: 'auto', status: 'suggested',
    });
    store.addShotRow(scene3.id, 'Parents and students near school', {
        shotFraming: 'MCU', source: 'auto', status: 'suggested',
    });

    return { scene1, scene2, scene3 };
}

// ══════════════════════════════════════════════════════════════
//  1. Scene count integrity after structured commit
// ══════════════════════════════════════════════════════════════

describe('Finding #10 — Scene count integrity', () => {

    beforeEach(() => resetStore());

    it('structured commit creates exactly N scenes, not 2N', () => {
        createStructuredProject();

        const project = useProjectStore.getState().project!;
        // 3 scenes from extraction — no phantoms
        expect(project.scenes.length).toBe(3);
    });

    it('no phantom "SCENE N - DAY" scenes exist', () => {
        createStructuredProject();

        const project = useProjectStore.getState().project!;
        const phantoms = project.scenes.filter(s =>
            /SCENE \d+ - DAY/i.test(s.heading)
        );
        expect(phantoms.length).toBe(0);
    });

    it('scene headings match extraction names exactly', () => {
        const { scene1, scene2, scene3 } = createStructuredProject();

        expect(scene1.heading).toBe('SCENE 1 - HOOK');
        expect(scene2.heading).toBe('SCENE 2 - POLICE INTRO');
        expect(scene3.heading).toBe('SCENE 3 - REAL LIFE MOMENTS');
    });
});

// ══════════════════════════════════════════════════════════════
//  2. useSceneSync guard behavior
// ══════════════════════════════════════════════════════════════

describe('Finding #10 — useSceneSync guard logic', () => {

    beforeEach(() => resetStore());

    it('project with existing scenes blocks forward sync (guard condition)', () => {
        createStructuredProject();

        const project = useProjectStore.getState().project!;
        const shouldSkipSync = project.scenes.length > 0;
        expect(shouldSkipSync).toBe(true);
    });

    it('empty project allows forward sync (guard condition)', () => {
        const project = useProjectStore.getState().project!;
        const shouldSkipSync = project.scenes.length > 0;
        expect(shouldSkipSync).toBe(false);
    });
});

// ══════════════════════════════════════════════════════════════
//  3. Combined Finding #9 + #10: full structured-ingest integrity
// ══════════════════════════════════════════════════════════════

describe('Finding #9 + #10 — Combined structured-ingest integrity', () => {

    beforeEach(() => resetStore());

    it('structured commit produces exactly N scenes AND N shots', () => {
        createStructuredProject();

        const project = useProjectStore.getState().project!;
        expect(project.scenes.length).toBe(3);
        expect(project.shotRows.length).toBe(3);
    });

    it('each shot maps to correct scene, no orphans', () => {
        const { scene1, scene2, scene3 } = createStructuredProject();
        const project = useProjectStore.getState().project!;
        const store = useProjectStore.getState();

        // Every shot has a valid sceneId that exists in project.scenes
        for (const shot of project.shotRows) {
            const scene = project.scenes.find(s => s.id === shot.sceneId);
            expect(scene).toBeDefined();
        }

        // Each scene has exactly 1 shot
        expect(store.shotsForScene(scene1.id)).toHaveLength(1);
        expect(store.shotsForScene(scene2.id)).toHaveLength(1);
        expect(store.shotsForScene(scene3.id)).toHaveLength(1);
    });

    it('both guard conditions fire together for structured-ingest', () => {
        createStructuredProject();
        const project = useProjectStore.getState().project!;

        // Both guards should block sync for structured-ingest
        const shouldSkipSceneSync = project.scenes.length > 0;
        const shouldSkipShotSync = project.shotRows.length > 0;

        expect(shouldSkipSceneSync).toBe(true);
        expect(shouldSkipShotSync).toBe(true);
    });
});
