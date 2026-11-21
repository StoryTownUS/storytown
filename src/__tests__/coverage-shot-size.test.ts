/* t_bf38c5aa — a shot's size is worked out from its lens + the camera's distance (no Size menu). */
import { describe, it, expect } from 'vitest';
import {
    sizeFromLensAndDistance, frameHeightAt, distanceForSize, sizeFromPose, cameraSpotForSize, sizeWords, sizeLine,
    DISTANCE_SIZES,
} from '@/lib/coverage/shot-size';
import type { Actor, CameraSetup } from '@/lib/coverage/types';
import { HALL } from './coverage-fixture';

// lens 24 mm → frame height h = distance (easy numbers)
describe('sizeFromLensAndDistance — the bands on frame height h = d × 24 / lens', () => {
    it.each([
        [0.29, 'ECU'], [0.3, 'CU'], [0.54, 'CU'], [0.55, 'MCU'], [0.89, 'MCU'], [0.9, 'MS'], [1.29, 'MS'],
        [1.3, 'FS'], [1.99, 'FS'], [2.0, 'WS'], [4.99, 'WS'], [5, 'EWS'], [40, 'EWS'],
    ] as const)('h = %s m → %s', (h, want) => {
        expect(sizeFromLensAndDistance(24, h)).toBe(want);
    });
    it('frame height is distance × 24 / lens', () => {
        expect(frameHeightAt(85, 3.4)).toBeCloseTo(0.96, 5);
        expect(frameHeightAt(18, 3)).toBeCloseTo(4, 5);
    });
    it('an 85 far away is a full shot, an 85 near is a close-up', () => {
        expect(sizeFromLensAndDistance(85, 5.5)).toBe('FS'); // h ≈ 1.55 m: the whole body
        expect(sizeFromLensAndDistance(85, 1.5)).toBe('CU'); // h ≈ 0.42 m
    });
    it('18 mm and 85 mm at the same distance give different sizes', () => {
        const d = 3;
        expect(sizeFromLensAndDistance(18, d)).toBe('WS');
        expect(sizeFromLensAndDistance(85, d)).toBe('MCU');
    });
    it('a lens that is not a lens is said out loud', () => {
        expect(() => sizeFromLensAndDistance(0, 3)).toThrow(/not a lens/);
        expect(() => sizeFromLensAndDistance(50, -1)).toThrow(/not a distance/);
    });
    it('distanceForSize is the inverse: the distance lands inside the size it asks for, on every lens', () => {
        for (const mm of [18, 24, 35, 50, 85, 135]) for (const f of DISTANCE_SIZES) {
            expect(sizeFromLensAndDistance(mm, distanceForSize(mm, f)!)).toBe(f);
        }
        expect(distanceForSize(50, 'MWS')).toBeNull();
    });
});

describe('sizeFromPose — the subject is the first person the camera sees; nobody → the wall down the aim', () => {
    const people: Record<string, Actor> = Object.fromEntries(HALL.actors.map((a) => [a.id, a]));
    it('measures to the person in the cone', () => {
        // conductor at (20, 13.5); camera 3 m south of him looking north
        const cam: CameraSetup = { id: 'c', label: '1C', framing: 'WS', lens: '85mm', x: 20, y: 16.5, aim: { x: 20, y: 13.5 }, subjectIds: [], lineIds: [], order: 1 };
        const got = sizeFromPose(HALL, cam, people)!;
        expect(got.subjectId).toBe('conductor');
        expect(got.distanceM).toBeCloseTo(3, 5);
        expect(got.framing).toBe('MCU');
        expect(sizeWords(got, HALL, (id) => (id === 'conductor' ? 'Conductor' : id))).toBe('Medium Close-Up · 3.0 m from Conductor');
    });
    it('nobody seen → distance to the far wall (an empty room is a wide)', () => {
        const cam: CameraSetup = { id: 'c', label: '1C', framing: 'CU', lens: '24mm', x: 35, y: 30, aim: { x: 35, y: 31 }, subjectIds: [], lineIds: [], order: 1 };
        const got = sizeFromPose(HALL, cam, people)!;
        expect(got.subjectId).toBeNull();
        expect(got.wallId).toBe('3');
        expect(got.distanceM).toBeCloseTo(4, 5);
        expect(got.framing).toBe('WS');
    });
    it('the card line falls back to the saved size when it cannot be worked out', () => {
        // owner 2026-11-13: the card shows the SAVED size; a different lens framing is its own small line
        expect(sizeLine('Medium · 3.2 m from Cymbal Players', 'MS')).toBe('Size: Medium · 3.2 m from Cymbal Players');
        expect(sizeLine('Medium · 3.2 m from Cymbal Players', 'CU')).toBe('Size: Close-Up');
        expect(sizeLine(null, 'CU')).toMatch(/^Size: Close-Up/);
    });
});

describe('cameraSpotForSize — slide the camera along its own aim to the size', () => {
    it('lands where the size comes out', () => {
        const cam = { x: 20, y: 16.5, aim: { x: 20, y: 13.5 } };
        const got = cameraSpotForSize(HALL, cam, { x: 20, y: 13.5 }, 85, 'CU');
        expect(got.ok).toBe(true);
        if (!got.ok) return;
        expect(got.at.x).toBeCloseTo(20, 5);
        expect(sizeFromLensAndDistance(85, Math.hypot(got.at.x - 20, got.at.y - 13.5))).toBe('CU');
    });
    it('too small a room says so', () => {
        const cam = { x: 20, y: 30, aim: { x: 20, y: 13.5 } };
        const got = cameraSpotForSize(HALL, cam, { x: 20, y: 13.5 }, 200, 'EWS');
        expect(got).toMatchObject({ ok: false, why: 'too-far' });
    });
});
