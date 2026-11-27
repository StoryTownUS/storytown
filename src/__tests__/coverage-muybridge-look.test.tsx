/* t_acff128a — Coverage looks like Muybridge (owner 2026-10-29: "You're mixing fonts, it looks dirty").
   1. ONE font: the app's body font (DM Sans). No Inter / Courier / mono anywhere in the Coverage components;
      the shot list inside Coverage gets the body font too (scoped override in ShotListPanel.css).
   2. The diagram's right-click menu + "+ Light" wear Muybridge's menu (.st-menu, the menu-rows look).
   3. Two thin info lines ABOVE the diagram (Sees · Lights + Light · Cast ▸ N · ?); nothing below it.
      The hint lives in the "?"; the cast list opens from "Cast ▸ N". */

import { describe, it, expect } from 'vitest';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import BlockingDiagram from '@/components/coverage/BlockingDiagram';
import HouseMenu from '@/components/coverage/HouseMenu';
import { HALL } from './coverage-fixture';
import type { SceneCoverage } from '@/lib/coverage';
import { KEY_SHEET } from '@/lib/coverage/blocking-controls';

const noop = () => {};
const COV: SceneCoverage = {
    sceneId: 'scene-1', setups: [], lines: [], actorPositions: {},
    floorPlan: { ...HALL, lights: [{ id: 'lamp', name: 'floor lamp', x: 2, y: 2, kind: 'practical' }] },
} as unknown as SceneCoverage;
const OTHERS = Array.from({ length: 16 }, (_, i) => ({ id: `x${i}`, name: `Extra ${i}`, inScene: false }));
const CAST = [{ id: 'maya', name: 'Maya', inScene: true }, ...OTHERS];

function diagram(extra: Record<string, unknown> = {}) {
    return renderToStaticMarkup(<BlockingDiagram coverage={COV} start={null} shot={null} modelGets={null} chainChoices={[]}
        fullScreen={false} onFullScreen={noop} onAimCamera={noop} onMoveCamera={noop} onSetMove={noop} onClearMove={noop}
        onChain={noop} onSetActorMove={noop} placeable={CAST} onPlaceCharacter={noop} onPlaceLight={noop}
        onAddLibraryLight={noop} {...extra} />);
}

const COVERAGE_DIR = path.join(process.cwd(), 'src/components/coverage');
const BANNED = /font-mono|Courier|\bInter\b|ui-monospace|SF Mono|monospace|system-ui/;

describe('one font', () => {
    it('no Coverage component names another font (source scan)', () => {
        const files = fs.readdirSync(COVERAGE_DIR).filter((f) => f.endsWith('.tsx'));
        expect(files.length).toBeGreaterThan(5);
        for (const f of files) {
            const src = fs.readFileSync(path.join(COVERAGE_DIR, f), 'utf8');
            // comments may mention fonts; code may not — drop comments first
            const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
            expect(code, f).not.toMatch(BANNED);
        }
    });
    it('the rendered diagram and menu carry no other font', () => {
        expect(diagram()).not.toMatch(BANNED);
        expect(renderToStaticMarkup(<HouseMenu items={[{ id: 'a', label: 'Lamps', children: [{ id: 'b', label: 'table lamp' }] }]} onPick={noop} openAll />)).not.toMatch(BANNED);
    });
    it('inside Coverage the shot list uses the body font (its Inter / Courier vars point at DM Sans)', () => {
        const css = fs.readFileSync(path.join(process.cwd(), 'src/components/ShotListPanel.css'), 'utf8');
        const rule = css.match(/\[data-coverage-page\][^{]*\{([^}]*)\}/);
        expect(rule, 'scoped Coverage rule').toBeTruthy();
        expect(rule![1]).toMatch(/--sl-font:\s*var\(--font-sans\)/);
        expect(rule![1]).toMatch(/--sl-mono:\s*var\(--font-sans\)/);
    });
    // t_d3f90dd6 — the Coverage root is `.spe-environment` (Write's frame), whose base rule sets Courier on the
    // whole page; so the Blocking info lines + bottom bar inherited Courier. Fix: a scoped Coverage rule.
    describe('Coverage root vs. the script page (screenplay.css)', () => {
        const css = fs.readFileSync(path.join(process.cwd(), 'src/styles/screenplay.css'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const body = (sel: RegExp) => {
            const m = css.match(new RegExp(`(?:^|\\})\\s*${sel.source}\\s*\\{([^}]*)\\}`));
            return m ? m[1] : null;
        };
        it('the Coverage root sets the body font (DM Sans)', () => {
            const root = body(/\[data-coverage-page\]\.spe-environment/);
            expect(root, '[data-coverage-page].spe-environment rule').toBeTruthy();
            expect(root!).toMatch(/font-family:\s*var\(--font-sans\)/);
        });
        it('the script page inside Coverage keeps Courier Prime', () => {
            const page = body(/\[data-coverage-page\]\s+\.spe-page/);
            expect(page, '[data-coverage-page] .spe-page rule').toBeTruthy();
            expect(page!).toMatch(/font-family:\s*'Courier Prime'/);
        });
        it('Write is untouched: the bare .spe-environment rule still sets Courier', () => {
            const write = body(/\.spe-environment/);
            expect(write).toBeTruthy();
            expect(write!).toMatch(/font-family:\s*'Courier Prime'/);
        });
    });
    it('the Coverage page mounts with the data-coverage-page root and the script inside .spe-page', () => {
        const src = fs.readFileSync(path.join(COVERAGE_DIR, 'CoveragePage.tsx'), 'utf8');
        expect(src).toMatch(/className="spe-environment[^"]*" data-coverage-page=""/);
        expect(src).toMatch(/className="spe-page"/);
    });
});

describe('Muybridge menu', () => {
    it('the house menu is .st-menu with button rows (the menu-rows look), check mark kept', () => {
        const h = renderToStaticMarkup(<HouseMenu title="Floor lamp" onPick={noop}
            items={[{ id: 'on', label: 'On', checked: true }, { id: 'x', label: 'Remove', danger: true, sep: true }]} />);
        expect(h).toMatch(/class="st-menu /);
        expect(h).toContain('st-ctx');   // ONE MENU LOOK (owner GO 2026-11-14): the surface comes from the one block
        expect(h).toMatch(/<button[^>]*role="menuitem"/);
        expect(h).toContain('✓');
        expect(h).toContain('text-red-400');
        expect(h).toContain('uppercase');   // the title = Muybridge's quiet group label
    });
});

describe('info lines on top', () => {
    it('lights, + Light, Cast ▸ N and ? render ABOVE the svg; nothing of them below it', () => {
        const h = diagram();
        const svg = h.indexOf('<svg');
        const below = h.slice(h.indexOf('</svg>'));
        for (const mark of ['data-blocking-info', 'data-blocking-lights', 'data-blocking-add-light', 'data-cast-fold', 'data-blocking-keys']) {
            expect(h.indexOf(mark), mark).toBeGreaterThan(-1);
            expect(h.indexOf(mark), mark).toBeLessThan(svg);
            expect(below, mark).not.toContain(mark);
        }
        expect(below).not.toContain('data-blocking-help');
    });
    it('"Cast ▸ 17" replaces "Drag onto the diagram: ▸ 16 not in this scene"', () => {
        const h = diagram();
        expect(h).toContain('Cast ▸ 17');
        expect(h).not.toContain('not in this scene');
        expect(h).not.toContain('Drag onto the diagram');
        expect(h).not.toContain('data-place-character="maya"');   // closed: the list waits behind Cast
    });
    it('Cast open: the same draggable names, the scene\'s people first', () => {
        const h = diagram({ initialCastOpen: true });
        for (const c of CAST) expect(h, c.id).toMatch(new RegExp(`<button[^>]*draggable="true"[^>]*data-place-character="${c.id}"`));
        expect(h.indexOf('data-place-character="maya"')).toBeLessThan(h.indexOf('data-place-character="x0"'));
        expect(h).toMatch(/data-cast-list=""[^>]*class="st-menu |class="st-menu [^"]*"[^>]*data-cast-list/);
    });
    it('the ? holds the hint (its tooltip) and opens the key sheet', () => {
        const h = diagram();
        expect(h).toMatch(/data-blocking-keys=""[^>]*title="[^"]*Drag anything to move it|title="[^"]*Drag anything to move it[^"]*"[^>]*data-blocking-keys/);
        expect(h).not.toContain('data-blocking-key-sheet');
        const open = diagram({ initialKeysOpen: true });
        expect(open).toContain('data-blocking-key-sheet');
        expect(open).toContain('Drag anything to move it');
        for (const [k] of KEY_SHEET) expect(open).toContain(k.replace(/&/g, '&amp;'));
    });
    it('long lists truncate on one line with the whole list in a tooltip', () => {
        const h = diagram();
        expect(h).toMatch(/data-blocking-lights=""[^>]*title="Lights: floor lamp"|title="Lights: floor lamp"[^>]*data-blocking-lights/);
        expect(h).toMatch(/data-blocking-info="2"[^>]*class="[^"]*whitespace-nowrap|class="[^"]*whitespace-nowrap[^"]*"[^>]*data-blocking-info="2"/);
    });
});
