/* @vitest-environment jsdom */
/* LOCK — VOICE LISTS TO AD (owner 2026-11-24, live Leo run on Haiku 4.5, after voice-check-engines).
   "Make a loose voice clip of 'Come inside, it's getting cold.' in OpenAI's Coral voice. Card first." → the AD said
   "\"Coral\" is not a voice the app has. OpenAI's GPT-4o mini TTS engine offers voices like Rachel, Brian …" — both false,
   and the honesty check passed it. Now: generateVoice's text names each engine's own voices (lib/house-voices lists);
   a voice picks its engine (coral → GPT-4o mini TTS) and a voice on the wrong engine is refused before any pay card;
   the sound page names GPT-4o mini TTS's voices; voiceCatch holds "<engine> has <another engine's voice>".
   No paid call: a scripted brain + the real executor, which stops at the pay card. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/capability-keys', () => ({ userKeySet: () => new Set(['fal', 'openai']) }));
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'f-key', openaiKey: 'o-key' }) }));
vi.mock('@/lib/assistant-director/ad-recorder', async (orig) => ({ ...(await orig<object>()), recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { runADLoop, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { AD_SKILLS } from '@/lib/assistant-director/ad-skills';
import { SKILL_PAGE_LIMIT } from '@/lib/assistant-director/ad-skill-attach';
import { checkGrounded, engineVoiceLists, type AppFacts } from '@/lib/assistant-director/ad-honesty-grounded';
import { MENU_MODELS } from '@/lib/menu-models';
import { ELEVEN_VOICES, OPENAI_VOICES } from '@/lib/house-voices';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { __resetManners } from '@/lib/assistant-director/ad-manners';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { useErrorLogStore, setBellProjectSource } from '@/stores/error-log-store';
import { useProjectStore } from '@/stores/project-store';
import { createProject } from '@/lib/schema';

const DIRECTOR = "Make a loose voice clip of 'Come inside, it's getting cold.' in OpenAI's Coral voice. Card first.";
const LIVE = '"Coral" is not a voice the app has. OpenAI\'s GPT-4o mini TTS engine offers voices like Rachel, Brian, and others through the house list … GPT-4o mini TTS (OpenAI\'s engine) — same house voices, different engine sound.';
const app = (director = DIRECTOR): AppFacts => ({ director, voices: ELEVEN_VOICES, cards: ['Leo'], ...engineVoiceLists(MENU_MODELS) });
const TEXT = "Come inside, it's getting cold.";

beforeEach(() => {
    useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
    setBellProjectSource(() => 'p1');
    __resetManners(); __resetADJobs();
    useProjectStore.setState({ project: createProject('Leo') });
});

describe('the AD is told each engine\'s voices', () => {
    it('generateVoice description names coral and every list, from house-voices', () => {
        const d = getADTool('generateVoice')!.description;
        expect(d).toContain('coral');
        expect(d).toContain(`GPT-4o mini TTS (OpenAI's own voices): ${OPENAI_VOICES.join(', ')}`);
        expect(d).toContain(`Eleven engines: ${ELEVEN_VOICES.join(', ')}`);
        expect(d).toMatch(/never goes to another engine/);
    });
    it('the sound page names GPT-4o mini TTS voices + the loose-clip row, under SKILL_PAGE_LIMIT', () => {
        const page = AD_SKILLS.find((s) => s.name === 'sound')!.body;
        expect(page).toContain(`GPT-4o mini TTS has its own voices (OpenAI's): ${OPENAI_VOICES.join(', ')}. A voice goes only with its own engine.`);
        expect(page).toContain("voiceId = the person's card voice, OR a voice the director names from that engine's own list (e.g. GPT-4o mini TTS: coral)");
        expect(page.length).toBeLessThanOrEqual(SKILL_PAGE_LIMIT);
    });
});

describe('generateVoice: the voice goes with its own engine', () => {
    it('voiceId coral, no engine → the GPT-4o mini TTS pay card', async () => {
        const out = await executeADTool({ tool: 'generateVoice', args: { text: TEXT, voiceId: 'coral' } });
        expect(out.status, JSON.stringify(out)).toBe('needs-approval');
        if (out.status !== 'needs-approval') return;
        expect(out.args.engine).toBe('openai-tts|gpt-4o-mini-tts');
        expect(out.prompt).toMatch(/GPT-4o mini TTS/);
    });
    it.each([
        [{ voiceId: 'coral', engine: 'Eleven v3' }, /"coral" is a GPT-4o mini TTS voice, not one of Eleven v3's voices — nothing was made\. Eleven v3 voices: Rachel, /],
        [{ voiceId: 'Rachel', engine: 'GPT-4o mini TTS' }, /"Rachel" is a .*Eleven.* voice, not one of GPT-4o mini TTS's voices — nothing was made\. GPT-4o mini TTS voices: alloy, ash, ballad, coral/],
    ])('%o → refused before any card', async (a, said) => {
        const out = await executeADTool({ tool: 'generateVoice', args: { text: TEXT, ...a } });
        expect(out.status).toBe('error');
        if (out.status === 'needs-approval') return;
        expect(out.result.message).toMatch(said);
    });
    it('scripted brain: generateVoice(voiceId coral) reaches the GPT-4o mini TTS pay card', async () => {
        const turns: ADLoopTurn[] = [{ role: 'user', content: DIRECTOR }];
        const cards: string[] = [];
        beginADMove();
        const end = await runADLoop({
            askModel: async () => "Here's the pay card for a loose clip in Coral's voice.\n```ad-action\n" + JSON.stringify({ tool: 'generateVoice', args: { text: TEXT, voiceId: 'coral' } }) + '\n```',
            addTurn: (t) => { turns.push(t); },
            onApproval: (o) => { cards.push(o.prompt); },
            getTurns: () => turns,
        });
        endADMove();
        expect(end).toBe('needs-approval');
        expect(cards.join('\n')).toMatch(/GPT-4o mini TTS/);
    });
});

describe('voiceCatch: a voice put on the wrong engine', () => {
    it('the live reply is caught, with the per-engine fact line', () => {
        const c = checkGrounded(LIVE, [], app());
        expect(c?.reason).toMatch(/Coral is not a voice, but it is one of GPT-4o mini TTS's own voices/);
        expect(c?.fact).toMatch(/GPT-4o mini TTS voices \(a loose clip only\): Alloy, .*Coral/);
    });
    it.each([
        ["OpenAI's GPT-4o mini TTS engine offers voices like Rachel, Brian, and others.", /gives GPT-4o mini TTS the voice Rachel/],
        ['GPT-4o mini TTS (OpenAI\'s engine) — same house voices, different engine sound.', /gives GPT-4o mini TTS the house voices/],
        ['Eleven v3 has voices like Coral and Nova.', /gives Eleven v3 the voice Coral/],
    ])('caught: %s', (reply, why) => {
        expect(checkGrounded(reply, [], app())?.reason).toMatch(why);
    });
    it.each([
        'Eleven v3 has voices like Rachel and Brian; GPT-4o mini TTS has its own, like Coral.',
        "GPT-4o mini TTS doesn't have Rachel — that is an Eleven voice.",
        "Coral is not a house voice, so it can't go on Leo's card.",
        "Here's the pay card for a loose clip in Coral's voice on GPT-4o mini TTS.",
    ])('no catch: %s', (reply) => {
        expect(checkGrounded(reply, [], app())).toBeUndefined();
    });
});
