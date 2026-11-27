/* ═══════════════════════════════════════════════════════════════
   t_bf38c5aa — a shot's SIZE is worked out from its LENS and how FAR the camera stands from what it sees.
   Owner 2026-10-29: "If I pick an 85 and move the camera far away I can make it a full shot. Size should not be
   a menu … the distance should be calculated."
     frame height at the subject  h = distance × 24 / lensMm   (full-frame sensor, 24 mm tall)
     bands on h (the EXISTING size ids, lining.ts LINE_SIZES):
       < 0.3 m Extreme Close-Up · < 0.55 Close-Up · < 0.9 Medium Close-Up · < 1.3 Medium · < 2.0 Full ·
       < 5 Wide · else Extreme Wide
   The floor plan is in METRES (types.ts, blocking.ts) — no conversion.
   Subject = the first person the camera SEES (geometry seenBy order: centre of frame first). Nobody seen = the
   distance to the wall straight down the aim (an empty frame is a wide / establishing shot).
   PURE: no React, no store, no randomness.
   ═══════════════════════════════════════════════════════════════ */
import type { Framing } from '@/lib/schema';
import type { FocalLengthId } from '@/lib/camera-vocabulary';
import type { Actor, CameraSetup, FloorPlan, Point } from './types';
import type { SceneCoverage } from './model';
import { castRay, cameraFacing, distance, lensMm, seenBy } from './geometry';
import { hasSpot, hasRoom, insideRoom } from './blocking';
import { framingLabel } from './lining';
import { sideLabel, PLAN_WORDS } from './compass';
import { frameCoverage } from './prompt-bridge';

/** Full-frame sensor height in mm. */
export const SENSOR_HEIGHT_MM = 24;

/** THE bands, tight → wide: a size holds every frame height below its `maxH` (metres). */
export const SIZE_BANDS: readonly { framing: Framing; maxH: number; aimH: number }[] = [
    { framing: 'ECU', maxH: 0.3, aimH: 0.2 },
    { framing: 'CU', maxH: 0.55, aimH: 0.42 },
    { framing: 'MCU', maxH: 0.9, aimH: 0.72 },
    { framing: 'MS', maxH: 1.3, aimH: 1.1 },
    { framing: 'FS', maxH: 2.0, aimH: 1.65 },
    { framing: 'WS', maxH: 5, aimH: 3.2 },
    { framing: 'EWS', maxH: Infinity, aimH: 7 },
];

/** How tall the frame is (metres) where the subject stands. */
export function frameHeightAt(lensMmValue: number, distanceM: number): number {
    if (!(lensMmValue > 0) || !Number.isFinite(lensMmValue)) throw new Error(`A lens of ${lensMmValue} mm is not a lens.`);
    if (!(distanceM >= 0) || !Number.isFinite(distanceM)) throw new Error(`${distanceM} m is not a distance.`);
    return (distanceM * SENSOR_HEIGHT_MM) / lensMmValue;
}

/** THE size of a shot from its lens (mm) and the camera's distance (m) to the subject. */
export function sizeFromLensAndDistance(lensMmValue: number, distanceM: number): Framing {
    const h = frameHeightAt(lensMmValue, distanceM);
    return SIZE_BANDS.find((b) => h < b.maxH)!.framing;
}

/** The inverse: how far (m) the camera stands for this size on this lens (the middle of the size's band).
 *  null = a size the lens + distance never gives (Master, Medium Wide, Big CU, Insert, Macro). */
export function distanceForSize(lensMmValue: number, framing: Framing): number | null {
    const band = SIZE_BANDS.find((b) => b.framing === framing);
    if (!band) return null;
    return (band.aimH * lensMmValue) / SENSOR_HEIGHT_MM;
}

/** The sizes lens + distance can give, tight → wide ("Extreme Close-Up, Close-Up, …"). */
export const DISTANCE_SIZES: readonly Framing[] = SIZE_BANDS.map((b) => b.framing);

/** What a camera's size is measured to: the first person it sees, or the wall down its aim. */
export interface ShotSizeNow {
    framing: Framing;
    distanceM: number;
    /** The person measured to (actor id), or null when nobody is seen. */
    subjectId: string | null;
    /** Nobody seen → the wall down the aim. */
    wallId: string | null;
}

/** The size from one camera pose (with its lens) and the people where they stand. null = no room / the aim
 *  hits no wall (camera outside the walls) and nobody is seen. */
export function sizeFromPose(plan: FloorPlan, cam: CameraSetup, actorPositions: Readonly<Record<string, Actor>>): ShotSizeNow | null {
    const mm = lensMm(cam.lens);
    const seen = seenBy({ setups: [cam], actorPositions: actorPositions as Record<string, Actor> }, cam);
    const first = seen[0] ? actorPositions[seen[0]] : undefined;
    if (first) {
        const d = distance(cam, first);
        return { framing: sizeFromLensAndDistance(mm, d), distanceM: d, subjectId: first.id, wallId: null };
    }
    if (!hasRoom(plan)) return null;
    const hit = castRay(plan, cam, cameraFacing(cam));
    if (!hit) return null;
    return { framing: sizeFromLensAndDistance(mm, hit.t), distanceM: hit.t, subjectId: null, wallId: hit.wallId };
}

/**
 * The size of ONE shot (coverage line) right now, at the still's moment (the shot's START: where the camera and
 * everyone are when it starts — the same frame `seenInShot` uses). `lens` = the shot row's lens (the shot list is
 * the boss; default = the setup's as shown). null = can't know: the camera has no spot yet, or nobody is placed in
 * this scene's Blocking — callers keep the saved size (old shots are never wiped). PURE.
 */
export function sizeInShot(
    sceneCov: SceneCoverage,
    lineId: string,
    scriptLineIds: readonly string[] | null | undefined,
    lens?: FocalLengthId,
): ShotSizeNow | null {
    const line = sceneCov.lines.find((l) => l.id === lineId);
    const setup = line ? sceneCov.setups.find((s) => s.id === line.setupId) : undefined;
    // no room drawn = no Blocking yet: keep the saved size (old shots are never wiped)
    if (!line || !setup || !hasSpot(setup) || !hasRoom(sceneCov.floorPlan) || Object.keys(sceneCov.actorPositions).length === 0) return null;
    const ids = scriptLineIds ?? [];
    const onScript = ids.includes(line.start?.lineId) && ids.includes(line.end?.lineId);
    const frame = onScript ? frameCoverage(sceneCov, line, ids, 'start') : sceneCov;
    const cam = frame.setups.find((s) => s.id === setup.id)!;
    return sizeFromPose(frame.floorPlan, { ...cam, lens: lens ?? cam.lens }, frame.actorPositions);
}

/** "Medium · 3.2 m from Cymbal Players" / "Wide · 7.5 m to the North side". `nameOf` = the person's name. */
export function sizeWords(now: ShotSizeNow, plan: FloorPlan, nameOf: (actorId: string) => string): string {
    const m = `${(Math.round(now.distanceM * 10) / 10).toFixed(1)} m`;
    const to = now.subjectId ? `from ${nameOf(now.subjectId)}` : now.wallId ? `to ${PLAN_WORDS.sideName(sideLabel(plan, now.wallId))}` : '';
    return [framingLabel(now.framing), to ? `${m} ${to}` : m].join(' · ');
}

/** The lens + distance words (sizeWords) frame the SAME size as the saved one? They start with its label. */
const sameSize = (words: string, saved: Framing) => words === framingLabel(saved) || words.startsWith(`${framingLabel(saved)} · `);

/** The camera card's read-only line = the SAVED size (owner 2026-11-13: 2B saved Full, the card said Wide → Full).
 *  Lens + distance frame the same size → its distance rides along ("Size: Full · 3.2 m from Dot"); different → the
 *  saved size alone and `lensSizeLine` says what the lens frames. No measure → the saved size + how to work it out. */
export function sizeLine(words: string | null | undefined, saved: Framing | undefined | null): string {
    if (!words) return `Size: ${saved ? framingLabel(saved) : 'none yet'} (place the camera and the people in Blocking to work it out)`;
    if (!saved) return 'Size: none saved yet';
    return sameSize(words, saved) ? `Size: ${words}` : `Size: ${framingLabel(saved)}`;
}

/** The small second line when the lens + distance frame a DIFFERENT size than the saved one — never overwrites it. */
export function lensSizeLine(words: string | null | undefined, saved: Framing | undefined | null): string | null {
    return words && (!saved || !sameSize(words, saved)) ? `lens frames it as ${words}` : null;
}

/** Where the camera stands for a size: slid along its OWN aim (forward = closer) so the subject is at the size's
 *  distance. The answer for each lens that fits is given so a refusal can suggest one. PURE. */
export type SpotForSize =
    | { ok: true; at: Point; distanceM: number }
    | { ok: false; why: 'too-far' | 'too-close' | 'off-aim'; distanceM: number };

/** A camera never stands nearer than this to the subject (m). */
export const MIN_SUBJECT_GAP_M = 0.4;

export function cameraSpotForSize(plan: FloorPlan, cam: Pick<CameraSetup, 'x' | 'y' | 'aim'>, subject: Point, lensMmValue: number, framing: Framing): SpotForSize {
    const d = distanceForSize(lensMmValue, framing);
    if (d === null) throw new Error(`${framingLabel(framing)} does not come from a lens and a distance.`);
    const len = Math.hypot(cam.aim.x - cam.x, cam.aim.y - cam.y);
    if (len < 1e-9) throw new Error('The camera has no aim.');
    const ux = (cam.aim.x - cam.x) / len, uy = (cam.aim.y - cam.y) / len;
    const rx = subject.x - cam.x, ry = subject.y - cam.y;
    const s = rx * ux + ry * uy;              // how far down the aim the subject is
    const perp = Math.abs(rx * uy - ry * ux); // how far off the aim line
    if (d < MIN_SUBJECT_GAP_M) return { ok: false, why: 'too-close', distanceM: d };
    if (d < perp) return { ok: false, why: 'off-aim', distanceM: d };
    const t = s - Math.sqrt(d * d - perp * perp);
    const at = { x: cam.x + t * ux, y: cam.y + t * uy };
    if (hasRoom(plan) && !insideRoom(plan, at)) return { ok: false, why: 'too-far', distanceM: d }; // no walls drawn = no limit
    return { ok: true, at, distanceM: d };
}
