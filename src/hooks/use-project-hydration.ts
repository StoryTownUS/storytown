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

import { useState, useEffect, useRef } from 'react';
import { useProjectStore } from '@/stores/project-store';

export type HydrationStatus = 'idle' | 'loading' | 'ready' | 'empty';

export interface UseProjectHydrationReturn {
    status: HydrationStatus;
    projectName: string | null;
}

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

    return { status, projectName };
}
