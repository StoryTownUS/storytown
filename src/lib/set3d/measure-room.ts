/* ═══════════════════════════════════════════════════════════════
   The floor plan MEASURED from a location's 3D set (t_49edd6c1). PURE.

   measureRoom(colliderGlb, { metricScaleFactor })  → { w, d, h, camX, camY, bounds } in metres

   World Labs ships a collision mesh (GLB) in OpenCV axes (x right, y DOWN, z forward) and splat units.
   Method (Axon, checked on 3 real sets — Rosie's Main-picture builds 7.8 × 20.3 and 7.7 × 20.2 m, h 3.3):
     1. every mesh primitive's POSITION (float32 vec3); node transforms are ignored (World Labs has none)
     2. → three.js metres: (x, −y, −z) × metricScaleFactor
     3. floor = 2nd percentile of y; h = 98th percentile of y within |x| < 2, |z| < 4, minus the floor
     4. THE ROOM = WHERE THERE IS A CEILING (walls are unreliable: windows show the street and World Labs
        fills it in). Ceiling points: floor + h − 0.35 < y < floor + h + 0.15. Room x = their 2nd..98th
        percentile of x; z the same.
     5. plan: width = x span, depth = z span. The set camera (world 0,0) sits at camX = −xMin, camY = −zMin,
        so plan North (top) = the Main picture's view direction (world −z).
   Too few ceiling points (or no height at all) → a loud error; never a guessed size.
   No React, no store, no network, no randomness. Same input = same answer.
   ═══════════════════════════════════════════════════════════════ */

import type { LibraryOpening, LibraryPiece } from '@/lib/coverage/room-library';

/** The room measured from a set, saved on `set3d.room` (metres, rounded to the centimetre). */
export interface SetRoom {
    /** Plan width (world x span). */
    w: number;
    /** Plan depth (world z span). */
    d: number;
    /** Floor to ceiling. */
    h: number;
    /** Where the set camera (the Main picture's eye) stands on the plan. */
    camX: number;
    camY: number;
    /** t_6e5c9cf8 "Read the room": what the room reader found (doors, windows, counter, booths…), in the
     *  room-library shape — laid with the room on every scene that picks "From the 3D set". Absent = not read. */
    read?: { pieces: LibraryPiece[]; openings: LibraryOpening[]; words: string };
}

export interface MeasuredRoom extends SetRoom {
    /** The room's edges in three.js world metres (camera at 0,0). */
    bounds: { xMin: number; xMax: number; zMin: number; zMax: number };
}

export const SET_NO_CEILING_WORDS = 'This 3D set has no clear ceiling (outside?) — set the size by hand.';
/** Fewer ceiling points than this = no ceiling. */
export const MIN_CEILING_POINTS = 500;
/** A ceiling lower than this over the floor is no ceiling (an open ground reads as h ≈ 0). */
const MIN_ROOM_HEIGHT_M = 1.8;

const GLB_MAGIC = 0x46546c67;      // "glTF"
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const FLOAT = 5126;

const r2 = (v: number) => Math.round(v * 100) / 100;

/** numpy-style percentile (linear between the two nearest) of an ALREADY SORTED array. */
export function percentileSorted(sorted: ArrayLike<number>, p: number): number {
    const n = sorted.length;
    if (!n) throw new Error('No points to measure.');
    const i = (p / 100) * (n - 1), lo = Math.floor(i), hi = Math.ceil(i);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

function sortedCopy(xs: ArrayLike<number>): Float64Array {
    return Float64Array.from(xs).sort();
}

interface GltfJson {
    accessors?: { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; sparse?: unknown }[];
    bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
    meshes?: { primitives: { attributes: Record<string, number>; extensions?: Record<string, unknown> }[] }[];
}

/** Every POSITION of every primitive, in the file's own axes, flat [x,y,z,…]. Loud on anything we can't read. */
export function glbPositions(glb: ArrayBuffer): Float32Array {
    const notSet = 'This is not a 3D set file (collision mesh) we can read.';
    if (glb.byteLength < 20) throw new Error(notSet);
    const dv = new DataView(glb);
    if (dv.getUint32(0, true) !== GLB_MAGIC) throw new Error(notSet);
    let json: GltfJson | null = null;
    let bin: { off: number; len: number } | null = null;
    for (let at = 12; at + 8 <= Math.min(glb.byteLength, dv.getUint32(8, true)); ) {
        const len = dv.getUint32(at, true), type = dv.getUint32(at + 4, true);
        if (type === CHUNK_JSON) json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, at + 8, len))) as GltfJson;
        else if (type === CHUNK_BIN && !bin) bin = { off: at + 8, len };
        at += 8 + len;
    }
    if (!json || !bin) throw new Error(notSet);
    const parts: Float32Array[] = [];
    for (const mesh of json.meshes ?? []) {
        for (const prim of mesh.primitives ?? []) {
            if (prim.extensions && Object.keys(prim.extensions).length) throw new Error(`${notSet} (it is compressed: ${Object.keys(prim.extensions).join(', ')}).`);
            const ai = prim.attributes?.POSITION;
            if (ai === undefined) continue;
            const acc = json.accessors?.[ai];
            if (!acc || acc.bufferView === undefined || acc.sparse) throw new Error(`${notSet} (a mesh has no plain positions).`);
            if (acc.componentType !== FLOAT || acc.type !== 'VEC3') throw new Error(`${notSet} (positions are not plain 3D numbers).`);
            const bv = json.bufferViews?.[acc.bufferView];
            if (!bv || bv.buffer !== 0) throw new Error(`${notSet} (positions point outside the file).`);
            const stride = bv.byteStride ?? 12;
            const start = bin.off + (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
            if ((bv.byteOffset ?? 0) + (acc.byteOffset ?? 0) + stride * (acc.count - 1) + 12 > bin.len) throw new Error(`${notSet} (positions run past the end).`);
            const out = new Float32Array(acc.count * 3);
            for (let i = 0; i < acc.count; i++) {
                const o = start + i * stride;
                out[i * 3] = dv.getFloat32(o, true); out[i * 3 + 1] = dv.getFloat32(o + 4, true); out[i * 3 + 2] = dv.getFloat32(o + 8, true);
            }
            parts.push(out);
        }
    }
    const total = parts.reduce((s, p) => s + p.length, 0);
    if (!total) throw new Error(`${notSet} (it has no points).`);
    const all = new Float32Array(total);
    let k = 0;
    for (const p of parts) { all.set(p, k); k += p.length; }
    return all;
}

/** The collider's points in three.js metres (steps 1–3's axes + scale) and the floor height (step 3).
 *  t_6e5c9cf8: the room reader's height map reads the SAME points (one reader, never a copy). */
export function colliderMetres(colliderGlb: ArrayBuffer, set: { metricScaleFactor?: number }): { X: Float64Array; Y: Float64Array; Z: Float64Array; floor: number } {
    const s = set.metricScaleFactor;
    if (!(typeof s === 'number' && Number.isFinite(s) && s > 0)) throw new Error('This 3D set has no metric scale — rebuild it, or set the size by hand.');
    const raw = glbPositions(colliderGlb);
    const n = raw.length / 3;
    // OpenCV → three.js metres
    const X = new Float64Array(n), Y = new Float64Array(n), Z = new Float64Array(n);
    for (let i = 0; i < n; i++) { X[i] = raw[i * 3] * s; Y[i] = -raw[i * 3 + 1] * s; Z[i] = -raw[i * 3 + 2] * s; }
    return { X, Y, Z, floor: percentileSorted(sortedCopy(Y), 2) };
}

/** Measure the room of a 3D set from its collision mesh. See the header for the method. */
export function measureRoom(colliderGlb: ArrayBuffer, set: { metricScaleFactor?: number }): MeasuredRoom {
    const { X, Y, Z, floor } = colliderMetres(colliderGlb, set);
    const n = X.length;

    const column: number[] = [];
    for (let i = 0; i < n; i++) if (Math.abs(X[i]) < 2 && Math.abs(Z[i]) < 4) column.push(Y[i]);
    if (!column.length) throw new Error(SET_NO_CEILING_WORDS);
    const h = percentileSorted(sortedCopy(column), 98) - floor;
    if (!(h >= MIN_ROOM_HEIGHT_M)) throw new Error(SET_NO_CEILING_WORDS);

    const lo = floor + h - 0.35, hi = floor + h + 0.15;
    const cx: number[] = [], cz: number[] = [];
    for (let i = 0; i < n; i++) if (Y[i] > lo && Y[i] < hi) { cx.push(X[i]); cz.push(Z[i]); }
    if (cx.length < MIN_CEILING_POINTS) throw new Error(SET_NO_CEILING_WORDS);
    const sx = sortedCopy(cx), sz = sortedCopy(cz);
    const xMin = percentileSorted(sx, 2), xMax = percentileSorted(sx, 98);
    const zMin = percentileSorted(sz, 2), zMax = percentileSorted(sz, 98);
    if (!(xMax - xMin > 0.5 && zMax - zMin > 0.5)) throw new Error(SET_NO_CEILING_WORDS);
    return {
        w: r2(xMax - xMin), d: r2(zMax - zMin), h: r2(h), camX: r2(-xMin), camY: r2(-zMin),
        bounds: { xMin: r2(xMin), xMax: r2(xMax), zMin: r2(zMin), zMax: r2(zMax) },
    };
}
