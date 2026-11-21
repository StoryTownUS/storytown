/* ═══════════════════════════════════════════════════════════════
   Coverage C10: background groups on the floor plan (plan §20).

   A background group (Story Bible, src/lib/background-cast.ts) draws as a SHADED AREA,
   one per scene, saved on SceneCoverage.groupAreas[groupId]. Walk-throughs are PATHS
   (start → end, + the script line where they cross), saved by path id.
   Featured members are ordinary principals: they get ordinary actor dots.

   PURE: no React, no store, no randomness. Every op returns a NEW SceneCoverage and
   throws a plain-words Error on bad input. Identity by group id / path id, never position.
   ═══════════════════════════════════════════════════════════════ */

import type { FloorPlan, Point } from './types';
import type { SceneCoverage } from './model';
import { roomBounds } from './blocking';

/** A group's shaded area on the plan (a polygon, metres). */
export interface GroupArea {
    points: Point[];
}

/** A walk-through: the group (or part of it) crosses from start to end, during script line `lineId`. */
export interface WalkPath {
    id: string;
    groupId: string;
    start: Point;
    end: Point;
    /** The screenplay line (by id) during which they cross. */
    lineId?: string;
}

const real = (p: Point) => Number.isFinite(p?.x) && Number.isFinite(p?.y);

/** Place (or replace) a group's area in this scene. */
export function setGroupArea(cov: SceneCoverage, groupId: string, points: readonly Point[]): SceneCoverage {
    if (!groupId) throw new Error('A shaded area needs the background group it belongs to.');
    if (!points || points.length < 3) throw new Error('A shaded area needs at least 3 corners.');
    if (!points.every(real)) throw new Error('Every corner of the area needs a real number for x and y.');
    const clean = points.map((p) => ({ x: p.x, y: p.y }));
    return { ...cov, groupAreas: { ...(cov.groupAreas ?? {}), [groupId]: { points: clean } } };
}

/** Take a group's area off this scene's plan. */
export function clearGroupArea(cov: SceneCoverage, groupId: string): SceneCoverage {
    if (!cov.groupAreas?.[groupId]) throw new Error('That group has no area on this floor plan.');
    const { [groupId]: _gone, ...rest } = cov.groupAreas;
    return { ...cov, groupAreas: rest };
}

/** The first area for a group: a rectangle across the far half of the room (away from the camera
 *  side, toward wall 1), 1 m in from the walls. Same plan = same rectangle. */
export function defaultGroupArea(plan: FloorPlan): Point[] {
    const r = roomBounds(plan);
    const W = r.maxX - r.minX, H = r.maxY - r.minY;
    const m = Math.min(1, W / 6, H / 6);
    const x0 = r.minX + m, x1 = r.maxX - m, y0 = r.minY + m, y1 = r.minY + H * 0.45;
    return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
}

/** The middle of an area (average of its corners) — where its name is written. */
export function groupAreaCentre(area: GroupArea): Point {
    const n = area.points.length || 1;
    return {
        x: area.points.reduce((s, p) => s + p.x, 0) / n,
        y: area.points.reduce((s, p) => s + p.y, 0) / n,
    };
}

/** The first walk-through for the Add walk button: across the room, wall 4 side to wall 2 side, along
 *  the near third (in front of the action). Same plan = same path. */
export function defaultWalkPath(plan: FloorPlan): { start: Point; end: Point } {
    const r = roomBounds(plan);
    const m = Math.min(0.5, (r.maxX - r.minX) / 8);
    const y = r.minY + (r.maxY - r.minY) * 0.7;
    return { start: { x: r.minX + m, y }, end: { x: r.maxX - m, y } };
}

/** Add a walk path. Throws on a missing / repeated id or a path that goes nowhere. */
export function addWalkPath(cov: SceneCoverage, path: WalkPath): SceneCoverage {
    if (!path.id) throw new Error('A walk path needs an id.');
    if (!path.groupId) throw new Error('A walk path needs the background group that walks it.');
    if ((cov.paths ?? []).some((p) => p.id === path.id)) throw new Error(`Walk path "${path.id}" is already on this floor plan.`);
    if (!real(path.start) || !real(path.end)) throw new Error('A walk path needs a real start and end spot.');
    if (path.start.x === path.end.x && path.start.y === path.end.y) throw new Error('A walk path needs different start and end spots.');
    const clean: WalkPath = {
        id: path.id, groupId: path.groupId,
        start: { x: path.start.x, y: path.start.y }, end: { x: path.end.x, y: path.end.y },
        ...(path.lineId ? { lineId: path.lineId } : {}),
    };
    return { ...cov, paths: [...(cov.paths ?? []), clean] };
}

export function removeWalkPath(cov: SceneCoverage, pathId: string): SceneCoverage {
    if (!(cov.paths ?? []).some((p) => p.id === pathId)) throw new Error(`There is no walk path "${pathId}" on this floor plan.`);
    return { ...cov, paths: (cov.paths ?? []).filter((p) => p.id !== pathId) };
}
