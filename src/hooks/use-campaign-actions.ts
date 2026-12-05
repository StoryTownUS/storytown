'use client';

import { offerFromError } from '@/lib/llm/brain-offer';
import { useCallback } from 'react';

import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useToastStore } from '@/stores/toast-store';
import { useProjectStore } from '@/stores/project-store';
import { useNavigation } from '@/hooks/use-navigation';
// campaign-store removed in v0.2 — stub for compatibility
const _campaignStub = { toggleCampaignConcept: (_id: number) => {}, selectedCampaignIds: [] as number[], confirmCampaign: (_a: string[], _b: number[]) => {} };
const useCampaignStore = Object.assign(() => _campaignStub, { getState: () => _campaignStub });
import { generateScreenplay } from '@/services/api';
import { useGetLocationData } from './use-generation-actions';
import { getStoredLanguage } from '@/lib/language-store';

/**
 * Campaign actions: toggle concept selection, confirm campaign with
 * parallel screenplay generation for selected concepts.
 */
export function useCampaignActions() {
    const getLocationData = useGetLocationData();
    const { navigateToStep } = useNavigation();

    const handleCampaignToggle = useCallback((conceptId: number) => {
        const { toggleCampaignConcept } = useCampaignStore.getState();
        toggleCampaignConcept(conceptId);
        usePipelineUIStore.getState().setPreviewConceptId(conceptId);
    }, []);

    const handleConfirmCampaign = useCallback(async () => {
        const proj = useProjectStore.getState().project;
        const concepts = proj?.concepts ?? [];
        const { setPreviewConceptId, setIsGeneratingScreenplay, setStorySection } = usePipelineUIStore.getState();
        const { showToast } = useToastStore.getState();
        const { selectedCampaignIds, confirmCampaign } = useCampaignStore.getState();
        if (selectedCampaignIds.length < 2) return;

        // Read facts from project flat fields (wizardSnapshot no longer populated)
        const allFacts = (proj?.mustIncludeFacts || []).filter((f: string) => f.trim());
        const pinnedIndices: number[] = []; // pinnedFactIndices not stored flat — derive at generation time
        confirmCampaign(allFacts, pinnedIndices);

        useProjectStore.getState().setSelectedConceptId(selectedCampaignIds[0]);
        setPreviewConceptId(selectedCampaignIds[0]);
        setStorySection('script');
        navigateToStep(3);

        const selectedConcepts = concepts.filter((c) => selectedCampaignIds.includes(c.id));
        const needScreenplay = selectedConcepts.filter((c) => !c.screenplay);

        if (needScreenplay.length > 0) {
            setIsGeneratingScreenplay(true);
            const locationData = getLocationData();
            const config = {
                language: getStoredLanguage() || 'en',
                platform: proj?.platform || 'vertical',
                includeVoiceover: false, // includeVoiceover not yet a flat project field
                municipalityContext: locationData || undefined,
            };

            const write = async (concept: (typeof needScreenplay)[number]): Promise<void> => {
                try {
                    const result = await generateScreenplay(concept, config);
                    useProjectStore.getState().updateConcept(concept.id, { screenplay: result.screenplay });
                } catch (err) {
                    console.error(`Screenplay generation failed for concept ${concept.id}:`, err);
                    // ai-switch-offer: [Use X] re-writes THIS concept's screenplay on the chosen brain.
                    offerFromError(err, `The screenplay for \u201c${concept.title}\u201d could not be written`, () => { void write(concept); });
                    const { screenplayAlarm } = await import('@/lib/screenplay-alarm');
                    screenplayAlarm(`The screenplay for \u201c${concept.title}\u201d could not be written.`,
                        err instanceof Error ? err.message : String(err));
                }
            };
            Promise.all(needScreenplay.map(write)).finally(() => {
                setIsGeneratingScreenplay(false);
                showToast(`Campaign screenplays generated (${selectedCampaignIds.length} videos)!`);
            });
        }
    }, [getLocationData, navigateToStep]);

    return { handleCampaignToggle, handleConfirmCampaign };
}
