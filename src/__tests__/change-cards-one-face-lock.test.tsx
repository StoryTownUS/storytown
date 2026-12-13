// @vitest-environment jsdom
/* CHANGE-CARDS-ONE-FACE lock (owner GO 2026-12-09 on research/change-cards-mockup/mockup-v1: "Yes, that is perfect",
   plus an Expand button on every card). Locks:
   1. every Change it card renders the SAME row order (source → model → words → size → quality → inputs → foot);
   2. no "Auto" engine (the card starts on the decider's best usable engine);
   3. no price text on the card (costs only in Settings → Usage);
   4. every tool card has an ⤢ Expand button (Change it cards AND the ToolCardShell cards);
   5. the Expand window shows Guide Frames iff the picked engine takes guide frames (grid guideFramesOf);
   6. a failed run shows its reason on the card. */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { TOOLS, TOOL_BY_KEY } from '@/components/vpb/tool-manifest';
import { changeEngineRows } from '@/components/vpb/change-card-facts';
import { guideFramesOf, GRID } from '@/lib/studio-bridge/grid';
import { getProviderById } from '@/lib/studio-bridge/registry';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';

const ALL: TruthContext = { keyBag: new Set(['falKey', 'runwayKey', 'lumaKey', 'klingAccessKey', 'klingSecretKey', 'akoolKey', 'higgsfieldKey', 'openrouterKey', 'replicateKey', 'googleKey']), gpuReachable: true, today: '2026-12-09' };
const NONE: TruthContext = { keyBag: new Set(), gpuReachable: false, today: '2026-12-09' };
vi.mock('@/lib/studio-bridge/browser-truth', async (orig) => ({ ...(await orig<typeof import('@/lib/studio-bridge/browser-truth')>()), browserTruthContext: () => ALL }));
// the Size row asks the decider (async) — not this lock's business; it stays a placeholder row
vi.mock('@/components/vpb/run-modifier', async (orig) => ({ ...(await orig<typeof import('@/components/vpb/run-modifier')>()),
    changeCardSizes: async () => ({ rows: [{ setting: '', label: '1472 × 624' }], shown: '' }) }));

const src = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');
const CHANGE = TOOLS.filter(t => t.inputMedia === 'video' && t.gridJob === 'video-to-video' && t.runState === 'byok');
const ORDER = ['source', 'model', 'words', 'settings', 'size', 'quality', 'inputs', 'foot'];

let Node: React.ComponentType<Record<string, unknown>>;
let root: Root; let host: HTMLDivElement;
beforeAll(async () => { Node = (await import('@/components/vpb/MuybridgeModifierNode')).default as never; }, 60_000);
afterEach(() => { act(() => root?.unmount()); host?.remove(); document.body.innerHTML = ''; });

function render(toolKey: string, data: Record<string, unknown>) {
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    act(() => root.render(<ReactFlowProvider><Node id={`card-${toolKey}`} data={{ toolKey, ...data }} type="reframeNode" selected={false} dragging={false} zIndex={0} isConnectable positionAbsoluteX={0} positionAbsoluteY={0} /></ReactFlowProvider>));
    return host;
}
const firstUsable = (key: string) => changeEngineRows(TOOL_BY_KEY[key]!, ALL, '').find(r => r.usable)!.id;

describe('1. every Change it card renders the same row order', () => {
    it('the Change it cards are the 7 clip cards on the GRID video-to-video job', () => {
        expect(CHANGE.map(t => t.key).sort()).toEqual(['edit-video', 'performance-reimagine', 'relight', 'replace-bg-video', 'replace-char', 'restyle', 'vfx']);
    });
    for (const t of CHANGE) {
        it(`${t.key}: source → model → words → size → … → foot`, async () => {
            const el = render(t.key, { toolParams: { preferredProvider: firstUsable(t.key), prompt: 'night' } });
            await act(async () => { await new Promise(r => setTimeout(r, 0)); });
            const rows = [...el.querySelectorAll('[data-testid="change-card"] > [data-row]')].map(e => (e as HTMLElement).dataset.row!);
            expect(rows.slice(0, 3)).toEqual(['source', 'model', 'words']);
            expect(rows[rows.length - 1]).toBe('foot');
            expect(rows.map(r => ORDER.indexOf(r))).toEqual([...rows.map(r => ORDER.indexOf(r))].sort((a, b) => a - b));
            expect(rows).toContain(t.params?.some(p => p.type === 'size') ? 'size' : 'words');
        });
    }
});

describe('2. no "Auto" engine', () => {
    for (const t of CHANGE) for (const [n, ctx] of [['all keys', ALL], ['no keys', NONE]] as const) {
        it(`${t.key} (${n})`, () => {
            const rows = changeEngineRows(t, ctx, '');
            expect(rows.some(r => r.id === 'auto' || /^auto$/i.test(r.label))).toBe(false);
        });
    }
});

describe('3. no price on the card', () => {
    for (const t of CHANGE) {
        it(t.key, async () => {
            const el = render(t.key, { toolParams: { preferredProvider: firstUsable(t.key) } });
            await act(async () => { await new Promise(r => setTimeout(r, 0)); });
            expect(el.textContent).not.toMatch(/\$\s?\d|per second|USD|\bcost\b/i);
        });
    }
    it('the decider\'s line (it carries the price) is not drawn on the card', () => {
        expect(src('src/components/vpb/MuybridgeModifierNode.tsx')).not.toMatch(/sizes\.line &&/);
    });
});

describe('4. every tool card has ⤢ Expand', () => {
    for (const t of CHANGE) {
        it(`${t.key} has it and it opens the SAME card big`, () => {
            const el = render(t.key, { toolParams: { preferredProvider: firstUsable(t.key) }, expanded: true });
            expect(el.querySelector('[data-testid="tool-expand-btn"]')).not.toBeNull();
            const win = document.body.querySelector('[data-testid="tool-expand"]');
            expect(win).not.toBeNull();
            expect(win!.querySelector('[data-testid="change-words"]')).not.toBeNull(); // the same controls, in the window
        });
    }
    it('ToolCardShell (Upscale / Refine / Fix compression / Matte / Merge / Grade) draws the button and the window', () => {
        const shell = src('src/components/vpb/ToolCardShell.tsx');
        expect(shell).toMatch(/data-testid="tool-expand-btn"/);
        expect(shell).toMatch(/nodeData\?\.expanded === true && <ToolCardExpand/);
        for (const f of ['MuybridgeFinishingNode', 'MuybridgeMatteNode', 'MuybridgeMergeNode', 'MuybridgeGradeNode']) {
            expect(src(`src/components/vpb/${f}.tsx`), f).toMatch(/<ToolCardShell/);
        }
    });
    it('the old "Open tool" chip is gone', () => {
        expect(src('src/components/vpb/MuybridgeModifierNode.tsx')).not.toMatch(/Open tool\s*</);
    });
});

describe('5. Guide Frames iff the engine takes guide frames', () => {
    it('guideFramesOf reads ModelSpec.guideFrames, every cell', () => {
        expect(guideFramesOf('luma-ray|ray-3.2')).toMatchObject({ kind: 'pinned', max: 64 });
        for (const c of GRID.flatMap(r => r.cells)) {
            const spec = getProviderById(c.door.manifestId)?.models.find(m => m.id === c.doorModelId);
            expect(guideFramesOf(c.menuId), c.menuId).toEqual(spec?.guideFrames);
        }
    });
    it('Reimagine on Luma Ray 3.2 shows the strip; Restyle on an engine without guide frames does not', () => {
        render('performance-reimagine', { toolParams: { preferredProvider: 'luma-ray|ray-3.2' }, expanded: true, sourceVideoUrl: 'blob:x' });
        expect(document.body.querySelector('[data-testid="guide-frames"]')).not.toBeNull();
        act(() => root.unmount()); document.body.innerHTML = '';
        const eng = changeEngineRows(TOOL_BY_KEY.restyle!, ALL, '').find(r => r.usable && !guideFramesOf(r.id))!.id;
        render('restyle', { toolParams: { preferredProvider: eng }, expanded: true, sourceVideoUrl: 'blob:x' });
        expect(document.body.querySelector('[data-testid="tool-expand"]')).not.toBeNull();
        expect(document.body.querySelector('[data-testid="guide-frames"]')).toBeNull();
    });
});

describe('6. a failed run shows its reason on the card', () => {
    it('the engine\'s words land in the card\'s error line', async () => {
        const said = 'Runway refused the job: Content moderation flagged the input video';
        const el = render('restyle', { toolParams: { preferredProvider: firstUsable('restyle'), prompt: 'night' }, onModifierRun: async () => ({ ok: false, error: said }) });
        const btn = [...el.querySelectorAll('button')].find(b => b.textContent === 'Make it')!;
        await act(async () => { btn.click(); await new Promise(r => setTimeout(r, 0)); });
        expect(el.querySelector('[data-testid="change-error"]')?.textContent).toBe(said);
    });
});
