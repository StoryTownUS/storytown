/* Coverage C4 (t_83b7c3a8): the floor plan panel + its four actions (two doors: the drag AND the
   AD tool call the SAME function; each commit = one store change, read back). */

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
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';
import FloorPlanPanel from '@/components/coverage/FloorPlanPanel';
import {
    aimCamera, blockScene, moveActor, moveCamera, openSceneCoverage, readSceneCoverage, turnActor,
} from '@/components/coverage/coverage-actions';
import { check180Line, hasSpot, sideOfLine } from '@/lib/coverage';
import { undoCoverage } from '@/lib/undo/coverage-undo';   // t_4dcfdfab

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'MAESTRO faces VIOLA across the stand.' },
    { id: 'c1', type: 'character', text: 'MAESTRO' },
    { id: 'd1', type: 'dialogue', text: 'From the top.' },
    { id: 'c2', type: 'character', text: 'VIOLA' },
    { id: 'd2', type: 'dialogue', text: 'Again?' },
];

function fixture(): Project {
    const p = createProject('Klotho');
    p.id = 'proj-klotho';
    const s1 = createScene('INT. CONCERT HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['ent-maestro', 'ent-viola'];
    p.scenes = [s1];
    p.bibleEntities = [
        { id: 'ent-maestro', name: 'Maestro', type: 'character' },
        { id: 'ent-viola', name: 'Viola', type: 'character' },
    ] as never;
    p.shotRows = [
        createShotRow('scene-1', 0, 'Wide of the hall', { id: 'shot-a', shotFraming: 'WS', sourceLineIds: ['h1', 'a1', 'c1', 'd1', 'c2', 'd2'] }),
        createShotRow('scene-1', 1, 'Close on Maestro', { id: 'shot-b', shotFraming: 'CU', sourceLineIds: ['c1', 'd1'] }),
        createShotRow('scene-1', 2, 'Close on Viola', { id: 'shot-c', shotFraming: 'CU', sourceLineIds: ['c2', 'd2'] }),
    ];
    return p;
}

const html = (planOpen = true) => renderToStaticMarkup(
    <CoverageWorkspace
        initialSceneId="scene-1"
        initialPlanOpen={planOpen}
        project={useProjectStore.getState().project}
        lines={useScreenplayStore.getState().document?.lines ?? []}
        isHydrated={useScreenplayStore.getState().isHydrated}
        hoveredShotId={null}
        shotSpans={new Map()}
       
    />,
);
const count = (h: string, re: RegExp) => (h.match(re) ?? []).length;
const setupId = (label: string) => readSceneCoverage('scene-1')!.setups.find((s) => s.label === label)!.id;

beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

describe('blockScene: auto room + spots, saved through the coverage store', () => {
    it('gives the scene a 4-wall room, one spot per Bible character, every camera placed on one side', () => {
        const cov = blockScene('scene-1');
        expect(cov.floorPlan.walls.map((w) => w.name)).toEqual(['wall 1', 'wall 2', 'wall 3', 'wall 4']);
        expect(Object.keys(cov.actorPositions).sort()).toEqual(['ent-maestro', 'ent-viola']);
        expect(cov.actorPositions['ent-maestro'].name).toBe('Maestro');
        expect(cov.setups).toHaveLength(3);
        expect(cov.setups.every(hasSpot)).toBe(true);
        const [m, v] = [cov.actorPositions['ent-maestro'], cov.actorPositions['ent-viola']];
        expect(new Set(cov.setups.map((s) => sideOfLine(m, v, s))).size).toBe(1);
        expect(check180Line({ ...cov.floorPlan, actors: [m, v] }, m.id, v.id, cov.setups)).toEqual([]);
        expect(readSceneCoverage('scene-1')).toEqual(cov);
    });

    it('never moves anything already placed; a second call changes nothing', () => {
        blockScene('scene-1');
        moveCamera('scene-1', setupId('1A'), { x: 1, y: 5 });
        const before = useProjectStore.getState().project!;
        blockScene('scene-1');
        expect(useProjectStore.getState().project).toBe(before);
    });
});

describe('the four actions round-trip through the store (read back)', () => {
    beforeEach(() => { openSceneCoverage('scene-1'); blockScene('scene-1'); });

    it('moveCamera moves it and keeps it looking the same way', () => {
        const id = setupId('1B');
        const s0 = readSceneCoverage('scene-1')!.setups.find((s) => s.id === id)!;
        const s = moveCamera('scene-1', id, { x: s0.x + 0.5, y: s0.y + 0.25 });
        const saved = readSceneCoverage('scene-1')!.setups.find((x) => x.id === id)!;
        expect(saved).toEqual(s);
        expect(saved.x).toBeCloseTo(s0.x + 0.5, 6);
        expect(saved.aim.x - saved.x).toBeCloseTo(s0.aim.x - s0.x, 6);
        expect(saved.aim.y - saved.y).toBeCloseTo(s0.aim.y - s0.y, 6);
    });

    it('aimCamera turns it', () => {
        const id = setupId('1A');
        aimCamera('scene-1', id, { x: 2, y: 1 });
        expect(readSceneCoverage('scene-1')!.setups.find((s) => s.id === id)!.aim).toEqual({ x: 2, y: 1 });
    });

    it('moveActor / turnActor change the ONE spot per scene, by Bible id', () => {
        moveActor('scene-1', 'ent-viola', { x: 6, y: 2 });
        turnActor('scene-1', 'ent-viola', -90);
        const v = readSceneCoverage('scene-1')!.actorPositions['ent-viola'];
        expect(v).toMatchObject({ id: 'ent-viola', name: 'Viola', x: 6, y: 2, facingDeg: 270 });
        expect(Object.keys(readSceneCoverage('scene-1')!.actorPositions)).toHaveLength(2);
    });

    it('each action is ONE undo step (t_4dcfdfab: the move AND who the cones now see)', () => {
        const before = readSceneCoverage('scene-1')!;
        moveCamera('scene-1', setupId('1A'), { x: 3, y: 5 });
        aimCamera('scene-1', setupId('1A'), { x: 3, y: 1 });
        moveActor('scene-1', 'ent-maestro', { x: 2, y: 2 });
        turnActor('scene-1', 'ent-maestro', 45);
        for (let i = 0; i < 4; i++) expect(undoCoverage().ok).toBe(true);
        expect(readSceneCoverage('scene-1')).toEqual(before);
    });

    it('loud: outside the room, unknown camera, unknown character, aim at itself', () => {
        expect(() => moveCamera('scene-1', setupId('1A'), { x: 99, y: 1 })).toThrow(/outside the room/);
        expect(() => moveCamera('scene-1', 'nope', { x: 1, y: 1 })).toThrow(/not in/);
        expect(() => moveActor('scene-1', 'ent-ghost', { x: 1, y: 1 })).toThrow(/no spot/);
        const s = readSceneCoverage('scene-1')!.setups[0];
        expect(() => aimCamera('scene-1', s.id, { x: s.x, y: s.y })).toThrow(/own spot/);
        expect(() => turnActor('scene-1', 'ent-viola', Number.NaN)).toThrow(/degrees/);
    });
});

describe('two doors: the AD tools call the same functions (with read-back)', () => {
    it('readFloorPlan saves nothing; set up, move, aim at a character, move + turn a character', async () => {
        const { executeADTool } = await import('@/lib/assistant-director/ad-executor');
        const read = await executeADTool({ tool: 'readFloorPlan', args: { scene: '1' } });
        expect(read.status).toBe('done');
        expect(readSceneCoverage('scene-1')).toBeNull();
        expect((await executeADTool({ tool: 'setUpFloorPlan', args: { scene: '1' } })).status).toBe('done');
        expect(readSceneCoverage('scene-1')!.floorPlan.walls).toHaveLength(4);

        expect((await executeADTool({ tool: 'moveCoverageCamera', args: { scene: '1', camera: '1A', x: 4, y: 5.2 } })).status).toBe('done');
        expect(readSceneCoverage('scene-1')!.setups.find((s) => s.label === '1A')).toMatchObject({ x: 4, y: 5.2 });

        expect((await executeADTool({ tool: 'aimCoverageCamera', args: { scene: '1', camera: '1B', character: 'Viola' } })).status).toBe('done');
        const v = readSceneCoverage('scene-1')!.actorPositions['ent-viola'];
        expect(readSceneCoverage('scene-1')!.setups.find((s) => s.label === '1B')!.aim).toEqual({ x: v.x, y: v.y });

        expect((await executeADTool({ tool: 'moveCoverageCharacter', args: { scene: '1', character: 'Maestro', x: 2, y: 2.5 } })).status).toBe('done');
        expect((await executeADTool({ tool: 'turnCoverageCharacter', args: { scene: '1', character: 'ent-maestro', facingDeg: 90 } })).status).toBe('done');
        expect(readSceneCoverage('scene-1')!.actorPositions['ent-maestro']).toMatchObject({ x: 2, y: 2.5, facingDeg: 90 });

        const bad = await executeADTool({ tool: 'moveCoverageCharacter', args: { scene: '1', character: 'Nobody', x: 1, y: 1 } });
        expect(bad.status).not.toBe('done');
    });
});

describe('No Simple / Advanced (t_0f8c7b74)', () => {
    it('the switch and the AD tool are gone; the AD gives a shot a camera instead', async () => {
        const { executeADTool } = await import('@/lib/assistant-director/ad-executor');
        expect((await executeADTool({ tool: 'setCoverageMode', args: { mode: 'Simple' } })).status).not.toBe('done');
    });
});

describe('floor plan panel render', () => {
    it('no Simple/Advanced switch (t_0f8c7b74); a floor-plan button; the plan is folded until opened', () => {
        openSceneCoverage('scene-1');
        const h = html(false);
        expect(h).not.toContain('data-coverage-advanced-switch');
        expect(h).not.toContain('>Advanced<');
        expect(h).toContain('Floor plan');
        expect(h).not.toContain('data-floor-plan');
    });

    it('§1d: the plan is the set — walls 1-4, no cameras, no aim dots, no people', () => {
        blockScene('scene-1');
        const h = html(true);
        expect(h).toContain('data-floor-plan');
        expect(count(h, /data-camera-setup="/g)).toBe(0);
        expect(count(h, /data-aim-dot="/g)).toBe(0);
        expect(h).not.toContain('data-actor-id=');
        expect(count(h, /data-actor-facing="/g)).toBe(0);
        expect(count(h, /data-wall-id="/g)).toBe(4);
    });

    it('§1d: the floor plan panel alone draws no camera marks (cameras are picked + moved in Blocking)', () => {
        const cov = blockScene('scene-1');
        const h = renderToStaticMarkup(
            <FloorPlanPanel coverage={cov} onSetSetting={() => {}} onRotateCompass={() => {}} onDescribeSide={() => {}} />,
        );
        expect(count(h, /data-selected="true"/g)).toBe(0);
        expect(h).not.toContain('data-camera-setup=');
        for (const s of cov.setups) expect(h).not.toContain(`>${s.label}<`);
    });
});
