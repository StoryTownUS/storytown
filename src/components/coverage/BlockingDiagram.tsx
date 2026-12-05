'use client';

/* ═══════════════════════════════════════════════════════════════
   Coverage C16 — the blocking diagram beside the shot list (mockup ~/StoryTown/mockups/coverage-blocking-split.png).
   "We keep the continuity, not the model. The model just paints."
   §1d (owner 2026-10-28): the Floor plan tab builds the SET; Blocking is the set IN USE — cameras, people and
   lights are all worked here (the floor plan draws none of them).
   Draws ONE shot's start state (lib/coverage/dance.ts shotStartState): the room (walls, pieces read-only; lights
   editable), actors where they are when the shot starts + an arrow to where they go during it,
   every camera sharing this stretch (the selected shot bright, the others dimmed) with its START → END move.
   The camera body + lens wedge in the size colour + aim dot are FloorPlanPanel's drawing.
   C16c (owner's review): no click-the-floor aiming — drag the camera body = move it, drag its aim dot = aim it.
   A travelling move shows a ghost END camera: drag it to where the move ends (the drag records the move).
   Everyone placed in the scene is drawn; the ones the shot is ON are bright. A linked sequence (shot END = next
   shot START) draws as ONE unbroken arrow. Header: caption · Link to next shot · Advanced · Full screen.
   Blocking v2 (a) — COVERAGE-PLAN §1e (owner 2026-10-29; mockup ~/StoryTown/internal/mockups/blocking-v2.html).
   ONE rule for camera, person, light (the pure rule lives in lib/coverage/blocking-controls.ts):
     drag a camera / its dot   move / aim it (the start of its move when it has one)
     Alt+drag a camera         draw a camera move, straight path, end = where released (setShotCameraMove)
     drag the move's end       where the camera ends             (setShotCameraMove)
     drag a character          where they START: first shot = their scene spot (moveActor), later = this shot (setShotActorStart)
     Alt+drag a character      draw their walk, end = where released (setShotActorMove); the faint end copy: drag = change,
                               double-click = stays put
     drag their facing tip     which way they face at the start (turnActor / setShotActorStart, same split)
     drag a light / its tip    move / aim it (placeLight)
     click / Shift·Ctrl+click  pick / add-remove from the pick (orange outline) · drag the empty floor = box-pick ·
                               drag a picked thing = all picked move (ONE undo step — the page's coverageStep)
     keys (focus in diagram)   arrows 10 cm (Shift 50 cm) · R / Shift+R ±15° · Del take out / remove · Ctrl+D duplicate
                               a light · Ctrl+A all · Esc menu → card → key sheet → pick (never deletes) · ? key sheet
     right-click anything      the house menu (.st-ctx, HouseMenu.tsx): person · light · camera (CameraCard) · floor · group
     double-click              its card (camera: CameraCard; person / light: the same card classes) + "Model gets:"
     drag a name chip in       puts that character in the scene (placeCharacter; click = the middle)
     the Lights row            plain names + a warmth dot: click = pick · right-click = its menu · "+ Light" = Natural / Lamps
     click a dimmed camera     picks its shot
   Every change goes through the page's callbacks = the SAME dance-actions / coverage-actions the AD calls.
   ═══════════════════════════════════════════════════════════════ */

import React, { useEffect, useRef, useState } from 'react';
import { useEditorPrefsStore } from '@/stores/editor-prefs-store';
import { BLOCKING_LAYERS, BLOCKING_LAYER_WORDS, BLOCKING_LAYER_HELP, layerShown, type BlockingLayer } from '@/lib/coverage/blocking-layers';
import { setBlockingLayer } from './blocking-layer-actions';
import RoomDrawing, { NorthArrow } from './RoomDrawing';
import {
    bearing, roomBounds, sceneFloorPlan, sizeColor, sizeLabel, wedgePoints, clampToRoom, PATH_SHAPES, newCameraMove, linkedPathOf, actorWalkWords,
    curveControl, zigzagPoints, walkArrow, WALK_SHAPES, type WalkShape, grabCamera, dragCamera, dragMoved, moveDirection, moveWords, pathArrow, circleSweep, moveTermInfo,
    type Grab, type CameraPose, type CameraMove, type PathShape, type Point, type SceneCoverage, type ShotStartState, type DanceCamera,
    postureLabel, type TogetherState, type DanceActor, type DanceOff, type RoomLight, castFold, isWindow, openingCompass,
    LIGHT_LIBRARY, LIGHT_SHELVES, presetOfLight, libraryLightProblem, type FloorPlan, lightWords, lensMm, lensAngleLabel, sizeFromPose, framingLabel,
    spreadOfLight, bankShape, clampLightPoint, windowShafts, standsOutside, outsideLightWarning, outsideBandOf, SPREAD_LABEL, seenBy,
} from '@/lib/coverage';
import { diagramView, markScale } from '@/lib/coverage/diagram-fit';
import { planViewTurn, turnedView, turnTransform, viewToPlan, viewDeltaToPlan, uprightAt } from '@/lib/coverage/plan-turn';
import { northDegOf } from '@/lib/coverage/compass';
import {
    gestureOf, selectOnClick, selectOnPress, boxSelect, groupMove, keyCommand, escapeStep, duplicateLight, lightColor,
    turnAim, wrap360, personMenu, awayMenu, lightMenu, floorMenu, groupMenu, addLightMenu, placeMenu, hintFor, pickKey, parsePickKey,
    PICKED_COLOR, KEY_SHEET, doubleClickOpens, type Hover, type LibraryShelf, type MenuNode, type Mods, type LastPress,
} from '@/lib/coverage/blocking-controls';
import { isTypingTarget } from '@/lib/undo/undo-order';
import { actorStartDoor, lightAfterDrag, lightSwitched, lightWarmed, lightHung, lightRenamed, faceDegOf, faceEachOtherDeg } from '@/lib/coverage/blocking-edits';
import HouseMenu, { MENU_SCROLL } from './HouseMenu';
import { Label, Line } from '@/components/vpb/ltx/menu-rows';
import type { Framing, ShotRow } from '@/lib/schema';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StSelect, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import CameraCard from './CameraCard';
import SeeInRoomButton from './SeeInRoomButton';
import ActionPick, { DirectBox } from './ActionPick';
import { addPersonStepAtEnd } from './step-actions';
import { appToast } from '@/hooks/use-app-toast';
import { personColourOf } from '@/lib/coverage/person-colour';
import { useProjectStore } from '@/stores/project-store';
import { keepPersonColours } from './blocking-3d-actions';
import { seesLine } from '@/lib/coverage/camera-card';
import BackgroundCropStrip, { type BackgroundCropViews } from './BackgroundCropStrip';
import type { CropFrame } from '@/lib/coverage/background-crop';
import type { SharpZone } from '@/lib/set3d/sharp-zone';

const AIM_DOT_M = 0.9;
const DEG = Math.PI / 180;
const along = (p: Point, deg: number, m: number): Point => ({ x: p.x + m * Math.cos(deg * DEG), y: p.y + m * Math.sin(deg * DEG) });
const f3 = (v: number) => Math.round(v * 1000) / 1000;

export interface BlockingDiagramProps {
    /** t_f0a9ede0: the room box's size when already known (tests); else measured live. Decides the view-only turn. */
    panelSize?: { w: number; h: number };
    coverage: SceneCoverage;
    /** The shot's start state (page: shotStartOf). null = no shot picked. */
    start: ShotStartState | null;
    /** Why the start state could not be worked out (shown loud, in words). */
    startError?: string | null;
    /** The picked shot's row in the shot list (the menu's settings), when it has one. */
    shot: ShotRow | null;
    /** "Model gets:" words for the picked shot. */
    modelGets: string | null;
    /** t_fecded87 / t_673ac818: the background from the 3D set behind the subject (first + last frame) — drawn on the walls
     *  and shown on the shot card with the cut-out picture. */
    backgroundCrop?: BackgroundCropViews | null;
    backgroundCropError?: string | null;
    /** The shot card's "Make background view" (background-crop-actions makeShotBackgroundCrop — the AD's same function). */
    onMakeBackgroundCrop?: (lineId: string, frame: CropFrame) => Promise<unknown>;
    /** Earlier shots (by time) whose camera moves this shot may continue: line id + setup label. */
    chainChoices: { lineId: string; label: string }[];
    /** Group / piece names for the room (group id → name). */
    groupNames?: Readonly<Record<string, string>>;
    fullScreen: boolean;
    onFullScreen: (on: boolean) => void;
    onAimCamera: (setupId: string, at: Point) => void;
    onMoveCamera: (setupId: string, to: Point) => void;
    onSetMove: (lineId: string, move: CameraMove) => void;
    onClearMove: (lineId: string) => void;
    onChain: (fromLineId: string, toLineId: string) => void;
    onSetActorMove: (lineId: string, actorId: string, to: { x: number; y: number; facingDeg: number; path?: WalkShape } | null) => void;
    /** STEP 5: Flip — the same move the other way (dance-actions flipShotCameraMove; the AD's flipCameraMove). */
    onFlipMove?: (lineId: string) => void;
    /** Tests: open with the right-click menu showing. */
    initialMenu?: boolean;
    /** Tests: start with the "Cast ▸ N" list open. */
    initialCastOpen?: boolean;
    /** Tests: start with the "?" (hint + every key) open. */
    initialKeysOpen?: boolean;
    /** C16c: the next shot in time (its setup label) and whether this shot is linked to it. null = the last shot. */
    link?: { label: string; linked: boolean } | null;
    onLinkNext?: (lineId: string) => void;
    onUnlinkNext?: (lineId: string) => void;
    /** H-RT-24: the card's "Starts: —" takes THIS shot's link off (dance-actions unchainShotCameraMove — the AD's door too). */
    onUnchain?: (lineId: string) => void;
    /** C16c: scene characters with no spot on the plan yet (named, so nobody silently disappears). */
    unplaced?: string[];
    /** t_4dcfdfab: the right-click camera card's read-only "Sees:" line (names inside the cone; never a picker). */
    cameraSees?: readonly string[] | null;
    /** t_6b49b1b5: the 3D set's sharp area on this plan (page → sceneSharpZone), shaded faintly. Missing = none. */
    sharpZone?: Pick<SharpZone, 'polygon'> | null;
    /** t_bf38c5aa: the right-click camera card's read-only "Size:" words (lens + distance; null = the saved size). */
    cameraSize?: string | null;
    /** STEP 6: several shots blocked together (sequence-actions blockTogetherOf) — every camera on one diagram,
     *  people and room shared. null/absent = the one-shot view. */
    together?: TogetherState | null;
    /** STEP 6: the shot list's name for a line ("1B") — the jump note + the shared diagram's caption. */
    shotName?: (lineId: string) => string;
    /** STEP 6: back to the one-shot view (never removes anything). */
    onEndTogether?: () => void;
    /** STEP 6: one camera move across the shots blocked together (sequence-actions moveCameraAcrossShots). */
    onMoveAcross?: (lineIds: string[], move: { start: CameraPose; end: CameraPose; path: PathShape }) => void;
    /** STEP 6: where a character STARTS in this shot, by hand (drag them); null = where the shot before left them. */
    onSetActorStart?: (lineId: string, actorId: string, at: { x: number; y: number; facingDeg: number } | null) => void;
    /** shot-agrees-words: in / not in the room in one shot (coverage-actions setShotActorInRoom — the AD's door too). */
    onSetActorInRoom?: (lineId: string, actorId: string, inRoom: boolean | null) => void;
    /** §1d: the people's SCENE spot / facing (coverage-actions moveActor / turnActor — the AD's moveCoverageCharacter /
     *  turnCoverageCharacter). Used for a start in the scene's first shot (nobody before, no hand start). */
    onMoveActor?: (actorId: string, to: Point) => void;
    onTurnActor?: (actorId: string, facingDeg: number) => void;
    /** §1d: Story Bible characters not in the scene yet (placeableCharacters) + the pick that places one (placeCharacter,
     *  the AD's placeCharacterOnFloorPlan). `at` = the dropped spot; a click leaves it out = the middle of the room. */
    placeable?: readonly { id: string; name: string; inScene: boolean }[];
    onPlaceCharacter?: (characterId: string, at?: Point) => void;
    /** §1d: the room's lights (dance-actions placeLight / removeLight — the AD's placeFloorPlanThing / removeFloorPlanThing). */
    onPlaceLight?: (light: RoomLight) => void;
    onRemoveLight?: (lightId: string) => void;
    /** cov-lights: sun through a window (dance-actions placeLightThroughWindow — the AD's placeFloorPlanThing throughWindow). */
    onLightWindow?: (light: RoomLight, windowId: string | null) => void;
    /** cov-light-library: "+ Light" picks a ready-made light (dance-actions addLibraryLight — the AD's addLibraryLight).
     *  Blocking v2: `at` = right-click the floor → "Add a light here" (the click spot). */
    onAddLibraryLight?: (presetId: string, at?: Point) => void;
    /** Blocking v2: who the shot is ON (coverage-actions setSetupSubjects — the same as the camera card's On row):
     *  "In this shot" / "Take out of this shot" / Delete. */
    onSetSubjects?: (setupId: string, subjectIds: string[]) => void;
    /** Blocking v2: run several of the actions above as ONE undo step (group move, group take-out, swap a light). */
    onGroupStep?: (label: string, fn: () => void) => void;
    /** Tests: start with these picked (pickKey ids) / this right-click menu / this settings card open. */
    initialSelected?: string[];
    initialCtx?: Ctx;
    initialCard?: CardOpen;
    /** Click a dimmed camera = pick its shot. */
    onPickShot?: (lineId: string) => void;
}

/** What a character name carries while it is dragged from the chips onto the diagram. */
export const CHARACTER_DRAG_TYPE = 'application/x-storytown-character';

/** A cast name's drag start: carries the character id the diagram's drop reads (CHARACTER_DRAG_TYPE). */
export function startCharacterDrag(dt: Pick<DataTransfer, 'setData' | 'effectAllowed'>, characterId: string): void {
    dt.setData(CHARACTER_DRAG_TYPE, characterId);
    dt.effectAllowed = 'copy';
}

/** §1d / t_6ab5a36b: which door a person's START goes through, and a light drag → the light to save. ONE copy, in
 *  lib/coverage/blocking-edits.ts — the diagram and the AD (blocking-actions.ts) call the same function. */
export { actorStartDoor, lightAfterDrag };

/** The window picker's "no window" value (a Select item can't be ''). */
const NO_WINDOW = '__none__';

/** STEP 6: the shared diagram gives each shot's camera its own colour (number order). */
const TOGETHER_COLORS = ['#60a5fa', '#f472b6', '#34d399', '#fbbf24', '#a78bfa', '#f87171', '#22d3ee', '#a3e635'];

/** STEP 5: a camera drag holds its grab (where the pointer went down vs the camera) and the pose it is dragging,
 *  so the camera follows the pointer 1:1 with no jump and the aim dot turns AROUND the camera (dragCamera). */
type Drag =
    | { kind: 'body' | 'aim' | 'end' | 'endAim'; cam: string; grab: Grab; from: CameraPose; now: CameraPose; moved: boolean }
    /** Blocking v2: plain drag = where they START (walk: false); Alt+drag / the faint end copy = their walk */
    | { kind: 'actor'; id: string; at: Point; walk: boolean }
    | { kind: 'facing'; id: string; at: Point }
    | { kind: 'light'; id: string; at: Point }
    | { kind: 'lightAim'; id: string; at: Point }
    /** Blocking v2: Alt+drag a camera = draw a straight camera move (end = where released) */
    | { kind: 'camDraw'; cam: string; from: CameraPose; at: Point }
    /** Blocking v2: several picked things dragged together (ONE undo step) */
    | { kind: 'group'; from: Point; now: Point; items: { key: string; at: Point }[] }
    /** Blocking v2: drag on the empty floor = box-select */
    | { kind: 'box'; a: Point; b: Point; additive: boolean };

/** Blocking v2: an open right-click menu — what was right-clicked (by id) and where (box px + plan metres). */
export type Ctx =
    | { x: number; y: number; kind: 'actor' | 'light' | 'away'; id: string }
    | { x: number; y: number; kind: 'floor'; at: Point }
    | { x: number; y: number; kind: 'group' }
    | { x: number; y: number; kind: 'addLight' };
/** Blocking v2: a person's / a light's settings card (double-click or "Settings…"). */
export type CardOpen = { x: number; y: number; kind: 'actor' | 'light'; id: string };

/** The camera path from start to end, by shape (no middle point is saved — the shape is drawn). */
export function pathD(c: { start: CameraPose; end: CameraPose; path: PathShape }): string {
    const { start: s, end: e } = c;
    const dx = e.x - s.x, dy = e.y - s.y, L = Math.hypot(dx, dy);
    switch (c.path) {
        case 'curve': {
            const m = curveControl(s, e);
            return `M ${s.x} ${s.y} Q ${m.x} ${m.y} ${e.x} ${e.y}`;
        }
        case 'circle': {
            const r = Math.max(0.1, Math.hypot(s.x - s.aim.x, s.y - s.aim.y));
            return `M ${s.x} ${s.y} A ${r} ${r} 0 0 ${circleSweep(c)} ${e.x} ${e.y}`;
        }
        case 'zigzag': {
            if (L < 1e-6) return `M ${s.x} ${s.y}`;
            return `M ${zigzagPoints(s, e).map((p) => `${p.x} ${p.y}`).join(' L ')}`;
        }
        case 'turn': {
            const a0 = bearing(s, s.aim), a1 = bearing(e, e.aim);
            const p0 = along(s, a0, 0.7), p1 = along(s, a1, 0.7);
            const sweep = (((a1 - a0) % 360) + 360) % 360 < 180 ? 1 : 0;
            return `M ${p0.x} ${p0.y} A 0.7 0.7 0 0 ${sweep} ${p1.x} ${p1.y}`;
        }
        default: return `M ${s.x} ${s.y} L ${e.x} ${e.y}`;
    }
}

/** A person's walk on the plan, by its shape (the same bend / corners as a camera path — move-direction.ts). */
function walkD(s: Point, e: Point, path: WalkShape): string {
    if (path === 'curve') { const m = curveControl(s, e); return `M ${s.x} ${s.y} Q ${m.x} ${m.y} ${e.x} ${e.y}`; }
    if (path === 'zigzag') return `M ${zigzagPoints(s, e).map((p) => `${p.x} ${p.y}`).join(' L ')}`;
    return `M ${s.x} ${s.y} L ${e.x} ${e.y}`;
}

function arrowHead(at: Point, fromDeg: number, size = 0.28): string {
    const a = along(at, fromDeg + 155, size), b = along(at, fromDeg - 155, size);
    return `${at.x},${at.y} ${a.x},${a.y} ${b.x},${b.y}`;
}

export default function BlockingDiagram(props: BlockingDiagramProps) {
    const { coverage, start, shot } = props;
    // blocking-3d-polish: each person's saved mark colour (Bible markColour); the ones placed for the first time get saved
    const bible = useProjectStore((s) => s.project?.bibleEntities);
    const castKey = Object.keys(coverage.actorPositions ?? {}).sort().join('|');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- castKey = the scene's people
    useEffect(() => { keepPersonColours(coverage); }, [castKey]);
    const svgRef = useRef<SVGSVGElement | null>(null);
    const boxRef = useRef<HTMLDivElement | null>(null);
    // t_f0a9ede0: the room box's size → a long room in a wide box is drawn turned 90° (view only)
    const roomBoxRef = useRef<HTMLDivElement | null>(null);
    const [panel, setPanel] = useState(props.panelSize ?? { w: 0, h: 0 });
    useEffect(() => {
        const el = roomBoxRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return;
        const read = () => setPanel((o) => (o.w === el.clientWidth && o.h === el.clientHeight ? o : { w: el.clientWidth, h: el.clientHeight }));
        read();
        const ro = new ResizeObserver(read);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    // t_8043ebed: the last body pressed — the SVG's double-click opens its card (pointer capture sends it to the SVG)
    const lastPress = useRef<LastPress>(null);
    const [drag, setDrag] = useState<Drag | null>(null);
    const [castOpen, setCastOpen] = useState(!!props.initialCastOpen);
    const [menu, setMenu] = useState<{ x: number; y: number } | null>(props.initialMenu ? { x: 12, y: 12 } : null);
    // Blocking v2: what is picked (component state only — never saved), the open right-click menu, a settings card,
    // the "?" key sheet and what the mouse is over (the one hint line)
    const [selected, setSelected] = useState<Set<string>>(() => new Set(props.initialSelected ?? []));
    const [ctx, setCtx] = useState<Ctx | null>(props.initialCtx ?? null);
    const [card, setCard] = useState<CardOpen | null>(props.initialCard ?? null);
    const [sheet, setSheet] = useState(!!props.initialKeysOpen);
    const [hover, setHover] = useState<Hover>(null);
    // Job 17b: the "Show:" row — layers turned off (per user, editor-prefs-store). View only.
    const hiddenLayers = useEditorPrefsStore((s) => s.blockingHidden);
    const shown = (l: BlockingLayer) => layerShown(hiddenLayers, l);

    // Esc closes a menu / card first (a press anywhere on the page) — the diagram's own keys do the rest
    useEffect(() => {
        if (!menu && !ctx && !card) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            const step = escapeStep({ menu: !!(menu || ctx), card: !!card, sheet: false, selected: 0 });
            if (step === 'closeMenu') { setMenu(null); setCtx(null); } else if (step === 'closeCard') setCard(null);
            e.stopPropagation();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [menu, ctx, card]);

    const plan = sceneFloorPlan(coverage);
    const roomClip = `room-clip-${React.useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;   // Blocking v2 (b): lamp glow stays inside the walls (hook: before the early return)
    if (plan.walls.length === 0) return <div className="p-3 text-xs text-muted-foreground" data-blocking-diagram="">This scene has no room yet — open the Floor plan tab.</div>;
    const r = roomBounds(plan);
    const roomWindows = [...(plan.openings ?? [])].filter(isWindow).sort((a, b) => (a.id < b.id ? -1 : 1));
    // t_0f8c7b74: the room fills its panel — a SLIM outside ring (sun, moon, sky stand on it), no big OUTSIDE box;
    // marks (and their hit areas) are a share of the view, so they grow with the panel (diagram-fit)
    const band = outsideBandOf(plan);
    const vb = diagramView(r, band, [...(plan.lights ?? []), ...(start?.lights ?? []), ...(props.together?.lights ?? [])]);
    const wedgeLen = Math.min(4, Math.hypot(r.maxX - r.minX, r.maxY - r.minY) * 0.35);
    const k = markScale(vb);
    // t_f0a9ede0: VIEW ONLY — the saved plan (x/y, North, words, prompts) never changes; clicks come back through the same turn
    const turn = planViewTurn({ w: r.maxX - r.minX, d: r.maxY - r.minY }, panel);
    const vbV = turnedView(vb, turn);
    const up = (x: number, y: number) => uprightAt(turn, x, y);
    // what the panel really shows ("meet" letterboxes the view box) — the room's words stay inside it
    const visV = panel.w > 0 && panel.h > 0 ? (() => {
        const s = Math.min(panel.w / vbV.w, panel.h / vbV.h), w = panel.w / s, h = panel.h / s;
        return { x: vbV.x - (w - vbV.w) / 2, y: vbV.y - (h - vbV.h) / 2, w, h };
    })() : vbV;
    // the N arrow: top-right corner AS SEEN (fully inside), pointing where North is on the drawing
    const northAt = viewToPlan({ x: visV.x + visV.w - 0.5 * k, y: visV.y + 0.5 * k }, turn);

    const together = props.together && props.together.lineIds.length > 1 ? props.together : null;
    const nameOf = (id: string) => props.shotName?.(id) ?? 'the shot before';
    const sel = together ? null : start?.cameras.find((c) => c.selected) ?? null;
    const lineId = together ? null : start?.lineId ?? null;
    // STEP 6: the cameras on the diagram — one shot's stretch, or every shot blocked together (each its own colour)
    const cams: (DanceCamera & { n?: number })[] = together ? together.cameras : start?.cameras ?? [];
    const camKey = (c: DanceCamera) => (together ? c.lineId : c.selected ? '__sel' : '');
    const canDrag = (c: DanceCamera) => (together ? true : c.selected);
    const actorsShown = together ? together.actors : start?.actors ?? [];
    // shot-agrees-words: who is NOT in the room when the shot starts — drawn faded outside their door / window
    const awayShown = (together ? together.offSet : start?.offSet) ?? [];
    const awayWords = (o: DanceOff) => (o.comesIn ? `${o.name} comes in during ${nameOf(o.comesIn)}` : `${o.name} is not in the room in this shot`);
    // t_bf38c5aa: a camera's size = its lens + its distance to the first person it sees (or the wall down its aim),
    // worked out live from where it is drawn (a drag shows the new size before the drop saves it). Nobody placed →
    // the saved size (old shots keep theirs).
    const peopleAtStart = Object.fromEntries(actorsShown.map((a) => [a.id, { id: a.id, name: a.name, ...a.start }]));
    const sizeOfCam = (c: DanceCamera): Framing | undefined => (actorsShown.length === 0 ? c.framing
        : sizeFromPose(plan, { id: c.setupId, label: c.label, lens: c.lens, x: c.start.x, y: c.start.y, aim: c.start.aim, subjectIds: [], lineIds: [], order: 0 }, peopleAtStart)?.framing ?? c.framing);
    const camColor = (c: DanceCamera & { n?: number }) => (together && c.n ? TOGETHER_COLORS[(c.n - 1) % TOGETHER_COLORS.length] : sizeColor(sizeOfCam(c)));
    // t_4dcfdfab: who the active camera's cone sees when the shot starts (geometry seenBy — THE in-frame test) →
    // a thin ring in that camera's colour round their dot. No new controls.
    const inCone = new Set(sel ? seenBy(
        { setups: [], actorPositions: Object.fromEntries(actorsShown.map((a) => [a.id, { id: a.id, name: a.name, ...a.start }])) },
        { id: sel.setupId, label: sel.label, lens: sel.lens, x: sel.start.x, y: sel.start.y, aim: sel.start.aim, subjectIds: [], lineIds: [], order: 0 },
    ) : []);
    // §1d: where a START change for people goes — this shot, or the first shot of the ones blocked together
    const actorLine = lineId ?? together?.lineIds[0] ?? null;
    // STEP 6: all the shots together are ONE continuous move when each starts where the one before ends
    const chainedAll = !!together && together.lineIds.every((id, i) => i === 0 || together.cameras.find((c) => c.lineId === id)?.chainFrom === together.lineIds[i - 1]);

    // the camera as drawn (a drag replaces the part being dragged; a group drag moves every picked camera)
    const drawn = (c: DanceCamera): DanceCamera => {
        if (drag?.kind === 'group') {
            const it = drag.items.find((x) => x.key === camPick(c));
            if (!it) return c;
            const d = groupDelta(drag);
            return { ...c, start: shiftPose(c.start, d) };
        }
        if (drag?.kind === 'camDraw' && drag.cam === camKey(c)) return { ...c, end: camDrawEnd(drag), path: c.path ?? 'straight' };
        if (!drag || !('cam' in drag) || drag.kind === 'camDraw' || !drag.moved || drag.cam !== camKey(c)) return c;
        if (drag.kind === 'body' || drag.kind === 'aim') return { ...c, start: drag.now };
        if (c.end) return { ...c, end: drag.now };
        return c;
    };

    const toPlan = (e: React.PointerEvent | React.MouseEvent): Point | null => {
        const svg = svgRef.current, m = svg?.getScreenCTM();
        if (!svg || !m) return null;
        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
        return viewToPlan({ x: p.x, y: p.y }, turn);     // back through the SAME turn the drawing uses
    };
    const clampP = (p: Point): Point => clampToRoom(plan, p);
    const modsOf = (e: React.MouseEvent | React.PointerEvent): Mods => ({ alt: e.altKey, shift: e.shiftKey, ctrl: e.ctrlKey, meta: e.metaKey });

    // ── Blocking v2: everything that can be picked, by id ──
    const lightsShown: RoomLight[] = start?.lights ?? together?.lights ?? plan.lights ?? [];
    const camPick = (c: DanceCamera) => pickKey({ kind: 'camera', id: together ? c.lineId : c.setupId });
    const camOfPick = (id: string) => cams.find((c) => (together ? c.lineId : c.setupId) === id) ?? null;
    const pickables = (): { key: string; at: Point }[] => [
        // Job 17b: a hidden layer can't be picked (Ctrl+A / box-pick never moves what you can't see)
        ...cams.filter(canDrag).map((c) => ({ key: camPick(c), at: { x: c.start.x, y: c.start.y } })),
        ...(actorLine && shown('people') ? actorsShown.map((a) => ({ key: pickKey({ kind: 'actor', id: a.id }), at: { x: a.start.x, y: a.start.y } })) : []),
        ...(props.onPlaceLight && shown('lights') ? lightsShown.map((l) => ({ key: pickKey({ kind: 'light', id: l.id }), at: { x: l.x, y: l.y } })) : []),
    ];
    const groupDelta = (g: Extract<Drag, { kind: 'group' }>): Point => ({ x: g.now.x - g.from.x, y: g.now.y - g.from.y });
    const shiftPose = (p: CameraPose, d: Point): CameraPose => {
        const at = clampP({ x: p.x + d.x, y: p.y + d.y });
        const dx = at.x - p.x, dy = at.y - p.y;
        return { ...p, x: f3(at.x), y: f3(at.y), aim: { x: f3(p.aim.x + dx), y: f3(p.aim.y + dy) } };
    };
    const camDrawEnd = (d: Extract<Drag, { kind: 'camDraw' }>): CameraPose => {
        const at = clampP(d.at);
        return { ...d.from, x: f3(at.x), y: f3(at.y), aim: { x: f3(d.from.aim.x + at.x - d.from.x), y: f3(d.from.aim.y + at.y - d.from.y) } };
    };
    /** Run several actions as ONE undo step (the page wraps them in one coverage step). */
    const step = (label: string, fn: () => void) => { if (props.onGroupStep) props.onGroupStep(label, fn); else fn(); };

    // ── the SAME page actions the AD calls (one door per change) ──
    const moveActorStart = (a: DanceActor, to: Point, facingDeg = a.start.facingDeg) => {
        if (!actorLine) return;
        const at = { x: f3(to.x), y: f3(to.y) };
        if (actorStartDoor(a) === 'scene' && props.onMoveActor) {
            props.onMoveActor(a.id, at);
            if (Math.abs(facingDeg - a.start.facingDeg) > 0.05) props.onTurnActor?.(a.id, f3(facingDeg));
            return;
        }
        props.onSetActorStart?.(actorLine, a.id, { ...at, facingDeg: f3(facingDeg) });
    };
    const turnActorTo = (a: DanceActor, deg: number) => {
        if (!actorLine) return;
        if (actorStartDoor(a) === 'scene') props.onTurnActor?.(a.id, f3(deg));
        else props.onSetActorStart?.(actorLine, a.id, { x: a.start.x, y: a.start.y, facingDeg: f3(deg) });
    };
    const camStartTo = (c: DanceCamera, pose: CameraPose, how: 'move' | 'aim') => {
        const line = together ? c.lineId : lineId;
        if (!line) return;
        const keep = { path: c.path!, ...(c.term ? { term: c.term } : {}), ...(c.vertical ? { vertical: c.vertical } : {}) };
        if (c.end && !c.chainFrom) props.onSetMove(line, { start: pose, end: c.end, ...keep });
        else if (how === 'move') props.onMoveCamera(c.setupId, { x: pose.x, y: pose.y });
        else props.onAimCamera(c.setupId, pose.aim);
    };
    /** Move one picked thing to a spot (group drag + arrow keys). */
    const moveTo = (key: string, to: Point) => {
        const p = parsePickKey(key);
        if (!p) return;
        if (p.kind === 'actor') { const a = actorsShown.find((x) => x.id === p.id); if (a) moveActorStart(a, to); return; }
        if (p.kind === 'light') { const l = lightsShown.find((x) => x.id === p.id); if (l) props.onPlaceLight?.({ ...l, x: f3(to.x), y: f3(to.y) }); return; }
        const c = camOfPick(p.id);
        if (c) camStartTo(c, shiftPose(c.start, { x: to.x - c.start.x, y: to.y - c.start.y }), 'move');
    };
    const moveGroup = (keys: string[], delta: Point, label: string) => {
        const items = pickables().filter((x) => keys.includes(x.key));
        const out = groupMove(items, delta, clampP).filter((m, i) => Math.hypot(m.to.x - items[i].at.x, m.to.y - items[i].at.y) > 0.001);
        if (out.length) step(label, () => { for (const m of out) moveTo(m.key, m.to); });
    };
    const turnPicked = (keys: string[], deg: number) => step(keys.length > 1 ? `Turn ${keys.length} things` : 'Turn', () => {
        for (const k of keys) {
            const p = parsePickKey(k);
            if (!p) continue;
            if (p.kind === 'actor') { const a = actorsShown.find((x) => x.id === p.id); if (a) turnActorTo(a, wrap360(a.start.facingDeg + deg)); }
            else if (p.kind === 'light') { const l = lightsShown.find((x) => x.id === p.id); if (l) props.onPlaceLight?.({ ...l, aimDeg: wrap360(l.aimDeg + deg) }); }
            else { const c = camOfPick(p.id); if (c) camStartTo(c, { ...c.start, aim: turnAim(c.start, c.start.aim, deg) }, 'aim'); }
        }
    });
    // who the picked shot is ON (the camera card's On row — same setSetupSubjects)
    const selSetup = sel ? coverage.setups.find((s) => s.id === sel.setupId) ?? null : null;
    const setInShot = (ids: string[], on: boolean) => {
        if (!selSetup || !props.onSetSubjects) return;
        const now = selSetup.subjectIds ?? [];
        const next = on ? [...now, ...ids.filter((id) => !now.includes(id))] : now.filter((id) => !ids.includes(id));
        if (next.length !== now.length || next.some((id, i) => id !== now[i])) props.onSetSubjects(selSetup.id, next);
    };
    /** Delete / "Take out of this shot" / "Remove light": people leave THIS shot (never the scene), lights go. */
    const deletePicked = (keys: string[]) => {
        const people = keys.map(parsePickKey).filter((p) => p?.kind === 'actor').map((p) => p!.id);
        const lights = keys.map(parsePickKey).filter((p) => p?.kind === 'light').map((p) => p!.id);
        if (!people.length && !lights.length) return;
        step(people.length && lights.length ? 'Take out / remove' : people.length ? 'Take out of this shot' : 'Remove a light', () => {
            if (people.length) setInShot(people, false);
            for (const id of lights) props.onRemoveLight?.(id);
        });
        setSelected(new Set([...selected].filter((k) => !lights.some((id) => k === pickKey({ kind: 'light', id })))));
    };
    const duplicatePicked = (keys: string[]) => {
        const ls = keys.map(parsePickKey).filter((p) => p?.kind === 'light').map((p) => lightsShown.find((l) => l.id === p!.id)).filter((l): l is RoomLight => !!l);
        if (!ls.length || !props.onPlaceLight) return;
        const taken = (plan.lights ?? []).map((l) => l.id);
        const made: RoomLight[] = [];
        for (const l of ls) { const d = duplicateLight(l, [...taken, ...made.map((m) => m.id)], clampP); made.push(d); }
        step(made.length > 1 ? `Duplicate ${made.length} lights` : 'Duplicate a light', () => { for (const d of made) props.onPlaceLight!(d); });
        setSelected(new Set(made.map((d) => pickKey({ kind: 'light', id: d.id }))));
    };
    // t_6ab5a36b: the face math is shared with the AD (lib/coverage/blocking-edits faceDegOf / faceEachOtherDeg)
    const faceTarget = (a: DanceActor, target: string): number | null => {
        const cam = sel?.start ?? (together ? together.cameras[0]?.start : null) ?? null;
        if (target === 'camera' || target === 'away') return faceDegOf(a.start, target, cam);
        const o = actorsShown.find((x) => x.id === target);
        return o ? faceDegOf(a.start, o.start, cam) : null;
    };
    const facePeople = (ids: string[], target: 'camera' | 'each' | string) => step(ids.length > 1 ? 'Turn them' : 'Turn', () => {
        const people = ids.map((id) => actorsShown.find((a) => a.id === id)).filter((a): a is DanceActor => !!a);
        for (const a of people) {
            const deg = target === 'each'
                ? faceEachOtherDeg({ id: a.id, at: a.start }, people.map((o) => ({ id: o.id, at: o.start })))
                : faceTarget(a, target);
            if (deg !== null) turnActorTo(a, deg);
        }
    });

    const begin = (d: Drag) => (e: React.PointerEvent) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        e.preventDefault();
        svgRef.current?.setPointerCapture(e.pointerId);
        if (d.kind === 'actor' && d.walk && !lineId) return;   // blocked together: a walk belongs to one shot
        setDrag(d);
    };
    /** Blocking v2: press on an object's BODY — Shift/Ctrl = pick only; else pick (keep a picked group) and drag by
     *  the one rule (gestureOf): a group of picked things moves together. */
    const press = (key: string, single: Drag | null) => (e: React.PointerEvent) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        boxRef.current?.focus({ preventScroll: true });
        if (ctx) setCtx(null);
        const p = parsePickKey(key);
        if (!p) return;
        lastPress.current = p;
        const g = gestureOf(p.kind, modsOf(e));
        if (g === 'toggle') { e.preventDefault(); setSelected(selectOnClick(selected, key, modsOf(e))); return; }
        const nextSel = selectOnPress(selected, key);
        setSelected(nextSel);
        const plain = g === 'actorStart' || g === 'cameraMove' || g === 'lightMove';
        if (plain && nextSel.size > 1) {
            const at = toPlan(e);
            if (!at) return;
            e.preventDefault();
            svgRef.current?.setPointerCapture(e.pointerId);
            setDrag({ kind: 'group', from: at, now: at, items: pickables().filter((x) => nextSel.has(x.key)) });
            return;
        }
        if (!single) return;
        if (single.kind === 'actor') { begin({ ...single, walk: g === 'actorWalk' })(e); return; }
        if (single.kind === 'body' && g === 'cameraDrawMove') { begin({ kind: 'camDraw', cam: single.cam, from: single.from, at: { x: single.from.x, y: single.from.y } })(e); return; }
        begin(single)(e);
    };
    // STEP 5: grab a camera part where the pointer really is (not its centre) — no jump on the first move
    const grabDrag = (c: DanceCamera, kind: 'body' | 'aim' | 'end' | 'endAim', pose: CameraPose, e: React.PointerEvent): Drag => {
        const p = toPlan(e) ?? (kind === 'aim' || kind === 'endAim' ? along(pose, bearing(pose, pose.aim), AIM_DOT_M * k) : { x: pose.x, y: pose.y });
        return { kind, cam: camKey(c), grab: grabCamera(kind, p, pose), from: pose, now: pose, moved: false };
    };
    const grab = (c: DanceCamera, kind: 'body' | 'aim' | 'end' | 'endAim', pose: CameraPose) => (e: React.PointerEvent) => {
        if (kind === 'body') { press(camPick(c), grabDrag(c, kind, pose, e))(e); return; }
        begin(grabDrag(c, kind, pose, e))(e);
    };
    const move = (e: React.PointerEvent) => {
        if (!drag) return;
        const p = toPlan(e);
        if (!p) return;
        if (drag.kind === 'box') { setDrag({ ...drag, b: p }); return; }
        if (drag.kind === 'group') { setDrag({ ...drag, now: p }); return; }
        if (drag.kind === 'light') {
            const l = lightsShown.find((x) => x.id === drag.id);
            setDrag({ ...drag, at: l ? clampLightPoint(plan, l, p) : clampP(p) });
            return;
        }
        if (drag.kind === 'actor' || drag.kind === 'camDraw') { setDrag({ ...drag, at: clampP(p) }); return; }
        if (drag.kind === 'facing' || drag.kind === 'lightAim') { setDrag({ ...drag, at: p }); return; }
        const moved = drag.moved || dragMoved(drag.grab, p);
        setDrag({ ...drag, moved, now: moved ? dragCamera(drag.grab, drag.from, p, plan) : drag.from });
    };
    const end = () => {
        if (!drag) return;
        const d = drag;
        setDrag(null);
        if (d.kind === 'box') {
            setSelected(boxSelect(pickables(), d.a, d.b, selected, d.additive));
            return;
        }
        if (d.kind === 'group') {
            const delta = groupDelta(d);
            if (Math.hypot(delta.x, delta.y) < 0.05) return;   // a click is not a drag: no undo step
            moveGroup(d.items.map((x) => x.key), delta, `Move ${d.items.length} things`);
            return;
        }
        if (d.kind === 'camDraw') {
            const dc = cams.find((c) => camKey(c) === d.cam);
            const dl = together ? dc?.lineId : lineId;
            if (!dc || !dl) return;
            const endPose = camDrawEnd(d);
            if (Math.hypot(endPose.x - d.from.x, endPose.y - d.from.y) < 0.1) return;
            props.onSetMove(dl, { start: d.from, end: endPose, path: 'straight' });
            return;
        }
        if (d.kind === 'light' || d.kind === 'lightAim') {
            const l = (plan.lights ?? []).find((x) => x.id === d.id);
            const next = l ? lightAfterDrag(l, d.kind, d.at, plan) : null;
            if (next) props.onPlaceLight?.(next);
            return;
        }
        if (d.kind === 'facing') {
            const a = actorsShown.find((x) => x.id === d.id);
            if (!a || !actorLine || Math.hypot(d.at.x - a.start.x, d.at.y - a.start.y) < 0.05) return;
            const deg = f3((((bearing(a.start, d.at) % 360) + 360) % 360));
            if (Math.abs(deg - a.start.facingDeg) < 0.05) return;
            turnActorTo(a, deg);
            return;
        }
        if (d.kind === 'actor') {
            const at = { x: f3(d.at.x), y: f3(d.at.y) };
            const a = actorsShown.find((x) => x.id === d.id);
            if (!a) return;
            // Blocking v2: a plain drag = where they START (by hand, wins over continuity); the scene's first shot
            // (nobody before them) = their scene spot (moveActor), so the floor plan is never needed for people
            if (!d.walk) {
                if (Math.hypot(at.x - a.start.x, at.y - a.start.y) < 0.1) return;
                moveActorStart(a, at);
                return;
            }
            // Alt+drag / the faint end copy = their walk; the walk keeps its shape (curve / zigzag)
            if (!lineId) return;
            const was = a.end ?? a.start;
            if (Math.hypot(at.x - was.x, at.y - was.y) < 0.1) return;
            if (Math.hypot(at.x - a.start.x, at.y - a.start.y) < 0.1) return;
            props.onSetActorMove(lineId, d.id, { ...at, facingDeg: f3(bearing(a.start, at)), ...(a.end?.path ? { path: a.end.path } : {}) });
            return;
        }
        const dc = cams.find((c) => camKey(c) === d.cam);
        const dl = together ? dc?.lineId : lineId;
        if (!dc || !dl) return;
        // STEP 5: a click is not a drag — nothing saved, no undo step
        if (!d.moved) return;
        const pose = d.now;
        const keep = { path: dc.path!, ...(dc.term ? { term: dc.term } : {}), ...(dc.vertical ? { vertical: dc.vertical } : {}) };
        // the start: the setup's own spot when the camera holds still or is chained; the move's start otherwise
        if (d.kind === 'body' || d.kind === 'aim') {
            camStartTo(dc, pose, d.kind === 'body' ? 'move' : 'aim');
            return;
        }
        // STEP 6: the end of ONE move across the shots → cut it again across them all
        if (together && chainedAll && dl === together.lineIds[together.lineIds.length - 1] && props.onMoveAcross) {
            const first = together.cameras.find((c) => c.lineId === together.lineIds[0]);
            if (first && (dc.path === 'straight' || dc.path === 'turn')) { props.onMoveAcross(together.lineIds, { start: first.start, end: pose, path: dc.path }); return; }
        }
        if (dc.end && dc.path) {
            props.onSetMove(dl, dc.chainFrom ? { end: pose, chainFrom: dc.chainFrom, ...keep } : { start: dc.start, end: pose, ...keep });
        }
    };
    /** STEP 6: one move across the shots blocked together — from the first shot's camera to the last one's spot. */
    const moveAcross = () => {
        if (!together || !props.onMoveAcross) return;
        const first = together.cameras.find((c) => c.lineId === together.lineIds[0]);
        const last = together.cameras.find((c) => c.lineId === together.lineIds[together.lineIds.length - 1]);
        if (!first || !last) return;
        const to = last.end ?? last.start;
        const far = Math.hypot(to.x - first.start.x, to.y - first.start.y) > 0.3;
        props.onMoveAcross(together.lineIds, { start: first.start, end: far ? to : newCameraMove(first.start, 'straight', plan).end!, path: 'straight' });
    };
    // Blocking v2: press the empty floor = box-select (Shift/Ctrl adds); a floor click closes a menu
    const floorDown = (e: React.PointerEvent) => {
        if (e.button !== 0) return;
        boxRef.current?.focus({ preventScroll: true });
        if (menu || ctx) { setMenu(null); setCtx(null); return; }
        const p = toPlan(e);
        if (!p) return;
        svgRef.current?.setPointerCapture(e.pointerId);
        setDrag({ kind: 'box', a: p, b: p, additive: e.shiftKey || e.ctrlKey || e.metaKey });
    };
    const floorClick = () => { if (menu) setMenu(null); };
    const boxPx = (e: React.MouseEvent) => {
        const box = boxRef.current?.getBoundingClientRect();
        return { x: box ? e.clientX - box.left : 12, y: box ? e.clientY - box.top : 12 };
    };
    // the camera's card (today's CameraCard) — a camera not picked yet is picked first
    const openMenu = (c: DanceCamera) => (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setCtx(null); setCard(null);
        if (!together && !c.selected) props.onPickShot?.(c.lineId);
        setSelected(new Set([camPick(c)]));
        setMenu(boxPx(e));
    };
    /** Right-click a person / a light: its own menu, or the group's when it is one of several picked. */
    const openCtx = (kind: 'actor' | 'light' | 'away', id: string) => (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setMenu(null); setCard(null);
        if (kind === 'away') { setCtx({ ...boxPx(e), kind, id }); return; }   // not in the room: nothing to pick or drag
        const key = pickKey({ kind, id });
        if (selected.has(key) && selected.size > 1) { setCtx({ ...boxPx(e), kind: 'group' }); return; }
        setSelected(new Set([key]));
        setCtx({ ...boxPx(e), kind, id });
    };
    const floorCtx = (e: React.MouseEvent) => {
        e.preventDefault();
        setMenu(null); setCard(null);
        const p = toPlan(e);
        if (!p) return;
        const at = clampP(p);
        setCtx({ ...boxPx(e), kind: 'floor', at: { x: f3(at.x), y: f3(at.y) } });
    };
    const openCard = (kind: 'actor' | 'light', id: string) => (e: React.MouseEvent) => {
        e.stopPropagation();
        setMenu(null); setCtx(null);
        setSelected(new Set([pickKey({ kind, id })]));
        setCard({ ...boxPx(e), kind, id });
    };
    /** t_8043ebed: ONE double-click for the whole diagram (Blocking v2 §3: double-click = the settings card). */
    const svgDoubleClick = (e: React.MouseEvent) => {
        const p = lastPress.current;
        const opens = doubleClickOpens(p, !!together);
        if (!p || !opens) return;
        if (opens === 'cameraCard') { const c = camOfPick(p.id); if (c && canDrag(c)) openMenu(c)(e); return; }
        if (opens === 'actorCard') { if (actorLine && actorsShown.some((a) => a.id === p.id)) openCard('actor', p.id)(e); return; }
        if (opens === 'lightCard') { if ((plan.lights ?? []).some((l) => l.id === p.id)) openCard('light', p.id)(e); return; }
        const a = actorsShown.find((x) => x.id === p.id);
        if (lineId && a?.end) { e.stopPropagation(); props.onSetActorMove(lineId, a.id, null); }
    };
    // Blocking v2: the keys — only while the focus is in the diagram, never in a box you type in
    const onKeys = (e: React.KeyboardEvent) => {
        const cmd = keyCommand(e, isTypingTarget(e.target));
        if (!cmd) return;
        const keys = [...selected];
        if (cmd.kind === 'escape') {
            // t_acff128a: the "?" and the "Cast ▸" lists are the two small pop-ups above the diagram — Esc closes them
            const s = escapeStep({ menu: !!(menu || ctx), card: !!card, sheet: sheet || castOpen, selected: selected.size });
            if (s === 'closeMenu') { setMenu(null); setCtx(null); } else if (s === 'closeCard') setCard(null);
            else if (s === 'closeSheet') { setSheet(false); setCastOpen(false); } else if (s === 'clearSelection') setSelected(new Set());
            if (s !== 'none') { e.preventDefault(); e.stopPropagation(); }
            return;
        }
        e.preventDefault();
        if (cmd.kind === 'sheet') setSheet(!sheet);
        else if (cmd.kind === 'selectAll') setSelected(new Set(pickables().map((x) => x.key)));
        else if (cmd.kind === 'nudge' && keys.length) moveGroup(keys, viewDeltaToPlan(cmd.delta, turn), keys.length > 1 ? `Nudge ${keys.length} things` : 'Nudge');
        else if (cmd.kind === 'turn' && keys.length) turnPicked(keys, cmd.deg);
        else if (cmd.kind === 'delete') deletePicked(keys);
        else if (cmd.kind === 'duplicate') duplicatePicked(keys);
    };

    const pickPath = (v: string) => {
        if (!sel || !lineId) return;
        if (v === 'still') { if (sel.end) props.onClearMove(lineId); return; }
        const path = v as PathShape;
        if (sel.end) {
            const keep = { ...(sel.term ? { term: sel.term } : {}), ...(sel.vertical ? { vertical: sel.vertical } : {}) };
            props.onSetMove(lineId, sel.chainFrom ? { end: sel.end, path, chainFrom: sel.chainFrom, ...keep } : { start: sel.start, end: sel.end, path, ...keep });
        } else {
            props.onSetMove(lineId, newMoveFor(sel.start, path));
        }
    };
    const newMoveFor = (s: CameraPose, path: PathShape): CameraMove => newCameraMove(s, path, plan);

    const groupName = (id: string) => props.groupNames?.[id] ?? 'Background';
    // C16c: who the picked shot is ON (bright on the plan); everyone else placed is drawn dimmed
    const onIds = new Set(sel ? coverage.setups.find((s) => s.id === sel.setupId)?.subjectIds ?? [] : []);
    // C16c: the linked sequence this shot is in — ONE unbroken arrow (the other shots' legs drawn too)
    let linked: ReturnType<typeof linkedPathOf> = [];
    let linkError: string | null = null;
    try { linked = lineId ? linkedPathOf(coverage, lineId) : []; }
    catch (err) { linkError = `Could not draw the linked shots: ${err instanceof Error ? err.message : String(err)}`; }
    const linkLegs = linked.length > 1 ? linked.filter((x) => x.lineId !== lineId) : [];

    // ── Blocking v2: the menus and cards (items = pure data from blocking-controls; picks = the same actions) ──
    const shelves: LibraryShelf[] = LIGHT_SHELVES.map((s) => ({
        id: s.id, label: s.label,
        items: LIGHT_LIBRARY.filter((p) => p.shelf === s.id).map((p) => ({ id: p.id, name: p.name, why: libraryLightProblem(plan as FloorPlan, p.id) })),
    }));
    const windowsFor = (l: RoomLight) => {
        const preset = presetOfLight(l);
        const ok = props.onLightWindow && roomWindows.length > 0 && (!preset || (preset.shelf === 'natural' && plan.setting !== 'exterior'));
        return ok ? roomWindows.map((w) => ({ id: w.id, label: `through the ${w.name} · ${openingCompass(plan, w)}` })) : [];
    };
    const windowOf = (l: RoomLight): string | null => {
        const w = l.windowId ? roomWindows.find((x) => x.id === l.windowId) : null;
        return w ? `through the ${w.name} · ${openingCompass(plan, w)}` : null;
    };
    const personMenuOf = (a: DanceActor): MenuNode[] => personMenu({
        name: a.name, inFrame: onIdsNow().has(a.id), canFrame: !!selSetup && !!props.onSetSubjects, walks: !!a.end && !!lineId,
        walkShape: a.end?.path, walkShapes: WALK_SHAPES, others: actorsShown.filter((o) => o.id !== a.id).map((o) => ({ id: o.id, name: o.name })),
        hasCamera: !!sel, inRoom: !!lineId && !!props.onSetActorInRoom, resetTo: a.byHand && lineId ? (a.from ? nameOf(a.from) : 'the shot before') : null, advanced: true,   // t_0f8c7b74: no Simple/Advanced — always everything
    });
    /** previs-2b: the person menu's rows as the directing box's commands ("Faces: Maya" → "Face Maya"). */
    const directCommandsOf = (nodes: MenuNode[]) => nodes.flatMap((n) => n.children
        ? n.children.filter((c) => !c.disabled && c.id).map((c) => ({ id: c.id, label: `${n.label === 'Faces' ? 'Face' : n.label}: ${c.label}`, keywords: [n.label.toLowerCase()] }))
        : n.id && !n.disabled ? [{ id: n.id, label: n.label, keywords: n.hint ? [n.hint.toLowerCase()] : [] }] : []);
    const lightMenuOf = (l: RoomLight): MenuNode[] => lightMenu({
        name: l.name, off: !!l.off, warmth: l.warmth, above: !!l.above, shelves, windows: windowsFor(l), windowId: l.windowId ?? null, canRemove: !!props.onRemoveLight,
    });
    const onIdsNow = () => new Set(selSetup?.subjectIds ?? []);
    const pickedOf = (kind: 'actor' | 'light') => [...selected].map(parsePickKey).filter((p) => p?.kind === kind).map((p) => p!.id);
    const ctxItems = (c: Ctx): { nodes: MenuNode[]; title: string } | null => {
        if (c.kind === 'away') { const o = awayShown.find((x) => x.id === c.id); return o ? { nodes: awayMenu(), title: o.name } : null; }
        if (c.kind === 'actor') { const a = actorsShown.find((x) => x.id === c.id); return a ? { nodes: personMenuOf(a), title: a.name } : null; }
        if (c.kind === 'light') { const l = lightsShown.find((x) => x.id === c.id); return l ? { nodes: lightMenuOf(l), title: l.name } : null; }
        if (c.kind === 'addLight') return { nodes: addLightMenu(shelves), title: 'Add a light' };
        if (c.kind === 'group') return { nodes: groupMenu({ count: selected.size, people: pickedOf('actor').length, lights: pickedOf('light').length, hasCamera: !!sel }), title: `${selected.size} picked` };
        return {
            nodes: floorMenu({ shelves, cast: (props.placeable ?? []).map((p) => ({ id: p.id, name: p.name })), canLight: !!props.onAddLibraryLight, canPlace: !!props.onPlaceCharacter }),
            title: 'Here',
        };
    };
    const pickMenu = (id: string) => {
        const c = ctx;
        setCtx(null);
        if (!c) return;
        const [verb, arg = ''] = id.includes(':') ? [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)] : [id, ''];
        if (c.kind === 'addLight') { if (verb === 'addLight') props.onAddLibraryLight?.(arg); return; }
        if (c.kind === 'floor') {
            if (verb === 'addLight') props.onAddLibraryLight?.(arg, c.at);
            else if (verb === 'place') props.onPlaceCharacter?.(arg, c.at);
            else if (verb === 'selectAll') setSelected(new Set(pickables().map((x) => x.key)));
            return;
        }
        if (c.kind === 'group') {
            if (verb === 'face') facePeople(pickedOf('actor'), arg);
            else if (verb === 'takeOut') setInShot(pickedOf('actor'), false);
            else if (verb === 'remove') deletePicked(pickedOf('light').map((lid) => pickKey({ kind: 'light', id: lid })));
            return;
        }
        if (c.kind === 'away') { if (lineId && verb === 'room') props.onSetActorInRoom?.(lineId, c.id, arg === 'in' ? true : null); return; }
        if (c.kind === 'actor') {
            const a = actorsShown.find((x) => x.id === c.id);
            if (!a) return;
            if (verb === 'room') { if (lineId) props.onSetActorInRoom?.(lineId, a.id, false); return; }
            if (verb === 'inFrame') setInShot([a.id], !onIdsNow().has(a.id));
            else if (verb === 'face') facePeople([a.id], arg);
            else if (verb === 'walk') {
                if (!lineId) return;
                if (a.end) { setCard({ x: c.x, y: c.y, kind: 'actor', id: a.id }); return; }
                // an end 1 m ahead of where they face — then drag the faint copy to where they really go
                const e = clampP(along(a.start, a.start.facingDeg, 1));
                props.onSetActorMove(lineId, a.id, { x: f3(e.x), y: f3(e.y), facingDeg: f3(a.start.facingDeg) });
            } else if (verb === 'walkShape' && lineId && a.end) props.onSetActorMove(lineId, a.id, { x: a.end.x, y: a.end.y, facingDeg: a.end.facingDeg, path: arg as WalkShape });
            else if (verb === 'stay' && lineId) props.onSetActorMove(lineId, a.id, null);
            else if (verb === 'resetStart' && lineId) props.onSetActorStart?.(lineId, a.id, null);
            else if (verb === 'card') setCard({ x: c.x, y: c.y, kind: 'actor', id: a.id });
            else if (verb === 'takeOut') setInShot([a.id], false);
            return;
        }
        const l = lightsShown.find((x) => x.id === c.id);
        if (!l) return;
        if (verb === 'lightOn') props.onPlaceLight?.(lightSwitched(l));
        else if (verb === 'warmth') props.onPlaceLight?.(lightWarmed(l, arg as NonNullable<RoomLight['warmth']>));
        else if (verb === 'high') props.onPlaceLight?.(lightHung(l));
        else if (verb === 'window') props.onLightWindow?.(l, arg);
        else if (verb === 'swap') step('Swap a light', () => { props.onRemoveLight?.(l.id); props.onAddLibraryLight?.(arg, { x: l.x, y: l.y }); });
        else if (verb === 'card') setCard({ x: c.x, y: c.y, kind: 'light', id: l.id });
        else if (verb === 'duplicate') duplicatePicked([pickKey({ kind: 'light', id: l.id })]);
        else if (verb === 'remove') deletePicked([pickKey({ kind: 'light', id: l.id })]);
    };
    /** The person's words the model gets = the sentences of the shot's own picture words (the same function the
     *  prompt uses) that name them; a light's = lightWords from the picked camera (dance.ts — the prompt's own). */
    const personWords = (a: DanceActor): string => {
        const all = props.modelGets ?? '';
        const name = a.name.toLowerCase();
        const hits = all.split(/(?<=\.)\s+/).filter((s) => s.toLowerCase().includes(name));
        return hits.length ? hits.join(' ') : `nothing about ${a.name} in this shot`;
    };
    const lightModelWords = (l: RoomLight): string => {
        if (l.off) return 'nothing — this light is off';
        if (!sel) return 'pick a shot to see';
        const subj = [...onIdsNow()].map((id) => actorsShown.find((a) => a.id === id)?.name).filter(Boolean).join(' and ') || null;
        return lightWords(l, sel.start, { plan: plan as FloorPlan, mm: lensMm(sel.lens), subject: subj });
    };
    const cardRow = (key: string, child: React.ReactNode, row: string) => (
        <label className="camera-card-row" data-camera-row={row}><span className="camera-card-key">{key}</span>{child}</label>
    );
    const cardBody = (c: CardOpen): React.ReactNode => {
        if (c.kind === 'actor') {
            const a = actorsShown.find((x) => x.id === c.id);
            if (!a) return null;
            const faces = [...(sel ? [{ id: 'camera', label: 'the camera' }, { id: 'away', label: 'away from the camera' }] : []), ...actorsShown.filter((o) => o.id !== a.id).map((o) => ({ id: o.id, label: o.name }))];
            return <>
                <div className="camera-card-sum" data-card-title="">{a.name}</div>
                {selSetup && props.onSetSubjects && cardRow('In this shot', <input type="checkbox" checked={onIdsNow().has(a.id)} aria-label="In this shot" onChange={() => setInShot([a.id], !onIdsNow().has(a.id))} />, 'in-shot')}
                {faces.length > 0 && cardRow('Faces', (
                    <StSelect variant="text" aria-label="Faces" value="" onChange={(e) => { if (e.currentTarget.value) facePeople([a.id], e.currentTarget.value); }}>
                        <option value="">{`${Math.round(a.start.facingDeg)}°`}</option>
                        {faces.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                    </StSelect>
                ), 'faces')}
                {lineId && cardRow('Action', <ActionPick sceneId={coverage.sceneId} lineId={lineId} personId={a.id} />, 'action')}
                {lineId && cardRow('Walks', a.end
                    ? <span className="flex items-center gap-1"><span>{actorWalkWords(coverage, a)}</span>
                        <Button variant="text" size="sm" className="h-5 px-1 text-[11px]" onClick={() => props.onSetActorMove(lineId, a.id, null)}>Stays put</Button></span>
                    : <Button variant="text" size="sm" className="h-5 px-1 text-[11px]" onClick={() => {
                        const e = clampP(along(a.start, a.start.facingDeg, 1));
                        props.onSetActorMove(lineId, a.id, { x: f3(e.x), y: f3(e.y), facingDeg: f3(a.start.facingDeg) });
                    }}>Walks during this shot…</Button>, 'walk')}
                {lineId && a.end && cardRow('Walk shape', (
                    <StSelect variant="text" aria-label="Walk shape" value={a.end.path ?? 'straight'}
                        onChange={(e) => props.onSetActorMove(lineId, a.id, { x: a.end!.x, y: a.end!.y, facingDeg: a.end!.facingDeg, path: e.currentTarget.value as WalkShape })}>
                        {WALK_SHAPES.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
                    </StSelect>
                ), 'walk-shape')}
                {a.byHand && lineId && cardRow('Starts', (
                    <Button variant="text" size="sm" className="h-5 px-1 text-[11px]" onClick={() => props.onSetActorStart?.(lineId, a.id, null)}>
                        {`where ${a.from ? nameOf(a.from) : 'the shot before'} left them`}
                    </Button>
                ), 'starts')}
                <div className="camera-card-sum" data-model-gets="">Model gets: <b>{personWords(a)}</b></div>
            </>;
        }
        const l = lightsShown.find((x) => x.id === c.id);
        if (!l) return null;
        const preset = presetOfLight(l);
        const wins = windowsFor(l);
        return <>
            {preset ? <div className="camera-card-sum" data-card-title="">{preset.name}</div>
                : cardRow('Name', <Input key={`${l.id}:${l.name}`} aria-label="Light name" className="h-5 px-1 text-[11px]" defaultValue={l.name}
                    onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v && v !== l.name) props.onPlaceLight?.(lightRenamed(l, v)); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />, 'name')}
            {cardRow('On', <input type="checkbox" checked={!l.off} aria-label="On" onChange={() => props.onPlaceLight?.(lightSwitched(l))} />, 'on')}
            {cardRow('Warmth', (
                <StSelect variant="text" aria-label="Warmth" value={l.warmth ?? 'neutral'} onChange={(e) => props.onPlaceLight?.(lightWarmed(l, e.currentTarget.value as NonNullable<RoomLight['warmth']>))}>
                    <option value="warm">Warm</option><option value="neutral">Neutral</option><option value="cool">Cool</option>
                </StSelect>
            ), 'warmth')}
            {cardRow('Hung high', <input type="checkbox" checked={!!l.above} aria-label="Hung high" onChange={() => props.onPlaceLight?.(lightHung(l))} />, 'high')}
            {wins.length > 0 && cardRow('Window', (
                <StSelect variant="text" aria-label="Window" value={l.windowId ?? NO_WINDOW} data-blocking-light-window={l.id}
                    onChange={(e) => props.onLightWindow?.(l, e.currentTarget.value === NO_WINDOW ? null : e.currentTarget.value)}>
                    {!preset && <option value={NO_WINDOW}>no window</option>}
                    {wins.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
                </StSelect>
            ), 'window')}
            <div className="camera-card-sum" data-model-gets="">Model gets: <b>{lightModelWords(l)}</b></div>
        </>;
    };

    return (
        <div ref={boxRef} className="absolute inset-1 flex min-h-0 flex-col gap-1 text-xs outline-none" data-blocking-diagram="" data-full-screen={props.fullScreen ? 'true' : undefined}
            tabIndex={0} onKeyDown={onKeys} onContextMenu={(e) => e.preventDefault()}
            {...(menu || ctx || card || sheet || castOpen ? { 'data-esc-open': 'true' } : {})} {...(selected.size ? { 'data-esc-picked': 'true' } : {})}>
            <div className="flex items-center gap-2 px-1">
                <span className="text-muted-foreground" data-blocking-caption="">
                    {together ? `${together.lineIds.length} shots on one diagram — when ${nameOf(together.lineIds[0])} starts`
                        : sel ? <>When <span style={{ color: sizeColor(sel.framing) }}>{sel.label}</span> starts</> : 'Pick a shot to see where everyone is when it starts.'}
                </span>
                {sel && lineId && props.link && (props.link.linked ? (
                    <Button variant="text" size="sm" className="h-6 px-1 text-[11px]" data-blocking-link="linked"
                        title={`${props.link.label} starts where ${sel.label}'s move ends — one continuous take`}
                        onClick={() => props.onUnlinkNext?.(lineId)}>
                        Linked to {props.link.label} · Unlink
                    </Button>
                ) : (
                    <Button variant="text" size="sm" className="h-6 px-1 text-[11px]" data-blocking-link="off"
                        title={sel.end ? `${props.link.label} will start where this move ends` : 'Give this shot a camera move first (Move: Push in, Dolly…)'}
                        onClick={() => props.onLinkNext?.(lineId)}>
                        Link to next shot ({props.link.label})
                    </Button>
                ))}
                <span className="ml-auto flex items-center gap-1">
                    <Button variant="text" size="sm" className="h-6 px-1 text-[11px]" data-blocking-full=""
                        onClick={() => props.onFullScreen(!props.fullScreen)}>
                        {props.fullScreen ? 'Back' : 'Full screen'}
                    </Button>
                </span>
            </div>
            {/* t_acff128a: line 2 ABOVE the diagram — Sees · Lights + Light · Cast ▸ N · ? — one thin line of plain text
                (owner: "Yes to the info lines moving to the top"). Long lists end in "…" with the whole list in the
                tooltip, so it never wraps on the 15-inch laptop (1536×864 with the AD open). Nothing sits below the diagram:
                the hint lives in the "?", the people to drag sit behind "Cast ▸ N" (the same names, same drag). */}
            {(() => {
                const seesWords = sel ? seesLine(props.cameraSees ?? [...inCone].map((id) => actorsShown.find((a) => a.id === id)?.name ?? props.groupNames?.[id] ?? 'someone')) : '';
                const unplacedWords = sel && (props.unplaced?.length ?? 0) > 0
                    ? ` · Not on the plan yet: ${props.unplaced!.join(', ')}${props.onPlaceCharacter ? ' (drag a name from Cast onto the diagram)' : ''}` : '';
                const lights = plan.lights ?? [];
                const lightName = (l: RoomLight) => `${presetOfLight(l)?.name ?? l.name}${l.above ? ' · high' : ''}`;
                const cast = props.onPlaceCharacter && (props.placeable?.length ?? 0) > 0 ? castFold(props.placeable!) : null;
                const hint = together && !hover
                    ? `Drag any camera to place it · drag the last faint camera to stretch the one move · click one shot alone to go back${selected.size > 1 ? ` · ${selected.size} picked` : ''}`
                    : hintFor(hover, selected.size);
                const dot = <span className="shrink-0" aria-hidden="true">·</span>;
                const name = (c: { id: string; name: string; inScene: boolean }) => (
                    <button key={c.id} type="button" draggable data-place-character={c.id}
                        className={`flex w-full items-center px-3 py-1.5 text-left ${c.inScene ? 'text-zinc-300' : 'text-zinc-500'}`}
                        style={{ cursor: 'grab' }}
                        title={`Drag ${c.name} onto the diagram (click: the middle of the room)`}
                        onDragStart={(e) => startCharacterDrag(e.dataTransfer, c.id)}
                        onClick={() => props.onPlaceCharacter!(c.id)}>
                        {c.name}
                    </button>
                );
                return (
                    <div className="relative flex min-w-0 items-center gap-1 whitespace-nowrap px-1 text-muted-foreground" data-blocking-info="2">
                        {sel && (
                            <span className="min-w-0 shrink truncate" data-blocking-on="" title={seesWords + unplacedWords}>
                                {/* t_8043ebed: who the cone sees NOW (display only, never saved here) — the camera card's exact words */}
                                <span data-blocking-sees="">{seesWords}</span>{unplacedWords}
                            </span>
                        )}
                        {sel && props.onPlaceLight && dot}
                        {/* Blocking v2: the room's lights — plain names (the lit one keeps its small warmth dot); click = pick,
                            right-click = its menu, double-click = its card; "+ Light" opens the same menu (Natural · Lamps). */}
                        {props.onPlaceLight && <>
                            <span className="shrink-0">Lights:</span>
                            <span className="min-w-0 shrink truncate" data-blocking-lights="" title={`Lights: ${lights.length ? lights.map(lightName).join(', ') : 'none'}`}>
                                {lights.length === 0 && 'none'}
                                {lights.map((l, i) => {
                                    const lk = pickKey({ kind: 'light', id: l.id });
                                    const w = windowOf(l);
                                    return (
                                        <React.Fragment key={l.id}>
                                            {i > 0 && ', '}
                                            <button type="button" className={`inline p-0 hover:underline ${l.off ? 'line-through' : 'text-foreground'}`}
                                                style={selected.has(lk) ? { color: PICKED_COLOR } : undefined}
                                                data-blocking-light={l.id} {...(w ? { 'data-blocking-light-window': l.id } : {})}
                                                title={`${presetOfLight(l)?.words ?? l.name}${w ? ` · ${w}` : ''} — click to pick, right-click for more`}
                                                onClick={(e) => { setSelected(selectOnClick(selected, lk, modsOf(e))); boxRef.current?.focus({ preventScroll: true }); }}
                                                onDoubleClick={openCard('light', l.id)}
                                                onContextMenu={openCtx('light', l.id)}>
                                                <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ background: lightColor(l), opacity: l.off ? 0.3 : 1 }} data-warmth-dot={l.warmth ?? 'neutral'} />
                                                {lightName(l)}
                                            </button>
                                        </React.Fragment>
                                    );
                                })}
                            </span>
                            {props.onAddLibraryLight && (
                                <Button variant="text" size="sm" className="h-5 shrink-0 px-1 text-[11px]" data-blocking-add-light="" title="Add a light from the light library"
                                    onClick={(e) => { setMenu(null); setCard(null); setCtx({ ...boxPx(e), kind: 'addLight' }); }}>
                                    + Light
                                </Button>
                            )}
                        </>}
                        {cast && <>
                            {(sel || props.onPlaceLight) && dot}
                            <button type="button" className="shrink-0 hover:underline" data-place-characters="" data-cast-fold={cast.folded.length}
                                aria-expanded={castOpen} title="The people you can drag onto the diagram"
                                onClick={() => setCastOpen(!castOpen)}>
                                Cast {castOpen ? '▾' : '▸'} {props.placeable!.length}
                            </button>
                        </>}
                        <Button variant="text" size="sm" className="ml-auto h-5 shrink-0 px-1 text-[11px]" data-blocking-keys="" aria-pressed={sheet}
                            title={`${hint} — click for every key`} onClick={() => setSheet(!sheet)}>?</Button>
                        {/* the two small pop-ups: Muybridge's menu surface (.st-menu), opened under the line */}
                        {cast && castOpen && (
                            <div className="st-menu absolute left-1 top-full z-30 mt-1 max-h-[50vh] min-w-[12rem] overflow-y-auto text-xs" data-cast-list=""
                                style={MENU_SCROLL} onPointerDown={(e) => e.stopPropagation()}>
                                <Label>Drag a name onto the diagram</Label>
                                {cast.here.map(name)}
                                {cast.folded.length > 0 && <><Line /><Label>Not in this scene</Label></>}
                                {cast.folded.map(name)}
                            </div>
                        )}
                        {sheet && (
                            <div className="st-menu absolute right-1 top-full z-30 mt-1 w-[22rem] max-w-full whitespace-normal text-xs" data-blocking-key-sheet=""
                                onPointerDown={(e) => e.stopPropagation()}>
                                <div className="px-2 pb-1.5 pt-1 text-zinc-300" data-blocking-help="">{hint}</div>
                                <Line />
                                <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 px-2 py-1">
                                    {KEY_SHEET.map(([key, what]) => <React.Fragment key={key}><span className="text-zinc-300">{key}</span><span className="text-zinc-500">{what}</span></React.Fragment>)}
                                </div>
                            </div>
                        )}
                    </div>
                );
            })()}
            {props.startError && <div className="px-1 text-destructive" role="alert">{props.startError}</div>}
            {linkError && <div className="px-1 text-destructive" role="alert">{linkError}</div>}
            {/* t_acff128a: the rest of the shot's words sit ABOVE the diagram too (only when they apply) */}
            {/* STEP 6 item 8: never silent — someone starts somewhere else than the shot before left them */}
            {!together && actorsShown.some((a) => a.jumpFrom) && (
                <div className="px-1" style={{ color: '#f08a3c' }} data-blocking-jump="">
                    {actorsShown.filter((a) => a.jumpFrom).map((a) => `${a.name} jumps from ${nameOf(a.jumpFrom!)}`).join(' · ')}
                </div>
            )}
            {awayShown.length > 0 && <div className="px-1 text-muted-foreground" data-blocking-away="">{awayShown.map(awayWords).join(' · ')}</div>}
            {together && (
                <div className="flex flex-wrap items-center gap-2 px-1" data-blocking-together={together.lineIds.join(',')}>
                    <span className="text-muted-foreground">Blocking together:</span>
                    {together.cameras.map((c) => (
                        <span key={c.lineId} style={{ color: TOGETHER_COLORS[(c.n - 1) % TOGETHER_COLORS.length] }} data-together-shot={c.lineId}>{c.n} {nameOf(c.lineId)}</span>
                    ))}
                    {chainedAll && <span className="text-muted-foreground" data-together-one-move="">· one move</span>}
                    {props.onMoveAcross && (
                        <Button variant="text" size="sm" className="h-6 px-1 text-[11px]" data-move-across="" onClick={moveAcross}>
                            One move across these shots
                        </Button>
                    )}
                    {props.onEndTogether && (
                        <Button variant="text" size="sm" className="ml-auto h-6 px-1 text-[11px]" data-end-together="" onClick={props.onEndTogether}>
                            One shot
                        </Button>
                    )}
                </div>
            )}
            {/* STEP 5: the move in words — its crew word, its path shape (Simple shows it, Advanced changes it), its way, Flip */}
            {sel && lineId && sel.end && sel.path && (() => {
                const m = { start: sel.start, end: sel.end, path: sel.path, term: sel.term, vertical: sel.vertical };
                const dir = moveDirection(m);
                return (
                    <div className="flex items-center gap-1 px-1 text-muted-foreground" data-blocking-move={lineId} data-move-direction={dir ?? ''}>
                        <span>Move: <span className="text-foreground">{sel.term ? moveTermInfo(sel.term).label : 'Moves'}</span> · </span>
                        {(
                            <StSelect variant="text" aria-label="Path shape" value={sel.path} onChange={(e) => pickPath(e.currentTarget.value)}>
                                {PATH_SHAPES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                            </StSelect>
                        )}
                        <span> · the camera {moveWords(m)}</span>
                        {dir && props.onFlipMove && (
                            <Button variant="text" size="sm" className="h-5 px-1 text-[11px]" data-blocking-flip=""
                                title="The same move the other way (the start stays)" onClick={() => props.onFlipMove?.(lineId)}>
                                ⇄ Flip
                            </Button>
                        )}
                    </div>
                );
            })()}
            {/* Job 17b (backlog #7): what the diagram shows — plain words, each one a button (on = plain, off = dimmed and
                struck through). Only HIDES a layer here; no shot, room or picture prompt changes. Same setBlockingLayer as the AD's showInBlocking. */}
            <div className="flex min-w-0 items-center gap-2 whitespace-nowrap text-[11px] text-muted-foreground">
            <div className="flex min-w-0 items-center gap-1 whitespace-nowrap px-1" data-blocking-show="">
                <span className="shrink-0">Show:</span>
                {BLOCKING_LAYERS.map((l, i) => {
                    const on = shown(l);
                    return (
                        <React.Fragment key={l}>
                            {i > 0 && <span aria-hidden="true">·</span>}
                            <button type="button" className={`inline p-0 hover:underline ${on ? 'text-foreground' : 'line-through opacity-50'}`}
                                data-blocking-layer={l} data-on={on ? 'true' : 'false'} aria-pressed={on}
                                title={`${on ? 'Hide' : 'Show'} ${BLOCKING_LAYER_HELP[l]} (only here — the shots don't change)`}
                                onClick={() => setBlockingLayer(l, !on)}>
                                {BLOCKING_LAYER_WORDS[l]}
                            </button>
                        </React.Fragment>
                    );
                })}
            </div>
            {/* blocking-3d: beside the Show: row (never inside it — the row is the six layers only): stand at this shot's
                camera inside the location's 3D set (blocking-3d-actions seeShotInRoom) */}
            <SeeInRoomButton sceneId={coverage.sceneId} shotId={shot?.id ?? null} />
            </div>
            {/* STEP 4: who walks during this shot, in places (never metres) */}
            {(start?.actors ?? []).some((a) => a.end) && (
                <div className="px-1 text-muted-foreground" data-blocking-walks="">
                    {(start?.actors ?? []).filter((a) => a.end).map((a) => `${a.name.replace(/^./, (ch) => ch.toUpperCase())} ${actorWalkWords(coverage, a)}`).join(' · ')}
                </div>
            )}
            {/* cov-walks (Advanced): each walk's shape — the SAME setShotActorMove as the ghost drag and the AD */}
            {lineId && (start?.actors ?? []).some((a) => a.end) && (
                <div className="flex flex-wrap items-center gap-1 px-1" data-blocking-walk-shapes="">
                    {(start?.actors ?? []).filter((a) => a.end).map((a) => (
                        <span key={a.id} className="flex items-center gap-1">
                            <span className="text-muted-foreground">{a.name}:</span>
                            <Select value={a.end!.path ?? 'straight'} onValueChange={(v) => props.onSetActorMove(lineId, a.id, { x: a.end!.x, y: a.end!.y, facingDeg: a.end!.facingDeg, path: v as WalkShape })}>
                                <SelectTrigger size="sm" className="h-5 w-auto px-1 text-[11px]" aria-label="Walk shape" data-walk-shape-picker={a.id}>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {WALK_SHAPES.map((w) => <SelectItem key={w.id} value={w.id}>{w.label}</SelectItem>)}
                                </SelectContent>
                            </Select>
                        </span>
                    ))}
                </div>
            )}

            {/* C16b: the room fills the box (absolute inside a flex-1 box: an SVG with no set height falls back to 150 px) */}
            <div ref={roomBoxRef} className="relative min-h-0 flex-1" data-blocking-room-box="">
            <svg ref={svgRef} viewBox={`${vbV.x} ${vbV.y} ${vbV.w} ${vbV.h}`} data-plan-turn={turn} width="100%" height="100%" className="absolute inset-0 h-full w-full touch-none select-none"
                preserveAspectRatio="xMidYMid meet" role="img" aria-label="Blocking diagram"
                onPointerDownCapture={() => { lastPress.current = null; }}
                onPointerDown={floorDown} onPointerMove={move} onPointerUp={end} onPointerCancel={() => setDrag(null)} onClick={floorClick}
                onDoubleClick={svgDoubleClick}
                onContextMenu={floorCtx} onPointerLeave={() => setHover(null)}
                {...(props.onPlaceCharacter ? { 'data-blocking-drop': '' } : {})}
                onDragOver={(e) => { if (props.onPlaceCharacter && e.dataTransfer.types.includes(CHARACTER_DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
                onDrop={(e) => {
                    const id = e.dataTransfer.getData(CHARACTER_DRAG_TYPE);
                    if (!id || !props.onPlaceCharacter) return;
                    e.preventDefault();
                    const p = toPlan(e);
                    const at = p ? clampToRoom(plan, p) : null;
                    props.onPlaceCharacter(id, at ? { x: f3(at.x), y: f3(at.y) } : undefined);
                }}>
                <g transform={turnTransform(turn)}>
                <g data-north-mark="" style={{ pointerEvents: 'none' }}>
                    <title>North</title>
                    <NorthArrow at={northAt} deg={northDegOf(plan)} r={0.4 * k} turn={turn} />
                </g>
                {/* the room's walls and pieces (read-only here — the Floor plan tab builds the set) */}
                {/* t_0f8c7b74: the slim outside ring (was a 3 m OUTSIDE box) — the sun, moon and sky stand on it */}
                <clipPath id={roomClip}><rect x={r.minX} y={r.minY} width={r.maxX - r.minX} height={r.maxY - r.minY} /></clipPath>
                <g data-outside-band={band} style={{ pointerEvents: 'none' }}>
                    <rect x={r.minX - band} y={r.minY - band} width={r.maxX - r.minX + 2 * band} height={r.maxY - r.minY + 2 * band}
                        fill="none" stroke="currentColor" strokeOpacity={0.2} strokeWidth={0.02 * k} strokeDasharray={`${0.2 * k} ${0.15 * k}`} />
                </g>
                {/* Job 17b: THE room drawing — the same component as the Floor plan tab (walls + side words, doors / windows
                    WITH names, background, pieces), read-only here; the "Show:" row hides pieces / background / labels */}
                <RoomDrawing plan={plan} coverage={coverage} turn={turn} k={k} view={visV} sharpZone={props.sharpZone} groupName={groupName}
                    show={{ pieces: shown('pieces'), background: shown('background'), labels: shown('labels') }}>
                {/* t_fecded87: the slice of each side the lens sees behind the subject (first frame solid, last frame dashed) */}
                {!together && props.backgroundCrop && ([['start', props.backgroundCrop.start], ['end', props.backgroundCrop.end]] as const).map(([f, v]) => v?.crop.sides.map((s) => {
                    const w = plan.walls.find((x) => x.id === s.wallId);
                    if (!w) return null;
                    const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
                    const at = (m: number) => ({ x: w.a.x + ((w.b.x - w.a.x) * m) / len, y: w.a.y + ((w.b.y - w.a.y) * m) / len });
                    const p = at(s.fromM), q = at(s.toM);
                    return (
                        <line key={`bg-${f}-${s.wallId}`} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="#f59e0b" strokeOpacity={f === 'start' ? 0.9 : 0.6}
                            strokeWidth={0.18 * k} strokeLinecap="round" {...(f === 'end' ? { strokeDasharray: `${0.2 * k} ${0.15 * k}` } : {})}
                            data-bg-crop-wall={`${f}:${s.name}`} style={{ pointerEvents: 'none' }}>
                            <title>{`${f === 'start' ? 'First' : 'Last'} frame sees this much of the ${s.name} side`}</title>
                        </line>
                    );
                }))}
                </RoomDrawing>
                {/* §1d: lights are worked here — drag the light to move it, its tip to aim it (placeLight) */}
                {shown('lights') && lightsShown.map((l0) => {
                    const lk = pickKey({ kind: 'light', id: l0.id });
                    const gi = drag?.kind === 'group' ? drag.items.find((x) => x.key === lk) : null;
                    const gd = drag?.kind === 'group' ? groupDelta(drag) : null;
                    const l = drag?.kind === 'light' && drag.id === l0.id ? (lightAfterDrag(l0, 'light', drag.at, plan) ?? l0)
                        : gi && gd ? { ...l0, ...clampLightPoint(plan, l0, { x: l0.x + gd.x, y: l0.y + gd.y }) }
                        : drag?.kind === 'lightAim' && drag.id === l0.id ? { ...l0, aimDeg: bearing(l0, drag.at) } : l0;
                    // Blocking v2 (b): drawn by how it spreads — only a beam has an aim arrow + handle
                    const spread = spreadOfLight(l);
                    const bank = bankShape(plan, l);
                    const tip = along(l, l.aimDeg, (spread === 'outside' ? 1 : 1.2) * k);
                    const can = !!props.onPlaceLight;
                    const picked = selected.has(lk);
                    const flick = !!presetOfLight(l)?.flicker;
                    const warn = outsideLightWarning(plan, l);
                    return (
                        <g key={l.id} data-light={l.id} data-light-spread={spread} color={lightColor(l)} opacity={l.off ? 0.4 : 1} {...(l.off ? { 'data-light-off': 'true' } : {})}
                            {...(picked ? { 'data-picked': 'true' } : {})} {...(flick ? { 'data-light-flicker': 'true' } : {})} {...(warn ? { 'data-light-no-window': 'true' } : {})}
                            onPointerEnter={() => setHover({ kind: 'light', name: l.name })}
                            {...(can ? { onContextMenu: openCtx('light', l.id) } : {})}>
                            {!l.off && windowShafts(plan, l).map((s) => (
                                <polygon key={s.windowId} data-light-shaft={s.windowId} points={s.points.map((q) => `${q.x},${q.y}`).join(' ')}
                                    fill="currentColor" fillOpacity={0.12} stroke="none" style={{ pointerEvents: 'none' }} />
                            ))}
                            {spread === 'around' && <circle clipPath={standsOutside(plan, l) ? undefined : `url(#${roomClip})`} cx={l.x} cy={l.y} r={0.7 * k} fill="currentColor" fillOpacity={0.1} stroke="currentColor" strokeOpacity={0.5}
                                strokeWidth={0.03 * k} strokeDasharray={flick ? `${0.08 * k} ${0.08 * k}` : undefined} style={{ pointerEvents: 'none' }} />}
                            {spread === 'down' && <>
                                <circle clipPath={standsOutside(plan, l) ? undefined : `url(#${roomClip})`} cx={l.x} cy={l.y} r={0.9 * k} fill="currentColor" fillOpacity={0.14} stroke="none" style={{ pointerEvents: 'none' }} />
                                <circle cx={l.x} cy={l.y} r={0.45 * k} fill="currentColor" fillOpacity={0.12} stroke="none" style={{ pointerEvents: 'none' }} />
                            </>}
                            {(spread === 'beam' || spread === 'outside') && <>
                                {spread === 'outside' && [0, 45, 90, 135, 180, 225, 270, 315].map((d) => {
                                    const a = along(l, d, 0.24 * k), b = along(l, d, 0.36 * k);
                                    return <line key={d} data-light-ray="" x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="currentColor" strokeWidth={0.03 * k} style={{ pointerEvents: 'none' }} />;
                                })}
                                {spread === 'beam' && !l.off && !bank && <polygon data-light-cone="" points={[l, along(l, l.aimDeg - 20, 1.6 * k), along(l, l.aimDeg + 20, 1.6 * k)].map((q) => `${q.x},${q.y}`).join(' ')}
                                    fill="currentColor" fillOpacity={0.1} stroke="none" style={{ pointerEvents: 'none' }} />}
                                {/* t_d970551b: a stage bank = ONE light: a short bar of small lamps, ONE wide beam */}
                                {bank && !l.off && <polygon data-light-bank-beam="" points={bank.beam.map((q) => `${q.x},${q.y}`).join(' ')}
                                    fill="currentColor" fillOpacity={0.1} stroke="none" style={{ pointerEvents: 'none' }} />}
                                {bank && <g data-light-bank={l.id} style={{ pointerEvents: 'none' }}>
                                    <line x1={bank.lamps[0].x} y1={bank.lamps[0].y} x2={bank.lamps[bank.lamps.length - 1].x} y2={bank.lamps[bank.lamps.length - 1].y}
                                        stroke="currentColor" strokeOpacity={0.6} strokeWidth={0.05 * k} />
                                    {bank.lamps.map((q, i) => <circle key={i} data-bank-lamp="" cx={q.x} cy={q.y} r={0.08 * k} fill="currentColor" fillOpacity={0.8} />)}
                                </g>}
                                <line x1={l.x} y1={l.y} x2={tip.x} y2={tip.y} stroke="currentColor" strokeOpacity={0.7} strokeWidth={0.04 * k} strokeDasharray={`${0.1 * k} ${0.08 * k}`} style={{ pointerEvents: 'none' }} />
                                <polygon points={arrowHead(tip, l.aimDeg, 0.18 * k)} fill="currentColor" fillOpacity={0.7} style={{ pointerEvents: 'none' }} />
                            </>}
                            {picked && <circle cx={l.x} cy={l.y} r={0.3 * k} fill="none" stroke={PICKED_COLOR} strokeWidth={0.05 * k} style={{ pointerEvents: 'none' }} />}
                            <circle cx={l.x} cy={l.y} r={0.18 * k} fill="currentColor" fillOpacity={0.85} style={{ cursor: can ? 'move' : 'default' }}
                                {...(can ? { 'data-light-drag': l.id, onPointerDown: press(lk, { kind: 'light', id: l.id, at: { x: l.x, y: l.y } }) } : {})}
                                onClick={(e) => e.stopPropagation()}><title>{`${l.name} (${SPREAD_LABEL[spread].toLowerCase()}) — ${spread === 'outside' ? 'drag it round the room to change the side it comes from' : spread === 'beam' ? 'drag to move, drag its tip to aim' : 'drag to move'}, right-click for more${warn ? `. ${warn}` : ''}`}</title></circle>
                            {can && spread === 'beam' && <circle cx={tip.x} cy={tip.y} r={0.14 * k} fill="currentColor" fillOpacity={0.5} style={{ cursor: 'crosshair' }} data-light-aim={l.id}
                                onPointerEnter={() => setHover({ kind: 'aim', name: l.name })}
                                onPointerDown={begin({ kind: 'lightAim', id: l.id, at: tip })} onClick={(e) => e.stopPropagation()} />}
                            {shown('labels') && <text x={l.x} y={l.y - 0.32 * k} transform={up(l.x, l.y - 0.32 * k)} fontSize={0.24 * k} textAnchor="middle" fill="currentColor" fillOpacity={0.8} style={{ pointerEvents: 'none' }}>{l.name}</text>}
                        </g>
                    );
                })}

                {/* C16c: the other legs of a linked sequence — with this shot's own arrow, ONE unbroken path */}
                {linkLegs.map((g) => (
                    <g key={`leg-${g.lineId}`} data-linked-leg={g.lineId} style={{ pointerEvents: 'none' }} color="#f08a3c">
                        <path d={pathD(g)} fill="none" stroke="currentColor" strokeWidth={0.06 * k} strokeOpacity={0.75} />
                        {g.path !== 'turn' && <polygon points={arrowHead(g.end, bearing(g.start, g.end), 0.26 * k)} fill="currentColor" fillOpacity={0.75} />}
                    </g>
                ))}

                {/* cameras of every shot sharing this stretch — the picked one bright, the others dimmed.
                    STEP 6: blocked together = every shot's camera bright, each in its own colour + number */}
                {/* Job 17b: Cameras off hides the OTHER shots' cameras — the picked shot's camera (and every shot blocked together) stays */}
                {cams.slice().reverse().filter((c0) => together || c0.selected || shown('cameras')).map((c0) => {
                    const c = drawn(c0);
                    const live = together ? true : c.selected;
                    const color = camColor(c);
                    // blueprint: the camera body + its words are the warm mark (one shot); blocked together keeps each shot's colour
                    const mark = together ? color : 'var(--fp-mark)';
                    const sizeNow = sizeOfCam(c);
                    const facing = bearing(c.start, c.start.aim);
                    const [apex, left, right] = wedgePoints({ ...c.start, lens: c.lens }, wedgeLen);
                    const dot = along(c.start, facing, AIM_DOT_M * k);
                    const endFacing = c.end ? bearing(c.end, c.end.aim) : 0;
                    const tag = together ? `${c0.n}·${c.label}` : c.label;
                    // the camera's words sit ABOVE it on screen (in a turned view plan-up is screen-right — they covered the body)
                    const tagAt = turn ? { x: c.start.x - 0.42 * k, y: c.start.y } : { x: c.start.x, y: c.start.y - 0.42 * k };
                    return (
                        <g key={together ? c.lineId : c.setupId} data-blocking-camera={c.setupId}
                            data-selected={live ? 'true' : undefined} opacity={live ? 1 : 0.32}
                            data-camera-line={c.lineId} {...(together ? { 'data-together-n': String(c0.n) } : {})}
                            onPointerEnter={() => setHover({ kind: 'camera', name: c.label })}
                            onContextMenu={together ? (e) => { e.preventDefault(); e.stopPropagation(); setSelected(new Set([camPick(c0)])); } : openMenu(c0)}>
                            <polygon points={`${apex.x},${apex.y} ${left.x},${left.y} ${right.x},${right.y}`} fill={color} fillOpacity={live ? (together ? 0.12 : 0.2) : 0.08} stroke={color} strokeOpacity={0.8} strokeWidth={0.03 * k} style={{ pointerEvents: 'none' }} />
                            {c.end && c.path && (
                                <g data-camera-move={c.lineId} data-path={c.path} style={{ pointerEvents: 'none' }}>
                                    <path d={pathD({ start: c.start, end: c.end, path: c.path })} fill="none" stroke={color} strokeWidth={0.07 * k} strokeOpacity={0.95} />
                                    {/* STEP 5: the arrowhead points the way the move goes (pan: around the camera; arc: round the subject) */}
                                    {(() => {
                                        const m = { start: c.start, end: c.end, path: c.path, term: c.term, vertical: c.vertical };
                                        const a = pathArrow(m);
                                        const dir = moveDirection(m);
                                        const updown = (dir === 'up' || dir === 'down') ? dir : null;
                                        return <>
                                            {a && <polygon points={arrowHead(a.tip, a.deg, 0.32 * k)} fill={color} data-move-arrow={c.lineId} />}
                                            {updown && (
                                                <g data-move-updown={updown}>
                                                    <polygon points={arrowHead({ x: c.start.x + 0.55 * k, y: c.start.y + (updown === 'up' ? -0.25 : 0.25) * k }, updown === 'up' ? -90 : 90, 0.24 * k)} fill={color} />
                                                    <line x1={c.start.x + 0.55 * k} y1={c.start.y + (updown === 'up' ? 0.2 : -0.2) * k} x2={c.start.x + 0.55 * k} y2={c.start.y + (updown === 'up' ? -0.25 : 0.25) * k} stroke={color} strokeWidth={0.05 * k} />
                                                </g>
                                            )}
                                        </>;
                                    })()}
                                    {c.path !== 'turn' && <circle cx={c.end.x} cy={c.end.y} r={0.2 * k} fill="none" stroke={color} strokeWidth={0.04 * k} strokeDasharray={`${0.08 * k} ${0.06 * k}`} />}
                                </g>
                            )}
                            {selected.has(camPick(c0)) && <circle cx={c.start.x} cy={c.start.y} r={0.42 * k} fill="none" stroke={PICKED_COLOR} strokeWidth={0.05 * k} style={{ pointerEvents: 'none' }} data-camera-picked={c.setupId} />}
                            <g transform={`translate(${c.start.x} ${c.start.y}) rotate(${facing}) scale(${k})`} style={{ cursor: canDrag(c) ? 'move' : 'default' }}
                                onPointerDown={canDrag(c) ? grab(c0, 'body', c0.start) : (e) => e.stopPropagation()}
                                onClick={(e) => { e.stopPropagation(); if (!canDrag(c) && props.onPickShot) props.onPickShot(c.lineId); }}>
                                <rect x={-0.28} y={-0.18} width={0.4} height={0.36} rx={0.05} fill={mark} stroke="var(--fp-mark-ink)" strokeWidth={live ? 0.05 : 0} />
                                <polygon points="0.12,-0.1 0.3,-0.18 0.3,0.18 0.12,0.1" fill={mark} stroke="var(--fp-mark-ink)" strokeWidth={live ? 0.03 : 0} />
                            </g>
                            <text x={tagAt.x} y={tagAt.y} transform={up(tagAt.x, tagAt.y)} fontSize={0.32 * k} textAnchor="middle" fill={mark} stroke="var(--fp-paper)" strokeWidth={0.07 * k} paintOrder="stroke" style={{ pointerEvents: 'none' }}>{tag}
                                {/* t_d80c22d5: the lens and its real angle beside the label — the cone IS this angle */}
                                {!together && <tspan fillOpacity={0.7} data-camera-lens={c.setupId}>{`  ${lensAngleLabel(c.lens)}${sizeNow ? ` · ${framingLabel(sizeNow)}` : ''}`}</tspan>}</text>
                            {canDrag(c) && (
                                <circle cx={dot.x} cy={dot.y} r={0.12 * k} fill="currentColor" fillOpacity={0.85} style={{ cursor: 'crosshair' }} data-aim-dot={c.setupId}
                                    onPointerDown={grab(c0, 'aim', c0.start)} onClick={(e) => e.stopPropagation()} />
                            )}
                            {canDrag(c) && c.end && c.path !== 'turn' && (
                                <g data-move-end={c.lineId} data-ghost-camera={c.lineId} style={{ cursor: 'move' }}
                                    onPointerDown={c0.end ? grab(c0, 'end', c0.end) : undefined} onClick={(e) => e.stopPropagation()}>
                                    <title>Drag to where the move ends</title>
                                    {/* C16c: the ghost END camera — drag it; that records the move */}
                                    <g transform={`translate(${c.end.x} ${c.end.y}) rotate(${endFacing}) scale(${k})`} opacity={0.5}>
                                        <rect x={-0.28} y={-0.18} width={0.4} height={0.36} rx={0.05} fill="none" stroke={color} strokeWidth={0.05} strokeDasharray="0.08 0.06" />
                                        <polygon points="0.12,-0.1 0.3,-0.18 0.3,0.18 0.12,0.1" fill="none" stroke={color} strokeWidth={0.04} />
                                    </g>
                                    <circle cx={c.end.x} cy={c.end.y} r={0.34 * k} fill="transparent" />
                                </g>
                            )}
                            {canDrag(c) && c.end && (() => {
                                const ed = along(c.end, endFacing, AIM_DOT_M * k);
                                return <circle cx={ed.x} cy={ed.y} r={0.1 * k} fill={color} style={{ cursor: 'crosshair' }} data-move-end-aim={c.lineId}
                                    onPointerDown={c0.end ? grab(c0, 'endAim', c0.end) : undefined} onClick={(e) => e.stopPropagation()} />;
                            })()}
                        </g>
                    );
                })}

                {/* STEP 6 item 8: where the shot before left them — faint, never draggable */}
                {!together && shown('people') && actorsShown.filter((a) => a.was && (Math.hypot(a.was.x - a.start.x, a.was.y - a.start.y) > 0.01)).map((a) => (
                    <g key={`was-${a.id}`} data-actor-was={a.id} opacity={0.28} style={{ pointerEvents: 'none' }}>
                        <circle cx={a.was!.x} cy={a.was!.y} r={0.22 * k} fill="none" stroke="currentColor" strokeWidth={0.04 * k} strokeDasharray={`${0.06 * k} ${0.06 * k}`} />
                        <text x={a.was!.x} y={a.was!.y - 0.34 * k} transform={up(a.was!.x, a.was!.y - 0.34 * k)} fontSize={0.22 * k} textAnchor="middle" fill="currentColor">where {a.name} was</text>
                    </g>
                ))}

                {/* shot-agrees-words: not in the room yet — faded, outside the opening, never draggable (right-click = In the room) */}
                {shown('people') && awayShown.map((o) => {
                    const at = o.outside ?? o.start;
                    return (
                        <g key={`away-${o.id}`} data-actor-away={o.id} opacity={0.4} color={personColourOf(props.coverage, o.id, bible)}
                            {...(lineId && props.onSetActorInRoom ? { onContextMenu: openCtx('away', o.id) } : {})}>
                            <title>{awayWords(o)}</title>
                            {o.end && <path d={walkD(at, o.end, o.end.path ?? 'straight')} fill="none" stroke="currentColor" strokeWidth={0.05 * k} strokeDasharray={`${0.16 * k} ${0.1 * k}`} style={{ pointerEvents: 'none' }} />}
                            <circle cx={at.x} cy={at.y} r={0.24 * k} fill="var(--fp-paper)" stroke="currentColor" strokeWidth={0.05 * k} strokeDasharray={`${0.08 * k} ${0.06 * k}`} />
                            <text x={at.x} y={at.y + 0.58 * k} transform={up(at.x, at.y + 0.58 * k)} fontSize={0.24 * k} textAnchor="middle" fill="currentColor" style={{ pointerEvents: 'none' }}>{o.name}</text>
                        </g>
                    );
                })}

                {/* characters where they are when the shot starts; an arrow to where they walk during it */}
                {shown('people') && actorsShown.map((a) => {
                    const ak = pickKey({ kind: 'actor', id: a.id });
                    const gd = drag?.kind === 'group' && drag.items.some((x) => x.key === ak) ? groupDelta(drag) : null;
                    const dragging = drag?.kind === 'actor' && drag.id === a.id && drag.walk ? drag.at : null;
                    const startAt = drag?.kind === 'actor' && drag.id === a.id && !drag.walk ? drag.at
                        : gd ? clampP({ x: a.start.x + gd.x, y: a.start.y + gd.y }) : a.start;
                    const to = dragging ?? (a.end ? { x: a.end.x, y: a.end.y } : null);
                    const walkShape: WalkShape = a.end?.path ?? 'straight';
                    const facingDeg = drag?.kind === 'facing' && drag.id === a.id ? bearing(a.start, drag.at) : a.start.facingDeg;
                    const facingTip = along(startAt, facingDeg, 0.6 * k);
                    const canTurn = !!actorLine && (actorStartDoor(a) === 'scene' ? !!props.onTurnActor : !!props.onSetActorStart);
                    const inFrame = onIds.has(a.id);
                    const posture = postureLabel(props.coverage, startAt, a.id, lineId ?? undefined);
                    const picked = selected.has(ak);
                    return (
                        <g key={a.id} data-blocking-actor={a.id} data-in-frame={inFrame ? 'true' : undefined} opacity={onIds.size === 0 || inFrame ? 1 : 0.45}
                            {...(a.byHand ? { 'data-start-by-hand': 'true' } : {})} {...(picked ? { 'data-picked': 'true' } : {})}
                            color={personColourOf(props.coverage, a.id, bible)} data-person-colour={personColourOf(props.coverage, a.id, bible)}
                            onPointerEnter={() => setHover({ kind: 'actor', name: a.name })}
                            {...(actorLine ? { onContextMenu: openCtx('actor', a.id) } : {})}>
                            {to && (
                                <g data-actor-move={a.id} data-walk-shape={walkShape} style={{ pointerEvents: 'none' }}>
                                    {/* cov-walks: the walk drawn by its shape (straight / curve / zigzag), arrowhead along its last bit */}
                                    <path d={walkD(startAt, to, walkShape)} fill="none" stroke="currentColor" strokeOpacity={0.8} strokeWidth={0.05 * k} strokeDasharray={`${0.16 * k} ${0.1 * k}`} />
                                    <polygon data-walk-arrow={a.id} points={arrowHead(to, walkArrow(startAt, to, walkShape).deg, 0.26 * k)} fill="currentColor" fillOpacity={0.9} />
                                </g>
                            )}
                            {/* STEP 4: the faint copy at the END spot — drag it to change where they walk to (same function as the AD) */}
                            {to && (
                                <g data-actor-ghost={a.id} opacity={0.5} style={{ cursor: lineId ? 'grab' : 'default' }}
                                    onPointerEnter={() => setHover({ kind: 'end', name: `Where ${a.name} ends` })}
                                    onPointerDown={lineId ? (e) => { begin({ kind: 'actor', id: a.id, at: { x: to.x, y: to.y }, walk: true })(e); lastPress.current = { kind: 'ghost', id: a.id }; } : (e) => e.stopPropagation()}
                                    onClick={(e) => e.stopPropagation()}>
                                    <title>{`Where ${a.name} ends — drag to change, double-click to stay put`}</title>
                                    <circle cx={to.x} cy={to.y} r={0.24 * k} fill="var(--fp-paper)" stroke="currentColor" strokeWidth={0.05 * k} strokeDasharray={`${0.08 * k} ${0.06 * k}`} />
                                    <text x={to.x} y={to.y + 0.58 * k} transform={up(to.x, to.y + 0.58 * k)} fontSize={0.24 * k} textAnchor="middle" fill="currentColor" stroke="var(--fp-paper)" strokeWidth={0.07 * k} paintOrder="stroke" style={{ pointerEvents: 'none' }}>{a.name}</text>
                                </g>
                            )}
                            <line x1={startAt.x} y1={startAt.y} x2={facingTip.x} y2={facingTip.y} stroke="currentColor" strokeWidth={0.06 * k} style={{ pointerEvents: 'none' }} />
                            {/* §1d: drag the facing tip = which way they face when the shot starts */}
                            {canTurn && <circle cx={facingTip.x} cy={facingTip.y} r={0.1 * k} fill="currentColor" fillOpacity={0.85} style={{ cursor: 'crosshair' }} data-actor-facing={a.id}
                                onPointerEnter={() => setHover({ kind: 'aim', name: `${a.name}'s facing` })}
                                onPointerDown={begin({ kind: 'facing', id: a.id, at: facingTip })} onClick={(e) => e.stopPropagation()}><title>{`Drag to turn ${a.name}`}</title></circle>}
                            {picked && <circle cx={startAt.x} cy={startAt.y} r={0.34 * k} fill="none" stroke={PICKED_COLOR} strokeWidth={0.05 * k} style={{ pointerEvents: 'none' }} />}
                            {sel && inCone.has(a.id) && <circle data-in-cone={sel.setupId} cx={startAt.x} cy={startAt.y} r={0.3 * k} fill="none" stroke={camColor(sel)} strokeWidth={0.035 * k} style={{ pointerEvents: 'none' }} />}
                            <circle cx={startAt.x} cy={startAt.y} r={0.24 * k} fill={inFrame ? 'currentColor' : 'var(--fp-paper)'} stroke={a.byHand ? '#f08a3c' : inFrame ? 'var(--fp-mark-ink)' : 'currentColor'} strokeWidth={(inFrame ? 0.06 : 0.07) * k}
                                style={{ cursor: actorLine ? 'grab' : 'default' }} onClick={(e) => e.stopPropagation()}
                                onPointerDown={actorLine ? press(ak, { kind: 'actor', id: a.id, at: { x: a.start.x, y: a.start.y }, walk: false }) : (e) => e.stopPropagation()}>
                                <title>{a.byHand ? `${a.name} starts here by hand — drag to change · right-click: start where the shot before left them`
                                    : a.end ? `${a.name} walks during this shot — drag: where they start · drag the faint copy: where they end`
                                    : `Drag: where ${a.name} starts · Alt+drag: draw their walk during this shot`}</title>
                            </circle>
                            {/* the orange dot: a start set by hand (it wins over continuity) */}
                            {a.byHand && <circle cx={startAt.x + 0.2 * k} cy={startAt.y - 0.2 * k} r={0.07 * k} fill="#f08a3c" style={{ pointerEvents: 'none' }} data-orange-dot={a.id} />}
                            <text x={startAt.x} y={startAt.y + 0.58 * k} transform={up(startAt.x, startAt.y + 0.58 * k)} fontSize={0.28 * k} textAnchor="middle" fill="currentColor" stroke="var(--fp-paper)" strokeWidth={0.07 * k} paintOrder="stroke" fontWeight={600} style={{ pointerEvents: 'none' }}>{a.name}</text>
                            {/* Step 5: lying / sitting, read from the script's line (owner decision 9: a small label, on the plan only) */}
                            {posture && <text data-posture={a.id} x={startAt.x} y={startAt.y + 0.84 * k} transform={up(startAt.x, startAt.y + 0.84 * k)} fontSize={0.2 * k} textAnchor="middle" fill="currentColor" stroke="var(--fp-paper)" strokeWidth={0.06 * k} paintOrder="stroke" style={{ pointerEvents: 'none' }}>{posture}</text>}
                        </g>
                    );
                })}
                {/* Blocking v2: the box being dragged on the empty floor (box-select) */}
                {drag?.kind === 'box' && (
                    <rect x={Math.min(drag.a.x, drag.b.x)} y={Math.min(drag.a.y, drag.b.y)} width={Math.abs(drag.b.x - drag.a.x)} height={Math.abs(drag.b.y - drag.a.y)}
                        fill={PICKED_COLOR} fillOpacity={0.08} stroke={PICKED_COLOR} strokeWidth={0.03 * k} strokeDasharray={`${0.1 * k} ${0.08 * k}`} style={{ pointerEvents: 'none' }} data-box-select="" />
                )}
                </g>
            </svg>
            </div>
            {/* the camera's right-click menu: same settings + same function as the shot list's pull-downs */}
            {/* Blocking v2: the right-click menu (house .st-ctx) — person, light, empty floor, several picked, "+ Light" */}
            {/* previs-2b: a person's right-click on a shot = THE directing box (type an action; the person menu's rows are in it) */}
            {ctx?.kind === 'actor' && lineId && actorsShown.some((a) => a.id === ctx.id) && (() => {
                const a = actorsShown.find((x) => x.id === ctx.id)!;
                const r = boxRef.current?.getBoundingClientRect();
                return <DirectBox sceneId={coverage.sceneId} lineId={lineId} personId={a.id} at={{ x: (r?.left ?? 0) + ctx.x, y: (r?.top ?? 0) + ctx.y }}
                    commands={directCommandsOf(personMenuOf(a))} onCommand={pickMenu} onClose={() => setCtx(null)}
                    // previs-2c-steps: no clock here → the pick is a new step 1 s after their last (the Action row changes step 1)
                    onMovement={(mid) => { try { addPersonStepAtEnd(coverage.sceneId, lineId, a.id, { movementId: mid }); } catch (err) { appToast.error('The step did not save.', err instanceof Error ? err.message : String(err), 'Blocking'); } }} />;
            })()}
            {ctx && !(ctx.kind === 'actor' && lineId) && (() => {
                const items = ctxItems(ctx);
                if (!items) return null;
                // t_5ea0789b: stay inside the WINDOW — open upward near the bottom (anchored at the click), max-height =
                // the room on that side, the menu scrolls inside itself; the page never grows taller.
                const top = Math.max(4, ctx.y);
                const boxTop = boxRef.current?.getBoundingClientRect().top ?? 0;
                const place = placeMenu({ y: boxTop + top, viewH: typeof window !== 'undefined' ? window.innerHeight : 864 });
                return (
                    <div className="absolute z-30" style={{ left: Math.max(4, Math.min(ctx.x, (boxRef.current?.clientWidth ?? 400) - 240)), top, width: 232, ...(place.up ? { transform: 'translateY(-100%)' } : {}) }}
                        data-blocking-ctx={ctx.kind} data-menu-up={place.up ? 'true' : undefined}>
                        <HouseMenu items={items.nodes} title={items.title} onPick={pickMenu} maxHeight={place.maxHeight} />
                    </div>
                );
            })()}
            {/* Blocking v2: a person's / a light's settings card (the CameraCard look), ending with what the model gets */}
            {card && (() => {
                const body = cardBody(card);
                if (!body) return null;
                return (
                    <div className="absolute z-20" style={{ left: Math.max(4, Math.min(card.x, (boxRef.current?.clientWidth ?? 400) - 280)), top: Math.max(4, card.y), width: 272 }}
                        data-blocking-card={`${card.kind}:${card.id}`}>
                        <div className="camera-card camera-card--menu" data-variant="menu" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
                            {body}
                        </div>
                    </div>
                );
            })()}
            {menu && sel && lineId && (
                <div className="absolute z-20" style={{ left: Math.max(4, Math.min(menu.x, (boxRef.current?.clientWidth ?? 400) - 280)), top: Math.max(4, menu.y), width: 272 }}
                    data-blocking-menu={sel.setupId}>
                    {shot ? (
                        <CameraCard shot={shot} moveTerm={sel.term ?? null} onClose={() => setMenu(null)}
                            sees={props.cameraSees ?? null} size={props.cameraSize ?? null}
                            extra={<>
                                {<MoveRows sel={sel} chainChoices={props.chainChoices} onPath={pickPath}
                                    onChain={(from) => { if (from) props.onChain(from, lineId); else if (props.onUnchain) props.onUnchain(lineId); else if (sel.end && sel.path) props.onSetMove(lineId, { start: sel.start, end: sel.end, path: sel.path }); }} />}
                            </>}
                            footer={<>
                                <div className="camera-card-sum" data-camera-see-in-room=""><SeeInRoomButton sceneId={coverage.sceneId} shotId={shot.id} /></div>
                                <div className="camera-card-sum" data-model-gets="">Model gets: <b>{props.modelGets ?? '—'}</b></div>
                                <BackgroundCropStrip views={props.backgroundCrop ?? null} error={props.backgroundCropError ?? null}
                                    {...(props.onMakeBackgroundCrop ? { onMake: (f: CropFrame) => props.onMakeBackgroundCrop!(lineId, f) } : {})} />
                            </>} />
                    ) : (
                        <div className="camera-card camera-card--menu" data-variant="menu" onClick={(e) => e.stopPropagation()}>
                            <div className="camera-card-sum">{sel.label} {sizeLabel(sel.framing)} is not in the shot list yet.</div>
                            <MoveRows sel={sel} chainChoices={props.chainChoices} onPath={pickPath}
                                onChain={(from) => { if (from) props.onChain(from, lineId); }} />
                            <div className="camera-card-sum" data-model-gets="">Model gets: <b>{props.modelGets ?? '—'}</b></div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

/** The menu's own rows: Path shape (Holds still · Straight · Curve · Circle around · Zigzag · Turn in place) and where it starts. */
function MoveRows({ sel, chainChoices, onPath, onChain }: {
    sel: DanceCamera; chainChoices: { lineId: string; label: string }[];
    onPath: (v: string) => void; onChain: (fromLineId: string | null) => void;
}) {
    return (
        <>
            <label className="camera-card-row" data-camera-row="path">
                <span className="camera-card-key">Path</span>
                <StSelect variant="text" aria-label="Path" value={sel.path ?? 'still'} onChange={(e) => onPath(e.currentTarget.value)}>
                    <option value="still">Holds still</option>
                    {PATH_SHAPES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </StSelect>
            </label>
            {sel.end && chainChoices.length > 0 && (
                <label className="camera-card-row" data-camera-row="starts">
                    <span className="camera-card-key">Starts</span>
                    <StSelect variant="text" aria-label="Starts" value={sel.chainFrom ?? ''} onChange={(e) => onChain(e.currentTarget.value || null)}>
                        <option value="">Its own spot</option>
                        {chainChoices.map((c) => <option key={c.lineId} value={c.lineId}>Where {c.label} ends</option>)}
                    </StSelect>
                </label>
            )}
        </>
    );
}
