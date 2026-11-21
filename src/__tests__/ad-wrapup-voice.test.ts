/* AD-F6 #3 (★3, v2.8 ship test): Pyotr's wrap-up after the script landed was flat ("The script is cleanly in…").
   The persona IS sent on every loop call (use-assistant-director: one fetch body for every step), so the
   character + voice rules ride on the wrap-up call too. The muting came from the prompt itself:
   PERSONALITY_VOICE_RULES said "a touch of the personality at most", and the rules-and-tools text (which comes
   AFTER the character, so it wins) said "For non-media tools, one plain sentence is fine". Both now keep the
   voice; the AD-F5 "progress line WITH the action block" rule is unchanged. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildADSystemPromptParts } from '@/lib/assistant-director/ad-persona';
import { PERSONALITY_VOICE_RULES, CHARACTER_HEADER } from '@/lib/assistant-director/ad-persona-character';
import { AD_PERSONA_PRESETS } from '@/lib/assistant-director/ad-persona-presets';
import { buildADDirective } from '@/lib/assistant-director/ad-protocol';
import { studioNote } from '@/lib/assistant-director/ad-loop';

const pyotr = AD_PERSONA_PRESETS.find((p) => p.id === 'pyotr')!;
const MUTERS = [/touch of the personality at most/, /one plain sentence is fine/];

/** The system prompt the route builds for ONE loop call (the same body is sent before and after tool steps). */
function promptFor(page: 'develop' | 'write' | 'visualize') {
    return buildADSystemPromptParts({
        id: pyotr.id, name: pyotr.suggestedName, presentation: pyotr.presentation, voiceNotes: pyotr.notes,
        page, loadedAreas: [], adDirective: buildADDirective(page, []),
    }).text;
}

describe('AD-F6 #3: the wrap-up after tool steps speaks in the personality\'s voice', () => {
    it('the wrap-up call carries the character + the voice rules, and nothing after them mutes the voice', () => {
        for (const page of ['develop', 'write', 'visualize'] as const) {
            const s = promptFor(page);
            expect(s, page).toContain(CHARACTER_HEADER);
            expect(s, page).toContain('You are Pyotr.');
            expect(s, page).toContain(PERSONALITY_VOICE_RULES);
            expect(s, page).toMatch(/- The wrap-up after a job\./);
            for (const m of MUTERS) expect(s, `${page} ${m}`).not.toMatch(m);
            // the rules after the character point the wrap-up back to the voice
            const rulesAt = s.indexOf('For non-media tools');
            expect(rulesAt, page).toBeGreaterThan(s.indexOf(PERSONALITY_VOICE_RULES));
            expect(s.slice(rulesAt, rulesAt + 140)).toMatch(/in your voice;\s+the wrap-up after a job is in your full voice, the facts unchanged/);
        }
    });

    it('AD-F5 is kept exactly: the progress line goes WITH the action block', () => {
        expect(PERSONALITY_VOICE_RULES).toContain(
            '- Progress lines while working ("Bringing it in now…") go WITH the step: in the same reply as its action block, never instead of it. A line that says you are doing something, with no action block, does nothing.',
        );
        expect(PERSONALITY_VOICE_RULES).toMatch(/One short line, in their voice\./);
    });

    it('the result note the wrap-up reads asks for no plain / short reply', () => {
        const note = studioNote('importScreenplay', { ok: true, message: 'Brought in 3 scenes, 6 shots.' });
        expect(note).not.toMatch(/plain|one line|briefly|short/i);
    });

    it('every step of the loop sends the persona: the hook has ONE request body, with persona in it', () => {
        const hook = readFileSync(join(__dirname, '..', 'lib', 'assistant-director', 'use-assistant-director.ts'), 'utf8');
        expect(hook.match(/fetch\('\/api\/chat\/open-thought'/g)).toHaveLength(1);
        expect(hook).toMatch(/persona: \{ \.\.\.adPersonaPayload\(useADSettingsStore\.getState\(\)\), id: activeCharacterId\(\) \}/);
    });
});
