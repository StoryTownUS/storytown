/* ═══════════════════════════════════════════════════════════════
   Script breakdown (v1.10)
   - A mark is attached to exact words and NEVER edits the screenplay.
   - Marks + story days survive every save of the screenplay.
   - A mark whose words were edited away is reported (out of step), not dropped.
   - The per-scene breakdown sheet groups marks by category with the story day.

   Run: npx vitest run src/__tests__/script-breakdown.test.ts
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { makeRecord } from '@/lib/screenplay-record';
import { spansFromSelection } from '@/lib/shot-script-link';
import {
    resolveMarks, marksByLine, sceneBreakdowns, markText, sameMark, cleanStoryDay,
    BREAKDOWN_CATEGORIES, type BreakdownMark,
} from '@/lib/script-breakdown';

const L = (id: string, type: ScreenplayLine['type'], text: string): ScreenplayLine => ({ id, type, text });
const LINES: ScreenplayLine[] = [
    L('h1', 'scene-heading', 'EXT. CITY ROOFTOP - NIGHT'),
    L('a1', 'action', 'HERMES holds the glowing orb. His torn jacket flaps in the wind.'),
    L('h2', 'scene-heading', 'INT. LIBRARY - DAY'),
    L('a2', 'action', 'Several readers look up. A cat jumps onto the desk.'),
];

const markOn = (id: string, category: BreakdownMark['category'], lineIdx: number, words: string): BreakdownMark => {
    const at = LINES[lineIdx].text.indexOf(words);
    return { id, category, spans: spansFromSelection(LINES, lineIdx, at, lineIdx, at + words.length), createdAt: 1 };
};

describe('breakdown marks', () => {
    it('the category list is the one Alejandro chose (no stunts / SFX / VFX / equipment)', () => {
        expect(BREAKDOWN_CATEGORIES.map((c) => c.id)).toEqual([
            'cast', 'featured-extra', 'background', 'prop', 'set-dressing', 'wardrobe', 'makeup', 'vehicle-animal', 'sound',
        ]);
    });

    it('a mark points at the exact words and does not change the text', () => {
        const before = JSON.stringify(LINES);
        const m = markOn('m1', 'prop', 1, 'glowing orb');
        expect(markText(m)).toBe('glowing orb');
        const [r] = resolveMarks([m], LINES);
        expect(r.at).toEqual([{ lineId: 'a1', start: LINES[1].text.indexOf('glowing orb'), end: LINES[1].text.indexOf('glowing orb') + 11 }]);
        expect(JSON.stringify(LINES)).toBe(before);
    });

    it('follows its words when text is added earlier in the line', () => {
        const m = markOn('m1', 'wardrobe', 1, 'torn jacket');
        const edited = LINES.map((l) => (l.id === 'a1' ? { ...l, text: 'At dusk, ' + l.text } : l));
        const [r] = resolveMarks([m], edited);
        expect(r.at?.[0].start).toBe(edited[1].text.indexOf('torn jacket'));
    });

    it('is reported out of step (not silently dropped) when its words are edited away', () => {
        const m = markOn('m1', 'wardrobe', 1, 'torn jacket');
        const edited = LINES.map((l) => (l.id === 'a1' ? { ...l, text: 'HERMES holds the glowing orb. His coat flaps in the wind.' } : l));
        const [r] = resolveMarks([m], edited);
        expect(r.mark.id).toBe('m1');
        expect(r.at).toBeNull();
        expect(marksByLine(resolveMarks([m], edited)).size).toBe(0);
    });

    it('same category + same words = the same mark (no doubles)', () => {
        expect(sameMark(markOn('a', 'prop', 1, 'glowing orb'), markOn('b', 'prop', 1, 'glowing orb'))).toBe(true);
        expect(sameMark(markOn('a', 'prop', 1, 'glowing orb'), markOn('b', 'set-dressing', 1, 'glowing orb'))).toBe(false);
    });

    it('two categories on the same words both show', () => {
        const by = marksByLine(resolveMarks([markOn('a', 'prop', 1, 'glowing orb'), markOn('b', 'sound', 1, 'glowing orb')], LINES));
        expect(by.get('a1')?.map((x) => x.category).sort()).toEqual(['prop', 'sound']);
    });
});

describe('marks + story days survive every save', () => {
    it('makeRecord carries character marks, breakdown marks and story days forward', () => {
        const first = makeRecord(LINES, 'editor', null);
        first.characterMarks = ['STRANGER'];
        first.breakdownMarks = [markOn('m1', 'prop', 1, 'glowing orb')];
        first.storyDays = { h1: 'Day -15', h2: 'Day 1' };
        const edited = LINES.map((l) => (l.id === 'a2' ? { ...l, text: l.text + ' Silence.' } : l));
        const next = makeRecord(edited, 'editor', first);
        expect(next.characterMarks).toEqual(['STRANGER']);
        expect(next.breakdownMarks?.map((m) => m.id)).toEqual(['m1']);
        expect(next.storyDays).toEqual({ h1: 'Day -15', h2: 'Day 1' });
        // copies, not shared objects
        expect(next.breakdownMarks).not.toBe(first.breakdownMarks);
        expect(next.storyDays).not.toBe(first.storyDays);
    });
});

describe('breakdown sheet per scene', () => {
    it('groups marks by scene and category, with the story day', () => {
        const marks = [
            markOn('c', 'cast', 1, 'HERMES'),
            markOn('p', 'prop', 1, 'glowing orb'),
            markOn('w', 'wardrobe', 1, 'torn jacket'),
            markOn('b', 'background', 3, 'Several readers'),
            markOn('v', 'vehicle-animal', 3, 'A cat'),
        ];
        const sheet = sceneBreakdowns(LINES, marks, { h1: 'Day -15' });
        expect(sheet).toHaveLength(2);
        expect(sheet[0]).toMatchObject({ sceneLineId: 'h1', storyDay: 'Day -15', items: { cast: ['HERMES'], prop: ['glowing orb'], wardrobe: ['torn jacket'] } });
        expect(sheet[1]).toMatchObject({ sceneLineId: 'h2', items: { background: ['Several readers'], 'vehicle-animal': ['A cat'] } });
        expect(sheet[1].storyDay).toBeUndefined();
    });

    it('story day keeps the writer\u2019s words (Day -15, Flashback 1987), trimmed', () => {
        expect(cleanStoryDay('  Day   -15 ')).toBe('Day -15');
        expect(cleanStoryDay('Flashback 1987')).toBe('Flashback 1987');
        expect(cleanStoryDay('x'.repeat(80))).toHaveLength(40);
    });
});
