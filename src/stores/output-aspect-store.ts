/* ═══════════════════════════════════════════════════════════════
   Output-aspect store — the durable, global home for the TOP format /
   aspect-ratio selector (16:9 / 9:16 / 1:1 / …).

   Why this exists: the selector used to be ephemeral local useState inside
   VisualPromptBuilder, so a chosen aspect (e.g. landscape) reset to the
   platform default (portrait) on any remount/reload — "portrait keeps
   coming back." Like the resolution selector (useOutputTarget), the aspect
   needs ONE durable source every surface reads and generation honors.
   `null` = follow the legacy platform default; a concrete value overrides it.
   Persists to localStorage so the choice survives reload.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { create } from 'zustand';

const STORAGE_KEY = 'storytown-output-aspect';

function loadInitial(): string | null {
    if (typeof window === 'undefined') return null;
    try {
        const v = localStorage.getItem(STORAGE_KEY);
        return v && v.trim() ? v : null;
    } catch { /* quota / private mode */ }
    return null;
}

interface OutputAspectState {
    /** Chosen aspect ratio ('16:9', '9:16', …); null = follow platform default. */
    aspect: string | null;
    setAspect: (a: string | null) => void;
}

export const useOutputAspect = create<OutputAspectState>((set) => ({
    aspect: loadInitial(),
    setAspect: (a) => {
        try {
            if (a) localStorage.setItem(STORAGE_KEY, a);
            else localStorage.removeItem(STORAGE_KEY);
        } catch { /* ignore */ }
        set({ aspect: a });
    },
}));
