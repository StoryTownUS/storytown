/* ═══════════════════════════════════════════════════════════════
   t_c78696a0 / t_673ac818 — a shot's camera placed in the location's 3D SET (§6 math).

     setCameraFor(crop, plan, set, locationId) → { position, look, vFovDeg } in three.js world coords AFTER the §6
                                      load (quaternion (1,0,0,0), scale metricScaleFactor, position.y =
                                      groundPlaneOffset ⇒ floor at y = 0, metres)
     setRoomFor(plan, set, locationId) → the loud check alone (ready, measured, plan = this set's room)
     setVerticalFovDeg(mm, aspect?) → vertical field of view on the Full frame (= geometry.verticalFov, the plan's sum)
     FRAME_MM                       → 36 × 24 mm (Job 28: one frame size everywhere)
     setViewKey(plan, set, worldId) → the cache part of a set picture ("set:<worldId>@…"): a rebuilt set, a moved
                                      set camera spot or a moved room on the plan = a new picture
     PLAN_NOT_SET_ROOM_WORDS        → THE loud words when the scene's plan is not the set's room
     worldPointOfPlan / planPointFromWorld → blocking-3d: plan metres ↔ the set's floor (x, z), both ways (< 1 cm)
     yawOfPlanFacing / planFacingOfYaw     → a person's plan facing ↔ a set yaw
     planCameraOfSetView            → "Put the camera here": a set view (spot + yaw) → plan camera spot + aim

   ALIGNMENT (t_673ac818, owner 10-31: one Main picture → 3D set → floor plan):
     - the scene's floor plan IS the set's measured room (`set3d.room` {w, d, h, camX, camY}, laid as the
       "From the 3D set" Ready room, roomId `set:<locationId>`). Any other room → refused loudly (no guess);
     - plan origin = the room's MIN CORNER (the plan walls' min x / min y); the set camera (world x 0, z 0, where
       the Main picture was taken) stands at (camX, camY) metres from that corner;
     - plan x = world x, plan y (down the plan) = world +z, so the plan's North (top) = world −z = the Main
       picture's view. The room box is laid along the plan axes, so the compass turn (northDeg) does not move it;
     - y = the Angle's camera height (CAMERA_HEIGHT); the look point is the aim at heightM + tan(tilt)·distance.
   The pose / lens / Angle are cropForShot's (cropPose, CAMERA_HEIGHT).

   PURE: no three.js, no React, no store, no network, no randomness. The picture itself is made in the browser by
   src/lib/set3d/render-set-view.ts (the renderer is injected so the actions run in node tests).
   ═══════════════════════════════════════════════════════════════ */

import type { FloorPlan } from './types';
import type { LocationSet3D } from './location-set';
import type { ShotBackgroundCrop } from './background-crop';
import { setRoomId } from './room-apply';
import { FRAME_MM, verticalFov } from './geometry';

const DEG = Math.PI / 180;

/** Job 28: the 3D set uses THE one frame size (Full frame 36 × 24 mm, geometry.FRAME_MM) — re-exported here. */
export { FRAME_MM };

/** The scene's plan is not the room measured from the set → no background from the set (never a silent guess). */
export const PLAN_NOT_SET_ROOM_WORDS = 'This scene\'s floor plan is not the 3D set\'s room — pick \'From the 3D set\' to shoot backgrounds from the set.';
/** The set is ready but its room was not measured. */
export const SET_NO_ROOM_WORDS = 'The 3D set has no measured floor plan yet — rebuild the 3D set in the Story Bible.';

export type Vec3 = [number, number, number];

/** A camera in the set (three.js world, metres, floor y = 0). */
export interface SetCamera {
    position: Vec3;
    /** The point the lens looks at (three.js camera.lookAt). */
    look: Vec3;
    /** Vertical field of view, degrees (three.js PerspectiveCamera.fov). */
    vFovDeg: number;
}

/** What the browser renderer needs to make one picture from the set. */
export interface SetViewRequest {
    /** The set's splat (MediaKey on the location's media.worldRef). */
    worldRef: string;
    set: LocationSet3D;
    camera: SetCamera;
    width: number;
    height: number;
}

/** Renders one picture of the set → PNG. Injected (tests run in node; the app uses render-set-view.ts). */
export type RenderSetView = (req: SetViewRequest) => Promise<Blob>;

/** Vertical field of view (degrees) of a lens in the 3D set, on the ONE Full frame (FRAME_MM) — the SAME sum as the
 *  plan cone (`geometry.verticalFov`). The picture keeps the frame's full 36 mm width, so its height is 36 / aspect
 *  (3:2 crop picture = 24 mm; 16:9 = 20.25 mm) and its horizontal angle is always `horizontalFov(mm)`. */
export function setVerticalFovDeg(mm: number, aspect: number = FRAME_MM.w / FRAME_MM.h): number {
    return verticalFov(mm, aspect);
}

/** The plan's room min corner (= the set room's origin). Throws when the plan has no walls. */
function planCorner(plan: Pick<FloorPlan, 'walls'>): { x: number; y: number } {
    if (!plan.walls.length) throw new Error('This floor plan has no walls yet — the 3D set cannot be lined up with it.');
    return { x: Math.min(...plan.walls.flatMap((w) => [w.a.x, w.b.x])), y: Math.min(...plan.walls.flatMap((w) => [w.a.y, w.b.y])) };
}

const r6 = (v: number) => Math.round(v * 1e6) / 1e6 + 0; // + 0: no −0

/** Loud check: the set is ready + measured and the plan is THIS location's set room. Returns the room. */
export function setRoomFor(
    plan: Pick<FloorPlan, 'roomId'>, set: Pick<LocationSet3D, 'status' | 'room'>, locationId: string,
): NonNullable<LocationSet3D['room']> {
    if (set.status !== 'ready') throw new Error('The 3D set is not ready yet — the background can be made when it is ready.');
    if (!set.room) throw new Error(SET_NO_ROOM_WORDS);
    if (plan.roomId !== setRoomId(locationId)) throw new Error(PLAN_NOT_SET_ROOM_WORDS);
    return set.room;
}

/**
 * THE camera for a shot's frame in the location's 3D set. `crop` = cropForShot's answer (its pose, lens, height,
 * tilt). Throws in plain words when the set is not ready / not measured, or the plan is not the set's room.
 */
export function setCameraFor(
    crop: Pick<ShotBackgroundCrop, 'pose' | 'lensMm' | 'heightM' | 'tiltDeg' | 'aimHeightM'>,
    plan: Pick<FloorPlan, 'walls' | 'roomId'>,
    set: Pick<LocationSet3D, 'status' | 'room'>,
    locationId: string,
): SetCamera {
    const cam = worldPointOfPlan(crop.pose, plan, set, locationId);
    const aim = worldPointOfPlan(crop.pose.aim, plan, set, locationId);
    let hx = aim.x - cam.x, hz = aim.z - cam.z;
    let dist = Math.hypot(hx, hz);
    if (dist < 1e-6) { hx = 0; hz = -1; dist = 1; } // aim on the camera: look North
    // previs-2b: a shot on a person whose head is well off the camera height looks at that head (crop.aimHeightM)
    const lookY = crop.aimHeightM ?? crop.heightM + Math.tan(crop.tiltDeg * DEG) * dist;
    const look: Vec3 = [cam.x + hx, lookY, cam.z + hz];
    return {
        position: [r6(cam.x), r6(crop.heightM), r6(cam.z)],
        look: [r6(look[0]), r6(look[1]), r6(look[2])],
        vFovDeg: setVerticalFovDeg(crop.lensMm),
    };
}

/** blocking-3d: a plan spot (metres from the plan's origin) → the set's floor (three.js world x East, z South, metres,
 *  origin = the set camera spot). THE one plan → world sum (setCameraFor uses it). Loud like setRoomFor. */
export function worldPointOfPlan(
    p: { x: number; y: number }, plan: Pick<FloorPlan, 'walls' | 'roomId'>, set: Pick<LocationSet3D, 'status' | 'room'>, locationId: string,
): { x: number; z: number } {
    const room = setRoomFor(plan, set, locationId);
    const o = planCorner(plan);
    return { x: p.x - o.x - room.camX, z: p.y - o.y - room.camY };
}

/** blocking-3d: the inverse — a spot on the set's floor (world x, z) → the plan spot (metres). Round trip < 1 cm. */
export function planPointFromWorld(
    w: { x: number; z: number }, plan: Pick<FloorPlan, 'walls' | 'roomId'>, set: Pick<LocationSet3D, 'status' | 'room'>, locationId: string,
): { x: number; y: number } {
    const room = setRoomFor(plan, set, locationId);
    const o = planCorner(plan);
    return { x: r6(w.x + o.x + room.camX), y: r6(w.z + o.y + room.camY) };
}

/** blocking-3d: a plan facing (Actor.facingDeg: 0 = plan right = East, 90 = down = South) ↔ a set yaw
 *  (set-files SetPose: 0 = North, 90 = East). Plan y = world +z, so the turn is a plain 90°. */
export function yawOfPlanFacing(facingDeg: number): number {
    const y = (((facingDeg + 90) % 360) + 360) % 360;
    return r6(y > 180 ? y - 360 : y);
}
export function planFacingOfYaw(yawDeg: number): number {
    return r6((((yawDeg - 90) % 360) + 360) % 360);
}

/** blocking-3d: where a set camera standing at world (x, z) looking at `yawDeg` puts a plan camera: its spot + an aim
 *  point `aimDistM` metres along the look (the plan keeps the old aim distance, so the size only changes by the walk). */
export function planCameraOfSetView(
    view: { x: number; z: number; yawDeg: number }, aimDistM: number,
    plan: Pick<FloorPlan, 'walls' | 'roomId'>, set: Pick<LocationSet3D, 'status' | 'room'>, locationId: string,
): { at: { x: number; y: number }; aim: { x: number; y: number } } {
    const at = planPointFromWorld(view, plan, set, locationId);
    const d = aimDistM > 0.05 ? aimDistM : 3;
    return { at, aim: { x: r6(at.x + Math.sin(view.yawDeg * DEG) * d), y: r6(at.y - Math.cos(view.yawDeg * DEG) * d) } };
}

/** The cache part of a picture made from the set: the set (worldId) + its camera spot + where the room sits. */
export function setViewKey(plan: Pick<FloorPlan, 'walls'>, set: Pick<LocationSet3D, 'room'>, worldId: string): string {
    const o = plan.walls.length ? planCorner(plan) : { x: 0, y: 0 };
    const r = set.room;
    return `set:${worldId}@${o.x.toFixed(3)},${o.y.toFixed(3)}c${r ? `${r.camX.toFixed(3)},${r.camY.toFixed(3)}` : '-'}`;
}
