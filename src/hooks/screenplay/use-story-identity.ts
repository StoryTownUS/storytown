/* ═══════════════════════════════════════════════════════════════
   useStoryIdentity — Title card, prod settings, story identity
   
   Extracted from ScreenplayEditor. Manages:
   - Title card (title, writtenBy, contact)
   - Production settings (format, pacing, genre, directing style)
   - Story identity (logline, narrative, world)
   - AI generation of logline/narrative from screenplay
   ═══════════════════════════════════════════════════════════════ */

import { offerFromBody, saySwitched } from '@/lib/llm/brain-offer';
import { useState, useCallback, useMemo, useEffect } from 'react';
import { Editor } from 'slate';
import type { GeneratedConcept } from '@/lib/types';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useProjectStore } from '@/stores/project-store';
// project-store is the SSoT for all data in this hook.
import { slateNodesToLines } from '@/lib/slate-screenplay-bridge';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { getLLMKeyBag } from '@/lib/llm/llm-keys-client';
import { isScreenplayContent, writeStoryLogline, writeStoryNarrative, writeStoryWorld } from '@/lib/story-steps';
import { appToast } from '@/hooks/use-app-toast';

type DirectingStyleId = 'classical' | 'french-new-wave' | 'verite' | 'soviet-montage' | 'wong-kar-wai' | 'dogma95' | 'custom';

interface UseStoryIdentityOptions {
    concept: GeneratedConcept;
    editor: Editor;
}

const loud = (what: string, err: unknown) =>
    appToast.error(`The ${what} was not saved`, err instanceof Error ? err.message : String(err), 'Story');

export function useStoryIdentity({ concept, editor }: UseStoryIdentityOptions) {
    // ── Project-store reads (canonical source of truth) ──
    const projectName = useProjectStore((s) => s.project?.name ?? '');
    const projectWrittenBy = useProjectStore((s) => s.project?.writtenBy ?? '');
    const projectStoryWorld = useProjectStore((s) => s.project?.storyWorld ?? '');
    const projectPlatform = useProjectStore((s) => s.project?.platform ?? 'landscape');
    const projectPacing = useProjectStore((s) => s.project?.pacing ?? 'moderate');
    const projectEmotionalArc = useProjectStore((s) => s.project?.emotionalArc ?? 'drama');

    // ── Pipeline-UI reads (ephemeral UI state) ──
    const wizEditorial = usePipelineUIStore((s) => s.editorialSettings);
    // Slice 7.7: read concept from project-store SSoT only
    const activeConcept = useProjectStore((s) => s.selectedConcept());
    const directingStyleId = usePipelineUIStore((s) => s.preferredDirectingStyle) as DirectingStyleId;
    const setDirectingStyleId = usePipelineUIStore((s) => s.setPreferredDirectingStyle);

    // ── Title Card (reads from project-store) ──
    const titleCard = useMemo(() => ({
        title: projectName || concept.title || '',
        writtenBy: projectWrittenBy,
        contact: '',  // TRANSITIONAL: contact field not yet on project-store
    }), [projectName, projectWrittenBy, concept.title]);

    const setTitleCard = useCallback((updater: (prev: { title: string; writtenBy: string; contact: string }) => { title: string; writtenBy: string; contact: string }) => {
        const next = updater(titleCard);
        // Canonical write: project-store (SSoT)
        useProjectStore.getState().updateProjectMeta({ name: next.title, writtenBy: next.writtenBy });
    }, [titleCard]);

    const styleVector = usePipelineUIStore((s) => s.styleVector);

    // ── Production Settings (reads from project-store) ──
    const prodSettings = useMemo(() => ({
        format: projectPlatform,
        targetLength: String(wizEditorial?.targetDuration || 30),
        directingStyle: directingStyleId || 'classical',
        pacing: wizEditorial?.pacing || projectPacing,
        genre: projectEmotionalArc,
        styleVector: styleVector || undefined,
    }), [projectPlatform, wizEditorial?.targetDuration, directingStyleId, wizEditorial?.pacing, projectPacing, projectEmotionalArc, styleVector]);

    const setProdSettings = useCallback((updater: (prev: typeof prodSettings) => typeof prodSettings) => {
        const next = updater(prodSettings);
        // Canonical write: project-store (SSoT)
        useProjectStore.getState().updateProjectMeta({
            platform: next.format as any,
            emotionalArc: next.genre as any,
            pacing: next.pacing as any,
        });
        usePipelineUIStore.getState().setEditorialSettings({ targetDuration: Number(next.targetLength) || 30, pacing: next.pacing as any });
        usePipelineUIStore.getState().setPreferredDirectingStyle(next.directingStyle);
        usePipelineUIStore.getState().setStyleVector(next.styleVector || null);
    }, [prodSettings]);

    // ── Story Identity (logline, narrative, world) ──
    // Read from project-store SSoT
    const rawLoglineFromStore = activeConcept?.script || '';
    const rawNarrativeFromStore = activeConcept?.storySummary || '';

    const [localLogline, setLocalLogline] = useState<string>(
        isScreenplayContent(rawLoglineFromStore) ? '' : rawLoglineFromStore
    );
    const [localNarrative, setLocalNarrative] = useState<string>(rawNarrativeFromStore);

    // A write from outside the field (the AD's setLogline / setSummary — the SAME writers below) shows here.
    useEffect(() => {
        const v = isScreenplayContent(rawLoglineFromStore) ? '' : rawLoglineFromStore;
        setLocalLogline((cur) => (cur === v ? cur : v));
    }, [rawLoglineFromStore]);
    useEffect(() => {
        setLocalNarrative((cur) => (cur === rawNarrativeFromStore ? cur : rawNarrativeFromStore));
    }, [rawNarrativeFromStore]);

    const storyLogline = localLogline;
    const storyNarrative = localNarrative;
    const storyWorld = projectStoryWorld;

    // The fields' writes = lib/story-steps, the SAME functions the AD's story tools call.
    const setStoryLogline = useCallback((val: string) => {
        setLocalLogline(val);
        try { writeStoryLogline(val); } catch (e) { loud('logline', e); }
    }, []);

    const setStoryNarrative = useCallback((val: string) => {
        setLocalNarrative(val);
        try { writeStoryNarrative(val); } catch (e) { loud('summary', e); }
    }, []);

    const setStoryWorld = useCallback((val: string) => {
        try { writeStoryWorld(val); } catch (e) { loud('story world', e); }
    }, []);

    // ── AI Generation ──
    const [isGeneratingIdentity, setIsGeneratingIdentity] = useState(false);

    const generateStoryIdentity = useCallback(async () => {
        const lines = slateNodesToLines(editor.children);
        const plainText = lines.map(l => l.text).join('\n').trim();
        if (!plainText) return;
        setIsGeneratingIdentity(true);
        try {
            const res = await fetch('/api/generate-identity', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({ screenplay: plainText, title: titleCard.title || '', llmKeys: getLLMKeyBag() }),
            });
            const data = await res.json();
            // ai-switch-offer: Auto-only route — no brain left → the pop-up says add credits / add a key.
            if (!res.ok) throw new Error(offerFromBody(data, 'The logline and summary could not be written', () => { void generateStoryIdentity(); }) ?? data.error ?? 'Generation failed');
            saySwitched(data);
            if (data.logline) setStoryLogline(data.logline);
            if (data.narrative) setStoryNarrative(data.narrative);
        } catch (err) {
            console.error('[ScreenplayEditor] Generate identity failed:', err);
        } finally {
            setIsGeneratingIdentity(false);
        }
    }, [editor, titleCard, setStoryLogline, setStoryNarrative]);

    return {
        titleCard,
        setTitleCard,
        prodSettings,
        setProdSettings,
        directingStyleId,
        setDirectingStyleId,
        storyLogline,
        storyNarrative,
        storyWorld,
        setStoryLogline,
        setStoryNarrative,
        setStoryWorld,
        isGeneratingIdentity,
        generateStoryIdentity,
        isScreenplayContent,
    };
}
