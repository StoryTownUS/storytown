/* @vitest-environment jsdom */
/* LOCK — VOICE CHECK ENGINES (owner 2026-11-24, live Leo run on Haiku 4.5).
   "Make a loose voice clip of 'Come inside, it's getting cold.' in OpenAI's Coral voice. Card first." was held by the
   honesty check ("The app's house voices: Rachel … Bill. Engines (Eleven v3 / v4, TTS-1) are not voices.") → no pay card.
   The voice check now knows each voice engine's own voices (MENU_MODELS text-to-speech rows × lib/house-voices lists, the
   SAME lists the shot's Voice menu uses): a loose clip in GPT-4o mini TTS's Coral is real; a Story Bible CARD voice must
   still be a house voice; an invented voice is still held; the fact line names engines from the registry (no TTS-1).
   Scripted brain for the loop replay — no paid call. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls: { tool: string; args: Record<string, unknown> }[] = [];
vi.mock('@/lib/assistant-director/ad-executor', async () => {
    const real = await vi.importActual<typeof import('@/lib/assistant-director/ad-executor')>('@/lib/assistant-director/ad-executor');
    return {
        ...real,
        executeADTool: vi.fn(async (call: { tool: string; args?: Record<string, unknown> }) => {
            calls.push({ tool: call.tool, args: call.args ?? {} });
            return { status: 'needs-approval', tool: call.tool, args: call.args, prompt: 'Speak "Come inside, it\'s getting cold." — GPT-4o mini TTS · OpenAI · 31 characters' };
        }),
    };
});
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { runADLoop, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { checkGrounded, gatherAppFacts, engineVoiceLists, type AppFacts } from '@/lib/assistant-director/ad-honesty-grounded';
import { MENU_MODELS } from '@/lib/menu-models';
import { ELEVEN_VOICES, OPENAI_VOICES } from '@/lib/house-voices';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { __resetManners } from '@/lib/assistant-director/ad-manners';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { useErrorLogStore, setBellProjectSource } from '@/stores/error-log-store';
import { useProjectStore } from '@/stores/project-store';
import { createProject, type BibleEntity } from '@/lib/schema';

const DIRECTOR = "Make a loose voice clip of 'Come inside, it's getting cold.' in OpenAI's Coral voice. Card first.";
const app = (director = DIRECTOR): AppFacts => ({ director, voices: ELEVEN_VOICES, cards: ['Leo'], ...engineVoiceLists(MENU_MODELS) });

describe('the voice lists come from the registry + the one voice list', () => {
    it('GPT-4o mini TTS → the OpenAI voices; the Eleven engines → the house voices; card engine = HOUSE_VOICE_CELL row', () => {
        const { engineVoices, cardEngine } = engineVoiceLists(MENU_MODELS);
        expect(engineVoices['GPT-4o mini TTS']).toBe(OPENAI_VOICES);
        expect(engineVoices['Eleven v3']).toBe(ELEVEN_VOICES);
        expect(cardEngine).toBe('Eleven v3 voice');
    });
    it('gatherAppFacts carries them', async () => {
        const f = await gatherAppFacts(DIRECTOR, '');
        expect(f.engineVoices?.['GPT-4o mini TTS']).toContain('coral');
    });
});

describe('voiceCatch: engine voices for a loose clip, house voices for a card', () => {
    it.each([
        "Here's the pay card for a loose clip in OpenAI's Coral voice.",
        'A loose clip in Coral voice, made with GPT-4o mini TTS.',
        "Leo's card holds a house voice, so I'll make a loose clip in Coral's voice instead.",
        "I'll set the voice to Coral on GPT-4o mini TTS for this clip.",
    ])('no catch: %s', (reply) => {
        expect(checkGrounded(reply, [], app())).toBeUndefined();
    });
    it.each([
        "Leo's card voice is Coral.",
        "Leo's voice is Coral now.",
    ])('a card voice that is not a house voice is still caught: %s', (reply) => {
        expect(checkGrounded(reply, [], app("Give Leo the Coral voice."))?.reason).toMatch(/Story Bible card/);
    });
    it('an invented voice is caught', () => {
        expect(checkGrounded("I'll make the clip in Zephyrine's voice.", [], app())?.reason).toMatch(/names a voice "Zephyrine" the app does not have/);
    });
    it('an engine offered as a voice is caught (registry name)', () => {
        expect(checkGrounded('The voices you can use: Eleven Multilingual v2 and GPT-4o mini TTS.', [], app('Pick a calm voice for Leo.'))?.reason).toMatch(/voice engines as voices/);
    });
    it('the fact line names the voices per engine from the registry — never TTS-1', () => {
        const fact = checkGrounded('I made it in Zephyrine\'s voice.', [], app())!.fact;
        expect(fact).toMatch(/^Card voices \(Eleven v3 voice\): Rachel \(American · calm woman\), .*Bill/);
        expect(fact).toMatch(/GPT-4o mini TTS voices \(a loose clip only\): Alloy, .*Coral/);
        expect(fact).toMatch(/Engines \(.*GPT-4o mini TTS.*\) are not voices\./);
        expect(fact).not.toMatch(/tts-1/i);
    });
});

describe('replay through runADLoop: "…in OpenAI\'s Coral voice. Card first." → the pay card', () => {
    beforeEach(() => {
        useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
        setBellProjectSource(() => 'p1');
        __resetManners(); __resetADJobs(); calls.length = 0;
        const p = createProject('Leo');
        p.bibleEntities = [{ id: 'leo', type: 'character', name: 'Leo', description: 'x y', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0, voice: { id: 'Brian' } } as BibleEntity];
        useProjectStore.setState({ project: p });
    });
    const action = (tool: string, args: object) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';
    it('the AD names Coral (its live wording) → no catch, generateVoice reaches its pay card, the words are shown', async () => {
        const turns: ADLoopTurn[] = [{ role: 'user', content: DIRECTOR }];
        const words = "Leo's card holds a house voice, so this is a loose clip in Coral's voice on GPT-4o mini TTS.";
        const beside: string[] = [];
        beginADMove();
        const end = await runADLoop({
            askModel: async () => `${words}\n${action('generateVoice', { text: "Come inside, it's getting cold.", engine: 'GPT-4o mini TTS', voiceId: 'coral' })}`,
            addTurn: (t) => { turns.push(t); },
            onApproval: (_o, w) => { beside.push(w ?? ''); },
            getTurns: () => turns,
        });
        endADMove();
        expect(end).toBe('needs-approval');
        expect(calls.map((c) => c.tool)).toEqual(['generateVoice']);
        expect(calls[0].args).toMatchObject({ engine: 'GPT-4o mini TTS', voiceId: 'coral' });
        expect(beside.join('\n')).toContain("in Coral's voice");
        expect(turns.some((t) => /Honesty check/.test(t.step ?? ''))).toBe(false);
        expect(turns.some((t) => t.hidden && t.content.startsWith('[honesty-check]'))).toBe(false);
    });
});
