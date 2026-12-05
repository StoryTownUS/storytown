/* ═══════════════════════════════════════════════════════════════
   Hook: useProjectHydration — Auto-load last project from IDB

   Problem: After a hard refresh or direct URL navigation to a
   pipeline surface (Visualize, Storyboard, etc.), project-store
   is empty — scenes, shots, and bible entities don't render.

   Solution: Check localStorage for `storytown-active-project-id`,
   load the project from IDB, and expose loading state so the
   layout can show a loading indicator.

   This hook should be called from the pipeline layout (one place).
   ═══════════════════════════════════════════════════════════════ */

import { useState, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { useProjectStore } from '@/stores/project-store';

export type HydrationStatus = 'idle' | 'loading' | 'ready' | 'empty';

export interface UseProjectHydrationReturn {
    status: HydrationStatus;
    projectName: string | null;
}

// The layout's hydration status, shared (owner 2026-11-29): things drawn OUTSIDE the layout's wait (the Bin, the AD,
// Settings, the Gallery) must not say "empty" while the project is still loading.
// null = no pipeline layout mounted (nothing is loading a project) → never "still loading".
let shared: HydrationStatus | null = null;
const sharedListeners = new Set<() => void>();
function publish(next: HydrationStatus | null) {
    if (next === shared) return;
    shared = next;
    sharedListeners.forEach((l) => l());
}
const subscribeShared = (l: () => void) => { sharedListeners.add(l); return () => { sharedListeners.delete(l); }; };

/** True while the open project is still being read (no project in the store yet): show a loader, never "empty".
 *  Only meaningful inside the pipeline layout (it runs useProjectHydration). */
export function useProjectStillLoading(): boolean {
    const status = useSyncExternalStore(subscribeShared, () => shared, () => null);
    const hasProject = useProjectStore((s) => s.project !== null);
    return !hasProject && (status === 'idle' || status === 'loading');
}

const useBeforePaint = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Tests only. */
export function setSharedHydrationStatus(next: HydrationStatus | null): void { publish(next); }

export function useProjectHydration(): UseProjectHydrationReturn {
    const [status, setStatus] = useState<HydrationStatus>('idle');
    const [projectName, setProjectName] = useState<string | null>(null);
    const attempted = useRef(false);

    // Read project-store state reactively
    const isHydrated = useProjectStore((s) => s.isHydrated);
    const projectId = useProjectStore((s) => s.project?.id ?? null);
    const name = useProjectStore((s) => s.project?.name ?? null);

    useEffect(() => {
        // Already hydrated (project was loaded by some other path)
        if (isHydrated && projectId) {
            setProjectName(name);
            setStatus('ready');
            return;
        }

        // Only attempt once per mount
        if (attempted.current) return;
        attempted.current = true;

        // Check for last-active project ID
        let rememberedId: string | null = null;
        try {
            rememberedId = localStorage.getItem('storytown-active-project-id');
        } catch { /* localStorage unavailable */ }

        if (!rememberedId) {
            setStatus('empty');
            return;
        }

        // Load from IDB
        setStatus('loading');
        useProjectStore.getState().loadProjectByIdAsync(rememberedId).then((success) => {
            if (success) {
                const proj = useProjectStore.getState().project;
                setProjectName(proj?.name ?? null);
                setStatus('ready');
                console.log('[useProjectHydration] Loaded project from IDB:', rememberedId);
            } else {
                // Project was deleted or IDB is corrupted
                try { localStorage.removeItem('storytown-active-project-id'); } catch { /* ok */ }
                setStatus('empty');
                console.warn('[useProjectHydration] Failed to load project:', rememberedId);
            }
        }).catch(() => {
            setStatus('empty');
        });
    }, [isHydrated, projectId, name]);

    // Layout effect: published before the first paint, so nothing outside the layout's wait flashes "empty".
    useBeforePaint(() => { publish(status); }, [status]);
    useEffect(() => () => publish(null), []);

    return { status, projectName };
}
