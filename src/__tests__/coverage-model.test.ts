/* Coverage C2 (t_407d4ceb): saved Coverage data in the project.
   Setups + lines (dashed = proposed, solid = approved) + one spot per actor per scene,
   anchored to script line IDS. Pure model in src/lib/coverage/model.ts; the store slice in
   project-store.ts only calls it. */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

// node has no localStorage — give the store one
{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}

// A fake disk: saveProject writes JSON, loadProject reads it back (a real round trip).
const disk = new Map<string, string>();
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async (p: { id: string }) => { disk.set(p.id, JSON.stringify(p)); },
        loadProject: async (id: string) => { const s = disk.get(id); return s ? JSON.parse(s) : null; },
        deleteProject: async () => {},
        listProjectIds: async () => [...disk.keys()],
        listProjects: async () => [],
    }),
}));

import { useProjectStore } from '@/stores/project-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import {
    emptySceneCoverage, seedFromShots, addSetup, updateSetup, removeSetup,
    addLine, updateLine, removeLine, approveLine, setActorPosition, lineScriptChanged,
    linesWithScriptState, sceneFloorPlan, setupLabel, type CoverageLine, type SceneCoverage,
    withShotList, shotListNames,
} from '@/lib/coverage';
import { formatShotLabel } from '@/lib/shot-label';
import { HALL, SETUP_1A, SETUP_1B } from './coverage-fixture';

function klotho(): Project {
    const p = createProject('Klotho');
    const s1 = createScene('INT. HALL - NIGHT', 0); s1.id = 'scene-1';
    const s2 = createScene('EXT. STREET - DAY', 1); s2.id = 'scene-2';
    p.scenes = [s1, s2];
    p.shotRows = [
        createShotRow('scene-1', 0, 'The hall waits.', { id: 'shot-a', shotFraming: 'WS', focalLength: '24mm',
            characterIds: ['conductor'], sourceLineIds: ['l1'], sourceSentenceIndex: 0, sourceSentenceEndIndex: 1 }),
        createShotRow('scene-1', 1, 'He raises the baton.', { id: 'shot-b', shotFraming: 'MS', focalLength: '50mm',
            characterIds: ['conductor'], sourceLineIds: ['l2', 'l3'], sourceSentenceIndex: 0, sourceSentenceEndIndex: 2 }),
        createShotRow('scene-1', 2, 'Horns lift.', { id: 'shot-c', shotFraming: 'CU',
            characterIds: ['horns'] }),
        createShotRow('scene-2', 0, 'Rain.', { id: 'shot-z', shotFraming: 'WS' }),
    ];
    return p;
}

const LINE: CoverageLine = {
    id: 'ln1', sceneId: 'scene-1', setupId: 's1a', size: 'WS',
    start: { lineId: 'l1', sentenceIndex: 0 }, end: { lineId: 'l3', sentenceIndex: 1 }, status: 'proposed',
};

function covWithSetups(): SceneCoverage {
    return addSetup(addSetup(emptySceneCoverage('scene-1', HALL), SETUP_1A), SETUP_1B);
}

describe('seedFromShots: old projects show their shots as dashed lines', () => {
    it('one dashed (proposed) line + one setup per shot in the scene', () => {
        const cov = seedFromShots(klotho(), 'scene-1');
        expect(cov.sceneId).toBe('scene-1');
        expect(cov.lines).toHaveLength(3);
        expect(cov.setups).toHaveLength(3);
        expect(cov.lines.every((l) => l.status === 'proposed')).toBe(true);
    });

    it('STEP 1: the seed keeps NO copy of name, size or lens — shown through the shot list they are the shots\' own', () => {
        const p = klotho();
        const cov = seedFromShots(p, 'scene-1');
        expect(cov.setups.map((s) => s.label)).toEqual(['', '', '']);
        expect(cov.setups.map((s) => s.framing)).toEqual([undefined, undefined, undefined]);
        expect(cov.setups.map((s) => s.lens)).toEqual([undefined, undefined, undefined]);
        expect(cov.lines.map((l) => l.size)).toEqual([undefined, undefined, undefined]);
        expect(cov.setups[1].subjectIds).toEqual(['conductor']);
        expect(cov.setups[1].lineIds).toEqual(['l2', 'l3']);
        const names = shotListNames(p.scenes, p.shotRows, []);
        const shown = withShotList(cov, p.shotRows, names);
        expect(shown.setups.map((s) => s.label)).toEqual(['1A', '1B', '1C']);
        expect(shown.setups.map((s) => s.framing)).toEqual(['WS', 'MS', 'CU']);
        expect(shown.setups.map((s) => s.lens)).toEqual(['24mm', '50mm', undefined]);
        // scene 2 is named 2A
        expect(withShotList(seedFromShots(p, 'scene-2'), p.shotRows, names).setups[0].label).toBe('2A');
    });

    it('lines anchor to the script line ids + sentence index of the shot', () => {
        const cov = seedFromShots(klotho(), 'scene-1');
        const b = cov.lines.find((l) => l.shotId === 'shot-b')!;
        expect(b.start).toEqual({ lineId: 'l2', sentenceIndex: 0 });
        expect(b.end).toEqual({ lineId: 'l3', sentenceIndex: 2 });
        expect(b.size).toBeUndefined();          // STEP 1: no copy saved
        const p = klotho();
        const shown = withShotList(cov, p.shotRows, shotListNames(p.scenes, p.shotRows, []));
        expect(shown.lines.find((l) => l.shotId === 'shot-b')!.size).toBe('MS');
        expect(shown.setups.find((s) => s.id === b.setupId)!.label).toBe('1B');
    });

    it('never overwrites existing coverage', () => {
        const p = klotho();
        const mine = approveLine(seedFromShots(p, 'scene-1'), seedFromShots(p, 'scene-1').lines[0].id);
        p.coverage = { 'scene-1': mine };
        expect(seedFromShots(p, 'scene-1')).toBe(mine);
    });

    it('unknown scene is a loud error', () => {
        expect(() => seedFromShots(klotho(), 'nope')).toThrow(/scene/i);
    });

    it('setup labels match the storyboard shot naming exactly', () => {
        for (const i of [0, 1, 25, 26, 27, 51, 52]) expect(setupLabel(3, i)).toBe(formatShotLabel(3, i));
    });

    it('identity by id after reordering shots: each line keeps ITS shot\'s setup', () => {
        const p = klotho();
        const before = seedFromShots(p, 'scene-1');
        // reorder: c, a, b
        for (const r of p.shotRows) {
            if (r.id === 'shot-c') r.order = 0;
            if (r.id === 'shot-a') r.order = 1;
            if (r.id === 'shot-b') r.order = 2;
        }
        p.shotRows.reverse();
        const after = withShotList(seedFromShots(p, 'scene-1'), p.shotRows, shotListNames(p.scenes, p.shotRows, []));
        for (const shotId of ['shot-a', 'shot-b', 'shot-c']) {
            const l0 = before.lines.find((l) => l.shotId === shotId)!;
            const l1 = after.lines.find((l) => l.shotId === shotId)!;
            expect(l1.id).toBe(l0.id);
            expect(l1.setupId).toBe(l0.setupId);
            expect(after.setups.find((s) => s.id === l1.setupId)!.framing).toBe(p.shotRows.find((r) => r.id === shotId)!.shotFraming);
        }
        // the name follows the NEW shot-list order, the id does not; lines come back in shot-list order
        expect(after.setups.find((s) => s.id === after.lines.find((l) => l.shotId === 'shot-c')!.setupId)!.label).toBe('1A');
        expect(after.lines.map((l) => l.shotId)).toEqual(['shot-c', 'shot-a', 'shot-b']);
    });
});

describe('pure ops return a NEW SceneCoverage (immutable) and fail loudly', () => {
    it('add / update / remove setup', () => {
        const a = emptySceneCoverage('scene-1', HALL);
        const b = addSetup(a, SETUP_1A);
        expect(a.setups).toHaveLength(0);
        expect(b.setups).toHaveLength(1);
        expect(() => addSetup(b, SETUP_1A)).toThrow(/already/i);
        const c = updateSetup(b, 's1a', { lens: '35mm' });
        expect(b.setups[0].lens).toBe('24mm');
        expect(c.setups[0].lens).toBe('35mm');
        expect(c.setups[0].id).toBe('s1a');
        expect(() => updateSetup(b, 'nope', { lens: '35mm' })).toThrow(/setup/i);
        expect(removeSetup(c, 's1a').setups).toHaveLength(0);
        expect(() => removeSetup(c, 'nope')).toThrow(/setup/i);
    });

    it('removing a setup that still has lines is loud unless asked to remove them too', () => {
        const cov = addLine(covWithSetups(), LINE);
        expect(() => removeSetup(cov, 's1a')).toThrow(/line/i);
        const gone = removeSetup(cov, 's1a', { withLines: true });
        expect(gone.setups.map((s) => s.id)).toEqual(['s1b']);
        expect(gone.lines).toHaveLength(0);
    });

    it('add / update / remove line', () => {
        const a = covWithSetups();
        const b = addLine(a, LINE);
        expect(a.lines).toHaveLength(0);
        expect(b.lines).toHaveLength(1);
        expect(() => addLine(b, LINE)).toThrow(/already/i);
        expect(() => addLine(a, { ...LINE, id: 'x', setupId: 'nope' })).toThrow(/setup/i);
        expect(() => addLine(a, { ...LINE, id: 'x', sceneId: 'scene-2' })).toThrow(/scene/i);
        const c = updateLine(b, 'ln1', { size: 'MS', setupId: 's1b' });
        expect(b.lines[0].size).toBe('WS');
        expect(c.lines[0]).toMatchObject({ id: 'ln1', size: 'MS', setupId: 's1b' });
        expect(() => updateLine(b, 'ln1', { setupId: 'nope' })).toThrow(/setup/i);
        expect(() => updateLine(b, 'nope', { size: 'MS' })).toThrow(/line/i);
        expect(removeLine(c, 'ln1').lines).toHaveLength(0);
        expect(() => removeLine(c, 'nope')).toThrow(/line/i);
    });

    it('approve flips proposed (dashed) → approved (solid)', () => {
        const b = addLine(covWithSetups(), LINE);
        const c = approveLine(b, 'ln1');
        expect(b.lines[0].status).toBe('proposed');
        expect(c.lines[0].status).toBe('approved');
        expect(() => approveLine(b, 'nope')).toThrow(/line/i);
    });

    it('one position per actor per scene, keyed by Bible entity id', () => {
        const a = emptySceneCoverage('scene-1', HALL);
        const b = setActorPosition(a, { id: 'conductor', name: 'Conductor', x: 20, y: 13.5, facingDeg: -90, pronoun: 'he' });
        const c = setActorPosition(b, { id: 'conductor', name: 'Conductor', x: 19, y: 12, facingDeg: -80, pronoun: 'he' });
        expect(Object.keys(a.actorPositions)).toHaveLength(0);
        expect(b.actorPositions.conductor.x).toBe(20);
        expect(Object.keys(c.actorPositions)).toEqual(['conductor']);
        expect(c.actorPositions.conductor).toMatchObject({ x: 19, y: 12, facingDeg: -80 });
        expect(() => setActorPosition(a, { id: '', name: 'x', x: 0, y: 0, facingDeg: 0 })).toThrow(/id/i);
        // the math sees the actors through the floor plan
        expect(sceneFloorPlan(c).actors.map((x) => x.id)).toEqual(['conductor']);
        expect(sceneFloorPlan(c).walls).toEqual(HALL.walls);
    });
});

describe('script edits: a line whose script line is gone is flagged, never dropped', () => {
    it('deleted script line → scriptChanged', () => {
        const cov = addLine(covWithSetups(), LINE);
        expect(lineScriptChanged(cov.lines[0], ['l1', 'l2', 'l3'])).toBe(false);
        expect(lineScriptChanged(cov.lines[0], ['l1', 'l2'])).toBe(true);    // end line deleted
        expect(lineScriptChanged(cov.lines[0], ['l2', 'l3'])).toBe(true);    // start line deleted
        const flagged = linesWithScriptState(cov, ['l2', 'l3']);
        expect(flagged).toHaveLength(1);                                     // still there
        expect(flagged[0]).toMatchObject({ id: 'ln1', scriptChanged: true });
    });

    it('a seeded shot with no script words is not "changed", just not placed', () => {
        const cov = seedFromShots(klotho(), 'scene-1');
        const c = linesWithScriptState(cov, ['l1', 'l2', 'l3']).find((l) => l.shotId === 'shot-c')!;
        expect(c.scriptChanged).toBe(false);
        expect(c.unplaced).toBe(true);
    });
});

describe('saved inside the project (store slice)', () => {
    beforeEach(() => { disk.clear(); });

    it('old project with no `coverage` loads unchanged', async () => {
        const p = klotho();
        expect('coverage' in p).toBe(false);
        disk.set(p.id, JSON.stringify(p));
        expect(await useProjectStore.getState().loadProjectByIdAsync(p.id)).toBe(true);
        const loaded = useProjectStore.getState().project!;
        expect(loaded.coverage).toBeUndefined();
        expect(loaded.shotRows.map((r) => r.id)).toEqual(p.shotRows.map((r) => r.id));
    });

    it('round-trip save/load keeps setups, lines, statuses and actor spots', async () => {
        const p = klotho();
        disk.set(p.id, JSON.stringify(p));
        await useProjectStore.getState().loadProjectByIdAsync(p.id);
        const st = useProjectStore.getState();
        st.seedSceneCoverage('scene-1');
        const firstLine = useProjectStore.getState().project!.coverage!['scene-1'].lines[0].id;
        st.approveCoverageLine('scene-1', firstLine);
        st.setCoverageActorPosition('scene-1', { id: 'conductor', name: 'Conductor', x: 20, y: 13.5, facingDeg: -90, pronoun: 'he' });
        st.addCoverageSetup('scene-1', { ...SETUP_1A, id: 'hand-1' });
        // seeding again never overwrites
        st.seedSceneCoverage('scene-1');
        const before = useProjectStore.getState().project!.coverage!;
        expect(before['scene-1'].setups).toHaveLength(4);
        useProjectStore.getState().saveNow();
        await new Promise((r) => setTimeout(r, 20));

        useProjectStore.setState({ project: null });
        expect(await useProjectStore.getState().loadProjectByIdAsync(p.id)).toBe(true);
        const after = useProjectStore.getState().project!.coverage!;
        expect(after).toEqual(before);
        expect(after['scene-1'].lines.find((l) => l.id === firstLine)!.status).toBe('approved');
        expect(after['scene-1'].actorPositions.conductor.x).toBe(20);
    });

    it('a store op on a scene with no coverage is a loud error', () => {
        useProjectStore.setState({ project: klotho() });
        expect(() => useProjectStore.getState().approveCoverageLine('scene-1', 'x')).toThrow(/coverage/i);
    });

    it('no blob: URLs or array positions in what is saved', () => {
        const cov = seedFromShots(klotho(), 'scene-1');
        const json = JSON.stringify(cov);
        expect(json).not.toMatch(/blob:/);
        expect(cov.lines.every((l) => l.id && l.setupId && cov.setups.some((s) => s.id === l.setupId))).toBe(true);
    });
});
