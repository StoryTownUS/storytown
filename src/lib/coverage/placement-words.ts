/* ═══════════════════════════════════════════════════════════════
   Coverage C6a: placement words for ONE shot (plan §19 C6, §11b C6 "Depth layers", §21).

   placementWords(scene, setupId, { characterName }) → { text, parts } in plain film English,
   built ONLY from the saved plan (C1 geometry): who is in the camera's cone, who stands between
   the camera and the subject, which way each one faces relative to the camera, and which
   wall / compass side fills the background (with its words).

     Depth layers   foreground = anyone in frame nearer the camera than the nearest subject
                    middle     = the subject(s) (+ anyone else at their depth)
                    background = the wall / side crop (+ people well behind the subject)
     Missing data   says so (parts.missing / parts.unplaced), never invents a spot.

   REUSES the one text tables: facing / thirds / out-of-frame in geometry.ts, walls / sides
   in compass.ts (PLAN_WORDS via backgroundWords), sizes in lining.ts. Only the sentence
   shapes of this card live in PLACEMENT_WORDS below.

   PURE: no React, no store, no randomness. Ids everywhere; array order means nothing.
   ═══════════════════════════════════════════════════════════════ */

import type { Actor, CameraSetup, FloorPlan, FrameThird, Pronoun } from './types';
import type { SceneCoverage } from './model';
import { sceneFloorPlan } from './model';
import {
    distance, facingDetail, facingRelDeg, frameThird, frameX, lensMm, offAxisDeg, possessive, backgroundSideIds,
    FACING_DETAIL_WORDS, THIRD_WORDS, outOfFrameWords, type FacingDetail, type LookSide,
} from './geometry';
import { backgroundWords } from './compass';
import { sizeLabel } from './lining';
import { hasRoom, hasSpot } from './blocking';
import { openingMid } from './light-outside';

export type DepthLayer = 'foreground' | 'middle' | 'background';
export type PlacementMissing = 'floor plan' | 'camera spot' | 'actor spots';

export interface PlacedPerson {
    id: string;
    name: string;
    layer: DepthLayer;
    /** One of the setup's subjects. */
    subject: boolean;
    /** 0 = frame-left, 1 = frame-right. */
    frameX: number;
    third: FrameThird;
    facing: FacingDetail;
    /** Where they look in frame; null when facing the camera or with their back to it. */
    looks: LookSide | null;
    distanceM: number;
    text: string;
}

export interface PlacementParts {
    setupId: string;
    label: string;
    size: string;
    lensMm: number;
    /** Camera to the nearest subject in frame, metres (null: no subject in frame). */
    distanceM: number | null;
    /** The camera sentence: "Medium shot of MARA from her left side, 3 m away, 35 mm." */
    camera: string;
    foreground: PlacedPerson[];
    middle: PlacedPerson[];
    /** C12: `groups` = the background group(s) a featured subject belongs to — their GROUP picture is
     *  the background layer behind the subject (who has their own picture). Words only. */
    background: { people: PlacedPerson[]; sideIds: string[]; text: string; groups: BackgroundGroupLayer[] };
    outOfFrame: { id: string; name: string; behindCamera: boolean; text: string }[];
    missing: PlacementMissing[];
    /** Shot plan Step 9: the room's doors, windows and pieces inside this frame (roomThirds). */
    room?: RoomInFrame[];
    /** Subjects (ids) with no spot on the plan yet. */
    unplaced: string[];
    /** One sentence per missing thing. */
    missingText: string[];
}

/** One of the room's things inside a frame: which third its middle is in. */
export interface RoomInFrame { name: string; third: FrameThird }
/** How many room things are said (doors and windows first, then the biggest pieces). */
const ROOM_SAID = 8;

/** Shot plan Step 9 (decision 6): the room's things in frame thirds, measured like the people (frameX, the camera's own
 *  lens), left to right. Same name + same third = said once.
 *  ponytail: a thing's MIDDLE is measured; a wide counter half in frame whose middle is out is not said. */
export function roomThirds(plan: FloorPlan, cam: CameraSetup): RoomInFrame[] {
    if (!hasRoom(plan) || !hasSpot(cam)) return [];
    const at = [
        ...[...(plan.openings ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1)).map((o) => ({ name: o.name, x: frameX(cam, openingMid(plan, o)) })),
        ...[...(plan.pieces ?? [])].sort((a, b) => (b.w ?? 0.6) * (b.d ?? 0.6) - (a.w ?? 0.6) * (a.d ?? 0.6) || (a.id < b.id ? -1 : 1)).map((p) => ({ name: p.name, x: frameX(cam, p) })),
    ];
    const out = new Map<string, RoomInFrame & { x: number }>();
    for (const { name, x } of at) {
        const plain = name.trim().toLowerCase().replace(/^the /, '');
        if (x === null || !plain) continue;
        const third = frameThird(x), key = `${plain}|${third}`;
        if (!out.has(key) && out.size < ROOM_SAID) out.set(key, { name: plain, third, x });
    }
    return [...out.values()].sort((a, b) => a.x - b.x || (a.name < b.name ? -1 : 1)).map(({ name, third }) => ({ name, third }));
}

/** "the window is in the left third of the frame". */
export const roomThirdWords = (r: RoomInFrame): string => `the ${r.name} is in the ${r.third === 'centre' ? 'middle' : r.third} third of the frame`;

export interface PlacementWords { text: string; parts: PlacementParts }

/** C12: one background group behind its featured member(s) in this shot. */
export interface BackgroundGroupLayer {
    id: string;
    name: string;
    /** The setup's subjects featured from this group. */
    subjectIds: string[];
    /** "the Orchestra group (group picture)". */
    text: string;
}

export interface PlacementContext {
    /** Display name for a character id (Bible); falls back to the saved spot's name. */
    characterName: (id: string) => string | undefined | null;
    /** C12: the background group a character is featured from (Bible groupLink), or null. Missing = none. */
    groupOf?: (id: string) => { id: string; name: string } | undefined | null;
}

/** Nearer than the nearest subject by more than this = foreground. */
const FOREGROUND_GAP_M = 0.3;
/** Further than the farthest subject by more than this = background. */
const BACKGROUND_GAP_M = 1.5;

/** The sentence shapes of this card (film words). Facing / thirds / walls come from their own tables. */
export const PLACEMENT_WORDS = {
    camera: (size: string, of: string | null, angle: string | null, distM: string | null, mm: number) =>
        `${size} shot${of ? ` of ${of}` : ''}${angle ? ` ${angle}` : ''}${distM ? `, ${distM} m away` : ''}, ${mm} mm.`,
    /** Where the camera stands, seen from a single subject (same cuts as the facing scale). */
    angle: (f: FacingDetail, side: LookSide | null, p: Pronoun | undefined) => {
        const his = possessive(p);
        switch (f) {
            case 'toward': return 'from the front';
            case 'three-quarter-toward': return `from ${his} front ${side}`;
            case 'profile': return `from ${his} ${side} side`;
            case 'three-quarter-away': return `from behind ${his} ${side} shoulder`;
            case 'away': return 'from behind';
        }
    },
    person: (name: string, third: FrameThird, facing: string) => `${name} is in the ${THIRD_WORDS[third]}, ${facing}.`,
    foreground: (sentence: string) => `In the foreground, ${sentence}`,
    furtherBack: (sentence: string) => `Further back, ${sentence}`,
    missing: {
        'floor plan': 'No floor plan yet: set up the floor plan.',
        'camera spot': 'No camera spot yet: place the camera on the floor plan.',
        'actor spots': 'No actor spots yet: place the characters on the floor plan.',
    } as Record<PlacementMissing, string>,
    unplaced: (names: string[]) => `No spot yet for ${joinAnd(names)}.`,
    /** C12: the group picture as the background layer. */
    groupLayer: (group: string) => `the ${group} group (group picture)`,
    behindSubject: (names: string[], layer: string) => `Behind ${joinAnd(names)}: ${layer}.`,
} as const;

/** C12: the groups the setup's subjects are featured from, in subject-id order (one entry per group). */
function groupLayers(subjectIds: readonly string[], ctx: PlacementContext): BackgroundGroupLayer[] {
    if (!ctx.groupOf) return [];
    const out = new Map<string, BackgroundGroupLayer>();
    for (const id of [...subjectIds].sort()) {
        const g = ctx.groupOf(id);
        if (!g) continue;
        const have = out.get(g.id) ?? { id: g.id, name: g.name, subjectIds: [], text: PLACEMENT_WORDS.groupLayer(g.name) };
        have.subjectIds.push(id);
        out.set(g.id, have);
    }
    return [...out.values()];
}

function joinAnd(xs: string[]): string {
    return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

/** "3" / "2.8" / "12". */
function metres(d: number): string {
    return d >= 10 ? String(Math.round(d)) : String(Math.round(d * 10) / 10);
}

const byFrame = (a: PlacedPerson, b: PlacedPerson) => a.frameX - b.frameX || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * The placement words for one setup of one scene. Throws (plain words) on a setup id not in the scene.
 * Same input → same answer.
 */
export function placementWords(scene: SceneCoverage, setupId: string, ctx: PlacementContext): PlacementWords {
    const cam = scene.setups.find((s) => s.id === setupId);
    if (!cam) throw new Error(`Camera setup "${setupId}" is not in this scene's coverage.`);
    const plan = sceneFloorPlan(scene);
    const nameOf = (id: string, fallback?: string) => ctx.characterName(id) || fallback || id;
    const size = sizeLabel(cam.framing);
    const mm = lensMm(cam.lens);

    const missing: PlacementMissing[] = [];
    if (!hasRoom(plan)) missing.push('floor plan');
    if (hasRoom(plan) && !hasSpot(cam)) missing.push('camera spot');
    const subjectIds = [...new Set(cam.subjectIds)];
    const unplaced = subjectIds.filter((id) => !scene.actorPositions[id]);
    if (Object.keys(scene.actorPositions).length === 0 || unplaced.length > 0) missing.push('actor spots');

    const parts: PlacementParts = {
        setupId: cam.id, label: cam.label, size, lensMm: mm, distanceM: null,
        camera: PLACEMENT_WORDS.camera(size, null, null, null, mm),
        foreground: [], middle: [], background: { people: [], sideIds: [], text: '', groups: groupLayers(subjectIds, ctx) },
        outOfFrame: [], missing, unplaced, missingText: [],
    };
    const groupText = parts.background.groups.map((g) => PLACEMENT_WORDS.behindSubject(g.subjectIds.map((id) => nameOf(id)), g.text));
    const noGeometry = missing.includes('floor plan') || missing.includes('camera spot');
    if (noGeometry) {
        parts.missingText = missing.filter((m) => m !== 'actor spots' || Object.keys(scene.actorPositions).length === 0).map((m) => PLACEMENT_WORDS.missing[m]);
        return { text: [parts.camera, ...groupText, ...parts.missingText].join(' '), parts };
    }
    parts.missingText = Object.keys(scene.actorPositions).length === 0
        ? [PLACEMENT_WORDS.missing['actor spots']]
        : unplaced.length > 0 ? [PLACEMENT_WORDS.unplaced(unplaced.map((id) => nameOf(id)))] : [];

    // Everyone with a spot: in the cone → placed; a subject outside it → said, never placed.
    const isSubject = new Set(subjectIds);
    const inFrame: { a: Actor; fx: number; d: number }[] = [];
    for (const a of plan.actors) {
        const fx = frameX(cam, a);
        if (fx !== null) { inFrame.push({ a, fx, d: distance(cam, a) }); continue; }
        if (isSubject.has(a.id)) {
            const behindCamera = Math.abs(offAxisDeg(cam, a)) > 90;
            const name = nameOf(a.id, a.name);
            parts.outOfFrame.push({ id: a.id, name, behindCamera, text: outOfFrameWords(name, behindCamera) });
        }
    }
    const subjDist = inFrame.filter((x) => isSubject.has(x.a.id)).map((x) => x.d);
    const near = subjDist.length ? Math.min(...subjDist) : null;
    const far = subjDist.length ? Math.max(...subjDist) : null;

    for (const { a, fx, d } of inFrame) {
        const subject = isSubject.has(a.id);
        const layer: DepthLayer = subject || near === null || far === null ? 'middle'
            : d < near - FOREGROUND_GAP_M ? 'foreground'
                : d > far + BACKGROUND_GAP_M ? 'background' : 'middle';
        const { facing, looks } = facingDetail(cam, a);
        const name = nameOf(a.id, a.name);
        const sentence = PLACEMENT_WORDS.person(name, frameThird(fx), FACING_DETAIL_WORDS[facing](looks ?? 'left', a.pronoun ?? 'they'));
        const text = layer === 'foreground' ? PLACEMENT_WORDS.foreground(sentence) : layer === 'background' ? PLACEMENT_WORDS.furtherBack(sentence) : sentence;
        const person: PlacedPerson = { id: a.id, name, layer, subject, frameX: fx, third: frameThird(fx), facing, looks, distanceM: d, text };
        (layer === 'background' ? parts.background.people : parts[layer]).push(person);
    }
    parts.foreground.sort(byFrame);
    parts.middle.sort(byFrame);
    parts.background.people.sort(byFrame);
    parts.outOfFrame.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));

    // The camera sentence: who it is "of"; for a single, the side of them the camera stands on.
    const subjectsInFrame = parts.middle.filter((p) => p.subject);
    if (subjectsInFrame.length > 0) {
        parts.distanceM = near;
        let angle: string | null = null;
        if (subjectsInFrame.length === 1) {
            const one = plan.actors.find((a) => a.id === subjectsInFrame[0].id)!;
            const rel = facingRelDeg(cam, one);
            angle = PLACEMENT_WORDS.angle(subjectsInFrame[0].facing, rel > 0 ? 'right' : 'left', one.pronoun);
        }
        parts.camera = PLACEMENT_WORDS.camera(size, joinAnd(subjectsInFrame.map((p) => p.name)), angle, metres(near!), mm);
    }

    parts.room = roomThirds(plan, cam);
    // Background: the wall / side crop (C1 rays) in the one wall/side text table.
    parts.background.sideIds = backgroundSideIds(plan, cam);
    parts.background.text = backgroundWords(plan, parts.background.sideIds);

    const text = [
        parts.camera,
        ...parts.middle.map((p) => p.text),
        ...parts.foreground.map((p) => p.text),
        ...parts.background.people.map((p) => p.text),
        parts.background.text,
        ...groupText,
        ...parts.outOfFrame.map((o) => o.text),
        ...parts.missingText,
    ].filter(Boolean).join(' ');
    return { text, parts };
}
