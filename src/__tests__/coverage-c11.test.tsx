/* Coverage C11 (t_bc491330): fixes from the on-screen test (Klotho First, scene 1, through the AD).
   1. who a shot is ON (setSetupSubjects: the "On:" picker AND the AD) → the close-up-on-extra rule fires
   2. the floor plan is never hidden on the 15-inch laptop (layout decision by width)
   3. room width / depth (one action, AD door) + cameras spread without piling up
   4. AD results for areas / walks in film words, never coordinates; place-area makes the plan itself */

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
import { createProject, createScene, type Framing, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import {
    MIN_CAMERA_GAP_M, PANEL_MIN_W, PLAN_W, SCRIPT_MIN_SCALE, areaWords, autoPlaceCameras, coverageLayout, defaultActorSpots,
    defaultFloorPlan, defaultRoomSize, pathWords, placeNounOf, resizeRoom, roomBounds, sideOfLine, actorLine, emptySceneCoverage,
    type CameraSetup,
} from '@/lib/coverage';
import {
    blockScene, checkCoverage, drawLine, readSceneCoverage, setRoomSize, setSetupSubjects, subjectChoices,
} from '@/components/coverage/coverage-actions';
import * as B from '@/components/coverage/background-actions';
import * as T from '@/lib/assistant-director/ad-coverage-tools';
import CoverageShotList from '@/components/coverage/CoverageShotList';
import FloorPlanPanel from '@/components/coverage/FloorPlanPanel';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The ORCHESTRA plays. MAESTRO conducts.' },
    { id: 'a2', type: 'action', text: 'ELENA lifts her violin.' },
];

function fixture(): Project {
    const p = createProject('Klotho First');
    p.id = 'proj-klotho';
    const s1 = createScene('INT. CONCERT HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['ent-maestro'];
    p.scenes = [s1];
    p.bibleEntities = [{ id: 'ent-maestro', name: 'Maestro', type: 'character' }] as never;
    p.shotRows = [];
    return p;
}

beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

function orchestra() {
    const g = B.createGroup({ name: 'Orchestra', headcount: 40, look: 'Black concert dress' });
    B.addSeatsToGroup({ groupId: g.id, section: 'Violins', rows: 2, perRow: 4 });
    return g.id;
}
const extras = () => checkCoverage('scene-1').findings.filter((f) => f.ruleId === 'close-up-on-extra');

/* ─── 1. who a shot is on ─── */

describe('setSetupSubjects: ONE action for the "On:" picker and the AD', () => {
    it('a Close on the group Orchestra → close-up-on-extra; on a featured member (ELENA) → no finding', () => {
        const gid = orchestra();
        const elena = B.featureSeat({ groupId: gid, seatId: 'violins-r1-s2', name: 'ELENA', prop: 'violin' });
        const { line } = drawLine({ sceneId: 'scene-1', fromLineId: 'a2', toLineId: 'a2', size: 'close' });
        expect(extras()).toHaveLength(0); // nobody in particular yet

        const s = setSetupSubjects('scene-1', line.setupId, [gid]);
        expect(s.subjectIds).toEqual([gid]);
        expect(extras()).toHaveLength(1);
        expect(extras()[0].setupIds).toEqual([line.setupId]);

        setSetupSubjects('scene-1', line.setupId, [elena.id]);
        expect(readSceneCoverage('scene-1')!.setups.find((x) => x.id === line.setupId)!.subjectIds).toEqual([elena.id]);
        expect(extras()).toHaveLength(0);
    });
    it('principals AND groups are choices (by Bible id); a bad id is loud and changes nothing', () => {
        const gid = orchestra();
        const choices = subjectChoices('scene-1');
        expect(choices.map((c) => c.id)).toEqual(expect.arrayContaining(['ent-maestro', gid]));
        expect(choices[0]).toMatchObject({ id: 'ent-maestro', inScene: true });
        expect(choices.find((c) => c.id === gid)!.background).toBe(true);
        const { line } = drawLine({ sceneId: 'scene-1', fromLineId: 'a1', toLineId: 'a1', size: 'wide' });
        const before = JSON.stringify(readSceneCoverage('scene-1'));
        expect(() => setSetupSubjects('scene-1', line.setupId, ['ent-nobody'])).toThrow(/not a character or background group/);
        expect(() => setSetupSubjects('scene-1', 'setup-nope', [gid])).toThrow(/not in/);
        expect(JSON.stringify(readSceneCoverage('scene-1'))).toBe(before);
        // drawing a line with a bad subject adds nothing at all
        expect(() => drawLine({ sceneId: 'scene-1', fromLineId: 'a1', toLineId: 'a1', size: 'close', subjectIds: ['ent-nobody'] })).toThrow();
        expect(JSON.stringify(readSceneCoverage('scene-1'))).toBe(before);
    });
    it('AD: add line with subjects "Orchestra" → finding; setShotSubjects "ELENA" → none; reads back in names', async () => {
        const gid = orchestra();
        B.featureSeat({ groupId: gid, seatId: 'violins-r2-s3', name: 'ELENA' });
        let r = await T.addCoverageLine.run({ scene: '1', fromLineId: 'a2', toLineId: 'a2', size: 'Close', subjects: 'Orchestra' });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/on Orchestra\.$/);
        const setup = (r.data as { setup: string }).setup;
        expect(extras()).toHaveLength(1);
        r = await T.setShotSubjects.run({ scene: '1', camera: setup, subjects: 'elena' });
        expect(r.ok).toBe(true);
        expect(r.message).toBe(`${setup} is on ELENA.`);
        expect(extras()).toHaveLength(0);
        r = await T.setShotSubjects.run({ scene: '1', camera: setup, subjects: 'Ghost' });
        expect(r).toMatchObject({ ok: false });
        expect(r.message).toMatch(/not a character or background group/);
        expect(T.AD_COVERAGE_TOOLS).toContain(T.setShotSubjects);
    });
    it('the shot list shows an "On:" picker per shot, with every choice', () => {
        const gid = orchestra();
        const { line } = drawLine({ sceneId: 'scene-1', fromLineId: 'a2', toLineId: 'a2', size: 'close', subjectIds: [gid] });
        const cov = readSceneCoverage('scene-1')!;
        const noop = () => {};
        const html = renderToStaticMarkup(
            <CoverageShotList lines={[]} setups={cov.setups} shotRows={[]} hoverLineId={null} selectedLineId={null}
                onHover={noop} onSelect={noop} subjectChoices={subjectChoices('scene-1')} onSetSubjects={noop} />,
        );
        expect(html).toContain(`data-subjects-setup="${line.setupId}"`);
        expect(html).toContain('On: ');
        expect(html).toContain('Orchestra');
        expect(html).toContain(`data-subject-choice="${gid}"`);
        expect(html).toContain('data-subject-choice="ent-maestro"');
        expect(html).toContain('(background)');
    });
});

/* ─── 2. the 15-inch layout ─── */

describe('coverageLayout: the floor plan is never hidden', () => {
    const both = { plan: true, shots: true };
    it('wide screen: script + plan + shots in three columns, script full size', () => {
        expect(coverageLayout(1536, both)).toEqual({ mode: 'columns', plan: true, shots: true, planW: PLAN_W, shotsW: 260, scriptScale: 1 });
    });
    it('15-inch with the AD panel open (1517 window → ~1100 px beside the nav + AD): Plan | Shots tab beside the script', () => {
        const l = coverageLayout(1100, both);
        expect(l.mode).toBe('tabs');
        expect(l.plan).toBe(true);
        expect(l.planW).toBeGreaterThanOrEqual(PANEL_MIN_W);
        expect(l.scriptScale).toBeGreaterThan(0.9); // still readable
        expect(1100 - l.planW).toBeGreaterThan(816 * l.scriptScale); // the page fits beside the tab
    });
    it('at ANY width a wanted plan is shown, and the script is never drawn below the readable floor', () => {
        for (let w = 0; w <= 2400; w += 37) {
            const l = coverageLayout(w, both);
            expect(l.plan).toBe(true);
            expect(l.planW).toBeGreaterThanOrEqual(PANEL_MIN_W);
            expect(l.scriptScale).toBeGreaterThanOrEqual(SCRIPT_MIN_SCALE);
            expect(l.scriptScale).toBeLessThanOrEqual(1);
            const p = coverageLayout(w, { plan: true, shots: false });
            expect(p).toMatchObject({ mode: 'columns', plan: true, shots: false });
        }
    });
    it('the shot list folds first (into the tab), and nothing opens that was not asked for', () => {
        expect(coverageLayout(1300, both).mode).toBe('tabs');
        expect(coverageLayout(1300, { plan: false, shots: true })).toMatchObject({ mode: 'columns', plan: false, shots: true, scriptScale: 1 });
        expect(coverageLayout(1300, { plan: false, shots: false })).toMatchObject({ plan: false, shots: false, scriptScale: 1 });
        expect(coverageLayout(Infinity, both)).toEqual(coverageLayout(5000, both));
    });
});

/* ─── 3. room size + cameras spread ─── */

const unplaced = (id: string, framing: Framing, order: number, subjectIds: string[]): CameraSetup => ({
    id, label: `1${String.fromCharCode(64 + order)}`, framing, lens: 'none', x: 0, y: 0, aim: { x: 0, y: -1 }, subjectIds, lineIds: ['l1'], order,
});

describe('room size', () => {
    it('a symphony hall gets a hall-sized room; a kitchen keeps the Simple room', () => {
        expect(defaultRoomSize('INT. CONCERT HALL - NIGHT')).toEqual({ widthM: 24, depthM: 18 });
        expect(defaultRoomSize('INT. KITCHEN - DAY')).toEqual({ widthM: 8, depthM: 6 });
        expect(defaultRoomSize('INT. KITCHEN - HALLWAY - DAY')).toEqual({ widthM: 8, depthM: 6 }); // only the place decides
        const r = roomBounds(defaultFloorPlan({ id: 's', heading: 'INT. CONCERT HALL - NIGHT' }));
        expect([r.maxX - r.minX, r.maxY - r.minY]).toEqual([24, 18]);
    });
    it('resizeRoom: walls keep their ids / words, everyone keeps their place inside; same size = same object', () => {
        const plan = defaultFloorPlan({ id: 's' });
        plan.walls[0] = { ...plan.walls[0], description: 'the stage' };
        const cov = { ...emptySceneCoverage('s', plan), actorPositions: { a: { id: 'a', name: 'Al', x: 4, y: 3, facingDeg: 0 } } };
        expect(resizeRoom(cov, 8, 6)).toBe(cov);
        const big = resizeRoom(cov, 24, 18);
        expect(big.floorPlan.walls.map((w) => w.id)).toEqual(plan.walls.map((w) => w.id));
        expect(big.floorPlan.walls.find((w) => w.id === plan.walls[0].id)!.description).toBe('the stage');
        expect(big.actorPositions.a).toMatchObject({ x: 12, y: 9 }); // still in the middle
        const small = resizeRoom(big, 3, 3);
        const r = roomBounds(small.floorPlan);
        expect(small.actorPositions.a.x).toBeLessThanOrEqual(r.maxX);
        expect(() => resizeRoom(cov, 1, 6)).toThrow(/at least/);
        expect(() => resizeRoom(cov, NaN, 6)).toThrow(/width and a depth/);
    });
    it('the fields under the plan and the AD call the SAME action, read back; bad sizes are loud', async () => {
        blockScene('scene-1');
        const plan = setRoomSize('scene-1', 30, 20);
        const r = roomBounds(plan);
        expect([r.maxX - r.minX, r.maxY - r.minY]).toEqual([30, 20]);
        const res = await T.setFloorPlanRoomSize.run({ scene: '1', widthM: 26, depthM: 19 });
        expect(res.ok).toBe(true);
        expect(res.message).toMatch(/26 m wide and 19 m deep/);
        expect((await T.setFloorPlanRoomSize.run({ scene: '1', widthM: 0, depthM: 19 })).ok).toBe(false);
        expect(() => setRoomSize('scene-1', 500, 10)).toThrow(/at most/);
        const html = renderToStaticMarkup(
            <FloorPlanPanel coverage={readSceneCoverage('scene-1')!} selectedSetupId={null} onSelectSetup={() => {}}
                onMoveCamera={() => {}} onAimCamera={() => {}} onMoveActor={() => {}} onTurnActor={() => {}}
                onSetSetting={() => {}} onRotateCompass={() => {}} onDescribeSide={() => {}} onResizeRoom={() => {}} />,
        );
        expect(html).toContain('data-room-width=""');
        expect(html).toContain('value="26"');
        expect(html).toContain('value="19"');
    });
});

describe('autoPlaceCameras spreads setups (no pile-up on one wall)', () => {
    const plan = defaultFloorPlan({ id: 's', heading: 'INT. CONCERT HALL - NIGHT' });
    const actors = defaultActorSpots(plan, [{ id: 'a', name: 'Al' }, { id: 'b', name: 'Bea' }], {});
    const sizes: Framing[] = ['WS', 'MS', 'CU', 'ECU', 'MCU'];
    const subs = [['a', 'b'], ['a'], ['b']];
    const setups = Array.from({ length: 20 }, (_, i) => unplaced(`s${String(i).padStart(2, '0')}`, sizes[i % sizes.length], i + 1, subs[i % subs.length]));
    const spots = autoPlaceCameras(plan, actors, setups);
    const placed = setups.map((s) => ({ ...s, ...spots[s.id] }));

    it(`20 cameras: no two icons closer than ${MIN_CAMERA_GAP_M} m`, () => {
        for (let i = 0; i < placed.length; i++) {
            for (let j = i + 1; j < placed.length; j++) {
                expect(Math.hypot(placed[i].x - placed[j].x, placed[i].y - placed[j].y)).toBeGreaterThanOrEqual(MIN_CAMERA_GAP_M - 1e-6);
            }
        }
    });
    it('all on the safe side of the actor line, inside the room', () => {
        const line = actorLine(actors);
        const r = roomBounds(plan);
        const sides = new Set(placed.map((c) => sideOfLine(line.a, line.b, c)));
        expect(sides.size).toBe(1);
        expect(sides.has(null)).toBe(false);
        for (const c of placed) { expect(c.x).toBeGreaterThan(r.minX); expect(c.x).toBeLessThan(r.maxX); expect(c.y).toBeGreaterThan(r.minY); expect(c.y).toBeLessThan(r.maxY); }
    });
    it('wides farther back than closes (by size)', () => {
        const dist = (c: (typeof placed)[number]) => Math.hypot(c.x - c.aim.x, c.y - c.aim.y);
        // singles: a Close / Extreme close of TWO people 1.6 m apart stands back far enough to hold both (shot plan Step 6)
        const avg = (f: Framing) => { const xs = placed.filter((c) => c.framing === f && c.subjectIds.length === 1).map(dist); return xs.reduce((a, b) => a + b, 0) / xs.length; };
        expect(avg('WS')).toBeGreaterThan(avg('MS'));
        expect(avg('MS')).toBeGreaterThan(avg('CU'));
        expect(avg('CU')).toBeGreaterThan(avg('ECU'));
    });
    it('no strip on a wall: in a hall-sized room no camera is pushed against a wall, and they fan out (not one row)', () => {
        const r = roomBounds(plan);
        for (const c of placed) {
            expect(Math.min(c.x - r.minX, r.maxX - c.x, c.y - r.minY, r.maxY - c.y)).toBeGreaterThan(1);
        }
        const xs = placed.map((c) => c.x), ys = placed.map((c) => c.y);
        expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(3);
        expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(2);
    });
    it('same input = same spots', () => {
        expect(autoPlaceCameras(plan, actors, setups)).toEqual(spots);
    });
    it('even squeezed into the small 8 × 6 room, 12 setups keep their distance', () => {
        const small = defaultFloorPlan({ id: 's' });
        const act = defaultActorSpots(small, [{ id: 'a', name: 'Al' }, { id: 'b', name: 'Bea' }], {});
        const ss = setups.slice(0, 12);
        const sp = autoPlaceCameras(small, act, ss);
        const pl = ss.map((s) => sp[s.id]);
        for (let i = 0; i < pl.length; i++) for (let j = i + 1; j < pl.length; j++) {
            expect(Math.hypot(pl[i].x - pl[j].x, pl[i].y - pl[j].y)).toBeGreaterThanOrEqual(MIN_CAMERA_GAP_M - 1e-6);
        }
    });
});

/* ─── 4. AD film words + place-area makes the plan ─── */

describe('AD results in film words (no coordinates)', () => {
    const NUMBERS = /\(\s*-?\d|\d+(\.\d+)?\s*,\s*\d/;
    it('placeGroupOnFloorPlan creates the default plan itself and answers in words', async () => {
        const gid = orchestra();
        expect(readSceneCoverage('scene-1')).toBeNull(); // no plan, no coverage at all
        const r = await T.placeGroupOnFloorPlan.run({ scene: '1', group: 'Orchestra' });
        expect(r.ok).toBe(true);
        expect(readSceneCoverage('scene-1')!.groupAreas![gid]).toBeTruthy();
        expect(r.message).not.toMatch(NUMBERS);
        expect(r.message).toMatch(/^Orchestra is on the floor plan: the back half of the concert hall, by the North side\.$/);
    });
    it('the on-screen case ("from (1,1) to (7,2.7)") and walk-throughs read as places in the room', async () => {
        orchestra();
        blockScene('scene-1');
        setRoomSize('scene-1', 8, 6);
        let r = await T.placeGroupOnFloorPlan.run({ scene: '1', group: 'Orchestra', corners: '1,1; 7,1; 7,2.7; 1,2.7' });
        expect(r.ok).toBe(true);
        expect(r.message).not.toMatch(NUMBERS);
        expect(r.message).toContain('back');
        expect(r.message).toContain('the North side');
        r = await T.addGroupWalkPath.run({ scene: '1', group: 'Orchestra', start: '0.5, 5', end: '7.5, 5', lineId: 'a1' });
        expect(r.ok).toBe(true);
        expect(r.message).not.toMatch(NUMBERS);
        expect(r.message).toBe('Walk-through saved: from the corner of South and West to the corner of South and East, across the front of the concert hall, during the chosen script line.');
    });
    it('pure words: place noun from the heading, areas and paths', () => {
        const plan = defaultFloorPlan({ id: 's' }); // 8 × 6
        expect(placeNounOf(plan, 'INT. CONCERT HALL - NIGHT')).toBe('concert hall');
        expect(placeNounOf(plan, '')).toBe('room');
        expect(areaWords(plan, [{ x: 1, y: 1 }, { x: 7, y: 1 }, { x: 7, y: 2.7 }, { x: 1, y: 2.7 }], 'hall')).toBe('the back half of the hall, by the North side');
        expect(areaWords(plan, [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 6 }, { x: 0, y: 6 }], 'hall')).toBe('most of the hall');
        expect(pathWords(plan, { x: 0.3, y: 3 }, { x: 7.7, y: 3 }, 'hall')).toBe('from the West side to the East side, across the middle of the hall');
    });
});
