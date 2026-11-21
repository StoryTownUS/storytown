// @vitest-environment jsdom
/* Bible on the canvas — live bugs (head dev + owner, 2026-11-09):
   1. "Put on canvas" landed OFF-SCREEN (freeSpot stepped down past a whole column of cards) → now inside the view, selected, toast.
   2. Right-click → New character → name + Enter → card stuck on "Name the new character" (the canvas dropped the card's
      updateNodeData 'replace' — bibleNode wasn't in TOOL_CARD_TYPES) while the entry WAS made → duplicate risk.
   3. Clearing a character's Look silently kept the old words (updateCharacter skipped an empty physicalDescription). */
import './helpers/rf-jsdom-shim';
import React from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { ReactFlowProvider } from '@xyflow/react';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() }));
vi.mock('@/hooks/use-app-toast', () => ({ appToast: toast }));
vi.mock('@/hooks/use-media-url', () => ({ useMediaUrl: () => null, useThumbUrl: () => null }));
vi.mock('@/components/ImageEditor', () => ({ ImageEditor: () => null }));

import { useProjectStore } from '@/stores/project-store';
import * as bibleActions from '@/lib/bible-actions';
import { registerCanvasCardDoors, type CanvasCardDoors } from '@/components/vpb/ltx/muybridge-handle';
import { freeSpot } from '@/components/vpb/new-picture';
import { isToolCardDataWrite } from '@/components/vpb/tool-card-data-write';
import BibleShelf from '@/components/vpb/BibleShelf';
import BibleCardNode from '@/components/vpb/BibleCardNode';
import MuybridgeNodeGraph from '@/components/vpb/MuybridgeNodeGraph';
import type { BibleEntity } from '@/lib/schema';

beforeAll(() => {
    const g = globalThis as unknown as { ResizeObserver?: unknown };
    if (!g.ResizeObserver) g.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
});

const ent = (id: string, type: BibleEntity['type'], name: string, extra: Partial<BibleEntity> = {}): BibleEntity =>
    ({ id, type, name, description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0, ...extra } as BibleEntity);
function setBible(list: BibleEntity[]) {
    useProjectStore.setState({ project: { id: 'p1', name: 'Film', bibleEntities: list, concepts: [], selectedConceptId: null, binAssets: [], scenes: [], shotRows: [] } as never });
}
const bible = () => useProjectStore.getState().project!.bibleEntities;

let host: HTMLElement; let root: Root | null = null;
function mount(el: React.ReactElement) { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); act(() => { root!.render(el); }); }
beforeEach(() => { registerCanvasCardDoors(null); setBible([]); Object.values(toast).forEach((f) => f.mockReset()); });
afterEach(() => { act(() => { root?.unmount(); }); root = null; registerCanvasCardDoors(null); document.body.innerHTML = ''; });

async function type(input: HTMLInputElement, value: string) {
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
}

describe('bug 1 — a card with no drop point lands IN the view', () => {
    const column = Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, position: { x: 0, y: i * 300 }, measured: { width: 480, height: 280 } }));
    const view = { x: -600, y: 0, w: 1800, h: 900 };
    it('a column of cards under the centre: the free spot is inside the view, not below the whole column', () => {
        const p = freeSpot({ x: 0, y: 300 }, column, 480, 240, view);
        expect(p.x).toBeGreaterThanOrEqual(view.x); expect(p.x + 480).toBeLessThanOrEqual(view.x + view.w);
        expect(p.y).toBeGreaterThanOrEqual(view.y); expect(p.y + 240).toBeLessThanOrEqual(view.y + view.h);
        expect(column.some((n) => n.position.x < p.x + 480 && n.position.x + 480 > p.x && n.position.y < p.y + 240 && n.position.y + 280 > p.y)).toBe(false);
        // the old rule (no view) walked below every card: off-screen
        expect(freeSpot({ x: 0, y: 300 }, column, 480, 240).y).toBeGreaterThan(8000);
    });
    it('nothing free in view → BESIDE the card in the way, never on top of it (Maya on the Grade card, 2026-11-09)', () => {
        const small = { x: 0, y: 0, w: 800, h: 500 };
        const full = [{ id: 'grade', position: { x: 0, y: 0 }, measured: { width: 800, height: 500 } }];
        const p = freeSpot({ x: 100, y: 100 }, full, 480, 240, small);
        expect(full.some((n) => n.position.x < p.x + 480 && n.position.x + 800 > p.x && n.position.y < p.y + 240 && n.position.y + 500 > p.y)).toBe(false);
        expect(p).toEqual({ x: 824, y: 0 }); // right of the Grade card, top-aligned with it
    });
    it('the canvas door measures the view (Bin drawer excluded) and passes it to freeSpot; the placed card is selected', async () => {
        const { readFileSync } = await import('node:fs');
        const src = readFileSync(`${process.cwd()}/src/components/vpb/MuybridgeNodeGraph.tsx`, 'utf8');
        expect(src).toContain("document.querySelector('.bin-drawer--open')");
        expect(src).toMatch(/visibleSpot\(asked, centre, liveNodes\(\) as CardBox\[\], cw, ch, view\)/);
        expect(src).toMatch(/const placeBibleCard[\s\S]{0,700}selected: true/);
    });
    it('shelf "Put on canvas" → the toast says "Sal is on the canvas."', () => {
        setBible([ent('c1', 'character', 'Sal')]);
        registerCanvasCardDoors({ putBibleEntry: vi.fn(() => ({ ok: true, cardId: 'bible-1' })) } as unknown as CanvasCardDoors);
        mount(<BibleShelf />);
        act(() => { [...host.querySelectorAll('button')].find((b) => b.textContent === 'Put on canvas')!.click(); });
        expect(toast.success).toHaveBeenCalledWith('Sal is on the canvas.', expect.any(String));
    });
});

describe('bug 2 — New character: Enter / Create makes the entry ONCE and the card shows it', () => {
    it('the canvas keeps a Bible card\'s own data write (was dropped as a React Flow echo)', () => {
        const data = { kind: 'character', entityId: null };
        const current = [{ id: 'bible-1', type: 'bibleNode', data }];
        expect(isToolCardDataWrite({ id: 'bible-1', type: 'bibleNode', data: { ...data, entityId: 'c1' } }, current)).toBe(true);
        expect(isToolCardDataWrite({ id: 'bible-1', type: 'bibleNode', data }, current)).toBe(false);
    });

    const noop = () => {};
    const props = {
        orderedShots: [], motionStates: [], transitionStates: [], chainBreaks: new Set<number>(),
        cssAspect: '16 / 9', transferSourceIndex: null, performanceVideos: {}, generatingPerfTransfer: {},
        onUpdateMotion: noop, onGenerate: noop, onRetake: noop, onGenerateVoice: noop, onGenerateSfx: noop,
        onGenerateTalkingHead: noop, onFocus: noop, onStartTransfer: noop, onApplyTransfer: noop,
        onApplyTransferAll: noop, onDuplicate: noop, onRemove: noop, onPerformanceUpload: noop,
        onPerformanceRemove: noop, onGeneratePerfTransfer: noop, onToggleChainBreak: noop, onReorder: noop,
    } as unknown as React.ComponentProps<typeof MuybridgeNodeGraph>;

    async function newCharacterCard(): Promise<HTMLElement> {
        const pane = host.querySelector('.react-flow__pane') as HTMLElement;
        act(() => { pane.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 200 })); });
        const item = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('New character'));
        expect(item, 'right-click menu has New character').toBeTruthy();
        await act(async () => { item!.click(); });
        await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
        const cards = [...host.querySelectorAll('.bible-card')] as HTMLElement[];
        return cards[cards.length - 1];
    }

    it('inside the real canvas: type "Rosa Test" + Enter → one entry, the card shows it; same name again → refused on the card', async () => {
        mount(<MuybridgeNodeGraph {...props} />);
        const card = await newCharacterCard();
        expect(card.textContent).toContain('Name the new character');
        expect(card.querySelector('.tool-card__go')!.textContent).toBe('Create');
        const input = card.querySelector('input') as HTMLInputElement;
        await type(input, 'Rosa Test');
        await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
        await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
        expect(bible().filter((e) => e.name === 'Rosa Test')).toHaveLength(1);
        const shown = host.querySelector('.bible-card')!;
        expect(shown.textContent).not.toContain('Name the new character');
        expect(shown.textContent).toContain('Rosa Test');

        // a second card, same name, the Create button → plain refusal ON the card, nothing new made
        const second = await newCharacterCard();
        await type(second.querySelector('input') as HTMLInputElement, 'rosa test');
        await act(async () => { (second.querySelector('.tool-card__go') as HTMLButtonElement).click(); });
        expect(second.querySelector('[role="alert"]')!.textContent).toMatch(/already a character called "rosa test"/);
        expect(bible().filter((e) => e.name.toLowerCase() === 'rosa test')).toHaveLength(1);
    });

    it('Create with an empty name → refusal on the card in plain words', async () => {
        mount(<ReactFlowProvider><BibleCardNode {...({ id: 'bible-1', data: { kind: 'location', entityId: null } } as never)} /></ReactFlowProvider>);
        await act(async () => { (host.querySelector('.tool-card__go') as HTMLButtonElement).click(); });
        expect(host.querySelector('[role="alert"]')!.textContent).toBe('Give the location a name first — nothing was made.');
        expect(bible()).toHaveLength(0);
    });
});

describe('bug 3 — clearing the Look saves (or says why not)', () => {
    it('bible-actions: an empty look clears physicalDescription', () => {
        setBible([ent('c1', 'character', 'Sal', { physicalDescription: 'tall, scar' })]);
        bibleActions.updateCharacter('c1', { appearance: { hair: '' } as never });
        expect(bible()[0].physicalDescription).toBe('');
        bibleActions.updateCharacter('c1', { appearance: { gender: 'female' } as never }); // no look sent → untouched
        expect(bible()[0].physicalDescription).toBe('');
    });
    const card = () => <ReactFlowProvider><BibleCardNode {...({ id: 'bible-1', data: { kind: 'character', entityId: 'c1' } } as never)} /></ReactFlowProvider>;
    async function clearLook() {
        const look = [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Look'))!;
        await act(async () => { look.click(); });
        const input = host.querySelector('input') as HTMLInputElement;
        await type(input, '');
        await act(async () => { input.blur(); input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
    }
    it('on the card: clear the Look → the Bible holds no look, no error', async () => {
        setBible([ent('c1', 'character', 'Sal', { physicalDescription: 'tall, scar' })]);
        mount(card());
        await clearLook();
        expect(bible()[0].physicalDescription).toBe('');
        expect(toast.error).not.toHaveBeenCalled();
    });
    it('a save that does not land → a loud toast, never a silent old value', async () => {
        setBible([ent('c1', 'character', 'Sal', { physicalDescription: 'tall, scar' })]);
        const spy = vi.spyOn(bibleActions, 'updateCharacter').mockImplementation(() => {});
        mount(card());
        await clearLook();
        spy.mockRestore();
        expect(toast.error).toHaveBeenCalledWith('Look not changed', expect.stringMatching(/didn't take the new look/), 'muybridge');
    });
});
