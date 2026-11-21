import { describe, it, expect } from 'vitest';
import { scriptStaging, onScript } from '@/lib/coverage/script-staging';
import type { FloorPlan } from '@/lib/coverage/types';

// Rosie's diner, laid from the room library's Diner (14 × 9 m)
const W = 14, D = 9;
const plan: FloorPlan = {
    id: 'p',
    walls: [
        { id: 'wall-1', name: 'North', a: { x: 0, y: 0 }, b: { x: W, y: 0 } }, { id: 'wall-2', name: 'East', a: { x: W, y: 0 }, b: { x: W, y: D } },
        { id: 'wall-3', name: 'South', a: { x: W, y: D }, b: { x: 0, y: D } }, { id: 'wall-4', name: 'West', a: { x: 0, y: D }, b: { x: 0, y: 0 } },
    ],
    actors: [],
    openings: [
        { id: 'o1', kind: 'big-window', side: 'North', at: 2.5, w: 4, name: 'street windows' },
        { id: 'o2', kind: 'big-window', side: 'North', at: 7.5, w: 4, name: 'street windows' },
        { id: 'o3', kind: 'door', side: 'East', at: 1.5, w: 0.9, name: 'front door' },
    ],
    pieces: [
        { id: 'b0', name: 'corner booth', x: 1.5, y: 1.2, w: 2.4, d: 1.8 },
        { id: 'b1', name: 'booth', x: 4.5, y: 1, w: 1.8, d: 1.4 },
        { id: 'b2', name: 'booth', x: 7.5, y: 1, w: 1.8, d: 1.4 },
        { id: 'c', name: 'long counter', x: 7, y: 6.3, w: 8.5, d: 0.7 },
        { id: 's1', name: 'stool', x: 3.5, y: 5.5, w: 0.4, d: 0.4 },
        { id: 's4', name: 'stool', x: 7.1, y: 5.5, w: 0.4, d: 0.4 },
    ],
};
const people = ['Maya', 'Sal', 'DEKE', 'WALT', 'JUNE'].map((n) => ({ id: n.toLowerCase(), name: n }));
const action = [
    'A 1950s diner. Red vinyl booths under big windows to the street. A long chrome counter with red-topped stools. Black-and-white checkered floor.',
    'Behind the counter, SAL (50s), the cook, works the grill.',
    'On a counter stool, DEKE (40s), a trucker, reads a newspaper.',
    'In a red booth by the window, WALT (70s) and JUNE (70s) share a plate of pancakes.',
    'MAYA (30s) stands in the middle of the diner, holding a cup of coffee. She watches the front door.',
    'She lifts the cup and sips.',
    'Maya walks from the middle of the diner to the empty booth by the window.',
];

describe('where the screenplay puts each person (owner: the screenplay is the rule)', () => {
    const got = Object.fromEntries(scriptStaging(action, people, plan).map((s) => [s.id, s]));

    it('Maya stands in the middle of the room, facing the front door — her FIRST place, not the later walk', () => {
        expect(got.maya.spot).toEqual({ x: 7, y: 4.5 });
        expect(got.maya.where).toBe('the middle of the room');
        expect(got.maya.facingDeg).toBeGreaterThan(270);   // up-right, toward the East door near the North corner
    });
    it('Sal is BEHIND the counter (the far side from the room), not on the customer side', () => {
        expect(got.sal.spot!.y).toBeGreaterThan(6.3);
        expect(got.sal.where).toBe('behind the long counter');
    });
    it('Deke is on a stool — "counter" only describes the stool', () => {
        expect(got.deke.where).toBe('at the stool');
        expect([3.5, 7.1]).toContain(got.deke.spot!.x);
    });
    it('Walt and June share ONE booth by the windows, across the table — never the same mark', () => {
        expect(got.walt.where).toBe(got.june.where);
        expect(got.walt.spot).not.toEqual(got.june.spot);
        expect(got.walt.spot!.x).toBe(got.june.spot!.x);
    });
    it('a place the room lacks is reported, never invented', () => {
        const s = scriptStaging(['DEKE leans by the jukebox.'], people, plan);
        expect(s[0].spot).toBeNull();
        expect(s[0].missing).toBe('jukebox');
    });
    it('onScript: near the script spot is fine; across the room is not; no script spot = anything goes', () => {
        expect(onScript(got.maya, { x: 7.5, y: 4.8 })).toBe(true);
        expect(onScript(got.maya, { x: 3.5, y: 5.5 })).toBe(false);
        expect(onScript(undefined, { x: 0, y: 0 })).toBe(true);
    });
});
