import { describe, it, expect } from 'vitest';
import { sharpZone, inSharpZone, viewSharpness, sharpZoneForPlan, SHARP_NEAR_M, SHARP_FAR_M } from '@/lib/set3d/sharp-zone';
import { scriptStaging } from '@/lib/coverage/script-staging';
import { autoPlaceCameras } from '@/lib/coverage/blocking';
import type { FloorPlan, CameraSetup, Actor } from '@/lib/coverage/types';

// Rosie's (Main-picture build): 7.7 × 20.2 m, the set camera near the South end looking North (up the plan).
const ROOM = { w: 7.7, d: 20.2, camX: 3, camY: 15.2 };
const zone = sharpZone(ROOM);

function rectPlan(w: number, d: number, extra: Partial<FloorPlan> = {}): FloorPlan {
    const c = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: d }, { x: 0, y: d }];
    return {
        walls: c.map((a, i) => ({ id: `wall-${i + 1}`, name: `wall ${i + 1}`, a, b: c[(i + 1) % 4] })),
        actors: [], cameras: [], ...extra,
    } as unknown as FloorPlan;
}

describe('sharpZone: the Main picture\'s view cone', () => {
    it('is a cone North of the set camera, 1 m to 9 m, ±35°, inside the walls', () => {
        expect(zone.cam).toEqual({ x: 3, y: 15.2 });
        for (const p of zone.polygon) {
            expect(p.x).toBeGreaterThanOrEqual(-1e-9); expect(p.x).toBeLessThanOrEqual(7.7 + 1e-9);
            expect(p.y).toBeGreaterThanOrEqual(15.2 - SHARP_FAR_M - 1e-9); expect(p.y).toBeLessThanOrEqual(15.2 - SHARP_NEAR_M * Math.cos(35 * Math.PI / 180) + 1e-6);
        }
        expect(inSharpZone(zone, { x: 3, y: 10 })).toBe(true);          // 5.2 m straight ahead
        expect(inSharpZone(zone, { x: 3, y: 14.8 })).toBe(false);       // closer than 1 m
        expect(inSharpZone(zone, { x: 3, y: 17 })).toBe(false);         // behind the camera
        expect(inSharpZone(zone, { x: 3, y: 3 })).toBe(false);          // beyond 9 m (far end)
        expect(inSharpZone(zone, { x: 7.5, y: 13.5 })).toBe(false);     // outside ±35°
        expect(zone.middle.y).toBeLessThan(15.2); expect(zone.middle.y).toBeGreaterThan(6.2);
    });
    it('clips to the walls (a narrow room cuts the cone sides)', () => {
        expect(Math.min(...zone.polygon.map((p) => p.x))).toBeCloseTo(0, 6);   // 9 m × tan35 = 6.3 m > 3 m to the West wall
    });
    it('uses a stored field of view when the set has one', () => {
        const narrow = sharpZone({ ...ROOM, fovDeg: 20 });
        expect(inSharpZone(narrow, { x: 5, y: 10 })).toBe(false);       // 21° off North: in ±35°, out of ±10°
        expect(inSharpZone(zone, { x: 5, y: 10 })).toBe(true);
    });
    it('is pure: same room, same zone', () => {
        expect(sharpZone(ROOM)).toEqual(sharpZone(ROOM));
    });
});

describe('viewSharpness', () => {
    it('good = near the set camera, looking roughly North, subject in the zone', () => {
        expect(viewSharpness(zone, { x: 3.5, y: 14, aim: { x: 3, y: 10 } })).toBe('good');
    });
    it('soft when far from the set camera, facing back South, or the subject is outside the zone', () => {
        expect(viewSharpness(zone, { x: 3, y: 6, aim: { x: 3, y: 2 } })).toBe('soft');          // 9 m away
        expect(viewSharpness(zone, { x: 3, y: 12, aim: { x: 3, y: 16 } })).toBe('soft');        // reverse angle
        expect(viewSharpness(zone, { x: 3, y: 15, aim: { x: 0.3, y: 15 } })).toBe('soft');      // aims West (90°)
        expect(viewSharpness(zone, { x: 3, y: 15, aim: { x: 3, y: 10 } }, { x: 3, y: 3 })).toBe('soft'); // subject far end
    });
});

describe('sharpZoneForPlan', () => {
    const set = { status: 'ready' as const, room: ROOM };
    it('only for the set\'s own room', () => {
        expect(sharpZoneForPlan(rectPlan(7.7, 20.2, { roomId: 'set:loc' }), set, 'loc')).toEqual(zone);
        expect(sharpZoneForPlan(rectPlan(7.7, 20.2, { roomId: 'diner' }), set, 'loc')).toBeNull();
        expect(sharpZoneForPlan(rectPlan(7.7, 20.2, { roomId: 'set:loc' }), { status: 'building' as const, room: ROOM }, 'loc')).toBeNull();
        expect(sharpZoneForPlan(rectPlan(7.7, 20.2, { roomId: 'set:loc' }), undefined, 'loc')).toBeNull();
    });
});

describe('script staging favours the sharp area when the script leaves a choice', () => {
    // 6 booths down the West wall, every 3 m; windows on the West side too (so "by the window" ties all booths).
    const booths = [2, 5, 8, 11, 14, 17].map((y, i) => ({ id: `room-b${i}`, name: 'booth', x: 1, y, w: 1.6, d: 1.4 }));
    const plan = rectPlan(7.7, 20.2, {
        roomId: 'set:loc',
        pieces: booths,
        openings: [{ id: 'room-door', kind: 'door', name: 'front door', side: 'South', at: 6, width: 1 }],
    } as Partial<FloorPlan>);
    const people = [{ id: 'walt', name: 'Walt' }, { id: 'deke', name: 'Deke' }, { id: 'maya', name: 'Maya' }];

    it('which booth: the one in the sharp zone nearest its middle (ties by id)', () => {
        const [walt] = scriptStaging(['In a booth, WALT reads.'], people, plan, { sharp: zone });
        expect(inSharpZone(zone, walt.spot!)).toBe(true);
        expect(walt.where).toBe('at the booth');
        // without the zone the old rule: nearest the room's middle (y 10.1 → booth at 11 or 8; 11 is 0.9, 8 is 2.1)
        const [old] = scriptStaging(['In a booth, WALT reads.'], people, plan);
        expect(old.spot).toEqual({ x: 1, y: 11 });
    });
    it('"in the middle": the sharp part of the middle', () => {
        const [m] = scriptStaging(['MAYA stands in the middle of the diner.'], people, plan, { sharp: zone });
        expect(inSharpZone(zone, m.spot!) || Math.hypot(m.spot!.x - 3.85, m.spot!.y - 10.1) < 1e-9).toBe(true);
    });
    it('never overrides the script: "by the door" stays by the door', () => {
        const sharpRoom = sharpZone({ w: 7.7, d: 20.2, camX: 3, camY: 10 });   // the zone now covers the North half
        const withZone = scriptStaging(['In a booth by the front door, DEKE waits.'], people, plan, { sharp: sharpRoom });
        const without = scriptStaging(['In a booth by the front door, DEKE waits.'], people, plan);
        expect(withZone[0].spot).toEqual(without[0].spot);
        expect(withZone[0].spot!.y).toBe(17);
    });
});

describe('auto camera placement prefers spots that rate good', () => {
    it('picks a good spot among the valid ones; a placed camera is never moved', () => {
        const plan = rectPlan(7.7, 20.2, { roomId: 'set:loc' });
        const actors: Actor[] = [{ id: 'a', name: 'A', x: 2.5, y: 7, facingDeg: 0 }, { id: 'b', name: 'B', x: 4, y: 7, facingDeg: 180 }];
        const cam = (id: string, framing: string, extra: Partial<CameraSetup> = {}): CameraSetup =>
            ({ id, label: '', order: 1, x: 0, y: 0, aim: { x: 0, y: -1 }, subjectIds: [], framing, ...extra }) as unknown as CameraSetup;
        const hand = cam('hand', 'MS', { order: 0, x: 6, y: 18, aim: { x: 3, y: 11 } });
        const spots = autoPlaceCameras(plan, actors, [hand, cam('wide', 'WS')], { sharp: zone });
        expect(spots.hand).toBeUndefined();
        const w = spots.wide;
        expect(viewSharpness(zone, w)).toBe('good');
        // without the zone the Wide stands at its plain distance, too far from the set camera (soft)
        const plain = autoPlaceCameras(plan, actors, [hand, cam('wide', 'WS')]).wide;
        expect(viewSharpness(zone, plain)).toBe('soft');
    });
});
