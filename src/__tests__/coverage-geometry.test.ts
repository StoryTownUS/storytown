/* Coverage C1 — floor-plan math. Answer key = render-tests/coverage-proof/plan.py
   (python3 plan.py output, 2026-10-26):
   1A Wide 24 mm -90 ° [(1, 0.2, 39.8, 0.83), (4, 29.7, 33.6, 0.08), (2, 0.4, 4.3, 0.08)]
   1B Medium 50 mm 63 ° [(3, 0.2, 19.9, 0.82), (2, 29.4, 33.9, 0.18)]
   1C Close 85 mm -118 ° [(1, 7.2, 13.3, 1.0)]  */

import { describe, it, expect } from 'vitest';
import {
    horizontalFov, verticalFov, cameraFacing, visibleWalls, frameX, frameThird,
    actorFacingToCamera, describePlacement, lensMm,
} from '@/lib/coverage';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';

const M = 0.2; // metres tolerance
const near = (a: number, b: number, tol: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);
const actor = (id: string) => HALL.actors.find(a => a.id === id)!;

describe('lens + facing', () => {
    it('full-frame field of view', () => {
        near(horizontalFov(24), 73.74, 0.01);
        near(horizontalFov(50), 39.6, 0.01);
        near(verticalFov(50), 26.99, 0.01);
        expect(lensMm('85mm')).toBe(85);
    });
    it('camera facing = direction to aim (plan.py: 1A -90°, 1B 63°, 1C -118°)', () => {
        near(cameraFacing(SETUP_1A), -90, 1);
        near(cameraFacing(SETUP_1B), 63, 1);
        near(cameraFacing(SETUP_1C), -118, 1);
    });
});

describe('visibleWalls matches plan.py', () => {
    it('1A sees mostly the stage end (wall 1), slivers of 4 and 2', () => {
        const w = visibleWalls(HALL, SETUP_1A);
        expect(w).toHaveLength(3);
        expect(w[0].wallId).toBe('1'); // sorted biggest share first
        near(w[0].fromM, 0.2, M); near(w[0].toM, 39.8, M); near(w[0].share, 0.83, 0.01);
        const w4 = w.find(v => v.wallId === '4')!; near(w4.fromM, 29.7, M); near(w4.toM, 33.6, M);
        const w2 = w.find(v => v.wallId === '2')!; near(w2.fromM, 0.4, M); near(w2.toM, 4.3, M);
        // facing -90° (up the page): wall 4 (x=0) is frame-left, wall 2 (x=40) frame-right
        expect(w4.order).toBe(0); expect(w[0].order).toBe(1); expect(w2.order).toBe(2);
    });
    it('1B sees the back of the house (wall 3) first, then the right side (wall 2)', () => {
        const w = visibleWalls(HALL, SETUP_1B);
        expect(w.map(v => v.wallId)).toEqual(['3', '2']);
        near(w[0].fromM, 0.2, M); near(w[0].toM, 19.9, M); near(w[0].share, 0.82, 0.01);
        near(w[1].fromM, 29.4, M); near(w[1].toM, 33.9, M); near(w[1].share, 0.18, 0.01);
        // wall 2 is frame-left, wall 3 frame-right
        expect(w[1].order).toBe(0); expect(w[0].order).toBe(1);
        expect(w[0].avgDistM).toBeGreaterThan(20);
    });
    it('1C sees only the stage end', () => {
        const w = visibleWalls(HALL, SETUP_1C);
        expect(w).toHaveLength(1);
        expect(w[0].wallId).toBe('1');
        near(w[0].fromM, 7.2, M); near(w[0].toM, 13.3, M); near(w[0].share, 1, 0.001);
    });
});

describe('who is where in the frame', () => {
    it('1A: conductor centre third, back to camera', () => {
        const x = frameX(SETUP_1A, actor('conductor'));
        expect(x).not.toBeNull();
        expect(frameThird(x!)).toBe('centre');
        expect(actorFacingToCamera(SETUP_1A, actor('conductor'))).toBe('away');
    });
    it('1B: conductor centre third, facing camera', () => {
        const x = frameX(SETUP_1B, actor('conductor'));
        near(x!, 0.5, 0.001);
        expect(frameThird(x!)).toBe('centre');
        expect(actorFacingToCamera(SETUP_1B, actor('conductor'))).toBe('toward');
    });
    it('1C: conductor is NOT in frame; horns are', () => {
        expect(frameX(SETUP_1C, actor('conductor'))).toBeNull();
        expect(frameThird(frameX(SETUP_1C, actor('horns'))!)).toBe('centre');
    });
    it('thirds cut at 0.36 / 0.64; frame-left = 0', () => {
        expect(frameThird(0.1)).toBe('left');
        expect(frameThird(0.5)).toBe('centre');
        expect(frameThird(0.9)).toBe('right');
        // 1A faces -90° (up the page): a point at smaller x is frame-left
        expect(frameX(SETUP_1A, { x: 15, y: 13.5 })!).toBeLessThan(0.5);
    });
    it('profile left / right', () => {
        // camera due "south" (+y) of an actor who faces +x. The camera looks up the page, so +x is
        // frame-RIGHT (offAxisDeg > 0): the actor looks toward frame-right. (C6a fixed a mirror here:
        // C1 / plan.py said frame-left.) From the north side it flips.
        const a = { id: 'a', name: 'a', x: 0, y: 0, facingDeg: 0 };
        const cam = { ...SETUP_1B, x: 0, y: 5, aim: { x: 0, y: 0 } };
        expect(frameX(cam, { x: 1, y: 0 })!).toBeGreaterThan(0.5); // where the actor looks = frame-right
        expect(actorFacingToCamera(cam, a)).toBe('profile-right');
        expect(actorFacingToCamera({ ...cam, y: -5, aim: { x: 0, y: 0 } }, a)).toBe('profile-left');
    });
});

describe('describePlacement', () => {
    it('1B sentence for the picture prompt', () => {
        expect(describePlacement(HALL, SETUP_1B, ['conductor'])).toBe(
            'The conductor is in the centre of the frame, facing the camera, 7 m from the camera. ' +
            'Behind the subject we see the South side then the East side.',
        );
    });
    it('1A: back to camera, stage end behind (slivers under 15% left out)', () => {
        expect(describePlacement(HALL, SETUP_1A, ['conductor'])).toBe(
            'The conductor is in the centre of the frame, with his back to the camera, 18 m from the camera. ' +
            'Behind the subject we see the North side.',
        );
    });
    it('1C: names a subject that is out of frame instead of lying', () => {
        const s = describePlacement(HALL, SETUP_1C, ['horns', 'conductor']);
        expect(s).toContain('The horn section is in the centre of the frame');
        expect(s).toContain('Behind the subject we see the North side.');
        expect(s.endsWith('The conductor is behind the camera, not in the frame.')).toBe(true);
    });
    it('same input = same output', () => {
        expect(describePlacement(HALL, SETUP_1B, ['conductor'])).toBe(describePlacement(HALL, SETUP_1B, ['conductor']));
    });
});
