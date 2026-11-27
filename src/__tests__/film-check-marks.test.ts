import { describe, it, expect } from 'vitest';
import { locateQuote, locateFindings, findingKey } from '@/lib/film-check-marks';

const lines = [
    { id: 'h', text: 'INT. DIGITAL WORLD - DAY' },
    { id: 'a', text: 'Nous follows Hermes into a vast blue-and-white digital space. Floating windows and doors drift through the void among fragments of images.' },
    { id: 'b', text: 'She realizes the truth \u2014 her love is eternal.' },
];

describe('film-check marks — only AI findings, on their exact words', () => {
    it('finds the exact words, tolerant of case, smart quotes, dashes and spacing', () => {
        const at = locateQuote(lines[2].text, 'her love is eternal.')!;
        expect(lines[2].text.slice(at.start, at.end)).toBe('her love is eternal');
        const at2 = locateQuote(lines[2].text, 'She  realizes the truth - her love')!;
        expect(lines[2].text.slice(at2.start, at2.end)).toBe('She realizes the truth \u2014 her love');
    });

    it('never guesses: no exact match = no mark (the drawer says the words are gone)', () => {
        expect(locateQuote(lines[2].text, 'she understands the truth')).toBeNull();
        const r = locateFindings(lines, [{ quote: 'her love is eternal' }, { quote: 'a line that was rewritten' }]);
        expect(r.marks).toEqual([{ lineId: 'b', start: 25, end: 44, findingIndex: 0 }]);
        expect(r.unplaced).toEqual([1]);
    });

    it('the word "void" alone is not a finding — nothing is marked unless the AI flagged it', () => {
        expect(locateFindings(lines, []).marks).toEqual([]);
    });

    it('"Leave it" identity ignores case/punctuation drift between runs', () => {
        expect(findingKey({ quote: 'Her love is eternal.' })).toBe(findingKey({ quote: '  her love is ETERNAL' }));
    });
});
