/* t_cd8b31f9 — Write's mode menu (Beats/Treatment/Script/Freeform ▾) and ACTION ▾ highlight
   instantly, like Muybridge's File menu (house rule "menus: NO fade").

   OWNER (2026-10-29): "When you move upwards, instead of coming from the bottom it starts from
   the top of the animation — feels like a glitch. Copy how Muybridge's File menu does it."

   CAUSE: the shared selection look `--st-sel` is a background GRADIENT pinned to the bottom of
   the row. A `transition: background …` on the row animates background-position from the top,
   so the orange line slides down. These tests read the REAL CSS as text and fail if any rule
   for .spe-menu-option / .spe-element-option transitions the background again, or if their
   font stops being the app's DM Sans (var(--font-sans)). */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

type Rule = { selector: string; body: string };
function rules(css: string): Rule[] {
  const out: Rule[] = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css))) out.push({ selector: m[1].trim(), body: m[2] });
  return out;
}

const OPTION = /\.spe-(menu|element)-option(?![\w-])/;
const FILES = ['styles/screenplay.css', 'styles/st-design.css'];

describe('Write menus: instant highlight (no sliding line)', () => {
  for (const f of FILES) {
    it(`${f}: no rule for the menu rows transitions the background`, () => {
      const bad = rules(read(f))
        .filter((r) => OPTION.test(r.selector))
        .filter((r) => {
          const t = r.body.match(/transition\s*:\s*([^;]+)/);
          return t && !/^\s*none\b/.test(t[1]);
        })
        .map((r) => r.selector);
      expect(bad).toEqual([]);
    });
  }

  it('screenplay.css: both rows say transition: none', () => {
    const rs = rules(read('styles/screenplay.css'));
    for (const sel of ['.spe-menu-option', '.spe-element-option']) {
      const r = rs.find((x) => x.selector === sel);
      expect(r, sel).toBeTruthy();
      expect(r!.body).toMatch(/transition\s*:\s*none/);
    }
  });

  it('screenplay.css: both rows use the app font (DM Sans), 12px regular', () => {
    const rs = rules(read('styles/screenplay.css'));
    for (const sel of ['.spe-menu-option', '.spe-element-option']) {
      const r = rs.find((x) => x.selector === sel)!;
      const ff = r.body.match(/font-family\s*:\s*([^;]+)/)?.[1] ?? '';
      expect(ff.trim().startsWith('var(--font-sans')).toBe(true);
      expect(ff).not.toMatch(/apple-system|Segoe/);
      expect(r.body).toMatch(/font-size\s*:\s*12px/);
      expect(r.body).toMatch(/font-weight\s*:\s*400/);
    }
  });

  it('the menu panel keeps its open animation', () => {
    expect(read('styles/screenplay.css')).toMatch(/spe-menu-enter/);
  });
});
