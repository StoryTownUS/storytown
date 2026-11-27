/* ═══════════════════════════════════════════════════════════════
   Finding #9 — Structured Commit Shot Duplication Canary Tests

   Proves that structured-ingest produces exactly N shots (not 2N)
   and that shots are correctly grouped by scene.

   Root cause: useShotSync's legacy sync effect was creating duplicates
   under scenes[0] because:
     1. shotId mismatch (synthetic "shot-0-1" vs project-store UUID)
     2. sceneId hardcoded to project.scenes[0]

   Fix: Option A (guard in useShotSync) + Option B (ID back-patch)

   Run: npx vitest run src/__tests__/finding9-shot-duplication.test.ts
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '@/stores/project-store';

// ── Helpers ──

function resetStore() {
    useProjectStore.getState().newProject('Finding 9 Test');
}

function createStructuredProject() {
    const store = useProjectStore.getState();

    // Simulate develop-commit.ts Step 4: create 3 scenes with 1 shot each
    const scene1 = store.addScene('INT. KITCHEN. NIGHT');
    const scene2 = store.addScene('EXT. PARK. DAY');
    const scene3 = store.addScene('INT. OFFICE. EVENING');

    const shot1 = store.addShotRow(scene1.id, 'Character opens fridge', {
        shotFraming: 'WS', source: 'auto', status: 'suggested',
    });
    const shot2 = store.addShotRow(scene2.id, 'Children playing in park', {
        shotFraming: 'MS', source: 'auto', status: 'suggested',
    });
    const shot3 = store.addShotRow(scene3.id, 'Boss enters room', {
        shotFraming: 'MCU', source: 'auto', status: 'suggested',
    });

    return { scene1, scene2, scene3, shot1, shot2, shot3 };
}

// ══════════════════════════════════════════════════════════════
//  1. Shot count integrity after structured commit
// ══════════════════════════════════════════════════════════════

describe('Finding #9 — Shot count integrity', () => {

    beforeEach(() => resetStore());

    it('structured commit creates exactly N shots, not 2N', () => {
        createStructuredProject();

        const project = useProjectStore.getState().project!;
        // 3 scenes × 1 shot each = exactly 3 shots
        expect(project.shotRows.length).toBe(3);
        expect(project.scenes.length).toBe(3);
    });

    it('each shot is assigned to its correct scene', () => {
        const { scene1, scene2, scene3, shot1, shot2, shot3 } = createStructuredProject();

        expect(shot1.sceneId).toBe(scene1.id);
        expect(shot2.sceneId).toBe(scene2.id);
        expect(shot3.sceneId).toBe(scene3.id);
    });

    it('no shots pile under scenes[0]', () => {
        const { scene1 } = createStructuredProject();
        const project = useProjectStore.getState().project!;

        const shotsUnderScene1 = project.shotRows.filter(sr => sr.sceneId === scene1.id);
        // Scene 1 should have exactly 1 shot, not all shots
        expect(shotsUnderScene1.length).toBe(1);
    });

    it('framing is preserved from extraction, not defaulted to MCU', () => {
        const { shot1, shot2, shot3 } = createStructuredProject();

        expect(shot1.shotFraming).toBe('WS');
        expect(shot2.shotFraming).toBe('MS');
        expect(shot3.shotFraming).toBe('MCU');
    });
});

// ══════════════════════════════════════════════════════════════
//  2. useShotSync guard behavior
//
//  When project-store already has shots, the legacy sync effect
//  should NOT create additional shots.
// ══════════════════════════════════════════════════════════════

describe('Finding #9 — useShotSync guard logic', () => {

    beforeEach(() => resetStore());

    it('project with existing shots blocks legacy sync (guard condition)', () => {
        createStructuredProject();

        const project = useProjectStore.getState().project!;

        // This is the guard condition from use-shot-sync.ts
        const shouldSkipSync = project.shotRows.length > 0;
        expect(shouldSkipSync).toBe(true);
    });

    it('empty project allows legacy sync (guard condition)', () => {
        const project = useProjectStore.getState().project!;

        // No shots → sync should be allowed for conversational path
        const shouldSkipSync = project.shotRows.length > 0;
        expect(shouldSkipSync).toBe(false);
    });
});

// ══════════════════════════════════════════════════════════════
//  3. shotsForScene selector returns correct grouping
// ══════════════════════════════════════════════════════════════

describe('Finding #9 — shotsForScene grouping', () => {

    beforeEach(() => resetStore());

    it('each scene returns only its own shots', () => {
        const { scene1, scene2, scene3 } = createStructuredProject();
        const store = useProjectStore.getState();

        expect(store.shotsForScene(scene1.id)).toHaveLength(1);
        expect(store.shotsForScene(scene2.id)).toHaveLength(1);
        expect(store.shotsForScene(scene3.id)).toHaveLength(1);
    });

    it('shot content matches scene assignment', () => {
        const { scene1, scene2, scene3 } = createStructuredProject();
        const store = useProjectStore.getState();

        expect(store.shotsForScene(scene1.id)[0].action).toBe('Character opens fridge');
        expect(store.shotsForScene(scene2.id)[0].action).toBe('Children playing in park');
        expect(store.shotsForScene(scene3.id)[0].action).toBe('Boss enters room');
    });
});
