// @vitest-environment jsdom
/** MENU CLOSED (owner 2026-12-09, screenshot): the Muybridge clip right-click menu opens with EVERY tool group closed
 *  (nothing remembered between openings), has no "MUYBRIDGE TOOLS" header, and its LABEL colour dots are ≤ 12 px. */
import React from 'react';
import { describe, it, expect } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { readFileSync } from 'node:fs';
import { ClipToolRows } from '@/components/vpb/ltx/StoryTownMenuItems';

const src = (p: string) => readFileSync(p, 'utf8');

describe('menu-closed-lock', () => {
    it('every tool group starts closed each time the menu opens; a header click opens it', () => {
        const open = () => {
            const el = document.createElement('div'); document.body.appendChild(el);
            const root = createRoot(el);
            act(() => { root.render(<ClipToolRows on="video" close={() => {}} run={() => {}} />); });
            return { heads: () => [...el.querySelectorAll('button.st-menu__group')], close: () => act(() => root.unmount()) };
        };
        const a = open();
        expect(a.heads().length).toBeGreaterThan(1);
        expect(a.heads().every(h => h.getAttribute('aria-expanded') === 'false')).toBe(true);
        act(() => { (a.heads()[0] as HTMLButtonElement).click(); });
        expect(a.heads()[0].getAttribute('aria-expanded')).toBe('true');
        a.close();
        const b = open();   // reopened → closed again, nothing remembered
        expect(b.heads().every(h => h.getAttribute('aria-expanded') === 'false')).toBe(true);
        b.close();
        // the canvas card menu follows the same rule; a new right-click while open is a fresh menu (keyed)
        expect(src('src/components/vpb/GraphContextMenu.tsx')).toMatch(/useState<string>\(''\)/);
        expect(src('src/vendor/ltx-editor/frontend/views/editor/VideoEditorTimelineEditingPanel.tsx')).toMatch(/<ClipContextMenu\s+key=\{`\$\{clipContextMenu\.x\},\$\{clipContextMenu\.y\}`\}/);
    });

    it('no "MUYBRIDGE TOOLS" header', () => {
        expect(src('src/components/vpb/ltx/StoryTownMenuItems.tsx')).not.toMatch(/MUYBRIDGE TOOLS/i);
        expect(src('src/vendor/ltx-editor/frontend/views/editor/ClipContextMenu.tsx')).not.toMatch(/MUYBRIDGE TOOLS/i);
    });

    it('LABEL swatches are ≤ 12 px dots in one row (the menu-row button size does not apply to them)', () => {
        const menu = src('src/vendor/ltx-editor/frontend/views/editor/ClipContextMenu.tsx');
        const row = menu.slice(menu.indexOf('data-testid="clip-label-dots"'), menu.indexOf('Story Town tools (2026-10-16)'));
        const sizes = [...row.matchAll(/\b[wh]-(\d+(?:\.\d+)?)\b/g)].map(m => Number(m[1]) * 4);   // Tailwind: 1 = 4px
        expect(sizes.length).toBeGreaterThanOrEqual(4);
        expect(Math.max(...sizes)).toBeLessThanOrEqual(12);
        expect(row).toMatch(/ring-2 ring-white/);   // the picked one keeps its ring
        expect(src('src/styles/st-design.css')).toMatch(/\.st-menu \[data-testid="clip-label-dots"\] button \{ min-height: 0; padding: 0 !important;/);
    });
});
