/* ═══════════════════════════════════════════════════════════════
   Output-target store — the durable, global home for the output
   resolution selector (720P / 1080P / 4K).

   Why this exists: the selector used to be local useState inside
   MuybridgePanel, invisible to the editor and the Bin. The resolution
   floor needs ONE source of truth that every surface can read (the
   badge, the upscale fix, generation calls). This store is that source;
   it persists to localStorage so the choice survives reload.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { create } from 'zustand';
import type { ResTarget } from '@/lib/resolution-floor';

const STORAGE_KEY = 'storytown-output-target';

function loadInitial(): ResTarget {
    if (typeof window === 'undefined') return '1080p';
    try {
        const v = localStorage.getItem(STORAGE_KEY);
        if (v === '720p' || v === '1080p' || v === '4k') return v;
    } catch { /* quota / private mode */ }
    return '1080p';
}

interface OutputTargetState {
    /** The intended output resolution — the single source of the floor. */
    target: ResTarget;
    setTarget: (t: ResTarget) => void;
}

export const useOutputTarget = create<OutputTargetState>((set) => ({
    target: loadInitial(),
    setTarget: (t) => {
        try { localStorage.setItem(STORAGE_KEY, t); } catch { /* ignore */ }
        set({ target: t });
    },
}));
