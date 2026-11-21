/* ═══════════════════════════════════════════════════════════════
   Coverage C9 fix 5a: tests for setPlaysForMoment store action.
   Tests: (1) setPlaysForMoment saves the pick,
          (2) middle-of-span line works (coverage spans lines 1-3, pick on line 2),
          (3) reset to first (shotId = null) clears the pick.
   PURE: no React, no AI, no network.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useProjectStore } from '@/stores/project-store';
import type { Project } from '@/lib/schema';
import type { SceneCoverage } from '@/lib/coverage/model';
import { pickShotForMoment } from '@/lib/assistant-director/ad-coverage-tools';

// The AD door reads the screenplay through coverage-actions; give it one scene with three script lines.
const script = vi.hoisted(() => ({
    sceneId: 'scene-1',
    number: 1,
    heading: 'INT. TEST - DAY',
    lines: [
        { id: 'line-1', type: 'scene-heading', text: 'INT. TEST - DAY' },
        { id: 'line-2', type: 'action', text: 'Viola tunes.' },
        { id: 'line-3', type: 'action', text: 'The hall goes quiet.' },
    ],
}));
vi.mock('@/components/coverage/coverage-actions', () => ({
    currentSceneScripts: () => [script],
    sceneScriptOf: (id: string) => {
        if (id !== script.sceneId) throw new Error('not in the screenplay right now.');
        return script;
    },
}));

/** Helper: make a minimal Project with a scene and shots. */
function makeProject(sceneId: string, shotRows: any[]): Project {
    return {
        id: 'test-project',
        name: 'Test Project',
        writtenBy: 'Test User',
        userId: 'test-user',
        scenes: [{ id: sceneId, heading: 'INT. TEST - DAY' }],
        shotRows,
        coverage: {},
        bibleEntities: [],
        transitionClips: [],
        binAssets: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
    } as Project;
}

/** Helper: make a ShotRow with minimal fields. */
function makeShot(id: string, order: number, sceneId: string, prompt?: string): any {
    return {
        id,
        sceneId,
        order,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        userId: 'test-user',
        prompt: prompt ?? '',
        negativePrompt: null,
        model: null,
        job: null,
        resolution: null,
        aspect: null,
        seed: null,
        steps: null,
        guidance: null,
        strength: null,
        controlNets: [],
        loras: [],
        frameExport: null,
        duration: null,
        durationAuto: true,
        refImages: [],
        audioKey: null,
        wired: { audioKey: null },
        metadata: null,
    };
}

/** Helper: make a SceneCoverage with playsBySceneLine. */
function makeSceneCoverage(sceneId: string, playsBySceneLine?: Record<string, string | null>): SceneCoverage {
    return {
        sceneId,
        floorPlan: { id: `plan-${sceneId}`, walls: [], actors: [] },
        setups: [],
        lines: [],
        actorPositions: {},
        playsBySceneLine: playsBySceneLine ?? {},
    };
}

describe('setPlaysForMoment', () => {
    beforeEach(() => {
        // Reset store state before each test
        useProjectStore.setState({ project: null });
    });

    it('saves the pick for a script line', () => {
        const sceneId = 'scene-1';
        const scriptLineId = 'line-1';
        const shotId = 'shot-a';
        
        const shots = [makeShot('shot-a', 1, sceneId, 'Wide master')];
        const project = makeProject(sceneId, shots);
        project.coverage![sceneId] = makeSceneCoverage(sceneId, {});
        
        useProjectStore.setState({ project });
        
        // Call setPlaysForMoment directly
        useProjectStore.getState().setPlaysForMoment(sceneId, scriptLineId, shotId);
        
        // Verify the pick was saved
        const updatedProject = useProjectStore.getState().project;
        expect(updatedProject?.coverage?.[sceneId]?.playsBySceneLine?.[scriptLineId]).toBe(shotId);
    });

    it('middle-of-span line works (coverage spans lines 1-3, pick on line 2)', () => {
        const sceneId = 'scene-1';
        const scriptLineId = 'line-2'; // Middle of span
        const shotId = 'shot-a';
        
        const shots = [makeShot('shot-a', 1, sceneId, 'Wide master')];
        const project = makeProject(sceneId, shots);
        
        // Coverage spans lines 1-3 with existing picks
        project.coverage![sceneId] = makeSceneCoverage(sceneId, {
            'line-1': shotId,
            'line-2': null,   // This line should use default (first in Muybridge order)
            'line-3': shotId,
        });
        
        useProjectStore.setState({ project });
        
        // Pick shot for middle line
        useProjectStore.getState().setPlaysForMoment(sceneId, scriptLineId, shotId);
        
        // Verify the pick was saved for the middle line
        const updatedProject = useProjectStore.getState().project;
        expect(updatedProject?.coverage?.[sceneId]?.playsBySceneLine?.[scriptLineId]).toBe(shotId);
    });

    it('reset to first (shotId = null) clears the pick', () => {
        const sceneId = 'scene-1';
        const scriptLineId = 'line-1';
        const shotId = 'shot-a';
        
        const shots = [makeShot('shot-a', 1, sceneId, 'Wide master')];
        const project = makeProject(sceneId, shots);
        project.coverage![sceneId] = makeSceneCoverage(sceneId, {
            [scriptLineId]: shotId,
        });
        
        useProjectStore.setState({ project });
        
        // Reset by passing null
        useProjectStore.getState().setPlaysForMoment(sceneId, scriptLineId, null);
        
        // Verify the pick was cleared (null means use default)
        const updatedProject = useProjectStore.getState().project;
        expect(updatedProject?.coverage?.[sceneId]?.playsBySceneLine?.[scriptLineId]).toBeNull();
    });

    it('unknown shot throws, nothing saved', () => {
        const sceneId = 'scene-1';
        const scriptLineId = 'line-1';
        const unknownShotId = 'shot-unknown';
        
        const shots = [makeShot('shot-a', 1, sceneId, 'Wide master')];
        const project = makeProject(sceneId, shots);
        project.coverage![sceneId] = makeSceneCoverage(sceneId, {});
        
        useProjectStore.setState({ project });
        
        // Try to pick a shot that doesn't exist - should throw
        expect(() => {
            useProjectStore.getState().setPlaysForMoment(sceneId, scriptLineId, unknownShotId);
        }).toThrow();
        
        // Verify nothing was saved
        const updatedProject = useProjectStore.getState().project;
        expect(updatedProject?.coverage?.[sceneId]?.playsBySceneLine?.[scriptLineId]).toBeUndefined();
    });

    it('a validScriptLineIds list without the line → throws, nothing saved', () => {
        const project = makeProject('scene-1', [makeShot('shot-a', 1, 'scene-1')]);
        project.coverage!['scene-1'] = makeSceneCoverage('scene-1', {});
        useProjectStore.setState({ project });
        expect(() =>
            useProjectStore.getState().setPlaysForMoment('scene-1', 'line-gone', 'shot-a', ['line-1', 'line-2']),
        ).toThrow(/Unknown script line/);
        expect(useProjectStore.getState().project?.coverage?.['scene-1']?.playsBySceneLine).toEqual({});
    });
});

describe('pickShotForMoment (AD door) = the click (store door)', () => {
    const seed = () => {
        const project = makeProject('scene-1', [makeShot('shot-a', 1, 'scene-1'), makeShot('shot-b', 2, 'scene-1')]);
        project.coverage!['scene-1'] = makeSceneCoverage('scene-1', {});
        useProjectStore.setState({ project });
    };
    const plays = () => useProjectStore.getState().project?.coverage?.['scene-1']?.playsBySceneLine;

    it('saves the SAME playsBySceneLine value as a direct setPlaysForMoment call', async () => {
        seed();
        useProjectStore.getState().setPlaysForMoment('scene-1', 'line-2', 'shot-b', script.lines.map((l) => l.id));
        const direct = structuredClone(plays());

        seed();
        const res = await pickShotForMoment.run({ scene: 'scene-1', line: 'line-2', shot: 'shot-b' });
        expect(res.ok).toBe(true);
        expect(plays()).toEqual(direct);
        expect(plays()).toEqual({ 'line-2': 'shot-b' });
    });

    it('a line id NOT in the script → fail text, nothing saved', async () => {
        seed();
        const res = await pickShotForMoment.run({ scene: '1', line: 'line-nope', shot: 'shot-a' });
        expect(res.ok).toBe(false);
        expect(res.message).toMatch(/no script line/i);
        expect(plays()).toEqual({});
    });
});
