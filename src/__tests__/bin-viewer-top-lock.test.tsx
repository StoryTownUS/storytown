// @vitest-environment jsdom
/**
 * LOCK — bin-viewer-top (owner bug 2026-11-15): "when the bin is open and you double click the viewer should
 * be on top of the bin, not another bin." The Bin's full-size viewer (BinQuickLook) is ALWAYS above the Bin,
 * from every door: a double-click in the Bin drawer, the AD drawer's "Full Bin" (= the same drawer), and the
 * outside door (`openBinQuickLook` — the AD drawer's double-click / the AD's showBinItem). It portals to <body>
 * on a layer above `.bin-drawer`, takes focus, never opens or mounts a 2nd Bin, and Esc goes back to the SAME
 * Bin (same scroll, same item selected).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@/components/ImageEditor', () => ({ ImageEditor: () => null }));
vi.mock('@/lib/media-url-cache', () => ({
    resolveMediaUrls: async (keys: string[]) => new Map(keys.map((k) => [k, `data:image/png;base64,${k}`])),
    resolveThumbUrl: async () => null,
    getCachedMediaUrl: () => undefined,
    getCachedMimeType: () => undefined,
}));

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import BinDrawer from '@/components/vpb/BinDrawer';
import { openBinQuickLook } from '@/components/vpb/bin-quicklook-handle';
import { useProjectStore } from '@/stores/project-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { __resetBinUndo } from '@/lib/undo/bin-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import type { BinAsset } from '@/lib/schema';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

/* ── The layer numbers, read from the real stylesheets (var(--z-…) resolved from globals.css) ── */
const css = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const ROOT_VARS = Object.fromEntries([...css('src/app/globals.css').matchAll(/(--z-[a-z]+):\s*(\d+);/g)].map((m) => [m[1], Number(m[2])]));
function zOf(selector: string): number {
    const block = css('src/components/vpb/BinDrawer.css').match(new RegExp(`(?:^|\\n)${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`));
    if (!block) throw new Error(`No ${selector} rule in BinDrawer.css`);
    const raw = block[1].match(/z-index:\s*([^;]+);/)?.[1].trim();
    if (!raw) throw new Error(`${selector} has no z-index`);
    const expr = raw.replace(/var\((--z-[a-z]+)(?:,[^)]*)?\)/g, (_, v) => {
        if (!(v in ROOT_VARS)) throw new Error(`${v} is not on the app's z scale`);
        return String(ROOT_VARS[v]);
    }).replace(/^calc\((.*)\)$/, '$1');
    if (!/^[\d\s+-]+$/.test(expr)) throw new Error(`Can't read ${selector} z-index "${raw}"`);
    return expr.split(/\s*\+\s*/).reduce((s, n) => s + Number(n), 0);
}

const ps = () => useProjectStore.getState();
let root: Root | null = null;
let host: HTMLDivElement;
function Harness() {
    const open = usePipelineUIStore((s) => s.showBin);
    return <BinDrawer open={open} onClose={() => usePipelineUIStore.getState().setShowBin(false)} />;
}
const flush = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const viewer = () => document.querySelector<HTMLElement>('.bin-ql-overlay');
const bins = () => document.querySelectorAll('.bin-drawer');

beforeEach(async () => {
    __resetBinUndo(); __resetUndoOrder();
    ps().newProject('Viewer on top');
    const mk = (id: string, l: string, t: number): BinAsset => ({ id, mediaKey: `gen:${id}`, type: 'gen', label: l, createdAt: t } as BinAsset);
    ps().addBinAsset(mk('ba-a', 'Alpha', 1));
    ps().addBinAsset(mk('ba-b', 'Bravo', 2));
    usePipelineUIStore.getState().setShowBin(false);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<Harness />); });
});
afterEach(async () => {
    await act(async () => { root?.unmount(); });
    root = null;
    host.remove();
});

/** The viewer is up on `id`: in its own top layer (a child of <body>, outside the Bin), above the Bin, focused. */
function expectViewerOnTop(id: string) {
    const el = viewer();
    expect(el, 'the viewer opened').not.toBeNull();
    expect(el!.dataset.assetIds?.split(' ')).toContain(id);
    expect(el!.parentElement).toBe(document.body);                  // portal: its own layer, never inside the Bin
    expect(el!.closest('.bin-drawer')).toBeNull();
    expect(el!.style.zIndex).toBe('');                              // the shared default, no per-door override
    expect(zOf('.bin-ql-overlay')).toBeGreaterThan(zOf('.bin-drawer'));
    expect(zOf('.bin-ql-overlay')).toBeLessThan(ROOT_VARS['--z-toast']);   // toasts still speak over it
    expect(document.activeElement).toBe(el);                        // focus moved into it
    expect(bins().length).toBe(1);                                  // ONE Bin, ever
}

describe('LOCK bin-viewer-top — the viewer is above the Bin, from every door', () => {
    it('the layer numbers: viewer above the Bin drawer and the Image editor, below toasts', () => {
        expect(zOf('.bin-ql-overlay')).toBeGreaterThan(zOf('.bin-drawer'));
        expect(zOf('.bin-ql-overlay')).toBeGreaterThan(ROOT_VARS['--z-modal']);
    });

    it('door 1 — Bin open, double-click a card: viewer on top; Esc → the SAME Bin, scroll + selection kept', async () => {
        usePipelineUIStore.getState().setShowBin(true);
        await flush();
        const drawer = bins()[0];
        const grid = host.querySelector<HTMLElement>('.bin-drawer__grid')!;
        grid.scrollTop = 120;
        const card = host.querySelector<HTMLElement>('[data-asset-id="ba-b"]')!;
        await act(async () => { card.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
        expect(card.className).toContain('bin-asset-card--selected');
        await act(async () => { card.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
        await flush();
        expectViewerOnTop('ba-b');
        expect(usePipelineUIStore.getState().showBin).toBe(true);

        await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
        expect(viewer()).toBeNull();
        expect(bins().length).toBe(1);
        expect(bins()[0]).toBe(drawer);                                  // the same Bin, never remounted
        expect(usePipelineUIStore.getState().showBin).toBe(true);        // Esc closed the viewer ONLY
        expect(grid.scrollTop).toBe(120);
        expect(host.querySelector('[data-asset-id="ba-b"]')!.className).toContain('bin-asset-card--selected');
    });

    it('door 2 — the AD drawer\'s "Full Bin" (setShowBin) then double-click: same single Bin, viewer on top', async () => {
        await act(async () => { usePipelineUIStore.getState().setShowBin(true); });   // what "Full Bin" does
        await flush();
        await act(async () => { host.querySelector('[data-asset-id="ba-a"]')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
        await flush();
        expectViewerOnTop('ba-a');
    });

    it('door 3 — the outside door (AD drawer double-click / showBinItem): viewer only, the Bin is NOT opened', async () => {
        expect(usePipelineUIStore.getState().showBin).toBe(false);
        await act(async () => { openBinQuickLook('ba-a'); });
        await flush();
        await flush();
        expectViewerOnTop('ba-a');
        expect(usePipelineUIStore.getState().showBin).toBe(false);       // a double-click never opens a(nother) Bin
        expect(viewer()!.dataset.hasMedia).toBe('yes');                   // full-res loads with the Bin closed
        await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
        expect(viewer()).toBeNull();
        expect(usePipelineUIStore.getState().showBin).toBe(false);
    });

    it('door 3 with the Bin already open: still one Bin, viewer on top', async () => {
        usePipelineUIStore.getState().setShowBin(true);
        await flush();
        await act(async () => { openBinQuickLook('ba-b'); });
        await flush();
        expectViewerOnTop('ba-b');
    });
});
