/* AD personality presets — Pyotr/Walt/Dani (the owner, 2026-10-17).
   Proves: three distinct, stable presets exist; each stays under the
   notes cap; applying one actually reaches buildADPersona's "WHO YOU ARE
   FOR THIS DIRECTOR" layer unchanged (no silent truncation/mangling). */
import { describe, it, expect } from 'vitest';
import { AD_PERSONA_PRESETS, getADPersonaPreset } from '@/lib/assistant-director/ad-persona-presets';
import { buildADPersona } from '@/lib/assistant-director/ad-persona';
import { AD_NOTES_MAX, OPENAI_VOICES } from '@/stores/ad-settings-store';

describe('AD persona presets', () => {
    it('has exactly the four named presets, unique ids', () => {
        const ids = AD_PERSONA_PRESETS.map((p) => p.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids).toEqual(['pyotr', 'walt', 'dani', 'margaux']);
    });

    it('every preset fits under the notes cap (never silently truncated)', () => {
        for (const p of AD_PERSONA_PRESETS) {
            expect(p.notes.length).toBeLessThanOrEqual(AD_NOTES_MAX);
        }
    });

    it('every preset shares the Mamet floor but has a distinct second influence', () => {
        for (const p of AD_PERSONA_PRESETS) {
            expect(p.notes).toContain('Mamet');
            expect(p.notes).toContain('On Directing Film');
        }
        expect(AD_PERSONA_PRESETS.find((p) => p.id === 'pyotr')?.notes).toContain('Dostoevsky');
        expect(AD_PERSONA_PRESETS.find((p) => p.id === 'walt')?.notes).toContain('Miller');
        expect(AD_PERSONA_PRESETS.find((p) => p.id === 'dani')?.notes).toMatch(/Comic Toolbox|Hidden Tools of Comedy/);
        // Margaux (2026-10-23, the owner): the contrary New Wave director — pushes back, but the director decides.
        expect(AD_PERSONA_PRESETS.find((p) => p.id === 'margaux')?.notes).toMatch(/Varda|Godard/);
        expect(AD_PERSONA_PRESETS.find((p) => p.id === 'margaux')?.notes).toContain('final word');
    });

    it('every preset states an explicit ALWAYS/NEVER behavioral rule, not just flavor', () => {
        for (const p of AD_PERSONA_PRESETS) {
            expect(p.notes).toMatch(/ALWAYS/);
            expect(p.notes).toMatch(/Never|never/);
        }
    });

    it('getADPersonaPreset resolves a known id and rejects unknown', () => {
        expect(getADPersonaPreset('pyotr')?.label).toBe('Pyotr');
        expect(getADPersonaPreset('nope')).toBeUndefined();
    });

    it('every persona has a gender and a real OpenAI voice that matches it', () => {
        expect(getADPersonaPreset('pyotr')?.presentation).toBe('man');
        expect(getADPersonaPreset('walt')?.presentation).toBe('man');
        expect(getADPersonaPreset('dani')?.presentation).toBe('woman');
        for (const p of AD_PERSONA_PRESETS) {
            const voice = OPENAI_VOICES.find((v) => v.id === p.openaiVoice);
            expect(voice, `${p.id} voice "${p.openaiVoice}" must be a listed OpenAI voice`).toBeDefined();
            expect(['unspecified', p.presentation]).toContain(voice!.presents);
        }
        // Two men get two different voices, so they don't sound alike.
        expect(getADPersonaPreset('pyotr')?.openaiVoice).not.toBe(getADPersonaPreset('walt')?.openaiVoice);
    });

    it('applying a preset reaches buildADPersona unmangled', () => {
        const pyotr = getADPersonaPreset('pyotr')!;
        const prompt = buildADPersona({ name: pyotr.suggestedName, voiceNotes: pyotr.notes });
        expect(prompt).toContain('WHO YOU ARE FOR THIS DIRECTOR');
        expect(prompt).toContain(pyotr.notes);
        expect(prompt).toContain('Your name is Pyotr');
        // The base film-crew rules still apply underneath the persona.
        expect(prompt).toContain('Never mention prices');
    });
});
