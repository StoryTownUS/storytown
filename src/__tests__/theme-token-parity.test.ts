/**
 * Light theme (owner 2026-11-02: picking Light turns EVERYTHING light).
 * Every color token the dark palette sets must also be set by the light palette, and every
 * window palette that has a dark set (Settings .stw, image tool .iel-app, AD .ad-panel,
 * shot list --sl-*) must have a light block with the same color names. A token missing on
 * one side silently falls back to the old cream/terracotta :root value or to a dark color.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const src = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

/** Custom-property names declared inside the FIRST block whose selector is exactly `selector`. */
function tokensOf(css: string, selector: string): string[] {
    const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // ALL blocks with exactly this selector (2026-11-03: small extra blocks like --iconly-filter
    // sit in their own `:root {}` / light block, so "first block only" missed them).
    const ms = [...clean.matchAll(new RegExp(`(^|[}\\s])${esc}\\s*\\{([^}]*)\\}`, 'gm'))];
    if (!ms.length) throw new Error(`no block for ${selector}`);
    return [...new Set(ms.flatMap(m => [...m[2].matchAll(/(--[\w-]+)\s*:/g)].map(x => x[1])))].sort();
}

describe('light theme has the same color tokens as dark', () => {
    it('globals.css: :root[data-theme="light"] covers every dark token', () => {
        const css = src('app/globals.css');
        const dark = tokensOf(css, ':root[data-theme="dark"]');
        const light = tokensOf(css, ':root[data-theme="light"]');
        expect(dark.length).toBeGreaterThan(50);
        expect(dark.filter(t => !light.includes(t))).toEqual([]);
    });

    it('Muybridge editor grey scale has a light version', () => {
        const css = src('app/globals.css');
        expect(tokensOf(css, ':root[data-theme="light"] .ltx-editor')).toEqual(tokensOf(css, '.ltx-editor'));
    });

    it.each([
        ['styles/settings-window.css', '.stw', '[data-theme="light"] .stw', /^--stw-(?!gold$)/],
        ['components/ImageEditLightbox.css', '.iel-app', '[data-theme="light"] .iel-app', /^--(iel|k)-/],
        ['styles/ad-window.css', '.ad-panel', '[data-theme="light"] .ad-panel', /^--ad-/],
        ['components/ShotListPanel.css', ':root', ':root[data-theme="light"]', /^--(sl-(?!font|mono)|beat-)/],
    ])('%s: light block re-colors every %s color token', (file, base, light, colorToken) => {
        const css = src(file);
        const want = tokensOf(css, base).filter(t => colorToken.test(t));
        expect(want.length).toBeGreaterThan(3);
        const got = tokensOf(css, light);
        expect(want.filter(t => !got.includes(t))).toEqual([]);
    });
});
