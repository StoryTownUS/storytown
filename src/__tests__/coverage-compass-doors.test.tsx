/* Coverage C4b (t_00dc568c): inside/outside + compass + side descriptions — the actions
   (two doors: panel AND AD tool call the SAME function; one store change each, read back) + panel render. */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {},
        listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import FloorPlanPanel from '@/components/coverage/FloorPlanPanel';
import {
    blockScene, describeSide, readSceneCoverage, rotateCompass, setPlanSetting,
    openSceneCoverage, sceneCharacters } from '@/components/coverage/coverage-actions';
import { planSettingOf, type FloorPlan } from '@/lib/coverage';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'MAESTRO faces VIOLA across the stand.' },
    { id: 'h2', type: 'scene-heading', text: 'EXT. HARBOUR - DAWN' },
    { id: 'a2', type: 'action', text: 'MAESTRO walks the quay.' },
];

function fixture(): Project {
    const p = createProject('Klotho');
    p.id = 'proj-klotho';
    const s1 = createScene('INT. CONCERT HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['ent-maestro', 'ent-viola'];
    const s2 = createScene('EXT. HARBOUR - DAWN', 1); s2.id = 'scene-2';
    s2.characterIds = ['ent-maestro'];
    p.scenes = [s1, s2];
    p.bibleEntities = [
        { id: 'ent-maestro', name: 'Maestro', type: 'character' },
        { id: 'ent-viola', name: 'Viola', type: 'character' },
    ] as never;
    p.shotRows = [
        createShotRow('scene-1', 0, 'Wide of the hall', { id: 'shot-a', shotFraming: 'WS', sourceLineIds: ['h1', 'a1'] }),
        createShotRow('scene-2', 0, 'Wide of the quay', { id: 'shot-b', shotFraming: 'WS', sourceLineIds: ['h2', 'a2'] }),
    ];
    return p;
}

beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

const panel = (sceneId: string, extra: Partial<React.ComponentProps<typeof FloorPlanPanel>> = {}) => renderToStaticMarkup(
    <FloorPlanPanel coverage={readSceneCoverage(sceneId)!} selectedSetupId={null} onSelectSetup={() => {}}
        onMoveCamera={() => {}} onAimCamera={() => {}} onMoveActor={() => {}} onTurnActor={() => {}}
        onSetSetting={() => {}} onRotateCompass={() => {}} onDescribeSide={() => {}} {...extra} />,
);
const count = (h: string, re: RegExp) => (h.match(re) ?? []).length;

/** The plain room of a scene whose heading means no ready room (shot plan Step 5 lays the heading's room; these tests are not about it). */
const plainRoom = () => { openSceneCoverage('scene-1'); useProjectStore.getState().blockSceneCoverage('scene-1', sceneCharacters('scene-1')); };

describe('the heading decides inside / outside when the plan is set up', () => {
    it('INT scene → walls 1-4; EXT scene → North/East/South/West sides; both have the compass', () => {
        const a = blockScene('scene-1'), b = blockScene('scene-2');
        expect(a.floorPlan.setting).toBe('interior');
        expect(a.floorPlan.walls.map((w) => w.id)).toEqual(['wall-1', 'wall-2', 'wall-3', 'wall-4']);
        expect(b.floorPlan.setting).toBe('exterior');
        expect(b.floorPlan.walls.map((w) => w.id)).toEqual(['side-north', 'side-east', 'side-south', 'side-west']);
        expect(a.floorPlan.northDeg).toBe(0);
        expect(b.floorPlan.northDeg).toBe(0);
    });
});

describe('the three actions round-trip through the store (read back)', () => {
    beforeEach(() => { blockScene('scene-1'); });

    it('setPlanSetting flips inside/outside and never moves a camera or character', () => {
        const before = readSceneCoverage('scene-1')!;
        const plan = setPlanSetting('scene-1', 'exterior');
        expect(plan.setting).toBe('exterior');
        const saved = readSceneCoverage('scene-1')!;
        expect(saved.floorPlan).toEqual(plan);
        expect(saved.actorPositions).toEqual(before.actorPositions);
        expect(saved.setups).toEqual(before.setups);
        expect(setPlanSetting('scene-1', 'interior').walls.map((w) => w.id)).toEqual(['wall-1', 'wall-2', 'wall-3', 'wall-4']);
    });

    it('rotateCompass saves the turn', () => {
        expect(rotateCompass('scene-1', 90).northDeg).toBe(90);
        expect(readSceneCoverage('scene-1')!.floorPlan.northDeg).toBe(90);
    });

    it('describeSide saves words on one side, by id', () => {
        describeSide('scene-1', 'wall-2', 'tall windows');
        expect(readSceneCoverage('scene-1')!.floorPlan.walls.find((w) => w.id === 'wall-2')!.description).toBe('tall windows');
    });

    it('each is ONE store change; the same setting again is no change', () => {
        let n = 0;
        const off = useProjectStore.subscribe((s, p) => { if (s.project !== p.project) n++; });
        setPlanSetting('scene-1', 'exterior');
        rotateCompass('scene-1', 45);
        describeSide('scene-1', 'side-north', 'the harbour');
        setPlanSetting('scene-1', 'exterior');
        off();
        expect(n).toBe(3);
    });

    it('loud: unknown side, bad degrees, bad setting, scene without coverage', () => {
        expect(() => describeSide('scene-1', 'side-north', 'x')).toThrow(/side/);
        expect(() => rotateCompass('scene-1', Number.NaN)).toThrow(/degrees/);
        expect(() => setPlanSetting('scene-1', 'garden' as never)).toThrow(/Interior or Exterior/);
        expect(() => rotateCompass('scene-2', 10)).toThrow(/no floor plan/);
        expect(() => rotateCompass('scene-nope', 10)).toThrow(/not in this project/);
    });
});

describe('old plan without the new fields', () => {
    it('loads and behaves as interior; turning the compass adds the field, nothing else changes', () => {
        blockScene('scene-1');
        const p = useProjectStore.getState().project!;
        const cov = p.coverage!['scene-1'];
        const old: FloorPlan = { id: cov.floorPlan.id, walls: cov.floorPlan.walls, actors: [] };
        useProjectStore.setState({ project: { ...p, coverage: { 'scene-1': { ...cov, floorPlan: old } } } });
        expect(planSettingOf(readSceneCoverage('scene-1')!.floorPlan)).toBe('interior');
        const h = panel('scene-1');
        expect(h).toContain('>North<');
        expect(h).toContain('data-compass');
        rotateCompass('scene-1', 180);
        expect(readSceneCoverage('scene-1')!.floorPlan).toEqual({ ...old, northDeg: 180 });
    });
});

describe('two doors: AD tools call the same functions (with read-back)', () => {
    it('setFloorPlanSetting, turnFloorPlanCompass, describeFloorPlanSide (side by compass name or id)', async () => {
        const T = await import('@/lib/assistant-director/ad-coverage-tools');
        const { CONFIRMS } = await import('@/lib/assistant-director/ad-change-check');
        for (const t of [T.setFloorPlanSetting, T.turnFloorPlanCompass, T.describeFloorPlanSide]) {
            expect(T.AD_COVERAGE_TOOLS).toContain(t);
            expect(CONFIRMS[t.key]).toBeTruthy();
        }
        blockScene('scene-1');
        expect((await T.turnFloorPlanCompass.run({ scene: '1', northDeg: 90 })).ok).toBe(true);
        expect(readSceneCoverage('scene-1')!.floorPlan.northDeg).toBe(90);
        // North points right now → wall 2 faces North
        expect((await T.describeFloorPlanSide.run({ scene: '1', side: 'North', description: 'the stage' })).ok).toBe(true);
        expect(readSceneCoverage('scene-1')!.floorPlan.walls.find((w) => w.id === 'wall-2')!.description).toBe('the stage');
        expect((await T.describeFloorPlanSide.run({ scene: '1', side: 'wall 3', description: 'the doors' })).ok).toBe(true);
        expect(readSceneCoverage('scene-1')!.floorPlan.walls.find((w) => w.id === 'wall-3')!.description).toBe('the doors');
        expect((await T.setFloorPlanSetting.run({ scene: '1', setting: 'Exterior' })).ok).toBe(true);
        expect(readSceneCoverage('scene-1')!.floorPlan.setting).toBe('exterior');
        const read = await T.readFloorPlan.run({ scene: '1' });
        expect(JSON.stringify(read.data)).toContain('looking');
        expect(JSON.stringify(read.data)).toContain('the stage');
        const bad = await T.describeFloorPlanSide.run({ scene: '1', side: 'Up', description: 'x' });
        expect(bad.ok).toBe(false);
        expect(bad.message).toMatch(/no side "Up"/);
    });

    it('t_daf1352f: the side look-up takes "North", "north side", old "wall 1" and the id; answers say the compass side', async () => {
        const T = await import('@/lib/assistant-director/ad-coverage-tools');
        blockScene('scene-1');
        for (const [side, words] of [['North', 'a'], ['north side', 'b'], ['the North side', 'c'], ['wall 1', 'd'], ['1', 'e'], ['wall-1', 'f']]) {
            const r = await T.describeFloorPlanSide.run({ scene: '1', side, description: words });
            expect(r.ok, side).toBe(true);
            expect(readSceneCoverage('scene-1')!.floorPlan.walls.find((w) => w.id === 'wall-1')!.description, side).toBe(words);
            expect(r.message).toBe(`North: ${words}.`);
        }
        const cleared = await T.describeFloorPlanSide.run({ scene: '1', side: 'North', description: '' });
        expect(cleared.message).toBe('The North side has no words now.');
        const read = await T.readFloorPlan.run({ scene: '1' });
        expect(JSON.stringify(read.data)).not.toMatch(/wall \d/i);
        expect(JSON.stringify(read.data)).toContain('"walls":["North","East","South","West"]');
        // turned compass: "North" means the side that faces North NOW (not the old name), and never two sides
        expect((await T.turnFloorPlanCompass.run({ scene: '1', northDeg: 90 })).ok).toBe(true);
        expect((await T.setFloorPlanSetting.run({ scene: '1', setting: 'Exterior' })).ok).toBe(true);
        const r = await T.describeFloorPlanSide.run({ scene: '1', side: 'North', description: 'the harbour' });
        expect(r.ok).toBe(true);
        expect(readSceneCoverage('scene-1')!.floorPlan.walls.find((w) => w.id === 'side-east')!.description).toBe('the harbour');
    });
});

describe('panel render', () => {
    it('interior: solid walls named North/East (never "Wall 1"), compass rose, Interior/Exterior switch', () => {
        plainRoom();
        blockScene('scene-1');
        const h = panel('scene-1');
        expect(count(h, /data-wall-id="/g)).toBe(4);
        expect(h).toContain('>North<');
        expect(h).toContain('>East<');
        expect(h).not.toMatch(/wall [0-9]/i);
        expect(h).not.toContain('stroke-dasharray');
        expect(count(h, /data-compass=""/g)).toBe(1);
        expect(h).toContain('data-plan-setting="interior"');
        expect(h).toContain('Interior');
        expect(h).toContain('Exterior');
    });

    it('exterior: a dashed boundary with North / East / South / West; turned compass renames the sides', () => {
        blockScene('scene-2');
        let h = panel('scene-2');
        expect(h).toContain('data-plan-setting="exterior"');
        expect(count(h, /stroke-dasharray/g)).toBe(4);
        for (const s of ['North', 'East', 'South', 'West']) expect(h).toContain(`>${s}<`);
        expect(h).not.toContain('Wall 1');
        rotateCompass('scene-2', 180);
        h = panel('scene-2');
        expect(h).toMatch(/data-wall-id="side-north"[\s\S]*?>South</);
    });

    it('side descriptions show in their own fields', () => {
        blockScene('scene-2');
        describeSide('scene-2', 'side-north', 'the harbour');
        expect(panel('scene-2')).toContain('the harbour');
    });
});
