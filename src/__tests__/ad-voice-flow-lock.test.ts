/* @vitest-environment jsdom */
/* LOCK — AD VOICE FLOW (owner 2026-11-24, handoffs/klotho-run1-holes.md G-18 / G-19).
   The AD makes line reads and voice samples the way the app's own buttons do (LineReadControl: a read is ALWAYS in the
   speaker's card voice). G-18: the sound page says the flow + names the voice tools (off KNOWN_UNPAGED), a voice ask on
   ANY page attaches it, the no-such-line refusal names the words door. G-19: "I need to fix the parameters." is never
   AD words — on every door, the pay card's included. Scripted brain for the loop replay. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls: { tool: string; args: Record<string, unknown> }[] = [];
vi.mock('@/lib/assistant-director/ad-executor', async () => {
    const real = await vi.importActual<typeof import('@/lib/assistant-director/ad-executor')>('@/lib/assistant-director/ad-executor');
    const { makeLineRead } = await vi.importActual<typeof import('@/lib/assistant-director/ad-voice-tools')>('@/lib/assistant-director/ad-voice-tools');
    return {
        ...real,
        executeADTool: vi.fn(async (call: { tool: string; args?: Record<string, unknown> }) => {
            const args = call.args ?? {};
            calls.push({ tool: call.tool, args });
            // The REAL arg check of the REAL makeLineRead → the real "did you mean" refusal.
            const checked = real.checkArgNames(makeLineRead, args);
            if ('refused' in checked) return { status: 'done', result: { ok: false, message: checked.refused } };
            return { status: 'needs-approval', tool: call.tool, args, prompt: `Read Leo's line "Come inside, it's getting cold." — a new take?` };
        }),
    };
});
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { runADLoop, dropSelfTalk, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { getADSkill } from '@/lib/assistant-director/ad-skills';
import { skillsToAttach, attachSkills, SKILL_PAGE_LIMIT } from '@/lib/assistant-director/ad-skill-attach';
import { KNOWN_UNPAGED } from '@/lib/assistant-director/ad-unpaged-tools';
import { VOICE_TOOLS } from '@/lib/assistant-director/ad-voice-tools';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { __resetManners } from '@/lib/assistant-director/ad-manners';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { useErrorLogStore, setBellProjectSource } from '@/stores/error-log-store';
import { readFileSync } from 'node:fs';

const page = getADSkill('sound')!.body;
const section = page.slice(page.indexOf('## Line reads and character voices'), page.indexOf('\n---'));

describe('G-18 — the sound page says the app\'s own voice flow', () => {
    it('names every voice tool (backticked) in its own section', () => {
        expect(section.length).toBeGreaterThan(0);
        for (const t of VOICE_TOOLS) expect(section, t.key).toContain(`\`${t.key}\``);
    });
    it('a script line = makeLineRead with words + speaker; never ask the director for a line number', () => {
        expect(section).toMatch(/`makeLineRead` \| words = the words they said, speaker = who says them\. The app finds the line\. Never ask the director for a line number/);
    });
    it('words not in the script / a sample / a voice named / no voice — each has its door', () => {
        expect(section).toMatch(/Words that are not in the script[^\n]*`generateVoice`/);
        expect(section).toMatch(/`previewVoice` \| "Preview a character's voice"/);
        expect(section).toMatch(/`pickCharacterVoice` \| Free\. Say it changes the card's voice for every new read/);
        expect(section).toContain('there is no voice "just for this line". Say so plainly.');
        expect(section).toContain('stops with "Pick a voice for Leo" and nothing is made');
    });
    it('engine names = the app\'s names now (registry), never an old id', () => {
        expect(section).toContain('Eleven v3');
        expect(section).toContain('GPT-4o mini TTS');
        expect(section).not.toMatch(/tts-1|TTS-1/);
        expect(readFileSync('src/lib/studio-bridge/manifests/openai-tts.ts', 'utf8')).toContain('GPT-4o mini TTS');
    });
    it('the page still fits one attached page', () => {
        expect(attachSkills(['sound']).text.length).toBeLessThan(SKILL_PAGE_LIMIT);
    });
    it('KNOWN_UNPAGED no longer lists any voice tool', () => {
        const listed = Object.values(KNOWN_UNPAGED).flat();
        for (const t of VOICE_TOOLS) expect(listed, t.key).not.toContain(t.key);
    });
});

describe('G-18 — a voice ask attaches the sound page on ANY page', () => {
    it.each([
        'Make a line read of Leo saying "Come inside, it\'s getting cold." with OpenAI\'s voice.',
        'Read line 24 please.',
        'Read the line again.',
        'Let me hear Leo say "Come inside".',
        'I want to hear Leo saying it.',
        'Use OpenAI\'s voice coral just for this line.',
    ])('timeline: %s → sound', (text) => {
        expect(skillsToAttach('timeline', text)).toContain('sound');
    });
    it('a bare "say" does not misfire', () => {
        expect(skillsToAttach('timeline', 'Say what you see on the timeline.')).not.toContain('sound');
        expect(skillsToAttach('timeline', 'Trim shot 1A, then say when done.')).not.toContain('sound');
    });
});

describe('G-18 — the no-such-line refusal names the words door', () => {
    it('ad-voice-tools: not in the script → the on-screen labels of the doors that speak words / a sample', () => {
        const src = readFileSync('src/lib/assistant-director/ad-voice-tools.ts', 'utf8');
        expect(src).toMatch(/There is no dialogue line\$\{where\} matching .* Not in the script\? "Speak \/ clone a voice" \(generateVoice\) speaks any words as a loose clip; "Preview a character\\'s voice" \(previewVoice\)/);
    });
});

describe('G-19 — self-talk about its own call is never AD words', () => {
    it('the G-19 wordings drop; the G-13 one still drops', () => {
        for (const s of [
            'I need to fix the parameters.',
            'I need to fix the parameter name.',
            'I need to fix the parameters for makeLineRead.',
            'I see — I need to fix the parameters.',
            'Let me use the correct parameters.',
            'Let me fix the tool parameters.',
            'I need to fix the setting names.',
            'Oops, fixing the arguments for the call.',
        ]) expect(dropSelfTalk(s).dropped, s).toEqual([s]);
    });
    it('real sentences to the director stay', () => {
        for (const s of [
            'I need to fix the lighting in shot 1A for you.',
            'Let me fix the name for the scene.',
            "Leo's card voice is Brian, so the read will be in Brian.",
            'I need your OK on the pay card.',
        ]) expect(dropSelfTalk(s).dropped, s).toEqual([]);
    });
    it('cut in place: the words around it keep their lines', () => {
        expect(dropSelfTalk('I need to fix the parameters.\n\n- Leo\n- Mia').kept).toBe('- Leo\n- Mia');
    });
});

describe('G-18/G-19 replay through runADLoop', () => {
    beforeEach(() => {
        useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
        setBellProjectSource(() => 'p1');
        __resetManners(); __resetADJobs(); calls.length = 0;
    });
    const action = (tool: string, args: object) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';
    it('bad settings refused → the AD sends words + speaker (no line-number question), the pay card shows, no self-talk', async () => {
        const director = 'Make a line read of Leo saying "Come inside, it\'s getting cold." Show me the pay card first.';
        const turns: ADLoopTurn[] = [{ role: 'user', content: director }];
        const replies = [
            action('makeLineRead', { character: 'Leo', engine: 'GPT-4o mini TTS', voiceId: 'coral' }),
            `I need to fix the parameters. Reading Leo's line in his card voice.\n${action('makeLineRead', { words: "Come inside, it's getting cold.", speaker: 'Leo' })}`,
        ];
        let i = 0;
        const beside: string[] = [];
        beginADMove();
        const end = await runADLoop({
            askModel: async () => replies[Math.min(i++, replies.length - 1)],
            addTurn: (t) => { turns.push(t); },
            onApproval: (_o, words) => { beside.push(words ?? ''); },
            getTurns: () => turns,
        });
        endADMove();
        expect(end).toBe('needs-approval');
        expect(calls.map((c) => c.tool)).toEqual(['makeLineRead', 'makeLineRead']);
        expect(calls[1].args).toEqual({ words: "Come inside, it's getting cold.", speaker: 'Leo' });
        // the brain got the REAL refusal (the real list of settings) between the two calls
        const notes = turns.filter((t) => t.hidden && t.role === 'user').map((t) => t.content).join('\n');
        expect(notes).toMatch(/makeLineRead has no setting "character" — did you mean "speaker"\?/);
        const shown = [...turns.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content), ...beside].join('\n');
        expect(shown).not.toMatch(/fix the parameters/i);
        expect(shown).not.toMatch(/line number/i);
        expect(beside.join('\n')).toContain("Reading Leo's line in his card voice.");
        expect(turns.some((t) => t.step === 'Thought · fixing its own step')).toBe(true);
    });
});
