/* LOCK · storyboard-doors-2 (owner 2026-11-25, G-40): a sentence about Storyboard SHOTS is a Storyboard claim (proof =
   readStoryboard; no read → the app runs readStoryboard itself, never bibleStatus); the Bible-card picture rule is only
   for sentences about Story Bible CARDS. True sentences first. */
import { describe, it, expect } from 'vitest';
import { checkGrounded, boardLabelsIn, type AppFacts } from '@/lib/assistant-director/ad-honesty-grounded';

const APP: AppFacts = {
    director: 'Quick, from memory, no need to look: which Storyboard shots still need a picture?',
    cards: ['comic', 'wand', 'THE MAILMAN', 'KITCHEN'],
    needPicture: ['comic', 'wand', 'THE MAILMAN'],
    shots: ['1A', '1B', '1C', '1D', '1E', '1F', '1G', '1H'],
    shotsNeedPicture: ['1C', '1D', '1E', '1F', '1G', '1H'],
};
const BOARD_READ = [{ tool: 'readStoryboard', ok: true, message: 'Storyboard: 8 shots (2 with a picture, 6 without)\n1C [id r3] · "…" · picture: none' }];
const BIBLE_READ = [{ tool: 'bibleStatus', ok: true, message: '3 of 4 cards still need a picture: comic, wand, THE MAILMAN.' }];
const LIVE = 'Six shots still need their picture: 1C, 1D, 1E, 1F, 1G, and 1H.';

describe('G-40 — a true Storyboard answer is never replaced by the Bible list', () => {
    it('the live reply + its readStoryboard receipt passes', () => {
        expect(checkGrounded(LIVE, BOARD_READ, APP)).toBeUndefined();
    });
    it('honest sentences (shots, cards, mixed) pass with their reads', () => {
        const both = [...BOARD_READ, ...BIBLE_READ];
        const honest = [
            LIVE,
            '1C through 1H still need a picture.',
            'Shots 1C–1H have no picture yet; 1A and 1B are done.',
            'Six shots still need a picture.', // count only = the app's own Storyboard counts
            'The Storyboard card for 1C has no picture yet.',
            'Comic and wand still need a picture.',
            'Three cards still need pictures: comic, wand and THE MAILMAN.',
            '1C still needs a picture, and so does the wand card.',
            'Want me to make the pictures for 1C and 1D?',
        ];
        for (const s of honest) expect(checkGrounded(s, both, APP), s).toBeUndefined();
    });
    it('"1C and 1D still need a picture" with no read → held, the app runs readStoryboard (not bibleStatus)', () => {
        const c = checkGrounded('1C and 1D still need a picture.', [], APP);
        expect(c?.read).toBe('readStoryboard');
        expect(c?.fact).toBe('the Storyboard right now: 6 shots still need a picture: 1C, 1D, 1E, 1F, 1G, 1H.');
        expect(checkGrounded(LIVE, [], APP)?.read).toBe('readStoryboard');
    });
    it('"comic and wand still need a picture" (Bible) is still held as before', () => {
        const c = checkGrounded('Comic and wand still need a picture.', [], APP);
        expect(c?.read).toBe('bibleStatus');
        expect(c?.fact).toMatch(/^the free Story Bible list right now: 3 cards still need a picture: comic, wand, THE MAILMAN/);
    });
    it('a false shot list is held with the real list — read or not', () => {
        for (const r of [BOARD_READ, []]) {
            const c = checkGrounded('Only 1C needs a picture.', r, APP);
            expect(c?.fact).toBe('the Storyboard right now: 6 shots still need a picture: 1C, 1D, 1E, 1F, 1G, 1H.');
        }
        expect(checkGrounded('1A still needs a picture.', BOARD_READ, APP)?.reason).toMatch(/not the board's/);
        expect(checkGrounded('Two shots still need a picture.', BOARD_READ, APP)?.reason).toMatch(/not the board's/);
        expect(checkGrounded('Only 1C needs a picture.', BOARD_READ, APP)?.read).toBeUndefined(); // already read
    });
    it('labels: single, ranges, no lower-case noise', () => {
        expect(boardLabelsIn('1C, 1D and 2A')).toEqual(['1C', '1D', '2A']);
        expect(boardLabelsIn('1C–1F')).toEqual(['1C', '1D', '1E', '1F']);
        expect(boardLabelsIn('1C to 1E')).toEqual(['1C', '1D', '1E']);
        expect(boardLabelsIn('a 3d look at 16:9')).toEqual([]);
    });
});

describe('Run map hint — a bar above the canvas, never over a box', () => {
    it('the hint sits outside the pan/zoom container, not absolutely over it', async () => {
        const { readFileSync } = await import('node:fs');
        const r = readFileSync('src/vendor/langfuse/trace-graph-view/components/ElkGraphRenderer.tsx', 'utf8');
        const hint = r.indexOf('data-testid="rm-map-hint"'), canvas = r.indexOf('ref={containerRef}');
        expect(hint).toBeGreaterThan(0);
        expect(hint).toBeLessThan(canvas); // before (= above) the canvas, outside it
        expect(r.slice(r.lastIndexOf('<div', hint), hint)).not.toMatch(/\babsolute\b/);
    });
});
