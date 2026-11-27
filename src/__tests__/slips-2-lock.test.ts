/* @vitest-environment jsdom */
/* LOCK — AD SLIPS (slips-2, G-14 second live miss, 2026-11-26 08:50 Leo test, /storyboard, Gemini 3.6 Flash).
   "Make Storyboard shot 1C's video from its words only, no picture." → the AD put up a pay card "Starts from first
   frame (1C's picture)". A card whose plan starts from / uses a picture is never shown when the director's last
   message asked for words only / no picture: sent back once, then one plain app line, nothing spent.
   TRUE cases (a picture asked for, "no picture changes", a real text to video card, no picture words) untouched. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const LIVE_ASK = "Make Storyboard shot 1C's video from its words only, no picture. Show me engine, size, length first and WAIT for my go. No other questions.";
const LIVE_CARD = "Make Shot 1C with Kling 4.0 Flash? Starts from first frame (1C's picture). Uses: first frame (1C's picture), the action words and 5 s. Skips nothing. Go ahead? Kling 4.0 Flash · fal.ai · 5 s · 1472×624";
const WORDS_CARD = 'Make a new Text to Video shot with Kling 4.0 Flash? Starts from nothing picked yet. Uses: the action words and 5 s. Skips nothing. Go ahead?';
const INGREDIENTS_CARD = "Make Shot 1C with Veo 4? Starts from ingredients. Uses: Teresa's picture, the place (Kitchen), the action words and 5 s. Skips nothing. Go ahead?";
const SKIPS_PICTURE_CARD = "Make Shot 1C with Kling 4.0 Flash? Starts from nothing picked yet. Uses: the action words and 5 s. Skips: Teresa's picture (Kling can't take reference pictures). Go ahead?";

const ran: string[] = [];
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string; args?: { job?: string } }) => {
        ran.push(call.tool);
        if (call.tool === 'makeSegment') return { status: 'needs-approval', tool: 'makeSegment', args: call.args ?? {}, prompt: call.args?.job === 'text-to-video' ? WORDS_CARD : LIVE_CARD };
        return { status: 'done', result: { ok: true, message: `${call.tool} done.` } };
    }),
}));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { runADLoop, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { pictureCardMiss, pictureCardLine } from '@/lib/assistant-director/ad-claim-proof';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { __resetManners } from '@/lib/assistant-director/ad-manners';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { useErrorLogStore, setBellProjectSource } from '@/stores/error-log-store';

async function run(director: string, replies: string[]) {
    ran.length = 0; __resetADJobs();
    const turns: ADLoopTurn[] = [{ role: 'user', content: director }];
    const cards: string[] = [];
    let i = 0;
    beginADMove();
    const stop = await runADLoop({ askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: (t) => { turns.push(t); }, onApproval: (o) => { cards.push(o.prompt); }, getTurns: () => turns });
    endADMove();
    const mine = turns.slice(1);
    return {
        stop, cards,
        shown: mine.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content),
        steps: mine.filter((t) => t.step).map((t) => t.step!),
        notes: mine.filter((t) => t.hidden && t.role === 'user').map((t) => t.content),
    };
}
beforeEach(() => {
    useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
    setBellProjectSource(() => 'p1');
    __resetManners();
});

const PICTURE_CALL = '{"tool":"makeSegment","args":{"segmentId":"seg-1c"}}';
const WORDS_CALL = '{"tool":"makeSegment","args":{"job":"text-to-video","prompt":"Leo walks in","start":0}}';

describe('slips-2 — words only never becomes a card that starts from the picture', () => {
    it('the live ask + the live card → a miss naming 1C', () => {
        expect(pictureCardMiss(LIVE_ASK, LIVE_CARD)).toEqual({ shot: '1C', what: 'first-frame' });
        expect(pictureCardMiss(LIVE_ASK, INGREDIENTS_CARD)?.what).toBe('pictures');
        expect(pictureCardLine({ shot: '1C', what: 'first-frame' }))
            .toBe("That would start from 1C's picture, and you asked for words only. A words-only video is a Muybridge shot of its own — want me to make one from 1C's words?");
    });
    it.each([
        'Make 1C from text only.', 'make 1C without a picture', 'Make the video for 1C with no image', 'only from its words, please',
        'Haz el video de 1C solo con sus palabras, sin imagen.', 'Video de 1C sin foto', 'Solo texto para 1C',
    ])('no-picture ask: %s', (ask) => { expect(pictureCardMiss(ask, LIVE_CARD)).toBeDefined(); });
    it.each([
        'Make 1C from its picture.', 'No music, just the picture.', "Don't change the picture, make the video.",
        'No picture changes — make 1C.', 'Make 1C with Kling.',
    ])('TRUE — not a no-picture ask: %s', (ask) => { expect(pictureCardMiss(ask, LIVE_CARD)).toBeUndefined(); });
    it('TRUE — a real text to video card, and a card that only SKIPS a picture, pass', () => {
        expect(pictureCardMiss(LIVE_ASK, WORDS_CARD)).toBeUndefined();
        expect(pictureCardMiss(LIVE_ASK, SKIPS_PICTURE_CARD)).toBeUndefined();
    });

    it('loop: the picture card is not shown → sent back once with the page rule; the second try → one plain line, no card', async () => {
        const r = await run(LIVE_ASK, ['Here is the card.\n' + PICTURE_CALL, PICTURE_CALL]);
        expect(r.cards).toEqual([]);
        expect(r.stop).toBe('talked');
        expect(r.steps.filter((s) => s.startsWith('Honesty check · the card used a picture you said not to use'))).toHaveLength(2);
        expect(r.notes.some((n) => /makeSegment/.test(n) && /text to video/i.test(n))).toBe(true);
        expect(r.shown.at(-1)).toBe(pictureCardLine({ shot: '1C', what: 'first-frame' }));
    });
    it('loop: after the send-back the AD offers a real text to video card → that card is shown', async () => {
        const r = await run(LIVE_ASK, [PICTURE_CALL, WORDS_CALL]);
        expect(r.cards).toEqual([WORDS_CARD]);
        expect(r.stop).toBe('needs-approval');
    });
    it('TRUE loop: "Make 1C from its picture" → the picture card is shown at once', async () => {
        const r = await run('Make Shot 1C from its picture. Show me the card first.', [PICTURE_CALL]);
        expect(r.cards).toEqual([LIVE_CARD]);
        expect(r.steps.some((s) => s.includes('picture you said not to use'))).toBe(false);
    });
});
