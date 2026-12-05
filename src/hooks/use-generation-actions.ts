'use client';

import { offerFromError } from '@/lib/llm/brain-offer';
import { useCallback } from 'react';

import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useToastStore } from '@/stores/toast-store';
import { useProjectStore } from '@/stores/project-store';
import { useNavigation } from '@/hooks/use-navigation';
// campaign-store removed in v0.2 — stub
const _genCampaignStub = { setSelectedCampaignIds: (_ids: number[]) => {} };
const useCampaignStore = Object.assign(() => _genCampaignStub, { getState: () => _genCampaignStub });
import type { GeneratedConcept } from '@/lib/types';
import { autoSaveManifest } from './use-auto-save';
import { generateConceptsFromProject } from '@/services/api';
import { classifyMessageType } from '@/services/classify';
import type { LocationContext } from '@/services/api';

/** Location context (USER-scoped municipality profile) — plain function so the AD and the button share it. */
export function currentLocationContext(): LocationContext | null {
    const { municipalityProfile } = usePipelineUIStore.getState();
    if (!municipalityProfile) return null;
    return {
        city: municipalityProfile.city,
        state: municipalityProfile.state,
        department: municipalityProfile.department,
        audience: municipalityProfile.audience,
    };
}

/**
 * Generate a fresh set of story concepts for the open project — the ONE action (2026-10-18). The Generate button
 * (handleGenerate) and the AD's generateConcepts both call this. It clears the old list, sets the message type and the
 * directing style the same way every time, writes the new concepts to the project, and returns them. Throws loudly.
 */
export async function generateStoryConcepts(location: LocationContext | null = currentLocationContext()): Promise<GeneratedConcept[]> {
    const project = useProjectStore.getState().project;
    if (!project) throw new Error('No active project. Create or load a project first.');
    const { setConcepts, setSelectedConceptId } = useProjectStore.getState();
    setConcepts([], []);
    setSelectedConceptId(null);
    if (!project.messageType) {
        useProjectStore.getState().updateProjectMeta({ messageType: classifyMessageType(project.storyVision || '') });
    }
    usePipelineUIStore.getState().setPreferredDirectingStyle(inferDirectingStyle(project.pacing, project.emotionalArc));
    const latest = useProjectStore.getState().project!;
    const data = await generateConceptsFromProject(latest, location);
    const concepts = data.concepts ?? [];
    useProjectStore.getState().setConcepts(concepts, data.validationResults ?? []);
    return concepts;
}

/**
 * Generation actions: create concepts, generate more concepts.
 * 
 * Reads inputs from project-store flat fields (SSoT).
 * Writes generation output to project-store.
 */
export function useGenerationActions() {
    const getLocationData = useGetLocationData();
    const { navigateToStep } = useNavigation();

    const handleGenerate = useCallback(async () => {
        const project = useProjectStore.getState().project;
        if (!project) {
            useToastStore.getState().showToast('No active project. Create or load a project first.', 'error');
            return;
        }

        const { setIsGenerating, setGenerationError, setPreviewConceptId } = usePipelineUIStore.getState();
        const { showToast } = useToastStore.getState();
        const { setSelectedCampaignIds } = useCampaignStore.getState();

        setIsGenerating(true);
        setGenerationError(null);
        setPreviewConceptId(null);

        try {
            // The ONE story-concepts action (also the AD's generateConcepts): writes the concepts to the project.
            await generateStoryConcepts(getLocationData());

            // Auto-save project folder to disk
            autoSaveManifest(500);

            showToast('Content generated successfully!');
            setSelectedCampaignIds([]);
            navigateToStep(2);
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Failed to connect to the server. Please try again.';
            setGenerationError(msg);
            // ai-switch-offer: the AI can't answer → the pop-up with [Use X] (re-runs Generate), else the old toast.
            if (!offerFromError(err, 'The story concepts could not be written', () => { void handleGenerate(); })) showToast(msg, 'error');
        } finally {
            setIsGenerating(false);
        }
    }, [getLocationData, navigateToStep]);

    const handleGenerateMore = useCallback(async () => {
        const project = useProjectStore.getState().project;
        if (!project) return;

        const { setIsGeneratingMore } = usePipelineUIStore.getState();
        const { showToast } = useToastStore.getState();

        setIsGeneratingMore(true);
        try {
            const data = await generateConceptsFromProject(project, getLocationData());
            if (data.concepts) {
                const projState = useProjectStore.getState();
                const existing = projState.project?.concepts ?? [];
                const existingValidations = projState.project?.validationResults ?? [];
                const maxId = Math.max(...existing.map((c: GeneratedConcept) => c.id), 0);
                const newConcepts = data.concepts.map((c: GeneratedConcept, i: number) => ({
                    ...c,
                    id: maxId + i + 1,
                }));
                projState.setConcepts(
                    [...existing, ...newConcepts],
                    [...existingValidations, ...(data.validationResults ?? [])],
                );
                showToast(`${data.concepts.length} more concepts generated!`);
            }
        } catch (err) {
            if (!offerFromError(err, 'More concepts could not be written', () => { void handleGenerateMore(); })) showToast('Failed to generate more concepts.', 'error');
        } finally {
            setIsGeneratingMore(false);
        }
    }, [getLocationData]);

    return { handleGenerate, handleGenerateMore };
}

/** Shared utility: extract location data from municipality profile only */
export function useGetLocationData() {
    return useCallback((): LocationContext | null => currentLocationContext(), []);
}

/**
 * Infer the best directing style from wizard creative choices.
 * This keeps the wizard simple — users set intent, the system sets grammar.
 *
 * Mapping logic:
 *   urgency  + fast         → dynamic    (high energy, lots of movement)
 *   empathy  + slow/moderate → intimate  (close-ups, character reactions)
 *   curiosity + slow        → minimalist (restrained, let scenes breathe)
 *   pride    + slow         → minimalist (ceremonial, wide held shots)
 *   anything + fast         → dynamic
 *   default                 → classical  (balanced, safe)
 */
function inferDirectingStyle(
    pacing: string | undefined,
    emotionalArc: string | undefined,
): string {
    const p = pacing ?? 'moderate';
    const arc = emotionalArc ?? 'hope';

    if (arc === 'urgency' || p === 'fast') return 'dynamic';
    if ((arc === 'empathy') && (p === 'slow' || p === 'moderate')) return 'intimate';
    if (arc === 'curiosity' && p === 'slow') return 'minimalist';
    if (arc === 'pride' && p === 'slow') return 'minimalist';
    return 'classical';
}
