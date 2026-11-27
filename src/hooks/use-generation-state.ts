/**
 * useGenerationState — when a card's generation started (Bible + Storyboard cards).
 *
 * Honest job progress (owner, 2026-11-13): this hook used to invent a percent (ramping to 95 %)
 * and invented phase words ("Rendering details…", "Almost done…") from the clock alone. Both are
 * gone. The card's words now come from the ONE job list (GenerationProgress reads it by id);
 * this hook only keeps the start time for a card whose runner doesn't report into the list yet
 * (then the card shows time only: "Making · 1:12").
 */

import { useState, useEffect } from 'react';

interface GenerationStateResult {
    isGenerating: boolean;
    /** Timestamp when generation started (for GenerationProgress) */
    genStartedAt: number | null;
}

export function useGenerationState(isGenerating: boolean): GenerationStateResult {
    const [genStartedAt, setGenStartedAt] = useState<number | null>(null);
    useEffect(() => { setGenStartedAt(isGenerating ? Date.now() : null); }, [isGenerating]);
    return { isGenerating, genStartedAt };
}
