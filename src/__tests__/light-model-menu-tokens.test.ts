/**
 * t_638578bb — Light theme: the model picker (ImageEngineSelect), the FILM button + its menus are readable.
 * Their colours are --mm-* tokens in st-design.css. The DARK value of every token is the exact literal the
 * rules had before (dark must not change by one pixel); every token has a light value.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const css = fs.readFileSync(path.join(__dirname, '..', 'styles/st-design.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const iel = fs.readFileSync(path.join(__dirname, '..', 'components/ImageEditLightbox.css'), 'utf8');

function block(selector: string): Record<string, string> {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const blocks = [...css.matchAll(new RegExp(`(^|[}\\s])${esc}\\s*\\{([^}]*)\\}`, 'gm'))]
        .map(m => m[2]).filter(b => b.includes('--mm-'));
    expect(blocks.length).toBe(1);
    return Object.fromEntries([...blocks[0].matchAll(/(--mm-[\w-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
}

const dark = block(':root');
const light = block(':root[data-theme="light"]');

describe('model picker + FILM menu tokens', () => {
    it('dark values are the exact old literals', () => {
        expect(dark).toMatchObject({
            '--mm-trigger-bg': 'rgba(9, 12, 20, 0.92)',
            '--mm-trigger-bg-hover': 'rgba(12, 16, 26, 0.96)',
            '--mm-trigger-line': 'rgba(127, 159, 196, 0.42)',
            '--mm-model': '#eaf2fb',
            '--mm-route': 'rgba(220, 232, 245, 0.5)',
            '--mm-pop-bg': '#12161f',
            '--mm-menu-bg': '#18181b',
            '--mm-menu-line': '#3f3f46',
            '--mm-menu-item': '#e4e4e7',
            '--mm-menu-route': '#71717a',
            '--mm-menu-sep': '#3f3f46',
            '--mm-film-text': '#e6e6e8',
        });
    });

    it('every dark token has a light value from the light palette', () => {
        expect(Object.keys(dark).filter(k => !(k in light))).toEqual([]);
        expect(light['--mm-trigger-bg']).toBe('#eceef0');
        expect(light['--mm-trigger-bg-hover']).toBe('#dfe2e6');
        expect(light['--mm-trigger-line']).toBe('rgba(30, 41, 59, 0.16)');
        expect(light['--mm-model']).toBe('#1c2330');
        expect(light['--mm-route']).toBe('#7b8594');
        expect(light['--mm-menu-check']).toBe('#f97316');
    });

    it('every --mm- token used by the model menu CSS is defined', () => {
        const used = new Set([...iel.matchAll(/var\((--mm-[\w-]+)\)/g)].map(m => m[1]));
        expect(used.size).toBeGreaterThan(10);
        expect([...used].filter(t => !(t in dark))).toEqual([]);
    });
});
