/* t_c78696a0 + t_673ac818: setCameraFor — the shot's camera placed in the location's 3D set (three.js world after
   the §6 load: floor y = 0, metres). The plan is the set's measured room (set3d.room, roomId set:<locationId>):
   plan origin = the room's min corner, the set camera (world 0,0) stands at (camX, camY) on the plan,
   plan x = world x, plan y (down the plan) = world +z, so the plan's top (North) = world −z = the Main picture's view. */

import { describe, it, expect } from 'vitest';
import { setCameraFor, setVerticalFovDeg, setViewKey, PLAN_NOT_SET_ROOM_WORDS } from '@/lib/coverage/set-view';
import { FRAME_MM, FRAME_LABEL, horizontalFov, verticalFov } from '@/lib/coverage/geometry';
import { CROP_IMAGE_W, CROP_IMAGE_H } from '@/lib/coverage/background-crop';
import { rectSides, type FloorPlan } from '@/lib/coverage';
import type { ShotBackgroundCrop } from '@/lib/coverage/background-crop';
import type { LocationSet3D } from '@/lib/coverage/location-set';

const ROOM = { w: 8, d: 20, h: 3.3, camX: 3, camY: 15 };
const SET: LocationSet3D = { status: 'ready', worldId: 'w1', metricScaleFactor: 2.1, groundPlaneOffset: 1.36, builtFrom: 'main', startedAt: 0, room: ROOM };
/** The set room laid on the plan: 8 × 20 from (ox, oy). */
const plan = (ox = 0, oy = 0, over: Partial<FloorPlan> = {}): FloorPlan => ({
    id: 'p', walls: rectSides({ minX: ox, minY: oy, maxX: ox + 8, maxY: oy + 20 }, 'interior'), actors: [], northDeg: 0, roomId: 'set:loc1', ...over,
});
const crop = (x: number, y: number, ax: number, ay: number, over: Partial<ShotBackgroundCrop> = {}): ShotBackgroundCrop => ({
    lineId: 'l1', frame: 'start', pose: { x, y, aim: { x: ax, y: ay } }, lensMm: 35, heightM: 1.6, tiltDeg: 0,
    sides: [], missing: [], poseKey: 'k', from: 'set', ...over,
});
const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 4));

describe('setCameraFor (plan → 3D set, room camX/camY)', () => {
    it('Job 28: ONE frame size = Full frame 36 × 24 mm; 35 mm on the 3:2 crop picture → vertical FOV 2·atan(12/35) = 37.85°', () => {
        expect(FRAME_MM).toEqual({ w: 36, h: 24 });
        expect(FRAME_LABEL).toBe('Full frame');
        expect(CROP_IMAGE_W / CROP_IMAGE_H).toBeCloseTo(FRAME_MM.w / FRAME_MM.h, 9);
        expect(setVerticalFovDeg(35)).toBeCloseTo(37.8493, 3);
        expect(setVerticalFovDeg(35)).toBeCloseTo(verticalFov(35), 9);
    });

    it('Job 28: the plan cone and the 3D set view agree — same horizontal angle for 18/24/35/50/85 mm at 16:9 (and 3:2)', () => {
        const hfovOf = (vfov: number, aspect: number) => (2 * Math.atan(Math.tan((vfov * Math.PI) / 360) * aspect) * 180) / Math.PI;
        for (const mm of [18, 24, 35, 50, 85]) {
            for (const aspect of [16 / 9, 3 / 2]) {
                expect(hfovOf(setVerticalFovDeg(mm, aspect), aspect)).toBeCloseTo(horizontalFov(mm), 9);
            }
            // 16:9 = the frame's 16:9 crop: picture height 36 × 9/16 = 20.25 mm
            expect(setVerticalFovDeg(mm, 16 / 9)).toBeCloseTo((2 * Math.atan(20.25 / 2 / mm) * 180) / Math.PI, 9);
        }
        expect(Math.round(horizontalFov(35))).toBe(54);
    });

    it('a camera standing on the set camera\'s spot (camX 3, camY 15) is at world (0, h, 0); aiming North looks along −z', () => {
        const c = setCameraFor(crop(3, 15, 3, 5), plan(), SET, 'loc1');
        close(c.position, [0, 1.6, 0]);
        close(c.look, [0, 1.6, -10]);
        expect(c.vFovDeg).toBeCloseTo(37.8493, 3);
    });

    it('NOT the middle of the walls: plan (4, 10) = world (1, 1.6, −5); aiming East looks along +x', () => {
        const c = setCameraFor(crop(4, 10, 8, 10), plan(), SET, 'loc1');
        close(c.position, [1, 1.6, -5]);
        close(c.look, [5, 1.6, -5]);
    });

    it('the plan origin is the room\'s min corner: the same room laid from (2, 1) gives the same camera', () => {
        const a = setCameraFor(crop(4, 10, 8, 10), plan(), SET, 'loc1');
        const b = setCameraFor(crop(6, 11, 10, 11), plan(2, 1), SET, 'loc1');
        close(b.position, a.position);
        close(b.look, a.look);
    });

    it('South (down the plan) = world +z', () => {
        const c = setCameraFor(crop(3, 15, 3, 19), plan(), SET, 'loc1');
        close(c.look, [0, 1.6, 4]);
    });

    it('height and tilt: High (2.6 m, −20°) aiming 4 m North → look 2.6 + tan(−20°)·4 = 1.1441 m', () => {
        const c = setCameraFor(crop(3, 15, 3, 11, { heightM: 2.6, tiltDeg: -20 }), plan(), SET, 'loc1');
        close(c.position, [0, 2.6, 0]);
        close(c.look, [0, 1.1441, -4]);
    });

    it('a lens change changes only the field of view (85 mm → 16.07° on the Full frame)', () => {
        expect(setCameraFor(crop(3, 15, 3, 5, { lensMm: 85 }), plan(), SET, 'loc1').vFovDeg).toBeCloseTo(16.07, 2);
    });

    it('a plan that is not the set\'s room (another room picked, or another location\'s set) is refused loudly', () => {
        expect(() => setCameraFor(crop(3, 15, 3, 5), plan(0, 0, { roomId: 'room-bar' }), SET, 'loc1')).toThrow(PLAN_NOT_SET_ROOM_WORDS);
        expect(() => setCameraFor(crop(3, 15, 3, 5), plan(0, 0, { roomId: undefined }), SET, 'loc1')).toThrow(PLAN_NOT_SET_ROOM_WORDS);
        expect(() => setCameraFor(crop(3, 15, 3, 5), plan(), SET, 'loc2')).toThrow(PLAN_NOT_SET_ROOM_WORDS);
        expect(PLAN_NOT_SET_ROOM_WORDS).toBe('This scene\'s floor plan is not the 3D set\'s room — pick \'From the 3D set\' to shoot backgrounds from the set.');
    });

    it('a set that is not ready, has no measured room, or a plan with no walls is refused loudly', () => {
        expect(() => setCameraFor(crop(3, 15, 3, 5), plan(), { ...SET, status: 'building' }, 'loc1')).toThrow('3D set');
        expect(() => setCameraFor(crop(3, 15, 3, 5), plan(), { ...SET, room: undefined }, 'loc1')).toThrow('floor plan');
        expect(() => setCameraFor(crop(3, 15, 3, 5), { ...plan(), walls: [] }, SET, 'loc1')).toThrow('walls');
    });

    it('setViewKey changes with the set, its camera spot and where the room sits on the plan', () => {
        const k = setViewKey(plan(), SET, 'w1');
        expect(k.startsWith('set:w1@')).toBe(true);
        expect(setViewKey(plan(), SET, 'w2')).not.toBe(k);
        expect(setViewKey(plan(), { ...SET, room: { ...ROOM, camX: 4 } }, 'w1')).not.toBe(k);
        expect(setViewKey(plan(1, 0), SET, 'w1')).not.toBe(k);
        expect(setViewKey(plan(), SET, 'w1')).toBe(k);
    });
});
