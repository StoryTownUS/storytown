/* ═══════════════════════════════════════════════════════════════
   AD Personality Presets — four default personas
   ───────────────────────────────────────────────────────────────
   the owner, 2026-10-17: a persona needs more than flavor to hold up
   past the first reply — a short bio for tone, but the real engine is
   an explicit rule for what it ALWAYS asks first and NEVER skips, a
   few concrete voice-sample lines to pattern-match phrasing against,
   and a stated pacing. Book names are compression, not proof of
   reading — kept short, not summarized.

   All three share one floor: David Mamet's "On Directing Film" (short,
   structural, the one book every filmmaker here should know). What
   differs is the second influence stacked on top, and that's what
   should visibly change how each one works — not just its tone.

   These write into ADSettingsState.personalityNotes (free text, same
   slot a user's own typed notes or a loaded .txt/.md file use) — so
   picking a preset is just a pre-filled version of the existing
   personality box. No new AD architecture; reuses buildADPersona's
   existing layer 2 ("WHO YOU ARE FOR THIS DIRECTOR").

   t_6e479fe5 (2026-10-30): each preset also carries a `directingStyle` —
   the shot-list engine's directing-style id (beat-extractor DIRECTING_STYLE_IDS)
   this persona leans toward. Picking a preset in Settings sets THAT too, through
   the SAME setter the shot list's own "Directing:" pick uses (pipeline-ui-store's
   setPreferredDirectingStyle) — see applyADPersonaPreset below. The style is a
   STARTING POINT the director can change freely afterward; it is never a second
   source of truth and never re-applied except on a fresh pick.

   AD-P1 (2026-11-06, owner approved): the notes TEXT lives in ad-persona-preset-notes.ts
   (pure, so the settings store can migrate old saved texts). A preset is recognised by
   EXACT text, the new one or its LEGACY_PRESET_NOTES one (presetIdOfNotes).
   ═══════════════════════════════════════════════════════════════ */

import { useADSettingsStore } from '@/stores/ad-settings-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { alwaysQuestionOf, type ADCharacter } from './ad-persona-character';
import { PRESET_NOTES, presetIdOfNotes } from './ad-persona-preset-notes';

/** AD-P1: the pre-2026-11-06 preset texts (id → old text), kept so saved notes still match. */
export { LEGACY_PRESET_NOTES, migrateLegacyPresetNotes, presetIdOfNotes } from './ad-persona-preset-notes';

export interface ADPersonaPreset {
    id: string;
    label: string;
    /** One line shown under the preset button. */
    tagline: string;
    /** The AD's name when this preset is picked (user can still rename). */
    suggestedName: string;
    /** How the persona presents (drives "Presents as" + the voice suggestions). */
    presentation: 'woman' | 'man';
    /** OpenAI read-aloud voice for this persona (used when the voice engine is OpenAI). */
    openaiVoice: string;
    /** The full personality text written into personalityNotes. */
    notes: string;
    /** t_6e479fe5: the shot-list engine's directing-style id this persona leans toward
     *  (beat-extractor.ts DIRECTING_STYLE_IDS: 'classical', 'classical-comedy',
     *  'soviet-montage', 'french-new-wave', …). */
    directingStyle: string;
}

export const AD_PERSONA_PRESETS: ADPersonaPreset[] = [
    {
        id: 'pyotr',
        label: 'Pyotr',
        tagline: 'Russian-school, Dostoevsky — slow, psychological, warm teacher',
        suggestedName: 'Pyotr',
        presentation: 'man',
        openaiVoice: 'echo',
        notes: PRESET_NOTES.pyotr,
        directingStyle: 'soviet-montage',
    },
    {
        id: 'walt',
        label: 'Walt',
        tagline: 'American theater, Arthur Miller — plain, stakes-first, a coach',
        suggestedName: 'Walt',
        presentation: 'man',
        openaiVoice: 'onyx',
        notes: PRESET_NOTES.walt,
        directingStyle: 'classical',
    },
    {
        id: 'dani',
        label: 'Dani',
        tagline: 'Mexico City, comedy — fast, warm, rhythm and timing first',
        suggestedName: 'Dani',
        presentation: 'woman',
        openaiVoice: 'nova',
        notes: PRESET_NOTES.dani,
        directingStyle: 'classical-comedy',
    },
    {
        id: 'margaux',
        label: 'Margaux',
        tagline: 'French New Wave, Godard and Varda — contrary, teasing, pushes back',
        suggestedName: 'Margaux',
        presentation: 'woman',
        openaiVoice: 'shimmer',
        notes: PRESET_NOTES.margaux,
        directingStyle: 'french-new-wave',
    },
];

export function getADPersonaPreset(id: string): ADPersonaPreset | undefined {
    return AD_PERSONA_PRESETS.find((p) => p.id === id);
}

/**
 * AD-S2: the CHARACTER a preset is (ad-persona-character.ts) — its stable id plus the directing
 * fields the house rules reference (directing style, the ALWAYS question). Voice only; no rules.
 */
export function characterOfPreset(p: ADPersonaPreset): ADCharacter {
    return {
        id: p.id,
        name: p.suggestedName,
        presentation: p.presentation,
        notes: p.notes,
        directingStyle: p.directingStyle,
        alwaysQuestion: alwaysQuestionOf(p.notes),
    };
}

/**
 * AD-S2: the stable id of the character picked in Settings — the preset whose notes are EXACTLY
 * the saved notes, its current text or its pre-AD-P1 text (same rule as activePersonaDirectingStyle), else 'custom'. Memory will key on it.
 */
export function activeCharacterId(): string {
    // AD-P1: a pre-2026-11-06 preset text still counts as that preset (never flips to 'custom' mid-migration).
    return presetIdOfNotes(useADSettingsStore.getState().personalityNotes) ?? 'custom';
}

/** AD-P2: who is on, for the personality switch: a preset id, 'custom' (the director's own text) or
 *  'plain' (no personality text). Same exact-text rule as activeCharacterId. */
export function activePersonalityOrPlain(): string {
    const notes = useADSettingsStore.getState().personalityNotes;
    return presetIdOfNotes(notes) ?? (notes.trim() ? 'custom' : 'plain');
}

/** Plain words for a directing-style id ("classical-comedy" → "Classical Comedy"), shown under the
 *  AD picker ("Walt directs: Classical"). Derived straight from the id — never a second label table
 *  to drift out of step with beat-extractor's DIRECTING_STYLE_IDS. */
export function directingStyleLabel(id: string): string {
    return id.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

/**
 * t_0d499d29: the directing style of the AD picked in Settings, or null. ONE source of truth = the AD
 * settings' personalityNotes (persisted): the preset whose notes are EXACTLY those notes → its
 * directingStyle. Custom / edited / empty notes = no preset → null (callers fall back to the shot
 * list's own pick).
 * TRAP: pipeline-ui-store.preferredDirectingStyle is NOT persisted, and a loaded project's
 * wizardState always saves 'classical' — so after a reload it said Classical while Margaux was the
 * AD. Never trust preferredDirectingStyle alone at load; ask this first.
 */
export function activePersonaDirectingStyle(): string | null {
    const notes = useADSettingsStore.getState().personalityNotes;
    const id = presetIdOfNotes(notes);   // AD-P1: new OR legacy preset text
    return (id && getADPersonaPreset(id)?.directingStyle) || null;
}

/**
 * t_0d499d29: at app start (after the AD settings rehydrate) and after a project load, the picked AD's
 * style wins: writes it through the SAME setter the shot list's "Directing:" pick uses. The shot list
 * can still change it for the session afterward. Returns the style set, or null (custom notes → left alone).
 */
export function syncPersonaDirectingStyle(): string | null {
    const style = activePersonaDirectingStyle();
    if (style) usePipelineUIStore.getState().setPreferredDirectingStyle(style);
    return style;
}

/**
 * Picking a persona in Settings → Assistant Director sets the WHOLE character at once: personality,
 * name, how they present, their voice, and — t_6e479fe5 — their directing style. The style write goes
 * through the SAME setter the shot list's own "Directing:" pick uses (pipeline-ui-store's
 * setPreferredDirectingStyle), so it is ONE action, TWO doors — never a second, AD-only copy of the
 * pick. Everything stays editable after. Returns the applied preset (or undefined for an unknown id).
 *
 * NEVER call this for "What would Margaux do?" (asking another AD for its take) — that only runs
 * coverScene with the OTHER style as a proposal to compare; it must not touch the director's own
 * Settings pick. Only an actual Settings pick (this function) changes preferredDirectingStyle.
 */
export function applyADPersonaPreset(presetId: string): ADPersonaPreset | undefined {
    const preset = getADPersonaPreset(presetId);
    if (!preset) return undefined;
    const settings = useADSettingsStore.getState();
    settings.setPersonalityNotes(preset.notes, null);
    settings.setName(preset.suggestedName);
    settings.setPresentation(preset.presentation);
    settings.setVoiceId(preset.openaiVoice);
    usePipelineUIStore.getState().setPreferredDirectingStyle(preset.directingStyle);
    return preset;
}
