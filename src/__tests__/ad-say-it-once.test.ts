// @vitest-environment jsdom
/* ═══════════════════════════════════════════════════════════════
   AD-F16 · say it once (owner approved 2026-11-07).
   Live (Storyi Sign-in Art, 2026-11-06): the shot description was said 3×
   (plan, addShot reply, makeSegment reply), "I pick Seedance 2.5 for…" 2×,
   the price 2×, and "Shot 1 is placed/locked/set…" before every step.
   The owner's three rules, in the voice EVERY AD gets (plain AD too):
     1. Say it once: the shot description and the reason for a model pick go
        in the plan ONLY.
     2. After that, each progress line says only what's NEW, in one short line
        ("Seedance 2.5 set — about $3.76.").
     3. The personality stays — through word choice, not by saying things again.
   Hole #48: character-psychology talk ("self-deception") must not reach a job
   with no story in it (a logo, sign-in art, a test). It leaked through the
   presets' ALWAYS paragraphs ("before any camera, frame or look talk") — a
   logo is "look" talk. The shared voice rules now keep an ALWAYS question for
   story work, and the plain AD is never told about it outside Coverage.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { AD_VOICE, SAY_IT_ONCE, buildADPersona, buildADSystemPrompt } from '@/lib/assistant-director/ad-persona';
import { PERSONALITY_VOICE_RULES, STORY_ONLY_ALWAYS } from '@/lib/assistant-director/ad-persona-character';
import { getADPersonaPreset } from '@/lib/assistant-director/ad-persona-presets';
import { PRESET_NOTES, type ADPresetId } from '@/lib/assistant-director/ad-persona-preset-notes';
import { AD_PAGES } from '@/lib/assistant-director/ad-areas';
import { buildADDirective } from '@/lib/assistant-director/ad-protocol';

const IDS: ADPresetId[] = ['pyotr', 'walt', 'dani', 'margaux'];
const optsOf = (id: ADPresetId, page?: string | null) => {
    const p = getADPersonaPreset(id)!;
    return { id: p.id, name: p.suggestedName, presentation: p.presentation, voiceNotes: p.notes, page };
};
const PSYCH = /self-deception|believes about themselves|inner (life|contradiction)/i;
const count = (hay: string, needle: string) => hay.split(needle).length - 1;

describe('AD-F16 the three owner rules', () => {
    it('say it once: description + model reason in the plan only', () => {
        expect(SAY_IT_ONCE).toMatch(/shot description and the reason you pick a model go in the plan, once/i);
        expect(SAY_IT_ONCE).toMatch(/never repeat them/i);
    });

    it('each progress line says only what is new, in one short line (the owner\'s example)', () => {
        expect(SAY_IT_ONCE).toMatch(/only what is NEW, in one short line/);
        expect(SAY_IT_ONCE).toContain('"Seedance 2.5 set."');
        // the live repeats, named so the model can see them
        expect(SAY_IT_ONCE).toMatch(/Shot 1 is placed/);
    });

    it('AD-F19: what a step line already says (not made yet, nothing spent, checked) is not said again', () => {
        // Live 2026-11-07: "unmade / not made yet" 4× in one job — the app's step line already said it.
        expect(SAY_IT_ONCE).toContain("When a step line already says it (not made yet, nothing spent, checked), don't say it again.");
        expect(AD_VOICE).toContain(SAY_IT_ONCE);
    });

    it('the personality stays, through word choice, not by saying things again', () => {
        expect(PERSONALITY_VOICE_RULES).toMatch(/The personality shows in word choice, never in saying a thing again\./);
    });

    it('rules 1 + 2 are in the prompt for EVERY AD on every page: plain AD, a custom one, every preset', () => {
        expect(AD_VOICE).toContain(SAY_IT_ONCE);
        for (const page of [undefined, ...AD_PAGES]) {
            const plain = buildADSystemPrompt({ page, adDirective: buildADDirective(page ?? 'welcome', []) });
            expect(count(plain, SAY_IT_ONCE), `plain ${page}`).toBe(1);
            expect(buildADPersona({ id: 'custom', name: 'Rita', voiceNotes: 'Warm, a bit funny.', page })).toContain(SAY_IT_ONCE);
            for (const id of IDS) {
                const s = buildADSystemPrompt({ ...optsOf(id, page), adDirective: buildADDirective(page ?? 'welcome', []) });
                expect(count(s, SAY_IT_ONCE), `${id} ${page}`).toBe(1);
                expect(count(s, PERSONALITY_VOICE_RULES), `${id} ${page}`).toBe(1);
            }
        }
    });

    it('NO-PRICES lock (owner 2026-11-11): never a price — only when the director asks, the studio\'s exact one', () => {
        expect(AD_VOICE).toMatch(/Never mention prices/);
        expect(AD_VOICE).toMatch(/Only when the director asks what something costs/);
    });

    it('the voice stays short and plain text', () => {
        expect(SAY_IT_ONCE).not.toMatch(/[*#>]/);
        expect(SAY_IT_ONCE.length).toBeLessThan(500);
    });
});

describe('AD-F16 hole #48: no character-psychology talk on a job with no story', () => {
    it('the plain AD is never told about self-deception outside Coverage (a logo on Muybridge, sign-in art, a test)', () => {
        for (const page of AD_PAGES.filter((p) => p !== 'coverage')) {
            const s = buildADSystemPrompt({ page, adDirective: buildADDirective(page, []) });
            expect(s, page).not.toMatch(PSYCH);
        }
    });

    it('every preset whose ALWAYS paragraph presses on a character gets the story-only guard right after it', () => {
        for (const id of IDS) {
            for (const page of ['timeline', 'storyboard', 'welcome']) {
                const s = buildADPersona(optsOf(id, page));
                expect(s, id).toContain(STORY_ONLY_ALWAYS);
                // the guard comes AFTER the notes, so it has the last word over "Never skip this"
                expect(s.indexOf(STORY_ONLY_ALWAYS), id).toBeGreaterThan(s.indexOf(PRESET_NOTES[id]));
            }
        }
    });

    it('the guard names the non-story jobs and keeps the question for real story work', () => {
        expect(STORY_ONLY_ALWAYS).toMatch(/logo/);
        expect(STORY_ONLY_ALWAYS).toMatch(/sign-in/);
        expect(STORY_ONLY_ALWAYS).toMatch(/test/);
        expect(STORY_ONLY_ALWAYS).toMatch(/script, a scene or a character/);
        expect(STORY_ONLY_ALWAYS).toMatch(/skip/);
        expect(PERSONALITY_VOICE_RULES).toContain(STORY_ONLY_ALWAYS);
    });

    it('Coverage (real scene work) still leads with the ALWAYS question', () => {
        const s = buildADPersona(optsOf('pyotr', 'coverage'));
        expect(s).toMatch(/Your persona's ALWAYS question .* leads/);
        expect(s).toMatch(/self-deception/);
    });
});
