/* Blueprint floor plan (owner pick, option C): words stay inside what is visible; the N arrow fits its circle. */
import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import RoomDrawing, { NorthArrow } from '@/components/coverage/RoomDrawing';
import { defaultFloorPlan, type RoomOpening } from '@/lib/coverage';

const plan = (openings: RoomOpening[]) => ({
    ...defaultFloorPlan({ id: 's', heading: 'INT. ROOM - DAY' }, { widthM: 5, depthM: 10 }), openings, pieces: [],
});
const draw = (p: ReturnType<typeof plan>, view?: { x: number; y: number; w: number; h: number }) =>
    renderToStaticMarkup(<svg><RoomDrawing plan={p} coverage={{}} turn={0} k={1} view={view} /></svg>);

describe('Blueprint room drawing', () => {
    it('a door name on the West wall stays inside a tight view (pushed in, with a pill)', () => {
        const p = plan([{ id: 'd', kind: 'door', side: 'West', at: 5, w: 1, name: 'side door' }]);
        const free = draw(p);
        const fx = Number(/<text x="([-\d.]+)"[^>]*data-opening-label="d"/.exec(free)![1]);
        expect(fx).toBeLessThan(-0.2);                                  // free: outside the wall
        const tight = draw(p, { x: -0.3, y: -0.3, w: 5.6, h: 10.6 });
        const tx = Number(/<text x="([-\d.]+)"[^>]*data-opening-label="d"/.exec(tight)![1]);
        expect(tx).toBeGreaterThanOrEqual(-0.3 + 0.14);                 // half its pill height inside the view edge
    });
    it('size lines and the scale bar show with room, and are left out when they cannot clear the wall', () => {
        const p = plan([]);
        expect(draw(p)).toContain('data-plan-scale-bar');
        expect(draw(p)).toContain('>5 m<');
        const tight = draw(p, { x: -0.3, y: -0.3, w: 5.6, h: 10.6 });
        expect(tight).not.toContain('data-plan-scale-bar');
        expect(tight).not.toContain('>5 m<');
    });
    it('the N arrow (and its N) sit within r of the centre at any turn', () => {
        const h = renderToStaticMarkup(<svg><NorthArrow at={{ x: 0, y: 0 }} deg={90} r={0.4} turn={0} /></svg>);
        const ys = [...h.matchAll(/[ML] [-\d.]+ ([-\d.]+)/g)].map((m) => Math.abs(Number(m[1])));
        const ny = Math.abs(Number(/<text[^>]*y="([-\d.]+)"/.exec(h)![1]));
        expect(Math.max(...ys)).toBeLessThanOrEqual(0.4);
        expect(ny + 0.4 * 0.5 / 2).toBeLessThanOrEqual(0.4);           // the letter's half height still inside
    });
});
