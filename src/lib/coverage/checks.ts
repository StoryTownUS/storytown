/* Coverage rule checks (§11b). Each returns warnings only — never throws, never blocks.
   ALL user-facing rule text lives in film-rules.ts; RULE_TEXT below is BUILT from it
   (one source for warnings, Film Rules cards and the AD). */

import { bearing, facingDetail, wrapDeg } from './geometry';
import type { Actor, CameraSetup, FloorPlan, Point } from './types';
import { COVERAGE_RULE_IDS, FILM_RULES, type CoverageRuleId } from './film-rules';

export type { CoverageRuleId } from './film-rules';

export interface CoverageFinding {
    ruleId: CoverageRuleId;
    severity: 'warn';
    setupIds: string[];
    message: string;
    fix?: string;
}

/** Title + warning per checked rule — DERIVED from film-rules.ts (no second copy of any sentence). */
export const RULE_TEXT: Readonly<Record<CoverageRuleId, { title: string; message: string }>> = Object.fromEntries(
    COVERAGE_RULE_IDS.map((id) => [id, { title: FILM_RULES[id].title, message: FILM_RULES[id].warning ?? '' }]),
) as Record<CoverageRuleId, { title: string; message: string }>;

/** Fix-hint wording, kept next to RULE_TEXT. */
export const FIX_TEXT = {
    moveSide: (setupLabel: string, side: 'left' | 'right') => `move ${setupLabel} to the ${side} side`,
    featureFrom: (groupNames: readonly string[]) => `in the Story Bible, feature one person from ${groupNames.join(' / ')}`,
    makeSupporting: (names: readonly string[]) => `${names.join(' / ')} ${names.length === 1 ? 'is' : 'are'} Background — in the Story Bible make ${names.length === 1 ? 'them' : 'one'} Supporting, or use a wider shot`,
} as const;

/** Minimum angle change (deg) between two cutting setups at the same shot size. */
export const MIN_CUT_ANGLE_DEG = 30;

function finding(ruleId: CoverageRuleId, setupIds: string[], fix?: string): CoverageFinding {
    return { ruleId, severity: 'warn', setupIds, message: RULE_TEXT[ruleId].message, ...(fix ? { fix } : {}) };
}

/** Setups in cut order (order, then id — never array position). */
export function inCutOrder(setups: CameraSetup[]): CameraSetup[] {
    return [...setups].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Which side of the line A→B a point is on, standing at A looking at B (plan drawn y-down). */
export function sideOfLine(a: Point, b: Point, p: Point): 'left' | 'right' | null {
    const c = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (Math.abs(c) < 1e-9) return null; // on the line: no side
    return c > 0 ? 'right' : 'left';
}

/** S1 — 180° line. Warn for each pair of setups that share a script line but sit on opposite
    sides of the line through actors A and B. Fix: move the later setup (cut order) to the earlier one's side. */
export function check180Line(plan: FloorPlan, actorAId: string, actorBId: string, setups: CameraSetup[]): CoverageFinding[] {
    const A = plan.actors.find(x => x.id === actorAId);
    const B = plan.actors.find(x => x.id === actorBId);
    if (!A || !B || (A.x === B.x && A.y === B.y)) return [];
    const relevant = inCutOrder(setups).filter(s => s.subjectIds.includes(actorAId) || s.subjectIds.includes(actorBId));
    const out: CoverageFinding[] = [];
    for (let i = 0; i < relevant.length; i++) {
        for (let j = i + 1; j < relevant.length; j++) {
            const s1 = relevant[i], s2 = relevant[j];
            if (!s1.lineIds.some(l => s2.lineIds.includes(l))) continue;
            const side1 = sideOfLine(A, B, s1), side2 = sideOfLine(A, B, s2);
            if (side1 && side2 && side1 !== side2) {
                out.push(finding('180-line', [s1.id, s2.id], FIX_TEXT.moveSide(s2.label, side1)));
            }
        }
    }
    return out;
}

/** S3 — 30° rule. Adjacent setups in cut order, sharing a subject, same Framing, whose angle
    around that subject differs by less than 30° → jump cut warning. */
export function check30Degree(plan: FloorPlan, setups: CameraSetup[]): CoverageFinding[] {
    const ordered = inCutOrder(setups);
    const out: CoverageFinding[] = [];
    for (let i = 0; i + 1 < ordered.length; i++) {
        const s1 = ordered[i], s2 = ordered[i + 1];
        if (s1.framing !== s2.framing) continue;
        const subjectId = s1.subjectIds.find(id => s2.subjectIds.includes(id));
        const subj = subjectId ? plan.actors.find(a => a.id === subjectId) : undefined;
        if (!subj) continue;
        const diff = Math.abs(wrapDeg(bearing(subj, s1) - bearing(subj, s2)));
        if (diff < MIN_CUT_ANGLE_DEG) out.push(finding('30-degree', [s1.id, s2.id]));
    }
    return out;
}

/** S10 — script lines no setup covers (in script order). */
export function checkUncoveredLines(scriptLineIds: string[], setups: CameraSetup[]): {
    uncoveredLineIds: string[]; findings: CoverageFinding[];
} {
    const covered = new Set(setups.flatMap(s => s.lineIds));
    const uncoveredLineIds = scriptLineIds.filter(id => !covered.has(id));
    return { uncoveredLineIds, findings: uncoveredLineIds.length ? [finding('uncovered-lines', [])] : [] };
}

/**
 * C10 — a Close / Extreme Close line on a setup whose subject is a background GROUP (an extra,
 * not a featured performer). One finding per setup, in cut order. `groups` = Bible id → name.
 */
export function checkCloseUpOnExtra(
    setups: readonly CameraSetup[],
    lines: readonly { setupId: string; size?: string }[],
    groups: ReadonlyMap<string, string>,
    /** 'group' = background groups (crowds); 'person' = background extras (cast tier). */
    kind: 'group' | 'person' = 'group',
): CoverageFinding[] {
    if (groups.size === 0) return [];
    const out: CoverageFinding[] = [];
    for (const s of inCutOrder([...setups])) {
        if (!lines.some((l) => l.setupId === s.id && (l.size === 'CU' || l.size === 'BCU' || l.size === 'ECU'))) continue;
        const ids = [...new Set(s.subjectIds)].filter((id) => groups.has(id)).sort();
        const names = ids.map((id) => groups.get(id)!);
        if (ids.length) out.push(finding('close-up-on-extra', [s.id], kind === 'person' ? FIX_TEXT.makeSupporting(names) : FIX_TEXT.featureFrom(names)));
    }
    return out;
}

/** Sizes where the shot is about a face: every subject must show it. MS counts when it is about ONE person. */
const FACE_SIZES = new Set(['MCU', 'CU', 'BCU', 'ECU']);

/**
 * C11 — a Medium (one person) or closer shot whose subject turns their back, or three-quarter away, to the
 * camera. MATH, not words: facingDetail = the angle between where the person faces and where the camera stands
 * (> 120° = back). `shots` = each shot's camera and its subjects AT THE SHOT'S START (frameCoverage), so a turn
 * set for that shot (Face menu) counts. One finding per setup, in cut order.
 */
export function checkFaceInClose(
    shots: readonly { setup: CameraSetup; size?: string; subjects: readonly Actor[] }[],
): CoverageFinding[] {
    const bad = new Map<string, { setup: CameraSetup; names: string[] }>();
    for (const { setup, size, subjects } of shots) {
        if (!size) continue;
        const about = FACE_SIZES.has(size) || (size === 'MS' && subjects.length === 1);
        if (!about) continue;
        for (const a of subjects) {
            const f = facingDetail(setup, a).facing;
            if (f !== 'away' && f !== 'three-quarter-away') continue;
            const e = bad.get(setup.id) ?? { setup, names: [] };
            if (!e.names.includes(a.name)) e.names.push(a.name);
            bad.set(setup.id, e);
        }
    }
    return inCutOrder([...bad.values()].map((b) => b.setup)).map((s) => {
        const names = bad.get(s.id)!.names;
        return finding('face-in-close', [s.id], `in ${s.label || 'this shot'} turn ${names.join(' / ')} toward the camera (Face menu), or move the camera in front of ${names.length === 1 ? 'them' : 'each'}`);
    });
}

/** All three checks. `axis` = the two actors whose line is the 180° line (omit = skip S1). */
export function runCoverageChecks(plan: FloorPlan, setups: CameraSetup[], opts: {
    lineIds: string[]; axis?: { actorAId: string; actorBId: string };
}): CoverageFinding[] {
    return [
        ...(opts.axis ? check180Line(plan, opts.axis.actorAId, opts.axis.actorBId, setups) : []),
        ...check30Degree(plan, setups),
        ...checkUncoveredLines(opts.lineIds, setups).findings,
    ];
}
