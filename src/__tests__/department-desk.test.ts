/* v1.12 — character breakdown (at-a-glance) + department desk operations.
   Run: npx vitest run src/__tests__/department-desk.test.ts */

import { describe, it, expect } from 'vitest';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { spansFromSelection } from '@/lib/shot-script-link';
import { resolveMarks, type BreakdownMark } from '@/lib/script-breakdown';
import {
    cueName, mentions, characterPresence, castNumbers, storyDayPerScene, storyDaysAcross, deptMarksByScene,
} from '@/lib/character-breakdown';
import {
    emptyBoard, normalizeBoard, makeItem, addItem, moveItem, removeItem, togglePick, addLook, removeLook,
    toggleScene, renameColumn, pickedCount, linkTitle, isImageAddress, tiltFor,
} from '@/lib/department-board';

const L = (id: string, type: ScreenplayLine['type'], text: string): ScreenplayLine => ({ id, type, text });
const LINES: ScreenplayLine[] = [
    L('h1', 'scene-heading', 'INT. CRT IMAGE - DAY'),
    L('a1', 'action', 'NOUS sits still, headphones on. HERMES runs through the image.'),
    L('h2', 'scene-heading', 'INT. LIBRARY - DAY'),
    L('a2', 'action', 'Nous pushes through the broken monitor, her jacket torn.'),
    L('c1', 'character', 'NOUS'),
    L('d1', 'dialogue', 'Give it back!'),
    L('c2', 'character', 'HERMES (V.O.)'),
    L('d2', 'dialogue', 'Make me. My mask is cracked.'),
    L('h3', 'scene-heading', 'EXT. CITY STREETS - NIGHT'),
    L('a3', 'action', 'Hermes alone. A crowd of readers.'),
];
const mark = (id: string, category: BreakdownMark['category'], lineIdx: number, words: string): BreakdownMark => {
    const at = LINES[lineIdx].text.indexOf(words);
    return { id, category, spans: spansFromSelection(LINES, lineIdx, at, lineIdx, at + words.length), createdAt: 1 };
};

describe('character at a glance', () => {
    it('cue names drop (V.O.) / (CONT\u2019D)', () => {
        expect(cueName('Hermes (V.O.)')).toBe('HERMES');
        expect(cueName("NOUS (CONT'D)")).toBe('NOUS');
    });
    it('mentions are whole words, any case', () => {
        expect(mentions('Hermes\u2019s smile', 'HERMES')).toBe(true);
        expect(mentions('Hermesian smile', 'Hermes')).toBe(false);
    });
    it('scenes = speaks or named in action; lines = their dialogue', () => {
        expect(characterPresence(LINES, 'Nous')).toEqual({ sceneIdx: [0, 1], lineCount: 1, firstSceneIdx: 0 });
        expect(characterPresence(LINES, 'Hermes')).toEqual({ sceneIdx: [0, 1, 2], lineCount: 1, firstSceneIdx: 0 });
    });
    it('scene numbers match the Bible strip: a heading without INT./EXT. folds into the next real scene', () => {
        const lines = [
            L('x1', 'scene-heading', 'INT. ROOM - DAY'), L('x2', 'action', 'Nous waits.'),
            L('x3', 'scene-heading', 'MONTAGE - THE EARTH CHANGES HANDS'), L('x4', 'action', 'Hermes runs.'),
            L('x5', 'scene-heading', 'EXT. FIELD - DAWN'), L('x6', 'action', 'Nous arrives.'),
        ];
        expect(characterPresence(lines, 'Hermes').sceneIdx).toEqual([1]);
        expect(characterPresence(lines, 'Nous').sceneIdx).toEqual([0, 1]);
        expect(storyDayPerScene(lines, { x1: 'Day 1', x3: 'Day 9', x5: 'Day 2' })).toEqual(['Day 1', 'Day 2']);
    });
    it('cast #1 = most scenes, then most lines, then first seen', () => {
        const c = castNumbers(LINES, ['Nous', 'Hermes', 'Nobody']);
        expect(c.get('HERMES')).toBe(1);
        expect(c.get('NOUS')).toBe(2);
        expect(c.has('NOBODY')).toBe(false);
    });
    it('story days come from the scene headings, in film order, no repeats', () => {
        const per = storyDayPerScene(LINES, { h1: 'Day 1', h2: 'Day 1', h3: 'Day 2' });
        expect(per).toEqual(['Day 1', 'Day 1', 'Day 2']);
        expect(storyDaysAcross(per, [0, 1, 2])).toEqual(['Day 1', 'Day 2']);
    });
    it('a Wardrobe/Makeup mark belongs to a character only if its line names them or is their dialogue', () => {
        const marks = [mark('w', 'wardrobe', 3, 'jacket torn'), mark('m', 'makeup', 7, 'mask is cracked'), mark('p', 'prop', 1, 'headphones')];
        const r = resolveMarks(marks, LINES);
        expect(deptMarksByScene(LINES, r, 'Nous').get(1)).toEqual({ wardrobe: ['jacket torn'], makeup: [] });
        expect(deptMarksByScene(LINES, r, 'Hermes').get(1)).toEqual({ wardrobe: [], makeup: ['mask is cracked'] });
        expect(deptMarksByScene(LINES, r, 'Hermes').get(0)).toBeUndefined(); // props aren't department marks
    });
});

describe('department desk', () => {
    it('starts with Look 1 (seeded from the card) and Inspiration', () => {
        const b = emptyBoard('headphones');
        expect(b.columns.map((c) => c.kind)).toEqual(['look', 'inspiration']);
        expect(b.columns[0].items[0].text).toBe('From the card: headphones');
    });
    it('cards move between columns and keep order', () => {
        let b = emptyBoard();
        const [look, insp] = b.columns;
        const a = makeItem('image', { mediaKey: 'k1' });
        const n = makeItem('note', { text: 'too clean' });
        b = addItem(b, look.id, a);
        b = addItem(b, look.id, n, a.id);
        expect(b.columns[0].items.map((i) => i.id)).toEqual([n.id, a.id]);
        b = moveItem(b, a.id, insp.id);
        expect(b.columns[0].items.map((i) => i.id)).toEqual([n.id]);
        expect(b.columns[1].items.map((i) => i.id)).toEqual([a.id]);
    });
    it('one pick per look; only pictures in a look can be picked; the pick clears when the card leaves', () => {
        let b = emptyBoard();
        const look = b.columns[0].id, insp = b.columns[1].id;
        const a = makeItem('image', { mediaKey: 'a' }), c = makeItem('image', { mediaKey: 'c' }), n = makeItem('note', { text: 'x' });
        b = addItem(addItem(addItem(b, look, a), look, c), look, n);
        b = togglePick(b, a.id);
        expect(b.columns[0].pickedItemId).toBe(a.id);
        b = togglePick(b, c.id);
        expect(b.columns[0].pickedItemId).toBe(c.id);
        expect(togglePick(b, n.id)).toBe(b);
        b = moveItem(b, c.id, insp);
        expect(b.columns[0].pickedItemId).toBeUndefined();
        expect(togglePick(b, c.id)).toBe(b); // can't pick in Inspiration
    });
    it('removing a look never loses its cards: they move to Inspiration', () => {
        let b = addLook(emptyBoard());
        const look2 = b.columns[1];
        expect(look2.name).toBe('Look 2');
        const it = makeItem('note', { text: 'keep me' });
        b = addItem(b, look2.id, it);
        b = removeLook(b, look2.id);
        expect(b.columns.map((c) => c.kind)).toEqual(['look', 'inspiration']);
        expect(b.columns[1].items.map((i) => i.id)).toContain(it.id);
    });
    it('scenes, names, counts', () => {
        let b = emptyBoard();
        const id = b.columns[0].id;
        b = toggleScene(toggleScene(b, id, 'sc1'), id, 'sc2');
        b = toggleScene(b, id, 'sc1');
        expect(b.columns[0].sceneIds).toEqual(['sc2']);
        b = renameColumn(b, id, '  Street  look ');
        expect(b.columns[0].name).toBe('Street look');
        expect(pickedCount(b)).toEqual({ picked: 0, looks: 1 });
        const r = removeItem(b, 'nope');
        expect(r.columns[0].items).toEqual(b.columns[0].items);
    });
    it('a saved board is repaired: one Inspiration column, last', () => {
        const b = emptyBoard();
        const broken = { ...b, columns: [b.columns[1], b.columns[0], { ...b.columns[1], id: 'x', items: [makeItem('note', { text: 'stray' })] }] };
        const n = normalizeBoard(broken);
        expect(n.columns.map((c) => c.kind)).toEqual(['look', 'inspiration']);
        expect(n.columns[1].items.some((i) => i.text === 'stray')).toBe(true);
        expect(normalizeBoard(undefined, 'blue').columns[0].items[0].text).toContain('blue');
    });
    it('links and tilts', () => {
        expect(linkTitle('https://www.pinterest.com/pin/street-style-denim/')).toBe('pinterest.com · street style denim');
        expect(isImageAddress('https://x.com/a/b.JPG?w=200')).toBe(true);
        expect(isImageAddress('https://x.com/page')).toBe(false);
        expect(tiltFor('abc')).toBe(tiltFor('abc'));
        expect(Math.abs(tiltFor('anything'))).toBeLessThanOrEqual(3);
    });
});
