/* ═══════════════════════════════════════════════════════════════
   t_fecded87 → t_673ac818 — the BACKGROUND behind the subject for one frame of a shot (COVERAGE-PLAN §1d).
   Owner 10-31: one Main picture → 3D set → floor plan. The background is RENDERED from the location's 3D set
   through the shot's camera; the 4 side pictures are retired (their old cut path is gone; saved pictures stay
   in the Bin, unused).

     cropForShot(cov, lineId, frame, ctx)  → the camera for this frame (pose, lens, Angle height + tilt), the
                                             walls the lens sees (for the Blocking diagram's slices), plain-words
                                             reasons the picture can't be made yet (`missing`), and the cache key
     cropWords(crop)                       → "3D set view (35mm)"
     CAMERA_HEIGHT                         → the camera's height + tilt for each Angle (Eye level 1.6 m level …)
     setBackgroundCropOp / currentBackgroundCrop → save / read the made picture on the shot (by line id + frame)

   The walls the lens sees are C1's visibleWalls (the SAME 121 rays — no second copy).

   PURE: no React, no store, no network, no randomness. Same input = same answer. The picture itself (rendered from
   the set, putMediaToBin → MediaKey, cached per shot + pose) is made by components/coverage/background-crop-actions.ts.
   ═══════════════════════════════════════════════════════════════ */

import type { CameraAngleId, FocalLengthId } from '@/lib/camera-vocabulary';
import type { CameraSetup } from './types';
import type { SavedBackgroundCrop, SceneCoverage } from './model';
import { bearing, lensMm, visibleWalls, FRAME_MM } from './geometry';
import { wallCompass, type CompassSide } from './compass';
import { cameraMoveOf, type CameraPose } from './dance';
import type { LocationSet3D } from './location-set';
import { PLAN_NOT_SET_ROOM_WORDS, setViewKey } from './set-view';
import { setRoomId } from './room-apply';

const DEG = Math.PI / 180;

/** Job 28: the frame size is part of a crop's key, so a crop made on another frame size (the old 27.99 mm sensor,
 *  saved before this part existed) reads "out of date — press Make background view". */
const FRAME_KEY = `ff${FRAME_MM.w}x${FRAME_MM.h}`;

export type CropFrame = 'start' | 'end';

/** A camera's height (metres) and tilt (degrees, + = up) for each Angle on the shot row. Film defaults: a level
 *  eye-line at 1.6 m; High looks down from above head height; Low looks up from waist height. */
export const CAMERA_HEIGHT: Readonly<Record<CameraAngleId, { heightM: number; tiltDeg: number }>> = {
    'eye-level': { heightM: 1.6, tiltDeg: 0 },
    'none': { heightM: 1.6, tiltDeg: 0 },
    'dutch': { heightM: 1.6, tiltDeg: 0 },
    'high': { heightM: 2.6, tiltDeg: -20 },
    'low': { heightM: 0.6, tiltDeg: 15 },
    'worm': { heightM: 0.2, tiltDeg: 30 },
    'overhead': { heightM: 4, tiltDeg: -80 },
};

/** A wall smaller than this share of the background is left out of the diagram (a one-ray sliver). */
export const CROP_MIN_SHARE = 0.02;

/** One wall the lens sees behind the subject (the Blocking diagram draws this slice on the wall). */
export interface CropSide {
    /** "North" */
    name: CompassSide;
    wallId: string;
    /** 0..1 of the background that is this wall (shares of the kept walls add to 1). */
    share: number;
    /** Where this slice sits across the FRAME: 0 = frame-left edge … 1 = frame-right edge. */
    frameFrom: number;
    frameTo: number;
    /** Mean camera → wall depth along the lens axis, metres. */
    distM: number;
    /** Metres along the wall from its point a. */
    fromM: number;
    toM: number;
}

export interface ShotBackgroundCrop {
    lineId: string;
    frame: CropFrame;
    /** The camera where this frame has it (the move's start or end; no move = the setup's spot). */
    pose: CameraPose;
    lensMm: number;
    heightM: number;
    tiltDeg: number;
    /** previs-2b: a level shot on a person whose head is well off the camera's height (a child, a giant) looks at
     *  their head (m above the floor). Absent = it looks level / along the Angle's tilt. */
    aimHeightM?: number;
    /** The walls the lens sees, left → right across the frame (diagram only). */
    sides: CropSide[];
    /** Plain-words reasons the picture can't be made yet ("Build the 3D set for Rosie's Bar first."). */
    missing: string[];
    /** Same camera + lens + angle + set = same key: the made image is cached under it (ends in `set:<worldId>@…`;
     *  a rebuilt set = a new picture). */
    poseKey: string;
    /** Always the location's 3D set (t_673ac818; the side-picture cut is retired). */
    from: 'set';
    /** The splat to load (the location's media.worldRef MediaKey), when the set is ready. */
    worldRef?: string;
    /** The scene's Story Bible location (the set's owner), when it has one. */
    locationId?: string;
}

export interface CropContext {
    /** The shot row's Angle (height + tilt). Missing = eye level. */
    cameraAngle?: CameraAngleId | null;
    /** The SHOT row's lens (wins over the setup's, which is its first shot's). */
    lens?: FocalLengthId | null;
    /** previs-2b: the shot row's own camera height (stood there in the 3D room); wins over the Angle's. */
    cameraHeightM?: number | null;
    /** previs-2b: the head height (bodies headHeightM) of the person the shot is on, when it is on one. */
    subjectHeadM?: number | null;
    /** The scene's Story Bible location (sceneLocationId) + its name, for the loud words. undefined = none. */
    locationId?: string;
    locationName?: string;
    /** The location's 3D set (BibleEntity.set3d) + its splat (media.worldRef). */
    set3d?: LocationSet3D;
    worldRef?: string;
}

/** THE loud words (shot card, AD, maker). */
export const NO_LOCATION_WORDS = 'This scene has no Story Bible location yet — give its shots a location, then build its 3D set in the Story Bible.';
export const noSetWords = (locationName?: string): string => `Build the 3D set for ${locationName || 'this location'} first.`;
export const setBuildingWords = (locationName?: string): string =>
    `The 3D set for ${locationName || 'this location'} is still building — the background can be made when it is ready.`;
export const setNoFileWords = (locationName?: string): string =>
    `The 3D set for ${locationName || 'this location'} is missing its file — build the 3D set again in the Story Bible.`;
export const setNoRoomWords = (locationName?: string, why?: string): string =>
    `The 3D set for ${locationName || 'this location'} has no measured floor plan${why ? ` (${why.replace(/[.\s]+$/, '')})` : ''} — rebuild the 3D set in the Story Bible.`;

/** The camera card's ONE-line warning ("No 3D set yet") — null when the set is there (the full words say the rest). */
export function bibleWarningLine(crop: Pick<ShotBackgroundCrop, 'missing'>): string | null {
    if (crop.missing.includes(NO_LOCATION_WORDS)) return 'No Story Bible location yet';
    if (crop.missing.some((m) => m.startsWith('Build the 3D set for '))) return 'No 3D set yet';
    return null;
}

const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** previs-2b: a level shot looks at its person's head when that head is this far (m) or more off the camera's height;
 *  nearer = level, as before (an adult at eye level: no change, no new picture). */
export const AIM_AT_HEAD_FROM_M = 0.15;

/** Where a level shot (tilt 0) looks: the subject's head when it is AIM_AT_HEAD_FROM_M or more off the camera height. */
export function aimAtHead(tiltDeg: number, heightM: number, headM: number | null | undefined): number | undefined {
    if (tiltDeg !== 0 || !Number.isFinite(headM) || headM! <= 0) return undefined;
    return Math.abs(headM! - heightM) >= AIM_AT_HEAD_FROM_M ? headM! : undefined;
}

/** The camera pose for one frame of a shot: the move's start / end; no move = the setup's spot. */
export function cropPose(cov: SceneCoverage, lineId: string, frame: CropFrame): { pose: CameraPose; setup: CameraSetup } {
    const line = cov.lines.find((l) => l.id === lineId);
    if (!line) throw new Error('That shot is not on this scene\'s lined script.');
    const setup = cov.setups.find((s) => s.id === line.setupId);
    if (!setup) throw new Error('That shot has no camera setup.');
    const move = cameraMoveOf(cov, lineId);
    const pose = move ? (frame === 'end' ? move.end : move.start) : { x: setup.x, y: setup.y, aim: { ...setup.aim } };
    return { pose, setup };
}

/** djb2 → 8 hex chars. Deterministic (the MediaKey + cache key of a made background). */
export function shortHash(s: string): string {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return h.toString(16).padStart(8, '0');
}

/** Why the set can't give this scene its background (plain words), or [] when it can. */
function setMissing(cov: SceneCoverage, ctx: CropContext): string[] {
    if (!ctx.locationId) return [NO_LOCATION_WORDS];
    const set = ctx.set3d, name = ctx.locationName;
    if (!set || (set.status !== 'ready' && set.status !== 'building')) return [noSetWords(name)];
    if (set.status === 'building') return [setBuildingWords(name)];
    if (!ctx.worldRef) return [setNoFileWords(name)];
    if (!set.room) return [setNoRoomWords(name, set.roomError)];
    if (cov.floorPlan.roomId !== setRoomId(ctx.locationId)) return [PLAN_NOT_SET_ROOM_WORDS];
    if (!cov.floorPlan.walls.length) return ['This floor plan has no walls yet — the 3D set cannot be lined up with it.'];
    return [];
}

/**
 * THE background for one frame of a shot: its camera, the walls it sees, and why it can't be made yet.
 * `cov` = coverage AS SHOWN (withShotList — the setup's lens is the shot list's lens). Throws only on a bad
 * shot id; a missing location / set / wrong plan is reported in `missing` (the maker refuses loudly with them).
 */
export function cropForShot(cov: SceneCoverage, lineId: string, frame: CropFrame, ctx: CropContext = {}): ShotBackgroundCrop {
    const { pose, setup } = cropPose(cov, lineId, frame);
    const plan = cov.floorPlan;
    const cam: CameraSetup = { ...setup, x: pose.x, y: pose.y, aim: { x: pose.aim.x, y: pose.aim.y } };
    const mm = lensMm(ctx.lens && ctx.lens !== 'none' ? ctx.lens : setup.lens);
    const angle = CAMERA_HEIGHT[ctx.cameraAngle ?? 'eye-level'] ?? CAMERA_HEIGHT['eye-level'];
    const ownHeight = Number.isFinite(ctx.cameraHeightM) && ctx.cameraHeightM! > 0 ? Math.round(ctx.cameraHeightM! * 100) / 100 : null;
    const heightM = ownHeight ?? angle.heightM, tiltDeg = angle.tiltDeg;
    const aimHeightM = aimAtHead(tiltDeg, heightM, ctx.subjectHeadM);

    const sides: CropSide[] = [];
    for (const v of visibleWalls(plan, cam).filter((x) => x.share >= CROP_MIN_SHARE)) {
        const w = plan.walls.find((x) => x.id === v.wallId)!;
        const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
        const u = (v.fromM + v.toM) / 2 / len;
        const mid = { x: w.a.x + (w.b.x - w.a.x) * u, y: w.a.y + (w.b.y - w.a.y) * u };
        const face = bearing(cam, cam.aim) * DEG;
        const d = Math.max(0.1, (mid.x - cam.x) * Math.cos(face) + (mid.y - cam.y) * Math.sin(face));
        sides.push({
            name: wallCompass(plan, v.wallId), wallId: v.wallId, share: v.share,
            frameFrom: r4(v.frameFrom ?? 0), frameTo: r4(v.frameTo ?? 1), distM: r4(d), fromM: r4(v.fromM), toM: r4(v.toM),
        });
    }
    const total = sides.reduce((s, x) => s + x.share, 0);
    for (const s of sides) s.share = r4(total > 0 ? s.share / total : 1 / sides.length);
    sides.sort((a, b) => a.frameFrom - b.frameFrom || (a.wallId < b.wallId ? -1 : 1));

    const missing = setMissing(cov, ctx);
    const set = ctx.set3d;
    const r3 = (n: number) => n.toFixed(3);
    const poseKey = [
        lineId, frame, `${r3(pose.x)},${r3(pose.y)}>${r3(pose.aim.x)},${r3(pose.aim.y)}`, `${mm}mm`, FRAME_KEY, ctx.cameraAngle ?? 'eye-level',
        // previs-2b: only when set (old keys — and the pictures made under them — stay the same)
        ...(ownHeight !== null ? [`h${ownHeight}`] : []), ...(aimHeightM !== undefined ? [`aim${aimHeightM}`] : []),
        set && set.status === 'ready' && ctx.worldRef ? setViewKey(plan, set, set.worldId ?? ctx.worldRef) : 'no-set',
    ].join('|');
    return {
        lineId, frame, pose: { x: pose.x, y: pose.y, aim: { ...pose.aim } }, lensMm: mm, heightM, tiltDeg, ...(aimHeightM !== undefined ? { aimHeightM } : {}), sides, missing, poseKey,
        from: 'set',
        ...(set?.status === 'ready' && ctx.worldRef ? { worldRef: ctx.worldRef } : {}),
        ...(ctx.locationId ? { locationId: ctx.locationId } : {}),
    };
}

/** "3D set view (35mm)". */
export function cropWords(crop: Pick<ShotBackgroundCrop, 'lensMm'>): string {
    return `3D set view (${Math.round(crop.lensMm)}mm)`;
}

/** Save a made background on its shot + frame (NEW coverage; throws on a bad id or a passing address). */
export function setBackgroundCropOp(cov: SceneCoverage, lineId: string, frame: CropFrame, saved: SavedBackgroundCrop): SceneCoverage {
    if (!cov.lines.some((l) => l.id === lineId)) throw new Error('That shot is not on this scene\'s lined script.');
    if (frame !== 'start' && frame !== 'end') throw new Error('A background crop is for the first or the last frame of a shot.');
    if (!saved.mediaKey || /^(blob:|data:|https?:)/i.test(saved.mediaKey)) throw new Error('A background crop must be saved in the Bin (a media key), never a passing address.');
    const all = { ...(cov.backgroundCrops ?? {}) };
    if (saved.rawMediaKey && /^(blob:|data:|https?:)/i.test(saved.rawMediaKey)) throw new Error('A background crop must be saved in the Bin (a media key), never a passing address.');
    all[lineId] = { ...(all[lineId] ?? {}), [frame]: {
        poseKey: saved.poseKey, mediaKey: saved.mediaKey, words: saved.words, ...(saved.from ? { from: saved.from } : {}),
        ...(saved.cleaned ? { cleaned: true } : {}), ...(saved.rawMediaKey ? { rawMediaKey: saved.rawMediaKey } : {}),
        ...(saved.cleanError ? { cleanError: saved.cleanError } : {}),
    } };
    return { ...cov, backgroundCrops: all };
}

/** The saved background for this shot + frame ONLY if it was made for the camera / lens / set as they are now. */
export function currentBackgroundCrop(cov: SceneCoverage, crop: Pick<ShotBackgroundCrop, 'lineId' | 'frame' | 'poseKey'>): SavedBackgroundCrop | null {
    const s = cov.backgroundCrops?.[crop.lineId]?.[crop.frame];
    return s && s.poseKey === crop.poseKey ? s : null;
}

/** The made image's size: the full-frame 36 × 24 sensor shape. */
export const CROP_IMAGE_W = 1536;
export const CROP_IMAGE_H = 1024;
