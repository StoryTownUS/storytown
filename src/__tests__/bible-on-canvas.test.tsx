// @vitest-environment jsdom
/* BIBLE ON THE CANVAS (Job 1, owner 2026-11-09) — one record, two views.
   The shelf lists the real Bible; a card holds ONLY { kind, entityId } and shows the live entry; created on the canvas =
   a real Bible entry; a removed entry says so plainly; Remove from canvas keeps the entry; the AD runs the same functions. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ReactFlowProvider } from '@xyflow/react';

vi.mock('@/components/ImageEditor', () => ({ ImageEditor: () => null }));
vi.mock('@/hooks/use-media-url', () => ({ useMediaUrl: () => null, useThumbUrl: () => null }));

import { useProjectStore } from '@/stores/project-store';
import * as bibleActions from '@/lib/bible-actions';
import { registerCanvasCardDoors, type CanvasCardDoors } from '@/components/vpb/ltx/muybridge-handle';
import { newBibleEntry, putBibleEntryOnCanvas, bibleReferenceOf, BIBLE_DRAG_MIME } from '@/components/vpb/bible-canvas';
import BibleShelf, { shelfLists } from '@/components/vpb/BibleShelf';
import BibleCardNode from '@/components/vpb/BibleCardNode';
import NewPictureTool from '@/components/vpb/NewPictureTool';
import GraphContextMenu from '@/components/vpb/GraphContextMenu';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import type { BibleEntity } from '@/lib/schema';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ent = (id: string, type: BibleEntity['type'], name: string, extra: Partial<BibleEntity> = {}): BibleEntity =>
    ({ id, type, name, description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0, ...extra } as BibleEntity);

function setBible(list: BibleEntity[]) {
    useProjectStore.setState({ project: { id: 'p1', name: 'Film', bibleEntities: list, concepts: [], selectedConceptId: null, binAssets: [], scenes: [], shotRows: [] } as never });
}
const bible = () => useProjectStore.getState().project!.bibleEntities;

/** A fake canvas behind the SAME door the real one registers: cards by id, data exactly as placed. */
function fakeCanvas() {
    const cards = new Map<string, { id: string; type: string; data: Record<string, unknown> }>();
    let n = 0;
    const doors = {
        putBibleEntry: vi.fn((kind, entityId) => { const id = `bible-${++n}`; cards.set(id, { id, type: 'bibleNode', data: { kind, entityId } }); return { ok: true as const, cardId: id }; }),
        remove: vi.fn((id: string) => { cards.delete(id); return { ok: true as const }; }),
        read: (id: string) => cards.get(id) ?? null,
        openNewPicture: vi.fn(),
    };
    registerCanvasCardDoors(doors as unknown as CanvasCardDoors);
    return { doors, cards };
}

let root: Root | null = null; let host: HTMLDivElement;
function mount(el: React.ReactElement) { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); act(() => { root!.render(el); }); }
const card = (entityId: string | null, kind = 'character') =>
    React.createElement(ReactFlowProvider, null, React.createElement(BibleCardNode as unknown as React.FC<Record<string, unknown>>, { id: 'bible-1', data: { kind, entityId } }));
const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);

beforeEach(() => { registerCanvasCardDoors(null); setBible([]); });
afterEach(() => { if (root) act(() => root!.unmount()); root = null; registerCanvasCardDoors(null); document.body.innerHTML = ''; });

describe('the shelf lists the REAL Bible', () => {
    it('characters · locations · props from project bibleEntities; wardrobe shows on the character', () => {
        setBible([ent('c1', 'character', 'Sal', { wardrobe: 'grey overcoat' }), ent('l1', 'location', 'The diner'), ent('o1', 'object', 'Umbrella'), ent('n1', 'note' as never, 'A note')]);
        const lists = shelfLists(bible());
        expect(lists.character.map((e) => e.id)).toEqual(['c1']);
        expect(lists.location.map((e) => e.id)).toEqual(['l1']);
        expect(lists.object.map((e) => e.id)).toEqual(['o1']);
        mount(React.createElement(BibleShelf));
        const text = host.textContent ?? '';
        expect(text).toContain('Characters · 1');
        expect(text).toContain('Wardrobe: grey overcoat');
        expect(text).toContain('The diner');
        expect(text).not.toContain('Wardrobe ·'); // wardrobe is never its own list
    });
    it('drag carries ONLY { kind, entityId }', () => {
        setBible([ent('c1', 'character', 'Sal')]);
        mount(React.createElement(BibleShelf));
        const set = vi.fn();
        const item = host.querySelector('.bible-shelf__item')!;
        const ev = new Event('dragstart', { bubbles: true }) as unknown as DragEvent;
        Object.defineProperty(ev, 'dataTransfer', { value: { setData: set, effectAllowed: '' } });
        act(() => { item.dispatchEvent(ev as unknown as Event); });
        expect(set).toHaveBeenCalledWith(BIBLE_DRAG_MIME, JSON.stringify({ kind: 'character', entityId: 'c1' }));
    });
});

describe('a card holds only the id and shows the live entry', () => {
    it('put on canvas → the card data is exactly { kind, entityId } (no name, no picture, no blob:)', () => {
        setBible([ent('c1', 'character', 'Sal', { imageUrl: 'blob:x', media: { imageRef: 'bible:p1:c1' } as never })]);
        const { doors, cards } = fakeCanvas();
        const r = putBibleEntryOnCanvas('c1');
        expect(r.ok).toBe(true);
        expect(doors.putBibleEntry).toHaveBeenCalledWith('character', 'c1', { free: true });
        const data = cards.get((r as { cardId: string }).cardId)!.data;
        expect(Object.keys(data).sort()).toEqual(['entityId', 'kind']);
        expect(JSON.stringify(data)).not.toContain('blob:');
    });
    it('the real canvas places the same shape (source contract) and both doors reach placeBibleCard', () => {
        const src = readFileSync(join(__dirname, '..', 'components', 'vpb', 'MuybridgeNodeGraph.tsx'), 'utf8');
        expect(src).toContain('data: { kind: card.kind, entityId: card.entityId }');
        expect(src).toMatch(/getData\(BIBLE_DRAG_MIME\)[\s\S]{0,700}placeBibleCard\(/);
        expect(src).toMatch(/putBibleEntry: \(kind, entityId, at\) => \{[\s\S]{0,1200}placeBibleCard\(/);
    });
    it('edit in the Bible → the card shows it', () => {
        setBible([ent('c1', 'character', 'Sal')]);
        mount(card('c1'));
        expect(host.textContent).toContain('Sal');
        act(() => { bibleActions.updateCharacter('c1', { name: 'Salvatore' }); });
        expect(host.textContent).toContain('Salvatore');
    });
    it('entry removed from the Bible → a plain line, no crash', () => {
        setBible([]);
        mount(card('gone', 'character'));
        expect(host.textContent).toContain('This character was removed from the Story Bible.');
    });
    it('Remove from canvas removes the CARD only — the entry stays', () => {
        setBible([ent('c1', 'character', 'Sal')]);
        const { doors } = fakeCanvas();
        mount(card('c1'));
        act(() => { button('Remove from canvas')!.click(); });
        expect(doors.remove).toHaveBeenCalledWith('bible-1');
        expect(bible().some((e) => e.id === 'c1')).toBe(true);
    });
});

describe('created on the canvas = a REAL Bible entry', () => {
    it('newBibleEntry uses bible-actions add* and the entry is in the project Bible', () => {
        const spy = vi.spyOn(bibleActions, 'addCharacter');
        const e = newBibleEntry('character', '  Sal ');
        expect(spy).toHaveBeenCalledTimes(1);
        expect(bible().find((x) => x.id === e.id)).toMatchObject({ type: 'character', name: 'Sal' });
        spy.mockRestore();
        expect(newBibleEntry('object', 'Umbrella').type).toBe('object');
        expect(newBibleEntry('location', 'The diner').type).toBe('location');
    });
    it('empty name → plain refusal, nothing made; same name twice → refused', () => {
        expect(() => newBibleEntry('character', '   ')).toThrow('Give the character a name first — nothing was made.');
        expect(bible()).toHaveLength(0);
        newBibleEntry('character', 'Sal');
        expect(() => newBibleEntry('character', 'sal')).toThrow(/already a character called "sal"/);
        expect(bible()).toHaveLength(1);
    });
    it('the canvas card asks for the name inline; Enter makes the entry', () => {
        mount(card(null));
        const input = host.querySelector('input')!;
        act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
        expect(host.textContent).toContain('Give the character a name first — nothing was made.');
        expect(bible()).toHaveLength(0);
    });
    it('the shared builder: BibleStudio\'s add buttons use bible-new-entry too (one shape)', () => {
        const src = readFileSync(join(__dirname, '..', 'components', 'bible', 'BibleStudio.tsx'), 'utf8');
        expect(src).toContain('newCharacterBible()');
        expect(src).toContain('newLocationBible(environment)');
        expect(src).toContain('newPropBible()');
    });
});

describe('AD doors = the same functions', () => {
    it('newBibleOnCanvas → newBibleEntry + the canvas putBibleEntry; read back by id', async () => {
        const { doors } = fakeCanvas();
        const r = await getADTool('newBibleOnCanvas')!.run({ kind: 'prop', name: 'Umbrella' });
        expect(r.ok).toBe(true);
        const e = bible().find((x) => x.name === 'Umbrella')!;
        expect(e.type).toBe('object');
        expect(doors.putBibleEntry).toHaveBeenCalledWith('object', e.id, { free: true });
    });
    it('putBibleOnCanvas finds by name, refuses an unknown one, and says when the canvas is closed', async () => {
        setBible([ent('c1', 'character', 'Sal')]);
        expect((await getADTool('putBibleOnCanvas')!.run({ name: 'Sal' })).message).toMatch(/isn't open/);
        const { doors } = fakeCanvas();
        const r = await getADTool('putBibleOnCanvas')!.run({ name: 'sal' });
        expect(r.ok).toBe(true);
        expect(doors.putBibleEntry).toHaveBeenCalledWith('character', 'c1', { free: true });
        expect((await getADTool('putBibleOnCanvas')!.run({ name: 'Deke' })).ok).toBe(false);
    });
    it('the AD source calls the shared functions, never a copy', () => {
        const src = readFileSync(join(__dirname, '..', 'lib', 'assistant-director', 'ad-bible-canvas-tools.ts'), 'utf8');
        expect(src).toContain('newBibleEntry(kind,');
        expect(src).toContain('putBibleEntryOnCanvas(entityId, at)');
        expect(src).not.toMatch(/addBibleEntity|addCharacter\(/);
    });
});

describe('cable out: New picture with the entry as a reference', () => {
    it('the reference is the saved MediaKey, never a blob: URL', () => {
        setBible([ent('c1', 'character', 'Sal', { imageUrl: 'blob:x', media: { imageRef: 'bible:p1:c1' } as never }), ent('c2', 'character', 'Deke')]);
        expect(bibleReferenceOf('c1')).toEqual({ mediaKey: 'bible:p1:c1', label: 'Sal' });
        expect(() => bibleReferenceOf('c2')).toThrow(/no saved picture/);
    });
    it('the card button opens New picture beside it with the reference', () => {
        setBible([ent('c1', 'character', 'Sal', { media: { imageRef: 'bible:p1:c1' } as never })]);
        const { doors } = fakeCanvas();
        mount(card('c1'));
        act(() => { button('New picture with Sal')!.click(); });
        expect(doors.openNewPicture).toHaveBeenCalledWith(undefined, [{ mediaKey: 'bible:p1:c1', label: 'Sal' }]);
    });
    it('NewPictureTool hands refs to the Image tool\'s own References door (contextPanel.refs)', () => {
        const el = NewPictureTool({ refs: [{ mediaKey: 'bible:p1:c1', label: 'Sal' }], onClose: () => {} }) as React.ReactElement<{ contextPanel?: { refs?: unknown }; label?: string }>;
        expect(el.props.contextPanel?.refs).toEqual([{ mediaKey: 'bible:p1:c1', label: 'Sal' }]);
        expect(el.props.label).toBe('New picture with Sal');
        expect((NewPictureTool({ onClose: () => {} }) as React.ReactElement<{ contextPanel?: unknown }>).props.contextPanel).toBeUndefined();
    });
});

describe('the canvas right-click', () => {
    const base = { onAddOutput: vi.fn(), onAddPrompt: vi.fn(), onAddSticky: vi.fn(), onAddEmotion: vi.fn(), onAddFx: vi.fn(), onAddTransition: vi.fn(), onClose: vi.fn() };
    it('empty canvas → New character / New location / New prop at the click spot', () => {
        const onNewBibleCard = vi.fn();
        mount(React.createElement(GraphContextMenu, { ...base, onNewBibleCard, menu: { x: 1, y: 2, flowX: 30, flowY: 40 } }));
        const items = [...document.body.querySelectorAll('button')];
        act(() => { items.find((b) => b.textContent?.includes('New prop'))!.click(); });
        expect(onNewBibleCard).toHaveBeenCalledWith('object', 30, 40);
        expect(items.some((b) => b.textContent?.includes('New character'))).toBe(true);
        expect(items.some((b) => b.textContent?.includes('New location'))).toBe(true);
    });
    it('a Bible card\'s menu says "Remove from canvas", not Delete', () => {
        mount(React.createElement(GraphContextMenu, { ...base, onDeleteNode: vi.fn(), menu: { x: 1, y: 2, flowX: 0, flowY: 0, nodeId: 'bible-1', nodeType: 'bibleNode' } }));
        const text = document.body.textContent ?? '';
        expect(text).toContain('Remove from canvas');
        expect(text).not.toMatch(/\bDelete\b/);
    });
});
