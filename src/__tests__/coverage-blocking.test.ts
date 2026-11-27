/* Coverage C4 (t_83b7c3a8): the blocking plan's pure math — auto room, lens wedge,
   auto-placed actors + cameras (triangle principle, all on one side of the line). */

import { describe, it, expect } from 'vitest';
import {
    DEFAULT_ROOM, autoBlockScene, autoPlaceCameras, check180Line, defaultActorSpots, defaultFloorPlan,
    emptySceneCoverage, hasSpot, needsBlocking, roomBounds, sceneFloorPlan, sideOfLine,
    wedgeAngleDeg, wedgePoints, actorLine, distance, type Actor, type CameraSetup,
} from '@/lib/coverage';
import type { Framing } from '@/lib/schema';

const unplaced = (id: string, framing: Framing, order: number, subjectIds: string[] = [], lineIds = ['l1']): CameraSetup => ({
    id, label: id.toUpperCase(), framing, lens: 'none', x: 0, y: 0, aim: { x: 0, y: -1 }, subjectIds, lineIds, order,
});

describe('defaultFloorPlan', () => {
    it('is a rectangle room with 4 walls numbered 1-4, clockwise from the top', () => {
        const p = defaultFloorPlan({ id: 'sc-1' });
        expect(p.id).toBe('plan-sc-1');
        expect(p.actors).toEqual([]);
        expect(p.walls.map((w) => w.id)).toEqual(['wall-1', 'wall-2', 'wall-3', 'wall-4']);
        expect(p.walls.map((w) => w.name)).toEqual(['wall 1', 'wall 2', 'wall 3', 'wall 4']);
        const W = DEFAULT_ROOM.widthM, D = DEFAULT_ROOM.depthM;
        expect(p.walls[0]).toMatchObject({ a: { x: 0, y: 0 }, b: { x: W, y: 0 } });
        expect(p.walls[1]).toMatchObject({ a: { x: W, y: 0 }, b: { x: W, y: D } });
        expect(p.walls[2]).toMatchObject({ a: { x: W, y: D }, b: { x: 0, y: D } });
        expect(p.walls[3]).toMatchObject({ a: { x: 0, y: D }, b: { x: 0, y: 0 } });
        expect(roomBounds(p)).toEqual({ minX: 0, minY: 0, maxX: W, maxY: D });
    });
    it('is pure: same scene = same plan', () => {
        expect(defaultFloorPlan({ id: 'x' })).toEqual(defaultFloorPlan({ id: 'x' }));
    });
});

describe('lens → wedge angle', () => {
    it('matches the plan: 24mm≈74°, 35≈54°, 50≈40°, 85≈24°, no lens = 50mm', () => {
        expect(wedgeAngleDeg('24mm')).toBeCloseTo(73.7, 0);
        expect(wedgeAngleDeg('35mm')).toBeCloseTo(54.4, 0);
        expect(wedgeAngleDeg('50mm')).toBeCloseTo(39.6, 0);
        expect(wedgeAngleDeg('85mm')).toBeCloseTo(23.9, 0);
        expect(wedgeAngleDeg('none')).toBeCloseTo(39.6, 0);
    });
    it('wedge edges open by the lens angle around the aim', () => {
        const cam = { ...unplaced('a', 'WS', 1), x: 1, y: 1, aim: { x: 5, y: 1 }, lens: '24mm' as const };
        const [apex, left, right] = wedgePoints(cam, 2);
        expect(apex).toEqual({ x: 1, y: 1 });
        expect(distance(apex, left)).toBeCloseTo(2, 6);
        const half = (wedgeAngleDeg('24mm') / 2) * Math.PI / 180;
        expect(left.y).toBeCloseTo(1 - 2 * Math.sin(half), 6);   // frame-left = up the page when facing +x
        expect(right.y).toBeCloseTo(1 + 2 * Math.sin(half), 6);
    });
});

describe('actors: one spot per scene', () => {
    const plan = defaultFloorPlan({ id: 's' });
    it('places missing characters inside the room, two of them facing each other', () => {
        const spots = defaultActorSpots(plan, [{ id: 'b', name: 'Bea' }, { id: 'a', name: 'Al' }], {});
        expect(spots.map((s) => s.id)).toEqual(['a', 'b']);
        const [a, b] = spots;
        expect(a.x).toBeLessThan(b.x);
        expect(a.facingDeg).toBe(0);
        expect(b.facingDeg).toBe(180);
        for (const s of spots) {
            expect(s.x).toBeGreaterThan(0); expect(s.x).toBeLessThan(DEFAULT_ROOM.widthM);
            expect(s.y).toBeGreaterThan(0); expect(s.y).toBeLessThan(DEFAULT_ROOM.depthM);
        }
    });
    it('never moves a character who already has a spot', () => {
        const held: Actor = { id: 'a', name: 'Al', x: 1, y: 1, facingDeg: 45 };
        const spots = defaultActorSpots(plan, [{ id: 'a', name: 'Al' }, { id: 'b', name: 'Bea' }], { a: held });
        expect(spots.map((s) => s.id)).toEqual(['b']);
    });
});

describe('autoPlaceCameras (triangle principle)', () => {
    const plan = defaultFloorPlan({ id: 's' });
    const actors = defaultActorSpots(plan, [{ id: 'a', name: 'Al' }, { id: 'b', name: 'Bea' }], {});
    const setups = [
        unplaced('s-wide', 'WS', 1, ['a', 'b']),
        unplaced('s-close-a', 'CU', 2, ['a']),
        unplaced('s-close-b', 'CU', 3, ['b']),
        unplaced('s-med', 'MS', 4, ['a', 'b']),
        unplaced('s-ecu', 'ECU', 5, ['b']),
    ];
    const spots = autoPlaceCameras(plan, actors, setups);
    const placed = setups.map((s) => ({ ...s, ...spots[s.id] }));

    it('places every setup with no spot, inside the room, aimed at its subject', () => {
        expect(Object.keys(spots).sort()).toEqual(setups.map((s) => s.id).sort());
        const r = roomBounds(plan);
        for (const c of placed) {
            expect(hasSpot(c)).toBe(true);
            expect(c.x).toBeGreaterThan(r.minX); expect(c.x).toBeLessThan(r.maxX);
            expect(c.y).toBeGreaterThan(r.minY); expect(c.y).toBeLessThan(r.maxY);
        }
        const a = actors.find((x) => x.id === 'a')!;
        expect(spots['s-close-a'].aim).toEqual({ x: a.x, y: a.y });
    });

    it('wide sits farther back than medium, medium farther than close, close farther than extreme close', () => {
        const line = actorLine(actors);
        const back = (id: string) => {
            const c = placed.find((s) => s.id === id)!;
            const u = { x: line.b.x - line.a.x, y: line.b.y - line.a.y }, L = Math.hypot(u.x, u.y);
            return Math.abs((u.x * (c.y - line.a.y) - u.y * (c.x - line.a.x)) / L);
        };
        expect(back('s-wide')).toBeGreaterThan(back('s-med'));
        expect(back('s-med')).toBeGreaterThan(back('s-close-a'));
        expect(back('s-close-b')).toBeGreaterThan(back('s-ecu'));
    });

    it('all cameras on ONE side of the actor line → the 180° check passes', () => {
        const sides = new Set(placed.map((c) => sideOfLine(actors[0], actors[1], c)));
        expect(sides.size).toBe(1);
        expect(sides.has(null)).toBe(false);
        expect(check180Line({ ...plan, actors }, 'a', 'b', placed)).toEqual([]);
    });

    it('leaves setups that already have a spot alone; is pure', () => {
        const held = { ...unplaced('held', 'WS', 9), x: 2, y: 2, aim: { x: 3, y: 2 } };
        const out = autoPlaceCameras(plan, actors, [held, ...setups]);
        expect(out.held).toBeUndefined();
        expect(out).toEqual(spots);
    });

    it('stays on one side even with the actors near a wall', () => {
        const near: Actor[] = [{ id: 'a', name: 'A', x: 2, y: DEFAULT_ROOM.depthM - 0.6, facingDeg: 0 }, { id: 'b', name: 'B', x: 5, y: DEFAULT_ROOM.depthM - 0.6, facingDeg: 180 }];
        const s2 = autoPlaceCameras(plan, near, setups);
        const p2 = setups.map((s) => ({ ...s, ...s2[s.id] }));
        expect(new Set(p2.map((c) => sideOfLine(near[0], near[1], c))).size).toBe(1);
        expect(check180Line({ ...plan, actors: near }, 'a', 'b', p2)).toEqual([]);
    });
});

describe('autoBlockScene', () => {
    it('fills the room, the missing actor spots and the unplaced cameras; then nothing is left to do', () => {
        let cov = emptySceneCoverage('sc-1');
        cov = { ...cov, setups: [unplaced('w', 'WS', 1, ['a', 'b']), unplaced('c', 'CU', 2, ['a'])] };
        const chars = [{ id: 'a', name: 'Al' }, { id: 'b', name: 'Bea' }];
        expect(needsBlocking(cov, chars)).toBe(true);
        const done = autoBlockScene(cov, { id: 'sc-1' }, chars);
        expect(done.floorPlan.walls).toHaveLength(4);
        expect(Object.keys(done.actorPositions).sort()).toEqual(['a', 'b']);
        expect(done.setups.every(hasSpot)).toBe(true);
        expect(needsBlocking(done, chars)).toBe(false);
        expect(autoBlockScene(done, { id: 'sc-1' }, chars)).toBe(done);   // nothing to do = same object
        expect(sceneFloorPlan(done).actors.map((a) => a.id)).toEqual(['a', 'b']);
    });
});

// The 15-inch layout rule moved to layout.ts (C11: the plan is never hidden) — see coverage-c11.test.tsx.

