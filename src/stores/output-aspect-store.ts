/* ═══════════════════════════════════════════════════════════════
   Output-aspect store — the project's ONE main shape (16:9 / 9:16 / 1:1 / …).

   PER PROJECT (shape-not-resolution, owner GO 2026-11-25): the shape lives on the project record
   (`project.outputAspect`). This store is only the fast reader every surface already uses
   (`useOutputAspect(s => s.aspect)`): it follows the open project and `setAspect` writes the project.
   An older project with no shape yet takes the CURRENT value ONCE (on first load: the former browser-wide
   localStorage 'storytown-output-aspect'), then keeps its own.
   `null` = follow the legacy platform default; a concrete value overrides it.
   The old browser-wide film resolution ('storytown-output-target') is gone; its key is removed once here.
   Lock: src/__tests__/shape-not-resolution-lock.test.ts.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { create } from 'zustand';
import { useProjectStore } from '@/stores/project-store';

const OLD_BROWSER_KEY = 'storytown-output-aspect';
const OLD_FILM_TARGET_KEY = 'storytown-output-target';

/** The browser's old shape — read only to move an older project onto its own. */
function oldBrowserAspect(): string | null {
    if (typeof window === 'undefined') return null;
    try {
        const v = localStorage.getItem(OLD_BROWSER_KEY);
        return v && v.trim() ? v : null;
    } catch { return null; }
}

interface OutputAspectState {
    /** The open project's shape ('16:9', '9:16', …); null = follow platform default. */
    aspect: string | null;
    setAspect: (a: string | null) => void;
}

export const useOutputAspect = create<OutputAspectState>((set) => ({
    aspect: useProjectStore.getState().project?.outputAspect ?? oldBrowserAspect(),
    setAspect: (a) => {
        set({ aspect: a });
        if (useProjectStore.getState().project) useProjectStore.getState().updateProjectMeta({ outputAspect: a });
    },
}));

/** Follow the open project: its own shape; an older project (no field yet) takes the CURRENT value once (the shape the
 *  browser showed until now — the old browser-wide setting on first load) and keeps it as its own. */
function follow(p: { id: string; outputAspect?: string | null; scenes?: unknown } | null | undefined): void {
    if (!p) return;
    if (p.outputAspect === undefined) {
        const moved = useOutputAspect.getState().aspect;
        // ponytail: only a whole project record is written (a partial stand-in has no scenes list to save).
        if (Array.isArray(p.scenes)) useProjectStore.getState().updateProjectMeta({ outputAspect: moved });
        useOutputAspect.setState({ aspect: moved });
        return;
    }
    if (useOutputAspect.getState().aspect !== p.outputAspect) useOutputAspect.setState({ aspect: p.outputAspect });
}
follow(useProjectStore.getState().project);
useProjectStore.subscribe((s, prev) => {
    if (s.project !== prev.project && (s.project?.id !== prev.project?.id || s.project?.outputAspect !== prev.project?.outputAspect)) follow(s.project);
});

if (typeof window !== 'undefined') {
    try { localStorage.removeItem(OLD_FILM_TARGET_KEY); } catch { /* private mode */ }
}
