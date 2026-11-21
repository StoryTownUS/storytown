"use client";

/* ═══════════════════════════════════════════════════════════════
   AD Settings — the director's personal Assistant Director setup
   ───────────────────────────────────────────────────────────────
   Personal (per user, not per project), saved in this browser.
   Feeds:
     • the personality layer (name, how the AD presents, notes/file)
       → sent with each AD request, stacked on the film-crew base
     • the "show thinking" lines in the AD chat
     • Listening (speech → text) and Speaking (text → speech)
   BYOK: no keys live here — engines use the user's key bag.
   ═══════════════════════════════════════════════════════════════ */

import { create } from "zustand";
import { persist } from "zustand/middleware";
// Pure text module (no store imports) — safe to import here, unlike ad-persona-presets (which imports this store).
import { migrateLegacyPresetNotes } from "@/lib/assistant-director/ad-persona-preset-notes";

export type ADPresentation = "unspecified" | "woman" | "man";
/** Speech → text. 'browser' = Chrome/Edge dictation (free); 'whisper' = OpenAI Whisper (user's OpenAI key). */
export type ADListening = "browser" | "whisper";
/** Text → speech for the AD's replies. 'off' = silent (default). */
export type ADSpeaking = "off" | "on";

/** Personality notes are short by design — a page, not a novel. */
export const AD_NOTES_MAX = 4000;

export interface ADSettingsState {
    /** The AD's name. Default "AD". */
    name: string;
    presentation: ADPresentation;
    /** Free-text personality notes (typed or loaded from a .txt/.md file). */
    personalityNotes: string;
    /** File name the notes came from, if loaded from a file (display only). */
    personalityFileName: string | null;
    /** Show the AD's working lines ("Thinking… 4s", "Read the script · 3 pages"). Default on. */
    showThinking: boolean;
    /** Dim + blur the page behind the AD while it's open. Default ON (Alejandro, 2026-10-15). */
    focusMode: boolean;
    /** H-RT-16 (owner 2026-11-13): the automatic continuity check (a paid picture look after a Story Bible / shot
     *  picture) runs ONLY when the director turns it on here. Default OFF — no paid call nobody asked for. */
    autoContinuity: boolean;
    /** Docked mode: AD is a fixed panel on the right edge instead of a floating window. Default false (floating). */
    adDocked: boolean;
    /** Docked width in pixels (320-50% of window). Remembered across sessions. Default 400. */
    adDockWidth: number;
    listening: ADListening;
    speaking: ADSpeaking;
    /** Voice for read-aloud — provider voice id (e.g. OpenAI 'nova', an ElevenLabs id). Empty = engine default. */
    voiceId: string;
    /** Approval mode per project id (lib/assistant-director/ad-approval-mode.ts). Missing = smart. */
    approvalByProject: Record<string, "manual" | "smart" | "off">;

    setApprovalMode: (projectId: string, mode: "manual" | "smart" | "off") => void;
    setName: (name: string) => void;
    setPresentation: (p: ADPresentation) => void;
    setPersonalityNotes: (notes: string, fileName?: string | null) => void;
    setShowThinking: (on: boolean) => void;
    setFocusMode: (on: boolean) => void;
    setAutoContinuity: (on: boolean) => void;
    setListening: (l: ADListening) => void;
    setSpeaking: (s: ADSpeaking) => void;
    setVoiceId: (id: string) => void;
    setAdDocked: (docked: boolean) => void;
    setAdDockWidth: (width: number) => void;
    reset: () => void;
}

const DEFAULTS = {
    name: "AD",
    presentation: "unspecified" as ADPresentation,
    personalityNotes: "",
    personalityFileName: null as string | null,
    showThinking: false,  // Off by default — work steps clutter the chat (Alejandro, 2026-10-23)
    focusMode: true,
    autoContinuity: false,
    listening: "browser" as ADListening,
    speaking: "off" as ADSpeaking,
    voiceId: "",
    adDocked: false,  // Floating by default
    adDockWidth: 420,  // Default docked width
    approvalByProject: {} as Record<string, "manual" | "smart" | "off">,
};

export const useADSettingsStore = create<ADSettingsState>()(
    persist(
        (set, _get) => ({
            ...DEFAULTS,
            setApprovalMode: (projectId, mode) => set((s) => ({ approvalByProject: { ...s.approvalByProject, [projectId]: mode } })),
            setName: (name) => set({ name: name.slice(0, 40) }),
            setPresentation: (presentation) => set({ presentation }),
            setPersonalityNotes: (notes, fileName = null) =>
                set({ personalityNotes: notes.slice(0, AD_NOTES_MAX), personalityFileName: fileName }),
            setShowThinking: (showThinking) => set({ showThinking }),
            setFocusMode: (focusMode) => set({ focusMode }),
            setAutoContinuity: (autoContinuity) => set({ autoContinuity }),
            setListening: (listening) => set({ listening }),
            setSpeaking: (speaking) => set({ speaking }),
            setVoiceId: (voiceId) => set({ voiceId }),
            setAdDocked: (adDocked) => set({ adDocked }),
            setAdDockWidth: (adDockWidth) => set({ adDockWidth }),
            reset: () => set({ ...DEFAULTS }),
        }),
        {
            name: "storytown-ad-settings",
            version: 5,
            migrate: (persisted: any, version: number) => {
                // v4 → v5 (AD-P1, 2026-11-06): notes that are EXACTLY an old preset text (Pyotr, Walt,
                // Dani, Margaux before the new voices) → that preset's new text. Edited notes are the
                // director's own words: left untouched. Idempotent, so it runs for any older version.
                if (persisted && typeof persisted.personalityNotes === "string") {
                    persisted.personalityNotes = migrateLegacyPresetNotes(persisted.personalityNotes);
                }
                // v1 → v2: existing users get showThinking=false (hide work steps by default)
                if (version === 1) {
                    persisted.showThinking = false;
                }
                // v2 → v3: add adDocked (false) and adDockWidth (420) for docked mode
                if (version === 2) {
                    persisted.adDocked = false;
                    persisted.adDockWidth = 420;
                }
                if (!persisted.approvalByProject) persisted.approvalByProject = {};
                return persisted as ADSettingsState;
            },
            // AD-P1: the same swap on every rehydrate (idempotent) — catches an old preset text saved
            // under v5 already (e.g. by a tab still running the old code). Keeps the file name.
            onRehydrateStorage: () => (state) => {
                if (!state) return;
                const next = migrateLegacyPresetNotes(state.personalityNotes);
                if (next !== state.personalityNotes) state.setPersonalityNotes(next, state.personalityFileName);
            },
        },
    ),
);

/** The personality bits that travel with each AD request (no keys, no secrets). */
export function adPersonaPayload(s: Pick<ADSettingsState, "name" | "presentation" | "personalityNotes">) {
    return {
        name: s.name.trim() || "AD",
        presentation: s.presentation,
        notes: s.personalityNotes.trim(),
    };
}

/** OpenAI's built-in voices, labelled so a "woman / man" choice can suggest a fit. */
export const OPENAI_VOICES: { id: string; label: string; presents: ADPresentation }[] = [
    { id: "nova", label: "Nova — warm, bright", presents: "woman" },
    { id: "shimmer", label: "Shimmer — soft, clear", presents: "woman" },
    { id: "alloy", label: "Alloy — even, neutral", presents: "unspecified" },
    { id: "fable", label: "Fable — storyteller", presents: "unspecified" },
    { id: "echo", label: "Echo — calm, low", presents: "man" },
    { id: "onyx", label: "Onyx — deep, steady", presents: "man" },
];
