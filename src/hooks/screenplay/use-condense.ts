/* ═══════════════════════════════════════════════════════════════
   useCondense — Handles screenplay condensation + redigest
   
   Extracted from ScreenplayEditor to reduce component complexity.
   Manages the "Condense" API call and "Use This Version" redigest.
   ═══════════════════════════════════════════════════════════════ */

import { offerFromBody, saySwitched } from '@/lib/llm/brain-offer';
import { screenplayPrintout } from '@/lib/screenplay-record';
import { screenplayAlarm } from '@/lib/screenplay-alarm';
import { useState, useCallback } from 'react';
import type { GeneratedConcept, Shot } from '@/lib/types';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { getProviderConfig } from '@/lib/providerStore';
import { getLLMKeyBag, getSelectedBrain } from '@/lib/llm/llm-keys-client';
import { getAuthHeaders } from '@/lib/getAuthHeaders';

interface UseCondenseOptions {
    concept: GeneratedConcept;
    onConceptUpdate?: (concept: GeneratedConcept) => void;
}

interface UseCondenseResult {
    isCondensing: boolean;
    showCondensePopover: boolean;
    setShowCondensePopover: (v: boolean) => void;
    condenseDuration: number;
    setCondenseDuration: (v: number) => void;
    handleCondense: (targetDuration: number) => Promise<void>;
    isRedigesting: boolean;
    handleUseThisVersion: () => Promise<void>;
}

export function useCondense({ concept, onConceptUpdate }: UseCondenseOptions): UseCondenseResult {
    const spDoc = useScreenplayStore((s) => s.document);
    const activeTabId = useScreenplayStore((s) => s.activeTabId);
    const addTab = useScreenplayStore((s) => s.addTab);

    const [isCondensing, setIsCondensing] = useState(false);
    const [showCondensePopover, setShowCondensePopover] = useState(false);
    const [condenseDuration, setCondenseDuration] = useState(60);
    const [isRedigesting, setIsRedigesting] = useState(false);

    const handleCondense = useCallback(async (targetDuration: number) => {
        if (isCondensing) return;
        const screenplay = spDoc ? screenplayPrintout(spDoc.lines) : '';
        if (!screenplay.trim()) return;

        const proj = useProjectStore.getState().project;
        const pui = usePipelineUIStore.getState();
        const pacing = pui.editorialSettings?.pacing || 'moderate';
        const sequenceMode = proj?.sequenceMode ?? 'narrative';
        const title = concept.title || 'Untitled';

        setIsCondensing(true);
        setShowCondensePopover(false);
        try {
            const res = await fetch('/api/condense-screenplay', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    screenplay,
                    targetDurationSeconds: targetDuration,
                    pacing,
                    sequenceMode,
                    title,
                    openaiKey: getProviderConfig().openaiKey,
                    ...getLLMKeyBag(),
                    brain: getSelectedBrain(),
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(offerFromBody(data, 'The shorter version could not be made', () => { void handleCondense(targetDuration); }) ?? data.error ?? 'Condense failed');
            saySwitched(data);

            const durationLabel = targetDuration >= 60
                ? `${Math.floor(targetDuration / 60)}m${targetDuration % 60 ? targetDuration % 60 + 's' : ''}`
                : `${targetDuration}s`;
            addTab(`${durationLabel} Cut`, data.screenplay);
        } catch (err: any) {
            screenplayAlarm('The shorter version could not be made. Your screenplay was not changed.', err?.message || String(err));
        } finally {
            setIsCondensing(false);
        }
    }, [isCondensing, spDoc, concept.title, addTab]);

    const handleUseThisVersion = useCallback(async () => {
        if (isRedigesting || !spDoc) return;

        // On the Original tab, scenes already exist — just reset beats/shots
        if (activeTabId === 'original') {
            if (onConceptUpdate) {
                onConceptUpdate({ ...concept, shots: [] as Shot[], beatSheet: [] });
            }
            return;
        }

        // On a condensed tab — call redigest API to extract new scenes
        const screenplayText = screenplayPrintout(spDoc.lines);
        if (!screenplayText.trim()) return;

        setIsRedigesting(true);
        try {
            const res = await fetch('/api/redigest-scenes', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    screenplayText,
                    title: concept.title || 'Untitled',
                    ...getLLMKeyBag(), brain: getSelectedBrain(), // H-RT-22
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(offerFromBody(data, 'That version could not be applied', () => { void handleUseThisVersion(); }) ?? data.error ?? 'Redigest failed');
            saySwitched(data);

            if (data.scenes) {
                // v1.8: the writer chose this cut AS the screenplay. Its lines (already
                // formatted, with their ids) become the record — no text round-trip.
                if (!useScreenplayStore.getState().promoteActiveCut()) return; // alarm already raised
                const proj2 = useProjectStore.getState().project;
                const cId = proj2?.selectedConceptId ?? concept.id;
                if (cId != null) {
                    useProjectStore.getState().updateConcept(cId, { scenes: data.scenes, shots: [] as Shot[], beatSheet: [] });
                }
                const saved = useProjectStore.getState().project?.concepts?.find((c) => c.id === cId);
                if (onConceptUpdate && saved) onConceptUpdate(saved);
                console.log(`[Redigest] Applied ${data.scenes.length} scenes to concept "${concept.title}"`);
            }
        } catch (err: any) {
            screenplayAlarm('That version could not be applied. Your screenplay was not changed.', err?.message || String(err));
        } finally {
            setIsRedigesting(false);
        }
    }, [isRedigesting, spDoc, activeTabId, concept, onConceptUpdate]);

    return {
        isCondensing,
        showCondensePopover,
        setShowCondensePopover,
        condenseDuration,
        setCondenseDuration,
        handleCondense,
        isRedigesting,
        handleUseThisVersion,
    };
}
