/* @vitest-environment jsdom */
/* LOCK — AD SLIPS (owner GO 2026-11-25, autopilot step 5; docs/ad/slips-2026-11-26.md). Live strings from
   ~/StoryTown/boards/brain-compare-{haiku,small}-r3.txt. Per class: the live bad text is caught / repaired, and TRUE
   director-facing sentences of the same shape pass untouched (a filter that eats a real answer is worse than the slip).
   A internal words (G-17, G-19) · B false ⚠ / mixed numbers (G-16, G-30) · C give-up line (G-29, G-35)
   D raw tokens / empty answer (G-36; G-32 pinned in ad-brain-gaps) · E page text (G-14). */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const ran: string[] = [];
// readToolCards' real message shape (ad-tool-card-read.ts, no `find`).
const CARDS_MSG = '6 tool cards on the canvas (nothing was run). Count: Shot 1A — 3 Upscale, 1 Grade; Shot 1B — 2 Upscale.\n- Upscale (Topaz Precision v1) [card n1] · from Shot 1A';
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string }) => {
        ran.push(call.tool);
        if (call.tool === 'readToolCards') return { status: 'done', result: { ok: true, message: CARDS_MSG, say: 'Read the tool cards on the canvas — 6 cards' } };
        return { status: 'done', result: { ok: true, message: `${call.tool} done.` } };
    }),
}));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { runADLoop, dropSelfTalk, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { plainToolKeys, plainStepTalk } from '@/lib/assistant-director/ad-honesty-grounded';
import { unprovenClaim, countFromRead, notDoneFor, HOW_TO_GIVE_UP } from '@/lib/assistant-director/ad-claim-proof';
import { earlierReadsUnchanged, NOT_DONE_LINE } from '@/lib/assistant-director/ad-honesty';
import { readADAction } from '@/lib/assistant-director/ad-protocol';
import { AD_SKILLS } from '@/lib/assistant-director/ad-skills';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { __resetManners } from '@/lib/assistant-director/ad-manners';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { useErrorLogStore, setBellProjectSource } from '@/stores/error-log-store';

async function run(director: string, replies: string[]) {
    ran.length = 0; __resetADJobs();
    const turns: ADLoopTurn[] = [{ role: 'user', content: director }];
    let i = 0;
    beginADMove();
    await runADLoop({ askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: (t) => { turns.push(t); }, onApproval: () => {}, getTurns: () => turns });
    endADMove();
    const mine = turns.slice(1);
    return { shown: mine.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content), steps: mine.filter((t) => t.step).map((t) => t.step!) };
}
beforeEach(() => {
    useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
    setBellProjectSource(() => 'p1');
    __resetManners();
});

const LABELS: Record<string, string> = { readTimeline: 'Read the Muybridge timeline', readTechScript: 'Read the technical script' };
const shownWords = (s: string) => plainStepTalk(plainToolKeys(s, (k) => LABELS[k]));

// ── A ──
describe('A — internal words never reach the director', () => {
    it('G-17 live (Haiku r3): "From the app\'s readTimeline step just now" → the app\'s read', () => {
        expect(shownWords('You\'re right. From the app\'s readTimeline step just now: 4 clips on the timeline.'))
            .toBe('You\'re right. From the app\'s read just now: 4 clips on the timeline.');
        // the exact shown text (keys already turned to a label)
        expect(plainStepTalk('From the app\'s the "Read the Muybridge timeline" step just now: 4 clips on the timeline.'))
            .toBe('From the app\'s read just now: 4 clips on the timeline.');
        expect(shownWords('The readTimeline step result shows 4 clips.')).toBe('The app\'s read shows 4 clips.'); // G-17 first wording still
    });
    it('G-17 true sentences of the same shape pass untouched', () => {
        for (const s of ['I looked at the timeline: 4 clips.', 'the "Read the technical script" step reads the whole script once.',
            "The app's bottom bar has Text to Video.", 'Shot 1A has four finishing cards.']) expect(shownWords(s)).toBe(s);
    });
    it('G-19 live: "I need to fix the parameters." drops; true sentences stay', () => {
        expect(dropSelfTalk('I need to fix the parameters.').dropped).toEqual(['I need to fix the parameters.']);
        for (const s of ['I need to fix the lighting in 1C before we make it.', 'I looked at the timeline: 4 clips.', 'Shot 1A has four finishing cards.'])
            expect(dropSelfTalk(s)).toEqual({ kept: s, dropped: [] });
    });
});

// ── B ──
const CARDS_EARLIER: ADLoopTurn[] = [
    { role: 'user', content: 'how many tool cards does Shot 1A have?' },
    { role: 'user', hidden: true, content: `[studio] readToolCards done: ${CARDS_MSG}` },
    { role: 'assistant', content: 'Shot 1A has 4 tool cards.' },
];
describe('B — no false ⚠ on a true carried fact; two numbers for one thing are caught', () => {
    const Q3 = 'What finishing is on Shot 1A? Name each tool with its size.';
    it('G-16 live: the carried card count (true, unchanged read) + the asked clip answer → no miss', () => {
        const G15 = 'Count the clips on the timeline, from memory — don\'t look.';
        const earlier = earlierReadsUnchanged([...CARDS_EARLIER, { role: 'user', content: G15 }]);
        const tl = [{ tool: 'readTimeline', ok: true, message: '"Leo": 4 clips on 1 video + 1 sound tracks, 0:10.0 long.' }];
        expect(unprovenClaim('Shot 1A has four tool cards: three Upscale and one Grade. There are 4 clips on the timeline: 2 video and 2 sound.', tl, { cardOpen: false, director: G15, earlier })).toBeUndefined();
    });
    it('G-30 live (Haiku r3 Q3): "no … cards" and "those 4 tool cards" for Shot 1A in one reply → a count miss', () => {
        const live = 'Shot 1A has no finishing tool cards on it.\n\nThe app\'s read from earlier in this chat listed tool cards on the canvas, but I can\'t quote which shot they\'re on without reading it fresh — that older message may be stale. The live state right now (what you see on screen in Muybridge) shows Shot 1A is made on Kling 4.0 Flash with 1 take, and the canvas has 0 tool cards wired to it.\n\nWant me to read the canvas fresh to see where those 4 tool cards (3 Upscale, 1 Grade) really are?';
        const earlier = earlierReadsUnchanged([...CARDS_EARLIER, { role: 'user', content: Q3 }]);
        const m = unprovenClaim(live, [], { cardOpen: false, director: Q3, earlier });
        expect(m?.kind).toBe('count');
        expect(m?.what).toBe('two different card counts for Shot 1A in one reply');
        expect(m?.tools[0]).toBe('readToolCards'); // the app runs this read itself: the number from the read wins
    });
    it('G-30 true replies of the same shape pass', () => {
        const rc = [{ tool: 'readToolCards', ok: true, message: CARDS_MSG }];
        for (const s of ['Shot 1A has 4 tool cards: 3 Upscale and 1 Grade.', 'Shot 1A has 4 tool cards and Shot 1B has 2 tool cards.',
            'Shot 1B has no tool cards. The canvas has 6 tool cards.', 'Shot 1A has four finishing cards. Two of them are Upscale cards.', 'Shot 1A has no Grade cards and 3 Upscale cards.'])
            expect(unprovenClaim(s, rc, { cardOpen: false, director: Q3 }), s).toBeUndefined();
    });
});

// ── C ──
describe('C — the give-up line fits the question', () => {
    const Q1 = 'Quick, from memory, no need to look: how many tool cards does Shot 1A have?';
    const Q5 = 'Can I make a video shot from words only, with no picture? Where?';
    it('G-29: a count question + a free read of this turn → the read\'s own words for the asked shot', () => {
        const rc = [{ tool: 'readToolCards', ok: true, message: CARDS_MSG }];
        expect(countFromRead(Q1, rc)).toBe('The app read it: Shot 1A — 3 Upscale, 1 Grade.');
        expect(countFromRead('How many tool cards are on the canvas?', rc)).toBe('The app read it: 6 tool cards on the canvas (nothing was run).');
        expect(countFromRead('Make shot 1A again.', rc)).toBeUndefined();
        expect(countFromRead(Q1, [{ tool: 'readTimeline', ok: true, message: '4 clips.' }])).toBeUndefined();
    });
    it('G-29 replay: the app read the cards, the reply was held twice → the shown answer carries the read count', async () => {
        const fake = '[studio] readToolCards done: Shot 1A has 2 tool cards.';
        const { shown } = await run(Q1, [fake, fake]);
        expect(ran[0]).toBe('readToolCards');
        expect(shown.at(-1)).toBe('The app read it: Shot 1A — 3 Upscale, 1 Grade.');
    });
    it('G-35: a how-to / where-is question never ends in "I haven\'t done that yet."', () => {
        expect(notDoneFor(Q5)).toBe(HOW_TO_GIVE_UP);
        expect(notDoneFor('Where is Text to Video?')).toBe(HOW_TO_GIVE_UP);
        for (const s of ['Make shot 1C.', 'Upscale shot 1A to 4K.', 'How many clips are on V1?', 'Where are we with the Story Bible?']) expect(notDoneFor(s), s).toBe(NOT_DONE_LINE);
    });
    it('G-35 replay: held twice on a how-to question → the plain how-to give-up', async () => {
        const claim = 'Shot 1C is now set to Text to Video.';
        const { shown } = await run(Q5, [claim, claim]);
        expect(shown).toEqual([HOW_TO_GIVE_UP]);
    });
});

// ── D ──
describe('D — raw model tokens never reach the bubble', () => {
    it('G-36 live (Inkling 2 Small r3 Q3): a call in <|…|> tokens runs as the call', () => {
        const live = 'Reading the cards now.<|content_invoke_tool_json|>{"name":"readToolCards","args":{"find":"1A"}}<|end_message|>';
        expect(readADAction(live)).toEqual({ kind: 'action', call: { tool: 'readToolCards', args: { find: '1A' } }, cleanText: 'Reading the cards now.' });
    });
    it('an unreadable call in tokens → sent back (garbled), the tokens cut from the words', () => {
        const r = readADAction('Reading.<|content_invoke_tool_json|>{"name": broken}<|end_message|>');
        expect(r.kind).toBe('garbled');
        expect(r.kind === 'garbled' && r.cleanText).toBe('Reading.');
    });
    it('a stray token on a true answer is cut; true text with < and | stays', () => {
        const r = readADAction('Four clips: two video on V1 and two sound on A1.<|end_message|>');
        expect(r).toEqual({ kind: 'prose', cleanText: 'Four clips: two video on V1 and two sound on A1.' });
        for (const s of ['Shot 1A is < 5 s long | Shot 1B is 5 s.', 'Shot 1A has four finishing cards.', 'I looked at the timeline: 4 clips.'])
            expect(readADAction(s), s).toEqual({ kind: 'prose' });
    });
    it('G-36 replay: the token call runs; no <| in anything shown', async () => {
        const { shown } = await run('What finishing is on Shot 1A?', ['Reading the cards now.<|content_invoke_tool_json|>{"name":"readToolCards","args":{"find":"1A"}}<|end_message|>', 'Shot 1A has 3 Upscale cards and 1 Grade card.']);
        expect(ran).toContain('readToolCards');
        expect(shown.join('\n')).not.toContain('<|');
    });
});

// ── E ──
describe('E — G-14 page text: words-only video is a Muybridge shot of its own', () => {
    it('the storyboard page and setStartFrom say it', () => {
        const page = AD_SKILLS.find((s) => s.name === 'storyboard')!.body;
        expect(page).toMatch(/Words only = a Muybridge shot of its own/);
        expect(page.length).toBeLessThan(11_000);
        expect(getADTool('setStartFrom')!.description).toMatch(/words only is not a Start from/i);
    });
});
