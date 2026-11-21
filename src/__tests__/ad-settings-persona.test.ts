/* AD Settings → persona + thinking lines (Alejandro, 2026-10-14).
   Default name is "AD"; name / presentation / personality notes stack on the
   film-crew base and can't remove it; thinking lines are timed and carry detail. */

import { describe, it, expect } from 'vitest';
import { buildADPersona, AD_VOICE } from '@/lib/assistant-director/ad-persona';
import { operationsFor } from '@/lib/assistant-director/ad-persona-operations';
import { PERSONALITY_VOICE_RULES } from '@/lib/assistant-director/ad-persona-character';
// AD-S2: with no character and no page, the persona is the voice + the house rules for no page.
const AD_PERSONA_BASE = AD_VOICE + '\n\n' + operationsFor(undefined);
import { thoughtLine, stepDetail, stepLine } from '@/lib/assistant-director/ad-loop';
import { useADSettingsStore, adPersonaPayload, AD_NOTES_MAX } from '@/stores/ad-settings-store';
import { speakableText } from '@/components/assistant-director/ad-speak';

describe('AD settings defaults', () => {
    it('the default name is AD, work steps OFF (owner 2026-10-23), speaking off, browser listening', () => {
        useADSettingsStore.getState().reset();
        const s = useADSettingsStore.getState();
        expect(s.name).toBe('AD');
        expect(s.showThinking).toBe(false);
        expect(s.speaking).toBe('off');
        expect(s.listening).toBe('browser');
    });
    it('personality notes are capped', () => {
        useADSettingsStore.getState().setPersonalityNotes('x'.repeat(AD_NOTES_MAX + 500), 'me.md');
        expect(useADSettingsStore.getState().personalityNotes.length).toBe(AD_NOTES_MAX);
        expect(useADSettingsStore.getState().personalityFileName).toBe('me.md');
        useADSettingsStore.getState().reset();
    });
    it('an empty name still travels as "AD"', () => {
        expect(adPersonaPayload({ name: '  ', presentation: 'unspecified', personalityNotes: '' }).name).toBe('AD');
    });
});

describe('persona from settings', () => {
    it('default AD = the plain film-crew base (voice + house rules, no character block)', () => {
        expect(buildADPersona({ name: 'AD', presentation: 'unspecified' })).toBe(AD_PERSONA_BASE);
        expect(AD_PERSONA_BASE).not.toContain('WHO YOU ARE FOR THIS DIRECTOR');
    });
    it('a custom name, a woman, and notes stack ON TOP of the voice, before the house rules', () => {
        const p = buildADPersona({ name: 'Rita', presentation: 'woman', voiceNotes: 'Warm, a bit funny. Keep it short.' });
        expect(p.startsWith(AD_VOICE)).toBe(true);
        expect(p.endsWith(operationsFor(undefined))).toBe(true);
        expect(p).toContain('Your name is Rita');
        expect(p).toContain('You present as a woman.');
        expect(p).toContain('Warm, a bit funny');
        expect(p).toMatch(/film-crew rules and the HOUSE RULES below always apply/);
    });
    it('notes are capped server-side too', () => {
        const p = buildADPersona({ voiceNotes: 'y'.repeat(10_000) });
        // 2026-11-06 AD-P1: any personality now also carries the ONE shared voice-rules page
        // (PERSONALITY_VOICE_RULES, fixed text); the notes themselves are still capped at 4000.
        expect(p.length).toBeLessThan(AD_PERSONA_BASE.length + 4300 + PERSONALITY_VOICE_RULES.length);
    });
});

describe('thinking lines', () => {
    it('reports how long the AD thought', () => {
        expect(thoughtLine(800)).toBe('Thought briefly');
        expect(thoughtLine(9_400)).toBe('Thought for 9s');
    });
    it('step lines say what happened, and failures say so', () => {
        // FIX S1 (KC14-1): a read's row is its ONE plain line (ad-read-lines), never the raw read text
        expect(stepLine('readProject', { ok: true, message: 'Looked at "X": 0 scene(s).' })).toBe('Looked at the project');
        expect(stepLine('renameProject', { ok: true, message: 'Renamed.' })).toMatch(/ · Renamed\.$/);
        expect(stepLine('readProject', { ok: false, message: 'no project' })).toMatch(/didn't work/);
    });
    it('a step carries readable detail to open', () => {
        expect(stepDetail({ ok: true, message: '', data: { scenes: 1 } })).toContain('"scenes": 1');
        expect(stepDetail({ ok: true, message: '' })).toBeUndefined();
    });
});

describe('read aloud', () => {
    it('speaks the words, not the formatting', () => {
        expect(speakableText('**Built:** 1 scene.\n```picture\nx\n```\nSee [the board](/storyboard).'))
            .toBe('Built: 1 scene. See the board.');
    });
});
