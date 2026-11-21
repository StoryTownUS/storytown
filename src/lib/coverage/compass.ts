/* ═══════════════════════════════════════════════════════════════
   Coverage C4b: inside / outside plans + the compass (plan §21).

     sceneSettingOf     scene heading → 'interior' | 'exterior' (EXT / I/E / INT./EXT. = outside)
     rectSides          the 4 boundary segments of a rectangle (walls 1-4 OR compass sides), clockwise from the top
     compassOfDeg       a direction on the plan → North / East / South / West (given the compass turn)
     wallCompass        which compass side a wall/side faces (outward from the plan's middle)
     sideLabel          what the PANEL shows: the compass side only, "North" (inside AND outside, plan §1d)
     backgroundWords    what the PROMPT says is behind the subject ("looking North: the harbour")
     setPlanSetting / rotateCompass / describeSide   pure ops on a SceneCoverage (NEW object, throw on bad id)

   PLAN_WORDS is THE one text table for sides/walls/compass — the panel, the picture
   prompt (geometry.describePlacement) and the AD all read it. Never copy a sentence.
   Words a person or the model reads name the COMPASS side only, never "wall 1" (plan §1d). Saved ids
   and names stay as they are (wall-1 / "wall 1") so old projects load unchanged.

   PURE: no React, no store, no randomness. No imports from geometry/blocking (they import us).
   ═══════════════════════════════════════════════════════════════ */

import type { FloorPlan, PlanSetting, Point, Wall } from './types';
import type { SceneCoverage } from './model';

export type CompassSide = 'North' | 'East' | 'South' | 'West';

/** Clockwise from North. Index = quarter turns. */
const COMPASS: readonly CompassSide[] = ['North', 'East', 'South', 'West'];

/** The 4 outside sides, in the same order (and same plan edge at northDeg 0) as walls 1-4. */
export const COMPASS_SIDES: readonly { id: string; name: CompassSide; wallId: string }[] = [
    { id: 'side-north', name: 'North', wallId: 'wall-1' },
    { id: 'side-east', name: 'East', wallId: 'wall-2' },
    { id: 'side-south', name: 'South', wallId: 'wall-3' },
    { id: 'side-west', name: 'West', wallId: 'wall-4' },
];

/** THE text table (film words). */
export const PLAN_WORDS = {
    setting: { interior: 'Interior', exterior: 'Exterior' } as Record<PlanSetting, string>,
    /** A side in a sentence: "the North side" (inside and outside). */
    sideName: (side: CompassSide) => `the ${side} side`,
    /** Prompt words for one inside wall: "the North side, a red brick wall" (no compass set → North up). */
    wallInPrompt: (side: CompassSide, description?: string) =>
        `the ${side} side${description ? `, ${description}` : ''}`,
    /** Prompt words for one outside side: "looking North: the harbour". */
    sideInPrompt: (side: CompassSide, description?: string) => `looking ${side}${description ? `: ${description}` : ''}`,
    interiorBackground: (parts: string[]) => `Behind the subject we see ${joinThen(parts)}.`,
    exteriorBackground: (parts: string[]) => `Behind the subject we are ${parts.join(', then ')}.`,
    compassHelp: 'Drag the compass to turn North.',
} as const;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const m1 = (v: number) => String(Math.round(v * 10) / 10);

/** The Floor plan tab's line under the room — the SET in words (§1d: no cameras / people / lights here):
 *  "8 × 6 m · 2 doors · 3 windows · 5 pieces" (a big window is a window; arches only when there are some). */
export function setSummaryWords(plan: Pick<FloorPlan, 'walls' | 'openings' | 'pieces'>): string {
    const xs = plan.walls.flatMap((w) => [w.a.x, w.b.x]), ys = plan.walls.flatMap((w) => [w.a.y, w.b.y]);
    const size = xs.length ? `${m1(Math.max(...xs) - Math.min(...xs))} × ${m1(Math.max(...ys) - Math.min(...ys))} m` : 'no room yet';
    const o = plan.openings ?? [];
    const doors = o.filter((x) => x.kind === 'door').length;
    const windows = o.filter((x) => x.kind === 'window' || x.kind === 'big-window').length;
    const arches = o.filter((x) => x.kind === 'arch').length;
    return [size, count(doors, 'door', 'doors'), count(windows, 'window', 'windows'), count((plan.pieces ?? []).length, 'piece', 'pieces'),
        ...(arches ? [count(arches, 'arch', 'arches')] : [])].join(' · ');
}

/** "a then b"; after a part with a description (it has a comma) → "a, desc, then b". */
const joinThen = (parts: string[]) => parts.reduce((acc, p, i) => (i === 0 ? p : `${acc}${parts[i - 1].includes(',') ? ', then ' : ' then '}${p}`), '');

/* ─── Heading → setting ─── */

const EXTERIOR_HEADING = /^\s*(EXT\b|I\/E\b|INT\.?\s*\/\s*EXT\b)/i;

/** EXT. / EXT / EXT./INT. / I/E. / INT./EXT. → exterior; anything else (or no heading) → interior. */
export function sceneSettingOf(heading: string | null | undefined): PlanSetting {
    return EXTERIOR_HEADING.test(heading ?? '') ? 'exterior' : 'interior';
}

/** A plan's setting; old plans (no field) are interior. */
export const planSettingOf = (plan: Pick<FloorPlan, 'setting'>): PlanSetting => plan.setting ?? 'interior';
/** A plan's compass turn; old plans (no field) have North up. */
export const northDegOf = (plan: Pick<FloorPlan, 'northDeg'>): number => plan.northDeg ?? 0;

/* ─── Rectangle sides ─── */

export interface Box { minX: number; minY: number; maxX: number; maxY: number }

/** 4 segments clockwise from the top (top, right, bottom, left). Inside: wall-1..4 "wall N"; outside: side-north… "North". */
export function rectSides(box: Box, setting: PlanSetting, descriptions: Readonly<Record<string, string>> = {}): Wall[] {
    const c: Point[] = [{ x: box.minX, y: box.minY }, { x: box.maxX, y: box.minY }, { x: box.maxX, y: box.maxY }, { x: box.minX, y: box.maxY }];
    return COMPASS_SIDES.map((s, i) => {
        const id = setting === 'exterior' ? s.id : s.wallId;
        const w: Wall = { id, name: setting === 'exterior' ? s.name : `wall ${i + 1}`, a: { ...c[i] }, b: { ...c[(i + 1) % 4] } };
        if (descriptions[i]) w.description = descriptions[i];
        return w;
    });
}

function boxOf(plan: FloorPlan): Box {
    if (plan.walls.length === 0) throw new Error('This scene has no floor plan yet.');
    const xs = plan.walls.flatMap((w) => [w.a.x, w.b.x]), ys = plan.walls.flatMap((w) => [w.a.y, w.b.y]);
    return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/* ─── Compass naming ─── */

const norm360 = (a: number) => ((a % 360) + 360) % 360;

/** The compass side a plan direction points to (0° = +x, 90° = down the plan), compass turned `northDeg` clockwise. */
export function compassOfDeg(planDeg: number, northDeg: number): CompassSide {
    // North points at plan angle (northDeg - 90); compass sides go clockwise = growing plan angle (y down).
    return COMPASS[Math.round(norm360(planDeg + 90 - northDeg) / 90) % 4];
}

function wallOf(plan: FloorPlan, wallId: string): Wall {
    const w = plan.walls.find((x) => x.id === wallId);
    if (!w) throw new Error(`There is no side "${wallId}" on this floor plan.`);
    return w;
}

/** Which compass side a wall faces: outward from the middle of the plan through the wall's middle. */
export function wallCompass(plan: FloorPlan, wallId: string): CompassSide {
    const w = wallOf(plan, wallId), b = boxOf(plan);
    const m = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
    const deg = (Math.atan2(m.y - (b.minY + b.maxY) / 2, m.x - (b.minX + b.maxX) / 2) * 180) / Math.PI;
    return compassOfDeg(deg, northDegOf(plan));
}

/** What the floor-plan panel writes on a side: the compass side, "North" — inside and outside (plan §1d). */
export function sideLabel(plan: FloorPlan, wallId: string): CompassSide {
    return wallCompass(plan, wallId);
}

/** The prompt's background sentence for these walls/sides (left-to-right order given), or '' for none. */
export function backgroundWords(plan: FloorPlan, wallIds: readonly string[]): string {
    if (wallIds.length === 0) return '';
    if (planSettingOf(plan) === 'exterior') {
        return PLAN_WORDS.exteriorBackground(wallIds.map((id) => PLAN_WORDS.sideInPrompt(wallCompass(plan, id), wallOf(plan, id).description)));
    }
    // No compass set (old plans) → North is up (northDegOf); always a compass side, never "wall 1".
    return PLAN_WORDS.interiorBackground(wallIds.map((id) => PLAN_WORDS.wallInPrompt(wallCompass(plan, id), wallOf(plan, id).description)));
}

/* ─── Pure ops on a SceneCoverage ─── */

const withPlan = (cov: SceneCoverage, floorPlan: FloorPlan): SceneCoverage => ({ ...cov, floorPlan });

function roomOf(cov: SceneCoverage): FloorPlan {
    if (cov.floorPlan.walls.length === 0) throw new Error('This scene has no floor plan yet — set it up first.');
    return cov.floorPlan;
}

/**
 * Inside ↔ outside. Rebuilds the 4 sides over the SAME box (so every camera and character stays
 * where it is) and carries each description across by id (wall 1 ↔ North side … wall 4 ↔ West side).
 * Same setting = the SAME object back.
 */
export function setPlanSetting(cov: SceneCoverage, setting: PlanSetting): SceneCoverage {
    if (setting !== 'interior' && setting !== 'exterior') throw new Error('A floor plan is Interior or Exterior.');
    const plan = roomOf(cov);
    if (planSettingOf(plan) === setting) return plan.setting === setting ? cov : withPlan(cov, { ...plan, setting });
    const desc: Record<number, string> = {};
    COMPASS_SIDES.forEach((s, i) => {
        const w = plan.walls.find((x) => x.id === s.id || x.id === s.wallId);
        if (w?.description) desc[i] = w.description;
    });
    return withPlan(cov, { ...plan, setting, northDeg: northDegOf(plan), walls: rectSides(boxOf(plan), setting, desc) });
}

/** Turn the compass: North points `northDeg` clockwise from up the plan. Saved in [0, 360), 0.1° steps. */
export function rotateCompass(cov: SceneCoverage, northDeg: number): SceneCoverage {
    if (!Number.isFinite(northDeg)) throw new Error('Turning the compass needs a direction in degrees.');
    const plan = roomOf(cov);
    const deg = Math.round(norm360(northDeg) * 10) / 10 % 360;
    return withPlan(cov, { ...plan, northDeg: deg });
}

/** Plain words for what is on one side / wall (by id). Blank text clears it. */
export function describeSide(cov: SceneCoverage, wallId: string, text: string): SceneCoverage {
    const plan = roomOf(cov);
    wallOf(plan, wallId);
    const t = String(text ?? '').replace(/\s+/g, ' ').trim();
    return withPlan(cov, {
        ...plan,
        walls: plan.walls.map((w) => {
            if (w.id !== wallId) return w;
            const { description: _old, ...rest } = w;
            return t ? { ...rest, description: t } : rest;
        }),
    });
}
