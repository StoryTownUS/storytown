// @vitest-environment jsdom
/**
 * AD-F9 · Hole #41 — the AD's doors onto the Bin's OWN rename and full-size view.
 * One action, two doors: `renameBinItem` calls bin-store `renameBinAsset` (the Bin's context menu
 * "Rename" + double-click the name), `showBinItem` calls `openBinQuickLook` (the SAME viewer a
 * double-click on the card opens). Identity by id, never by position; every result says the
 * item's NAME (Hole #45: the director never sees a "ba-…" id).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const shown: Array<{ ids: string[]; startIndex: number }> = [];
vi.mock('@/components/vpb/BinQuickLook', async () => {
    const React = await import('react');
    return {
        default: (p: { assets: Array<{ id: string }>; startIndex: number }) => {
            shown.push({ ids: p.assets.map((a) => a.id), startIndex: p.startIndex });
            // Same read-back markers as the real overlay (H-RUN-8: showBinItem reads the viewer back by id).
            return React.createElement('div', { 'data-testid': 'quicklook', 'data-current': p.assets[p.startIndex]?.id,
                className: 'bin-ql-overlay', 'data-asset-ids': p.assets[p.startIndex]?.id, 'data-has-media': 'yes' });
        },
    };
});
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
import { useProjectStore } from '@/stores/project-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { __resetBinUndo } from '@/lib/undo/bin-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { AD_TOOLS, getADTool, toolsFor } from '@/lib/assistant-director/ad-tools';
import { AD_PAGES } from '@/lib/assistant-director/ad-areas';
import { checkTargets } from '@/lib/assistant-director/ad-target-check';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';
import type { BinAsset } from '@/lib/schema';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const ps = () => useProjectStore.getState();
const label = (id: string) => ps().project!.binAssets!.find((a) => a.id === id)!.label;
const rename = getADTool('renameBinItem')!;
const show = getADTool('showBinItem')!;
const ctx = { signal: new AbortController().signal } as never;

function Harness() {
    const open = usePipelineUIStore((s) => s.showBin);
    return <BinDrawer open={open} onClose={() => usePipelineUIStore.getState().setShowBin(false)} />;
}
let root: Root | null = null;
let host: HTMLDivElement;
const current = () => host.querySelector('[data-testid="quicklook"]')?.getAttribute('data-current') ?? null;
const flush = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const mount = async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<Harness />); });
};

beforeEach(() => {
    shown.length = 0;
    __resetBinUndo(); __resetUndoOrder();
    ps().newProject('AD Bin doors');
    const mk = (id: string, l: string, t: number): BinAsset => ({ id, mediaKey: `gen:${id}`, type: 'gen', label: l, createdAt: t } as BinAsset);
    ps().addBinAsset(mk('ba-249f8301-195', 'Diner wide', 1));
    ps().addBinAsset(mk('ba-1730000000000-abc123', 'Rooftop push-in', 2));
    usePipelineUIStore.getState().setShowBin(false);
});
afterEach(async () => {
    if (root) await act(async () => { root!.unmount(); });
    root = null;
    host?.remove();
});

describe('registry: two new doors, at the end, on every page', () => {
    it('both tools exist, sit last (cache order), area project = every page', () => {
        expect(rename).toBeTruthy();
        expect(show).toBeTruthy();
        expect(AD_TOOLS.slice(-147, -145).map((t) => t.key)).toEqual(['showBinItem', 'renameBinItem']); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk); storyboard-doors-3 +5 2026-11-25; F-9 +switchTimeline 2026-11-24; Finish the film +finishFilm 2026-11-23; AD-FIX F2 +2 (listLineReads, setApproval); S24 +5 voice / line-read tools; Step 3 +11 technical-script tools; Step 2 readScriptAgain +1; gpu-smoke-fixes-2 saveProjectToCloud +1; gpu-activity cancelGpuJob +1; gpu-test-holes lookAtPicture +1; ad-takes-drawer showTakesDrawer +1; GRID 4e appended listModels; TOOLS-G3 readToolEngines + TOOLS-D2 addToolCard + makeToolCard; TOOLS-H4 +4 after that; REPORTS-C reportBug +1; TOOLS-AD5 setToolCard +1; TOOLS-AD6 readToolCards +1 ; AD-DOOR-1 +9 canvas card tools ; AD-DOOR-2 +17 ; AD-DOOR-3 +10 ; Job 1 Bible-on-canvas +2 ; Job 2 pickLocationRoom +1 ; Job 3 Coverage & Blocking +2 ; clip-move moveClips +1 ; clip-relink relinkShotClip +1 // canvas doors appended readCanvas + cropOnCanvas + exportShotAudio (+3) ; muybridge-holes appended deleteBinItem +1 (openSettings removed by owner) ; LTX citizens +2 listGpuTools / checkClipTakes ; Training Studio +4 ; Make box p2 +2 (fillMakeBox, readMakeBox) ; Training captionTrainingClips +1 ; Project LoRAs +3; Long trainings +continueTraining 2026-11-19; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        for (const page of AD_PAGES) for (const k of ['showBinItem', 'renameBinItem']) {
            expect(toolsFor(page).some((t) => t.key === k), `${k} on ${page}`).toBe(true);
        }
        expect(rename.classification).toBe('reversible');
        expect(show.classification).toBe('reversible');
    });
    it('checked: rename is self-checked (renameBinAsset reads the name back), show is look-only', () => {
        expect(CONFIRMS.renameBinItem).toBeTruthy();
        expect(LOOK_ONLY_TOOLS.has('showBinItem')).toBe(true);
    });
    it('one action, two doors: the tools call the Bin\'s own functions, never updateBinAsset', () => {
        const src = readFileSync('src/lib/assistant-director/ad-bin-tools.ts', 'utf8');
        expect(src).toMatch(/renameBinAsset\(/);
        expect(src).toMatch(/openBinQuickLook\(/);
        expect(src).not.toMatch(/updateBinAsset/);
    });
});

describe('renameBinItem → the name the Bin shows', () => {
    it('renames by id (never position); the other item is untouched; the result says names, no id', async () => {
        const r = await rename.run({ id: 'ba-1730000000000-abc123', name: '  Rooftop night  ' }, ctx);
        expect(r.ok).toBe(true);
        expect(label('ba-1730000000000-abc123')).toBe('Rooftop night');
        expect(label('ba-249f8301-195')).toBe('Diner wide');
        expect(r.message).toContain('"Rooftop push-in"');
        expect(r.message).toContain('"Rooftop night"');
        expect(r.message).not.toMatch(/ba-/);
        expect((r.data as { name: string }).name).toBe('Rooftop night');
    });
    it('the Bin card shows the new name', async () => {
        usePipelineUIStore.getState().setShowBin(true);
        await mount();
        await act(async () => { await rename.run({ id: 'ba-249f8301-195', name: 'Diner night' }, ctx); });
        await flush();
        const card = host.querySelector('[data-asset-id="ba-249f8301-195"] .bin-asset-card__label');
        expect(card?.textContent).toContain('Diner night');
    });
    it('same name = nothing changed, said plainly', async () => {
        const r = await rename.run({ id: 'ba-249f8301-195', name: 'Diner wide' }, ctx);
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/already/);
    });
    it('empty name / unknown id → the real reason, never a generic error', async () => {
        const a = await rename.run({ id: 'ba-249f8301-195', name: '   ' }, ctx);
        expect(a.ok).toBe(false);
        expect(a.message).toMatch(/empty name/);
        expect(label('ba-249f8301-195')).toBe('Diner wide');
        const b = await rename.run({ id: 'ba-nope-1', name: 'X' }, ctx);
        expect(b.ok).toBe(false);
        expect(b.message).toMatch(/no Bin item/);
    });
    it('target check: a wrong Bin id stops before running, pointing at listBin', () => {
        expect(checkTargets('renameBinItem', { id: 'ba-249f8301-195', name: 'x' })).toBeNull();
        expect(checkTargets('renameBinItem', { id: 'ba-gone-12', name: 'x' })).toMatch(/Bin item.*listBin/);
        expect(checkTargets('showBinItem', { id: 'ba-gone-12' })).toMatch(/Bin item.*listBin/);
    });
});

describe('showBinItem → the SAME viewer as a double-click', () => {
    it('opens Quick Look on that item (by id), never the Bin itself (bin-viewer-top); the result names it, no id', async () => {
        await mount();
        // The tool reads the viewer back from the screen (H-RUN-8), so React must render WHILE it waits — run it
        // outside act and let act flush the drawer's render.
        const pending = show.run({ id: 'ba-249f8301-195' }, ctx);
        await act(async () => { await new Promise((res) => setTimeout(res, 150)); });
        const r = await pending;
        await flush();
        expect(r.ok, r.message).toBe(true);
        expect(usePipelineUIStore.getState().showBin).toBe(false);
        expect(current()).toBe('ba-249f8301-195');
        expect(r.message).toContain('"Diner wide"');
        expect(r.message).not.toMatch(/ba-/);
    });
    it('matches what a double-click on the card shows (same list, same start)', async () => {
        usePipelineUIStore.getState().setShowBin(true);
        await mount();
        await flush();
        const card = host.querySelector('[data-asset-id="ba-1730000000000-abc123"]') as HTMLElement;
        await act(async () => { card.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
        await flush();
        const byDoubleClick = shown.at(-1)!;
        await act(async () => { root!.render(<Harness key="again" />); });
        shown.length = 0;
        await act(async () => { await show.run({ id: 'ba-1730000000000-abc123' }, ctx); });
        await flush();
        const byAD = shown.at(-1)!;
        expect(byAD.ids).toEqual(byDoubleClick.ids);
        expect(byAD.startIndex).toBe(byDoubleClick.startIndex);
    });
    it('no Bin on screen → the real reason (ok:false), never a fake "showing it"', async () => {
        const r = await show.run({ id: 'ba-249f8301-195' }, ctx);
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/Bin is not available/);
    });
});
