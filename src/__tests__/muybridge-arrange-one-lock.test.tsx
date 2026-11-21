// @vitest-environment node
/* LOCK — Canvas ARRANGE = ONE action, no presets (owner 2026-11-13: "we don't need Timeline/Grid/Stack/Fan —
   it's one kind of organization, just different directions"). See LOCKS.md.
     1. The Arrange toolbar button = ONE click → the storyboard wall. No dropdown. Tooltip "Arrange cards (storyboard wall)".
     2. A shot's INPUTS block wraps like its finishing tail: ≤ WALL_MAX_DEEP (3) deep, then the next sub-column beside
        it; cable order kept. No input styles, no Stack pile count.
     3. The ▲/▼ button stays (inputs above / below; finishing on the other side), remembered per project.
     4. The AD's arrangeCanvas: no preset parameter; an old preset call still does the wall and says
        "Arrange has one layout now — the storyboard wall."
     5. Old saved preset keys / commands are ignored, never an error.
     6. Arrange only moves positions (zero overlaps; round-2 guards stay green). */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { CanvasCornerControls } from '../components/vpb/MuybridgeNodeGraph';
import * as layout from '../components/vpb/muybridge-row-layout';
import { planWall, WALL_MAX_DEEP, type WallCard, type WallEdge } from '../components/vpb/muybridge-row-layout';
import * as handle from '../components/vpb/ltx/muybridge-handle';
import { getADTool } from '../lib/assistant-director/ad-tools';

const ROOT = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const GRAPH = read('components/vpb/MuybridgeNodeGraph.tsx');
const O = { cardW: 480, cardH: 270, gapX: 120, gapY: 140, gridWidth: 100_000 };

const overlaps = (cards: WallCard[], pos: Map<string, { x: number; y: number }>) => {
    const r = cards.map(c => ({ id: c.id, ...pos.get(c.id)!, w: c.w ?? O.cardW, h: c.h ?? O.cardH }));
    const out: string[] = [];
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
        const a = r[i], b = r[j];
        if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) out.push(`${a.id}×${b.id}`);
    }
    return out;
};

describe('1. the toolbar: ONE click, no menu', () => {
    const html = renderToStaticMarkup(<CanvasCornerControls />);
    it('the Arrange button is titled "Arrange cards (storyboard wall)" and opens no menu', () => {
        expect(html).toContain('title="Arrange cards (storyboard wall)"');
        expect(html).not.toMatch(/aria-haspopup/);
        expect(html).not.toMatch(/role="menu"/);
        expect(html).not.toMatch(/>(Timeline|Grid|Stack|Fan)</);
    });
    it('the click sends the ONE `arrange` command; the graph runs the wall for it', () => {
        expect(GRAPH).toMatch(/onClick=\{\(\) => send\('arrange'\)\}/);
        expect(GRAPH).toMatch(/cmd === 'arrange' \|\| ARRANGE_OLD_CMDS\.has\(cmd\)\) arrangeCanvas\(\)/);
        expect(GRAPH).not.toMatch(/ARRANGE_PRESETS/);
        expect((layout as Record<string, unknown>).ARRANGE_PRESETS).toBeUndefined();
    });
    it('the editor top menu has ONE "Arrange Canvas" item', () => {
        const menu = read('vendor/ltx-editor/frontend/views/editor/buildMenuDefinitions.ts');
        expect(menu).toMatch(/label: 'Arrange Canvas', action: \(\) => muybridgeMenu\('arrange'\)/);
        expect(menu).not.toMatch(/Arrange Canvas: /);
    });
});

describe('2. inputs wrap like the finishing tail', () => {
    const cards: WallCard[] = [{ id: 'S', type: 'segmentNode' }];
    const edges: WallEdge[] = [];
    const ins: string[] = [], fin: string[] = [];
    for (let i = 0; i < 8; i++) { ins.push(`i${i}`); cards.push({ id: `i${i}`, type: 'cardNode', h: i % 2 ? 668 : 300 }); edges.push({ source: `i${i}`, target: 'S' }); }
    for (let i = 0; i < 5; i++) { fin.push(`f${i}`); cards.push({ id: `f${i}`, type: 'gradeNode', w: 380, h: 516 }); edges.push({ source: i ? `f${i - 1}` : 'S', target: `f${i}` }); }

    for (const inputsAbove of [true, false]) it(`${inputsAbove ? '▲' : '▼'}: ≤ ${WALL_MAX_DEEP} deep, sub-columns left→right in cable order, zero overlaps, sides swap`, () => {
        const r = planWall(cards, edges, ['S'], { ...O, inputsAbove });
        expect(overlaps(cards, r.pos)).toEqual([]);
        const p = (id: string) => r.pos.get(id)!;
        for (const ids of [ins, fin]) {
            const xs = [...new Set(ids.map(id => p(id).x))];
            expect(xs.length).toBe(Math.ceil(ids.length / WALL_MAX_DEEP));
            expect([...xs].sort((a, b) => a - b)).toEqual(xs);
            ids.forEach((id, i) => {
                expect(p(id).x).toBe(xs[Math.floor(i / WALL_MAX_DEEP)]);
                if (i % WALL_MAX_DEEP) expect(p(id).y).toBeGreaterThan(p(ids[i - 1]).y);
            });
        }
        const sign = inputsAbove ? -1 : 1;
        for (const id of ins) expect(Math.sign(p(id).y - p('S').y)).toBe(sign);
        for (const id of fin) expect(Math.sign(p(id).y - p('S').y)).toBe(-sign);
    });

    it('no input styles, no pile count: an old orientation in the options changes nothing', () => {
        const a = planWall(cards, edges, ['S'], O);
        for (const old of ['timeline', 'grid', 'stack', 'fan', 'row']) {
            const b = planWall(cards, edges, ['S'], { ...O, orientation: old } as never);
            expect([...b.pos.entries()]).toEqual([...a.pos.entries()]);
        }
        expect(a).not.toHaveProperty('pileCount');
        expect(a).not.toHaveProperty('z');
        expect(read('components/vpb/SegmentCard.tsx')).not.toMatch(/pileCount/);
    });
});

describe('3 + 5. direction stays; old preferences are ignored', () => {
    it('the ▲/▼ button stays and flips + re-arranges; only the direction is remembered', () => {
        expect(GRAPH).toMatch(/onClick=\{flip\}/);
        expect(GRAPH).toMatch(/cmd === 'arrange-flip'\) arrangeCanvas\(!readArrangeInputsAbove\(\)\)/);
        expect(typeof handle.readArrangeInputsAbove).toBe('function');
        expect(typeof handle.writeArrangeInputsAbove).toBe('function');
        expect((handle as Record<string, unknown>).readArrangeOrientation).toBeUndefined();
        expect((handle as Record<string, unknown>).writeArrangeOrientation).toBeUndefined();
    });
    it('every old preset command still reaches the ONE wall (saved shortcuts never error)', () => {
        for (const c of ['arrange-timeline', 'arrange-grid', 'arrange-stack', 'arrange-fan', 'arrange-row', 'arrange-column', 'arrange-storyboard', 'arrange-last']) {
            expect(GRAPH).toContain(`'${c}'`);
        }
    });
});

describe('4. the AD door', () => {
    afterEach(() => handle.registerCanvasArranger(null));
    it('arrangeCanvas has no preset parameter and names no preset', () => {
        const t = getADTool('arrangeCanvas')!;
        expect(t.params?.map(p => p.id)).not.toContain('preset');
        expect(t.description).not.toMatch(/\b(timeline|grid|stack|fan)\b"/i);
        expect(read('lib/assistant-director/ad-skills.ts')).not.toMatch(/arrangeCanvas\\`\s*\((timeline|grid|stack|fan)/);
    });
    it.each(['timeline', 'grid', 'stack', 'fan', 'row'])("an old call with preset '%s' does the wall and says so plainly", async (preset) => {
        const got: boolean[] = [];
        handle.registerCanvasArranger((above) => { got.push(above); return { inputsAbove: above }; });
        const res = await getADTool('arrangeCanvas')!.run({ preset, inputsAbove: true });
        expect(res.ok).toBe(true);
        expect(got).toEqual([true]);
        expect(String(res.message)).toContain('Arrange has one layout now — the storyboard wall.');
    });
});

describe('6. Arrange only moves positions', () => {
    it('handleAutoLayout writes only `position` per card (no data, no zIndex) in ONE merge', () => {
        const auto = GRAPH.slice(GRAPH.indexOf('const handleAutoLayout = useCallback'), GRAPH.indexOf('/* ── ARRANGE SETTLES ON REAL SIZES'));
        expect(auto).toMatch(/return \{ \.\.\.n, position: \{ x: p\.x, y: p\.y \+ frameDy \} \};/);
        expect(auto).not.toMatch(/zIndex/);
        expect(auto.match(/assembleArrangedNodes\(/g)).toHaveLength(1);
    });
});
