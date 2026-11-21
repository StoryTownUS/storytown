/* ═══════════════════════════════════════════════════════════════
   Story Town — Sync Logic Tests
   
   Tests the critical data sync paths:
   1. Schema adapters (Shot ↔ ShotRow round-trip)
   2. Project store CRUD (addShotRow, updateShotRow, etc.)
   3. Bible entity adapter (CharacterBible → BibleEntity)
   4. Scene revision flow (bumpSceneRevision → needs_review)
   
   Run: npx vitest run src/__tests__/sync-logic.test.ts
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '@/stores/project-store';
import { legacyShotToShotRow, shotRowToLegacyShot } from '@/lib/schema-adapters';
import { createShotRow, createScene, createBibleEntity } from '@/lib/schema';
import type { Shot } from '@/lib/types';

// ─── Helper: reset store between tests ───

function resetStore() {
    const store = useProjectStore.getState();
    store.newProject('Test Project');
}

function getStore() {
    return useProjectStore.getState();
}

// ══════════════════════════════════════════════════════════════
//  1. Schema Adapters — Round-trip integrity
// ══════════════════════════════════════════════════════════════

describe('Schema Adapters', () => {
    it('legacyShotToShotRow preserves all narrative fields', () => {
        const legacyShot: Shot = {
            shotNumber: 1,
            shotId: 'shot-1',
            sceneId: 'scene-1',
            beatLabel: 'Wide — Jake enters',
            beatType: 'hook',
            scriptText: 'Jake enters the room.',
            voiceover: 'He walked in slowly.',
            action: 'Jake pushes the door open',
            subjectDescription: 'A tired man in a leather jacket',
            setting: 'dimly lit apartment hallway',
            emotion: 'tense, amber light',
            visualPrompt: 'A tired man pushes open a door in a dimly lit hallway',
            durationSeconds: 4,
            grammarLock: { framing: 'wide', angle: 'eye-level', locked: true },
        };

        const row = legacyShotToShotRow(legacyShot, 'sc-test');

        expect(row.id).toBe('shot-1');
        expect(row.beatLabel).toBe('Wide — Jake enters');
        expect(row.beatType).toBe('hook');
        expect(row.scriptText).toBe('Jake enters the room.');
        expect(row.voiceover).toBe('He walked in slowly.');
        expect(row.subjectDescription).toBe('A tired man in a leather jacket');
        expect(row.setting).toBe('dimly lit apartment hallway');
        expect(row.emotion).toBe('tense, amber light');
        expect(row.prompt).toBe('A tired man pushes open a door in a dimly lit hallway');
        expect(row.durationSeconds).toBe(4);
        expect(row.grammarLock?.framing).toBe('wide');
    });

    it('shotRowToLegacyShot round-trips without data loss', () => {
        const original: Shot = {
            shotNumber: 3,
            shotId: 'shot-3',
            beatLabel: 'CU — Jake reacts',
            beatType: 'body',
            scriptText: 'Jake stares in disbelief.',
            voiceover: '',
            action: 'Jake stares at the letter',
            subjectDescription: 'Close-up on Jake\'s face',
            setting: 'kitchen table',
            emotion: 'shock, cold blue light',
            visualPrompt: 'Close-up of a shocked man reading a letter at a kitchen table',
            durationSeconds: 3,
            grammarLock: { framing: 'close-up', angle: 'eye-level', locked: true },
        };

        const row = legacyShotToShotRow(original, 'sc-test');
        const roundTripped = shotRowToLegacyShot(row);

        expect(roundTripped.beatLabel).toBe(original.beatLabel);
        expect(roundTripped.beatType).toBe(original.beatType);
        expect(roundTripped.scriptText).toBe(original.scriptText);
        expect(roundTripped.voiceover).toBe(original.voiceover);
        expect(roundTripped.action).toBe(original.action);
        expect(roundTripped.subjectDescription).toBe(original.subjectDescription);
        expect(roundTripped.setting).toBe(original.setting);
        expect(roundTripped.emotion).toBe(original.emotion);
        expect(roundTripped.visualPrompt).toBe(original.visualPrompt);
        expect(roundTripped.durationSeconds).toBe(original.durationSeconds);
    });

    it('shotRowToLegacyShot provides defaults for missing fields', () => {
        const row = createShotRow('sc-1', 0, 'Jake walks');
        const shot = shotRowToLegacyShot(row);

        expect(shot.beatLabel).toBe('Jake walks'); // falls back to action
        expect(shot.beatType).toBe('body'); // default
        expect(shot.scriptText).toBe('Jake walks'); // falls back to action
        expect(shot.voiceover).toBe('');
        expect(shot.setting).toBe('');
        expect(shot.emotion).toBe('');
    });
});

// ══════════════════════════════════════════════════════════════
//  2. Project Store — CRUD operations
// ══════════════════════════════════════════════════════════════

describe('Project Store CRUD', () => {
    beforeEach(resetStore);

    it('addScene creates a scene and returns it', () => {
        const store = getStore();
        const scene = store.addScene('EXT. PARK - DAY');

        expect(scene.id).toBeTruthy();
        expect(scene.heading).toBe('EXT. PARK - DAY');
        expect(scene.location).toBe('PARK');
        expect(scene.timeOfDay).toBe('DAY');
        expect(getStore().project!.scenes).toHaveLength(1);
    });

    it('addShotRow creates a shot with all fields', () => {
        const store = getStore();
        const scene = store.addScene('INT. ROOM - NIGHT');
        const shot = store.addShotRow(scene.id, 'Jake enters', {
            beatLabel: 'Wide — Enter',
            emotion: 'tense',
            grammarLock: { framing: 'wide', angle: 'low-angle', locked: true },
        });

        expect(shot.action).toBe('Jake enters');
        expect(shot.beatLabel).toBe('Wide — Enter');
        expect(shot.emotion).toBe('tense');
        expect(shot.grammarLock?.framing).toBe('wide');
        expect(shot.sceneId).toBe(scene.id);
    });

    it('updateShotRow updates specific fields without overwriting others', () => {
        const store = getStore();
        const scene = store.addScene('INT. ROOM - DAY');
        const shot = store.addShotRow(scene.id, 'Jake sits', {
            beatLabel: 'MCU — Sit',
            emotion: 'calm',
        });

        store.updateShotRow(shot.id, { emotion: 'nervous', imageUrl: 'http://img.test/1.png' });

        const updated = getStore().project!.shotRows.find((sr) => sr.id === shot.id)!;
        expect(updated.emotion).toBe('nervous');
        expect(updated.imageUrl).toBe('http://img.test/1.png');
        expect(updated.beatLabel).toBe('MCU — Sit'); // untouched
        expect(updated.action).toBe('Jake sits'); // untouched
    });

    it('addBibleEntity with overrides preserves stable ID', () => {
        const store = getStore();
        const entity = store.addBibleEntity('character', 'JAKE', 'A tired detective', {
            id: 'char-jake-stable',
            imageUrl: 'http://img.test/jake.png',
            age: '35',
            wardrobe: 'leather jacket',
        });

        expect(entity.id).toBe('char-jake-stable');
        expect(entity.imageUrl).toBe('http://img.test/jake.png');
        expect(entity.age).toBe('35');
        expect(entity.wardrobe).toBe('leather jacket');
        expect(entity.name).toBe('JAKE');
    });
});

// ══════════════════════════════════════════════════════════════
//  3. Scene Revision — needs_review flagging
// ══════════════════════════════════════════════════════════════

describe('Scene Revision Flow', () => {
    beforeEach(resetStore);

    it('bumpSceneRevision flags linked shots as needs_review', () => {
        const store = getStore();
        const scene = store.addScene('EXT. WOODS - DAY');
        
        // Add 2 shots linked to this scene
        const shot1 = store.addShotRow(scene.id, 'Jake walks');
        const shot2 = store.addShotRow(scene.id, 'Jake stops');

        // Both should be synced initially
        expect(shot1.screenplaySyncStatus).toBe('synced');
        expect(shot2.screenplaySyncStatus).toBe('synced');

        // Bump the scene's revision (simulates screenplay edit)
        store.bumpSceneRevision(scene.id);

        // Both shots should now be needs_review
        const updatedShots = getStore().project!.shotRows;
        expect(updatedShots.find((s) => s.id === shot1.id)!.screenplaySyncStatus).toBe('needs_review');
        expect(updatedShots.find((s) => s.id === shot2.id)!.screenplaySyncStatus).toBe('needs_review');

        // Scene revision should have incremented
        const updatedScene = getStore().project!.scenes.find((s) => s.id === scene.id)!;
        expect(updatedScene.revision).toBe(2);
    });

    it('shots in other scenes are not affected by revision bump', () => {
        const store = getStore();
        const scene1 = store.addScene('EXT. WOODS - DAY');
        const scene2 = store.addScene('INT. CABIN - NIGHT');
        
        const shot1 = store.addShotRow(scene1.id, 'Jake walks');
        const shot2 = store.addShotRow(scene2.id, 'Elena reads');

        store.bumpSceneRevision(scene1.id);

        const shots = getStore().project!.shotRows;
        expect(shots.find((s) => s.id === shot1.id)!.screenplaySyncStatus).toBe('needs_review');
        expect(shots.find((s) => s.id === shot2.id)!.screenplaySyncStatus).toBe('synced'); // unaffected
    });
});

// ══════════════════════════════════════════════════════════════
//  4. Schema Factory Functions
// ══════════════════════════════════════════════════════════════

describe('Schema Factories', () => {
    it('createScene parses heading correctly', () => {
        const scene = createScene('EXT. DOWNTOWN SQUARE - NIGHT', 0);
        expect(scene.location).toBe('DOWNTOWN SQUARE');
        expect(scene.timeOfDay).toBe('NIGHT');
        expect(scene.revision).toBe(1);
    });

    it('createShotRow applies opts overrides', () => {
        const row = createShotRow('sc-1', 2, 'Action text', {
            shotFraming: 'WS',
            prompt: 'A wide shot of the scene',
            status: 'approved',
        });
        expect(row.shotFraming).toBe('WS');
        expect(row.prompt).toBe('A wide shot of the scene');
        expect(row.status).toBe('approved');
        expect(row.order).toBe(2);
    });

    it('createBibleEntity generates unique IDs', () => {
        const e1 = createBibleEntity('character', 'Jake');
        const e2 = createBibleEntity('character', 'Elena');
        expect(e1.id).not.toBe(e2.id);
        expect(e1.type).toBe('character');
        expect(e2.name).toBe('Elena');
    });
});
