/* S25 polish (live 2026-11-16, "QTD Test 4"): the AD's chat said 'Storyboard Shot 1A is sr-eb6f7282-c36 ("She takes a
   shot of whisky…")'. A storyboard shot row id is for tool calls only — every shown AD line (plainNamesNow) swaps it for
   the board's name, and readProject's rows LEAD with the name + words so the model has no id to echo first. */
import { readFileSync } from 'node:fs';
import { describe, it, expect, afterEach } from 'vitest';
import { plainRowNames, plainNamesNow, withoutIds, __setRowNameReader } from '@/lib/assistant-director/ad-plain-names';

const ID = 'sr-eb6f7282-c36';
const nameOf = (id: string) => (id === ID ? 'Storyboard Shot 1A' : null);

describe('storyboard row ids never reach the director', () => {
    afterEach(() => __setRowNameReader(null));

    it('the live line: the id after its own name is dropped, the words stay', () => {
        expect(plainRowNames(`Storyboard Shot 1A is ${ID} ("She takes a shot of whisky…").`, nameOf))
            .toBe('Storyboard Shot 1A ("She takes a shot of whisky…").');
        expect(plainRowNames(`Shot 1A (${ID}) has a picture.`, nameOf)).toBe('Shot 1A has a picture.');
    });

    it('a bare id becomes the board name; an unknown one "a storyboard shot"', () => {
        expect(plainRowNames(`I'll make ${ID} next.`, nameOf)).toBe("I'll make Storyboard Shot 1A next.");
        expect(plainRowNames(`The still (id ${ID}) is ready.`, nameOf)).toBe('The still (Storyboard Shot 1A) is ready.');
        expect(plainRowNames('Gone: sr-0123abcd-9zz.', nameOf)).toBe('Gone: a storyboard shot.');
    });

    it('the id the director asked for stays; words that only start with sr- stay', () => {
        expect(plainRowNames(`Its id is ${ID}.`, nameOf)).toBe(`Its id is ${ID}.`);
        expect(plainRowNames('the sr-only flag', nameOf)).toBe('the sr-only flag');
    });

    it('plainNamesNow (every shown AD line) catches it; withoutIds strips it from names', () => {
        __setRowNameReader(nameOf);
        const out = plainNamesNow(`Storyboard Shot 1A is ${ID} ("She takes a shot of whisky…")`);
        expect(out).not.toMatch(/sr-[0-9a-z]/);
        expect(out).toBe('Storyboard Shot 1A ("She takes a shot of whisky…")');
        expect(withoutIds(`Shot 1A — ${ID}`)).toBe('Shot 1A');
    });

    it('readProject rows lead with the label and the words; the id comes after', () => {
        const src = readFileSync('src/lib/assistant-director/ad-script-tools.ts', 'utf8');
        expect(src).toMatch(/shotRows: sceneShots\.map\(\(r\) => \(\{\s*\/\/[^\n]*\n\s*label: [^\n]*\n\s*action: r\.action,\s*\n\s*id: r\.id,/);
    });

    it('the approved card reaches makeSegment\'s run (Go ahead on the Uses / Skips card = the skip acceptance)', () => {
        expect(readFileSync('src/lib/assistant-director/use-assistant-director.ts', 'utf8')).toMatch(/executeADTool\(p\.call, \{ approved: true, card: p\.prompt \}\)/);
        expect(readFileSync('src/lib/assistant-director/ad-executor.ts', 'utf8')).toMatch(/tool\.run\(args, \{ signal, \.\.\.\(opts\.card \? \{ card: opts\.card \} : \{\}\) \}\)/);
        expect(readFileSync('src/lib/assistant-director/ad-muybridge-tools.ts', 'utf8')).toMatch(/run: async \(args, ctx\) => \{\s*const (?:r|made) = await placeAndMake\(args, undefined, ctx\?\.card\)/); // AD-FIX I1: + the sort's engine name on the result
    });
});
