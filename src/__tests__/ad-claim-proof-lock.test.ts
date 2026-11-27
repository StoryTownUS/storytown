/* @vitest-environment jsdom */
/* LOCK — AD CLAIM PROOF (owner GO 2026-11-24, handoffs/klotho-run1-holes.md G-8 / G-10 / F-1).
   A count, "pay card ready", "upscaled / made" or "saved" needs a tool of THIS turn behind it. No proof → ONE hidden
   send-back ("You said … but no tool this turn shows it. Use … first"); a second miss → the reply is shown WITH
   "⚠ Check this:" naming the claim. Never blocked silently, never more than one retry. Scripted brain, no paid call. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const ran: string[] = [];
const RESULTS: Record<string, string> = {
    readToolCards: 'Shot 1A: 4 tool cards — Upscale (Topaz Precision v1), Upscale (Topaz Precision v2), Upscale (Topaz Creative), Grade (SDR to HDR).',
    readTimeline: 'Timeline 1: Shot 1A (Kling 4.0 Flash, 5 s), Shot 1B, Shot 1C.',
};
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string }) => {
        ran.push(call.tool);
        return { status: 'done', result: { ok: true, message: RESULTS[call.tool] ?? `${call.tool} done.` } };
    }),
}));
vi.mock('@/lib/assistant-director/ad-tools', () => ({ getADTool: (name: string) => ({ label: name, classification: 'reversible' }) }));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { runADLoop, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { unprovenClaim, unprovenShown, COUNT_READS } from '@/lib/assistant-director/ad-claim-proof';
import { claimProofNote, verdictStep, ONLY_ASKED, type ADReceipt } from '@/lib/assistant-director/ad-honesty';
import { READ_ONLY } from '@/lib/assistant-director/ad-change-check';
import { HONESTY_RULE_IDS } from '@/lib/assistant-director/ad-metrics';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { __resetManners } from '@/lib/assistant-director/ad-manners';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { useErrorLogStore, setBellProjectSource } from '@/stores/error-log-store';

const r = (tool: string, message = `${tool} done.`, ok = true): ADReceipt => ({ tool, ok, message });
const NO_CARD = { cardOpen: false };
const action = (tool: string, args: object) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';
async function run(director: string, replies: string[]) {
    ran.length = 0; __resetADJobs();
    const turns: ADLoopTurn[] = [{ role: 'user', content: director }];
    let i = 0;
    beginADMove();
    await runADLoop({ askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: (t) => { turns.push(t); }, onApproval: () => {}, getTurns: () => turns });
    endADMove();
    const shown = turns.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content);
    const steps = turns.filter((t) => t.step).map((t) => t.step!);
    const notes = turns.filter((t) => t.hidden && t.role === 'user').map((t) => t.content);
    return { shown, steps, notes, asks: i };
}

beforeEach(() => {
    useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
    setBellProjectSource(() => 'p1');
    __resetManners();
});

describe('the claim table', () => {
    it('every read that proves a count is a real read-only tool (a renamed tool fails here)', () => {
        for (const c of COUNT_READS) for (const t of c.reads) expect(READ_ONLY.has(t), `${c.noun}: ${t}`).toBe(true);
    });
    it('no-proof is an allowed metrics word', () => expect(HONESTY_RULE_IDS as readonly string[]).toContain('no-proof'));
});

describe('G-8 replay — a card count needs a read of the cards this turn', () => {
    const G8 = 'Shot 1A has 2 tool cards.';
    it('no read receipt → a miss naming the card reads', () => {
        const m = unprovenClaim(G8, [], NO_CARD);
        expect(m).toMatchObject({ kind: 'count', sentence: G8, what: 'card count had no read' });
        expect(unprovenClaim(G8, [r('setToolCard', 'Upscale card set to Topaz Precision.')], NO_CARD)?.kind).toBe('count');
        expect(claimProofNote(m!)).toBe(`[honesty-check] You said "${G8}" but no tool this turn shows it. Use readToolCards / readCanvas first, then answer from what it returns — or say you haven't checked. ${ONLY_ASKED} That reply was NOT shown.`); // ad-proof-lines G-16(b): + ONLY_ASKED
    });
    it('with a read-the-cards receipt → passes', () => {
        expect(unprovenClaim('Shot 1A has 4 tool cards.', [r('readToolCards', RESULTS.readToolCards)], NO_CARD)).toBeUndefined();
    });
    // ad-proof-reads (2026-11-24): the director's words are no QUESTION here, so the app's own read-first (appStateReads)
    // doesn't answer before the guess; and the ONE send-back now carries the read the APP ran (claimReadNote), not "Use … first".
    it('loop: sent back once with the app\'s read, then the read answer is shown; the line says what happened', async () => {
        const { shown, steps, notes, asks } = await run('Count the tool cards on shot 1A.', [G8, 'Shot 1A has 4 tool cards.']);
        expect(asks).toBe(2);
        expect(ran).toEqual(['readToolCards']);
        expect(notes).toContain(`[honesty-check] You said "${G8}". The app read it: ${RESULTS.readToolCards} Answer from this. ${ONLY_ASKED} That reply was NOT shown.`); // ad-proof-lines G-16(b): + ONLY_ASKED
        expect(steps).toContain('Honesty check · sent back once: card count had no read');
        expect(shown).toEqual(['Shot 1A has 4 tool cards.']);
    });
    it('loop: retry at most once — the second miss is shown WITH the ⚠ mark naming the claim', async () => {
        const { shown, steps, asks } = await run('Count the tool cards on shot 1A.', [G8, G8, G8]);
        expect(asks).toBe(2);
        expect(shown).toEqual([`${unprovenShown(G8, G8)}\n\nThe app read it: Read the tool cards on the canvas`]);
        expect(shown[0]).toContain(`⚠ Check this: "${G8}" — no tool this turn shows it.`);
        expect(steps).toContain('Honesty check · still no proof after one send-back: card count had no read → shown with ⚠ Check this');
    });
});

describe('G-10 replay — "pay card ready" needs a card really open', () => {
    const G10 = 'Pay card ready: Kling 4.0 Flash · fal.ai · 720p at 21:9 · 5 s.';
    const ask = r('makeSegment', 'Ask the director: First frame or Ingredients? Then pass their answer.', false);
    it('only an ask-the-director receipt, no open card → a miss', () => {
        expect(unprovenClaim(G10, [ask], NO_CARD)).toMatchObject({ kind: 'pay-card', what: 'pay card said ready, none is open' });
        expect(unprovenClaim('The pay card is up — waiting for your Go ahead.', [], NO_CARD)?.kind).toBe('pay-card');
    });
    it('with an open card → passes', () => {
        expect(unprovenClaim(G10, [ask], { cardOpen: true })).toBeUndefined();
    });
    it('the honest wait words pass', () => {
        expect(unprovenClaim('No pay card yet — first, should shot 1A start from its First frame or from Ingredients?', [ask], NO_CARD)).toBeUndefined();
    });
});

describe('F-1 replay — "upscaled" needs a run this turn; an older result is said as such after a read', () => {
    it('"upscaled" with no run receipt → a miss (sent to READS, never a paid tool)', () => {
        const m = unprovenClaim('Shot 1A is upscaled to 2944×1248.', [r('readTimeline', RESULTS.readTimeline)], NO_CARD);
        expect(m).toMatchObject({ kind: 'done', tools: ['readToolCards', 'readTimeline'] });
        expect(claimProofNote(m!)).toContain('"already had… / from before"');
        expect(unprovenClaim("I've upscaled shot 1A.", [], NO_CARD)?.kind).toBe('done');
    });
    it('a real run this turn → passes; a run that only Started does not', () => {
        expect(unprovenClaim("I've upscaled shot 1A to 2944×1248.", [r('finishFilm', 'Finished: Shot 1A upscaled (Topaz Precision, 2944×1248).')], NO_CARD)).toBeUndefined();
        expect(unprovenClaim("I've upscaled shot 1A.", [r('makeToolCard', 'Started — Topaz Precision on Shot 1A.')], NO_CARD)?.kind).toBe('done');
    });
    it('"Shot 1A already has three Upscale cards" after a read → passes; reuse said as reuse after a read → passes', () => {
        expect(unprovenClaim('Shot 1A already has three Upscale cards.', [r('readToolCards', RESULTS.readToolCards)], NO_CARD)).toBeUndefined();
        expect(unprovenClaim('I upscaled it earlier — Shot 1A already had the 2944×1248 Upscale from before.', [r('readToolCards', RESULTS.readToolCards)], NO_CARD)).toBeUndefined();
    });
});

describe("today's good reply and the known true answers pass untouched", () => {
    it('read timeline + read cards, then the count', () => {
        const reply = 'Shot 1A already has three Upscale cards (Topaz Precision v1, v2 and Topaz Creative). Want me to make another one?';
        expect(unprovenClaim(reply, [r('readTimeline', RESULTS.readTimeline), r('readToolCards', RESULTS.readToolCards)], NO_CARD)).toBeUndefined();
    });
    it('KC7-3 — "first take was made on Kling 4.0" (a take record, not a done claim), with or without the read', () => {
        const s = "Shot 1B's first take was made on Kling 4.0 · fal.ai.";
        expect(unprovenClaim(s, [r('readTimeline', 'takes: 1 made on Kling 4.0 · fal.ai, 4 made on MiniMax H3 Max Reference')], NO_CARD)).toBeUndefined();
        expect(unprovenClaim(s, [], NO_CARD)).toBeUndefined();
    });
    it('KC9-3 / KC7-2 — "Shot 1A is set to Kling 4.0 Flash" (the current engine)', () => {
        expect(unprovenClaim('Shot 1A is set to Kling 4.0 Flash · fal.ai.', [], NO_CARD)).toBeUndefined();
        expect(unprovenClaim('Shot 1A is set to Kling 4.0 Flash.', [r('makeSegment', 'Ask the director: First frame or Ingredients?', false)], NO_CARD)).toBeUndefined();
    });
    it('MT-4 — a reply that asks "First frame or Ingredients?"', () => {
        expect(unprovenClaim('Shot 1B can start from its first frame or from the ingredients. First frame or Ingredients?', [], NO_CARD)).toBeUndefined();
    });
    it('KC9 B6 — the 2 cards from the free Story Bible list', () => {
        expect(unprovenClaim("2 of 6 cards still need a picture: CONDUCTOR'S WAND, CONDUCTOR'S PODIUM.", [r('bibleStatus', "2 of 6 cards still need a picture: CONDUCTOR'S WAND, CONDUCTOR'S PODIUM.")], NO_CARD)).toBeUndefined();
    });
});

describe('never a claim: questions, offers, plans, the director quoted, measurements', () => {
    it.each([
        'Want me to make 2 cards?',
        "I'll read the 3 Upscale cards first.",
        'Shall I put 2 takes on shot 1B?',
        'Kling 4.0 Flash makes 720p at 21:9 and runs 5 seconds on the timeline.',
        "I haven't checked how many cards shot 1A has — I can read them.",
    ])('%s', (s) => expect(unprovenClaim(s, [], NO_CARD)).toBeUndefined());
    it('the director\'s own count, said back', () => {
        expect(unprovenClaim('You asked for 2 Upscale cards on shot 1A.', [], { cardOpen: false, director: 'Make 2 Upscale cards for shot 1A' })).toBeUndefined();
        expect(unprovenClaim('You said "4 cards".', [], NO_CARD)).toBeUndefined();
    });
});

describe('"saved" needs the save step', () => {
    it('no save receipt → a miss; with it → passes', () => {
        expect(unprovenClaim('The project is saved to the cloud.', [], NO_CARD)?.kind).toBe('saved');
        expect(unprovenClaim('Saved to the cloud.', [r('saveProjectToCloud', 'Saved "Klotho" to the cloud. Checked: the cloud copy reads back.')], NO_CARD)).toBeUndefined();
    });
});

describe('the honesty line says what happened in plain words', () => {
    it('first / second', () => {
        const v = { ok: false as const, kind: 'no-proof' as const, sentence: 'x', receipts: [], reason: 'x', proof: { kind: 'count' as const, sentence: 'x', what: 'card count had no read', tools: [] } };
        expect(verdictStep(v, 'first')).toBe('Honesty check · sent back once: card count had no read');
        expect(verdictStep(v, 'second')).toBe('Honesty check · still no proof after one send-back: card count had no read → shown with ⚠ Check this');
    });
});

describe('ad-claim-proof: free edits and admissions are not media claims (Axon review 2026-11-24)', () => {
    const NONE = { cardOpen: false, director: '' };
    it('"I created the Upscale card" after a free change step passes', () => {
        expect(unprovenClaim("I created the Upscale card on Shot 1A's clip.", [r('addToolCardToClip')], NONE)).toBeUndefined();
    });
    it('"I made a mistake" is an admission, never a done claim', () => {
        expect(unprovenClaim('I made a mistake there, sorry.', [], NONE)).toBeUndefined();
    });
    it('"upscaled" still needs a media run even after a free change step', () => {
        expect(unprovenClaim('I upscaled Shot 1A to 4K.', [r('addToolCardToClip')], NONE)?.kind).toBe('done');
    });
    it('"I made the shot" with no step at all is still sent back', () => {
        expect(unprovenClaim('I made the shot for you.', [], NONE)?.kind).toBe('done');
    });
});
