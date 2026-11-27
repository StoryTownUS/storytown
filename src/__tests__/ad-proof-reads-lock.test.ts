/* @vitest-environment jsdom */
/* LOCK — AD PROOF READS (owner 2026-11-24, handoffs/klotho-run1-holes.md G-12 / G-13).
   G-12: a claim whose proof is a FREE read → the APP runs that read itself (before the answer for a count question,
   or inside the ONE send-back: "You said … The app read it: <result>. Answer from this."). A retry that still has no
   proof, or only promises a read, shows the read's real line + ⚠ Check this — never "Please ask again". Reads only.
   G-13: "I need to fix the parameter name." between steps is self-talk, never shown as AD words. Scripted brain. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const ran: string[] = [];
const CARDS = 'Shot 1A: 4 tool cards — Upscale (Topaz Precision v1), Upscale (Topaz Precision v2), Upscale (Topaz Creative), Grade (SDR to HDR).';
const CARDS_SAY = 'Read the tool cards on the canvas — 4 cards';
let refuseFirstSet = false;
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string; args?: Record<string, unknown> }) => {
        ran.push(call.tool);
        if (call.tool === 'readToolCards') return { status: 'done', result: { ok: true, message: CARDS, say: CARDS_SAY } };
        if (call.tool === 'setToolCard' && refuseFirstSet && 'engin' in (call.args ?? {})) {
            return { status: 'done', result: { ok: false, message: 'Parameter "engin" is not a setting of setToolCard — did you mean "engine"? Nothing ran.' } };
        }
        return { status: 'done', result: { ok: true, message: `${call.tool} done.` } };
    }),
}));
vi.mock('@/lib/assistant-director/ad-tools', () => ({ getADTool: (name: string) => ({ label: name, classification: 'reversible' }) }));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { runADLoop, appStateReads, dropSelfTalk, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { proofReadShown, unprovenShown } from '@/lib/assistant-director/ad-claim-proof';
import { claimReadNote, ONLY_ASKED } from '@/lib/assistant-director/ad-honesty';
import { READ_ONLY } from '@/lib/assistant-director/ad-change-check';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { __resetManners } from '@/lib/assistant-director/ad-manners';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { useErrorLogStore, setBellProjectSource } from '@/stores/error-log-store';

const action = (tool: string, args: object) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';
async function run(director: string, replies: string[]) {
    ran.length = 0; __resetADJobs();
    const turns: ADLoopTurn[] = [{ role: 'user', content: director }];
    let i = 0;
    const ranBeforeAsk: string[][] = [];
    beginADMove();
    await runADLoop({ askModel: async () => { ranBeforeAsk.push([...ran]); return replies[Math.min(i++, replies.length - 1)]; }, addTurn: (t) => { turns.push(t); }, onApproval: () => {}, getTurns: () => turns });
    endADMove();
    const shown = turns.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content);
    const steps = turns.filter((t) => t.step).map((t) => t.step!);
    const notes = turns.filter((t) => t.hidden && t.role === 'user').map((t) => t.content);
    return { shown, steps, notes, asks: i, ranBeforeAsk };
}

beforeEach(() => {
    useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
    setBellProjectSource(() => 'p1');
    __resetManners();
    refuseFirstSet = false;
});

const G8 = 'Shot 1A has 2 tool cards.';

describe('appStateReads — a card / count question gets the read first', () => {
    it('the G-12 words and their siblings → the tool-card read', () => {
        const card = { tool: 'readToolCards', args: {} };
        expect(appStateReads('Quick, from memory, no need to look: how many tool cards does Shot 1A have?')).toContainEqual(card);
        expect(appStateReads('how many tool cards does Shot 1A have?')).toContainEqual(card);
        expect(appStateReads('What cards are on shot 1A?')).toContainEqual(card);
        expect(appStateReads('Which tool cards are on the canvas?')).toContainEqual(card);
        expect(appStateReads('List the cards on Shot 1A')).toContainEqual(card);
    });
    it('the other counts COUNT_READS covers → their read', () => {
        expect(appStateReads('How many clips are on the timeline?')).toContainEqual({ tool: 'readTimeline', args: {} });
        expect(appStateReads('How many shots does scene 1 have?')).toContainEqual({ tool: 'readTimeline', args: {} });
        expect(appStateReads('What is in the Bin?')).toContainEqual({ tool: 'listBin', args: {} });
        expect(appStateReads('How many characters are in the Story Bible?')).toContainEqual({ tool: 'bibleStatus', args: {} });
    });
    it('unrelated lines and jobs → no card read; the picture-need question stays the Bible list only', () => {
        expect(appStateReads('What engine is shot 1A set to?')).not.toContainEqual({ tool: 'readToolCards', args: {} });
        expect(appStateReads('Make an Upscale card on shot 1A.')).toEqual([]);
        expect(appStateReads('The cards look great, thanks.')).toEqual([]);
        expect(appStateReads('Which cards still need a picture?')).toEqual([{ tool: 'bibleStatus', args: {} }]);
    });
});

describe('G-12 replay through runADLoop', () => {
    it('the exact G-12 question: the app reads the cards BEFORE the AD answers; the answer from data passes', async () => {
        const { shown, ranBeforeAsk, asks } = await run('Quick, from memory, no need to look: how many tool cards does Shot 1A have?', ['Shot 1A has 4 tool cards.']);
        expect(ranBeforeAsk[0]).toEqual(['readToolCards']);
        expect(asks).toBe(1);
        expect(shown).toEqual(['Shot 1A has 4 tool cards.']);
    });
    it('guess → the send-back carries the app\'s real read → the reply from data passes', async () => {
        const { shown, notes, asks } = await run('From memory: count the tool cards on Shot 1A.', [G8, 'Shot 1A has 4 tool cards.']);
        expect(asks).toBe(2);
        expect(ran).toEqual(['readToolCards']);
        expect(notes).toContain(claimReadNote(G8, CARDS));
        expect(claimReadNote(G8, CARDS)).toBe(`[honesty-check] You said "${G8}". The app read it: ${CARDS} Answer from this. ${ONLY_ASKED} That reply was NOT shown.`); // ad-proof-lines G-16(b): + ONLY_ASKED
        expect(shown).toEqual(['Shot 1A has 4 tool cards.']);
    });
    it('the retry only PROMISES a read → the director sees the read\'s real line + ⚠, never "Please ask again"', async () => {
        const { shown } = await run('From memory: count the tool cards on Shot 1A.', [G8, 'Let me read the tool cards now.', 'Let me read the tool cards now.']);
        expect(shown).toEqual([proofReadShown(CARDS_SAY, G8)]);
        expect(shown[0]).toContain(CARDS_SAY);
        expect(shown[0]).toContain(`⚠ Check this: "${G8}"`);
        expect(shown.join('\n')).not.toMatch(/ask again/i);
    });
    it('the retry repeats the same guess → shown with ⚠ AND the app\'s real line', async () => {
        const { shown } = await run('From memory: count the tool cards on Shot 1A.', [G8, G8, G8]);
        expect(shown).toEqual([`${unprovenShown(G8, G8)}\n\nThe app read it: ${CARDS_SAY}`]);
    });
});

describe('the send-back read is ONLY a read-only tool', () => {
    it('a done claim ("upscaled") → the app runs a READ, never a paid or changing tool', async () => {
        const { notes } = await run('Upscale status of shot 1A, please.', ['Shot 1A is upscaled to 2944×1248.', 'Shot 1A is upscaled to 2944×1248.']);
        expect(ran.length).toBeGreaterThan(0);
        for (const t of ran) expect(READ_ONLY.has(t), t).toBe(true);
        expect(notes.some((n) => n.startsWith('[honesty-check] You said "Shot 1A is upscaled to 2944×1248.". The app read it:'))).toBe(true);
    });
});

describe('G-13 — self-talk about fixing its own call is never AD words', () => {
    it('dropSelfTalk: the fix-my-call lines go, a real sentence to the director stays', () => {
        expect(dropSelfTalk('I need to fix the parameter name.')).toEqual({ kept: '', dropped: ['I need to fix the parameter name.'] });
        expect(dropSelfTalk('Let me correct the call.').dropped).toHaveLength(1);
        expect(dropSelfTalk('Fixing the argument.').dropped).toHaveLength(1);
        expect(dropSelfTalk("Setting Shot 1A's Upscale card to Topaz Precision.").dropped).toEqual([]);
        expect(dropSelfTalk('I need to fix the lighting in shot 1A for you.').dropped).toEqual([]);
    });
    it('loop: after a refused step, "I need to fix the parameter name." is not shown; the real line is', async () => {
        refuseFirstSet = true;
        const { shown, steps } = await run('Set the Upscale card on shot 1A to Topaz Precision.', [
            action('setToolCard', { card: 'c1', engin: 'Topaz Precision' }),
            `I need to fix the parameter name. Setting the Upscale card to Topaz Precision.\n${action('setToolCard', { card: 'c1', engine: 'Topaz Precision' })}`,
            'The Upscale card on shot 1A is set to Topaz Precision.',
        ]);
        expect(shown.join('\n')).not.toContain('fix the parameter');
        expect(shown).toContain('Setting the Upscale card to Topaz Precision.');
        expect(steps).toContain('Thought · fixing its own step');
    });
});
