/* ═══════════════════════════════════════════════════════════════
   useSceneSync — Bidirectional scene sync between wizard-store and project-store
   
   Ensures scene data is consistent across both stores:
   - wizard-store → project-store: initial load and scene generation
   - project-store → wizard-store: scene edits made via project-store
   
   Scene authority chain:
     1. LLM generates scenes → wizard-store (concept.scenes)
     2. This hook copies them → project-store (project.scenes)
     3. Any scene edits go through project-store (source of truth)
     4. This hook syncs back → wizard-store (backward compat for pipeline)
   ═══════════════════════════════════════════════════════════════ */

import { useEffect, useRef, useCallback } from 'react';
import type { StoryScene, GeneratedConcept, GeneratedOutput } from '@/lib/types';
import { useProjectStore } from '@/stores/project-store';

interface UseSceneSyncOptions {
    concept: GeneratedConcept | null;
}

/**
 * Bidirectional scene sync hook.
 * Call in ReviewPage to keep wizard-store scenes ↔ project-store scenes consistent.
 */
export function useSceneSync({ concept }: UseSceneSyncOptions) {
    // Rule 1: Never subscribe to s.project — subscribe to the slice you need.
    const projectScenes = useProjectStore((s) => s.project?.scenes);
    const addScene = useProjectStore((s) => s.addScene);
    const updateScene = useProjectStore((s) => s.updateScene);

    const scenes = concept?.scenes ?? [];
    const syncedSceneIds = useRef<Set<string>>(new Set());

    // ── Forward sync: wizard-store scenes → project-store ──
    // This effect handles the CONVERSATIONAL path: wizard generates scenes first,
    // then this effect syncs them to project-store.
    // For STRUCTURED-INGEST, develop-commit.ts writes scenes directly to project-store
    // with correct headings from extraction. Running this sync would create phantom
    // scenes with "SCENE N - DAY" template names because:
    //   1. Synthetic concept scenes have location: "HOOK", timeOfDay: "day"
    //   2. This effect builds heading: "HOOK - DAY"
    //   3. project-store has "SCENE 1 - HOOK" from extraction → no match → phantom
    // (Finding #10 — same class of dual-write bug as Finding #9 for shots)
    useEffect(() => {
        if (!projectScenes || scenes.length === 0) return;

        // Guard: if project-store already has scenes, skip forward sync.
        // develop-commit.ts writes scenes directly with correct headings.
        // useSceneSync would create phantoms with wrong "LOCATION - DAY" headings.
        if (projectScenes.length > 0) return;

        for (const scene of scenes) {
            if (syncedSceneIds.current.has(scene.id)) continue;

            const heading = `${scene.location} - ${scene.timeOfDay}`.toUpperCase();
            const existing = projectScenes.find(
                (s) => s.heading.toUpperCase() === heading || s.id === scene.id,
            );
            if (!existing) {
                const added = addScene(heading);
                updateScene(added.id, {
                    location: scene.location,
                    timeOfDay: scene.timeOfDay,
                    dramaticPurpose: scene.dramaticPurpose,
                    emotionalTone: scene.emotionalTone,
                    color: scene.color,
                });
            }
            syncedSceneIds.current.add(scene.id);
        }
    }, [projectScenes, scenes, addScene, updateScene]);

    // ── Reverse sync: project-store scenes → wizard-store ──
    // When a scene is edited in project-store (e.g., screenplay editor changes location),
    // the bridge's dual-write callback already handles shot sync.
    // Scene updates propagate via bumpSceneRevision → ShotRow needs_review flags.
    //
    // For wizard-store backward compat, we return a helper that callers can use
    // to push scene changes back to wizard-store when needed.
    const syncSceneToWizard = useCallback((
        sceneId: string,
        updates: Partial<StoryScene>,
        setOutput: (fn: (prev: GeneratedOutput | null) => GeneratedOutput | null) => void,
    ) => {
        if (!concept) return;

        // Update project-store first (source of truth)
        updateScene(sceneId, {
            location: updates.location,
            timeOfDay: updates.timeOfDay,
            dramaticPurpose: updates.dramaticPurpose,
            emotionalTone: updates.emotionalTone,
            color: updates.color,
        });

        // Then sync to wizard-store (backward compat)
        setOutput((prev: GeneratedOutput | null) => {
            if (!prev) return prev;
            return {
                ...prev,
                concepts: prev.concepts.map((c) =>
                    c.id === concept.id
                        ? {
                            ...c,
                            scenes: (c.scenes || []).map((s) =>
                                s.id === sceneId ? { ...s, ...updates } : s,
                            ),
                        }
                        : c,
                ),
            };
        });
    }, [concept, updateScene]);

    return { syncSceneToWizard };
}
