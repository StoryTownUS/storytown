/* ═══════════════════════════════════════════════════════════════
   AD-P2 · Switch the AD personality (owner approved 2026-11-06)

   ONE action, THREE doors: Settings → AD, the AD chat header picker and the
   AD's own switchPersonality tool ALL call switchADPersonality() here. It is
   the only caller of applyADPersonaPreset (a guard test reads the sources),
   so the plan rule below cannot be skipped by any door.

   PLAN RULE (src/lib/plans.ts Plan.personalitySwitch, tier from auth):
     Pro  = switch anytime. Every pick is saved to the account, so a downgrade
            keeps the current personality as the one pick.
     Free = ONE personality, picked once (saved to the account: Supabase
            user_metadata.ad_personality_pick, like the authorship credit, so a
            reload or a second computer keeps it). Re-picking it, and Plain AD
            (no personality) on/off, stay allowed; any other one is refused with
            the same plain sentence on every door.
     Existing accounts: the personality set now (Settings) counts as the pick.

   THE SWITCH (memory design §6): the conversation stays; the APP writes one
   line ("Walt is on the picture. Briefed from the production book (N decisions)
   and your director sheet."), N = the real count of this project's production
   book lines. The notebooks are untouched: the next reply loads the new
   personality's own notes (ad-notebooks ensureNotebooks keys on the persona
   id); the old personality's notes stay saved.

   The account (who, tier, saved pick) is pushed in from React by
   usePersonaAccountSync (use-persona-account.ts); headless it is null = a
   signed-out Free director.
   ═══════════════════════════════════════════════════════════════ */

import { create } from 'zustand';
import { planFor } from '@/lib/plans';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { AD_PERSONA_PRESETS, activeCharacterId, activePersonalityOrPlain, applyADPersonaPreset, getADPersonaPreset } from './ad-persona-presets';

/** The id of "Plain AD (no personality)" on every door (the AD tool's `id`, the picker's row). */
export const PLAIN_AD_ID = 'plain';
/** The words for Plain AD in the picker and the switch line. */
export const PLAIN_AD_LABEL = 'Plain AD (no personality)';
/** Where the Free pick is kept on the account (Supabase auth user_metadata). */
export const PICK_META_KEY = 'ad_personality_pick';

/** The signed-in account as the switch needs it. */
export interface PersonaAccount {
    userId: string | null;
    /** user_tiers.tier (auth). planFor(tier, proStorageGb) is the ONE plan source. */
    tier: string | null;
    proStorageGb: number | null;
    /** The personality saved to the account as the pick (user_metadata), or null. */
    savedPick: string | null;
}

export const usePersonaAccountStore = create<{ account: PersonaAccount | null }>(() => ({ account: null }));

/** Called by usePersonaAccountSync (React) whenever auth changes. Keeps a pick saved this session
 *  when the auth user object has not caught up yet (same user). */
export function setPersonaAccount(next: PersonaAccount | null): void {
    const prev = usePersonaAccountStore.getState().account;
    if (next && prev && prev.userId === next.userId && !next.savedPick && prev.savedPick) {
        next = { ...next, savedPick: prev.savedPick };
    }
    usePersonaAccountStore.setState({ account: next });
}

/** The pick read off a Supabase user (user_metadata.ad_personality_pick), only when it is a real preset. */
export function pickOfUser(user: { user_metadata?: Record<string, unknown> | null } | null | undefined): string | null {
    const v = user?.user_metadata?.[PICK_META_KEY];
    return typeof v === 'string' && getADPersonaPreset(v) ? v : null;
}

/** Saves the pick to the account. The real one is Supabase; tests pass a fake. Throws the real reason. */
export interface PersonaPickBackend { save(presetId: string): Promise<void> }

let backend: PersonaPickBackend | null = null;
export function setPersonaPickBackend(b: PersonaPickBackend | null): void { backend = b; }

function supabasePickBackend(): PersonaPickBackend {
    return {
        async save(presetId) {
            // Personal mode: no account to save to, and every personality is unlocked (Pro) — the pick only gates Free.
            if ((await import('@/lib/personal-mode')).isPersonalMode()) return;
            const { getSupabase } = await import('@/lib/supabase');
            const { error } = await getSupabase().auth.updateUser({ data: { [PICK_META_KEY]: presetId } });
            if (error) throw new Error(error.message);
        },
    };
}

/* ─── Who is on now · the pick · the rule ─── */

/** Who is on now: a preset id, PLAIN_AD_ID (no personality text) or 'custom' (the director's own text). */
export function currentPersonalityId(): string {
    return activePersonalityOrPlain();
}

/** The Free director's ONE personality: the one saved to the account, else (existing accounts) the
 *  preset set now, else null (nothing picked yet: the first pick is free). */
export function personalityPick(): string | null {
    const saved = usePersonaAccountStore.getState().account?.savedPick ?? null;
    if (saved && getADPersonaPreset(saved)) return saved;
    const now = activeCharacterId();
    return getADPersonaPreset(now) ? now : null;
}

/** May this account switch freely? Straight from the ONE plan source. */
export function canSwitchPersonalities(): boolean {
    const a = usePersonaAccountStore.getState().account;
    return planFor(a?.tier ?? null, a?.proStorageGb ?? null).personalitySwitch;
}

/** The refusal, the same words on every door. */
export function proRefusal(pickName: string): string {
    return `Switching AD personalities is part of Pro. You're on Free, with ${pickName}.`;
}

/** "Margaux" / "margaux" / "plain" / "no personality" → the id, or null. */
export function resolvePersonalityId(raw: string): string | null {
    const s = String(raw ?? '').trim().toLowerCase();
    if (!s) return null;
    if (s === PLAIN_AD_ID || s === 'none' || s === 'off' || s === 'plain ad' || s === 'no personality') return PLAIN_AD_ID;
    return AD_PERSONA_PRESETS.find((p) => p.id === s || p.label.toLowerCase() === s)?.id ?? null;
}

export type PersonaDecision = { ok: true } | { ok: false; reason: string; needsPro: boolean };

/** The rule, without changing anything (the doors show "Pro" next to what it refuses). */
export function decidePersonaSwitch(id: string): PersonaDecision {
    if (id === PLAIN_AD_ID) return { ok: true };
    const preset = getADPersonaPreset(id);
    if (!preset) {
        return { ok: false, needsPro: false, reason: `There is no AD personality "${id}". The personalities are ${AD_PERSONA_PRESETS.map((p) => p.label).join(', ')}, or plain (no personality).` };
    }
    if (canSwitchPersonalities()) return { ok: true };
    const pick = personalityPick();
    if (!pick || pick === id) return { ok: true };
    return { ok: false, needsPro: true, reason: proRefusal(getADPersonaPreset(pick)?.label ?? pick) };
}

/** Is this row shown with the small "Pro" word (refused for this account)? */
export function personaLocked(id: string): boolean {
    const d = decidePersonaSwitch(id);
    return !d.ok && d.needsPro;
}

/* ─── The app's switch line ─── */

export interface Briefing {
    /** Live production-book lines of this project; null = the notebooks are not open. */
    decisions: number | null;
    /** Signed out = no notebooks at all. */
    signedOut?: boolean;
    /** The real reason the notebooks could not be opened. */
    problem?: string | null;
}

/** "Walt is on the picture. Briefed from the production book (3 decisions) and your director sheet." */
export function switchLine(name: string, b: Briefing): string {
    const who = `${name} is on the picture.`;
    if (b.signedOut) return `${who} Not briefed: sign in to keep notes.`;
    if (b.problem) return `${who} Not briefed: the notebooks could not be opened (${b.problem}).`;
    const n = b.decisions ?? 0;
    if (n <= 0) return `${who} Briefed from your director sheet.`;
    return `${who} Briefed from the production book (${n} decision${n === 1 ? '' : 's'}) and your director sheet.`;
}

/** Open the new personality's notebooks (same project) and count this project's production-book lines. */
async function briefingFor(personaId: string): Promise<Briefing> {
    const [{ useProjectStore }, nb] = await Promise.all([import('@/stores/project-store'), import('./ad-notebooks')]);
    const projectId = useProjectStore.getState().project?.id ?? null;
    await nb.ensureNotebooks({ projectId, personaId });
    const st = nb.useADNotebookStore.getState();
    if (st.status === 'signed-out') return { decisions: null, signedOut: true };
    if (st.status === 'error') return { decisions: null, problem: st.error };
    if (st.status !== 'ready') return { decisions: null, problem: 'they are still loading' };
    return { decisions: st.lines.filter((l) => l.notebook === 'production' && !!projectId && l.projectId === projectId).length };
}

/* ─── THE switch (every door) ─── */

export type PersonaSwitchResult =
    | {
        ok: true;
        /** Who is on now (a preset id or PLAIN_AD_ID), read back from Settings after the switch. */
        id: string;
        name: string;
        /** false = that one was already on (nothing changed, no line). */
        changed: boolean;
        /** The app's line (also written into the chat when `changed`). */
        line: string;
        /** The pick could not be saved to the account (the switch itself happened). */
        saveProblem?: string;
    }
    | { ok: false; reason: string; needsPro: boolean };

async function savePick(id: string): Promise<string | undefined> {
    const a = usePersonaAccountStore.getState().account;
    if (a?.savedPick === id) return undefined;
    if (!a?.userId) {
        // Signed out: no account to save to; the pick is held for this visit (Settings keeps the personality).
        usePersonaAccountStore.setState({ account: { userId: null, tier: a?.tier ?? null, proStorageGb: a?.proStorageGb ?? null, savedPick: id } });
        return undefined;
    }
    try {
        await (backend ?? (backend = supabasePickBackend())).save(id);
        usePersonaAccountStore.setState({ account: { ...a, savedPick: id } });
        return undefined;
    } catch (e) {
        const msg = `Your AD pick was not saved to your account (${e instanceof Error ? e.message : String(e)}).`;
        console.error('[ad-persona-switch]', msg);
        return msg;
    }
}

/**
 * Switch the AD personality: `id` = a preset id ('pyotr' · 'walt' · 'dani' · 'margaux', or its name) or
 * PLAIN_AD_ID. Checks the plan rule FIRST (refused = nothing changes), then sets the whole character through
 * applyADPersonaPreset (the Settings pick), reads it back, saves the pick to the account and writes the
 * app's line into the chat. Never throws.
 */
export async function switchADPersonality(rawId: string): Promise<PersonaSwitchResult> {
    const id = resolvePersonalityId(rawId);
    if (!id) {
        const named = String(rawId ?? '').trim();
        return { ok: false, needsPro: false, reason: `There is no AD personality "${named || '(none named)'}". The personalities are ${AD_PERSONA_PRESETS.map((p) => p.label).join(', ')}, or plain (no personality).` };
    }
    const decision = decidePersonaSwitch(id);
    if (!decision.ok) {
        // Existing Free account with no saved pick yet: the one set now becomes the saved pick.
        const pick = personalityPick();
        if (decision.needsPro && pick && !usePersonaAccountStore.getState().account?.savedPick) await savePick(pick);
        return decision;
    }
    const before = currentPersonalityId();
    const settings = useADSettingsStore.getState();
    let name: string;
    let saveProblem: string | undefined;
    if (id === PLAIN_AD_ID) {
        // Turning the personality off keeps the ONE pick: save it first, so Plain AD never frees a second pick.
        const pick = personalityPick();
        if (pick) saveProblem = await savePick(pick);
        if (before !== PLAIN_AD_ID) {
            settings.setPersonalityNotes('', null);
            settings.setName('AD');
            settings.setPresentation('unspecified');
        }
        name = 'Plain AD';
    } else {
        const preset = applyADPersonaPreset(id);
        if (!preset) return { ok: false, needsPro: false, reason: `The personality "${id}" could not be set.` };
        name = preset.label;
    }
    // Read it back: who is on is what Settings says, never what we asked for.
    const now = currentPersonalityId();
    if (now !== id) return { ok: false, needsPro: false, reason: `The switch did not stick: Settings still has ${now === 'custom' ? 'your own personality' : (getADPersonaPreset(now)?.label ?? 'Plain AD')}.` };
    if (id !== PLAIN_AD_ID) saveProblem = await savePick(id);
    const changed = before !== now;
    const line = changed ? switchLine(name, await briefingFor(activeCharacterId())) : `${name} is already on the picture.`;
    if (changed) {
        const { useADConversationStore } = await import('@/stores/ad-conversation-store');
        useADConversationStore.getState().addTurn({ role: 'assistant', content: '', step: saveProblem ? `${line} ${saveProblem}` : line, appLine: true });
    }
    return { ok: true, id: now, name, changed, line, ...(saveProblem ? { saveProblem } : {}) };
}
