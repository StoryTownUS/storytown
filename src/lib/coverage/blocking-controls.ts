/* ═══════════════════════════════════════════════════════════════
   Blocking v2 (a) — COVERAGE-PLAN §1e: ONE rule for every object on the Blocking diagram (camera, person, light).
   Pure helpers only (no React, no store): which action a gesture means, selection, box-select, group move,
   arrow-key nudge / R turn maths, the key map, the Esc order, the right-click menu items per object and the hint
   line. BlockingDiagram.tsx calls these and then the SAME page actions the AD calls (onSetActorStart / onMoveActor /
   onSetActorMove / onTurnActor / onMoveCamera / onAimCamera / onSetMove / onPlaceLight / onRemoveLight …).
     drag                 = move it (a person: where they START this shot)
     Alt+drag             = a person's walk (end where released) · a camera move (straight)
     Shift / Ctrl + click = add to / take from the selection (Shift is NOT "move the start" any more)
     drag on empty floor  = box-select
   ═══════════════════════════════════════════════════════════════ */

import type { Point, RoomLight } from './types';
import { ROOM_SHELF } from './room-library';

export type PickKind = 'camera' | 'actor' | 'light';
/** One picked thing on the diagram — by id, never by position in a list. */
export interface Picked { kind: PickKind; id: string }
export const pickKey = (p: Picked): string => `${p.kind}:${p.id}`;
export const parsePickKey = (k: string): Picked | null => {
    const i = k.indexOf(':');
    if (i < 1) return null;
    const kind = k.slice(0, i);
    return kind === 'camera' || kind === 'actor' || kind === 'light' ? { kind, id: k.slice(i + 1) } : null;
};

/** t_8043ebed: the last thing pressed on the diagram ('ghost' = a person's faint END copy). */
export type LastPress = Picked | { kind: 'ghost'; id: string } | null;
export type DoubleClickOpens = 'cameraCard' | 'actorCard' | 'lightCard' | 'stayPut' | null;
/**
 * t_8043ebed: what a double-click opens (Blocking v2 §3: double-click = the settings card). A press on a body
 * captures the pointer on the SVG, so the browser fires click/dblclick at the SVG, never at the camera/person/light:
 * the SVG's own double-click asks this with the last press. Blocked together = no camera card (a camera there is a
 * whole run of shots). PURE.
 */
export function doubleClickOpens(press: LastPress, together: boolean): DoubleClickOpens {
    if (!press) return null;
    if (press.kind === 'camera') return together ? null : 'cameraCard';
    if (press.kind === 'actor') return 'actorCard';
    if (press.kind === 'light') return 'lightCard';
    return 'stayPut';
}

export interface Mods { alt?: boolean; shift?: boolean; ctrl?: boolean; meta?: boolean }

/** What a press-and-drag on an object's BODY means. 'toggle' = Shift/Ctrl+click (selection only, nothing moves). */
export type Gesture = 'toggle' | 'actorStart' | 'actorWalk' | 'cameraMove' | 'cameraDrawMove' | 'lightMove';

export function gestureOf(kind: PickKind, mods: Mods): Gesture {
    if (mods.shift || mods.ctrl || mods.meta) return 'toggle';
    if (kind === 'actor') return mods.alt ? 'actorWalk' : 'actorStart';
    if (kind === 'camera') return mods.alt ? 'cameraDrawMove' : 'cameraMove';
    return 'lightMove';
}

/** Click on an object: plain = only it; Shift/Ctrl = toggle it in the selection. */
export function selectOnClick(sel: ReadonlySet<string>, key: string, mods: Mods): Set<string> {
    if (mods.shift || mods.ctrl || mods.meta) {
        const next = new Set(sel);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
    }
    return new Set([key]);
}

/** Pressing an object to drag it: keeps the selection when it is already picked (the group moves together). */
export function selectOnPress(sel: ReadonlySet<string>, key: string): Set<string> {
    return sel.has(key) ? new Set(sel) : new Set([key]);
}

/** Box-select: everything whose spot is inside the box. A box smaller than 10 cm is a click (clears unless additive). */
export function boxSelect(items: readonly { key: string; at: Point }[], a: Point, b: Point, prev: ReadonlySet<string>, additive: boolean): Set<string> {
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    const out = new Set<string>(additive ? prev : []);
    if (x1 - x0 < 0.1 && y1 - y0 < 0.1) return out;
    for (const it of items) if (it.at.x >= x0 && it.at.x <= x1 && it.at.y >= y0 && it.at.y <= y1) out.add(it.key);
    return out;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Group move: every picked spot moved by the same delta, each kept inside the room (clamp). */
export function groupMove(items: readonly { key: string; at: Point }[], delta: Point, clamp: (p: Point) => Point): { key: string; to: Point }[] {
    return items.map((it) => {
        const c = clamp({ x: it.at.x + delta.x, y: it.at.y + delta.y });
        return { key: it.key, to: { x: r3(c.x), y: r3(c.y) } };
    });
}

export const NUDGE_M = 0.1;
export const NUDGE_BIG_M = 0.5;
export const TURN_DEG = 15;

/** Arrow keys → a delta in metres on the plan (+y = down the screen = South). Shift = 50 cm. */
export function nudgeOf(key: string, shift: boolean): Point | null {
    const s = shift ? NUDGE_BIG_M : NUDGE_M;
    switch (key) {
        case 'ArrowLeft': return { x: -s, y: 0 };
        case 'ArrowRight': return { x: s, y: 0 };
        case 'ArrowUp': return { x: 0, y: -s };
        case 'ArrowDown': return { x: 0, y: s };
        default: return null;
    }
}

export const wrap360 = (deg: number): number => r3(((deg % 360) + 360) % 360);

/** R = +15° (clockwise on the plan), Shift+R = −15°. */
export const turnBy = (deg: number, shift: boolean): number => wrap360(deg + (shift ? -TURN_DEG : TURN_DEG));

/** A camera's aim point turned around the camera by `deg` (the same distance away). */
export function turnAim(cam: Point, aim: Point, deg: number): Point {
    const a = deg * Math.PI / 180, dx = aim.x - cam.x, dy = aim.y - cam.y;
    return { x: r3(cam.x + dx * Math.cos(a) - dy * Math.sin(a)), y: r3(cam.y + dx * Math.sin(a) + dy * Math.cos(a)) };
}

/** Which way `from` faces to look at `to` (plan degrees). */
export const facingToward = (from: Point, to: Point): number => wrap360(Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI);

/** The keyboard on the diagram → one command. null = not ours (typing in a box, Ctrl+Z = the app undo, …). */
export type KeyCommand =
    | { kind: 'nudge'; delta: Point }
    | { kind: 'turn'; deg: number }
    | { kind: 'delete' } | { kind: 'duplicate' } | { kind: 'selectAll' } | { kind: 'escape' } | { kind: 'sheet' };

export function keyCommand(e: { key: string; shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }, typing: boolean): KeyCommand | null {
    if (typing) return null;
    const ctrl = !!(e.ctrlKey || e.metaKey);
    if (e.key === 'Escape') return { kind: 'escape' };
    if (e.key === '?') return { kind: 'sheet' };
    if (ctrl) {
        const k = e.key.toLowerCase();
        if (k === 'a') return { kind: 'selectAll' };
        if (k === 'd') return { kind: 'duplicate' };
        return null;   // Ctrl+Z / Ctrl+Shift+Z go to the app undo
    }
    const n = nudgeOf(e.key, !!e.shiftKey);
    if (n) return { kind: 'nudge', delta: n };
    if (e.key === 'r' || e.key === 'R') return { kind: 'turn', deg: e.shiftKey || e.key === 'R' ? -TURN_DEG : TURN_DEG };
    if (e.key === 'Delete' || e.key === 'Backspace') return { kind: 'delete' };
    return null;
}

/** Esc order: a menu first, then a settings card, then the key sheet, then the selection. Esc NEVER deletes. */
export type EscStep = 'closeMenu' | 'closeCard' | 'closeSheet' | 'clearSelection' | 'none';
export function escapeStep(s: { menu: boolean; card: boolean; sheet: boolean; selected: number }): EscStep {
    if (s.menu) return 'closeMenu';
    if (s.card) return 'closeCard';
    if (s.sheet) return 'closeSheet';
    if (s.selected > 0) return 'clearSelection';
    return 'none';
}

/** A light's copy (Ctrl+D / Duplicate): a free id `<id>-copy` (-2, -3 …), 40 cm down-right, kept in the room. */
export function duplicateLight(l: RoomLight, takenIds: Iterable<string>, clamp: (p: Point) => Point): RoomLight {
    const taken = new Set(takenIds);
    let id = `${l.id}-copy`;
    for (let n = 2; taken.has(id); n++) id = `${l.id}-copy-${n}`;
    const at = clamp({ x: l.x + 0.4, y: l.y + 0.4 });
    return { ...l, id, x: r3(at.x), y: r3(at.y) };
}

/** The warmth dot in the Lights row. */
export const WARMTH_COLORS = { warm: '#fbbf24', neutral: '#f1f5f9', cool: '#7dd3fc' } as const;
export const warmthColor = (w: RoomLight['warmth']): string => WARMTH_COLORS[w ?? 'neutral'];

/* H-RUN-30 (live 2026-11-10): a "red neon sign" was drawn white (#f1f5f9) — the plan drew warmth only. A light is drawn
   in ITS colour: a colour its name says ("red neon sign"), else its kind's shelf colour (neon = red, streetlight =
   sodium orange), else its warmth. */
const NAMED_COLORS: ReadonlyArray<[RegExp, string]> = [
    [/\b(red|crimson|scarlet)\b/, '#ef4444'], [/\b(pink|magenta)\b/, '#ec4899'], [/\b(purple|violet)\b/, '#a855f7'],
    [/\b(blue)\b/, '#3b82f6'], [/\b(green)\b/, '#22c55e'], [/\b(yellow)\b/, '#facc15'],
    [/\b(orange|amber|sodium)\b/, '#f97316'],
];
export function lightColor(l: Pick<RoomLight, 'name' | 'kind' | 'warmth'>): string {
    const named = (s: string) => NAMED_COLORS.find(([re]) => re.test(s.toLowerCase()))?.[1];
    const shelf = l.kind ? (ROOM_SHELF.lights as Record<string, { colour: string }>)[l.kind]?.colour : undefined;
    return named(l.name ?? '') ?? (shelf ? named(shelf) : undefined) ?? warmthColor(l.warmth);
}

/** The selection outline. */
export const PICKED_COLOR = '#f97316';

/* ─── the right-click menu: items per object (house .st-ctx look; ▸ = a submenu) ─── */

export interface MenuNode {
    /** What the diagram does when it is picked ('' = a heading-like row with a submenu only). */
    id: string;
    label: string;
    /** Small right-hand words (the key / gesture that does the same). */
    hint?: string;
    checked?: boolean;
    danger?: boolean;
    disabled?: boolean;
    /** A ▸ submenu. */
    children?: MenuNode[];
    /** A thin line above this row. */
    sep?: boolean;
}

export interface PersonMenuInput {
    name: string;
    inFrame: boolean;
    /** The setup the shot is on exists (In this shot / Take out work). */
    canFrame: boolean;
    walks: boolean;
    walkShape?: string;
    walkShapes: readonly { id: string; label: string }[];
    others: readonly { id: string; name: string }[];
    hasCamera: boolean;
    /** The shot before's name when they start somewhere by hand (\"Start where 1P left them\"); null = hidden. */
    resetTo: string | null;
    advanced: boolean;
    /** shot-agrees-words: are they in the room when this shot starts? Missing = no row (no shot picked). */
    inRoom?: boolean;
}

/** Someone who is NOT in the room in this shot: the only things to do with them. */
export const awayMenu = (): MenuNode[] => [{ id: 'room:in', label: 'In the room' }, { id: 'room:script', label: 'As the script says' }];

export function personMenu(p: PersonMenuInput): MenuNode[] {
    const faces: MenuNode[] = [
        ...(p.hasCamera ? [{ id: 'face:camera', label: 'the camera' }, { id: 'face:away', label: 'away from the camera' }] : []),
        ...p.others.map((o) => ({ id: `face:${o.id}`, label: o.name })),
    ];
    const out: MenuNode[] = [
        { id: 'inFrame', label: 'In this shot', checked: p.inFrame, disabled: !p.canFrame, hint: p.inFrame ? 'On' : 'Off' },
        { id: '', label: 'Faces', children: faces, disabled: faces.length === 0 },
        { id: 'walk', label: p.walks ? 'Change the walk…' : 'Walks during this shot…', hint: 'Alt+drag', sep: true },
    ];
    if (p.walks && p.advanced) out.push({ id: '', label: 'Walk shape', children: p.walkShapes.map((w) => ({ id: `walkShape:${w.id}`, label: w.label, checked: (p.walkShape ?? 'straight') === w.id })) });
    if (p.walks) out.push({ id: 'stay', label: 'Stays put', hint: 'double-click the end' });
    if (p.resetTo) out.push({ id: 'resetStart', label: `Start where ${p.resetTo} left them`, hint: 'continuity' });
    if (p.inRoom) out.push({ id: 'room:out', label: 'Not in the room in this shot' });
    out.push({ id: 'card', label: 'Settings…', hint: 'double-click', sep: true });
    out.push({ id: 'takeOut', label: 'Take out of this shot', hint: 'Del', danger: true, disabled: !p.canFrame || !p.inFrame });
    return out;
}

export interface LibraryShelf { id: string; label: string; items: readonly { id: string; name: string; why?: string | null }[] }

const shelfNodes = (prefix: string, shelves: readonly LibraryShelf[]): MenuNode[] =>
    shelves.map((s) => ({ id: '', label: s.label, children: s.items.map((it) => ({ id: `${prefix}:${it.id}`, label: it.why ? `${it.name} — needs a window` : it.name, disabled: !!it.why })) }));

export interface LightMenuInput {
    name: string;
    off: boolean;
    warmth: RoomLight['warmth'];
    above: boolean;
    shelves: readonly LibraryShelf[];
    /** Windows it may come through (natural lights indoors); empty = no window row. */
    windows: readonly { id: string; label: string }[];
    windowId?: string | null;
    canRemove: boolean;
}

export function lightMenu(l: LightMenuInput): MenuNode[] {
    const out: MenuNode[] = [
        { id: 'lightOn', label: 'On', checked: !l.off, hint: 'on / off' },
        { id: '', label: 'Warmth', children: (['warm', 'neutral', 'cool'] as const).map((w) => ({ id: `warmth:${w}`, label: w[0].toUpperCase() + w.slice(1), checked: (l.warmth ?? 'neutral') === w })) },
        { id: 'high', label: 'Hung high', checked: l.above, hint: 'from above' },
    ];
    if (l.windows.length) out.push({ id: '', label: 'Through window', children: l.windows.map((w) => ({ id: `window:${w.id}`, label: w.label, checked: l.windowId === w.id })) });
    out.push({ id: '', label: 'Swap for', children: shelfNodes('swap', l.shelves) });
    out.push({ id: 'card', label: 'Settings…', hint: 'double-click', sep: true });
    out.push({ id: 'duplicate', label: 'Duplicate', hint: 'Ctrl+D' });
    out.push({ id: 'remove', label: 'Remove light', hint: 'Del', danger: true, disabled: !l.canRemove });
    return out;
}

export interface FloorMenuInput { shelves: readonly LibraryShelf[]; cast: readonly { id: string; name: string }[]; canLight: boolean; canPlace: boolean }

export function floorMenu(f: FloorMenuInput): MenuNode[] {
    return [
        { id: '', label: 'Add a light here', children: shelfNodes('addLight', f.shelves), disabled: !f.canLight },
        { id: '', label: 'Place a character here', children: f.cast.map((c) => ({ id: `place:${c.id}`, label: c.name })), disabled: !f.canPlace || f.cast.length === 0 },
        { id: 'selectAll', label: 'Select everything', hint: 'Ctrl+A', sep: true },
    ];
}

/** The \"+ Light\" button's menu (the same Natural / Lamps lists, placed where the library puts it). */
export const addLightMenu = (shelves: readonly LibraryShelf[]): MenuNode[] => shelfNodes('addLight', shelves);

/* t_5ea0789b — the menu's open state is a PATH of row keys ("a:0/b:1"), so a list inside a list keeps its parent
   open. A row is open when the path IS it or runs through it. */
export function isMenuRowOpen(open: string | null, key: string): boolean {
    return open !== null && (open === key || open.startsWith(key + '/'));
}
/** Click a ▸ row: closed → its own path (a sibling's branch is replaced); open → back to its parent (only its branch closes). */
export function menuOpenAfter(open: string | null, key: string): string | null {
    if (!isMenuRowOpen(open, key)) return key;
    const cut = key.lastIndexOf('/');
    return cut < 0 ? null : key.slice(0, cut);
}
/** Keep a menu opened at window-y `y` inside a `viewH`-tall window: down when `want` px fit below (or below is the
 *  bigger side), else up; maxHeight = the room on that side (the menu scrolls inside itself, the page never grows). */
export function placeMenu(p: { y: number; viewH: number; want?: number; margin?: number }): { up: boolean; maxHeight: number } {
    const m = p.margin ?? 8, want = p.want ?? 320;
    const below = Math.max(0, p.viewH - p.y - m), above = Math.max(0, p.y - m);
    const up = below < want && above > below;
    return { up, maxHeight: Math.round(up ? above : below) };
}

export function groupMenu(g: { count: number; people: number; lights: number; hasCamera: boolean }): MenuNode[] {
    const out: MenuNode[] = [];
    if (g.people > 0) out.push({ id: '', label: 'Face', children: [...(g.hasCamera ? [{ id: 'face:camera', label: 'the camera' }] : []), ...(g.people > 1 ? [{ id: 'face:each', label: 'each other' }] : [])] });
    if (g.people > 0) out.push({ id: 'takeOut', label: 'Take out of this shot', hint: 'Del', danger: true });
    if (g.lights > 0) out.push({ id: 'remove', label: g.lights > 1 ? `Remove ${g.lights} lights` : 'Remove the light', hint: 'Del', danger: true });
    return out;
}

/** Every leaf id in a menu (tests + the AD doc). */
export const menuIds = (nodes: readonly MenuNode[]): string[] => nodes.flatMap((n) => [...(n.id ? [n.id] : []), ...menuIds(n.children ?? [])]);

/* ─── the one hint line under the diagram ─── */

export type Hover = { kind: PickKind | 'end' | 'aim' | 'floor'; name?: string } | null;

export function hintFor(h: Hover, picked: number): string {
    const tail = picked > 1 ? ` · ${picked} picked` : '';
    if (!h || h.kind === 'floor') return `Drag anything to move it · Alt+drag draws a walk or a camera move · drag the floor to pick several · right-click anything · ? all keys${tail}`;
    const n = h.name ?? '';
    switch (h.kind) {
        case 'actor': return `${n} — drag: where they start · Alt+drag: draw a walk · Shift+click: pick several · right-click: more${tail}`;
        case 'camera': return `${n} — drag: move · its dot aims · Alt+drag: draw a camera move · right-click: settings${tail}`;
        case 'light': return `${n} — drag: move · its dot aims · right-click: on/off, warmth, swap${tail}`;
        case 'end': return `${n} — drag to change where it ends · double-click: stays put${tail}`;
        case 'aim': return `${n} — drag to turn${tail}`;
    }
}

/** The \"?\" key sheet. */
export const KEY_SHEET: readonly [string, string][] = [
    ['drag', 'move it (a person: where they start)'],
    ['Alt+drag', 'a person: draw their walk · a camera: draw a move'],
    ['click · Shift/Ctrl+click', 'pick · add to / take from the picked'],
    ['drag the floor', 'pick everything in the box'],
    ['arrows', 'nudge 10 cm (Shift: 50 cm)'],
    ['R · Shift+R', 'turn 15° one way / the other'],
    ['Delete', 'take a person out of this shot · remove a light'],
    ['Ctrl+D', 'duplicate a light'],
    ['Ctrl+A', 'pick everything'],
    ['Esc', 'close the menu / card, then let go of the picked (never deletes)'],
    ['Ctrl+Z', 'undo'],
    ['double-click', 'its settings card'],
];
