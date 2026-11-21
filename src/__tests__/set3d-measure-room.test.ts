/* t_49edd6c1: measureRoom — the floor plan measured from a location's 3D set (World Labs collider GLB).
   The GLB is built here: a box room in OpenCV axes (y down, z forward) divided by metricScaleFactor, exactly
   what World Labs ships. THE ROOM = where there is a ceiling; a "street" beyond a wall must not widen it. */

import { describe, it, expect } from 'vitest';
import { measureRoom, SET_NO_CEILING_WORDS } from '@/lib/set3d/measure-room';

type P = [number, number, number];

/** Build a GLB (JSON + BIN chunk) holding one mesh primitive with these POSITIONs (already OpenCV / scaled). */
function glbOf(points: readonly P[], splitInTwo = false): ArrayBuffer {
    const halves = splitInTwo ? [points.slice(0, points.length >> 1), points.slice(points.length >> 1)] : [points];
    const floats = new Float32Array(points.length * 3);
    points.forEach((p, i) => floats.set(p, i * 3));
    let off = 0;
    const bufferViews = halves.map((h) => { const v = { buffer: 0, byteOffset: off, byteLength: h.length * 12 }; off += h.length * 12; return v; });
    const json = {
        asset: { version: '2.0' }, buffers: [{ byteLength: floats.byteLength }], bufferViews,
        accessors: halves.map((h, i) => ({ bufferView: i, componentType: 5126, count: h.length, type: 'VEC3' })),
        meshes: [{ primitives: halves.map((_, i) => ({ attributes: { POSITION: i } })) }],
    };
    let jsonBytes = new TextEncoder().encode(JSON.stringify(json));
    const jpad = (4 - (jsonBytes.length % 4)) % 4;
    if (jpad) { const j = new Uint8Array(jsonBytes.length + jpad).fill(0x20); j.set(jsonBytes); jsonBytes = j; }
    const bin = new Uint8Array(floats.buffer);
    const total = 12 + 8 + jsonBytes.length + 8 + bin.length;
    const out = new ArrayBuffer(total), dv = new DataView(out), u8 = new Uint8Array(out);
    dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
    dv.setUint32(12, jsonBytes.length, true); dv.setUint32(16, 0x4e4f534a, true); u8.set(jsonBytes, 20);
    const b = 20 + jsonBytes.length;
    dv.setUint32(b, bin.length, true); dv.setUint32(b + 4, 0x004e4942, true); u8.set(bin, b + 8);
    return out;
}

/** A box room in three.js metres (y up; the set camera at 0,0,0 looking down −z), sampled like a mesh.
 *  x: x0..x1, z: z0..z1, floor y = f, ceiling y = c. Returned in OpenCV axes ÷ scale. */
function boxRoom(o: { x0: number; x1: number; z0: number; z1: number; f: number; c: number; scale: number }, extra: P[] = []): P[] {
    const pts: P[] = [];
    const step = (a: number, b: number, s: number) => { const r: number[] = []; for (let v = a; v <= b + 1e-9; v += s) r.push(v); return r; };
    for (const x of step(o.x0, o.x1, 0.1)) for (const z of step(o.z0, o.z1, 0.1)) { pts.push([x, o.f, z]); pts.push([x, o.c, z]); }
    for (const y of step(o.f, o.c, 0.05)) {
        for (const z of step(o.z0, o.z1, 0.05)) { pts.push([o.x0, y, z]); pts.push([o.x1, y, z]); }
        for (const x of step(o.x0, o.x1, 0.05)) { pts.push([x, y, o.z0]); pts.push([x, y, o.z1]); }
    }
    return [...pts, ...extra].map(([x, y, z]) => [x / o.scale, -y / o.scale, -z / o.scale]);
}

const SCALE = 1.63;
// 8 m wide (x −3..5), 20 m deep (z −15..5), floor 1.6 m under the camera, 3.3 m high. Camera off-centre.
const ROOM = { x0: -3, x1: 5, z0: -15, z1: 5, f: -1.6, c: 1.7, scale: SCALE };

describe('measureRoom (t_49edd6c1)', () => {
    it('an 8 × 20 × 3.3 m box with a ceiling, camera off-centre → the numbers (±0.1 m)', () => {
        const r = measureRoom(glbOf(boxRoom(ROOM)), { metricScaleFactor: SCALE });
        expect(r.w).toBeCloseTo(8, 0); expect(Math.abs(r.w - 8)).toBeLessThan(0.1);
        expect(Math.abs(r.d - 20)).toBeLessThan(0.1);
        expect(Math.abs(r.h - 3.3)).toBeLessThan(0.1);
        // plan: x = width, y = depth; North (top, y = 0) = the Main picture's view (world −z)
        expect(Math.abs(r.camX - 3)).toBeLessThan(0.1);
        expect(Math.abs(r.camY - 15)).toBeLessThan(0.1);
        expect(Math.abs(r.bounds.xMin + 3)).toBeLessThan(0.1);
        expect(Math.abs(r.bounds.zMax - 5)).toBeLessThan(0.1);
    });

    it('a street of points beyond one wall (low, no ceiling) → width unchanged', () => {
        const street: P[] = [];
        for (let x = 5.5; x <= 25; x += 0.1) for (let z = -15; z <= 5; z += 0.2) for (const y of [-1.6, -0.5, 0.5]) street.push([x, y, z]);
        const r = measureRoom(glbOf(boxRoom(ROOM, street)), { metricScaleFactor: SCALE });
        expect(Math.abs(r.w - 8)).toBeLessThan(0.1);
        expect(Math.abs(r.d - 20)).toBeLessThan(0.1);
        expect(Math.abs(r.camX - 3)).toBeLessThan(0.1);
    });

    it('several primitives are all read; same input = same answer', () => {
        const pts = boxRoom(ROOM);
        const a = measureRoom(glbOf(pts, true), { metricScaleFactor: SCALE });
        const b = measureRoom(glbOf(pts, true), { metricScaleFactor: SCALE });
        expect(a).toEqual(b);
        expect(Math.abs(a.w - 8)).toBeLessThan(0.1);
    });

    it('no ceiling (outside) → the loud error, never a guess', () => {
        const ground: P[] = [];
        for (let x = -20; x <= 20; x += 0.2) for (let z = -20; z <= 20; z += 0.2) ground.push([x / SCALE, 1.6 / SCALE, z / SCALE]);
        expect(() => measureRoom(glbOf(ground), { metricScaleFactor: SCALE })).toThrow(SET_NO_CEILING_WORDS);
    });

    it('not a GLB / no scale → loud', () => {
        expect(() => measureRoom(new ArrayBuffer(40), { metricScaleFactor: SCALE })).toThrow(/not a 3D set file/);
        expect(() => measureRoom(glbOf(boxRoom(ROOM)), {})).toThrow(/scale/);
    });
});
