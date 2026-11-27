/* ═══════════════════════════════════════════════════════════════
   Hook: useStoryProjection — Writing mode state + story projections

   Write shows Script or Freeform. That choice is ONE state: the project's
   sequenceMode, read and set through src/lib/write-format.ts — the same
   handler the Story tab's Script / Freeform buttons call.
   Beats + Treatment are sections of the side panel's Story tab.
   ═══════════════════════════════════════════════════════════════ */

import { useState, useCallback, useEffect } from 'react';
import { setWriteFormat, useWriteFormat } from '@/lib/write-format';

export type WritingMode = 'beats' | 'treatment' | 'script' | 'freeform';

/** Owner 2026-10-29: Write's mode menu = Script · Freeform only. Beats + Treatment now live in the side
 *  panel's Story tab (same editors, same story-store). The type keeps all four (no migration elsewhere). */
export const WRITE_MODES = ['script', 'freeform'] as const satisfies readonly WritingMode[];

/** A saved/requested mode → what Write opens: 'beats' / 'treatment' / junk → 'script'. */
export function resolveWriteMode(mode: string | null | undefined): 'script' | 'freeform' {
    return mode === 'freeform' ? 'freeform' : 'script';
}

export interface UseStoryProjectionReturn {
    /** Script or Freeform — read from the project (project.sequenceMode), never a local copy. */
    writingMode: WritingMode;
    /** = setWriteFormat (src/lib/write-format.ts): the SAME handler the Story tab's buttons call. */
    setWritingMode: (mode: WritingMode) => void;
    highlightBeatId: string | undefined;

    // Mode-switch handlers with optional context
    handleSwitchToBeats: (beatId?: string) => void;
    handleSwitchToTreatment: (beatId?: string) => void;
    handleSwitchToScript: (sceneText?: string) => void;
}

export function useStoryProjection(): UseStoryProjectionReturn {
    // ONE state (owner 2026-10-29): Write's mode menu and the Story tab's Script/Freeform buttons are the
    // same switch. It lives in the project (sequenceMode), so both doors always agree.
    const writingMode = useWriteFormat();
    const [highlightBeatId, setHighlightBeatId] = useState<string | undefined>();

    /* ─── Treatment accepted from the Develop chat: seed it into the story store ─── */
    // (Beats + Treatment now live in the side panel's Story tab, so there is no page mode to switch to.)
    // TODO: Remove migration block after 2026-07-01 (30-day production stability window)
    useEffect(() => {
        try {
            const acceptedTreatment = localStorage.getItem('storytown-accept-treatment');
            if (acceptedTreatment) {
                // Clear the flag immediately so it doesn't trigger again
                localStorage.removeItem('storytown-accept-treatment');

                // Migration: if writing store treatment is empty, seed it.
                // New commits write directly via the commit handler;
                // this only fires for values written before the fix shipped.
                const { useWritingStore } = require('@/stores/story-store');
                const state = useWritingStore.getState();
                if (!state.document?.treatment || state.document.treatment.length === 0) {
                    useWritingStore.getState().addTreatmentSection(acceptedTreatment);
                    console.log('[use-story-projection] Migrated treatment from localStorage');
                }
            }
        } catch { /* localStorage or store not available */ }
    }, []);

    // Beats / Treatment are Story-tab sections now: these only remember the beat (no page mode change).
    const handleSwitchToTreatment = useCallback((beatId?: string) => {
        setHighlightBeatId(beatId);
    }, []);

    const handleSwitchToBeats = useCallback((_beatId?: string) => { /* Story tab section */ }, []);

    const handleSwitchToScript = useCallback((_sceneText?: string) => {
        setWriteFormat('script');
    }, []);

    return {
        writingMode,
        setWritingMode: setWriteFormat,
        highlightBeatId,
        handleSwitchToBeats,
        handleSwitchToTreatment,
        handleSwitchToScript,
    };
}
