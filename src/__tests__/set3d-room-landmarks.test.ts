/* t_6e5c9cf8 "Read the room": the room reader's answer → the floor plan (pure). Fixture = Axon's real Gemini 3.1
   Pro answer for Rosie's (render-tests/previz-proof/landmarks/plan2-gemini-3.1-pro-preview.json). No paid calls. */
import { describe, it, expect } from 'vitest';
import ROSIES from './fixtures/read-room-rosies.json';
import {
    landmarksToPlan, parseRoomAnswer, roomReadPrompt, landmarkWords, heightColour, heightMapDots, panoAzimuths,
    type RoomAnswer,
} from '@/lib/set3d/room-landmarks';
import { applyRoom, openingEnds, setLibraryRoom, sidePoint } from '@/lib/coverage/room-apply';
import { setCameraFor } from '@/lib/coverage/set-view';
import { scriptStaging } from '@/lib/coverage/script-staging';
import { emptySceneCoverage } from '@/lib/coverage/model';
import type { FloorPlan } from '@/lib/coverage/types';

/** Rosie's measured box (t_49edd6c1 numbers the proof's height map was drawn for). */
const ROOM = { w: 7.7, d: 20.2, camX: 3, camY: 15.2 };
const answer = (): RoomAnswer => parseRoomAnswer(JSON.stringify(ROSIES));

describe('the answer is checked loudly', () => {
    it('Rosie\'s answer reads: 10 booths, 21 stools, counter, kitchen, 2 doors, 6 windows', () => {
        const a = answer();
        expect(a.pieces.filter((p) => p.kind === 'booth')).toHaveLength(10);
        expect(a.pieces.filter((p) => p.kind === 'stool')).toHaveLength(21);
        expect(a.openings).toHaveLength(8);
        expect(a.skipped).toEqual([]);
    });
    it('not JSON / no walls / no lists → plain words', () => {
        expect(() => parseRoomAnswer('Sure! Here is the plan')).toThrow(/not JSON/);
        expect(() => parseRoomAnswer('{"pieces":[],"openings":[]}')).toThrow(/no walls/);
        expect(() => parseRoomAnswer('{"walls":{"west_x":0,"east_x":5,"north_y":0},"pieces":[],"openings":[]}')).toThrow(/missing a wall/);
        expect(() => parseRoomAnswer('{"walls":{"west_x":0,"east_x":5,"north_y":0,"south_y":5},"openings":[]}')).toThrow(/no list of pieces/);
        expect(() => parseRoomAnswer('{"walls":{"west_x":0,"east_x":5,"north_y":0,"south_y":5},"pieces":[]}')).toThrow(/doors and windows/);
    });
    it('a fenced ```json reply is read; a bad entry is skipped AND named', () => {
        const a = parseRoomAnswer('```json\n{"walls":{"west_x":0,"east_x":5,"north_y":0,"south_y":5},"pieces":[{"kind":"booth"}],"openings":[{"kind":"skylight","wall":"north","from":1,"to":2}]}\n```');
        expect(a.pieces).toEqual([]);
        expect(a.skipped).toEqual(['piece 1 (no spot)', 'skylight (not a door, window or archway)']);
    });
    it('the prompt carries this room\'s numbers (ask2.py)', () => {
        const p = roomReadPrompt(ROOM);
        expect(p).toContain('x goes 0 (west) → 7.7 (east), y goes 0 (north wall, top) → 20.2 (south wall, bottom)');
        expect(p).toContain('The blue dot is the panorama camera at x=3, y=15.2, looking north (up)');
        expect(p).toContain('Return JSON only:');
    });
});

describe('landmarksToPlan on Rosie\'s answer', () => {
    const got = landmarksToPlan(answer(), ROOM);

    it('walls: the answer\'s walls (inside the box), re-origined so West / North = 0; the set camera moves the same', () => {
        expect(got.walls).toEqual({ w: 5, d: 17.5, from: 'answer' });
        expect(got.shift).toEqual({ x: 1.8, y: 0.5 });
        expect(got.cam).toEqual({ x: 1.2, y: 14.7 });
    });

    it('every piece sits inside the walls (its footprint, not just its centre)', () => {
        expect(got.pieces).toHaveLength(33);
        for (const p of got.pieces) {
            const hw = (p.rot === 90 || p.rot === 270 ? p.d : p.w) / 2, hd = (p.rot === 90 || p.rot === 270 ? p.w : p.d) / 2;
            expect(p.x - hw).toBeGreaterThanOrEqual(-1e-9);
            expect(p.x + hw).toBeLessThanOrEqual(got.walls.w + 1e-9);
            expect(p.y - hd).toBeGreaterThanOrEqual(-1e-9);
            expect(p.y + hd).toBeLessThanOrEqual(got.walls.d + 1e-9);
        }
    });

    it('names are the plain nouns the screenplay matcher knows — never a number at the end', () => {
        expect([...new Set(got.pieces.map((p) => p.name))].sort()).toEqual(['booth', 'counter', 'kitchen', 'stool']);
        expect([...new Set(got.openings.map((o) => o.name))].sort()).toEqual(['door', 'window']);
        expect(got.words).toBe('10 booths, 21 stools, counter, kitchen, 2 doors, 6 windows');
        expect(got.unsure).toEqual([]);
        expect(got.pieces.find((p) => p.name === 'counter')).toMatchObject({ x: 3.4, y: 9.1, w: 0.8, d: 16, rot: 0 });
    });

    it('openings: each side\'s `at` is the middle, measured from the side\'s CLOCKWISE start (types.ts)', () => {
        const [north, south, ...windows] = got.openings;
        // North wall: from the West corner (x 3.8–4.8 → 2.0–3.0 after the shift) → at 2.5
        expect(north).toMatchObject({ kind: 'door', side: 'North', at: 2.5, w: 1 });
        // South wall: from the EAST corner → 5 − 2.5 = 2.5
        expect(south).toMatchObject({ kind: 'door', side: 'South', at: 2.5, w: 1 });
        // West wall: from the SOUTH corner. Window 1 = y 1–4 → 0.5–3.5, middle 2 → 17.5 − 2 = 15.5
        expect(windows[0]).toMatchObject({ kind: 'window', side: 'West', at: 15.5, w: 3 });
        // Window 6 = y 16–18 → 15.5–17.5 (clipped at the South wall), middle 16.5 → 1
        expect(windows[5]).toMatchObject({ side: 'West', at: 1, w: 2 });
    });

    it('each side, laid on a plan: the opening lands where the answer said (plan x / y)', () => {
        const box = { minX: 0, minY: 0, maxX: 10, maxY: 6 };
        const a = (wall: 'north' | 'east' | 'south' | 'west', from: number, to: number) => parseRoomAnswer({
            walls: { west_x: 0, east_x: 10, north_y: 0, south_y: 6 }, pieces: [],
            openings: [{ kind: 'door', label: 'door', wall, from, to }],
        });
        const ends = (wall: 'north' | 'east' | 'south' | 'west', from: number, to: number) => {
            const o = landmarksToPlan(a(wall, from, to), { w: 10, d: 6, camX: 5, camY: 3 }).openings[0];
            return openingEnds(box, o).map((p) => ({ x: +p.x.toFixed(6), y: +p.y.toFixed(6) })).sort((p, q) => p.x - q.x || p.y - q.y);
        };
        expect(ends('north', 2, 3)).toEqual([{ x: 2, y: 0 }, { x: 3, y: 0 }]);
        expect(ends('east', 1, 2.5)).toEqual([{ x: 10, y: 1 }, { x: 10, y: 2.5 }]);
        expect(ends('south', 6, 8)).toEqual([{ x: 6, y: 6 }, { x: 8, y: 6 }]);
        expect(ends('west', 4, 5)).toEqual([{ x: 0, y: 4 }, { x: 0, y: 5 }]);
        expect(sidePoint(box, 'South', 0)).toEqual({ x: 10, y: 6 });   // the convention the test leans on
    });

    it('walls outside the measured box → the box is kept (no shift); a piece outside is pulled in', () => {
        const a = parseRoomAnswer({
            walls: { west_x: -2, east_x: 6, north_y: 0, south_y: 8 },
            pieces: [{ kind: 'table', label: 'Table 4', x: 9, y: -1, w: 1, d: 1, rotDeg: 0, confidence: 'low' }], openings: [],
        });
        const g = landmarksToPlan(a, { w: 5, d: 8, camX: 2, camY: 4 });
        expect(g.walls).toEqual({ w: 5, d: 8, from: 'box' });
        expect(g.shift).toEqual({ x: 0, y: 0 });
        expect(g.pieces[0]).toMatchObject({ name: 'table', x: 4.5, y: 0.5 });
        expect(g.unsure).toEqual(['table']);                         // kept, said in the toast
    });

    it('rotDeg → rot; a turned piece is clamped by its turned footprint', () => {
        const a = parseRoomAnswer({ walls: { west_x: 0, east_x: 4, north_y: 0, south_y: 4 },
            pieces: [{ kind: 'shelf', label: 'Shelf', x: 0, y: 2, w: 2, d: 0.4, rotDeg: 90 }], openings: [] });
        expect(landmarksToPlan(a, { w: 4, d: 4, camX: 2, camY: 2 }).pieces[0]).toMatchObject({ name: 'shelf', rot: 90, x: 0.2, y: 2, w: 2, d: 0.4 });
    });
});

describe('re-origin keeps set backgrounds lined up', () => {
    it('the same spot in the room gives the SAME set camera before and after (plan − corner − cam)', () => {
        const got = landmarksToPlan(answer(), ROOM);
        const planOf = (w: number, d: number): Pick<FloorPlan, 'walls' | 'roomId'> => ({
            roomId: 'set:loc', walls: [
                { id: 'wall-1', name: 'North', a: { x: 0, y: 0 }, b: { x: w, y: 0 } }, { id: 'wall-2', name: 'East', a: { x: w, y: 0 }, b: { x: w, y: d } },
                { id: 'wall-3', name: 'South', a: { x: w, y: d }, b: { x: 0, y: d } }, { id: 'wall-4', name: 'West', a: { x: 0, y: d }, b: { x: 0, y: 0 } },
            ],
        });
        const crop = (x: number, y: number) => ({ pose: { x, y, aim: { x: x + 1, y: y - 2 } }, lensMm: 35, heightM: 1.5, tiltDeg: 0 });
        const before = setCameraFor(crop(4, 9), planOf(ROOM.w, ROOM.d), { status: 'ready', room: { ...ROOM, h: 3.3 } }, 'loc');
        const after = setCameraFor(crop(4 - got.shift.x, 9 - got.shift.y), planOf(got.walls.w, got.walls.d),
            { status: 'ready', room: { w: got.walls.w, d: got.walls.d, h: 3.3, camX: got.cam.x, camY: got.cam.y } }, 'loc');
        expect(after).toEqual(before);
    });

    it('applyRoom with the shift moves people and cameras with the room (same place in the set)', () => {
        const got = landmarksToPlan(answer(), ROOM);
        let cov = emptySceneCoverage('s1');
        cov = applyRoom(cov, 'set:loc', setLibraryRoom({ locationId: 'loc', w: ROOM.w, d: ROOM.d, setting: 'interior' }));
        cov = { ...cov, actorPositions: { maya: { id: 'maya', name: 'Maya', x: 4, y: 9 } } as never };
        const room = { ...setLibraryRoom({ locationId: 'loc', w: got.walls.w, d: got.walls.d, setting: 'interior', read: got }), shift: got.shift };
        const next = applyRoom(cov, 'set:loc', room);
        expect(next.actorPositions.maya).toMatchObject({ x: 2.2, y: 8.5 });
        expect(next.floorPlan.pieces).toHaveLength(33);
        expect(next.floorPlan.openings).toHaveLength(8);
        expect(next.floorPlan.pieces!.every((p) => p.id.startsWith('room-'))).toBe(true);
    });
});

describe('the EXISTING staging reads the room', () => {
    it('"Sal behind the counter" → the kitchen side; Walt and June share ONE booth (two per booth)', () => {
        const got = landmarksToPlan(answer(), ROOM);
        const room = { ...setLibraryRoom({ locationId: 'loc', w: got.walls.w, d: got.walls.d, setting: 'interior', read: got }) };
        const plan = applyRoom(emptySceneCoverage('s1'), 'set:loc', room).floorPlan;
        const people = ['SAL', 'WALT', 'JUNE', 'DEKE'].map((n) => ({ id: n.toLowerCase(), name: n }));
        const spots = Object.fromEntries(scriptStaging([
            'Behind the counter, SAL (50s), the cook, works the grill.',
            'In a red booth by the window, WALT (70s) and JUNE (70s) share a plate of pancakes.',
            'On a counter stool, DEKE (40s), a trucker, reads a newspaper.',
        ], people, plan).map((s) => [s.id, s]));
        const counter = plan.pieces!.find((p) => p.name === 'counter')!;
        const kitchen = plan.pieces!.find((p) => p.name === 'kitchen')!;
        expect(spots.sal.where).toBe('behind the counter');
        // t_0683287c: never INSIDE the kitchen piece — this read has the kitchen built against the counter, so the seam
        expect(spots.sal.spot!.x).toBeGreaterThanOrEqual(counter.x + counter.w / 2);     // east of the counter
        expect(spots.sal.spot!.x).toBeLessThanOrEqual(kitchen.x + kitchen.w / 2);  // toward the kitchen
        expect(spots.sal.spot!.y).toBeCloseTo(counter.y, 5);
        expect(spots.walt.where).toBe('at the booth');
        expect(spots.walt.where).toBe(spots.june.where);
        expect(spots.walt.spot).not.toEqual(spots.june.spot);
        expect(spots.walt.spot!.x).toBe(spots.june.spot!.x);
        expect(spots.deke.where).toBe('at the stool');
    });
});

describe('the pictures\' maths', () => {
    it('height colours: <0.6 green, 0.6–1.3 orange, 1.3–2.0 red, ≥2.0 grey', () => {
        expect([0.2, 0.59, 0.6, 1.29, 1.3, 1.99, 2, 3].map(heightColour)).toEqual(['#2e9e44', '#2e9e44', '#f08c00', '#f08c00', '#d62828', '#d62828', '#8a8a8a', '#8a8a8a']);
    });
    it('height map: 50 px per metre + 1 m margin, plan coords; floor and ceiling left out; the tallest wins', () => {
        const pts = { X: [0, 0, 0, 0, 1], Y: [-1.6, -1.6 + 0.45, -1.6 + 1.0, -1.6 + 3.2, -1.6 + 1.5], Z: [0, 0, 0, 0, -2], floor: -1.6 };
        const m = heightMapDots(pts, { w: 4, d: 6, camX: 2, camY: 4, h: 3.3 });
        expect([m.widthPx, m.heightPx]).toEqual([300, 400]);
        expect(m.dots).toEqual([
            { px: 150, py: 250, h: 1, colour: '#f08c00' },
            { px: 200, py: 150, h: 1.5, colour: '#d62828' },
        ]);
    });
    it('panorama lines every 30°: 0 FORWARD in the middle, −90 west a quarter in, +90 east, 180 behind at the edge', () => {
        const a = panoAzimuths(2048);
        expect(a.find((x) => x.deg === 0)).toEqual({ deg: 0, x: 1024, label: '0 FORWARD (plan north, up)' });
        expect(a.find((x) => x.deg === -90)).toEqual({ deg: -90, x: 512, label: '-90 LEFT (plan west)' });
        expect(a.find((x) => x.deg === 90)).toEqual({ deg: 90, x: 1536, label: '+90 RIGHT (plan east)' });
        expect(a.find((x) => x.deg === -180)!.x).toBe(0);
        expect(a).toHaveLength(12);
    });
    it('toast words count pieces by name', () => {
        expect(landmarkWords([{ name: 'booth' }, { name: 'booth' }, { name: 'bench' }], [{ name: 'door', kind: 'door' }])).toBe('2 booths, bench, door');
        expect(landmarkWords([], [])).toBe('nothing');
    });
});
