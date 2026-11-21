'use client';

import { useCallback } from 'react';
import { useProjectStore } from '@/stores/project-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useToastStore } from '@/stores/toast-store';
import { toConsoleFormState } from '@/lib/project-form-adapter';
import { deriveStepFromURL } from '@/lib/routes';
import { saveProject } from '@/lib/projectStore';
import { saveProjectToServer, loadProjectFromServer } from '@/services/api';
import type { ShotImageState } from '@/lib/imageTypes';

/**
 * Project persistence: save to / load from disk (legacy server API path).
 * Reads exclusively from project-store and pipeline-ui-store (canonical SSoT).
 */
export function useProjectPersistence() {
    const saveProjectToDisk = useCallback(async () => {
        const projStore = useProjectStore.getState();
        const proj = projStore.project;
        const { showToast } = useToastStore.getState();
        const { storySection } = usePipelineUIStore.getState();
        if (!proj) return;
        if (projStore.isSaving) return;
        projStore.setIsSaving(true);
        try {
            const projectName = proj.name || 'Untitled Project';
            // Rebuild form from flat project fields (wizardSnapshot no longer populated)
            const form = toConsoleFormState(proj);
            // Build output from canonical concepts
            const output = (proj.concepts?.length ?? 0) > 0
                ? { concepts: proj.concepts, validationResults: proj.validationResults ?? [] }
                : null;

            await saveProjectToServer({
                name: projectName,
                currentStep: deriveStepFromURL(window.location.pathname, new URLSearchParams(window.location.search).get('tab')),
                selectedConceptId: proj.selectedConceptId ?? null,
                storySection,
                form,
                output,
            });

            if (output) saveProject(form, output);
            showToast('Project saved!');
        } catch (err) {
            showToast(`Save failed: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
        } finally {
            projStore.setIsSaving(false);
        }
    }, []);

    const loadProjectFromDisk = useCallback(async (folderName: string) => {
        const { showToast } = useToastStore.getState();
        try {
            const { manifest, shotImages } = await loadProjectFromServer(folderName);

            // Canonical write: hydrate project-store with loaded concepts
            if (manifest.output?.concepts) {
                useProjectStore.getState().setConcepts(
                    manifest.output.concepts,
                    manifest.output.validationResults ?? [],
                );
                if (manifest.selectedConceptId != null) {
                    useProjectStore.getState().setSelectedConceptId(manifest.selectedConceptId);
                }
            }

            // Cache image URLs and sync VPB states for immediate rendering
            // ── Creative Memory System ──
            // Merge saved shotStates to preserve imageHistory, referenceImages,
            // orbitDirection, and other creative decisions across sessions.
            if (manifest.output && shotImages) {
                // Legacy cacheShotImage removed — media-store handles persistence
                const { syncVpbStates } = await import('@/hooks/use-auto-save');
                
                // CRITICAL: Cache key must match what VPB's restoreShotImages uses.
                // VPB restores with `conceptTitle` (= selectedConcept.title), NOT the project folder name.
                
                // Saved shotStates from the manifest (may include imageHistory, referenceImages, etc.)
                const savedShotStates: any[] = manifest.shotStates || [];
                
                // Build full shotStates array from loaded images + saved state
                const totalShots = manifest.output?.concepts?.[manifest.selectedConceptId || 0]?.shots?.length ||
                    shotImages.reduce((max: number, si: { shotIndex: number }) => Math.max(max, si.shotIndex + 1), 0);
                const restoredShotStates: ShotImageState[] = [];
                
                for (let idx = 0; idx < totalShots; idx++) {
                    // Schema-safe lookup — won't break if savedShotStates is missing or malformed
                    const saved = savedShotStates?.find((s: any) => s?.shotIndex === idx);
                    const si = shotImages.find((s: { shotIndex: number }) => s.shotIndex === idx);
                    if (si?.url) {
                        const state = {
                            shotIndex: idx,
                            status: (saved?.status === 'generating' ? 'idle' : saved?.status) || 'generated' as const,
                            image: saved?.image || { url: si.url, promptUsed: '', provider: 'loaded', model: 'loaded', timestamp: Date.now() },
                            framing: saved?.framing ?? 3,
                            angle: saved?.angle ?? 2,
                            // Creative Memory — preserved across sessions
                            imageHistory: saved?.imageHistory || [],
                            referenceImages: (saved?.referenceImages || []).slice(0, 5), // cap at 5
                            orbitDirection: saved?.orbitDirection,
                            activeVersion: saved?.activeVersion ?? -1,
                            editedPrompt: saved?.editedPrompt,
                        } as ShotImageState & { imageHistory: any[]; activeVersion: number; referenceImages?: any[]; orbitDirection?: string; editedPrompt?: string };
                        restoredShotStates.push(state);
                    } else {
                        restoredShotStates.push({
                            shotIndex: idx,
                            status: 'idle' as const,
                            image: null,
                            error: null,
                            framing: saved?.framing ?? 3,
                            angle: saved?.angle ?? 2,
                            imageHistory: saved?.imageHistory || [],
                            referenceImages: (saved?.referenceImages || []).slice(0, 5),
                            orbitDirection: saved?.orbitDirection,
                            activeVersion: saved?.activeVersion ?? -1,
                            editedPrompt: saved?.editedPrompt,
                        } as ShotImageState);
                    }
                }
                
                // Sync to module cache so VPB picks them up on first render
                syncVpbStates(restoredShotStates, manifest.videoStates || []);
            }

            usePipelineUIStore.getState().setShowHistory(false);
            showToast(`Loaded: ${manifest.name}`);
        } catch (err) {
            showToast(`Load failed: ${err instanceof Error ? err.message : 'Unknown'}`, 'error');
        }
    }, []);

    return { saveProjectToDisk, loadProjectFromDisk };
}
