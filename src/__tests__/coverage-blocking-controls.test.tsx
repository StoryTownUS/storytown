/* Blocking v2 (a) — COVERAGE-PLAN §1e: one gesture rule, selection, keys, Esc order, right-click menus per object. */
import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
    gestureOf, selectOnClick, selectOnPress, boxSelect, groupMove, nudgeOf, turnBy, turnAim, facingToward, keyCommand,
    escapeStep, duplicateLight, warmthColor, personMenu, lightMenu, floorMenu, groupMenu, addLightMenu, menuIds, hintFor,
    pickKey, parsePickKey,
} from '@/lib/coverage/blocking-controls';
import { HouseMenu } from '@/components/coverage/HouseMenu';
import type { RoomLight } from '@/lib/coverage';

const clamp = (p: { x: number; y: number }) => ({ x: Math.max(0, Math.min(5, p.x)), y: Math.max(0, Math.min(4, p.y)) });

describe('one gesture rule', () => {
    it('drag a person = where they START; Alt+drag = their walk; Shift is selection', () => {
        expect(gestureOf('actor', {})).toBe('actorStart');
        expect(gestureOf('actor', { alt: true })).toBe('actorWalk');
        expect(gestureOf('actor', { shift: true })).toBe('toggle');
        expect(gestureOf('actor', { ctrl: true })).toBe('toggle');
    });
    it('drag a camera = move it; Alt+drag = draw a camera move; a light = move', () => {
        expect(gestureOf('camera', {})).toBe('cameraMove');
        expect(gestureOf('camera', { alt: true })).toBe('cameraDrawMove');
        expect(gestureOf('light', {})).toBe('lightMove');
        expect(gestureOf('light', { alt: true })).toBe('lightMove');
        expect(gestureOf('light', { shift: true })).toBe('toggle');
    });
});

describe('selection', () => {
    it('click = only it; Shift/Ctrl+click toggles', () => {
        const s = new Set(['actor:a']);
        expect([...selectOnClick(s, 'light:l', {})]).toEqual(['light:l']);
        expect([...selectOnClick(s, 'light:l', { shift: true })].sort()).toEqual(['actor:a', 'light:l']);
        expect([...selectOnClick(s, 'actor:a', { ctrl: true })]).toEqual([]);
    });
    it('pressing a picked thing keeps the group; an unpicked one picks only it', () => {
        const s = new Set(['actor:a', 'actor:b']);
        expect(selectOnPress(s, 'actor:a').size).toBe(2);
        expect([...selectOnPress(s, 'light:x')]).toEqual(['light:x']);
    });
    it('box-select picks what is inside; a tiny box is a click', () => {
        const items = [{ key: 'actor:a', at: { x: 1, y: 1 } }, { key: 'light:l', at: { x: 3, y: 3 } }];
        expect([...boxSelect(items, { x: 0, y: 0 }, { x: 2, y: 2 }, new Set(), false)]).toEqual(['actor:a']);
        expect([...boxSelect(items, { x: 0, y: 0 }, { x: 0.05, y: 0.05 }, new Set(['x:y']), false)]).toEqual([]);
        expect([...boxSelect(items, { x: 2.5, y: 2.5 }, { x: 4, y: 4 }, new Set(['actor:a']), true)].sort()).toEqual(['actor:a', 'light:l']);
    });
    it('keys are ids, never positions', () => {
        expect(pickKey({ kind: 'camera', id: 'su:1' })).toBe('camera:su:1');
        expect(parsePickKey('camera:su:1')).toEqual({ kind: 'camera', id: 'su:1' });
        expect(parsePickKey('nope')).toBeNull();
    });
});

describe('group move + nudge + turn maths', () => {
    it('moves every picked spot by the same delta, each clamped to the room', () => {
        const out = groupMove([{ key: 'a', at: { x: 1, y: 1 } }, { key: 'b', at: { x: 4.8, y: 2 } }], { x: 0.5, y: 0.25 }, clamp);
        expect(out).toEqual([{ key: 'a', to: { x: 1.5, y: 1.25 } }, { key: 'b', to: { x: 5, y: 2.25 } }]);
    });
    it('arrows 10 cm, Shift 50 cm', () => {
        expect(nudgeOf('ArrowLeft', false)).toEqual({ x: -0.1, y: 0 });
        expect(nudgeOf('ArrowDown', true)).toEqual({ x: 0, y: 0.5 });
        expect(nudgeOf('x', false)).toBeNull();
    });
    it('R turns +15°, Shift+R −15°, wrapping round', () => {
        expect(turnBy(350, false)).toBe(5);
        expect(turnBy(10, true)).toBe(355);
        expect(turnAim({ x: 0, y: 0 }, { x: 2, y: 0 }, 90)).toEqual({ x: 0, y: 2 });
        expect(facingToward({ x: 0, y: 0 }, { x: 0, y: -1 })).toBe(270);
    });
});

describe('keys', () => {
    it('maps the keys; never while typing; Ctrl+Z goes to the app undo', () => {
        expect(keyCommand({ key: 'ArrowUp', shiftKey: true }, false)).toEqual({ kind: 'nudge', delta: { x: 0, y: -0.5 } });
        expect(keyCommand({ key: 'r' }, false)).toEqual({ kind: 'turn', deg: 15 });
        expect(keyCommand({ key: 'R', shiftKey: true }, false)).toEqual({ kind: 'turn', deg: -15 });
        expect(keyCommand({ key: 'Delete' }, false)).toEqual({ kind: 'delete' });
        expect(keyCommand({ key: 'd', ctrlKey: true }, false)).toEqual({ kind: 'duplicate' });
        expect(keyCommand({ key: 'a', metaKey: true }, false)).toEqual({ kind: 'selectAll' });
        expect(keyCommand({ key: '?' }, false)).toEqual({ kind: 'sheet' });
        expect(keyCommand({ key: 'z', ctrlKey: true }, false)).toBeNull();
        expect(keyCommand({ key: 'Delete' }, true)).toBeNull();
    });
    it('Esc: menu first, then the card, then the sheet, then the selection — never deletes', () => {
        expect(escapeStep({ menu: true, card: true, sheet: true, selected: 2 })).toBe('closeMenu');
        expect(escapeStep({ menu: false, card: true, sheet: true, selected: 2 })).toBe('closeCard');
        expect(escapeStep({ menu: false, card: false, sheet: true, selected: 2 })).toBe('closeSheet');
        expect(escapeStep({ menu: false, card: false, sheet: false, selected: 2 })).toBe('clearSelection');
        expect(escapeStep({ menu: false, card: false, sheet: false, selected: 0 })).toBe('none');
    });
});

describe('lights', () => {
    const l: RoomLight = { id: 'light-table-lamp', name: 'table lamp', x: 4.9, y: 1, aimDeg: 90, warmth: 'warm' };
    it('duplicate = a free id, 40 cm away, kept in the room', () => {
        const d = duplicateLight(l, ['light-table-lamp', 'light-table-lamp-copy'], clamp);
        expect(d).toMatchObject({ id: 'light-table-lamp-copy-2', x: 5, y: 1.4, name: 'table lamp', warmth: 'warm' });
    });
    it('warmth dot colours', () => {
        expect(warmthColor('warm')).toBe('#fbbf24');
        expect(warmthColor(undefined)).toBe('#f1f5f9');
        expect(warmthColor('cool')).toBe('#7dd3fc');
    });
});

const shelves = [{ id: 'natural', label: 'Natural', items: [{ id: 'noon-sun', name: 'hard noon sun', why: 'needs a window' }] }, { id: 'lamp', label: 'Lamps', items: [{ id: 'table-lamp', name: 'table lamp' }] }];

describe('right-click menus per object', () => {
    it('person: in shot · faces ▸ · walk · walk shape (Advanced) · stays put · start where … · settings · take out', () => {
        const base = { name: 'Elena', inFrame: true, canFrame: true, walks: true, walkShape: 'curve', walkShapes: [{ id: 'straight', label: 'Straight' }, { id: 'curve', label: 'Curve' }], others: [{ id: 'a2', name: 'Father Ramos' }], hasCamera: true, resetTo: '1P', advanced: true };
        expect(menuIds(personMenu(base))).toEqual(['inFrame', 'face:camera', 'face:away', 'face:a2', 'walk', 'walkShape:straight', 'walkShape:curve', 'stay', 'resetStart', 'card', 'takeOut']);
        // Simple hides the walk shape; no walk = no "Stays put"
        expect(menuIds(personMenu({ ...base, advanced: false, walks: false, resetTo: null }))).toEqual(['inFrame', 'face:camera', 'face:away', 'face:a2', 'walk', 'card', 'takeOut']);
        const html = renderToStaticMarkup(<HouseMenu items={personMenu(base)} title="Elena" onPick={() => {}} openAll />);
        expect(html).toContain('st-menu');   // t_acff128a: Muybridge's menu;
        expect(html).toContain('Start where 1P left them');
        expect(html).toContain('Father Ramos');
        expect(html).toContain('Take out of this shot');
        // Axon add-on: the menu is wide enough on a 15" laptop — labels never wrap ("Stays put", "Take out of this shot")
        expect(html).toContain('min-w-[15rem]');
        expect(html).toMatch(/class="flex-1 whitespace-nowrap">Take out of this shot</);
    });
    it('light: on · warmth ▸ · high · window ▸ · swap ▸ · settings · duplicate · remove', () => {
        const items = lightMenu({ name: 'table lamp', off: true, warmth: 'warm', above: false, shelves, windows: [{ id: 'w1', label: 'through the tall window · East' }], windowId: 'w1', canRemove: true });
        expect(menuIds(items)).toEqual(['lightOn', 'warmth:warm', 'warmth:neutral', 'warmth:cool', 'high', 'window:w1', 'swap:noon-sun', 'swap:table-lamp', 'card', 'duplicate', 'remove']);
        expect(items[0].checked).toBe(false);
        const html = renderToStaticMarkup(<HouseMenu items={items} title="table lamp" onPick={() => {}} openAll />);
        expect(html).toContain('hard noon sun — needs a window');
        expect(html).toContain('Remove light');
    });
    it('floor: add a light here ▸ · place a character here ▸ · select everything; "+ Light" = the same lists', () => {
        expect(menuIds(floorMenu({ shelves, cast: [{ id: 'c1', name: 'Inés' }], canLight: true, canPlace: true }))).toEqual(['addLight:noon-sun', 'addLight:table-lamp', 'place:c1', 'selectAll']);
        expect(menuIds(addLightMenu(shelves))).toEqual(['addLight:noon-sun', 'addLight:table-lamp']);
    });
    it('several picked: face ▸ the camera / each other · take out', () => {
        expect(menuIds(groupMenu({ count: 2, people: 2, lights: 0, hasCamera: true }))).toEqual(['face:camera', 'face:each', 'takeOut']);
        expect(menuIds(groupMenu({ count: 3, people: 1, lights: 2, hasCamera: false }))).toEqual(['takeOut', 'remove']);
    });
    it('the hint line follows the mouse', () => {
        expect(hintFor({ kind: 'actor', name: 'Elena' }, 0)).toContain('Alt+drag: draw a walk');
        expect(hintFor({ kind: 'camera', name: '1A' }, 2)).toContain('2 picked');
        expect(hintFor(null, 0)).toContain('right-click anything');
    });
});

describe('Esc: the diagram goes first, then the page', () => {
    it('an open menu/card anywhere, or a pick with the focus in the diagram, keeps Esc in the diagram', async () => {
        const { blockingOwnsEscape } = await import('@/components/coverage/coverage-escape');
        const doc = (open: boolean) => ({ querySelector: (s: string) => (open && s.includes('data-esc-open') ? ({} as Element) : null) });
        const inside = (picked: boolean) => ({ closest: (s: string) => (picked && s.includes('data-esc-picked') ? ({} as Element) : null) }) as unknown as EventTarget;
        expect(blockingOwnsEscape(null, doc(true))).toBe(true);
        expect(blockingOwnsEscape(inside(true), doc(false))).toBe(true);
        expect(blockingOwnsEscape(inside(false), doc(false))).toBe(false);
        expect(blockingOwnsEscape(null, doc(false))).toBe(false);
    });
});
