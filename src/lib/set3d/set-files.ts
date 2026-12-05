/* ═══════════════════════════════════════════════════════════════
   set-viewer (owner go 2026-11-29) — a location's 3D set as THREE saved files, and a camera pose in it. PURE.

   ENGINE-NEUTRAL: a set is a splat (walk in), a 360° equirectangular panorama (look around) and a room shape
   (collision mesh, GLB) — MediaKeys on the location's media (worldRef / panoramaRef / colliderRef) + two numbers
   (metricScaleFactor → metres, groundPlaneOffset → floor at y 0). World Labs (Marble / Atlas) saves these today;
   any other world engine (SpAItial Echo, Tencent HY-World, …) plugs in by saving the same three files + numbers.
   The viewer never needs the engine's link or key (Marble closes Jan 8, 2027).

   World (three.js, after the §6 load in render-set-view.ts): metres, floor y = 0, origin = the set camera spot
   (where the Main picture was taken). Forward = −z = the Main picture's view = plan North (room-landmarks.ts:
   "0 = FORWARD = plan north, +90 = right = plan east"). yawDeg 0 = North, +90 = East. pitchDeg + = up.
   ═══════════════════════════════════════════════════════════════ */

import type { BibleEntity } from '@/lib/schema';
import { lensMm } from '@/lib/coverage/geometry';
import { LENS_CHOICES } from '@/lib/coverage/lens';
import type { FocalLengthId } from '@/lib/camera-vocabulary';

export interface SetFiles {
    locationId: string;
    name: string;
    /** Splat (.spz) — walk in. */
    splatKey?: string;
    /** 360° equirectangular picture — look around. */
    panoramaKey?: string;
    /** Room shape (.glb collision mesh). Not used by the viewer yet (no collisions). */
    roomShapeKey?: string;
    metricScaleFactor: number;
    groundPlaneOffset: number;
    /** The plan spot of the set camera (metres from the room's West/North corner), when the room was measured. */
    planCam?: { x: number; y: number };
}

/** The saved files of a location's set (by id). Throws in plain words when there is nothing to open. */
export function setFilesOf(loc: Pick<BibleEntity, 'id' | 'name' | 'media' | 'set3d'>): SetFiles {
    const m = loc.media ?? {};
    if (!m.worldRef && !m.panoramaRef) throw new Error(`${loc.name} has no 3D set saved yet — build it first (Build 3D set under its Main picture).`);
    const s = loc.set3d;
    return {
        locationId: loc.id, name: loc.name,
        ...(m.worldRef ? { splatKey: m.worldRef } : {}),
        ...(m.panoramaRef ? { panoramaKey: m.panoramaRef } : {}),
        ...(m.colliderRef ? { roomShapeKey: m.colliderRef } : {}),
        metricScaleFactor: s?.metricScaleFactor ?? 1,
        groundPlaneOffset: s?.groundPlaneOffset ?? 0,
        ...(s?.room ? { planCam: { x: s.room.camX, y: s.room.camY } } : {}),
    };
}

export type SetViewMode = '360' | 'walk';

/** A camera in the set. position = metres (x East, y up from the floor, z South), origin = the set camera spot. */
export interface SetPose {
    mode: SetViewMode;
    position: [number, number, number];
    yawDeg: number;
    pitchDeg: number;
    lensMm: number;
}

/** The lens list = Blocking / Coverage's (lib/coverage/lens LENS_CHOICES), as millimetres + its words. */
export const SET_LENSES: readonly { mm: number; id: FocalLengthId; label: string }[] =
    LENS_CHOICES.map((c) => ({ mm: lensMm(c.value), id: c.value, label: c.label }));
export const SET_DEFAULT_LENS_MM = 35;

/** Where the viewer starts: the set camera spot (its height = groundPlaneOffset — the splat's origin after the
 *  floor lift), looking North (the Main picture). */
export function startPose(files: Pick<SetFiles, 'groundPlaneOffset' | 'splatKey'>, lens = SET_DEFAULT_LENS_MM): SetPose {
    return { mode: files.splatKey ? 'walk' : '360', position: [0, files.groundPlaneOffset, 0], yawDeg: 0, pitchDeg: 0, lensMm: lens };
}

const DEG = Math.PI / 180;
const r3 = (v: number) => Math.round(v * 1000) / 1000 + 0;

/** Unit look direction of a yaw/pitch (yaw 0 = −z North, 90 = +x East). */
export function lookDir(yawDeg: number, pitchDeg: number): [number, number, number] {
    const c = Math.cos(pitchDeg * DEG);
    return [Math.sin(yawDeg * DEG) * c, Math.sin(pitchDeg * DEG), -Math.cos(yawDeg * DEG) * c];
}

/** Yaw/pitch of a look direction (inverse of lookDir). Yaw in (−180, 180]. */
export function yawPitchOf(dir: readonly [number, number, number]): { yawDeg: number; pitchDeg: number } {
    const [x, y, z] = dir;
    const len = Math.hypot(x, y, z) || 1;
    const yaw = Math.atan2(x, -z) / DEG;
    return { yawDeg: r3(yaw === -180 ? 180 : yaw), pitchDeg: r3(Math.asin(Math.max(-1, Math.min(1, y / len))) / DEG) };
}

/** Compass words for a yaw: "North", "North-east", … */
export function compassWord(yawDeg: number): string {
    const names = ['North', 'North-east', 'East', 'South-east', 'South', 'South-west', 'West', 'North-west'];
    return names[((Math.round(yawDeg / 45) % 8) + 8) % 8];
}

/** The picture size for the project's frame shape ('16:9', '2.39:1', …; null/auto = 16:9): 1920 px on the long side. */
export const SET_PICTURE_LONG_PX = 1920;
export function setPictureSize(aspect: string | null | undefined): { width: number; height: number } {
    const [w, h] = String(aspect && aspect !== 'auto' ? aspect : '16:9').split(':').map(Number);
    const r = w > 0 && h > 0 ? w / h : 16 / 9;
    // ponytail: the project saves a SHAPE only (shape-not-resolution); 1920 long side, even pixels.
    const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);
    return r >= 1 ? { width: SET_PICTURE_LONG_PX, height: even(SET_PICTURE_LONG_PX / r) } : { width: even(SET_PICTURE_LONG_PX * r), height: SET_PICTURE_LONG_PX };
}

/** What a set picture keeps (the Bin item's lineage.recipe.params.pose) — the floor plan job places a camera from it. */
export interface SetPictureMeta {
    locationId: string;
    mode: SetViewMode;
    /** metres, origin = the set camera spot (x East, y up, z South). */
    position: [number, number, number];
    yawDeg: number;
    pitchDeg: number;
    lensMm: number;
    heightM: number;
    /** Unit look direction. */
    look: [number, number, number];
    /** The camera on the floor plan (metres from the room's West/North corner), when the room was measured. */
    plan?: { x: number; y: number };
    width: number;
    height: number;
}

export function setPictureMeta(files: Pick<SetFiles, 'locationId' | 'planCam'>, pose: SetPose, size: { width: number; height: number }): SetPictureMeta {
    const look = lookDir(pose.yawDeg, pose.pitchDeg).map(r3) as [number, number, number];
    const position = pose.position.map(r3) as [number, number, number];
    return {
        locationId: files.locationId, mode: pose.mode, position, yawDeg: r3(pose.yawDeg), pitchDeg: r3(pose.pitchDeg),
        lensMm: pose.lensMm, heightM: position[1], look,
        ...(files.planCam ? { plan: { x: r3(files.planCam.x + position[0]), y: r3(files.planCam.y + position[2]) } } : {}),
        width: size.width, height: size.height,
    };
}

/** "35mm · 1.6 m high · facing North-east" — the picture's plain line. */
export function setPoseWords(pose: Pick<SetPose, 'lensMm' | 'position' | 'yawDeg'>): string {
    return `${pose.lensMm}mm · ${pose.position[1].toFixed(1)} m high · facing ${compassWord(pose.yawDeg)}`;
}

/** Loud check of an asked pose against the saved files: walking needs the splat; the 360 is only from the set camera spot. */
export function checkPose(files: Pick<SetFiles, 'name' | 'splatKey' | 'panoramaKey' | 'groundPlaneOffset'>, pose: SetPose): void {
    if (!Number.isFinite(pose.lensMm) || pose.lensMm <= 0) throw new Error('The lens must be a number of millimetres (for example 35).');
    if (!pose.position.every(Number.isFinite) || !Number.isFinite(pose.yawDeg) || !Number.isFinite(pose.pitchDeg)) throw new Error('The camera position and direction must be numbers.');
    if (pose.mode === 'walk' && !files.splatKey) throw new Error(`${files.name}'s 3D set has only its 360° picture saved — it can be seen from the set camera spot only, not walked in.`);
    if (pose.mode === '360' && !files.panoramaKey) throw new Error(`${files.name}'s 3D set has no 360° picture saved — use Walk in.`);
    const [x, y, z] = pose.position;
    if (pose.mode === '360' && (Math.abs(x) > 0.01 || Math.abs(z) > 0.01 || Math.abs(y - files.groundPlaneOffset) > 0.01)) {
        throw new Error(`The 360° picture of ${files.name} is seen from the set camera spot only (${files.groundPlaneOffset.toFixed(2)} m high) — use Walk in to stand somewhere else.`);
    }
}
