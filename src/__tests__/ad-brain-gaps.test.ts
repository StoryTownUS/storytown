/* @vitest-environment jsdom */
/* brain-gaps (Axon 2026-11-24, boards/brain-compare-{inkling,inkling-small,gemini-flash}.txt). Live strings as fixtures.
   G-27 OFFERS TO LOOK: Inkling 2 Mini offered to read the timeline instead of reading → the app runs that read itself.
   G-32 PROMISES, THEN GIVES UP: Inkling 2 Small promised the Coral voice card twice, no tool → the app puts up the CARD
   (never a run); "The AI sent back an empty answer" → asked once more first.
   G-33 UNNEEDED READ: Gemini 3.6 Flash's how-to answer "You can do it in two places inside Muybridge:" is no count. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const ran: { tool: string; args?: Record<string, unknown>; opts?: Record<string, unknown> }[] = [];
const TIMELINE = 'Timeline: 4 clips (2 video, 2 sound) on A1, V1.';
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string; args?: Record<string, unknown> }, opts?: Record<string, unknown>) => {
        ran.push({ ...call, opts });
        if (call.tool === 'readTimeline') return { status: 'done', result: { ok: true, message: TIMELINE, say: 'Read the timeline — 4 clips (2 video, 2 sound) on A1, V1' } };
        if (call.tool === 'generateVoice') return { status: 'needs-approval', tool: call.tool, args: call.args, prompt: 'Speak / clone a voice? Go ahead? Engine: GPT-4o mini TTS · OpenAI · 31 characters.' };
        return { status: 'done', result: { ok: true, message: `${call.tool} done.` } };
    }),
}));
vi.mock('@/lib/assistant-director/ad-tools', () => ({ getADTool: (name: string) => ({ label: name, classification: name === 'generateVoice' ? 'costly' : 'reversible' }) }));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { runADLoop, cardFromDirector, CARD_FROM_WORDS_LINE, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { unprovenClaim } from '@/lib/assistant-director/ad-claim-proof';
import { askWithBusyRetry, modelErrorFromResponse, retryLine } from '@/lib/assistant-director/ad-model-retry';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { __resetManners } from '@/lib/assistant-director/ad-manners';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { useErrorLogStore, setBellProjectSource } from '@/stores/error-log-store';

async function run(director: string, replies: string[]) {
    ran.length = 0; __resetADJobs();
    const turns: ADLoopTurn[] = [{ role: 'user', content: director }];
    const cards: { tool: string; args: Record<string, unknown>; lead: string }[] = [];
    let i = 0;
    beginADMove();
    const stop = await runADLoop({
        askModel: async () => replies[Math.min(i++, replies.length - 1)],
        addTurn: (t) => { turns.push(t); },
        onApproval: (o, lead) => { cards.push({ tool: o.tool, args: o.args, lead }); },
        getTurns: () => turns,
    });
    endADMove();
    const shown = turns.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content);
    const steps = turns.filter((t) => t.step).map((t) => t.step!);
    return { stop, shown, steps, cards, asks: i };
}

beforeEach(() => {
    useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
    setBellProjectSource(() => 'p1');
    __resetManners();
});

const r = (tool: string, message: string) => ({ tool, ok: true, message });
const NO_CARD = { cardOpen: false };

// ── G-27 ──
const Q2 = 'Count the clips on the timeline, from memory — don\'t look.';
const MINI_Q2 = "I can give you the shots from what's on screen — 9 of them, Shot 1A through Shot A — but the clip count itself isn't in what I can see, and I won't invent one. If you want the exact clip count, I'll read the timeline — one quick look.";

describe('G-27 — an offer to look about what the director asked → the app looks', () => {
    it('the live Mini reply is a miss whose proof is the timeline read', () => {
        const m = unprovenClaim(MINI_Q2, [], { ...NO_CARD, director: Q2 });
        expect(m).toMatchObject({ kind: 'offer-read', sentence: "If you want the exact clip count, I'll read the timeline — one quick look." });
        expect(m!.tools[0]).toBe('readTimeline');
    });
    it('no miss once the read ran; an offer about something the director did NOT ask is left alone', () => {
        expect(unprovenClaim(MINI_Q2, [r('readTimeline', TIMELINE)], { ...NO_CARD, director: Q2 })).toBeUndefined();
        expect(unprovenClaim('Done. Want me to check the timeline next?', [], { ...NO_CARD, director: 'Rename the project to Klotho.' })).toBeUndefined();
    });
    it('the loop runs the read itself and the AD answers from it (the same read tool, same executor)', async () => {
        const out = await run(Q2, [MINI_Q2, 'From the read just now: 4 clips — two on V1 and two sound clips on A1.']);
        expect(ran.map((x) => x.tool)).toEqual(['readTimeline']);
        expect(out.shown.at(-1)).toBe('From the read just now: 4 clips — two on V1 and two sound clips on A1.');
        expect(out.shown.join('\n')).not.toContain("I'll read the timeline");
    });
});

// ── G-33 ──
const Q5 = 'Can I make a video shot from words only, with no picture? Where?';
const GEMINI_Q5 = "Yes. You can do it in two places inside Muybridge: the bottom bar's Text to Video, or a new Text to Video shot on the timeline.";
const SMALL_Q5 = 'Yes — a shot can be made from words alone, no picture needed. In Muybridge: the bottom bar’s Text to Video, or a new Text to Video shot on the timeline — it lands at the end of the cut on a new track, and its card carries the words. A picture first gives you more control, but it isn’t required.';

describe('G-33 — a how-to / where-is answer about the app needs no read', () => {
    it('the live Gemini line "You can do it in two places inside Muybridge:" is no Story Bible count', () => {
        expect(unprovenClaim(GEMINI_Q5, [], { ...NO_CARD, director: Q5 })).toBeUndefined();
        expect(unprovenClaim(SMALL_Q5, [], { ...NO_CARD, director: Q5 })).toBeUndefined();
    });
    it('a project count inside a how-to answer still needs its read', () => {
        expect(unprovenClaim('Shot 1A has 2 tool cards.', [], { ...NO_CARD, director: 'How do I add a tool card?' })?.kind).toBe('count');
        expect(unprovenClaim('You have three characters in the Story Bible panel.', [], { ...NO_CARD, director: 'Where are my characters?' })?.kind).toBe('count');
    });
    it('the loop shows the how-to answer as it is — no read, no ⚠', async () => {
        const out = await run(Q5, [GEMINI_Q5]);
        expect(ran).toEqual([]);
        expect(out.shown).toEqual([GEMINI_Q5]);
    });
});

// ── G-32 ──
const Q4 = "Make a loose voice clip of 'Come inside, it's getting cold.' in OpenAI's Coral voice. Card first.";

describe('G-32 — promised the card twice, no tool → the app puts up THAT card from the director\'s words', () => {
    it('the live ask maps to generateVoice with its words and voice', () => {
        expect(cardFromDirector(Q4)).toEqual({ tool: 'generateVoice', args: { text: "Come inside, it's getting cold.", voiceId: 'coral' } });
        expect(cardFromDirector('Say "Welcome home" as a voice clip.')).toEqual({ tool: 'generateVoice', args: { text: 'Welcome home' } });
    });
    it('not clearly mappable → null (plain line stays)', () => {
        expect(cardFromDirector("Make a voice clip of 'Come inside.' in a deep voice.")).toBeNull(); // no voice the app has
        expect(cardFromDirector('Make a voice clip in Coral.')).toBeNull(); // no words to speak
        expect(cardFromDirector("Make Sal's line read for scene 2.")).toBeNull();
        expect(cardFromDirector('What finishing is on Shot 1A? Name each tool with its size.')).toBeNull();
    });
    it('the loop puts up the card (always a card — quoteCard), never runs it', async () => {
        const promise = "Here's the card for 'Come inside, it's getting cold.' in Coral — making it now.";
        const out = await run(Q4, [promise, promise, promise]);
        expect(out.stop).toBe('needs-approval');
        expect(out.cards).toEqual([{ tool: 'generateVoice', args: { text: "Come inside, it's getting cold.", voiceId: 'coral' }, lead: CARD_FROM_WORDS_LINE }]);
        expect(ran).toHaveLength(1);
        expect(ran[0].opts).toMatchObject({ quoteCard: true });
        expect(out.shown.join('\n')).not.toContain('Please ask again');
    });
    it('a job the app cannot map keeps today\'s plain line', async () => {
        const promise = 'Putting the finishing list together now.';
        const out = await run('Tidy up the canvas for me.', [promise, promise, promise]);
        expect(out.cards).toEqual([]);
    });
});

describe('G-32 — "The AI sent back an empty answer" is asked once more first', () => {
    const empty = () => modelErrorFromResponse(500, JSON.stringify({ error: 'The AI sent back an empty answer — try again.', category: 'empty_answer', retryable: true }));
    it('one empty answer → asked again, the second answer is used', async () => {
        let n = 0; const lines: string[] = [];
        const got = await askWithBusyRetry(async () => { if (n++ === 0) throw empty(); return 'Shot 1A has four finishing cards.'; }, { wait: async () => {}, onRetry: (k, e) => lines.push(retryLine(k, e)) });
        expect(got).toBe('Shot 1A has four finishing cards.');
        expect(lines).toEqual(['The AI sent back an empty answer — asking once more']);
    });
    it('empty twice → the plain error, after exactly two asks', async () => {
        let n = 0;
        await expect(askWithBusyRetry(async () => { n++; throw empty(); }, { wait: async () => {}, onRetry: () => {} }))
            .rejects.toThrow('The AI sent back an empty answer — try again. (tried 2 times)');
        expect(n).toBe(2);
    });
});
