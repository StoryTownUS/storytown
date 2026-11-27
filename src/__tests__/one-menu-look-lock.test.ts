/* LOCK — ONE MENU LOOK (owner GO 2026-11-14: "once we change one menu visually, all of the menus should change").
   See LOCKS.md rows 2026-11-14. Every drop-down is THE shared one (`StSelect` / the Radix menus in src/components/ui),
   and a menu's look is set in ONE place (src/components/ui + the "ONE MENU LOOK" block in st-design.css).
   Owner screenshots (Properties → Upscale "Engine" / "Format"): native <select>s opened a white system list with a blue
   highlight and unreadable grey disabled rows. Each check below is proven against a planted violation. */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '..', '..');
const SRC = join(ROOT, 'src');
const UI = 'src/components/ui/';

function walk(dir: string, ext: RegExp, out: string[] = []): string[] {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p, ext, out); }
        else if (ext.test(e.name)) out.push(p);
    }
    return out;
}
const rel = (p: string) => relative(ROOT, p).split('\\').join('/');
const TSX = walk(SRC, /\.tsx$/).map(p => ({ file: rel(p), src: readFileSync(p, 'utf8') }))
    .filter(f => !f.file.startsWith(UI) && !f.file.startsWith('src/__tests__/'));
const CSS = walk(SRC, /\.css$/).map(p => ({ file: rel(p), src: readFileSync(p, 'utf8') }));

/* ── check 1: no native <select> outside src/components/ui ── */
/** Comments may NAME a <select> ("no native <select> here"); only markup counts. */
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
export const nativeSelects = (src: string) => (code(src).match(/<select(?=[\s>])/g) ?? []).length;

/* ── check 2: hand-rolled menu markup (role="menu" / "listbox") outside src/components/ui ── */
export const menuRoles = (src: string) => (src.match(/\srole=(["'])(menu|listbox)\1/g) ?? []).length;
/** Shrink-only: these still draw their own list (they can't be a plain pick-one menu yet). `surface: true` = the list
 *  already wears the shared `.st-ctx` surface, so its look still comes from the one block. Remove a row when it moves. */
export const HAND_ROLLED: Record<string, { why: string; surface: boolean }> = {
    'src/components/BibleMentions.tsx': { why: '@-mention autocomplete anchored to the caret; typing stays in the text box', surface: true },
    'src/components/assistant-director/ADPersonaMenu.tsx': { why: 'a list of persona rows INSIDE the AD settings popover, not a floating menu', surface: false },
    'src/components/assistant-director/AssistantDirectorOverlay.tsx': { why: 'the AD "+" drawer: a panel of tool tiles, not a list of choices', surface: false },
    'src/components/settings/BrainPicker.tsx': { why: 'the Write / AD brain picker: provider groups with coloured dots, Beta tags and a cost icon per row', surface: true },
    'src/components/bible/BackgroundCastPanel.tsx': { why: 'right-click at the pointer over a multi-pick grid; acts on the picked set', surface: true },
    'src/components/bible/BibleStudio.tsx': { why: 'the tier word on a Bible card (owner: property = a word next to the name)', surface: true },
    'src/components/coverage/CoveragePage.tsx': { why: 'size buttons pinned to the end of a drawn pen line (a toolbar in a row)', surface: true },
    'src/components/coverage/HouseMenu.tsx': { why: 'nested right-click menu with path-based open state (coverage-house-menu-nested)', surface: true },
    'src/components/coverage/ShotRowMenu.tsx': { why: 'shot-row right-click with inline choice rows', surface: true },
    'src/components/image-editor/ComposeLayers.tsx': { why: 'layer right-click menu (surface: true) + the Layers panel list (a panel, not a menu)', surface: true },
    'src/components/vpb/FilmTopMenu.tsx': { why: 'FILM menu with inline settings rows', surface: true },
    'src/components/vpb/MuybridgePicker.tsx': { why: "the card's own picker (model / take / size) shared by card + Properties; grouped rows with reasons", surface: true },
    'src/components/vpb/MuybridgeSoundNode.tsx': { why: 'the sound card ⋯ actions list inside the card', surface: true },
};
export const HAND_ROLLED_COUNT = 13; // pinned: shrink-only

/* ── check 3: a call site never sets a menu's background / corners / font ── */
const LOOK_TOKEN = /(^|:)(bg-|rounded|font-(?!mono$)|text-(?!left$|right$|center$|ellipsis$|nowrap$|wrap$)|border|shadow|appearance-)/;
const LAYOUT_TOKEN = /^(w-|min-w-|max-w-|flex-1$|flex-auto$|grow|shrink|basis-|m[trblxy]?-|self-|col-span)/;
const MENU_TAG = /<(StSelect|(?:Select|DropdownMenu|ContextMenu|Menubar)(?:Content|SubContent|Item|CheckboxItem|RadioItem|Label))\b/g;
/** Opening tags of shared menus in one file, with their className string (when literal). */
export function menuTags(src: string): Array<{ tag: string; name: string; classes: string[]; style: string }> {
    const out: Array<{ tag: string; name: string; classes: string[]; style: string }> = [];
    for (const m of src.matchAll(MENU_TAG)) {
        let d = 0, j = m.index! + m[0].length;
        for (; j < src.length; j++) { const c = src[j]; if (c === '{') d++; else if (c === '}') d--; else if (c === '>' && d === 0) break; }
        const tag = src.slice(m.index!, j + 1);
        const cls = tag.match(/\sclassName=(?:"([^"]*)"|\{\s*["'`]([^"'`]*)["'`]\s*\})/);
        const style = tag.match(/\sstyle=\{\{([\s\S]*?)\}\}/)?.[1] ?? '';
        out.push({ tag, name: m[1], classes: (cls?.[1] ?? cls?.[2] ?? '').split(/\s+/).filter(Boolean), style });
    }
    return out;
}
export function lookViolations(src: string): string[] {
    const bad: string[] = [];
    for (const t of menuTags(src)) {
        for (const c of t.classes) {
            if (LOOK_TOKEN.test(c)) bad.push(`${t.name}: class "${c}" sets the look`);
            else if (t.name === 'StSelect' && !LAYOUT_TOKEN.test(c)) bad.push(`StSelect: class "${c}" (only layout classes; the look is st-design.css)`);
        }
        if (t.name === 'StSelect' && /\sstyle=\{(?!\{)/.test(t.tag)) bad.push(`${t.name}: style from a variable (only a literal layout object — the type can't check a variable)`);
        if (/\b(background|backgroundColor|borderRadius|border|font|fontFamily|fontSize|fontWeight)\s*:/.test(t.style)) bad.push(`${t.name}: style sets the look (${t.style.trim().slice(0, 60)})`);
    }
    return bad;
}
/** CSS rules elsewhere that restyle a class a shared menu wears (the class is the menu's own look, not one place). */
export function cssLookFor(classes: Set<string>, css: string): string[] {
    const bad: string[] = [];
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (!/(^|;|\s)(background|background-color|border-radius|font|font-family|font-size|border)\s*:/.test(m[2])) continue;
        for (const sel of m[1].split(',')) {
            const last = sel.trim().split(/[\s>+~]+/).pop() ?? '';
            for (const c of classes) if (new RegExp(`\\.${c.replace(/[-_]/g, '\\$&')}(?![\\w-])`).test(last)) bad.push(`${sel.trim()} restyles .${c}`);
        }
    }
    return bad;
}

/* ── check 4: disabled rows are readable (contrast ≥ 4.5:1 on the menu surface), both themes ── */
const lum = (hex: string) => {
    const n = hex.replace('#', ''); const v = [0, 2, 4].map(i => parseInt(n.slice(i, i + 2), 16) / 255)
        .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
};
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const DESIGN = readFileSync(join(SRC, 'styles', 'st-design.css'), 'utf8');

describe('ONE MENU LOOK lock (owner GO 2026-11-14)', () => {
    it('no native <select> anywhere outside src/components/ui (StSelect is THE drop-down)', () => {
        const hits = TSX.filter(f => nativeSelects(f.src) > 0).map(f => f.file);
        expect(hits).toEqual([]);
        expect(nativeSelects('<label>x</label><select value={v} onChange={f}><option>a</option></select>')).toBe(1); // planted
        expect(nativeSelects('<StSelect value={v}><option>a</option></StSelect> // a <selection>')).toBe(0);
        expect(nativeSelects('/* still Radix — no native <select> here */')).toBe(0);
    });

    it('hand-rolled menu markup only in the pinned shrink-only list, each with its reason', () => {
        const found = TSX.filter(f => menuRoles(f.src) > 0).map(f => f.file).sort();
        expect(found).toEqual(Object.keys(HAND_ROLLED).sort());
        expect(Object.keys(HAND_ROLLED)).toHaveLength(HAND_ROLLED_COUNT);
        for (const [f, r] of Object.entries(HAND_ROLLED)) expect(r.why.length, f).toBeGreaterThan(10);
        // planted: a new file with a hand-rolled list is not on the list
        const planted = [...found, 'src/components/NewPicker.tsx'].filter(f => !(f in HAND_ROLLED));
        expect(planted).toEqual(['src/components/NewPicker.tsx']);
        expect(menuRoles('<div className="x" role="listbox">')).toBe(1);
        expect(menuRoles(`document.querySelector('[role="menu"]')`)).toBe(0); // a query isn't markup
    });

    it('hand-rolled menus on the list wear the shared surface (.st-ctx) on their menu element', () => {
        const wears = (src: string) => [...src.matchAll(/<[a-z]+\b[^>]*?\srole=(["'])(menu|listbox)\1[^>]*>/gs)]
            .some(m => /\bst-ctx\b/.test(m[0]) || /\bst-ctx\b/.test(src.slice(Math.max(0, m.index! - 200), m.index!)));
        for (const f of TSX.filter(x => HAND_ROLLED[x.file]?.surface)) expect(wears(f.src), f.file).toBe(true);
        expect(wears('<div className="my-menu" role="menu">')).toBe(false); // planted
    });

    it('no call site sets a shared menu\'s background / corners / font (className or style)', () => {
        const bad = TSX.flatMap(f => lookViolations(f.src).map(v => `${f.file}: ${v}`));
        expect(bad).toEqual([]);
        // planted
        expect(lookViolations('<StSelect className="w-full bg-zinc-800 rounded-lg" value={v}>')).toHaveLength(2);
        expect(lookViolations('<StSelect className="camera-card-pick" value={v}>')).toHaveLength(1);
        expect(lookViolations('<DropdownMenuContent className="w-56" style={{ fontFamily: "Inter" }}>')).toHaveLength(1);
        expect(lookViolations('<SelectItem className="text-[13px]" value="a">')).toHaveLength(1);
        expect(lookViolations('<StSelect style={field} value={v}>')).toHaveLength(1);
        expect(lookViolations('<StSelect className="w-full" style={{ maxWidth: 180 }} value={v}>')).toEqual([]);
    });

    it('no stylesheet restyles a class worn by a shared menu (its look is the ONE MENU LOOK block only)', () => {
        const classes = new Set<string>();
        for (const f of TSX) for (const t of menuTags(f.src)) for (const c of t.classes)
            if (!LAYOUT_TOKEN.test(c) && !/^st-ctx/.test(c) && !/[[\]:/]/.test(c)) classes.add(c);
        const bad = CSS.filter(c => c.file !== 'src/styles/st-design.css').flatMap(c => cssLookFor(classes, c.src).map(v => `${c.file}: ${v}`));
        expect(bad).toEqual([]);
        expect(cssLookFor(new Set(['my-menu']), '.x .my-menu { background: #fff; }')).toHaveLength(1); // planted
        expect(cssLookFor(new Set(['my-menu']), '.my-menu { min-width: 200px; }')).toEqual([]);
    });

    it('the look lives in ONE block: StSelect / ui menus wear .st-ctx, the block sets surface, corners, font', () => {
        const ui = (f: string) => readFileSync(join(SRC, 'components', 'ui', f), 'utf8');
        for (const f of ['select.tsx', 'dropdown-menu.tsx', 'context-menu.tsx', 'menubar.tsx']) {
            expect(ui(f), f).toMatch(/"st-ctx\b/);
            expect(ui(f), f).toMatch(/st-ctx-item/);
            expect(ui(f), f).not.toMatch(/bg-popover/); // no second surface in the component
        }
        const block = DESIGN.slice(DESIGN.indexOf('ONE MENU LOOK'));
        expect(block).toMatch(/\.st-ctx \{[^}]*background: var\(--st-menu-bg\) !important/);
        expect(block).toMatch(/\.st-ctx \{[^}]*border-radius: var\(--radius-lg, 6px\) !important/);
        expect(block).toMatch(/\.st-ctx \{[^}]*font-family: var\(--font-sans\)/);
        expect(block).toMatch(/\.st-ctx \{[^}]*z-index: 2147483600/); // above every dialog (Settings' backdrop is 100000 — live 2026-11-14)
        expect(block).toMatch(/\[role='option'\]\[data-state='checked'\] \{ background: var\(--st-sel\)/); // chosen = --st-sel
        expect(DESIGN).not.toMatch(/appearance: base-select/); // the native-select theming is gone with the native selects
    });

    it('a disabled row is readable: muted text ≥ 4.5:1 on the menu surface, dark and light', () => {
        const tok = (scope: RegExp, name: string) => DESIGN.match(scope)![1].match(new RegExp(`--${name}: (#[0-9a-f]{6})`))![1];
        const dark = /:root \{ (--st-menu-bg[^}]*)\}/, light = /\[data-theme="light"\] \{ (--st-menu-bg[^}]*)\}/;
        expect(contrast(tok(dark, 'st-menu-off'), tok(dark, 'st-menu-bg'))).toBeGreaterThanOrEqual(4.5);
        expect(contrast(tok(light, 'st-menu-off'), tok(light, 'st-menu-bg'))).toBeGreaterThanOrEqual(4.5);
        expect(contrast('#555555', '#232326')).toBeLessThan(4.5); // planted: the old washed-out grey fails
    });
});
