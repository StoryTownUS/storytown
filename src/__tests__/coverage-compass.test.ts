/* Coverage C4b (t_00dc568c): outdoor plans + compass. PURE math only (src/lib/coverage). */

import { describe, it, expect } from 'vitest';
import {
    COMPASS_SIDES, compassOfDeg, defaultFloorPlan, describePlacement, describeSide, emptySceneCoverage,
    northDegOf, planSettingOf, roomBounds, rotateCompass, sceneSettingOf, setPlanSetting, sideLabel,
    visibleWalls, autoBlockScene, wallCompass, backgroundWords, spotWords,
    type CameraSetup, type FloorPlan,
} from '@/lib/coverage';

const cam = (x: number, y: number, aim: { x: number; y: number }): CameraSetup => ({
    id: 'cam', label: '1A', framing: 'MS' as never, lens: '24mm' as never, x, y, aim, subjectIds: [], lineIds: [], order: 0,
});

describe('scene heading → inside / outside', () => {
    it.each([
        ['EXT. HARBOUR - DAY', 'exterior'],
        ['EXT HARBOUR - DAY', 'exterior'],
        ['ext. harbour', 'exterior'],
        ['  EXT./INT. CAR - NIGHT', 'exterior'],
        ['I/E. CAR - NIGHT', 'exterior'],
        ['I/E CAR - NIGHT', 'exterior'],
        ['INT./EXT. CAR - NIGHT', 'exterior'],
        ['INT/EXT CAR - NIGHT', 'exterior'],
        ['INT. CONCERT HALL - NIGHT', 'interior'],
        ['INT CONCERT HALL', 'interior'],
        ['EXTENSION ROOM', 'interior'],          // a word that only starts with EXT is not a heading prefix
        ['', 'interior'],
        [undefined, 'interior'],
    ])('%s → %s', (heading, want) => {
        expect(sceneSettingOf(heading as string | undefined)).toBe(want);
    });
});

describe('defaultFloorPlan: interior unchanged, exterior = 4 compass sides', () => {
    it('interior keeps walls 1-4 and gets the compass (North up)', () => {
        const p = defaultFloorPlan({ id: 's', heading: 'INT. HALL - NIGHT' });
        expect(p.walls.map((w) => w.id)).toEqual(['wall-1', 'wall-2', 'wall-3', 'wall-4']);
        expect(p.walls.map((w) => w.name)).toEqual(['wall 1', 'wall 2', 'wall 3', 'wall 4']);
        expect(p.setting).toBe('interior');
        expect(p.northDeg).toBe(0);
    });

    it('exterior has 4 sides side-north/east/south/west named North…, clockwise from the top', () => {
        const p = defaultFloorPlan({ id: 's', heading: 'EXT. HARBOUR - DAY' });
        expect(p.setting).toBe('exterior');
        expect(p.northDeg).toBe(0);
        expect(p.walls.map((w) => w.id)).toEqual(['side-north', 'side-east', 'side-south', 'side-west']);
        expect(p.walls.map((w) => w.name)).toEqual(['North', 'East', 'South', 'West']);
        const r = roomBounds(p);
        expect(p.walls[0].a.y).toBe(r.minY);      // north = top of the plan
        expect(p.walls[0].b.y).toBe(r.minY);
        expect(p.walls[1].a.x).toBe(r.maxX);      // east = right
        expect(COMPASS_SIDES.map((s) => s.id)).toEqual(['side-north', 'side-east', 'side-south', 'side-west']);
    });

    it('C1 visible background works on the exterior sides (rays hit the bounds)', () => {
        const p = defaultFloorPlan({ id: 's', heading: 'EXT. HARBOUR - DAY' });
        const r = roomBounds(p);
        const mid = { x: (r.minX + r.maxX) / 2, y: (r.minY + r.maxY) / 2 };
        const up = visibleWalls(p, cam(mid.x, mid.y, { x: mid.x, y: r.minY }));
        expect(up[0].wallId).toBe('side-north');
        expect(up[0].share).toBeGreaterThan(0.9);
        const right = visibleWalls(p, cam(mid.x, mid.y, { x: r.maxX, y: mid.y }));
        expect(right[0].wallId).toBe('side-east');
    });

    it('autoBlockScene uses the heading: an EXT scene gets open ground', () => {
        const done = autoBlockScene(emptySceneCoverage('s'), { id: 's', heading: 'EXT. FIELD - DAY' }, [{ id: 'a', name: 'Ann' }]);
        expect(planSettingOf(done.floorPlan)).toBe('exterior');
        expect(done.actorPositions.a).toBeDefined();
    });
});

describe('compass naming', () => {
    const plan = (northDeg?: number): FloorPlan => ({ ...defaultFloorPlan({ id: 's' }), northDeg });

    it('compassOfDeg: plan angle → nearest side (0° = +x, y down)', () => {
        expect(compassOfDeg(-90, 0)).toBe('North');
        expect(compassOfDeg(0, 0)).toBe('East');
        expect(compassOfDeg(90, 0)).toBe('South');
        expect(compassOfDeg(180, 0)).toBe('West');
        expect(compassOfDeg(0, 90)).toBe('North');   // compass turned 90° clockwise: North points right
    });

    it.each([
        [0, ['North', 'East', 'South', 'West']],
        [90, ['West', 'North', 'East', 'South']],
        [180, ['South', 'West', 'North', 'East']],
    ])('northDeg %i → walls 1-4 face %j', (deg, want) => {
        const p = plan(deg);
        expect(p.walls.map((w) => wallCompass(p, w.id))).toEqual(want);
        expect(sideLabel(p, 'wall-1')).toBe(want[0]);
    });

    it('exterior sides are labelled by their real compass direction', () => {
        const p = defaultFloorPlan({ id: 's', heading: 'EXT. X' });
        expect(p.walls.map((w) => sideLabel(p, w.id))).toEqual(['North', 'East', 'South', 'West']);
        const turned = { ...p, northDeg: 90 };
        expect(sideLabel(turned, 'side-north')).toBe('West');
    });

    it('unknown side id throws', () => {
        expect(() => sideLabel(plan(0), 'wall-9')).toThrow(/side/);
    });
});

describe('old plans (no setting / northDeg) load and behave as interior', () => {
    const old: FloorPlan = (() => { const p = defaultFloorPlan({ id: 's' }); delete p.setting; delete p.northDeg; return p; })();

    it('reads as interior with North up, and the words still name the compass side (North up), never "wall 1"', () => {
        expect(planSettingOf(old)).toBe('interior');
        expect(northDegOf(old)).toBe(0);
        expect(sideLabel(old, 'wall-2')).toBe('East');
        const words = describePlacement(old, cam(4, 5, { x: 4, y: 0 }), []);
        expect(words).toBe('Behind the subject we see the North side.');
    });
});

describe('t_daf1352f: sides are North/East/South/West in every word, never "wall 1"', () => {
    const old: FloorPlan = (() => { const p = defaultFloorPlan({ id: 's' }); delete p.northDeg; return p; })();

    it('inside plan with no compass set → the prompt names each compass side, never a wall number', () => {
        const looking: [{ x: number; y: number }, string][] = [
            [{ x: 4, y: 0 }, 'North'], [{ x: 8, y: 3 }, 'East'], [{ x: 4, y: 6 }, 'South'], [{ x: 0, y: 3 }, 'West'],
        ];
        for (const [aim, side] of looking) {
            const words = describePlacement(old, cam(4, 3, aim), []);
            expect(words).toBe(`Behind the subject we see the ${side} side.`);
            expect(words).not.toMatch(/wall \d/i);
        }
        expect(old.walls.map((w) => sideLabel(old, w.id))).toEqual(['North', 'East', 'South', 'West']);
    });

    it('the live sentence: "the North side, a red brick wall …, then the West side"; saved ids and names unchanged', () => {
        const p = describeSideOn(old, 'wall-1', 'a red brick wall with a glowing red neon sign');
        expect(backgroundWords(p, ['wall-1', 'wall-4'])).toBe(
            'Behind the subject we see the North side, a red brick wall with a glowing red neon sign, then the West side.');
        expect(p.walls.map((w) => [w.id, w.name])).toEqual([['wall-1', 'wall 1'], ['wall-2', 'wall 2'], ['wall-3', 'wall 3'], ['wall-4', 'wall 4']]);
    });

    it('spot words: "by the West side", "the corner of North and East"', () => {
        expect(spotWords(old, { x: 0.3, y: 3 })).toBe('by the West side');
        expect(spotWords(old, { x: 7.7, y: 0.3 })).toBe('the corner of North and East');
    });
});

const describeSideOn = (plan: FloorPlan, id: string, text: string): FloorPlan =>
    describeSide({ ...emptySceneCoverage('s'), floorPlan: plan }, id, text).floorPlan;

describe('what the camera sees behind, in words', () => {
    it('interior with a compass: "the East side"; descriptions follow', () => {
        let p = defaultFloorPlan({ id: 's', heading: 'INT. X' });
        expect(describePlacement(p, cam(5, 3, { x: 8, y: 3 }), [])).toBe('Behind the subject we see the East side.');
        p = { ...p, walls: p.walls.map((w) => (w.id === 'wall-2' ? { ...w, description: 'a brick wall with a window' } : w)) };
        expect(describePlacement(p, cam(5, 3, { x: 8, y: 3 }), [])).toBe('Behind the subject we see the East side, a brick wall with a window.');
    });

    it('exterior: "looking North: the harbour"', () => {
        let p = defaultFloorPlan({ id: 's', heading: 'EXT. HARBOUR' });
        const r = roomBounds(p);
        const c = cam((r.minX + r.maxX) / 2, r.maxY - 3, { x: (r.minX + r.maxX) / 2, y: r.minY });
        expect(describePlacement(p, c, [])).toBe('Behind the subject we are looking North.');
        p = { ...p, walls: p.walls.map((w) => (w.id === 'side-north' ? { ...w, description: 'the harbour' } : w)) };
        expect(describePlacement(p, c, [])).toBe('Behind the subject we are looking North: the harbour.');
    });
});

describe('pure ops on a SceneCoverage (ids, never positions)', () => {
    const base = () => autoBlockScene(emptySceneCoverage('s'), { id: 's', heading: 'INT. HALL' }, [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bo' }]);

    it('setPlanSetting flips inside/outside, keeps bounds, actor spots and descriptions (wall 1 ↔ North side)', () => {
        let c = base();
        c = describeSide(c, 'wall-1', 'stage curtain');
        const out = setPlanSetting(c, 'exterior');
        expect(out.floorPlan.setting).toBe('exterior');
        expect(out.floorPlan.walls.map((w) => w.id)).toEqual(['side-north', 'side-east', 'side-south', 'side-west']);
        expect(roomBounds(out.floorPlan)).toEqual(roomBounds(c.floorPlan));
        expect(out.actorPositions).toEqual(c.actorPositions);
        expect(out.setups).toEqual(c.setups);
        expect(out.floorPlan.walls[0].description).toBe('stage curtain');
        const back = setPlanSetting(out, 'interior');
        expect(back.floorPlan.walls.map((w) => w.id)).toEqual(['wall-1', 'wall-2', 'wall-3', 'wall-4']);
        expect(back.floorPlan.walls[0].description).toBe('stage curtain');
        expect(setPlanSetting(back, 'interior')).toBe(back);    // nothing to do = same object
    });

    it('rotateCompass wraps to [0, 360) and keeps everything else', () => {
        const c = base();
        expect(rotateCompass(c, 450).floorPlan.northDeg).toBe(90);
        expect(rotateCompass(c, -90).floorPlan.northDeg).toBe(270);
        expect(rotateCompass(c, 90).floorPlan.walls).toEqual(c.floorPlan.walls);
        expect(() => rotateCompass(c, Number.NaN)).toThrow(/degrees/);
    });

    it('describeSide by id; blank clears; bad id throws', () => {
        const c = describeSide(base(), 'wall-3', '  the orchestra pit ');
        expect(c.floorPlan.walls.find((w) => w.id === 'wall-3')!.description).toBe('the orchestra pit');
        expect(describeSide(c, 'wall-3', '  ').floorPlan.walls.find((w) => w.id === 'wall-3')!.description).toBeUndefined();
        expect(() => describeSide(c, 'side-north', 'x')).toThrow(/side/);
    });

    it('a scene with no room yet: ops throw loudly', () => {
        expect(() => rotateCompass(emptySceneCoverage('s'), 10)).toThrow(/no floor plan/);
    });
});
