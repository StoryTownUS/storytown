// @vitest-environment jsdom
/* CHANGE IT CARDS — REAL LAYOUT (live bug, Axon 2026-12-09): on screen the Restyle card showed head → source → prompt →
   SIZE → foot; its "Model · Aleph 2.0 · Runway" row was in the DOM but squeezed to 0 px. Cause: the modifier shell's
   Uniform Modifier Footprint (fixed --card-h, body capped at 220 px, a flex column) shrank the rows, and the Model row
   (overflow: hidden → min-height 0) went first. jsdom has no layout, so this renders every Change it card here, then
   lays it out in a REAL browser (headless Chromium) with the app's own card CSS, and measures:
     - every row is visible (height > 0), not clipped by the card, in mockup order, no two rows overlap;
     - the foot is the mockup's: one 30 px line, "Make it" as the plain tool-card__go text button.
   No Chromium on the machine → skipped with a loud reason (CI runners carry google-chrome). No paid calls. */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import React from 'react';
import { readFileSync, writeFileSync, existsSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { TOOLS, TOOL_BY_KEY } from '@/components/vpb/tool-manifest';
import { changeEngineRows } from '@/components/vpb/change-card-facts';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';

const ALL: TruthContext = { keyBag: new Set(['falKey', 'runwayKey', 'lumaKey', 'klingAccessKey', 'klingSecretKey', 'akoolKey', 'higgsfieldKey', 'openrouterKey', 'replicateKey', 'googleKey']), gpuReachable: true, today: '2026-12-09' };
vi.mock('@/lib/studio-bridge/browser-truth', async (orig) => ({ ...(await orig<typeof import('@/lib/studio-bridge/browser-truth')>()), browserTruthContext: () => ALL }));
vi.mock('@/components/vpb/run-modifier', async (orig) => ({ ...(await orig<typeof import('@/components/vpb/run-modifier')>()),
    changeCardSizes: async () => ({ rows: [{ setting: '', label: '1472 × 624' }], shown: '' }) }));

const CHROME = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/sbin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => existsSync(p));
if (!CHROME) console.warn('change-cards-real-layout: SKIPPED — no Chrome/Chromium on this machine, the real layout was NOT checked.');

const CHANGE = TOOLS.filter(t => t.inputMedia === 'video' && t.gridJob === 'video-to-video' && t.runState === 'byok');
const css = ['node_modules/@xyflow/react/dist/style.css', 'src/styles/st-design.css', 'src/components/vpb/muybridge-nodes.css', 'src/components/vpb/muybridge-card-family.css']
    .map(f => readFileSync(join(process.cwd(), f), 'utf8')).join('\n');

let Node: React.ComponentType<Record<string, unknown>>;
beforeAll(async () => { Node = (await import('@/components/vpb/MuybridgeModifierNode')).default as never; }, 60_000);

/** Render one card in jsdom (the real component), return its HTML. */
async function cardHtml(key: string): Promise<string> {
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    const engine = changeEngineRows(TOOL_BY_KEY[key]!, ALL, '').find(r => r.usable)!.id;
    act(() => root.render(<ReactFlowProvider><Node id={`card-${key}`} type="fxNode" selected={false} dragging={false} zIndex={0} isConnectable
        positionAbsoluteX={0} positionAbsoluteY={0} data={{ toolKey: key, toolParams: { preferredProvider: engine, prompt: 'night, wet streets, neon' }, clipDuration: 5.04 }} /></ReactFlowProvider>));
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const html = host.innerHTML;
    act(() => root.unmount()); host.remove();
    return html;
}

/* Runs IN the browser: measures each card's rows. Result JSON goes into <pre id="out">. */
const MEASURE = `
const out = [...document.querySelectorAll('.react-flow__node')].map(n => {
  const shell = n.querySelector('.muybridge-modifier-shell').getBoundingClientRect();
  const rows = [...n.querySelectorAll('[data-testid="change-card"] > [data-row]')].map(r => {
    const b = r.getBoundingClientRect();
    // cut = how much of the row's own content its box hides (a squeezed flex row: scrollHeight > clientHeight)
    return { row: r.dataset.row, top: b.top, bottom: b.bottom, h: b.height, w: b.width, cut: r.scrollHeight - r.clientHeight };
  });
  const foot = n.querySelector('[data-row="foot"]');
  const go = foot.querySelector('button');
  const line = foot.querySelector('span').getBoundingClientRect();
  return { key: n.dataset.key, shell: { top: shell.top, bottom: shell.bottom }, rows,
    foot: { h: foot.getBoundingClientRect().height, lineH: line.height, goClass: go.className, goText: go.textContent } };
});
document.getElementById('out').textContent = JSON.stringify(out);`;

describe.skipIf(!CHROME)('every Change it card, laid out in a real browser: all rows visible, mockup order, 30 px foot', () => {
    it('measures', async () => {
        const cards = await Promise.all(CHANGE.map(async (t, i) => `<div class="react-flow__node" data-key="${t.key}" style="position:absolute;left:20px;top:${20 + i * 900}px">${await cardHtml(t.key)}</div>`));
        const page = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head>
<body class="dark" style="margin:0;width:1200px"><div class="muybridge-rf-canvas react-flow dark" style="position:relative;height:${CHANGE.length * 900 + 40}px">${cards.join('')}</div>
<pre id="out"></pre><script>${MEASURE}</script></body></html>`;
        const dir = mkdtempSync(join(tmpdir(), 'change-layout-'));
        writeFileSync(join(dir, 'page.html'), page);
        const dom = execFileSync(CHROME!, ['--headless=new', '--no-sandbox', '--disable-gpu', `--user-data-dir=${join(dir, 'prof')}`,
            '--window-size=1200,900', '--dump-dom', `file://${join(dir, 'page.html')}`], { encoding: 'utf8', timeout: 60_000, stdio: ['ignore', 'pipe', 'ignore'] });
        const json = dom.match(/<pre id="out">([\s\S]*?)<\/pre>/)?.[1];
        expect(json, 'the browser measured the cards').toBeTruthy();
        const res = JSON.parse(json!.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) as {
            key: string; shell: { top: number; bottom: number }; rows: { row: string; top: number; bottom: number; h: number; cut: number }[];
            foot: { h: number; lineH: number; goClass: string; goText: string };
        }[];
        expect(res.map(r => r.key).sort()).toEqual(CHANGE.map(t => t.key).sort());
        const ORDER = ['source', 'model', 'words', 'settings', 'size', 'quality', 'inputs', 'foot']; // 'settings' = the card's own + the engine's own rows (CHANGE-CARDS-SETTINGS)
        for (const c of res) {
            const names = c.rows.map(r => r.row);
            expect(names.slice(0, 3), c.key).toEqual(['source', 'model', 'words']);
            expect(names.map(n => ORDER.indexOf(n)), `${c.key} order`).toEqual([...names.map(n => ORDER.indexOf(n))].sort((a, b) => a - b));
            for (const r of c.rows) {
                expect(r.h, `${c.key}: the ${r.row} row is visible`).toBeGreaterThan(8);
                expect(r.cut, `${c.key}: the ${r.row} row is not squeezed (its content fits its box)`).toBeLessThanOrEqual(1);
                expect(r.bottom, `${c.key}: the ${r.row} row is inside the card (not clipped)`).toBeLessThanOrEqual(c.shell.bottom + 0.5);
            }
            for (let i = 1; i < c.rows.length; i++) {
                expect(c.rows[i].top, `${c.key}: ${c.rows[i].row} does not overlap ${c.rows[i - 1].row}`).toBeGreaterThanOrEqual(c.rows[i - 1].bottom - 0.5);
            }
            expect(Math.round(c.foot.h), `${c.key}: 30 px foot`).toBe(30);
            expect(c.foot.lineH, `${c.key}: the foot's words are one line`).toBeLessThan(20);
            expect(c.foot.goClass, c.key).toMatch(/\btool-card__go\b/);
            expect(c.foot.goText, c.key).toBe('Make it');
        }
    }, 120_000);
});
