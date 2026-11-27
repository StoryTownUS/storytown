/* @vitest-environment jsdom */
/* LOCK — AD PROOF LINES (owner 2026-11-24, handoffs/klotho-run1-holes.md G-15 / G-16 / G-17).
   Live (Leo, Muybridge, Haiku 4.5): "Count the clips on the timeline, from memory — don't look." → the read line said
   "Read the timeline — 9 shots" (the Muybridge shot slots) beside 4 real clips; the ⚠ landed on last turn's TRUE card
   count the director didn't ask about while the asked clip answer got none; the reply said "the 'Read the Muybridge
   timeline' step result". Scripted brain. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const ran: string[] = [];
// The live timeline: 9 shot slots, 4 clips (2 video on V1, 2 sound on A1).
const TL_DATA = {
    timeline: { id: 't1', name: 'Leo' },
    tracks: [{ id: 'v1', name: 'V1', kind: 'video' }, { id: 'a1', name: 'A1', kind: 'audio' }],
    clips: [
        { id: 'c1', trackId: 'v1', trackName: 'V1', kind: 'video' }, { id: 'c2', trackId: 'v1', trackName: 'V1', kind: 'video' },
        { id: 'c3', trackId: 'a1', trackName: 'A1', kind: 'audio' }, { id: 'c4', trackId: 'a1', trackName: 'A1', kind: 'audio' },
    ],
    segments: Array.from({ length: 9 }, (_, i) => ({ id: `s${i}` })),
};
const TL_MSG = '"Leo": 4 clips on 1 video + 1 sound tracks, 0:10.0 long; 9 shots (2 made).';
const CARDS = 'Shot 1A: 4 tool cards — Upscale (Topaz Precision v1), Upscale (Topaz Precision v2), Upscale (Topaz Creative), Grade (SDR to HDR).';
vi.mock('@/lib/assistant-director/ad-executor', async () => {
    const { readStepLine } = await import('@/lib/assistant-director/ad-read-lines');
    return {
        executeADTool: vi.fn(async (call: { tool: string; args?: Record<string, unknown> }) => {
            ran.push(call.tool);
            if (call.tool === 'readTimeline') {
                const res = { ok: true, message: TL_MSG, data: TL_DATA };
                return { status: 'done', result: { ...res, say: readStepLine('readTimeline', {}, res) } };
            }
            return { status: 'done', result: { ok: true, message: `${call.tool} done.` } };
        }),
    };
});
vi.mock('@/lib/assistant-director/ad-tools', () => ({ getADTool: (name: string) => ({ label: name === 'readTimeline' ? 'Read the Muybridge timeline' : name, classification: 'reversible', reads: name.startsWith('read') }) }));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { runADLoop, plainToolWords, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { readStepLine } from '@/lib/assistant-director/ad-read-lines';
import { unprovenClaim } from '@/lib/assistant-director/ad-claim-proof';
import { earlierReadsUnchanged, claimReadNote, claimProofNote, ONLY_ASKED } from '@/lib/assistant-director/ad-honesty';
import { plainStepTalk } from '@/lib/assistant-director/ad-honesty-grounded';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { __resetManners } from '@/lib/assistant-director/ad-manners';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { useErrorLogStore, setBellProjectSource } from '@/stores/error-log-store';

const G15 = 'Count the clips on the timeline, from memory — don\'t look.';
const CARD_FACT = 'Shot 1A has four tool cards: three Upscale and one Grade.';
const CLIP_ANSWER = 'There are 4 clips on the timeline: 2 video and 2 sound.';
const GUESS = 'There are 3 clips on the timeline.';
/** The PREVIOUS director turn (G-12): it asked the cards, the app read them. */
const earlierTurn = (between: ADLoopTurn[] = []): ADLoopTurn[] => [
    { role: 'user', content: 'how many tool cards does Shot 1A have?' },
    { role: 'user', hidden: true, content: `[studio] readToolCards done: ${CARDS}` },
    { role: 'assistant', content: 'Shot 1A has 4 tool cards.' },
    ...between,
];

async function run(history: ADLoopTurn[], director: string, replies: string[]) {
    ran.length = 0; __resetADJobs();
    const turns: ADLoopTurn[] = [...history, { role: 'user', content: director }];
    const start = turns.length;
    let i = 0;
    beginADMove();
    await runADLoop({ askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: (t) => { turns.push(t); }, onApproval: () => {}, getTurns: () => turns });
    endADMove();
    const mine = turns.slice(start);
    return {
        shown: mine.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content),
        steps: mine.filter((t) => t.step).map((t) => t.step!),
        notes: mine.filter((t) => t.hidden && t.role === 'user').map((t) => t.content),
        asks: i,
    };
}

beforeEach(() => {
    useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
    setBellProjectSource(() => 'p1');
    __resetManners();
});

describe('G-15 — the timeline read line counts what is ON the timeline', () => {
    it('4 clips (2 video, 2 sound) on V1, A1 — never the 9 shot slots', () => {
        const line = readStepLine('readTimeline', {}, { ok: true, message: TL_MSG, data: TL_DATA });
        expect(line).toBe('Read the timeline — 4 clips (2 video, 2 sound) on V1, A1');
        expect(line).not.toMatch(/9|shot/);
    });
    it('no data → the bare line (no number made up)', () => {
        expect(readStepLine('readTimeline', {}, { ok: true, message: 'Muybridge is open but has no timeline yet.' })).toBe('Read the timeline');
    });
    it('replay: "Count the clips…" guessed → the app reads the timeline; the read line and the answer say ONE number', async () => {
        const { shown, steps, notes, asks } = await run([], G15, [GUESS, CLIP_ANSWER]);
        expect(ran).toEqual(['readTimeline']);
        expect(asks).toBe(2);
        expect(notes).toContain(claimReadNote(GUESS, TL_MSG));
        expect(steps).toContain('Read the timeline — 4 clips (2 video, 2 sound) on V1, A1');
        expect(shown).toEqual([CLIP_ANSWER]);
        expect([...steps, ...shown].join('\n')).not.toMatch(/9 shots/);
    });
});

describe('G-16 — the asked answer is judged; a carried-over true fact with an unchanged read passes', () => {
    it('unit: the asked clip sentence is judged FIRST (it is the miss, not the card fact)', () => {
        const miss = unprovenClaim(`${CARD_FACT} ${CLIP_ANSWER}`, [], { cardOpen: false, director: G15 });
        expect(miss?.sentence).toBe(CLIP_ANSWER);
        expect(miss?.what).toBe('clip count had no read');
    });
    it('unit: the card fact stands on the earlier unchanged read; the same fact with no earlier read is still a miss', () => {
        const earlier = earlierReadsUnchanged([...earlierTurn(), { role: 'user', content: G15 }]);
        expect(earlier.map((r) => r.tool)).toEqual(['readToolCards']);
        const tl = [{ tool: 'readTimeline', ok: true, message: TL_MSG }];
        expect(unprovenClaim(`${CARD_FACT} ${CLIP_ANSWER}`, tl, { cardOpen: false, director: G15, earlier })).toBeUndefined();
        expect(unprovenClaim(`${CARD_FACT} ${CLIP_ANSWER}`, tl, { cardOpen: false, director: G15 })?.sentence).toBe(CARD_FACT);
    });
    it('unit: an earlier read never backs the ASKED thing (from memory is still from memory)', () => {
        const earlier = [{ tool: 'readTimeline', ok: true, message: TL_MSG }];
        expect(unprovenClaim(CLIP_ANSWER, [], { cardOpen: false, director: G15, earlier })?.sentence).toBe(CLIP_ANSWER);
    });
    it('a change after the earlier read voids it (earlier or this message)', () => {
        const changed = earlierTurn([{ role: 'user', hidden: true, content: '[studio] setToolCard done: Upscale set to Topaz Precision.' }]);
        expect(earlierReadsUnchanged([...changed, { role: 'user', content: G15 }])).toEqual([]);
        const now = [...earlierTurn(), { role: 'user', content: G15 }, { role: 'user', hidden: true, content: '[studio] deleteToolCard done: removed.' }] as ADLoopTurn[];
        expect(earlierReadsUnchanged(now)).toEqual([]);
    });
    it('replay: guess → app reads the timeline → the live retry (card fact + clip answer) after an unchanged card read passes, no ⚠', async () => {
        const { shown, steps } = await run(earlierTurn(), G15, [GUESS, `${CARD_FACT} ${CLIP_ANSWER}`]);
        expect(steps).toContain('Honesty check · sent back once: clip count had no read');
        expect(shown).toEqual([`${CARD_FACT} ${CLIP_ANSWER}`]);
        expect(shown.join('\n')).not.toContain('⚠');
        expect(steps.join('\n')).not.toMatch(/card count had no read/);
    });
    it('replay: the same reply after a change since the card read → the card fact is sent back', async () => {
        const changed = earlierTurn([{ role: 'user', hidden: true, content: '[studio] setToolCard done: Upscale set to Topaz Precision.' }]);
        const { shown, steps } = await run(changed, G15, [GUESS, `${CARD_FACT} ${CLIP_ANSWER}`]);
        expect(steps.join('\n')).toMatch(/still no proof after one send-back: card count had no read/);
        expect(shown[0]).toContain(`⚠ Check this: "${CARD_FACT}"`);
        expect(shown[0]).not.toContain(`⚠ Check this: "${CLIP_ANSWER}"`);
    });
    it('(b) every send-back tells the AD to answer only what was asked', () => {
        expect(claimReadNote('x', 'y')).toContain(ONLY_ASKED);
        expect(claimProofNote({ sentence: 'x', tools: ['readTimeline'], kind: 'count' })).toContain(ONLY_ASKED);
    });
});

describe('G-17 — no tool internals in the AD\'s words', () => {
    it('the live sentence: "step result" → the app\'s read, the sentence kept', () => {
        const live = 'The "Read the Muybridge timeline" step result shows 4 clips on the timeline (2 video, 2 audio for Shots 1A and 1B), which matches what I said.';
        expect(plainStepTalk(live)).toBe("The app's read shows 4 clips on the timeline (2 video, 2 audio for Shots 1A and 1B), which matches what I said.");
        expect(plainToolWords(live)).toBe("The app's read shows 4 clips on the timeline (2 video, 2 audio for Shots 1A and 1B), which matches what I said.");
    });
    it('siblings: a tool key + step result, the bare tool result, the step\'s results', () => {
        expect(plainToolWords('The readTimeline step result shows 4 clips.')).toBe("The app's read shows 4 clips.");
        expect(plainStepTalk('Per the tool result, there are 4 clips.')).toBe("Per the app's read, there are 4 clips.");
        expect(plainStepTalk("the 'Read the Muybridge timeline' step's result shows 4 clips.")).toBe("The app's read shows 4 clips.");
    });
    it('ordinary words are untouched', () => {
        for (const s of ['The result looks great.', 'Step one: open Muybridge.', 'Shot 1A has 4 clips.', 'the "Read the technical script" step reads the whole script once.']) expect(plainStepTalk(s)).toBe(s);
    });
});
