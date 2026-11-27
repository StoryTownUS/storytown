// @vitest-environment jsdom
/* t_5ea0789b — the Blocking right-click menu: a list inside a list stays open (the open state is a PATH, not one
   key), and the menu never stretches the page (opens upward near the bottom, max-height = room left, scrolls inside). */
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { HouseMenu } from '@/components/coverage/HouseMenu';
import { floorMenu, lightMenu, addLightMenu, menuOpenAfter, isMenuRowOpen, placeMenu } from '@/lib/coverage/blocking-controls';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const shelves = [
    { id: 'natural', label: 'Natural', items: [{ id: 'noon-sun', name: 'hard noon sun' }, { id: 'window-day', name: 'soft day window' }] },
    { id: 'lamp', label: 'Lamps', items: [{ id: 'table-lamp', name: 'table lamp' }] },
];

let root: Root | null = null;
afterEach(() => { act(() => { root?.unmount(); }); root = null; document.body.innerHTML = ''; });

const mount = (el: React.ReactElement) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => { root!.render(el); });
    return host;
};
const row = (host: HTMLElement, label: string) => {
    const r = [...host.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((x) => x.textContent?.includes(label));
    if (!r) throw new Error(`no row "${label}" in: ${[...host.querySelectorAll('[role="menuitem"]')].map((x) => x.textContent).join(' | ')}`);
    return r;
};
const click = (el: HTMLElement) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });

describe('HouseMenu — lists inside lists stay open', () => {
    it('floor: "Add a light here" → "Lamps" → "table lamp" picks addLight:table-lamp', () => {
        const picks: string[] = [];
        const host = mount(<HouseMenu items={floorMenu({ shelves, cast: [], canLight: true, canPlace: false })} onPick={(id) => picks.push(id)} />);
        click(row(host, 'Add a light here'));
        click(row(host, 'Lamps'));
        expect(row(host, 'Add a light here').dataset.state).toBe('open');   // the parent stays open
        click(row(host, 'table lamp'));
        expect(picks).toEqual(['addLight:table-lamp']);
    });
    it('light: "Swap for" → "Natural" → an item picks swap:…', () => {
        const picks: string[] = [];
        const items = lightMenu({ name: 'table lamp', off: false, warmth: 'warm', above: false, shelves, windows: [], windowId: undefined, canRemove: true });
        const host = mount(<HouseMenu items={items} onPick={(id) => picks.push(id)} />);
        click(row(host, 'Swap for'));
        click(row(host, 'Natural'));
        click(row(host, 'soft day window'));
        expect(picks).toEqual(['swap:window-day']);
    });
    it('"+ Light": Natural → item picks addLight:…', () => {
        const picks: string[] = [];
        const host = mount(<HouseMenu items={addLightMenu(shelves)} onPick={(id) => picks.push(id)} />);
        click(row(host, 'Natural'));
        click(row(host, 'hard noon sun'));
        expect(picks).toEqual(['addLight:noon-sun']);
    });
    it('clicking an open row closes only its branch; a sibling replaces the branch', () => {
        const host = mount(<HouseMenu items={floorMenu({ shelves, cast: [], canLight: true, canPlace: false })} onPick={() => {}} />);
        click(row(host, 'Add a light here'));
        click(row(host, 'Lamps'));
        expect(host.textContent).toContain('table lamp');
        click(row(host, 'Lamps'));                                           // close Lamps …
        expect(host.textContent).not.toContain('table lamp');
        expect(row(host, 'Add a light here').dataset.state).toBe('open');   // … its parent stays open
        click(row(host, 'Lamps'));
        click(row(host, 'Natural'));                                         // sibling: Lamps closes, Natural opens
        expect(host.textContent).toContain('hard noon sun');
        expect(host.textContent).not.toContain('table lamp');
        click(row(host, 'Add a light here'));                                // close the top row: everything under it goes
        expect(host.textContent).not.toContain('Natural');
    });
    it('the menu scrolls inside itself when given a max height', () => {
        const host = mount(<HouseMenu items={addLightMenu(shelves)} onPick={() => {}} maxHeight={200} />);
        const menu = host.querySelector('[data-house-menu]') as HTMLElement;
        expect(menu.style.maxHeight).toBe('200px');
        expect(menu.className).toContain('overflow-y-auto');
    });
});

describe('pure: open path + placement', () => {
    it('a row is open when the path is it or under it', () => {
        expect(isMenuRowOpen('a:0/b:1', 'a:0')).toBe(true);
        expect(isMenuRowOpen('a:0/b:1', 'a:0/b:1')).toBe(true);
        expect(isMenuRowOpen('a:0/b:1', 'a:0/c:2')).toBe(false);
        expect(isMenuRowOpen('a:01', 'a:0')).toBe(false);
        expect(isMenuRowOpen(null, 'a:0')).toBe(false);
    });
    it('clicking: open a row = its path; click it open = back to its parent; a sibling replaces the branch', () => {
        expect(menuOpenAfter(null, 'a:0')).toBe('a:0');
        expect(menuOpenAfter('a:0', 'a:0/b:1')).toBe('a:0/b:1');
        expect(menuOpenAfter('a:0/b:1', 'a:0/b:1')).toBe('a:0');
        expect(menuOpenAfter('a:0/b:1', 'a:0')).toBe(null);
        expect(menuOpenAfter('a:0/b:1', 'a:0/c:2')).toBe('a:0/c:2');
    });
    it('near the bottom of the window the menu opens upward with max-height = the room above', () => {
        const p = placeMenu({ y: 800, viewH: 864 });
        expect(p.up).toBe(true);
        expect(p.maxHeight).toBe(800 - 8);
    });
    it('with room below it opens downward, max-height = the room below', () => {
        const p = placeMenu({ y: 100, viewH: 864 });
        expect(p.up).toBe(false);
        expect(p.maxHeight).toBe(864 - 100 - 8);
    });
});
