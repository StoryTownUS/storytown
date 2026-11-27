// @vitest-environment jsdom
/* NEW PICTURE — one landing, two doors (owner 2026-11-09: "making an image is a starting point in the canvas").
   - landNewPicture: Bin item (durable MediaKey) + a picture card on the canvas when it is open, never stacked.
   - the hand door: canvas right-click / Bin empty-grid right-click → "New picture" → the Image tool EMPTY on Generate.
   - the AD door: generateImage lands through the SAME landNewPicture; Bin-only + a plain line when Muybridge is closed. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';

const putMediaToBin = vi.fn(async (_b: Blob, _m: { mediaKey: string }) => 'ba-1');
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: (b: Blob, m: { mediaKey: string }) => putMediaToBin(b, m) }));
vi.mock('@/lib/image-make', () => ({
    makePicture: vi.fn(async () => ({ url: 'https://example.test/pic.png' })),
    pickedImageEngine: () => ({ providerId: 'fal', modelId: 'm', modelName: 'Some Engine', local: false }),
}));
vi.mock('@/components/image-editor-providers', () => ({ getEditorProviderOptions: () => [] }));
// MONEY-GRID: the AD's picture engine comes from the one decider (picture-cell) — this test is about the landing.
vi.mock('@/lib/image-tools/picture-cell', () => ({
    pictureCell: () => ({ engine: { providerId: 'fal', modelId: 'm', modelName: 'Some Engine', local: false }, cellId: 'fal|m', words: 'Some Engine · via fal.ai', usd: 0.1, listed: false }),
    assertRanCell: () => {},
    makeImageSend: (aspectRatio?: string) => ({ aspectRatio: aspectRatio ?? '16:9', resolution: '2K' }),
    makeImageCell: (_w: unknown, aspectRatio?: string) => ({ cell: { engine: { providerId: 'fal', modelId: 'm', modelName: 'Some Engine', local: false }, cellId: 'fal|m', words: 'Some Engine · via fal.ai', usd: 0.1, listed: false }, send: { aspectRatio: aspectRatio ?? '16:9', resolution: '2K' }, text: null }),
}));
vi.mock('@/components/ImageEditor', () => ({ ImageEditor: () => null }));

import { freeSpot, landNewPicture } from '@/components/vpb/new-picture';
import NewPictureTool from '@/components/vpb/NewPictureTool';
import GraphContextMenu from '@/components/vpb/GraphContextMenu';
import BinContextMenu from '@/components/vpb/BinContextMenu';
import { registerCanvasCardDoors, type CanvasCardDoors } from '@/components/vpb/ltx/muybridge-handle';
import { useProjectStore } from '@/stores/project-store';
import { getADTool } from '@/lib/assistant-director/ad-tools';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function fakeDoors() {
    const putBinAsset = vi.fn(() => ({ ok: true as const, cardId: 'import-bin-9' }));
    registerCanvasCardDoors({ putBinAsset } as unknown as CanvasCardDoors);
    return putBinAsset;
}

beforeEach(() => {
    putMediaToBin.mockClear();
    registerCanvasCardDoors(null);
    useProjectStore.setState({ project: { id: 'p1', binAssets: [] } as never });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['x'], { type: 'image/png' }))));
    URL.createObjectURL = vi.fn(() => 'blob:display-only');
});
afterEach(() => { registerCanvasCardDoors(null); vi.unstubAllGlobals(); document.body.innerHTML = ''; });

describe('freeSpot — never stacked on another card', () => {
    it('keeps an empty spot', () => expect(freeSpot({ x: 10, y: 20 }, [])).toEqual({ x: 10, y: 20 }));
    it('steps below every card it hits, ignoring groups', () => {
        const nodes = [
            { id: 'g', type: 'groupNode', position: { x: 0, y: 0 }, width: 2000, height: 2000 },
            { id: 'a', position: { x: 0, y: 0 }, measured: { width: 300, height: 200 } },
            { id: 'b', position: { x: 50, y: 224 }, measured: { width: 300, height: 100 } },
        ];
        expect(freeSpot({ x: 10, y: 10 }, nodes)).toEqual({ x: 10, y: 348 });
    });
});

describe('landNewPicture — card + Bin through ONE function', () => {
    it('canvas open: Bin item with a durable key, then a card at the spot asked to be free', async () => {
        const put = fakeDoors();
        const r = await landNewPicture(new Blob(['x']), { mediaKey: 'new-pic:p1:t1', type: 'gen', label: 'New picture' }, { x: 5, y: 6 });
        expect(putMediaToBin.mock.calls[0][1].mediaKey).toBe('new-pic:p1:t1');
        expect(put).toHaveBeenCalledWith('ba-1', { x: 5, y: 6, free: true });
        expect(r).toEqual({ binAssetId: 'ba-1', label: 'New picture', cardId: 'import-bin-9', canvasOpen: true });
    });
    it('no spot (Bin door) → near the view centre, still free', async () => {
        const put = fakeDoors();
        await landNewPicture(new Blob(['x']), { mediaKey: 'new-pic:p1:t2', type: 'gen', label: 'N' });
        expect(put).toHaveBeenCalledWith('ba-1', { free: true });
    });
    it('canvas closed → Bin only, no card', async () => {
        const r = await landNewPicture(new Blob(['x']), { mediaKey: 'new-pic:p1:t3', type: 'gen', label: 'N' });
        expect(r.cardId).toBeNull();
        expect(r.canvasOpen).toBe(false);
        expect(putMediaToBin).toHaveBeenCalledTimes(1);
    });
});

describe('the hand door — the Image tool EMPTY on Generate', () => {
    it('opens with no source picture, in describe (Generate) mode', () => {
        const el = NewPictureTool({ onClose: () => {} }) as React.ReactElement<Record<string, unknown>>;
        expect(el.props.sourceUrl).toBe('');
        expect(el.props.initialMode).toBe('describe');
    });
    it('closing without a result lands nothing', () => {
        const onClose = vi.fn();
        const el = NewPictureTool({ onClose }) as React.ReactElement<{ onClose: () => void }>;
        el.props.onClose();
        expect(onClose).toHaveBeenCalled();
        expect(putMediaToBin).not.toHaveBeenCalled();
    });
    it('a result lands at the right-click spot with a durable new-pic key (never blob:)', async () => {
        const put = fakeDoors();
        const onClose = vi.fn();
        const el = NewPictureTool({ at: { x: 40, y: 50 }, onClose }) as React.ReactElement<{ onResult: (u: string, m?: unknown) => Promise<void> }>;
        await el.props.onResult('data:image/png;base64,AAAA', {});
        const key = putMediaToBin.mock.calls[0][1].mediaKey;
        expect(key).toMatch(/^new-pic:p1:/);
        expect(put).toHaveBeenCalledWith('ba-1', { x: 40, y: 50, free: true });
        expect(onClose).toHaveBeenCalled();
    });

    it('canvas right-click menu has "New picture" and hands it the click spot', async () => {
        const onNewPicture = vi.fn();
        const host = document.createElement('div'); document.body.appendChild(host);
        const noop = () => {};
        await act(async () => {
            createRoot(host).render(<GraphContextMenu menu={{ x: 1, y: 2, flowX: 300, flowY: 400 }} onNewPicture={onNewPicture}
                onAddOutput={noop} onAddPrompt={noop} onAddSticky={noop} onAddEmotion={noop} onAddFx={noop} onAddTransition={noop} onClose={noop} />);
        });
        const btn = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'New picture');
        expect(btn).toBeTruthy();
        await act(async () => { btn!.click(); });
        expect(onNewPicture).toHaveBeenCalledWith(300, 400);
    });

    it('Bin empty-grid menu has "New picture"', async () => {
        const onNewPicture = vi.fn();
        const host = document.createElement('div'); document.body.appendChild(host);
        const noop = () => {};
        await act(async () => {
            createRoot(host).render(<BinContextMenu x={1} y={2} asset={null} onNewPicture={onNewPicture} onClose={noop}
                onQuickLook={noop} onSendToCanvas={noop} onDownload={noop} onGetInfo={noop} onDelete={noop} folders={[]} onMoveToFolder={noop} />);
        });
        const btn = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'New picture');
        expect(btn).toBeTruthy();
        await act(async () => { btn!.click(); });
        expect(onNewPicture).toHaveBeenCalled();
    });
});

describe('the AD door — generateImage lands through the SAME function', () => {
    it('canvas open → a card on the canvas + Bin; the line names the card id', async () => {
        const put = fakeDoors();
        const r = await getADTool('generateImage')!.run({ prompt: 'a red door at night' });
        expect(r.ok).toBe(true);
        expect(putMediaToBin.mock.calls[0][1].mediaKey).toMatch(/^ad-gen:p1:/);
        expect(put).toHaveBeenCalledWith('ba-1', { free: true });
        expect(r.message).toContain('card import-bin-9');
        expect(r.message).toContain('Bin');
        expect((r.data as { cardId?: string }).cardId).toBe('import-bin-9');
    });
    it('canvas closed → Bin only, says so plainly', async () => {
        const r = await getADTool('generateImage')!.run({ prompt: 'a red door at night' });
        expect(r.ok).toBe(true);
        expect(r.message).toContain('Bin');
        expect(r.message).toMatch(/open Muybridge to put it on the canvas/);
        expect((r.data as { cardId?: string }).cardId).toBeUndefined();
    });
});
