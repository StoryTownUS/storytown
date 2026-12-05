"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * Personal, per-user writing-editor preferences (NOT per-project).
 * Persisted to localStorage so a writer's choices follow them across scripts.
 *
 * Caret style: the native text caret on the dark screenplay paper is a 1px cyan
 * line that's easy to lose. Writers can pick a more visible shape/color here.
 * Applied via a `data-caret="…"` attribute on the editor root; CSS in
 * screenplay.css maps each value to caret-color / caret-shape.
 */
export type CaretStyle =
    | 'default'        // original thin cyan bar (backwards compatible)
    | 'amber-bar'      // thin, bright warm amber
    | 'white-bar'      // thin, pure white (max contrast)
    | 'block-amber'    // fat block over the character, amber
    | 'block-white'    // fat block over the character, white
    | 'underscore';    // thick underline, amber (terminal style)

export const CARET_STYLE_OPTIONS: { value: CaretStyle; label: string; hint: string }[] = [
    { value: 'default',     label: 'Cyan bar (classic)', hint: 'Original thin cyan line' },
    { value: 'amber-bar',   label: 'Amber bar',          hint: 'Thin, bright warm amber' },
    { value: 'white-bar',   label: 'White bar',          hint: 'Thin, maximum contrast' },
    { value: 'block-amber', label: 'Amber block',        hint: 'Fat block — hardest to lose' },
    { value: 'block-white', label: 'White block',        hint: 'Fat block, pure white' },
    { value: 'underscore',  label: 'Underscore',         hint: 'Thick underline, terminal style' },
];

interface EditorPrefsState {
    caretStyle: CaretStyle;
    setCaretStyle: (s: CaretStyle) => void;
    /** v1.10: show breakdown marks + story days in the script (the marks stay saved either way). */
    showBreakdown: boolean;
    setShowBreakdown: (v: boolean) => void;
    /** Coverage's left column on a read scene: true = the screenplay as written (read only), false = the shot lines. */
    coverageScriptView: boolean;
    setCoverageScriptView: (v: boolean) => void;
    /** Job 17b: the Blocking diagram's layers turned OFF in its "Show:" row (lib/coverage/blocking-layers.ts).
     *  View only — never changes a shot or a picture prompt. Change it through setBlockingLayer
     *  (components/coverage/blocking-layer-actions.ts), the one function the words and the AD call. */
    blockingHidden: string[];
    setBlockingHidden: (hidden: string[]) => void;
    /** REPORTS-B1: send automatic error reports (message + top of the stack only) to the team.
     *  Default on; read by lib/reports/auto-errors.ts. The Settings line is drawn elsewhere. */
    sendErrorReports: boolean;
    setSendErrorReports: (v: boolean) => void;
}

export const useEditorPrefsStore = create<EditorPrefsState>()(
    persist(
        (set) => ({
            caretStyle: 'default',
            setCaretStyle: (caretStyle) => set({ caretStyle }),
            showBreakdown: true,
            setShowBreakdown: (showBreakdown) => set({ showBreakdown }),
            coverageScriptView: false,
            setCoverageScriptView: (coverageScriptView) => set({ coverageScriptView }),
            blockingHidden: [],
            setBlockingHidden: (blockingHidden) => set({ blockingHidden }),
            sendErrorReports: true,
            setSendErrorReports: (sendErrorReports) => set({ sendErrorReports }),
        }),
        {
            name: "storytown-editor-prefs",
            // v2 (REPORTS-B1): adds sendErrorReports (default on). Older saved prefs keep every field they had.
            version: 2,
            migrate: (persisted, version) => {
                const p = (persisted ?? {}) as Partial<EditorPrefsState>;
                if (version < 2 && typeof p.sendErrorReports !== 'boolean') return { ...p, sendErrorReports: true } as EditorPrefsState;
                return p as EditorPrefsState;
            },
        },
    ),
);
