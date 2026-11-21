// @vitest-environment jsdom
/* ═══════════════════════════════════════════════════════════════
   AD-P1 (owner approved 2026-11-06): the four personalities get a life
   and a voice (Pyotr, Walt, Dani, Margaux) + ONE shared page of voice
   rules. Same facts, their own voice. Proves:
   - each preset keeps its ALWAYS paragraph (alwaysQuestionOf finds it);
   - notes are plain text (no markdown symbols) and fit the 4000 cap;
   - the voice rules ride ONCE with a personality, never for plain "AD",
     byte-identical on every page, BEFORE the house rules;
   - ONLY the active personality is sent (never the other three);
   - migration: an old exact preset text → the new one; edited notes untouched;
     activeCharacterId knows old AND new texts (no flip to "custom").
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach } from 'vitest';
// jsdom: the settings store persists through zustand's default window.localStorage; the suite setup
// (muybridge-autosave.setup.ts) gives jsdom a working in-memory one.

import { buildADPersona, buildADSystemPrompt } from '@/lib/assistant-director/ad-persona';
import { AD_OPERATIONS_HEADER } from '@/lib/assistant-director/ad-persona-operations';
import { alwaysQuestionOf, PERSONALITY_VOICE_RULES, CHARACTER_HEADER } from '@/lib/assistant-director/ad-persona-character';
import {
    AD_PERSONA_PRESETS, getADPersonaPreset, activeCharacterId, activePersonaDirectingStyle,
    LEGACY_PRESET_NOTES, migrateLegacyPresetNotes,
} from '@/lib/assistant-director/ad-persona-presets';
import { PRESET_NOTES, type ADPresetId } from '@/lib/assistant-director/ad-persona-preset-notes';
import { AD_PAGES } from '@/lib/assistant-director/ad-areas';
import { buildADDirective } from '@/lib/assistant-director/ad-protocol';
import { useADSettingsStore, AD_NOTES_MAX } from '@/stores/ad-settings-store';

const IDS: ADPresetId[] = ['pyotr', 'walt', 'dani', 'margaux'];
const count = (hay: string, needle: string) => hay.split(needle).length - 1;
const optsOf = (id: ADPresetId, page?: string | null) => {
    const p = getADPersonaPreset(id)!;
    return { id: p.id, name: p.suggestedName, presentation: p.presentation, voiceNotes: p.notes, page };
};

describe('AD-P1 the four pages', () => {
    it('each preset writes its new page (the registry reads the ONE notes table)', () => {
        for (const id of IDS) expect(getADPersonaPreset(id)!.notes).toBe(PRESET_NOTES[id]);
        expect(AD_PERSONA_PRESETS.map((p) => p.id)).toEqual(IDS);
    });

    it('each keeps its ALWAYS paragraph and alwaysQuestionOf returns it (with the old substance)', () => {
        const must: Record<ADPresetId, RegExp[]> = {
            pyotr: [/believes about themselves that isn't true/, /Never skip this/, /proceed, but note what's missing/],
            walt: [/stakes in one plain sentence/, /stand to lose/, /Never let a scene proceed to pictures/],
            dani: [/the button/, /funny and not just cute/, /Never skip this/],
            margaux: [/doubts an idea first/, /bolder alternative/, /Opinions only, never actions/, /final word/, /never sabotage/],
        };
        for (const id of IDS) {
            const q = alwaysQuestionOf(PRESET_NOTES[id]);
            expect(q, id).toBeDefined();
            expect(q!.startsWith('ALWAYS') || q!.includes(' ALWAYS:'), id).toBe(true);
            for (const re of must[id]) expect(q, `${id} ${re}`).toMatch(re);
        }
    });

    it('each page carries its life: who, memories, how they talk, the three same moments', () => {
        for (const id of IDS) {
            const n = PRESET_NOTES[id];
            expect(n, id).toMatch(/^Who (he|she) is: /m);
            expect(n, id).toMatch(/^What (he|she) carries \((his|her) memories, use one at a time\):$/m);
            expect(n, id).toMatch(/^How (he|she) talks: /m);
            expect(n, id).toMatch(/^The same moments, in (his|her) voice:$/m);
            for (const m of ['Reading a short script:', 'After a job:', 'When something fails:']) expect(n, id).toContain(m);
        }
        expect(PRESET_NOTES.pyotr).toContain('Calls weak work "a plot, not yet a person".');
        expect(PRESET_NOTES.walt).toContain('like a good coach, firm and on your side');
    });

    it('the old cold line is gone ("short, declarative sentences")', () => {
        for (const id of IDS) expect(PRESET_NOTES[id]).not.toMatch(/declarative/i);
        expect(PERSONALITY_VOICE_RULES).not.toMatch(/declarative/i);
    });

    it('notes are plain text (no **, #, >, *italics*) and ≤ 4000 chars', () => {
        for (const id of IDS) {
            const n = PRESET_NOTES[id];
            expect(n, id).not.toMatch(/[*#>]/);
            expect(n.length, id).toBeLessThanOrEqual(AD_NOTES_MAX);
        }
        expect(PERSONALITY_VOICE_RULES).not.toMatch(/[*#>]/);
    });

    it('taglines: Pyotr a warm teacher, Walt a coach (owner words, no "terse"/"exacting"/"blunt")', () => {
        expect(getADPersonaPreset('pyotr')!.tagline).toMatch(/slow, psychological, warm teacher$/);
        expect(getADPersonaPreset('walt')!.tagline).toMatch(/plain, stakes-first, a coach$/);
        for (const p of AD_PERSONA_PRESETS) expect(p.tagline).not.toMatch(/terse|exacting|blunt/);
    });
});

describe('AD-P1 the shared voice rules', () => {
    it('appear ONCE right after the notes when a personality is set, and before the house rules', () => {
        for (const id of IDS) {
            const s = buildADSystemPrompt({ ...optsOf(id, 'muybridge'), adDirective: buildADDirective('muybridge', []) });
            expect(count(s, PERSONALITY_VOICE_RULES), id).toBe(1);
            const notesAt = s.indexOf(PRESET_NOTES[id]);
            const rulesAt = s.indexOf(PERSONALITY_VOICE_RULES);
            expect(notesAt).toBeGreaterThan(s.indexOf(CHARACTER_HEADER));
            expect(rulesAt).toBe(notesAt + PRESET_NOTES[id].length + 1);
            expect(rulesAt).toBeLessThan(s.indexOf(AD_OPERATIONS_HEADER));
        }
    });

    it('also ride with the director\'s own notes (any chosen personality)', () => {
        expect(buildADPersona({ id: 'custom', name: 'Rita', voiceNotes: 'Warm, a bit funny.' })).toContain(PERSONALITY_VOICE_RULES);
    });

    it('are NOT sent for the plain AD (no notes), even with a name or a presentation', () => {
        for (const page of [undefined, ...AD_PAGES]) {
            expect(buildADPersona({ page })).not.toContain('HOW YOUR PERSONALITY SPEAKS');
            expect(buildADPersona({ name: 'AD', presentation: 'unspecified', voiceNotes: '   ', page })).not.toContain('HOW YOUR PERSONALITY SPEAKS');
            expect(buildADPersona({ name: 'Bob', presentation: 'man', page })).not.toContain('HOW YOUR PERSONALITY SPEAKS');
        }
    });

    it('are byte-identical on every page (cache-stable)', () => {
        for (const page of [undefined, ...AD_PAGES]) {
            const s = buildADPersona(optsOf('pyotr', page));
            const at = s.indexOf('HOW YOUR PERSONALITY SPEAKS');
            expect(s.slice(at, at + PERSONALITY_VOICE_RULES.length)).toBe(PERSONALITY_VOICE_RULES);
        }
    });

    it('say the facts are fixed and the voice is theirs', () => {
        expect(PERSONALITY_VOICE_RULES.startsWith('HOW YOUR PERSONALITY SPEAKS: The facts are fixed. The voice is theirs.')).toBe(true);
    });
});

describe('AD-P1 only the active personality is sent', () => {
    /** Lines unique to one preset (its memories / samples), never shared wording. */
    const marks: Record<ADPresetId, string[]> = {
        pyotr: ['Leningrad', 'Ivan\'s Childhood', 'one 10-minute reel'],
        walt: ['hardware store', 'Measure twice, cut once.', 'On the Waterfront'],
        dani: ['Coyoacán', 'Cantinflas', 'Órale'],
        margaux: ['11th arrondissement', 'Cléo from 5 to 7', 'Varda would have shot it'],
    };
    it('with Pyotr active the prompt holds none of Walt / Dani / Margaux (and so on for each)', () => {
        for (const id of IDS) {
            const s = buildADSystemPrompt({ ...optsOf(id, 'muybridge'), adDirective: buildADDirective('muybridge', []) });
            for (const other of IDS.filter((o) => o !== id)) {
                expect(s, `${id} prompt must not carry ${other}`).not.toContain(PRESET_NOTES[other]);
                expect(s).not.toContain(LEGACY_PRESET_NOTES[other]);
                for (const m of marks[other]) expect(s, `${id} ⊄ ${other}: ${m}`).not.toContain(m);
            }
            for (const m of marks[id]) expect(s).toContain(m);
        }
    });
});

describe('AD-P1 migration of saved notes', () => {
    beforeEach(() => {
        useADSettingsStore.getState().reset();
        localStorage.clear();
    });

    it('LEGACY_PRESET_NOTES keeps the four old texts, distinct from the new ones', () => {
        for (const id of IDS) {
            expect(LEGACY_PRESET_NOTES[id]).toMatch(/^You are /);
            expect(LEGACY_PRESET_NOTES[id]).not.toBe(PRESET_NOTES[id]);
        }
        expect(LEGACY_PRESET_NOTES.pyotr).toContain('VOICE: short, declarative sentences.');
    });

    it('old exact text → new text; edited or own notes untouched; idempotent', () => {
        for (const id of IDS) {
            expect(migrateLegacyPresetNotes(LEGACY_PRESET_NOTES[id])).toBe(PRESET_NOTES[id]);
            expect(migrateLegacyPresetNotes(PRESET_NOTES[id])).toBe(PRESET_NOTES[id]);
            const edited = LEGACY_PRESET_NOTES[id] + '\nAlso: loves jazz.';
            expect(migrateLegacyPresetNotes(edited)).toBe(edited);
            expect(migrateLegacyPresetNotes(LEGACY_PRESET_NOTES[id].replace('You are', 'You\'re'))).not.toBe(PRESET_NOTES[id]);
        }
        expect(migrateLegacyPresetNotes('')).toBe('');
        expect(migrateLegacyPresetNotes('My own AD, dry and kind.')).toBe('My own AD, dry and kind.');
    });

    it('activeCharacterId + directing style recognise legacy AND new texts; edited = custom', () => {
        for (const id of IDS) {
            useADSettingsStore.setState({ personalityNotes: LEGACY_PRESET_NOTES[id] });
            expect(activeCharacterId()).toBe(id);
            expect(activePersonaDirectingStyle()).toBe(getADPersonaPreset(id)!.directingStyle);
            useADSettingsStore.setState({ personalityNotes: PRESET_NOTES[id] });
            expect(activeCharacterId()).toBe(id);
            expect(activePersonaDirectingStyle()).toBe(getADPersonaPreset(id)!.directingStyle);
            useADSettingsStore.setState({ personalityNotes: PRESET_NOTES[id] + ' (edited)' });
            expect(activeCharacterId()).toBe('custom');
            expect(activePersonaDirectingStyle()).toBeNull();
        }
    });

    it('the store version is 5 and its migrate swaps an old preset text (the owner\'s Pyotr, no clicks)', async () => {
        expect(useADSettingsStore.persist.getOptions().version).toBe(5);
        localStorage.setItem('storytown-ad-settings', JSON.stringify({
            state: { name: 'Pyotr', presentation: 'man', personalityNotes: LEGACY_PRESET_NOTES.pyotr, personalityFileName: null },
            version: 4,
        }));
        await useADSettingsStore.persist.rehydrate();
        expect(useADSettingsStore.getState().personalityNotes).toBe(PRESET_NOTES.pyotr);
        expect(useADSettingsStore.getState().name).toBe('Pyotr');
        expect(activeCharacterId()).toBe('pyotr');
    });

    it('migrate never overwrites the director\'s edited notes', async () => {
        const edited = LEGACY_PRESET_NOTES.walt.replace('Get to the point.', 'Get to the point. Loves the Reds.');
        localStorage.setItem('storytown-ad-settings', JSON.stringify({
            state: { name: 'Walt', personalityNotes: edited, personalityFileName: 'walt.md' }, version: 4,
        }));
        await useADSettingsStore.persist.rehydrate();
        expect(useADSettingsStore.getState().personalityNotes).toBe(edited);
        expect(useADSettingsStore.getState().personalityFileName).toBe('walt.md');
    });

    it('an old text saved under v5 is still swapped on rehydrate (idempotent check), keeping the file name', async () => {
        localStorage.setItem('storytown-ad-settings', JSON.stringify({
            state: { name: 'Margaux', personalityNotes: LEGACY_PRESET_NOTES.margaux, personalityFileName: 'm.md' }, version: 5,
        }));
        await useADSettingsStore.persist.rehydrate();
        expect(useADSettingsStore.getState().personalityNotes).toBe(PRESET_NOTES.margaux);
        expect(useADSettingsStore.getState().personalityFileName).toBe('m.md');
    });
});
