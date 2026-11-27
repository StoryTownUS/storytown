/* Coverage: the Floor plan tab = the SET only; cameras, actors and lights are worked in Blocking
   (COVERAGE-PLAN §1d "FLOOR PLAN vs BLOCKING", owner 2026-10-28).
   - the floor plan draws/edits the room only: no camera, actor or light marks; set words under it
   - every camera/actor action the floor plan had has a door in Blocking (same function)
   - lights are edited in Blocking: drag (saved, one undo), name / high / remove / + Light
   - AD tool words say Blocking, never "the Floor plan tab", for people, cameras and lights */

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
        saveProject: async () => {}, loadProject: async () => null,
        deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { setSummaryWords, type DanceActor, type SceneCoverage, type FloorPlan } from '@/lib/coverage';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';
import { __resetCoverageUndo, undoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { openSceneCoverage, readSceneCoverage } from '@/components/coverage/coverage-actions';
import { placeLight } from '@/components/coverage/dance-actions';
import { blockShotsTogether, endBlockTogether } from '@/components/coverage/sequence-actions';
import FloorPlanPanel from '@/components/coverage/FloorPlanPanel';
import { actorStartDoor, lightAfterDrag } from '@/components/coverage/BlockingDiagram';
import { AD_COVERAGE_TOOLS } from '@/lib/assistant-director/ad-coverage-tools';
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'The horns rise.' },
    { id: 'c1', type: 'character', text: 'CONDUCTOR' },
    { id: 'd1', type: 'dialogue', text: 'Again.' },
];
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });
const LIGHT = { id: 'light-stage', name: 'stage lights', x: 20, y: 1, aimDeg: 90 };

function coverage(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { ...HALL, pieces: [{ id: 'piece-podium', name: 'podium', x: 20, y: 12 }], lights: [{ ...LIGHT }] },
        setups: [SETUP_1A, SETUP_1B, SETUP_1C].map((s) => ({ ...s })),
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', size: 'WS', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-1' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's1b', size: 'MS', start: at('a2'), end: at('a2'), status: 'approved', shotId: 'shot-2' },
            { id: 'l3', sceneId: 'scene-1', setupId: 's1c', size: 'CU', start: at('d1'), end: at('d1'), status: 'approved', shotId: 'shot-3' },
        ],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
    };
}
function fixture(): Project {
    const p = createProject('Hall');
    const s1 = createScene('INT. KLOTHO HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['conductor', 'maya'];
    p.scenes = [s1];
    p.shotRows = [
        createShotRow('scene-1', 0, 'The baton', { id: 'shot-1', shotFraming: 'WS', sourceLineIds: ['a1'] }),
        createShotRow('scene-1', 1, 'The horns', { id: 'shot-2', shotFraming: 'MS', sourceLineIds: ['a2'] }),
        createShotRow('scene-1', 2, 'Again', { id: 'shot-3', shotFraming: 'CU', sourceLineIds: ['d1'] }),
    ];
    p.bibleEntities = [{ id: 'conductor', name: 'Conductor', type: 'character' } as never, { id: 'maya', name: 'Maya', type: 'character' } as never];
    p.coverage = { 'scene-1': coverage() };
    return p;
}

beforeEach(() => {
    endBlockTogether();
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Hall', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    openSceneCoverage('scene-1');
    __resetCoverageUndo();
    __resetUndoOrder();
    __resetADSteps();
});

const cov = () => readSceneCoverage('scene-1')!;
const page = (extra: Partial<React.ComponentProps<typeof CoverageWorkspace>> = {}) => {
    const init = useProjectStore.getInitialState();
    const was = init.project;
    Object.assign(init, { project: useProjectStore.getState().project });
    try {
        return renderToStaticMarkup(
            <CoverageWorkspace initialSceneId="scene-1" project={useProjectStore.getState().project}
                lines={LINES} isHydrated hoveredShotId={null} shotSpans={new Map()} {...extra} />,
        );
    } finally { Object.assign(init, { project: was }); }
};
const visible = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const noop = () => {};

/** Marks that belong to Blocking only (cameras, people, lights) — never on the floor plan. */
const BLOCKING_MARKS = [
    'data-camera-setup=', 'data-aim-dot=', 'data-actor-id=', 'data-actor-facing=', 'data-light=', 'data-light-aim=',
    'data-plan-light=', 'data-add-light=', 'data-place-character=',
];

describe('1 · the Floor plan tab is the set only', () => {
    it('the panel draws the room, sides, openings, pieces and compass — no camera, actor or light marks', () => {
        const h = renderToStaticMarkup(<FloorPlanPanel coverage={cov()} onSetSetting={noop} onRotateCompass={noop} onDescribeSide={noop}
            onPlacePiece={noop} onRemovePiece={noop} onResizeRoom={noop} onPickRoom={noop} />);
        for (const m of BLOCKING_MARKS) expect(h, m).not.toContain(m);
        expect(h).toContain('data-wall-id=');
        expect(h).toContain('data-compass=');
        expect(h).toContain('data-piece="piece-podium"');
        expect(h).toContain('data-plan-piece="piece-podium"');
        const words = visible(h);
        expect(words).not.toMatch(/camera|character/i);
        expect(words).not.toMatch(/\+ Light/);
        expect(words).toContain('40 × 34 m · 0 doors · 0 windows · 1 piece');
    });
    it('the page\'s Floor plan tab: the same — no cameras, people or lights', () => {
        const h = page({ initialTab: 'plan' });
        expect(h).toContain('data-floor-plan=""');
        for (const m of BLOCKING_MARKS) expect(h, m).not.toContain(m);
    });
    it('set words: size · doors · windows (big windows count) · pieces (+ arches when there are some)', () => {
        const plan: FloorPlan = {
            ...HALL, walls: HALL.walls.map((w) => ({ ...w, a: { x: w.a.x / 5, y: w.a.y / (34 / 6) }, b: { x: w.b.x / 5, y: w.b.y / (34 / 6) } })),
            openings: [
                { id: 'd1', kind: 'door', side: 'North', at: 1, w: 0.9, name: 'door' }, { id: 'd2', kind: 'door', side: 'East', at: 1, w: 0.9, name: 'door' },
                { id: 'w1', kind: 'window', side: 'South', at: 1, w: 1, name: 'window' }, { id: 'w2', kind: 'window', side: 'South', at: 3, w: 1, name: 'window' },
                { id: 'w3', kind: 'big-window', side: 'West', at: 2, w: 2, name: 'big window' },
            ] as FloorPlan['openings'],
            pieces: Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, name: 'chair', x: 1 + i, y: 3 })),
        };
        expect(setSummaryWords(plan)).toBe('8 × 6 m · 2 doors · 3 windows · 5 pieces');
        const one: FloorPlan = { ...plan, openings: [{ id: 'a', kind: 'arch', side: 'North', at: 1, w: 1, name: 'arch' }, { id: 'd', kind: 'door', side: 'East', at: 1, w: 1, name: 'door' }] as FloorPlan['openings'], pieces: [] };
        expect(setSummaryWords(one)).toBe('8 × 6 m · 1 door · 0 windows · 0 pieces · 1 arch');
    });
});

describe('2 · every camera / actor action the floor plan had has a door in Blocking', () => {
    it('Blocking on: camera body + aim dot (moveCamera / aimCamera), facing arrow (turnActor), people to drag', () => {
        const h = page({ initialBlocking: true });
        expect(h).toMatch(/data-blocking-camera="s1a" data-selected="true"/);
        expect(h).toContain('data-aim-dot="s1a"');
        expect(h).toContain('data-actor-facing="conductor"');
        expect(h).toContain('data-blocking-actor="conductor"');
    });
    it('placeCharacter: the names not on the plan are chips in Blocking you drag onto the diagram (no "Floor plan tab")', () => {
        const h = page({ initialBlocking: true });
        // t_acff128a: the names wait behind "Cast ▸ N" above the diagram (the open list = coverage-castlist / muybridge-look)
        expect(h).toContain('data-place-characters=""');
        expect(visible(h)).toMatch(/Cast ▸ \d+/);
        expect(h).toMatch(/data-blocking-drop=""/);
        expect(visible(h)).toContain('Not on the plan yet');
        expect(visible(h)).not.toContain('Floor plan tab');
    });
    it('moveActor / turnActor: the first shot (nobody before, no hand start) changes their scene spot; later shots their start in that shot', () => {
        const a = (x: Partial<DanceActor>): DanceActor => ({ id: 'c', name: 'c', start: { x: 1, y: 1, facingDeg: 0 }, ...x });
        expect(actorStartDoor(a({}))).toBe('scene');
        expect(actorStartDoor(a({ from: 'l1' }))).toBe('shot');
        expect(actorStartDoor(a({ byHand: true }))).toBe('shot');
    });
    it('blocked together: the people and lights stay workable (facing arrows, light handles)', () => {
        blockShotsTogether('scene-1', ['l1', 'l2']);
        const h = page({ initialBlocking: true });
        expect(h).toContain('data-blocking-together=');
        expect(h).toContain('data-actor-facing="conductor"');
        expect(h).toContain('data-light-drag="light-stage"');
        expect(h).toContain('data-light-aim="light-stage"');
    });
});

describe('3 · lights are edited in Blocking', () => {
    it('drag handles + the light fields (name, high, remove, + Light) on the diagram', () => {
        const h = page({ initialBlocking: true });
        expect(h).toContain('data-light-drag="light-stage"');
        expect(h).toContain('data-light-aim="light-stage"');
        expect(h).toContain('data-blocking-light="light-stage"');
        expect(h).toContain('data-blocking-add-light=""');
        expect(visible(h)).toContain('+ Light');
    });
    it('a light drag = placeLight with the new spot / aim (one change, saved, one Ctrl+Z puts it back)', () => {
        const l = cov().floorPlan.lights!.find((x) => x.id === 'light-stage')!;
        expect(lightAfterDrag(l, 'light', { x: l.x, y: l.y })).toBeNull();          // a click is not a drag
        const moved = lightAfterDrag(l, 'light', { x: 10.2, y: 3 })!;
        expect(moved).toEqual({ ...l, x: 10.2, y: 3 });
        const aimed = lightAfterDrag(l, 'lightAim', { x: l.x + 1, y: l.y })!;
        expect(aimed.aimDeg).toBe(0);
        placeLight('scene-1', moved);
        expect(cov().floorPlan.lights!.find((x) => x.id === 'light-stage')).toMatchObject({ x: 10.2, y: 3 });
        expect(useProjectStore.getState().project!.coverage!['scene-1'].floorPlan.lights![0]).toMatchObject({ x: 10.2, y: 3 });
        expect(undoCoverage().ok).toBe(true);
        expect(cov().floorPlan.lights!.find((x) => x.id === 'light-stage')).toMatchObject({ x: 20, y: 1 });
    });
});

describe('4 · the AD says Blocking for people, cameras and lights', () => {
    it('no tool sends the director to the Floor plan tab for people, cameras or lights', () => {
        for (const t of AD_COVERAGE_TOOLS) {
            if (!/camera|character|light/i.test(`${t.key} ${t.label}`)) continue;
            // pieces ARE the set: they may say the Floor plan tab; lights / people / cameras never do
            expect(t.description.replace(/pieces the same as the Floor plan tab[^.;]*/i, ''), t.key).not.toMatch(/Floor plan tab/i);
        }
        const by = (k: string) => AD_COVERAGE_TOOLS.find((t) => t.key === k)!.description;
        for (const k of ['moveCoverageCamera', 'aimCoverageCamera', 'moveCoverageCharacter', 'turnCoverageCharacter', 'placeCharacterOnFloorPlan', 'placeFloorPlanThing']) {
            expect(by(k), k).toMatch(/Blocking/);
        }
    });
});
