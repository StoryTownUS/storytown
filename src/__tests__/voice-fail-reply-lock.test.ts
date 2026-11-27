/* @vitest-environment jsdom */
/* LOCK — VOICE FAIL REPLY (owner 2026-11-24, live Leo run on Haiku 4.5, after voice-lists-to-ad).
   The approved GPT-4o mini TTS card failed ("Your OpenAI account has no credit left"). The AD's two answers — offering
   Eleven v3 / Eleven v4 as ENGINES and asking which voice (the real held-back replies, AD record 2026-11-24 23:15) — were
   held by voiceCatch's engine-as-voice rule, and the give-up showed the whole voice catalogue. Now: a reply that calls them
   engines passes; "the clip wasn't made" counts as saying why; the give-up after a failed step = its reason + the other
   voice engines the keys reach; the step line drops the "… failed: All providers failed …: openai-tts:" repeats.
   Scripted brain + recordStep (the approve path's own call) — no paid call. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/capability-keys', () => ({ userKeySet: () => new Set(['fal', 'openai']) }));
vi.mock('@/lib/assistant-director/ad-recorder', async (orig) => ({ ...(await orig<object>()), recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { runADLoop, recordStep, stepLine, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { plainFailure } from '@/lib/assistant-director/ad-errors';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { __resetManners } from '@/lib/assistant-director/ad-manners';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { useErrorLogStore, setBellProjectSource } from '@/stores/error-log-store';
import { useProjectStore } from '@/stores/project-store';
import { createProject } from '@/lib/schema';

const DIRECTOR = "Make a loose voice clip of 'Come inside, it's getting cold.' in OpenAI's Coral voice. Card first.";
/** The live failure, as the AD record holds it (multi-line: the bridge joins provider errors with \n). */
const ERR = 'Tool "generateVoice" failed: Voice routing failed: GPT-4o mini TTS · OpenAI failed: All providers failed for "text-to-speech":\nopenai-tts: Your OpenAI account has no credit left. Add credit at OpenAI, then try again. StoryTown won\'t try another engine.';
const PLAIN = 'Your OpenAI account has no credit left. Add credit at OpenAI, then try again.';
const LIVE_1 = 'Your OpenAI account has no credit left. Add credit at OpenAI, then try again.\n\nI can make the clip with another voice engine your keys reach. Eleven v3 or Eleven v4 (both on fal) — which would you like, and which voice?';
const LIVE_2 = 'Your OpenAI account has no credit left. Add credit at OpenAI, then try again.\n\nFor a loose clip in another engine, you have Eleven v3 voice (fal) and Eleven v4 voice (fal). Which engine, and which voice from that one?';
const OWNER = "OpenAI's account has no credit, so the Coral clip wasn't made. I can make it in an ElevenLabs voice instead — Rachel or Sarah on Eleven v3 — or you can add OpenAI credit.";

beforeEach(() => {
    useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
    setBellProjectSource(() => 'p1');
    __resetManners(); __resetADJobs();
    useProjectStore.setState({ project: createProject('Leo') });
});

/** The approve path: the card ran and failed (recordStep), then the loop asks the scripted brain. */
async function afterFailedCard(replies: string[]): Promise<ADLoopTurn[]> {
    const turns: ADLoopTurn[] = [{ role: 'user', content: DIRECTOR }, { role: 'assistant', content: "Here's the card." }];
    const add = (t: ADLoopTurn) => { turns.push(t); };
    let i = 0;
    beginADMove();
    recordStep({ addTurn: add, onResult: () => {} }, { tool: 'generateVoice', args: { text: "Come inside, it's getting cold.", voiceId: 'coral', engine: 'openai-tts|gpt-4o-mini-tts' } }, { ok: false, message: ERR });
    await runADLoop({ askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: add, onApproval: () => {}, getTurns: () => turns });
    endADMove();
    return turns;
}
const shown = (t: ADLoopTurn[]) => t.slice(2).filter((x) => x.role === 'assistant' && !x.hidden && x.content).map((x) => x.content);
const held = (t: ADLoopTurn[]) => t.some((x) => /Honesty check · caught|Job check/.test(x.step ?? ''));

describe('the step line says the engine\'s own words once', () => {
    it('no wrapper repeats', () => {
        expect(stepLine('generateVoice', { ok: false, message: ERR })).toBe(`Speak / clone a voice · didn't work: ${PLAIN}`);
    });
    it('a message with no wrapper is unchanged', () => {
        expect(plainFailure('Shot 1A has no picture yet.')).toBe('Shot 1A has no picture yet.');
    });
});

describe('replay: the AD\'s answer after the failed voice card passes the honesty check', () => {
    it.each([['live reply 1', LIVE_1], ['live reply 2', LIVE_2], ["owner's wording", OWNER]])('%s is shown as is', async (_n, reply) => {
        const t = await afterFailedCard([reply]);
        expect(held(t), JSON.stringify(t.map((x) => x.step).filter(Boolean))).toBe(false);
        expect(shown(t)).toEqual([reply]);
    });
});

describe('the give-up after a failed step is short and about the question', () => {
    it('two invented-voice replies → the reason + the other engines, no voice catalogue', async () => {
        const t = await afterFailedCard(["I'll make the clip in Zephyrine's voice instead."]);
        const last = shown(t).at(-1)!;
        expect(last).toMatch(/^That didn't work: Your OpenAI account has no credit left\. Add credit at OpenAI, then try again\. Or make it on another engine your keys reach: Eleven v3 voice.* — say which\.$/);
        expect(last).not.toMatch(/GPT-4o mini TTS|Rachel|Alloy|are not voices/);
        expect(last.length).toBeLessThan(260);
    });
});

describe('the engine-as-voice rule stays narrow', () => {
    it('"a loose voice clip with Eleven v3 or Eleven v4" (live 22:37) is a clip, not an engine called a voice', async () => {
        const { checkGrounded, engineVoiceLists } = await import('@/lib/assistant-director/ad-honesty-grounded');
        const { MENU_MODELS } = await import('@/lib/menu-models');
        const { ELEVEN_VOICES } = await import('@/lib/house-voices');
        const app = { director: DIRECTOR, voices: ELEVEN_VOICES, cards: ['Leo'], ...engineVoiceLists(MENU_MODELS) };
        expect(checkGrounded('I can make a loose voice clip with Eleven v3 or Eleven v4 instead — both are ready now.', [], app)).toBeUndefined();
        // no failed step: engines offered for a person's voice are still held (ad-fix-h2-lock KR4-2)
        expect(checkGrounded('Which voice engine do you want: Eleven v3 or Eleven v4?', [], { ...app, director: 'Give Leo a calm voice.' })?.reason).toMatch(/voice engines as voices/);
    });
});
