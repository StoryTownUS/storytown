'use client';

/* ═══════════════════════════════════════════════════════════════
   Coverage C4 — the floor plan panel = the SET (plan §1d "FLOOR PLAN vs BLOCKING", owner 2026-10-28).

   A top-down SVG of the scene's room: its four sides (North/East/South/West + their words), doors, windows,
   arches, pieces, the compass, background areas. This is where the director CHANGES the room.
     · drag the compass     = turn North        → rotateCompass
     · drag a piece         = move it           → placePiece
     · drag a door / window = slide it along its wall or onto another → placeOpening; its end dots resize it
     · click picks; Shift/Ctrl/Cmd+click adds or removes; dragging a picked piece moves all picked pieces → placeFloorPlanThings
       (openings in a multi-pick stay on their walls); Esc clears the pick
   Cameras, people and lights are NOT here: they are the set IN USE and live in Blocking (BlockingDiagram.tsx):
   camera move/aim, people (place / move / turn / walk), lights (move / aim / name / high / remove).
   While dragging only a local draft moves; the change is committed once, on release, through
   the SAME action the AD tools call. Units: metres in the SVG viewBox (y grows down the page, like C1's math).
   ═══════════════════════════════════════════════════════════════ */

import React, { useEffect, useRef, useState } from 'react';
import { planViewTurn, turnedView, turnTransform, viewToPlan } from '@/lib/coverage/plan-turn';
import {
    bearing, roomBounds, sceneFloorPlan, setSummaryWords,
    northDegOf, planSettingOf, sideLabel, PLAN_WORDS, roomChoices, openingEnds, setRoomLabel,
    snapOpeningToWall, resizeOpening, moveGroup, openingWords, selectOnClick,
    type FloorPlan, type PlanSetting, type Point, type SceneCoverage, type RoomPiece, type RoomOpening,
} from '@/lib/coverage';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import RoomDrawing, { NorthArrow } from './RoomDrawing';
import type { SharpZone } from '@/lib/set3d/sharp-zone';
import { pieceRect } from '@/lib/coverage/piece-rect';

import { StSelect } from '@/components/ui/select';
const PAD = 1.1;          // metres around the room (room for the size lines, door names + the north arrow)
const ROSE_R = 0.4;       // north arrow's reach (metres), top-right corner — the arrow AND its N stay inside it at any turn
const DEG = Math.PI / 180;
/** The Room list's "Read the room" item (not a room — choosing it reads the set's room, t_6e5c9cf8). */
const READ_ROOM_CHOICE = '__read-room';

type Drag =
    | { kind: 'compass'; id: 'compass'; at: Point }
    /** Job 17a: pressing a picked thing (key = "piece:<id>" / "opening:<id>") — the whole pick follows the pointer */
    | { kind: 'things'; id: string; from: Point; at: Point }
    /** Job 17a: an end dot of a door / window — resizes it, the other end stays put */
    | { kind: 'opening-end'; id: string; end: 'a' | 'b'; at: Point };

export interface FloorPlanPanelProps {
    coverage: SceneCoverage;
    /** t_f0a9ede0: the panel's size when already known (tests); else measured live. Decides the view-only turn. */
    panelSize?: { w: number; h: number };
    /** Commits — each wraps ONE coverage action (the page passes them through its error wrapper).
     *  C4b: Interior ↔ Exterior (setPlanSetting). */
    onSetSetting: (setting: PlanSetting) => void;
    /** C4b: compass turn on release (rotateCompass). */
    onRotateCompass: (northDeg: number) => void;
    /** C4b: words for one side, by id, on blur (describeSide). */
    onDescribeSide: (sideId: string, text: string) => void;
    /** C10: the Story Bible's background groups (id + name). Missing = none (old callers). */
    groups?: readonly { id: string; name: string }[];
    /** C10: place / clear a group's shaded area (placeGroupArea / clearGroupArea). */
    onPlaceGroupArea?: (groupId: string) => void;
    onClearGroupArea?: (groupId: string) => void;
    /** C10: add / remove a walk-through (addGroupWalkPath / removeGroupWalkPath). */
    onAddWalkPath?: (groupId: string) => void;
    onRemoveWalkPath?: (pathId: string) => void;
    /** C11: the room's width × depth in metres (setRoomSize). Missing = the fields are read-only. */
    onResizeRoom?: (widthM: number, depthM: number) => void;
    /** C16: the room's pieces (placePiece / removePiece). Missing = drawn, not editable. Lights are worked in Blocking. */
    onPlacePiece?: (piece: RoomPiece) => void;
    onRemovePiece?: (pieceId: string) => void;
    /** Job 17a: move / resize ONE door, window or arch (placeOpening). Missing = openings are drawn, not touchable. */
    onPlaceOpening?: (opening: RoomOpening) => void;
    /** Job 17a: a multi-pick move — ONE undo step (placeFloorPlanThings). */
    onPlaceFloorPlanThings?: (things: { pieces?: RoomPiece[]; openings?: RoomOpening[] }) => void;
    /** Room library: pick one of the 20 ready rooms (pickRoom; the AD's pickRoom calls the same). Missing = no list. */
    onPickRoom?: (roomId: string) => void;
    /** t_49edd6c1: the scene's location's room measured from its 3D set (id `set:<locationId>`) → the FIRST Ready
     *  room choice "From the 3D set (7.7 × 20.2 m)". Missing / null = no measured set (no such choice). */
    setRoom?: { id: string; w: number; d: number } | null;
    /** t_6e5c9cf8: "Read the room" — the Room list item under "From the 3D set" (shown only while the plan IS the
     *  set's room). Same readRoomFromSet as the AD's read_room. Missing = no such item. */
    onReadRoom?: () => void;
    /** t_0683287c: "Re-block from the script" — the same reblockFromScript as the AD's reblockFromScript. Missing = no button. */
    onReblock?: () => void;
    /** Shot plan Step 4: "Stage comings and goings from the script" (stageComings) — only while the scene does not follow them. */
    onStageComings?: () => void;
    comings?: readonly string[];
    /** Step 5: things the script puts someone at that the room lacks, each with its "Add a bed to the room" (addMissingPiece). */
    missingPieces?: readonly { noun: string; who: readonly string[]; offer: string }[];
    onAddMissingPiece?: (noun: string) => void;
    /** t_6b49b1b5: the 3D set's sharp area on this plan (page → sceneSharpZone), shaded faintly. Missing = none. */
    sharpZone?: Pick<SharpZone, 'polygon'> | null;
}



const newRoomId = (prefix: string) =>
    `${prefix}-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : Date.now().toString(36)}`;

const along = (p: Point, deg: number, m: number): Point => ({ x: p.x + m * Math.cos(deg * DEG), y: p.y + m * Math.sin(deg * DEG) });
const f2 = (v: number) => Math.round(v * 1000) / 1000;
/** Compass turn for a pointer at `at` around the rose centre `c` (North points at the pointer). */
const northFrom = (c: Point, at: Point) => Math.round((((bearing(c, at) + 90) % 360) + 360) % 360);

export default function FloorPlanPanel(props: FloorPlanPanelProps) {
    const { coverage } = props;
    const svgRef = useRef<SVGSVGElement | null>(null);
    const [drag, setDrag] = useState<Drag | null>(null);
    // Job 17a: what is picked — keys "piece:<id>" / "opening:<id>" (identity by id). Esc clears it.
    const [sel, setSel] = useState<ReadonlySet<string>>(() => new Set());
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setSel(new Set()); setDrag(null); } };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);
    // t_f0a9ede0: the panel's size (width of this panel, height of the scroll area it sits in) → the view-only turn
    const boxRef = useRef<HTMLDivElement | null>(null);
    const [panel, setPanel] = useState(props.panelSize ?? { w: 0, h: 0 });
    useEffect(() => {
        const el = boxRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return;
        const read = () => setPanel((o) => {
            const n = { w: el.clientWidth, h: el.parentElement?.clientHeight ?? el.clientHeight };
            return o.w === n.w && o.h === n.h ? o : n;
        });
        read();
        const ro = new ResizeObserver(read);
        ro.observe(el);
        if (el.parentElement) ro.observe(el.parentElement);
        return () => ro.disconnect();
    }, []);

    const plan0 = sceneFloorPlan(coverage);
    if (plan0.walls.length === 0) {
        return <div className="p-3 text-xs text-muted-foreground">Setting up the room…</div>;
    }
    const r = roomBounds(plan0);
    const vb = { x: r.minX - PAD, y: r.minY - PAD, w: r.maxX - r.minX + 2 * PAD, h: r.maxY - r.minY + 2 * PAD };
    // t_f0a9ede0: VIEW ONLY — a long room in a wide panel is drawn turned 90°; the saved plan never changes
    const turn = planViewTurn({ w: r.maxX - r.minX, d: r.maxY - r.minY }, panel);
    const vbV = turnedView(vb, turn);
    const mid = { x: (r.minX + r.maxX) / 2, y: (r.minY + r.maxY) / 2 };
    // the rose sits in the top-right corner AS DRAWN (the plan point that lands there after the turn)
    const rose = viewToPlan({ x: vbV.x + vbV.w - ROSE_R - 0.1, y: vbV.y + ROSE_R + 0.1 }, turn);
    const setting = planSettingOf(plan0);
    const outside = setting === 'exterior';
    // While the compass is dragged, labels follow the draft turn (nothing saved until release).
    const plan: FloorPlan = drag?.kind === 'compass' ? { ...plan0, northDeg: northFrom(rose, drag.at) } : plan0;
    const northDeg = northDegOf(plan);
    // C11: room size fields — a blank / bad number is said out loud by the action (loud errors)
    const roomW = Math.round((r.maxX - r.minX) * 10) / 10, roomD = Math.round((r.maxY - r.minY) * 10) / 10;
    const commitSize = (w: string | null, d: string | null) => {
        if (!props.onResizeRoom) return;
        const nw = w === null ? roomW : Number(w), nd = d === null ? roomD : Number(d);
        if (w !== null && w.trim() === String(roomW)) return;
        if (d !== null && d.trim() === String(roomD)) return;
        props.onResizeRoom(nw, nd);
    };

    /** Screen → plan metres. */
    const toPlan = (e: { clientX: number; clientY: number }): Point | null => {
        const svg = svgRef.current, m = svg?.getScreenCTM();
        if (!svg || !m) return null;
        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
        return viewToPlan({ x: p.x, y: p.y }, turn);     // back through the SAME turn the drawing uses
    };

    const start = (d: Drag) => (e: React.PointerEvent) => {
        e.stopPropagation();
        e.preventDefault();
        svgRef.current?.setPointerCapture(e.pointerId);
        setDrag(d);
    };

    // Job 17a: pressing a piece / opening — plain = pick it (a picked one keeps the pick so the group moves);
    // Shift/Ctrl/Cmd = add or remove it from the pick (selection only, nothing moves).
    const pieceEditable = !!props.onPlacePiece, openingEditable = !!props.onPlaceOpening;
    const press = (key: string) => (e: React.PointerEvent) => {
        e.stopPropagation();
        e.preventDefault();
        const mods = { shift: e.shiftKey, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey };
        if (mods.shift || mods.ctrl || mods.meta) { setSel(selectOnClick(sel, key, mods)); return; }
        if (!sel.has(key)) setSel(new Set([key]));
        const p = toPlan(e);
        if (!p) return;
        svgRef.current?.setPointerCapture(e.pointerId);
        setDrag({ kind: 'things', id: key, from: p, at: p });
    };
    const pickedPieces = (s: ReadonlySet<string>) => (plan0.pieces ?? []).filter((pc) => s.has(`piece:${pc.id}`));
    const pickedOpenings = (s: ReadonlySet<string>) => (plan0.openings ?? []).filter((o) => s.has(`opening:${o.id}`));
    /** The draft while dragging (nothing saved): moved pieces + moved / resized openings, by id. */
    const draft = (() => {
        const pieces = new Map<string, RoomPiece>(), openings = new Map<string, RoomOpening>();
        if (drag?.kind === 'things') {
            const s = sel.has(drag.id) ? sel : new Set([drag.id]);
            const dx = drag.at.x - drag.from.x, dy = drag.at.y - drag.from.y;
            const ps = pickedPieces(s), os = pickedOpenings(s);
            for (const pc of moveGroup(ps, dx, dy, r)) pieces.set(pc.id, pc);
            // an opening slides only when it is picked alone; in a multi-pick it stays on its wall
            if (os.length === 1 && ps.length === 0) {
                const o = os[0], [a, b] = openingEnds(r, o);
                const at = snapOpeningToWall(r, { x: (a.x + b.x) / 2 + dx, y: (a.y + b.y) / 2 + dy }, o.w);
                openings.set(o.id, { ...o, ...at });
            }
        } else if (drag?.kind === 'opening-end') {
            const o = (plan0.openings ?? []).find((x) => x.id === drag.id);
            if (o) openings.set(o.id, { ...o, ...resizeOpening(r, o, drag.end, drag.at) });
        }
        return { pieces, openings };
    })();
    const move = (e: React.PointerEvent) => {
        if (!drag) return;
        const p = toPlan(e);
        if (p) setDrag({ ...drag, at: p });
    };
    const end = () => {
        if (!drag) return;
        const d = drag, dr = draft;
        setDrag(null);
        if (d.kind === 'compass') {
            const deg = northFrom(rose, d.at);
            if (deg !== northDegOf(plan0)) props.onRotateCompass(deg);
            return;
        }
        // ONE commit on release — only what really moved
        const pieces = (plan0.pieces ?? []).flatMap((pc) => {
            const n = dr.pieces.get(pc.id);
            return n && (n.x !== pc.x || n.y !== pc.y) ? [n] : [];
        });
        const openings = (plan0.openings ?? []).flatMap((o) => {
            const n = dr.openings.get(o.id);
            return n && (n.side !== o.side || n.at !== o.at || n.w !== o.w) ? [n] : [];
        });
        if (pieces.length + openings.length === 0) return;
        if (pieces.length === 1 && openings.length === 0 && props.onPlacePiece) props.onPlacePiece(pieces[0]);
        else if (openings.length === 1 && pieces.length === 0 && props.onPlaceOpening) props.onPlaceOpening(openings[0]);
        else props.onPlaceFloorPlanThings?.({ pieces, openings });
    };
    // Job 17a: the picked thing(s) in plain words, under the plan
    const pickWords = [
        ...pickedOpenings(sel).map((o) => openingWords(plan0, draft.openings.get(o.id) ?? o)),
        ...pickedPieces(sel).map((pc) => {
            const pr = pieceRect(pc);
            return pc.w && pc.d ? `${pc.name} · ${Math.round(pr.w * 10) / 10} × ${Math.round(pr.d * 10) / 10} m` : pc.name;
        }),
    ].join('; ');

    const groups = props.groups ?? [];
    const groupName = (id: string) => groups.find((g) => g.id === id)?.name ?? 'Background';

    return (
        <div ref={boxRef} className="flex flex-col gap-2 px-3 py-2 text-xs" data-floor-plan="">
            <svg
                ref={svgRef}
                viewBox={`${vbV.x} ${vbV.y} ${vbV.w} ${vbV.h}`}
                className="w-full touch-none select-none"
                style={{ aspectRatio: `${vbV.w} / ${vbV.h}` }}
                data-plan-turn={turn}
                onPointerMove={move}
                onPointerUp={end}
                onPointerCancel={() => setDrag(null)}
                role="img"
                aria-label="Floor plan"
            >
                <g transform={turnTransform(turn)}>
                {/* Job 17b: THE room drawing (walls + side words, doors / windows WITH names, background, pieces) — the
                    same component Blocking draws, so both pictures match. Here it is touchable (the SET is built here). */}
                <RoomDrawing plan={{ ...plan, openings: (plan0.openings ?? []).map((o) => draft.openings.get(o.id) ?? o), pieces: (plan0.pieces ?? []).map((pc) => draft.pieces.get(pc.id) ?? pc) }}
                    coverage={coverage} turn={turn} sharpZone={props.sharpZone} groupName={groupName} picked={sel}
                    onFloorDown={(e) => { if (!e.shiftKey && !e.ctrlKey && !e.metaKey) setSel(new Set()); }}
                    {...(pieceEditable ? { onPressPiece: press } : {})}
                    {...(openingEditable ? { onPressOpening: press, onOpeningEnd: (id: string, endAt: 'a' | 'b', p: Point) => start({ kind: 'opening-end', id, end: endAt, at: p }) } : {})} />

                {/* compass rose: drag to turn North (one change on release) */}
                <g data-compass="" data-north-deg={northDeg} style={{ cursor: 'grab' }}
                    onPointerDown={start({ kind: 'compass', id: 'compass', at: along(rose, northDeg - 90, ROSE_R) })}>
                    <title>{PLAN_WORDS.compassHelp}</title>
                    {/* a small north arrow (no dial); the invisible circle keeps the grab area. Everything sits within
                        ROSE_R of the centre, and the centre is ROSE_R + 0.1 from the drawing's edges → never clipped */}
                    <circle cx={rose.x} cy={rose.y} r={ROSE_R} fill="transparent" />
                    <NorthArrow at={rose} deg={northDeg} r={ROSE_R} turn={turn} />
                </g>
                </g>
            </svg>

            {/* plain words under the plan — the SET only (cameras, people and lights are worked in Blocking) */}
            <div className="min-h-[16px] text-muted-foreground" data-plan-help="">
                {props.onPlacePiece ? 'Drag a piece, door or window to move it; drag its end dots to resize a door or window. Shift or Ctrl+click picks several. Drag the compass to turn North.' : PLAN_WORDS.compassHelp}
            </div>
            {pickWords && <div data-plan-picked="">{pickWords}</div>}
            <div className="text-muted-foreground" data-plan-set-words="">{setSummaryWords(plan0)}</div>

            {/* room library: one of the 20 ready rooms (this scene's kind first) — sides, doors, windows, pieces */}
            {props.onPickRoom && (
                <label className="flex items-center gap-1.5" data-plan-room-pick="">
                    <span className="text-muted-foreground">Ready room</span>
                    <StSelect aria-label="Ready room" className="flex-1"
                        value={plan0.roomId ?? ''} onChange={(e) => {
                            const v = e.currentTarget.value;
                            if (v === READ_ROOM_CHOICE) { props.onReadRoom?.(); return; }
                            if (v && v !== plan0.roomId) props.onPickRoom!(v);
                        }}>
                        {!plan0.roomId && <option value="">Pick a room…</option>}
                        {props.setRoom && <option value={props.setRoom.id} data-plan-room-from-set="">{setRoomLabel(props.setRoom)}</option>}
                        {props.setRoom && props.onReadRoom && plan0.roomId === props.setRoom.id && (
                            <option value={READ_ROOM_CHOICE} data-plan-read-room="">Read the room (doors, windows, counter…)</option>
                        )}
                        {(setting === 'exterior' ? ['exterior', 'interior'] as const : ['interior', 'exterior'] as const).map((k) => (
                            <optgroup key={k} label={PLAN_WORDS.setting[k]}>
                                {roomChoices(setting).filter((c) => c.setting === k).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </optgroup>
                        ))}
                    </StSelect>
                </label>
            )}
            {/* t_0683287c: re-stage the people (and the auto cameras) from the script — same reblockFromScript as the AD */}
            {props.onReblock && (
                <div className="flex items-center gap-1.5">
                    <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" data-plan-reblock="" onClick={props.onReblock}
                        title="Put everyone back where the script says. Cameras you placed by hand stay.">Re-block from the script</Button>
                </div>
            )}
            {/* Step 5: a thing the script names that the room lacks */}
            {props.onAddMissingPiece && !!props.missingPieces?.length && (
                <div className="flex flex-wrap items-center gap-1.5">
                    {props.missingPieces.map((m) => (
                        <Button key={m.noun} variant="ghost" size="sm" className="h-6 px-2 text-xs" data-plan-add-missing={m.noun} onClick={() => props.onAddMissingPiece!(m.noun)}
                            title={`The script puts ${m.who.join(', ')} at a ${m.noun}, and this room has none. Nobody is moved.`}>{m.offer}</Button>
                    ))}
                </div>
            )}
            {/* decision 8: an old scene keeps everyone in the room and gets this offer */}
            {props.onStageComings && !!props.comings?.length && (
                <div className="flex items-center gap-1.5">
                    <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" data-plan-comings="" onClick={props.onStageComings}
                        title={`The script says ${props.comings.join(', ')} ${props.comings.length === 1 ? 'comes' : 'come'} in or go out. Nobody and no camera is moved.`}>Stage comings and goings from the script</Button>
                </div>
            )}

            {/* C11: the room's size — width × depth in metres (saved on leaving a field — one change) */}
            <div className="flex items-center gap-1.5" data-plan-room-size="">
                <span className="text-muted-foreground">{outside ? 'Ground' : 'Room'}</span>
                <Input aria-label="Width in metres" data-room-width="" key={`w:${roomW}`} type="number" min={2} max={200} step={0.5}
                    readOnly={!props.onResizeRoom} className="h-6 w-16 px-1 text-xs tabular-nums" defaultValue={roomW}
                    onBlur={(e) => commitSize(e.currentTarget.value, null)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                <span className="text-muted-foreground">×</span>
                <Input aria-label="Depth in metres" data-room-depth="" key={`d:${roomD}`} type="number" min={2} max={200} step={0.5}
                    readOnly={!props.onResizeRoom} className="h-6 w-16 px-1 text-xs tabular-nums" defaultValue={roomD}
                    onBlur={(e) => commitSize(null, e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                <span className="text-muted-foreground">m</span>
            </div>

            {/* C4b: inside / outside (one change, never moves anyone) */}
            <div className="flex items-center gap-1" data-plan-setting={setting} role="group" aria-label="Interior or Exterior">
                {(['interior', 'exterior'] as const).map((s) => (
                    <Button key={s} size="sm" variant={s === setting ? 'secondary' : 'ghost'} aria-pressed={s === setting}
                        onClick={() => { if (s !== setting) props.onSetSetting(s); }}>
                        {PLAN_WORDS.setting[s]}
                    </Button>
                ))}
            </div>

            {/* C4b: what is on each side (saved on leaving the field — one change). */}
            <div className="grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1">
                {plan0.walls.map((w) => {
                    return (
                    <React.Fragment key={w.id}>
                        <label htmlFor={`side-${coverage.sceneId}-${w.id}`} className="text-muted-foreground">{sideLabel(plan, w.id)}</label>
                        <div className="flex min-w-0 items-center gap-1">
                            <Input id={`side-${coverage.sceneId}-${w.id}`} key={`${w.id}:${w.description ?? ''}`} data-side-words={w.id}
                                className="h-6 px-2 text-xs" placeholder="What is there…" defaultValue={w.description ?? ''}
                                onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v !== (w.description ?? '')) props.onDescribeSide(w.id, v); }}
                                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                        </div>
                    </React.Fragment>
                    );
                })}
            </div>

            {/* C10: background groups — one shaded area per scene, plus walk-throughs */}
            {groups.length > 0 && (
                <div className="flex flex-col gap-1" data-plan-background="">
                    <div className="text-muted-foreground">Background</div>
                    {groups.map((g) => {
                        const placed = !!coverage.groupAreas?.[g.id];
                        const walks = (coverage.paths ?? []).filter((w) => w.groupId === g.id);
                        return (
                            <div key={g.id} className="flex flex-wrap items-center gap-1" data-plan-group={g.id}>
                                <span className="mr-1">{g.name}</span>
                                {props.onPlaceGroupArea && (
                                    <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => props.onPlaceGroupArea!(g.id)}>
                                        {placed ? 'Reset area' : 'Place area'}
                                    </Button>
                                )}
                                {placed && props.onClearGroupArea && (
                                    <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => props.onClearGroupArea!(g.id)}>Remove area</Button>
                                )}
                                {props.onAddWalkPath && (
                                    <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => props.onAddWalkPath!(g.id)}>Add walk</Button>
                                )}
                                {walks.map((w, i) => (
                                    <Button key={w.id} size="sm" variant="ghost" className="h-6 px-2 text-xs text-muted-foreground" data-remove-walk={w.id}
                                        title="Remove this walk-through" onClick={() => props.onRemoveWalkPath?.(w.id)}>
                                        walk {i + 1} ×
                                    </Button>
                                ))}
                            </div>
                        );
                    })}
                </div>
            )}

            {/* C16: the room's pieces — the blocking diagram draws them; frame words come from them */}
            {props.onPlacePiece && (
                <div className="flex flex-col gap-1" data-plan-room-things="">
                    <div className="flex items-center gap-1">
                        <span className="mr-auto text-muted-foreground">Pieces</span>
                        {props.onPlacePiece && (
                            <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" data-add-piece=""
                                onClick={() => props.onPlacePiece!({ id: newRoomId('piece'), name: 'piece', x: f2(mid.x), y: f2(mid.y) })}>+ Piece</Button>
                        )}
                    </div>
                    {(plan0.pieces ?? []).map((pc) => (
                        <div key={pc.id} className="flex items-center gap-1" data-plan-piece={pc.id}>
                            <span className="w-10 text-muted-foreground">Piece</span>
                            <Input key={`${pc.id}:${pc.name}`} aria-label="Piece name" className="h-6 flex-1 px-2 text-xs" defaultValue={pc.name}
                                onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v && v !== pc.name) props.onPlacePiece?.({ ...pc, name: v }); }}
                                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                            <Button size="sm" variant="ghost" className="h-6 px-1 text-xs text-muted-foreground" title="Remove this piece"
                                onClick={() => props.onRemovePiece?.(pc.id)}>×</Button>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
