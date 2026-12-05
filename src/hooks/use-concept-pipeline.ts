'use client';

import { screenplayLinesOf } from '@/lib/screenplay-record';
import { assignHeadings } from '@/lib/coverage/reconnect';
import { useCallback } from 'react';
import { offerFromBody, offerFromError, saySwitched } from '@/lib/llm/brain-offer';

import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useToastStore } from '@/stores/toast-store';
import { useBibleStore } from '@/stores/bible-store';
import { useProjectStore } from '@/stores/project-store';
import { useNavigation } from '@/hooks/use-navigation';
import { shotRowToLegacyShot } from '@/lib/schema-adapters';
import { generateScreenplay } from '@/services/api';
import { collectBiblesFromScenes } from '@/engine/bible-collector';
import { autoSaveManifest, autoSaveScreenplay } from './use-auto-save';
import { useGetLocationData } from './use-generation-actions';
import type { Shot, StoryScene } from '@/lib/types';
import { clientPipelineStart, clientPipelineDone, clientPipelineError, clientPipelineWire } from '@/lib/pipeline-client';
import { classifyBeats } from '@/services/classifyBeats';
import { getStoredLanguage } from '@/lib/language-store';
import { buildFingerprint, saveScenesToLibrary, type LibraryScene } from '@/stores/scene-library';
import { embedScenesBatch } from '@/lib/storyemb-client';
import type { GapAnswer } from '@/lib/agents/enrich-story';
import { getProviderConfig } from '@/lib/providerStore';
import { getLLMKeyBag, getSelectedBrain } from '@/lib/llm/llm-keys-client';

/**
 * Validate and normalize scenes before feeding to the shot grammar engine.
 * Fills missing IDs and defaults empty beats — never blocks the pipeline.
 */
function validateAndNormalizeScenes(scenes: StoryScene[]): { scenes: StoryScene[]; issues: string[] } {
    const issues: string[] = [];

    if (!scenes || scenes.length === 0) {
        issues.push('No scenes provided');
        return { scenes: [], issues };
    }

    const normalized = scenes.map((scene, i) => {
        const fixedScene = { ...scene };

        // Fill missing scene ID
        if (!fixedScene.id) {
            fixedScene.id = `scene-${i + 1}`;
            issues.push(`Scene ${i}: generated missing id → ${fixedScene.id}`);
        }

        // Validate beats exist
        if (!fixedScene.beats || fixedScene.beats.length === 0) {
            issues.push(`Scene ${i} "${fixedScene.location || 'unknown'}": no beats — created default`);
            fixedScene.beats = [{
                id: `beat-${i}-0`,
                subject: fixedScene.location || 'subject',
                action: 'stands',
                emotion: fixedScene.emotionalTone || 'neutral',
            }];
        } else {
            // Normalize individual beats
            fixedScene.beats = fixedScene.beats.map((beat, j) => {
                const fixed = { ...beat };
                if (!fixed.subject && !fixed.action) {
                    issues.push(`Scene ${i}, Beat ${j}: empty — defaulted`);
                    fixed.subject = fixed.subject || fixed.action || 'subject';
                    fixed.action = fixed.action || 'stands';
                }
                return fixed;
            });
        }

        return fixedScene;
    });

    return { scenes: normalized, issues };
}

/**
 * Concept pipeline: select a concept, then orchestrate screenplay gen,
 * bible extraction, and shot breakdown in sequence.
 * Each step advances the UI tab so the user sees progress.
 */
export function useConceptPipeline() {
    const getLocationData = useGetLocationData();
    const { navigateToStep } = useNavigation();

    const handleSelectConcept = useCallback(async (conceptId: number) => {
        const proj = useProjectStore.getState().project;
        const concepts = proj?.concepts ?? [];
        const { setPreviewConceptId, setIsGeneratingScreenplay, setStorySection } = usePipelineUIStore.getState();
        const { showToast } = useToastStore.getState();

        useProjectStore.getState().setSelectedConceptId(conceptId);
        setPreviewConceptId(conceptId);
        setStorySection('script');
        navigateToStep(3); // Story tab

        // 5d-1: force-clear shots removed — shots live exclusively on
        // project.shotRows[] (canonical). concept.shots no longer written.

        const concept = concepts.find((c) => c.id === conceptId);

        // ── Screenplay generation (mode-aware) ──
        const currentSequenceMode: 'narrative' | 'freeform' = proj?.sequenceMode ?? 'narrative';
        const hasActiveDoc = currentSequenceMode === 'freeform' ? !!concept?.visualScript : !!concept?.screenplay;
        if (concept && !hasActiveDoc) {
            setIsGeneratingScreenplay(true);
            try {
                const locationData = getLocationData();
                clientPipelineWire('story-planner', 'enrich-story', {
                    conceptId,
                    hasScreenplay: false,
                });
                const result = await generateScreenplay(concept, {
                    language: getStoredLanguage() || 'en',
                    platform: proj?.platform || 'vertical',
                    sequenceMode: currentSequenceMode,
                    includeVoiceover: false,
                    municipalityContext: locationData || undefined,
                });

                const screenplay = result.screenplay;

                // Slice 6: canonical write to project-store
                const field = currentSequenceMode === 'freeform' ? 'visualScript' : 'screenplay';
                useProjectStore.getState().updateConcept(conceptId, { [field]: screenplay });
                // 5d-1: wizard-store dual-write removed — project-store is sole SSoT

                // Auto-save screenplay to disk
                const pName = proj?.name || '';
                if (pName && screenplay) {
                    autoSaveScreenplay(pName, screenplay);
                }

                // ── Merge cast manifest into Bible (zero-cost enrichment) ──
                if (result.cast.length > 0 || result.locations.length > 0) {
                    // Defer merge until after Bible collection (which runs below)
                    setTimeout(() => {
                        try {
                            const { mergeCastManifestIntoBible } = require('@/lib/cast-manifest-merge');
                            mergeCastManifestIntoBible(result.cast, result.locations);
                        } catch (err) {
                            console.warn('[Cast Manifest] Merge failed (non-blocking):', err);
                        }
                    }, 500);
                }

                showToast('Screenplay generated!');

                // ── Pass 3: Conditional VO generation ──
                // Only for content types that benefit from narration
                const messageType = proj?.messageType || '';
                try {
                    const voRes = await fetch('/api/generate-vo', {
                        method: 'POST',
                        headers: await getAuthHeaders(),
                        body: JSON.stringify({
                            concept: { ...concept, screenplay },
                            contentType: messageType,
                            language: getStoredLanguage() || 'en',
                            ...getLLMKeyBag(), brain: getSelectedBrain(), // H-RT-22
                        }),
                    });
                    if (!voRes.ok) {
                        // ponytail: no retry here (the screenplay is already made); [Use X] switches the brain for next time.
                        offerFromBody(await voRes.json().catch(() => ({})), 'The voice-over could not be written');
                    } else {
                        const voData = await voRes.json();
                        saySwitched(voData);
                        if (!voData.skipped && voData.voBlocks?.length > 0) {
                            // Slice 6: canonical write to project-store
                            useProjectStore.getState().updateConcept(conceptId, { voiceover: voData.voBlocks });
                            // 5d-1: wizard-store dual-write removed — project-store is sole SSoT
                            showToast(`VO narration generated (${voData.voBlocks.length} blocks)`);
                        }
                    }
                } catch (voErr) {
                    console.warn('[Pipeline] VO generation failed (non-blocking):', voErr);
                    // VO failure is non-blocking — the user still has the screenplay
                }
            } catch (err) {
                console.error('Screenplay generation failed:', err);
                // ai-switch-offer: the AI can't answer → the pop-up with [Use X] (re-runs this pick), else the old line.
                if (!offerFromError(err, 'The screenplay could not be written', () => { void handleSelectConcept(conceptId); })) showToast('Screenplay hit a snag — try again', 'error');
            } finally {
                setIsGeneratingScreenplay(false);
            }
        }

        // ── Deterministic bible collection from scene data ──
        // No LLM call — collects characters, locations, objects from StoryScene[]
        if (concept && concept.scenes?.length) {
            const { setProductionBibles, productionBibles } = useBibleStore.getState();
            if (!productionBibles) {
                try {
                    clientPipelineWire('enrich-story', 'extract-bibles', {
                        conceptId,
                        sceneCount: concept.scenes.length,
                    });
                    clientPipelineStart('extract-bibles', 'Bible Collector', {
                        sceneCount: concept.scenes.length,
                    });
                    const bibles = collectBiblesFromScenes(concept.scenes, concept.id);
                    setProductionBibles(bibles);
                    clientPipelineDone('extract-bibles', 'Bible Collector', {
                        output: {
                            characters: bibles.characters.length,
                            locations: bibles.locations.length,
                            objects: bibles.objects.length,
                        },
                    });
                    console.log(`[Bible Collector] Deterministic: ${bibles.characters.length} chars, ${bibles.locations.length} locs, ${bibles.objects.length} objects`);
                } catch (err) {
                    console.warn('[Bible Collector] Failed:', err);
                    clientPipelineError('extract-bibles', 'Bible Collector', err instanceof Error ? err.message : 'Bible collection failed');
                }
            }
            // Auto-advance DISABLED — user reviews screenplay before advancing
            // setCurrentStep(5);
        }

        // ── Shot breakdown — manual in wizard flow, auto in chat flow ──
        // Wizard surface: user sets duration/pacing in editorial controls,
        // then clicks "Generate Shot List" (generateShotList()).
        // Chat surface: generateStoryFromTreatment() calls this automatically
        // after screenplay generation — see generateStoryFromTreatment() below.
    }, [getLocationData, navigateToStep]);

    return { handleSelectConcept };
}

/* ══════════════════════════════════════════════════════════════
 *  UNIFIED PIPELINE ORCHESTRATOR — Chat → Pipeline
 *
 *  Chains the full pipeline: Vision Check → Enrichment → Screenplay →
 *  Bible → Shot Compilation. Used by StoryDevelopment's
 *  "Create Screenplay" button.
 *
 *  The wizard surface keeps its manual-shots policy via
 *  handleSelectConcept(). Both are correct in their own contexts.
 * ══════════════════════════════════════════════════════════════ */

/** VisionReport shape — matches the /api/check-vision response */
export interface VisionReport {
    issues: Array<{
        id: string;
        severity: string;
        category: string;
        description: string;
        confidence: number;
        suggestedOps?: Array<{
            description: string;
            payload?: { question: string; suggestedAnswers: string[] };
        }>;
    }>;
    summary: string;
    completenessScore?: number;
    storyReadiness?: 'strong-foundation' | 'needs-depth' | 'fragile';
}

export type PipelineStep =
    | 'idle'
    | 'vision-check'       // waiting for /api/check-vision response (overlay visible)
    | 'awaiting-answers'   // modal is up, user is typing (overlay HIDDEN)
    | 'enriching'
    | 'screenplay'
    | 'bible'
    | 'shots';

export async function generateStoryFromTreatment(
    conceptId: number,
    opts?: {
        /** Orchestrator calls /api/check-vision, then hands the report to this callback.
         *  Callback opens the VisionCheckModal and resolves with GapAnswer[] when the
         *  user completes or skips (empty array = skip). */
        visionCheckController?: (visionReport: VisionReport) => Promise<GapAnswer[]>;
        /** Step-change callback for driving LoadingOverlay visibility + message. */
        onStep?: (step: PipelineStep) => void;
    },
): Promise<void> {
    // 5d-1: wizard-store dual-write removed — project-store is sole SSoT
    const { showToast } = useToastStore.getState();
    const proj = useProjectStore.getState().project;

    // Phase 2.1 hot fix: read concept from project-store (canonical per Slice 7.3),
    // not wizard-store (which may be empty after reload/navigation while project-store
    // is still hydrated from IDB).
    const concept = proj?.concepts?.find((c) => c.id === conceptId);
    if (!concept) {
        showToast('Concept not found', 'warning');
        return;
    }

    let gapAnswers: GapAnswer[] = [];

    // ── Step 1: Vision Check (optional) ──
    if (opts?.visionCheckController) {
        opts.onStep?.('vision-check');
        try {
            const res = await fetch('/api/check-vision', {
                method: 'POST',
                headers: await getAuthHeaders(),
                // Bug 3 fix: match AgentInput shape (shots + bibles required).
                // Chat-derived concepts have no shots yet; send empty defaults.
                // Mirrors ScreenplayEditor.tsx:884-889 payload pattern.
                body: JSON.stringify({
                    concept,
                    shots: [],
                    bibles: {
                        characters: [],
                        locations: [],
                        extractedAt: 0,
                        sourceConceptId: conceptId,
                    },
                }),
            });
            if (res.ok) {
                const report: VisionReport = await res.json();
                // Polish 1: skip controller when report has zero issues
                if (report.issues.length > 0) {
                    opts.onStep?.('awaiting-answers');
                    gapAnswers = await opts.visionCheckController(report);
                }
            } else {
                console.warn('[Orchestrator] Vision check failed:', res.status);
                // Non-blocking — proceed with empty gap answers
            }
        } catch (err) {
            console.warn('[Orchestrator] Vision check error:', err);
            // Non-blocking — proceed with empty gap answers
        }
    }

    // ── Step 2: Enrich ──
    opts?.onStep?.('enriching');
    try {
        const projectContext = {
            projectName: proj?.name,
            storyVision: proj?.storyVision || concept.storySummary || '',
            sequenceMode: proj?.sequenceMode ?? 'narrative',
            storyScale: proj?.storyScale ?? 'standard',
            genre: proj?.messageType,
            storyWorld: proj?.storyWorld,
            platform: proj?.platform,
        };

        const enrichRes = await fetch('/api/enrich-story', {
            method: 'POST',
            headers: await getAuthHeaders(),
            body: JSON.stringify({ concept, gapAnswers, projectContext, openaiKey: getProviderConfig().openaiKey, ...getLLMKeyBag(), brain: getSelectedBrain() }),
        });

        if (!enrichRes.ok) {
            const data = await enrichRes.json().catch(() => ({}));
            throw new Error(data.error || `Enrichment failed: ${enrichRes.status}`);
        }

        const enriched = await enrichRes.json();

        // Record usage for the enrich-story call
        try { const { recordUsageFromResponse } = await import('@/lib/fetchAI'); recordUsageFromResponse(enriched); } catch { /* best-effort */ }

        // Canonical write to project-store
        const enrichUpdates: Record<string, unknown> = {};
        if (enriched.scenes) enrichUpdates.scenes = enriched.scenes;
        if (enriched.beatSheet) enrichUpdates.beatSheet = enriched.beatSheet;
        if (enriched.treatment) enrichUpdates.treatment = enriched.treatment;
        if (enriched.storySummary) enrichUpdates.storySummary = enriched.storySummary;
        if (enriched.protagonist) enrichUpdates.protagonist = enriched.protagonist;
        if (enriched.enrichedVisionNotes) enrichUpdates.enrichedVisionNotes = enriched.enrichedVisionNotes;
        useProjectStore.getState().updateConcept(conceptId, enrichUpdates);

        // 5d-1: wizard-store dual-write removed — project-store is sole SSoT

        // Update the local reference for downstream steps
        Object.assign(concept, enrichUpdates);
        console.log('[Orchestrator] Enrichment complete — scenes:', enriched.scenes?.length);
    } catch (err) {
        console.error('[Orchestrator] Enrichment failed:', err);
        showToast('Story enrichment failed — check console', 'error');
        opts?.onStep?.('idle');
        return;
    }

    // ── Step 3: Screenplay ──
    opts?.onStep?.('screenplay');
    const currentSequenceMode: 'narrative' | 'freeform' = proj?.sequenceMode ?? 'narrative';
    try {
        const result = await generateScreenplay(concept, {
            language: getStoredLanguage() || 'en',
            platform: proj?.platform || 'vertical',
            sequenceMode: currentSequenceMode,
            includeVoiceover: false,
        });

        const screenplay = result.screenplay;
        const field = currentSequenceMode === 'freeform' ? 'visualScript' : 'screenplay';

        // v1.8: a fresh AI draft may only fill an EMPTY screenplay. If the writer already
        // has one, it goes to the "keep / replace" choice — it is never overwritten silently.
        const current = useProjectStore.getState().project?.concepts?.find((c) => c.id === conceptId);
        if (field === 'screenplay' && current?.screenplayDoc?.lines?.some((l) => l.text.trim())) {
            const { useScreenplayStore } = await import('@/stores/screenplay-store');
            useScreenplayStore.getState().handleWizardRegeneration(screenplay); // → 'conflict': held for the writer
            const { screenplayNotice } = await import('@/lib/screenplay-alarm');
            screenplayNotice(
                'A new AI draft was written, but your screenplay was NOT replaced.',
                'Your current screenplay is kept exactly as it is.',
            );
        } else {
            useProjectStore.getState().updateConcept(conceptId, { [field]: screenplay });
        }

        // 5d-1: wizard-store dual-write removed — project-store is sole SSoT

        // Auto-save
        const pName = proj?.name || '';
        if (pName && screenplay) autoSaveScreenplay(pName, screenplay);

        // Merge cast manifest into Bible (non-blocking)
        if (result.cast.length > 0 || result.locations.length > 0) {
            setTimeout(() => {
                try {
                    const { mergeCastManifestIntoBible } = require('@/lib/cast-manifest-merge');
                    mergeCastManifestIntoBible(result.cast, result.locations);
                } catch (err) {
                    console.warn('[Orchestrator] Cast manifest merge failed (non-blocking):', err);
                }
            }, 500);
        }

        console.log('[Orchestrator] Screenplay generated');
    } catch (err) {
        console.error('[Orchestrator] Screenplay generation failed:', err);
        if (!offerFromError(err, 'The screenplay could not be written', () => { void generateStoryFromTreatment(conceptId, opts); })) showToast('Screenplay generation failed', 'error');
        opts?.onStep?.('idle');
        return;
    }

    // ── Step 4: Bible ──
    opts?.onStep?.('bible');
    try {
        if (concept.scenes?.length) {
            const bibles = collectBiblesFromScenes(concept.scenes, concept.id);
            useBibleStore.getState().setProductionBibles(bibles);
            console.log(`[Orchestrator] Bible: ${bibles.characters.length} chars, ${bibles.locations.length} locs`);
        }
    } catch (err) {
        console.warn('[Orchestrator] Bible collection failed (non-blocking):', err);
        // Non-blocking — continue to shots
    }

    // ── Step 5: Shot Compilation (deterministic compiler) ──
    opts?.onStep?.('shots');
    try {
        await generateShotsForConcept(conceptId, { forceRebuild: true });
        console.log('[Orchestrator] Shots compiled');
    } catch (err) {
        console.warn('[Orchestrator] Shot compilation failed (non-blocking):', err);
        // Non-blocking — shots can be generated later
    }

    // ── Step 6: Complete ──
    opts?.onStep?.('idle');
    showToast('Story pipeline complete!');
    autoSaveManifest(500);
}

/**
 * Standalone beat classification — can run independently before shot generation.
 * Validates scenes, calls the LLM beat classifier, and writes classifiedBeatType
 * back into the concept's scene beats in project-store.
 *
 * Returns the normalized scenes with classifications applied (for chaining to generateShotsForConcept).
 */
export async function classifyBeatsForConcept(conceptId: number): Promise<StoryScene[] | null> {
    const proj = useProjectStore.getState().project;
    const concepts = proj?.concepts ?? [];
    const toastFn = useToastStore.getState().showToast;

    const concept = concepts.find((c) => c.id === conceptId);
    if (!concept?.scenes?.length) {
        toastFn('No scenes available — generate a story first', 'warning');
        return null;
    }

    // Validate and normalize scenes
    const { scenes: normalizedScenes, issues: validationIssues } = validateAndNormalizeScenes(concept.scenes);
    if (validationIssues.length > 0) {
        console.warn('[Scene Validation]', validationIssues.length, 'issues normalized:', validationIssues);
    }

    if (normalizedScenes.length === 0) {
        toastFn('No valid scenes to classify', 'warning');
        return null;
    }

    try {
        clientPipelineStart('beat-classifier', 'Beat Classifier', {
            sceneCount: normalizedScenes.length,
            totalBeats: normalizedScenes.reduce((s, sc) => s + (sc.beats?.length || 0), 0),
        });
        const classifications = await classifyBeats(normalizedScenes);

        if (classifications.length > 0) {
            const classMap = new Map(classifications.map(c => [c.beatId, c.beatType]));
            for (const scene of normalizedScenes) {
                for (const beat of (scene.beats || [])) {
                    const classified = classMap.get(beat.id);
                    if (classified) {
                        beat.classifiedBeatType = classified;
                    }
                }
            }
            const uniqueTypes = [...new Set(classifications.map(c => c.beatType))];
            console.log(`[Beat Classifier] Classified ${classifications.length} beats — types: ${uniqueTypes.join(', ')}`);
            clientPipelineDone('beat-classifier', 'Beat Classifier', {
                output: {
                    classifiedBeats: classifications.length,
                    uniqueTypes: uniqueTypes.length,
                    types: uniqueTypes,
                },
            });

            // Persist classified beats back to the store
            // Slice 6: canonical write to project-store
            useProjectStore.getState().updateConcept(conceptId, { scenes: normalizedScenes });
            // 5d-1: wizard-store dual-write removed — project-store is sole SSoT
        } else {
            clientPipelineDone('beat-classifier', 'Beat Classifier', {
                output: { classifiedBeats: 0, note: 'no classifications returned' },
            });
        }

        return normalizedScenes;
    } catch (classifyErr) {
        console.warn('[Beat Classifier] Failed:', classifyErr);
        toastFn('Beat classification failed', 'error');
        clientPipelineError('beat-classifier', 'Beat Classifier',
            classifyErr instanceof Error ? classifyErr.message : 'Classification failed');
        return null;
    }
}

/* ══════════════════════════════════════════════════════════════
 *  UNIFIED SHOT GENERATION — routes through buildShotListFromScreenplay
 *
 *  Core principle: the beat-extractor IS the compiler.
 *  This function is a thin bridge that:
 *    1. Reads the screenplay from the concept
 *    2. Calls the compiler
 *    3. Routes results per-scene to project-store (side effect at the edge)
 *    4. Maps to legacy Shot[] via compiledShotsToLegacy (single mapping)
 * ══════════════════════════════════════════════════════════════ */

import {
    buildShotListFromScreenplay,
    compiledShotsToLegacy,
    normalizeHeading,
} from '@/lib/beat-extractor';
import type { CompiledShot } from '@/lib/beat-extractor';
import type { Framing } from '@/lib/schema';
import { getAuthHeaders } from '@/lib/getAuthHeaders';

/** Boundary mapper: beat-extractor shotType string → parametric Framing (for project-store routing) */
function shotTypeToFraming(shotType?: string): Framing {
    switch (shotType?.toUpperCase()) {
        case 'WIDE': case 'ESTABLISHING': return 'WS';
        case 'CU': return 'CU';
        case 'MCU': return 'MCU';
        case 'MS': case '2-SHOT': case 'TRACKING': return 'MS';
        case 'ECU': return 'ECU';
        default: return 'MCU';
    }
}

/**
 * Standalone shot generation — COMPILER pipeline.
 *
 * Reads concept data from project-store, runs it through
 * buildShotListFromScreenplay (the single compiler), routes
 * results per-scene to project-store.
 */
export async function generateShotsForConcept(
    conceptId: number,
    opts?: { forceRebuild?: boolean },
): Promise<void> {
    const proj = useProjectStore.getState().project;
    const concepts = proj?.concepts ?? [];
    const { editorialSettings, setIsBreakingDownShots } = usePipelineUIStore.getState();
    const toastFn = useToastStore.getState().showToast;

    const forceRebuild = opts?.forceRebuild ?? false;

    const sequenceMode: 'narrative' | 'freeform' = proj?.sequenceMode ?? 'narrative';

    const concept = concepts.find((c) => c.id === conceptId);
    if (!concept) {
        toastFn('Concept not found', 'warning');
        return;
    }

    // ── Mode-aware screenplay selection ──
    let screenplay = '';
    if (sequenceMode === 'freeform' && concept.visualScript) {
        // A/V JSON format → convert to screenplay text for the beat-extractor
        try {
            const parsed = JSON.parse(concept.visualScript);
            if (Array.isArray(parsed) && parsed.length > 0 && 'video' in parsed[0]) {
                const { avRowsToScreenplayText } = await import('@/components/screenplay/AVScriptEditor');
                screenplay = avRowsToScreenplayText(parsed);
            } else {
                screenplay = concept.visualScript;
            }
        } catch {
            // Not JSON — use as plain text (legacy format)
            screenplay = concept.visualScript;
        }
    }
    if (!screenplay) screenplay = concept.screenplay || '';
    if (!screenplay.trim()) {
        toastFn('No screenplay found — generate a story first', 'warning');
        return;
    }

    setIsBreakingDownShots(true);

    const targetDuration = editorialSettings.targetDuration;
    const directorStyle = usePipelineUIStore.getState().preferredDirectingStyle || 'classical';

    clientPipelineStart('beat-extractor', 'Beat Extractor (Shot Grammar)', {
        directorStyle,
        targetDuration,
    });
    const t0 = performance.now();

    try {
        // ── STEP 0: Check project-store FIRST ──
        // ShotRow is the ONLY reality. If project-store already has shots
        // and we're not forcing a rebuild, use them directly.
        let shots: Shot[] = [];
        let shotSource: 'project-store' | 'compiler' = 'compiler';

        const projectState = useProjectStore.getState();
        const existingRows = projectState.project?.shotRows ?? [];

        if (existingRows.length > 0 && !forceRebuild) {
            shotSource = 'project-store';
            shots = existingRows.map((row) => shotRowToLegacyShot(row));
            console.log(`[ShotCompiler] Using ${shots.length} shots from project-store (ShotRow = source of truth)`);
        }

        // ── STEP 1: Compiler pipeline ──
        // Runs when project-store is empty OR forceRebuild is true.
        if (shots.length === 0 || forceRebuild) {
            // CONTAINER INVARIANT: no delete loop. replaceAutoShots reconciles
            // existing rows in place by provenance (action text), preserving
            // id + media. Only genuinely new/removed shots change the row set.
            if (forceRebuild && existingRows.length > 0) {
                console.log(`[ShotCompiler] Force rebuild: reconciling ${existingRows.filter(r => r.source === 'auto').length} auto-shots in place (IDs preserved)`);
            }

            // Bind shots to the editor's REAL line ids (not re-parsed text) so the
            // screenplay↔shot highlighter matches. Narrative mode only; freeform A/V
            // has no editor document, so it falls back to text parsing inside the compiler.
            // v1.8: the record's typed lines first (works with the editor closed), then the
            // open editor, and only for pre-v1.8 / A/V text does the compiler parse.
            const recordLines = sequenceMode !== 'freeform' ? screenplayLinesOf(concept) : null;
            const realDoc = sequenceMode !== 'freeform' && !recordLines
                ? (await import('@/stores/screenplay-store')).useScreenplayStore.getState().document
                : null;
            const realLines = recordLines && recordLines.some(l => l.text.trim())
                ? recordLines
                : realDoc && realDoc.lines.some(l => l.text.trim())
                    ? realDoc.lines
                    : undefined;

            // ONE SHOT-BUILDING PATH (script shelf R4, 2026-11-16): the script's real lines → the SAME action the
            // import and the shot list run (materialize-scenes: update by id, same heading twice = two scenes, spans +
            // location on every shot). Before this, this door wrote its own set per heading (a tester run: 13 → 49).
            if (realLines) {
                const { materializeScenesFromScreenplay } = await import('@/lib/materialize-scenes');
                materializeScenesFromScreenplay(realLines, { directingStyleId: directorStyle });
                const after = useProjectStore.getState().project;
                const sceneIds = new Set((after?.scenes ?? []).filter((sc) => !sc.loose).map((sc) => sc.id));
                const rows = (after?.shotRows ?? []).filter((r) => sceneIds.has(r.sceneId));
                if (rows.length === 0) {
                    toastFn('Could not parse any shots from the screenplay', 'warning');
                    setIsBreakingDownShots(false);
                    return;
                }
                shots = rows.map((row) => shotRowToLegacyShot(row));
                shotSource = 'compiler';
            } else {
                const result = buildShotListFromScreenplay({
                    screenplayText: screenplay,
                    directorStyle,
                    lines: realLines,
                });

                if (!result || result.shots.length === 0) {
                    toastFn('Could not parse any shots from the screenplay', 'warning');
                    setIsBreakingDownShots(false);
                    return;
                }

                // ── Route results per-scene to project-store ──
                const { replaceAutoShots, suggestShots, addScene } = useProjectStore.getState();
                const projectScenes = useProjectStore.getState().project?.scenes ?? [];

                // Group compiled shots by scene heading
                const shotsByScene = new Map<string, CompiledShot[]>();
                for (const compiled of result.shots) {
                    const key = normalizeHeading(compiled.sceneHeading);
                    if (!shotsByScene.has(key)) shotsByScene.set(key, []);
                    shotsByScene.get(key)!.push(compiled);
                }

                // Ensure each scene exists in project-store, then write its shots
                const avgDuration = targetDuration / result.shots.length;

                // STEP 1b: one placement rule for every script re-read (lib/coverage/reconnect.ts). Same heading → that
                // scene; an edited heading in the same place → the same scene id (renamed), so its shots never stay
                // behind on an old copy; otherwise a new scene. Never the first loose `.find` by heading.
                const groupHeadings = [...shotsByScene.entries()].map(([k, cs]) => cs[0]?.sceneHeading || k);
                const placedIds = assignHeadings(
                    projectScenes, useProjectStore.getState().project?.shotRows ?? [], groupHeadings,
                );
                let groupIdx = -1;
                for (const [headingKey, compiledShots] of shotsByScene) {
                    groupIdx++;
                    let sceneId: string;
                    const existingScene = projectScenes.find((s) => s.id === placedIds[groupIdx]);
                    if (existingScene) {
                        sceneId = existingScene.id;
                        const heading = groupHeadings[groupIdx];
                        if (normalizeHeading(existingScene.heading) !== normalizeHeading(heading)) {
                            useProjectStore.getState().updateScene(sceneId, { heading });
                        }
                    } else {
                        const heading = compiledShots[0]?.sceneHeading || headingKey;
                        const scene = addScene(heading);
                        sceneId = scene.id;
                    }

                    const shotData = compiledShots.flatMap(cs => cs.cluster.shots.map(s => ({
                        action: s.action,
                        shotFraming: s.shotFraming || shotTypeToFraming(s.shotType),
                        characterIds: [] as string[],
                        sourceLineIds: s.sourceLineIds,
                        beatType: s.beatType,
                        dramaticQuestion: s.dramaticQuestion,
                        beatLabel: s.beatLabel,
                        emotion: s.emotion,
                        movement: s.shotMovement || s.movement,
                        cameraAngle: s.cameraAngle,
                        shotComposition: s.shotComposition,
                        viewType: s.viewType,
                        setupId: s.setupId,
                        setupType: s.setupType,
                        setupSide: s.setupSide,
                        beatId: cs.cluster.beatId,
                    })));

                    // replaceAutoShots reconciles by provenance (action text match).
                    // suggestShots only for genuinely new scenes (no rows to reconcile).
                    const hasExisting = useProjectStore.getState().project?.shotRows
                        .some(sr => sr.sceneId === sceneId && sr.source === 'auto') ?? false;
                    if (hasExisting) {
                        replaceAutoShots(sceneId, shotData);
                    } else {
                        suggestShots(sceneId, shotData);
                    }
                }

                // Map to legacy Shot[] via single mapping function
                shots = compiledShotsToLegacy(result.shots, { conceptId, avgDuration });
                shotSource = 'compiler';

                console.log(`[ShotCompiler] Wrote ${shots.length} shots across ${shotsByScene.size} scenes to project-store`);
            }
        }

        // ── Scene Library (non-blocking) ──
        const scenes: StoryScene[] = concept.scenes || [];
        const scenesToProcess = scenes.length > 0
            ? scenes
            : validateAndNormalizeScenes([{
                id: `scene-${conceptId}`,
                location: '',
                timeOfDay: '',
                characters: [],
                summary: screenplay.slice(0, 200),
                dramaticPurpose: '',
                emotionalTone: '',
                props: [],
                beatRefs: [],
                beats: [],
            }]).scenes;

        if (scenesToProcess.length >= 1) {
            const projectName = useProjectStore.getState().project?.name || 'untitled';
            clientPipelineStart('scene-library', 'Scene Library', { sceneCount: scenesToProcess.length });
            (async () => {
                const libT0 = performance.now();
                try {
                    const beatSheet = concept?.beatSheet || [];
                    const fingerprints = scenesToProcess.map((scene) => {
                        const linkedBeat = beatSheet.find(b => scene.beatRefs?.includes(b.id));
                        return buildFingerprint(scene, linkedBeat ? {
                            want: linkedBeat.want ?? '',
                            action: linkedBeat.action ?? '',
                            outcome: linkedBeat.outcome ?? '',
                            type: linkedBeat.type ?? '',
                        } : undefined);
                    });
                    const embeddings = await embedScenesBatch(fingerprints);
                    const libraryScenes: LibraryScene[] = scenesToProcess.map((scene, i) => ({
                        id: `${projectName}-${scene.id || `scene-${i}`}`,
                        showId: projectName,
                        sceneId: scene.id || `scene-${i}`,
                        fingerprint: fingerprints[i],
                        beatType: scene.beats?.[0]?.classifiedBeatType || 'unknown',
                        dramaticPurpose: scene.dramaticPurpose || '',
                        emotionalTone: scene.emotionalTone || '',
                        summary: scene.summary || '',
                        want: '',
                        action: scene.beats?.[0]?.action || '',
                        outcome: '',
                        embedding: embeddings?.[i] || null,
                        confidence: 0.8,
                        userVerified: false,
                        projectName,
                        createdAt: new Date().toISOString(),
                    }));
                    await saveScenesToLibrary(libraryScenes);
                    clientPipelineDone('scene-library', 'Scene Library', {
                        output: { savedScenes: libraryScenes.length },
                        durationMs: Math.round(performance.now() - libT0),
                    });
                } catch (libErr) {
                    clientPipelineError('scene-library', 'Scene Library',
                        libErr instanceof Error ? libErr.message : 'Library save failed');
                }
            })();
        }

        // ── Persist shots ──
        // Canonical: shots already live on project.shotRows[] via suggestShots() above.
        // concept.shots is NOT persisted to project-store — it's a generation-time
        // snapshot that would diverge from shotRows[] after any user edit.
        // 5d-1: wizard-store dual-write removed — shots live on project.shotRows[] (sole SSoT)
        if (shots.length > 0) {

            const totalDuration = shots.reduce((sum, s) => sum + s.durationSeconds, 0);
            clientPipelineDone('beat-extractor', 'Beat Extractor (Shot Grammar)', {
                output: {
                    shotCount: shots.length,
                    totalDuration: totalDuration.toFixed(1),
                    directorStyle,
                    source: shotSource,
                },
                durationMs: Math.round(performance.now() - t0),
            });
            console.log(`[ShotCompiler] ${shots.length} shots via ${shotSource} (style: ${directorStyle})`);
            toastFn(`${shots.length} shots generated`);

            autoSaveManifest(500);
        }
    } catch (err) {
        console.error('[ShotCompiler] Failed:', err);
        clientPipelineError('beat-extractor', 'Beat Extractor (Shot Grammar)',
            err instanceof Error ? err.message : 'Shot generation failed');
        toastFn('Shot breakdown failed — check console', 'error');
    } finally {
        setIsBreakingDownShots(false);
    }
}

/**
 * Convenience wrapper: generate shots directly from the screenplay.
 * Always forces a rebuild so screenplay edits propagate.
 */
export async function generateShotList(conceptId: number): Promise<void> {
    await generateShotsForConcept(conceptId, { forceRebuild: true });
}

