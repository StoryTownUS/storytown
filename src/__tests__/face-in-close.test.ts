import { describe, expect, it } from 'vitest';
import { checkFaceInClose } from '@/lib/coverage/checks';
import type { Actor, CameraSetup } from '@/lib/coverage/types';

// Maya stands at (5,5) facing the front door to the north (facingDeg 270 = up the plan, y-down).
const maya = (facingDeg: number): Actor => ({ id: 'maya', name: 'Maya', x: 5, y: 5, facingDeg });
const cam = (id: string, x: number, y: number): CameraSetup =>
    ({ id, label: id, x, y, aim: { x: 5, y: 5 }, subjectIds: ['maya'], lineIds: [], order: 1 });

describe('C11 close shots see the face (math, not words)', () => {
    it('flags a close-up from behind', () => {
        const f = checkFaceInClose([{ setup: cam('1D', 5, 8), size: 'CU', subjects: [maya(270)] }]);
        expect(f).toHaveLength(1);
        expect(f[0].ruleId).toBe('face-in-close');
        expect(f[0].fix).toContain('Maya');
    });
    it('passes a close-up from the front', () => {
        expect(checkFaceInClose([{ setup: cam('1D', 5, 2), size: 'CU', subjects: [maya(270)] }])).toHaveLength(0);
    });
    it('passes once she turns toward the camera for that shot', () => {
        // camera behind the door line, but she now faces south toward it
        expect(checkFaceInClose([{ setup: cam('1D', 5, 8), size: 'CU', subjects: [maya(90)] }])).toHaveLength(0);
    });
    it('profile is fine', () => {
        expect(checkFaceInClose([{ setup: cam('1D', 8, 5), size: 'CU', subjects: [maya(270)] }])).toHaveLength(0);
    });
    it('a medium counts only when it is about one person; wides and inserts never', () => {
        const back = cam('1C', 5, 8);
        expect(checkFaceInClose([{ setup: back, size: 'MS', subjects: [maya(270)] }])).toHaveLength(1);
        expect(checkFaceInClose([{ setup: back, size: 'MS', subjects: [maya(270), { ...maya(90), id: 'sal', name: 'Sal' }] }])).toHaveLength(0);
        expect(checkFaceInClose([{ setup: back, size: 'WS', subjects: [maya(270)] }])).toHaveLength(0);
        expect(checkFaceInClose([{ setup: back, size: 'INS', subjects: [maya(270)] }])).toHaveLength(0);
    });
});

// The live Maya diner (2026-10-30 readFloorPlan): 1D 85mm close at (6.1,5.7) aiming at Maya (7,4.5), who faces 337°.
import { checkScene } from '@/lib/coverage/scene-check';
describe('C11 inside the real scene check', () => {
    const cov = {
        floorPlan: { widthM: 14, depthM: 9, walls: [], pieces: [], openings: [] },
        actorPositions: { 'auto-maya': { id: 'maya-bible', name: 'Maya', x: 7, y: 4.5, facingDeg: 337 } },
        setups: [{ id: 's1d', label: '1D', framing: 'CU', lens: '85', x: 6.1, y: 5.7, aim: { x: 7, y: 4.5 }, subjectIds: ['maya-bible'], lineIds: [], order: 1 }],
        lines: [],
        ruleBreaks: [],
    } as any;
    it('flags the back-of-head close-up the live check called clean', () => {
        const f = checkScene(cov, { lines: [] }, [{ id: 'maya-bible', name: 'Maya' }] as any);
        expect(f.map((x) => x.ruleId)).toContain('face-in-close');
    });
    it('passes once she turns toward the camera (faces Sal side / south-west)', () => {
        const turned = { ...cov, actorPositions: { 'auto-maya': { ...cov.actorPositions['auto-maya'], facingDeg: 125 } } };
        expect(checkScene(turned, { lines: [] }, [{ id: 'maya-bible', name: 'Maya' }] as any).map((x) => x.ruleId)).not.toContain('face-in-close');
    });
});
