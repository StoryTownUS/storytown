/* Coverage floor-plan types. Pure data, no behaviour.
   Units: metres. Angles: degrees, 0° = +x, 90° = +y.
   The floor plan is drawn in SCREEN orientation (y grows DOWN the page, like SVG),
   so a bigger angle turns to the camera's RIGHT. That matches the proof (plan.py). */

import type { Framing } from '@/lib/schema';
import type { FocalLengthId } from '@/lib/camera-vocabulary';

export interface Point {
    x: number;
    y: number;
}

/** One straight wall segment, from a to b. Distances along it (fromM/toM) are measured from a. */
export interface Wall {
    id: string;
    /** Saved name ("wall 1" / "North"; old fixtures "back of the house"). Kept for old projects and AD look-ups ONLY:
     *  words people and the model read name the compass side (compass.ts sideLabel), never this (plan §1d). */
    name: string;
    a: Point;
    b: Point;
    /** C4b: plain words for what is there, e.g. "the harbour" (filled by hand / later by C6 pictures). */
    description?: string;
}

export type Pronoun = 'he' | 'she' | 'they';

/** A person or group standing on the floor plan. */
export interface Actor {
    id: string;
    /** Display name, e.g. "conductor" or "horn section". No leading "the". */
    name: string;
    x: number;
    y: number;
    /** Which way they face, degrees. */
    facingDeg: number;
    /** Used for "with his back to the camera". Defaults to 'they'. */
    pronoun?: Pronoun;
    /** t_0683287c: the director put them here by hand (moved / placed). Re-block from the script asks first. */
    byHand?: true;
}

/** One camera setup (1A, 1B…). */
export interface CameraSetup {
    id: string;
    /** What the filmmaker sees: "1A". STEP 1: NOT saved — the shot list's name, filled by withShotList()
     *  (saved as ''). Show coverage only through withShotList, never project.coverage directly. */
    label: string;
    /** STEP 1: the shot row's size (shotFraming), filled by withShotList(). Not saved. undefined = no size yet. */
    framing?: Framing;
    /** STEP 1: the shot row's lens (focalLength), filled by withShotList(). Not saved. */
    lens?: FocalLengthId;
    x: number;
    y: number;
    /** Where the lens points. Facing = direction from (x,y) to aim. */
    aim: Point;
    /** t_0683287c: the director moved / aimed this camera by hand — re-blocking never moves it. Missing = auto. */
    byHand?: true;
    /** Who the shot is on. Decides only with `subjectsByHand`; else it is a starting note (a proposal, an old save's
     *  copy of the lens) and who the camera sees is read live (prompt-bridge `withSubjects`). */
    subjectIds: string[];
    /** Shot plan Step 3: the director picked `subjectIds` (setSetupSubjects / drawLine). Nobody picked = absent. */
    subjectsByHand?: true;
    /** Script line ids this setup covers. */
    lineIds: string[];
    /** Cut order: setups with neighbouring order values cut together. Ties break by id. */
    order: number;
}

/** C4b: inside (walls 1-4) or outside (open ground: 4 compass sides that play the role of walls). */
export type PlanSetting = 'interior' | 'exterior';

export interface FloorPlan {
    id: string;
    /** Exterior plans keep their 4 sides here too (ids side-north…): C1 rays hit them exactly like walls. */
    walls: Wall[];
    actors: Actor[];
    /** C4b. Missing (old projects) = 'interior'. */
    setting?: PlanSetting;
    /** C4b compass turn, degrees clockwise. 0 = North is up the plan. Missing (old projects) = 0 and text names no compass. */
    northDeg?: number;
    /** C16: the room's lights (placed in the Floor plan tab). Optional: old plans have none. */
    lights?: RoomLight[];
    /** C16: the room's pieces (podium, piano, table…) placed in the Floor plan tab. Optional. */
    pieces?: RoomPiece[];
    /** Room library: the doors, windows and arches in the sides. Optional: old plans have none. */
    openings?: RoomOpening[];
    /** Room library: the ready room this plan was laid from (room-library.ts id). Missing = none picked. */
    roomId?: string;
    /** Step 5: the room was picked from the scene heading, not by the director (a picked room clears it). */
    roomFrom?: 'heading';
}

/** Room library: which side an opening is in — the plan's slot, North-up frame (North = the top edge,
 *  wall-1 / side-north; East = the right edge …). Kept when Interior ↔ Exterior swaps the wall ids. */
export type RoomSide = 'North' | 'East' | 'South' | 'West';
export type RoomOpeningKind = 'door' | 'window' | 'big-window' | 'arch';

/** Room library: one door / window / archway in a side. */
export interface RoomOpening {
    id: string;
    kind: RoomOpeningKind;
    side: RoomSide;
    /** Metres along that side from its clockwise start (North: from the West corner, East: from the North
     *  corner, South: from the East corner, West: from the South corner). The middle of the opening. */
    at: number;
    /** Width in metres. */
    w: number;
    /** Plain name, e.g. "front door". */
    name: string;
}

/** C16: one piece of the room — a named thing on the floor (a podium, a piano). */
export interface RoomPiece {
    id: string;
    /** Plain name, e.g. "podium". No leading "the". */
    name: string;
    x: number;
    y: number;
    /** Room library: real size in metres (before turning). Missing (old pieces) = the plain 0.6 m mark. */
    w?: number;
    d?: number;
    /** Degrees clockwise; 90 / 270 swap w and d on the plan. Missing = 0. */
    rot?: number;
}

/** C16: one light in the room — where it stands and which way it shines (compass truth; the
 *  prompt gets frame words per camera, internal/model-dictionary.md). */
export interface RoomLight {
    id: string;
    /** Plain name, e.g. "stage lights", "window", "lamp". No leading "the". */
    name: string;
    x: number;
    y: number;
    /** Which way it shines on the plan, degrees (0° = +x, 90° = +y). */
    aimDeg: number;
    /** Hung high (stage lights, a skylight): the shot says "from above". */
    above?: boolean;
    warmth?: 'warm' | 'cool' | 'neutral';
    /** hard (harsh, crisp shadows) · soft · diffused (shadowless, flat — overcast, fluorescent). */
    quality?: 'hard' | 'soft' | 'diffused';
    /** cov-light-library: the ready-made light it was picked from (light-library.ts LIGHT_LIBRARY id). The words
     *  name it ("harsh noon sunlight", "a warm soft table lamp"). Missing = an older / ready-room light. */
    preset?: string;
    /** What the light IS (the room shelf's kinds: sun, moon, lamp, pendant …). Missing (old lights) = read from
     *  the room library (a ready room's light) or the name ("sun / daylight" → sun); else just its name. */
    kind?: LightKind;
    /** Sun / daylight / moonlight coming in through this window (a `FloorPlan.openings` id). The words name
     *  that window and its side ("through the window on the East side"); the light stands just inside it. */
    windowId?: string;
    /** Blocking v2 (a): switched off (right-click → On). Kept on the plan; the picture words skip it. Missing = on. */
    off?: boolean;
}

/** The room shelf's light kinds (room-library ROOM_SHELF.lights). Sun and moon come in through a window. */
export type LightKind = 'sun' | 'moon' | 'lamp' | 'pendant' | 'practical' | 'neon' | 'fire' | 'tv' | 'streetlight' | 'stage-light';
export const LIGHT_KINDS: readonly LightKind[] = ['sun', 'moon', 'lamp', 'pendant', 'practical', 'neon', 'fire', 'tv', 'streetlight', 'stage-light'];

/** One wall the camera's cone sees. */
export interface VisibleWall {
    wallId: string;
    /** Metres along the wall from its point a. */
    fromM: number;
    toM: number;
    /** Fraction (0..1) of everything seen in the background that is this wall. */
    share: number;
    /** Mean camera-to-wall distance over the rays that hit it. */
    avgDistM: number;
    /** 0 = leftmost in frame. */
    order: number;
    /** t_fecded87: where this wall sits ACROSS the frame, 0 = frame-left edge … 1 = frame-right edge (lens-true,
     *  the same tan mapping as frameX). Optional so hand-built VisibleWall values in old tests still type-check. */
    frameFrom?: number;
    frameTo?: number;
}

export type FrameThird = 'left' | 'centre' | 'right';

export type ActorFacing = 'toward' | 'away' | 'profile-left' | 'profile-right';
