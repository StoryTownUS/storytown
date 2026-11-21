// @vitest-environment jsdom
/* STEP 2b item 0 — the shot row's right-click menu opened OFF SCREEN in Coverage: the row lives inside
   `.spe-navigator`, which has a CSS transform, and a transformed ancestor becomes the containing block for
   `position: fixed` (left/top were added to the panel's own x). Fix: the menu portals to document.body, and
   the clamp keeps it inside the window. */
import 'fake-indexeddb/auto';
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';

vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null,
        deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [],
    }),
}));

import ShotRowMenu, { clampMenuPos } from '@/components/coverage/ShotRowMenu';
import { createShotRow } from '@/lib/schema';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
afterEach(() => { act(() => { root?.unmount(); }); root = null; document.body.innerHTML = ''; });

describe('STEP 2b · 0 — shot row menu portals to the body and stays on screen', () => {
    it('the menu is a direct child of <body>, not inside the transformed panel', () => {
        const shot = createShotRow('scene-k', 0, 'The conductor', { id: 'shot-a', shotFraming: 'WS' });
        let closed = 0;
        root = createRoot(document.body);
        act(() => {
            root!.render(
                <div className="spe-navigator" style={{ transform: 'translateX(0)' }} data-panel>
                    <ShotRowMenu shot={shot} x={1211} y={300} doors={{ showOnScript: () => {} }}
                        close={() => { closed++; }} onError={() => {}} />
                </div>,
            );
        });
        const menu = document.querySelector('[data-shot-menu="shot-a"]') as HTMLElement;
        expect(menu).toBeTruthy();
        expect(menu.parentElement).toBe(document.body);
        expect(document.querySelector('[data-panel]')!.contains(menu)).toBe(false);
        expect(menu.className).toContain('fixed');
        // Esc still closes (and never deletes)
        act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
        expect(closed).toBe(1);
        // a press outside still closes
        act(() => { document.querySelector('[data-panel]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
        expect(closed).toBe(2);
        // a press inside does not
        act(() => { menu.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
        expect(closed).toBe(2);
    });

    it('a click at the right edge keeps left + width inside the window (and bottom edge too)', () => {
        const p = clampMenuPos(1511, 850, 220, 300, 1517, 864);
        expect(p.left + 220).toBeLessThanOrEqual(1517);
        expect(p.top + 300).toBeLessThanOrEqual(864);
        expect(p.left).toBeGreaterThanOrEqual(0);
        // a click well inside stays where it was
        expect(clampMenuPos(400, 200, 220, 300, 1517, 864)).toEqual({ left: 400, top: 200 });
        // a menu wider than the window still starts on screen
        expect(clampMenuPos(100, 100, 2000, 100, 1517, 864).left).toBeGreaterThanOrEqual(0);
    });
});
