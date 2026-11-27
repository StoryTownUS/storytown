/**
 * Project Lifecycle Helpers
 * ═══════════════════════════════════════════════════════════════
 * Centralised reset/reload for ALL project-scoped stores.
 *
 * Every store that holds project-specific data must be enumerated
 * here so that lifecycle transitions (new, load, delete, switch)
 * never leak state across project boundaries.
 *
 * Pattern note (P31): Project lifecycle transitions must enumerate
 * every project-scoped store and either reset or reload it. One
 * missed store = stale data leaking across project boundaries.
 * This is the same class of issue as P5 (contract drift) — state
 * is fragmented across stores, and operations that conceptually
 * affect "the project" need explicit awareness of every store
 * that participates in project-scoped state.
 * ═══════════════════════════════════════════════════════════════ */

import { useProjectStore, isUnsavedBlankProject } from '@/stores/project-store';
import { getRepository } from '@/lib/repository';

/**
 * Reset ALL project-scoped stores to a clean slate.
 *
 * Call this from: handleNew, handleLoad (before loading), handleDelete
 * (when deleting the active project), and any future project-lifecycle
 * operations.
 *
 * Pattern C note: All project-scoped stores (screenplay-store,
 * bible-store, ai-chat-store, story-store, wizard-store) subscribe
 * to project-store. When newProject() fires, their subscriptions
 * auto-switch to the new project's data bucket or reset to empty.
 *
 * wizard-store's subscription restores from wizardSnapshot if
 * present, or calls reset() if the incoming project is fresh.
 */
export async function resetAllProjectScoped(newProjectName = 'Untitled'): Promise<void> {
    // 1. Flush current wizard state to outgoing project's snapshot
    //    so we don't lose the user's work when switching away.
    useProjectStore.getState().saveNow();

    // 2. Create new project — this fires project-store subscriptions,
    //    which auto-switch ALL stores to the new project's data:
    //    - screenplay-store, bible-store, ai-chat-store, story-store
    //      switch to new (empty) project-scoped buckets
    //    - wizard-store subscription restores from wizardSnapshot
    //      or calls reset() for a fresh project
    useProjectStore.getState().newProject(newProjectName);

    // 3. AWAIT the IDB persist — critical when caller does
    //    window.location.href immediately after (handleNew).
    //    newProject() uses fire-and-forget persistProject(), which
    //    gets killed by hard navigation. We must block until the
    //    IDB write completes so the project survives the reload.
    const newProject = useProjectStore.getState().project;
    // A blank new project is not saved until it has something in it (free plan limits).
    if (newProject && !isUnsavedBlankProject(newProject)) {
        try {
            await getRepository().saveProject(newProject);
            console.log('[project-lifecycle] Durably persisted new project:', newProject.id, newProject.name);
        } catch (e) {
            console.warn('[project-lifecycle] Failed to durably persist new project:', e);
        }
    }

    // NOTE: No manual wizard-store reset needed here.
    // The module-level subscription in wizard-store.ts handles it.
}
