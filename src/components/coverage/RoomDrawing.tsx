'use client';

/* ═══════════════════════════════════════════════════════════════
   Coverage Job 17b — THE room drawing (owner: "ONE floor-plan picture — Blocking and the Floor Plan tab look the
   same, door + windows drawn and labelled in both ('door on my right' is how a filmmaker orients)").
   Look = "Blueprint" (owner pick, plan-design option C): colours are CSS vars from plan-blueprint.css (dark: pale
   cyan on blue-black; light: navy ink on pale blue paper — colours only, same shapes).

   Draws, inside the caller's <svg><g transform={turnTransform(turn)}>:
     the floor + a faint 1 m grid · the 3D set's sharp area · real walls (0.2 m; exterior = dashed edge) · windows =
     double line IN the wall · doors = leaf + quarter-circle swing, name outside the wall · room size along two walls ·
     scale bar · background groups' areas + walk-throughs · the pieces drawn by KIND (lib/coverage/piece-kind.ts:
     booth = two benches + table, stool = circle, counter = long rounded shape, kitchen = hatched zone, unknown =
     rounded box) · ONE label per group ("10 booths"); a piece's own name only on hover / pick.
   FloorPlanPanel (the SET: drag pieces / openings, end dots) and BlockingDiagram (read-only room) both render it,
   so the two pictures match by construction. Never draw walls / doors in one view only.
   Interactive only where a handler is passed; with none, every room mark has pointer-events: none.
   Units: metres. `k` = the mark scale (1 on the Floor plan; markScale(view) in Blocking).
   ═══════════════════════════════════════════════════════════════ */

import React, { useId } from 'react';
import { uprightAt, viewToPlan, type PlanTurn } from '@/lib/coverage/plan-turn';
import {
    bearing, roomBounds, planSettingOf, groupAreaCentre, openingEnds,
    type FloorPlan, type Point, type RoomSide, type SceneCoverage,
} from '@/lib/coverage';
import { pieceRect } from '@/lib/coverage/piece-rect';
import { pieceKindOf, pieceGroups, isRoundTable } from '@/lib/coverage/piece-kind';
import SharpZoneShade from './SharpZoneShade';
import type { SharpZone } from '@/lib/set3d/sharp-zone';
import './plan-blueprint.css';

export const PICK_COLOR = '#f97316';
type Press = (e: React.PointerEvent) => void;

export interface RoomDrawingProps {
    /** The room as it is drawn NOW (a drag's draft pieces / openings already put in by the caller). */
    plan: FloorPlan;
    /** Background groups' areas + walk-throughs (scene coverage). */
    coverage: Pick<SceneCoverage, 'groupAreas' | 'paths'>;
    turn: PlanTurn;
    /** Mark scale in metres (1 = the Floor plan). */
    k?: number;
    /** What is VISIBLE, in view (turned) coordinates — labels, size lines and the scale bar stay inside it
     *  (Blocking passes its letterboxed panel area). Missing = no limit. */
    view?: { x: number; y: number; w: number; h: number };
    sharpZone?: Pick<SharpZone, 'polygon'> | null;
    /** Group id → its name. */
    groupName?: (groupId: string) => string;
    /** Layers (Blocking's "Show:" row). Missing = shown. Doors and windows are always drawn. */
    show?: { pieces?: boolean; background?: boolean; labels?: boolean };
    /** Picked keys "piece:<id>" / "opening:<id>" (orange outline). */
    picked?: ReadonlySet<string>;
    /** Pressing the empty floor. */
    onFloorDown?: Press;
    /** Pressing a piece / an opening (key = "piece:<id>" / "opening:<id>"). Missing = drawn, not touchable. */
    onPressPiece?: (key: string) => Press;
    onPressOpening?: (key: string) => Press;
    /** An opening's end dot (shown on the one picked alone). */
    onOpeningEnd?: (id: string, end: 'a' | 'b', at: Point) => Press;
    /** Drawn over the walls and openings, under the background and the pieces (Blocking's background-crop slices). */
    children?: React.ReactNode;
}

const DEG = Math.PI / 180;
const along = (p: Point, deg: number, m: number): Point => ({ x: p.x + m * Math.cos(deg * DEG), y: p.y + m * Math.sin(deg * DEG) });
const OUT: Readonly<Record<RoomSide, Point>> = { North: { x: 0, y: -1 }, East: { x: 1, y: 0 }, South: { x: 0, y: 1 }, West: { x: -1, y: 0 } };
const HAIR = { vectorEffect: 'non-scaling-stroke' as const };
const m1 = (v: number) => `${Math.round(v * 10) / 10} m`;
/** Corner rounding (metres, capped by the piece's short side). */
const ROUND = 0.03;

/** The plan's north arrow: points at North, its N past the tip — all within `r` of `at` (any turn). Shared with Blocking. */
export function NorthArrow({ at, deg, r, turn }: { at: Point; deg: number; r: number; turn: PlanTurn }) {
    const n = { x: at.x, y: at.y - r * 0.72 };
    return (
        <g transform={`rotate(${deg} ${at.x} ${at.y})`} style={{ pointerEvents: 'none' }}>
            <path d={`M ${at.x} ${at.y - r * 0.42} L ${at.x + r * 0.26} ${at.y + r * 0.5} L ${at.x} ${at.y + r * 0.3} L ${at.x - r * 0.26} ${at.y + r * 0.5} Z`}
                fill="var(--fp-text)" fillOpacity={0.85} />
            <text x={n.x} y={n.y} transform={`rotate(${-deg - turn} ${n.x} ${n.y})`} fontSize={r * 0.5} textAnchor="middle"
                dominantBaseline="central" fill="var(--fp-text)">N</text>
        </g>
    );
}

export default function RoomDrawing(props: RoomDrawingProps) {
    const { plan, turn } = props;
    const k = props.k ?? 1;
    const r = roomBounds(plan);
    const W = r.maxX - r.minX, D = r.maxY - r.minY;
    const outside = planSettingOf(plan) === 'exterior';
    const T = outside ? 0 : 0.2;                       // wall thickness, metres (real, not k-scaled)
    const picked = props.picked ?? new Set<string>();
    const labels = props.show?.labels !== false;
    const groupName = props.groupName ?? (() => 'Background');
    const off = T + 0.55 * k;                           // dimension / scale-bar distance outside the room (door names sit nearer)
    const fs = 0.22 * k;
    const openingTouch = !!props.onPressOpening, pieceTouch = !!props.onPressPiece;
    const hatchId = `fp-hatch-${useId().replace(/:/g, '')}`;
    const rr = (w: number, d: number, f = 1) => Math.min(ROUND * f, Math.min(w, d) / 2);
    // what is visible, in PLAN metres (the view box turned back); nothing written may reach past it
    const vis = (() => {
        const v = props.view;
        if (!v) return { minX: -Infinity, minY: -Infinity, maxX: Infinity, maxY: Infinity };
        const c = [viewToPlan({ x: v.x, y: v.y }, turn), viewToPlan({ x: v.x + v.w, y: v.y + v.h }, turn)];
        return { minX: Math.min(c[0].x, c[1].x), maxX: Math.max(c[0].x, c[1].x), minY: Math.min(c[0].y, c[1].y), maxY: Math.max(c[0].y, c[1].y) };
    })();
    const clampIn = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
    /** How far a mark may sit outside one side of the room and still be seen. */
    const room = { North: r.minY - vis.minY, West: r.minX - vis.minX, East: vis.maxX - r.maxX, South: vis.maxY - r.maxY };
    /** Text that stays upright in the turned view; `vertical` = written along a line that is vertical on screen.
     *  Kept inside the visible area (`view`); a label pushed in gets a pill so it reads over the walls. */
    const say = (at0: Point, words: string, o: { size?: number; vertical?: boolean; pill?: boolean; anchor?: 'middle' | 'start'; data?: Record<string, string> } = {}) => {
        const size = o.size ?? fs;
        const pw = words.length * size * 0.56 + size * 0.9, ph = size * 1.55;
        const [sx, sy] = o.vertical ? [ph / 2, pw / 2] : [pw / 2, ph / 2];      // half size ON SCREEN
        const [ex, ey] = turn ? [sy, sx] : [sx, sy];                              // … in plan metres
        const at = { x: clampIn(at0.x, vis.minX + ex, vis.maxX - ex), y: clampIn(at0.y, vis.minY + ey, vis.maxY - ey) };
        const pill = o.pill || at.x !== at0.x || at.y !== at0.y;
        const rot = (o.vertical ? -90 : 0) - turn;
        const tf = rot ? `rotate(${rot} ${at.x} ${at.y})` : undefined;
        return (
            <g transform={tf} style={{ pointerEvents: 'none' }}>
                {pill && <rect x={at.x - pw / 2} y={at.y - ph / 2} width={pw} height={ph} rx={ph / 2} fill="var(--fp-label-bg)" />}
                <text x={at.x} y={at.y} fontSize={size} textAnchor={o.anchor ?? 'middle'} dominantBaseline="central" fill="var(--fp-text)" {...(o.data ?? {})}>{words}</text>
            </g>
        );
    };
    /** Is a plan direction (x = along plan x) vertical on screen after the turn? */
    const verticalOnScreen = (planAlongX: boolean) => (turn ? planAlongX : !planAlongX);

    const pieces = props.show?.pieces !== false ? plan.pieces ?? [] : [];
    const groups = labels ? pieceGroups(pieces) : [];

    return (
        <g data-room-drawing="" data-plan-blueprint="">
            <defs>
                <pattern id={hatchId} patternUnits="userSpaceOnUse" width={0.25} height={0.25} patternTransform="rotate(45)">
                    <line x1={0} y1={0} x2={0} y2={0.25} stroke="var(--fp-zone-hatch)" strokeWidth={1} {...HAIR} />
                </pattern>
            </defs>

            {/* the floor + its faint 1 m grid */}
            <rect x={r.minX} y={r.minY} width={W} height={D} fill="var(--fp-floor)"
                {...(props.onFloorDown ? { onPointerDown: props.onFloorDown } : {})} />
            <g style={{ pointerEvents: 'none' }} data-plan-grid="">
                {Array.from({ length: Math.max(0, Math.ceil(W) - 1) }, (_, i) => r.minX + i + 1).map((x) => (
                    <line key={`gx${x}`} x1={x} y1={r.minY} x2={x} y2={r.maxY} stroke="var(--fp-grid)" strokeWidth={1} {...HAIR} />))}
                {Array.from({ length: Math.max(0, Math.ceil(D) - 1) }, (_, i) => r.minY + i + 1).map((y) => (
                    <line key={`gy${y}`} x1={r.minX} y1={y} x2={r.maxX} y2={y} stroke="var(--fp-grid)" strokeWidth={1} {...HAIR} />))}
            </g>
            <SharpZoneShade zone={props.sharpZone} />

            {/* walls: solid, real thickness, outside the floor (the room's inside size stays true); exterior = dashed edge */}
            <g style={{ pointerEvents: 'none' }}>
                {!outside && <rect x={r.minX - T / 2} y={r.minY - T / 2} width={W + T} height={D + T} fill="none" stroke="var(--fp-wall)" strokeWidth={T}
                    strokeLinejoin="miter" />}
                {plan.walls.map((w) => outside
                    ? <line key={w.id} data-wall-id={w.id} x1={w.a.x} y1={w.a.y} x2={w.b.x} y2={w.b.y} stroke="var(--fp-wall)" strokeWidth={1.5} strokeDasharray="6 4" {...HAIR} />
                    : <g key={w.id} data-wall-id={w.id} />)}
            </g>

            {/* doors / windows / arches IN the wall */}
            {(plan.openings ?? []).map((o) => {
                const [a, b] = openingEnds(r, o);
                const n = OUT[o.side], t = Math.max(T, 0.08);
                const key = `opening:${o.id}`, isPicked = picked.has(key);
                const alone = isPicked && picked.size === 1 && openingTouch && !!props.onOpeningEnd;
                const at = (p: Point, f: number) => ({ x: p.x + n.x * t * f, y: p.y + n.y * t * f });
                const gapPoly = [at(a, -0.05), at(b, -0.05), at(b, 1.05), at(a, 1.05)].map((p) => `${p.x},${p.y}`).join(' ');
                const win = o.kind === 'window' || o.kind === 'big-window';
                const inDeg = bearing({ x: 0, y: 0 }, { x: -n.x, y: -n.y });
                const tip = along(a, inDeg, o.w);
                const sweep = ((((bearing(a, b) - inDeg) % 360) + 360) % 360) < 180 ? 1 : 0;
                return (
                    <g key={o.id} data-opening={o.id} data-opening-kind={o.kind} {...(isPicked ? { 'data-picked': '' } : {})}
                        style={openingTouch ? { cursor: 'move' } : { pointerEvents: 'none' }}
                        onPointerDown={openingTouch ? props.onPressOpening!(key) : undefined}>
                        <polygon points={gapPoly} fill={outside ? 'none' : 'var(--fp-floor)'} />
                        {win && [0.3, 0.7].map((f) => {
                            const p = at(a, f), q = at(b, f);
                            return <line key={f} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="var(--fp-glass)" strokeWidth={1.2} {...HAIR} />;
                        })}
                        {win && [a, b].map((p, i) => { const q = at(p, 1); return <line key={i} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="var(--fp-wall)" strokeWidth={1} {...HAIR} />; })}
                        {o.kind === 'door' && <>
                            <line x1={a.x} y1={a.y} x2={tip.x} y2={tip.y} stroke="var(--fp-door)" strokeWidth={1.6} {...HAIR} />
                            <path d={`M ${tip.x} ${tip.y} A ${o.w} ${o.w} 0 0 ${sweep} ${b.x} ${b.y}`} fill="none" stroke="var(--fp-door)" strokeWidth={1} strokeOpacity={0.7} {...HAIR} />
                        </>}
                        {o.kind === 'arch' && (() => { const p = at(a, 0.5), q = at(b, 0.5); return <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="var(--fp-door)" strokeWidth={1} strokeDasharray="3 3" {...HAIR} />; })()}
                        {isPicked && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={PICK_COLOR} strokeWidth={0.12 * k} strokeOpacity={0.9} />}
                        {openingTouch && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={0.35 * k} />}
                        {alone && ([['a', a], ['b', b]] as const).map(([end, p]) => (
                            <circle key={end} data-opening-end={end} cx={p.x} cy={p.y} r={0.09 * k} fill={PICK_COLOR} style={{ cursor: 'ew-resize' }}
                                onPointerDown={props.onOpeningEnd!(o.id, end, p)}><title>Drag to make it wider or narrower</title></circle>
                        ))}
                        {/* doors keep their name, OUTSIDE the wall (never over the pieces); windows only on hover */}
                        {labels && o.kind === 'door' && (() => {
                            const m = at({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 1);
                            const lab = { x: m.x + n.x * 0.17 * k, y: m.y + n.y * 0.17 * k };
                            return say(lab, o.name, { size: fs * 0.85, vertical: verticalOnScreen(o.side === 'North' || o.side === 'South'), data: { 'data-opening-label': o.id } });
                        })()}
                        <title>{o.name}</title>
                    </g>
                );
            })}

            {/* room size along two walls (North + West) and a scale bar on the side that is at the bottom of the screen */}
            {labels && <g data-plan-dims="" style={{ pointerEvents: 'none' }}>
                {/* each sits `off` out, nearer when the view is tight, and is left out when it cannot clear the wall */}
                {([
                    { o: Math.min(off, room.North - fs), mk: (o: number) => ({ a: { x: r.minX, y: r.minY - o }, b: { x: r.maxX, y: r.minY - o } }), len: W, alongX: true },
                    { o: Math.min(off, room.West - fs), mk: (o: number) => ({ a: { x: r.minX - o, y: r.minY }, b: { x: r.minX - o, y: r.maxY } }), len: D, alongX: false },
                ]).filter((d) => d.o >= T + 0.15 * k).map((d0, i) => {
                    const d = { ...d0, ...d0.mk(d0.o) };
                    const tick = 0.1 * k, nx = d.alongX ? 0 : tick, ny = d.alongX ? tick : 0;
                    const mid = { x: (d.a.x + d.b.x) / 2, y: (d.a.y + d.b.y) / 2 };
                    return (
                        <g key={i}>
                            <line x1={d.a.x} y1={d.a.y} x2={d.b.x} y2={d.b.y} stroke="var(--fp-dim)" strokeWidth={1} {...HAIR} />
                            {[d.a, d.b].map((p, j) => <line key={j} x1={p.x - nx} y1={p.y - ny} x2={p.x + nx} y2={p.y + ny} stroke="var(--fp-dim)" strokeWidth={1} {...HAIR} />)}
                            {say(mid, m1(d.len), { pill: true, size: fs, vertical: verticalOnScreen(d.alongX) })}
                        </g>
                    );
                })}
                {(() => {
                    const L = Math.min(W, D) >= 4 ? 2 : 1, h = 0.07 * k;
                    const so = Math.min(off, (turn ? room.East : room.South) - 0.4 * k);
                    if (so < T + 0.1 * k) return null;
                    const O = turn ? { x: r.maxX + so, y: r.maxY } : { x: r.minX, y: r.maxY + so };
                    const u = turn ? { x: 0, y: -1 } : { x: 1, y: 0 }, nr = turn ? { x: 1, y: 0 } : { x: 0, y: 1 };
                    const P = (s: number, q: number) => ({ x: O.x + u.x * s + nr.x * q, y: O.y + u.y * s + nr.y * q });
                    return (
                        <g data-plan-scale-bar={L}>
                            {Array.from({ length: L * 2 }, (_, i) => {
                                const pts = [P(i / 2, 0), P((i + 1) / 2, 0), P((i + 1) / 2, h), P(i / 2, h)].map((p) => `${p.x},${p.y}`).join(' ');
                                return <polygon key={i} points={pts} fill={i % 2 ? 'none' : 'var(--fp-dim)'} stroke="var(--fp-dim)" strokeWidth={1} {...HAIR} />;
                            })}
                            {[0, L].map((s) => <React.Fragment key={s}>{say(P(s, h + 0.16 * k), s ? `${s} m` : '0', { size: fs * 0.85 })}</React.Fragment>)}
                        </g>
                    );
                })()}
            </g>}

            {props.children}

            {/* C10: background groups — same marks as today */}
            {props.show?.background !== false && <>
                {Object.entries(props.coverage.groupAreas ?? {}).sort(([x], [y]) => (x < y ? -1 : 1)).map(([gid, area]) => {
                    const c = groupAreaCentre(area);
                    return (
                        <g key={gid} data-group-area={gid} style={{ pointerEvents: 'none' }}>
                            <polygon points={area.points.map((p) => `${p.x},${p.y}`).join(' ')} fill="var(--fp-text)" fillOpacity={0.07}
                                stroke="var(--fp-text)" strokeOpacity={0.35} strokeWidth={1} strokeDasharray="5 4" {...HAIR} />
                            {labels && say(c, groupName(gid), { pill: true })}
                        </g>
                    );
                })}
                {(props.coverage.paths ?? []).map((w) => {
                    const deg = bearing(w.start, w.end);
                    const h1 = along(w.end, deg + 150, 0.25 * k), h2 = along(w.end, deg - 150, 0.25 * k);
                    return (
                        <g key={w.id} data-walk-path={w.id} style={{ pointerEvents: 'none' }}>
                            <line x1={w.start.x} y1={w.start.y} x2={w.end.x} y2={w.end.y} stroke="var(--fp-text)" strokeOpacity={0.5} strokeWidth={1.2} strokeDasharray="6 4" {...HAIR} />
                            <polygon points={`${w.end.x},${w.end.y} ${h1.x},${h1.y} ${h2.x},${h2.y}`} fill="var(--fp-text)" fillOpacity={0.5} />
                            {labels && <text x={w.start.x} y={w.start.y - 0.2 * k} transform={uprightAt(turn, w.start.x, w.start.y - 0.2 * k)} fontSize={fs} fill="var(--fp-text)" fillOpacity={0.7}>{groupName(w.groupId)} walk</text>}
                        </g>
                    );
                })}
            </>}

            {/* the pieces, drawn by kind (zones first so they sit under everything) */}
            {[...pieces].sort((p, q) => Number(pieceKindOf(q.name) === 'zone') - Number(pieceKindOf(p.name) === 'zone')).map((p) => {
                const key = `piece:${p.id}`, isPicked = picked.has(key);
                const kind = pieceKindOf(p.name);
                const pr = pieceRect(p);
                const box = pr.sized ? pr : { x: p.x - 0.3 * k, y: p.y - 0.3 * k, w: 0.6 * k, d: 0.6 * k };
                const line = isPicked ? PICK_COLOR : `var(--fp-${kind}-line)`;
                const sw = isPicked ? 2 : 1;
                const fill = `var(--fp-${kind})`;
                const rect = (x: number, y: number, w: number, d: number, f: string, rf = 1, extra: React.SVGProps<SVGRectElement> = {}) =>
                    <rect x={x} y={y} width={w} height={d} rx={rr(w, d, rf)} fill={f} stroke={line} strokeWidth={sw} {...HAIR} {...extra} />;
                let shape: React.ReactNode;
                if (kind === 'stool') {
                    shape = <circle cx={p.x} cy={p.y} r={Math.min(box.w, box.d) / 2} fill={fill} stroke={line} strokeWidth={sw} {...HAIR} />;
                } else if (kind === 'booth') {
                    // two benches facing a table; the benches sit along the nearest wall
                    const nearX = Math.min(p.x - r.minX, r.maxX - p.x), nearY = Math.min(p.y - r.minY, r.maxY - p.y);
                    const splitY = nearX <= nearY;                     // against a West/East wall → benches N and S of the table
                    // benches = slim pills with their backs to the neighbours; the table = a lighter slab against the wall
                    const L = splitY ? box.d : box.w, bench = L * 0.22, inset = L * 0.08;
                    const towardWallLeft = p.x - r.minX < r.maxX - p.x, towardWallTop = p.y - r.minY < r.maxY - p.y;
                    shape = splitY ? <>
                        {rect(box.x, box.y, box.w, bench, 'var(--fp-booth)', 2)}
                        {rect(box.x, box.y + box.d - bench, box.w, bench, 'var(--fp-booth)', 2)}
                        {rect(towardWallLeft ? box.x : box.x + box.w * 0.3, box.y + bench + inset, box.w * 0.7, box.d - 2 * (bench + inset), 'var(--fp-table)', 0.6)}
                    </> : <>
                        {rect(box.x, box.y, bench, box.d, 'var(--fp-booth)', 2)}
                        {rect(box.x + box.w - bench, box.y, bench, box.d, 'var(--fp-booth)', 2)}
                        {rect(box.x + bench + inset, towardWallTop ? box.y : box.y + box.d * 0.3, box.w - 2 * (bench + inset), box.d * 0.7, 'var(--fp-table)', 0.6)}
                    </>;
                } else if (kind === 'table' && isRoundTable(p)) {
                    shape = <ellipse cx={p.x} cy={p.y} rx={box.w / 2} ry={box.d / 2} fill={fill} stroke={line} strokeWidth={sw} {...HAIR} />;
                } else if (kind === 'counter') {
                    shape = rect(box.x, box.y, box.w, box.d, fill, 3);
                } else if (kind === 'zone') {
                    shape = <>{rect(box.x, box.y, box.w, box.d, fill, 0.5, { strokeDasharray: '4 3' })}
                        <rect x={box.x} y={box.y} width={box.w} height={box.d} fill={`url(#${hatchId})`} style={{ pointerEvents: 'none' }} /></>;
                } else {
                    shape = rect(box.x, box.y, box.w, box.d, fill);
                }
                return (
                    <g key={p.id} data-piece={p.id} data-piece-kind={kind} {...(isPicked ? { 'data-picked': '' } : {})}
                        style={pieceTouch ? { cursor: 'move' } : { pointerEvents: 'none' }} onPointerDown={pieceTouch ? props.onPressPiece!(key) : undefined}>
                        {shape}
                        <title>{p.name}</title>
                        {/* its own name: hover / picked only (plan-blueprint.css) */}
                        <g className="fp-piece-name">{say({ x: p.x, y: p.y }, p.name, { pill: true, size: fs * 0.9 })}</g>
                    </g>
                );
            })}

            {/* ONE label per group of pieces: ON its biggest piece when the words fit there (counter, kitchen), else just
                beside the group on the room-middle side (a row of booths → in the aisle) */}
            {groups.map((g) => {
                const list = g.ids.map((id) => pieces.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
                if (!list.length) return null;
                const rects = list.map((p) => pieceRect(p));
                const x0 = Math.min(...rects.map((q) => q.x)), y0 = Math.min(...rects.map((q) => q.y));
                const x1 = Math.max(...rects.map((q) => q.x + q.w)), y1 = Math.max(...rects.map((q) => q.y + q.d));
                const tw = g.words.length * fs * 0.56 + fs, ph = fs * 1.55;
                const big = rects.reduce((a, b) => (b.w * b.d > a.w * a.d ? b : a));
                const bigW = turn ? big.d : big.w, bigH = turn ? big.w : big.d;      // as seen on screen
                const fitsFlat = tw <= bigW && ph <= bigH, fitsTall = tw <= bigH && ph <= bigW;
                let at: Point = { x: big.x + big.w / 2, y: big.y + big.d / 2 }, vertical = !fitsFlat && fitsTall;
                if (!fitsFlat && !fitsTall) {
                    vertical = false;
                    const c = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, mid = { x: (r.minX + r.maxX) / 2, y: (r.minY + r.maxY) / 2 };
                    const byX = Math.abs(mid.x - c.x) / W >= Math.abs(mid.y - c.y) / D;
                    const half = (byX === !!turn ? ph : tw) / 2 + 0.1 * k;            // plan x runs DOWN the screen when turned
                    at = byX ? { x: mid.x > c.x ? x1 + half : x0 - half, y: c.y } : { x: c.x, y: mid.y > c.y ? y1 + half : y0 - half };
                }
                return <g key={g.ids[0]} data-piece-group={g.words}>{say(at, g.words, { pill: true, vertical })}</g>;
            })}
        </g>
    );
}
