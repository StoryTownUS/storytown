/* OBS-LIGHT · /observability is readable in BOTH themes. observability.css may hold raw light text colours
   (#fff, #e8ecf4, rgba(232,236,244,…), white alphas, the pink error) ONLY inside a dark-theme block; every other
   rule reads theme vars. The light block defines the same vars, and its text colours pass WCAG AA (4.5:1). */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(join(process.cwd(), 'src/app/observability/observability.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
const isDark = (sel: string) => sel.includes(':root:not([data-theme="light"])') || sel.includes(':root[data-theme="dark"]');
const isLight = (sel: string) => sel.includes(':root[data-theme="light"]');

const LIGHT_ON_LIGHT = [
    /#fff\b/i, /#ffffff\b/i, /#e8ecf4\b/i, /#f3a3a3\b/i, /#c9d3ff\b/i,
    /rgba\(\s*232\s*,\s*236\s*,\s*244/, /rgba\(\s*255\s*,\s*255\s*,\s*255/,
];
const DARK_PANELS = [/#12161f\b/i, /#0c0f16\b/i, /#0d1220\b/i];

function vars(body: string): Record<string, string> {
    return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}
const darkRule = rules.find((r) => r.sel === ':root:not([data-theme="light"]) .obs-scroll');
const lightRule = rules.find((r) => r.sel === ':root[data-theme="light"] .obs-scroll');

function lum(hex: string): number {
    const h = hex.replace('#', '');
    const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe('OBS-LIGHT · observability.css has no light-on-light text', () => {
    it('raw light colours and dark panel hexes live ONLY in a dark-theme block', () => {
        expect(rules.length).toBeGreaterThan(20);
        const bad: string[] = [];
        for (const r of rules) {
            if (isDark(r.sel)) continue;
            for (const re of [...LIGHT_ON_LIGHT, ...DARK_PANELS]) if (re.test(r.body)) bad.push(`${r.sel} → ${re}`);
        }
        expect(bad).toEqual([]);
    });

    it('the dark block keeps the exact old palette (dark theme looks the same)', () => {
        const d = vars(darkRule!.body);
        expect(d).toMatchObject({
            '--mx-txt': '#e8ecf4', '--mx-dim': 'rgba(232, 236, 244, .62)', '--mx-dim2': 'rgba(232, 236, 244, .38)',
            '--mx-panel': '#12161f', '--mx-rail': '#0c0f16', '--mx-det': '#0d1220',
            '--mx-green': '#34d399', '--mx-amber': '#f59e0b', '--mx-gold': '#d4a853', '--mx-gold2': '#e0b65e',
            '--mx-act': '#7d97ff', '--mx-act-on': '#c9d3ff', '--obs-err': '#f3a3a3',
        });
    });

    it('the light block sets every var the dark block sets', () => {
        expect(Object.keys(vars(lightRule!.body)).sort()).toEqual(Object.keys(vars(darkRule!.body)).sort());
    });

    it('light text colours pass WCAG AA 4.5:1 on every light panel', () => {
        const l = vars(lightRule!.body);
        const panels = [l['--mx-panel'], l['--mx-rail'], l['--mx-det'], '#ffffff'];
        for (const name of ['--mx-txt', '--mx-dim', '--mx-dim2', '--mx-green', '--mx-amber', '--mx-gold2', '--mx-act', '--mx-act-on', '--obs-err']) {
            for (const p of panels) expect(contrast(l[name], p), `${name} on ${p}`).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('the Tailwind pink error line (also X-Ray) turns readable red in light, via CSS only', () => {
        const r = rules.find((x) => isLight(x.sel) && x.sel.includes('.text-\\[\\#f3a3a3\\]'));
        expect(r?.body).toMatch(/color:\s*var\(--obs-err\)/);
    });
});
