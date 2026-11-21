/* Coverage C3 (t_95ce3065): the lined script's pure helpers.
   Margin columns for overlapping lines, size → colour (4 Simple sizes), "12 of 19 decided",
   a line's span → the script line ids that light up, the scene's own script lines, drag → anchors. */

import { describe, it, expect } from 'vitest';
import {
    SIMPLE_SIZES, simpleSizeOf, sizeColor, sizeLabel, framingOfSimple,
    lineSpan, layoutMarginColumns, decidedCount, highlightedLineIds,
    sceneScripts, anchorsFromDrag, litSegments, nextSetupLabel,
    type CoverageLine,
} from '@/lib/coverage';
import { createProject, createScene } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';

const SCRIPT = ['h1', 'a1', 'c1', 'd1', 'a2', 'a3', 'a4'];

const ln = (id: string, start: string, end: string, extra: Partial<CoverageLine> = {}): CoverageLine => ({
    id, sceneId: 'scene-1', setupId: `setup-${id}`, size: 'WS',
    start: { lineId: start, sentenceIndex: 0 }, end: { lineId: end, sentenceIndex: 0 },
    status: 'proposed', ...extra,
});

describe('size → colour (Simple: Wide · Medium · Close · Extreme Close)', () => {
    it('has exactly the 4 Simple sizes, in that order, each its own colour', () => {
        expect(SIMPLE_SIZES.map((s) => s.label)).toEqual(['Wide', 'Medium', 'Close', 'Extreme Close']);
        expect(new Set(SIMPLE_SIZES.map((s) => s.color)).size).toBe(4);
    });
    it('every saved size maps to one Simple size (medium close-up reads as Medium)', () => {
        expect(simpleSizeOf('WS')).toBe('wide');
        expect(simpleSizeOf('MS')).toBe('medium');
        expect(simpleSizeOf('MCU')).toBe('medium');
        expect(simpleSizeOf('CU')).toBe('close');
        expect(simpleSizeOf('ECU')).toBe('extreme-close');
        expect(sizeColor('MCU')).toBe(sizeColor('MS'));
        expect(sizeColor('CU')).not.toBe(sizeColor('WS'));
        expect(sizeLabel('ECU')).toBe('Extreme Close');
    });
    it('a Simple size saves as its plain framing', () => {
        expect(framingOfSimple('wide')).toBe('WS');
        expect(framingOfSimple('medium')).toBe('MS');
        expect(framingOfSimple('close')).toBe('CU');
        expect(framingOfSimple('extreme-close')).toBe('ECU');
    });
});

describe('lineSpan + highlightedLineIds (by line id, never position)', () => {
    it('a line covers every script line from its start to its end', () => {
        expect(lineSpan(ln('x', 'a1', 'd1'), SCRIPT)).toEqual({ from: 1, to: 3 });
        expect(highlightedLineIds(ln('x', 'a1', 'd1'), SCRIPT)).toEqual(['a1', 'c1', 'd1']);
    });
    it('start after end (drawn upward) is the same span', () => {
        expect(lineSpan(ln('x', 'a3', 'a1'), SCRIPT)).toEqual({ from: 1, to: 5 });
    });
    it('a deleted end line or an unplaced line has no span and lights nothing', () => {
        expect(lineSpan(ln('x', 'a1', 'gone'), SCRIPT)).toBeNull();
        expect(lineSpan(ln('x', '', ''), SCRIPT)).toBeNull();
        expect(highlightedLineIds(ln('x', 'gone', 'a1'), SCRIPT)).toEqual([]);
    });
});

describe('litSegments (a shot\'s exact words light up)', () => {
    it('cuts the text into plain and lit pieces, merging overlaps and clipping', () => {
        expect(litSegments('He raises the baton.', [{ start: 3, end: 9 }, { start: 7, end: 13 }, { start: 15, end: 99 }])).toEqual([
            { text: 'He ', lit: false },
            { text: 'raises the', lit: true },
            { text: ' b', lit: false },
            { text: 'aton.', lit: true },
        ]);
    });
    it('no ranges → the whole line plain', () => {
        expect(litSegments('Rain.', [])).toEqual([{ text: 'Rain.', lit: false }]);
        expect(litSegments('', [])).toEqual([{ text: '', lit: false }]);
    });
});

describe('layoutMarginColumns (overlaps sit side by side)', () => {
    it('lines that do not overlap share column 0', () => {
        const out = layoutMarginColumns([ln('a', 'a1', 'c1'), ln('b', 'd1', 'a2')], SCRIPT);
        expect(out.column).toEqual({ a: 0, b: 0 });
        expect(out.columnCount).toBe(1);
    });
    it('the whole scene in a Wide, then again in a Close → two columns', () => {
        const out = layoutMarginColumns([ln('close', 'c1', 'd1', { size: 'CU' }), ln('wide', 'h1', 'a4')], SCRIPT);
        // the longer line starting first takes the outer column; the close sits next to it
        expect(out.column).toEqual({ wide: 0, close: 1 });
        expect(out.columnCount).toBe(2);
    });
    it('sharing one script line counts as an overlap', () => {
        const out = layoutMarginColumns([ln('a', 'a1', 'c1'), ln('b', 'c1', 'a2')], SCRIPT);
        expect(out.column.a).not.toBe(out.column.b);
    });
    it('a freed column is reused (lowest free column)', () => {
        const out = layoutMarginColumns([ln('w', 'h1', 'a4'), ln('a', 'a1', 'c1'), ln('b', 'a2', 'a3')], SCRIPT);
        expect(out.column).toEqual({ w: 0, a: 1, b: 1 });
        expect(out.columnCount).toBe(2);
    });
    it('same answer whatever order the lines come in (ids, not positions)', () => {
        const lines = [ln('w', 'h1', 'a4'), ln('a', 'a1', 'c1'), ln('b', 'a2', 'a3'), ln('c', 'a1', 'a3')];
        const one = layoutMarginColumns(lines, SCRIPT);
        const two = layoutMarginColumns([...lines].reverse(), SCRIPT);
        expect(two).toEqual(one);
    });
    it('a line off the script (script changed / not linked) is listed, never dropped', () => {
        const out = layoutMarginColumns([ln('a', 'a1', 'c1'), ln('gone', 'a1', 'deleted'), ln('none', '', '')], SCRIPT);
        expect(out.offScript).toEqual(['gone', 'none']);
        expect(out.column.a).toBe(0);
        expect('gone' in out.column).toBe(false);
    });
});

describe('decidedCount', () => {
    it('"12 of 19 decided" counts solid lines over all lines', () => {
        const lines = Array.from({ length: 19 }, (_, i) => ln(`l${i}`, 'a1', 'a1', { status: i < 12 ? 'approved' : 'proposed' }));
        expect(decidedCount(lines)).toEqual({ decided: 12, total: 19, text: '12 of 19 decided' });
    });
    it('no lines → 0 of 0', () => {
        expect(decidedCount([]).text).toBe('0 of 0 decided');
    });
});

describe('sceneScripts (the scene\'s own lines from the ONE screenplay)', () => {
    const L = (id: string, type: ScreenplayLine['type'], text: string): ScreenplayLine => ({ id, type, text });
    const lines = [
        L('t0', 'action', 'FADE IN:'),
        L('h1', 'scene-heading', 'INT. HALL - NIGHT'),
        L('a1', 'action', 'The hall waits. He raises the baton.'),
        L('h2', 'scene-heading', 'ext. street - day'),
        L('a2', 'action', 'Rain.'),
        L('h3', 'scene-heading', 'INT. HALL - NIGHT'),
        L('a3', 'action', 'Again.'),
    ];
    it('matches headings to scenes in script order, numbered 1..n, first unused scene wins', () => {
        const s1 = createScene('INT. HALL - NIGHT', 0); s1.id = 'scene-1';
        const s2 = createScene('EXT. STREET - DAY', 1); s2.id = 'scene-2';
        const s3 = createScene('INT. HALL - NIGHT', 2); s3.id = 'scene-3';
        const out = sceneScripts([s3, s2, s1].sort((a, b) => a.order - b.order), lines);
        expect(out.map((s) => [s.sceneId, s.number, s.lines.map((l) => l.id)])).toEqual([
            ['scene-1', 1, ['h1', 'a1']],
            ['scene-2', 2, ['h2', 'a2']],
            ['scene-3', 3, ['h3', 'a3']],
        ]);
    });
});

describe('anchorsFromDrag', () => {
    const lines: ScreenplayLine[] = [
        { id: 'h1', type: 'scene-heading', text: 'INT. HALL - NIGHT' },
        { id: 'a1', type: 'action', text: 'The hall waits. He raises the baton. Silence.' },
        { id: 'a2', type: 'action', text: 'Horns lift.' },
    ];
    it('covers whole lines: first sentence of the top line to the last sentence of the bottom line', () => {
        expect(anchorsFromDrag('a2', 'a1', lines)).toEqual({
            start: { lineId: 'a1', sentenceIndex: 0 },
            end: { lineId: 'a2', sentenceIndex: 0 },
        });
        expect(anchorsFromDrag('h1', 'a1', lines).end).toEqual({ lineId: 'a1', sentenceIndex: 2 });
    });
    it('a line that is not in this scene is a loud error', () => {
        expect(() => anchorsFromDrag('h1', 'nope', lines)).toThrow(/not in this scene/);
    });
});

describe('nextSetupLabel (no Coverage scene numbering)', () => {
    it('takes the first free letter (a removed 1B is reused, labels never collide)', () => {
        expect(nextSetupLabel([], 1)).toBe('1A');
        expect(nextSetupLabel([{ label: '1A' }, { label: '1C' }], 1)).toBe('1B');
        expect(nextSetupLabel([{ label: '2A' }, { label: '2B' }], 2)).toBe('2C');
    });
    it('STEP 1: coverageSceneNumber is gone — names come from the shot list (shot-label.ts), never a Coverage numbering', async () => {
        const lib = await import('@/lib/coverage');
        expect('coverageSceneNumber' in lib).toBe(false);
    });
});
