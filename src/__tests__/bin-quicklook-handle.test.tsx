// @vitest-environment jsdom
/**
 * Bin Quick Look outside handle (t_421893dc, unblocks AD-F9 #45): BinDrawer registers its viewer
 * (setBinQuickLookOpener); an outside caller asks BY ID and gets the SAME viewer a double-click
 * opens (openQuickLookFor) — never opens the drawer (bin-viewer-top), a filtered-out item is shown.
 * Unknown id / no Bin mounted = loud throw. Also: double-click the card NAME = rename (Premiere).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// The viewer, as a stub that records what it was asked to show (assets + start index).
const shown: Array<{ ids: string[]; startIndex: number }> = [];
vi.mock('@/components/vpb/BinQuickLook', async () => {
    const React = await import('react');
    return {
        default: (p: { assets: Array<{ id: string }>; startIndex: number }) => {
            shown.push({ ids: p.assets.map((a) => a.id), startIndex: p.startIndex });
            return React.createElement('div', { 'data-testid': 'quicklook', 'data-current': p.assets[p.startIndex]?.id });
        },
    };
});
// Heavy editor, never opened here.
vi.mock('@/components/ImageEditor', () => ({ ImageEditor: () => null }));
vi.mock('@/lib/media-url-cache', () => ({
    resolveMediaUrls: async () => new Map<string, string>(),
    resolveThumbUrl: async () => null,
    getCachedMediaUrl: () => undefined,
    getCachedMimeType: () => undefined,
}));

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import BinDrawer from '@/components/vpb/BinDrawer';
import { openBinQuickLook, getBinQuickLookOpener } from '@/components/vpb/bin-quicklook-handle';
import { useProjectStore } from '@/stores/project-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { __resetBinUndo } from '@/lib/undo/bin-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import type { BinAsset } from '@/lib/schema';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const ps = () => useProjectStore.getState();
let root: Root | null = null;
let host: HTMLDivElement;

function Harness() {
    const open = usePipelineUIStore((s) => s.showBin);
    return <BinDrawer open={open} onClose={() => usePipelineUIStore.getState().setShowBin(false)} />;
}
const current = () => host.querySelector('[data-testid="quicklook"]')?.getAttribute('data-current') ?? null;
const flush = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

beforeEach(async () => {
    shown.length = 0;
    __resetBinUndo(); __resetUndoOrder();
    ps().newProject('Quick Look door');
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

describe('Bin Quick Look outside handle', () => {
    it('BinDrawer registers the opener on mount and removes it on unmount', async () => {
        expect(getBinQuickLookOpener()).not.toBeNull();
        await act(async () => { root!.unmount(); });
        root = null;
        expect(getBinQuickLookOpener()).toBeNull();
        expect(() => openBinQuickLook('ba-a')).toThrow(/not available/);
    });

    it('opens the SAME viewer on that item (by id) and never opens the drawer (bin-viewer-top)', async () => {
        expect(usePipelineUIStore.getState().showBin).toBe(false);
        let r: unknown;
        await act(async () => { r = openBinQuickLook('ba-a'); });
        await flush();
        expect(r).toBe(true);
        expect(usePipelineUIStore.getState().showBin).toBe(false);
        expect(current()).toBe('ba-a');
    });

    it('opens the same viewer a double-click on the card opens', async () => {
        usePipelineUIStore.getState().setShowBin(true);
        await flush();
        const card = host.querySelector('[data-asset-id="ba-b"]') as HTMLElement;
        await act(async () => { card.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
        await flush();
        const byDoubleClick = shown.at(-1)!;
        expect(current()).toBe('ba-b');
        // close it, then ask through the handle
        await act(async () => { root!.render(<Harness key="again" />); });
        shown.length = 0;
        await act(async () => { openBinQuickLook('ba-b'); });
        await flush();
        const byHandle = shown.at(-1)!;
        expect(byHandle.ids).toEqual(byDoubleClick.ids);
        expect(byHandle.startIndex).toBe(byDoubleClick.startIndex);
    });

    it('an unknown id throws loudly and opens nothing', () => {
        expect(() => openBinQuickLook('ba-nope')).toThrow(/no Bin item with id "ba-nope"/);
        expect(current()).toBeNull();
    });

    it('double-click the card NAME starts rename (not Quick Look); Enter commits via renameBinAsset', async () => {
        usePipelineUIStore.getState().setShowBin(true);
        await flush();
        const name = host.querySelector('[data-asset-id="ba-a"] .bin-asset-card__label') as HTMLElement;
        await act(async () => { name.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
        expect(current()).toBeNull();
        const input = host.querySelector('[data-asset-id="ba-a"] input') as HTMLInputElement;
        expect(input).not.toBeNull();
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        await act(async () => {
            setter.call(input, '  Alpha renamed ');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
        expect(ps().project!.binAssets!.find((a) => a.id === 'ba-a')!.label).toBe('Alpha renamed');
        expect(host.querySelector('[data-asset-id="ba-a"] input')).toBeNull();
    });
});
