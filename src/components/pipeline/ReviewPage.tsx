'use client';

import { useState, useEffect, useMemo, useCallback, useRef, Suspense, lazy } from 'react';
import dynamic from 'next/dynamic';
import { usePathname, useSearchParams } from 'next/navigation';
import { useI18n } from '@/lib/i18n';

import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useNavigation } from '@/hooks/use-navigation';
import { useConceptPipeline } from '@/hooks/use-concept-pipeline';
import { useImportActions } from '@/hooks/use-import-actions';
import type { GeneratedConcept } from '@/lib/types';
import type { ShotImageState } from '@/lib/imageTypes';
import { platformToAspectRatio } from '@/lib/imageTypes';
import { generateShotList } from '@/hooks/use-concept-pipeline';
import type { VisionReport } from '@/hooks/use-concept-pipeline';
import type { GapAnswer } from '@/lib/agents/enrich-story';

import StoryDevelopment from '@/components/StoryDevelopment';
const BibleStudio = lazy(() => import('@/components/bible/BibleStudio'));
const VisualPromptBuilder = lazy(() => import('@/components/VisualPromptBuilder'));
const MuybridgeCanvasBridge = dynamic(() => import('@/components/vpb/ltx/MuybridgeCanvasBridge'), { ssr: false });
// Story Town: the Muybridge room now lives inside the LTX editor shell (canvas on top,
// timeline pinned below). Client-only — LtxEditorMount installs the electron shim on import.
const LtxEditorMount = dynamic(() => import('@/components/vpb/ltx/LtxEditorMount'), { ssr: false });

import ErrorBoundary from '@/components/ErrorBoundary';
import { PageReadySignal, pageSwitchFailed, useFirstScreenReady } from '@/components/ui/page-loader';
import { useProjectBridge } from '@/hooks/use-project-bridge';
import { useShotPictureStates } from '@/hooks/use-shot-picture-states';
import { useToastStore } from '@/stores/toast-store';

import { useProjectStore } from '@/stores/project-store';
import { ensureStoryConcept, hasWorkWithoutStory, dropBlankBibleCard } from '@/lib/ensure-story-concept';
import { isStoryCard } from '@/lib/assistant-director/ad-bible-tools';
import ShotListPanel from '@/components/ShotListPanel';
import { parseScreenplayTextToLines } from '@/lib/screenplay-model';
import { screenplayLinesOf } from '@/lib/screenplay-record';
import { extractEntities } from '@/lib/entity-extractor';
import type { SceneNode } from '@/lib/entity-extractor';
import VisionCheckModal from '@/components/VisionCheckModal';
import { storyBibleConcept } from '@/lib/ensure-story-concept';


/**
 * Full-width Review phase — concept selection + tabbed story/VPB content.
 * Zoom is applied centrally at the pipeline layout level (A11).
 */
export default function ReviewPage() {
    useI18n();
    useConceptPipeline();
    const nav = useNavigation();
    // project-store is the SSoT for concept data
    const activeConcept = useProjectStore(s => s.selectedConcept());
    // Canonical reads from project-store
    const projPlatform = useProjectStore(s => s.project?.platform) || 'vertical';
    const projVisualTone = useProjectStore(s => s.project?.visualTone);
    const projTimeOfDay = useProjectStore(s => s.project?.timeOfDay);
    const projStoryVision = useProjectStore(s => s.project?.storyVision) || '';
    const projStoryWorld = useProjectStore(s => s.project?.storyWorld) || '';
    const projStoryScale = useProjectStore(s => s.project?.storyScale) || 'standard';
    const projSequenceMode = useProjectStore(s => s.project?.sequenceMode) || 'narrative';
    const projMessageType = useProjectStore(s => s.project?.messageType) || '';
    useProjectStore(s => s.project?.projectMode); // kept subscribed: re-renders on change (value itself unused)
    // Canonical reads from pipeline-ui-store
    const shotsNeedRebuild = usePipelineUIStore((s) => s.shotsNeedRebuild);
    const setShotsNeedRebuild = usePipelineUIStore((s) => s.setShotsNeedRebuild);
    // M3.2s: removed dead `usePipelineUIStore()` (no selector) — subscribed to entire store, never used, caused re-render storm
    usePipelineUIStore(s => s.isDark); // kept subscribed: re-renders on change (value itself unused)
    const municipalityProfile = usePipelineUIStore(s => s.municipalityProfile);
    const storySection = usePipelineUIStore(s => s.storySection);
    const setStorySection = usePipelineUIStore(s => s.setStorySection);
    // Concept data from project-store
    useProjectStore(s => s.project?.concepts); // kept subscribed: re-renders on change (value itself unused)
    useProjectStore(s => s.project?.validationResults); // kept subscribed: re-renders on change (value itself unused)
    useProjectStore(s => s.project?.selectedConceptId); // kept subscribed: re-renders on change (value itself unused)
    usePipelineUIStore(s => s.isGenerating); // kept subscribed: re-renders on change (value itself unused)
    usePipelineUIStore(s => s.generationError); // kept subscribed: re-renders on change (value itself unused)

    // ── Storyboard view mode: 'cards' (VPB grid) or 'list' (ShotListPanel) ──
    const [storyboardViewMode, setStoryboardViewMode] = useState<'cards' | 'list'>('cards');
    // Cards/List switch — ONE element, placed in the Storyboard header row (Cards) or alone (List).
    const storyboardViewToggle = (
        <div className="storyboard-view-toggle">
            <button
                className={`storyboard-view-btn ${storyboardViewMode === 'cards' ? 'active' : ''}`}
                onClick={() => setStoryboardViewMode('cards')}
                title="Cards view (Visual Storyboard)"
            >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" />
                    <rect x="3" y="14" width="7" height="7" /><rect x="14" y="14" width="7" height="7" />
                </svg>
                Cards
            </button>
            <button
                className={`storyboard-view-btn ${storyboardViewMode === 'list' ? 'active' : ''}`}
                onClick={() => setStoryboardViewMode('list')}
                title="List view (Shot List)"
            >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="8" y1="6" x2="21" y2="6" /><line x1="8" y1="12" x2="21" y2="12" />
                    <line x1="8" y1="18" x2="21" y2="18" /><line x1="3" y1="6" x2="3.01" y2="6" />
                    <line x1="3" y1="12" x2="3.01" y2="12" /><line x1="3" y1="18" x2="3.01" y2="18" />
                </svg>
                List
            </button>
        </div>
    );

    // Sub-step within review (post-merge): 0=concepts+story, 1=shot-list, 2=bible, 3=storyboard, 4=muybridge
    // Derive from URL pathname (canonical)
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const reviewStep = useMemo(() => {
        // Route-based derivation (canonical)
        if (pathname === '/bible') return 2;         // bible (Slide 3, index 2)
        if (pathname === '/muybridge') return 4;     // muybridge (Slide 5, index 4)
        if (pathname === '/storyboard') {
            const tab = searchParams.get('tab');
            // #63 Safe Fold: ?tab=shots now routes to Storyboard slide (3) in list view
            if (tab === 'shots') return 3;
            return 3;                                // storyboard (Slide 4, index 3)
        }
        // /develop sub-tabs — derive from query param (canonical)
        if (pathname === '/develop') {
            const tab = searchParams.get('tab');
            // Phase 2.1 Fix 5: 'concepts' merged into 'story' — both resolve to step 0
            if (tab === 'concepts' || tab === 'story') return 0;
            return 0; // default to story when no tab specified
        }
        // Legacy fallback — default to step 0 if no route matches
        return 0;
    }, [pathname, searchParams]);

    // ── Screenplay auto-trigger ──
    const pendingScreenplayText = usePipelineUIStore((s) => s.pendingScreenplayText);
    const setPendingScreenplayText = usePipelineUIStore((s) => s.setPendingScreenplayText);
    const preferredDirectingStyle = usePipelineUIStore((s) => s.preferredDirectingStyle);
    const {
        phase: autoImportPhase,
        importScreenplay: autoImportScreenplay,
        reset: autoResetImport,
    } = useImportActions();

    // Repair: a project with Bible cards / shots but no story (made by the AD's quick piece
    // before 2026-10-15) showed "Create your story first" while its characters existed.
    // Give it its story so the Bible opens. Never guesses when several stories exist.
    const hasProject = useProjectStore(s => !!s.project);
    useEffect(() => {
        if (hasProject && !activeConcept && hasWorkWithoutStory()) ensureStoryConcept();
        // AD quick pieces (storyboard-only scenes) also lose the blank "Untitled Scene" card.
        if (hasProject && useProjectStore.getState().project?.scenes?.some((s) => s.storyboardOnly)) dropBlankBibleCard(isStoryCard);
    }, [hasProject, activeConcept]);

    // #63 Safe Fold: ?tab=shots auto-sets list view on mount
    useEffect(() => {
        if (searchParams.get('tab') === 'shots') {
            setStoryboardViewMode('list');
        }
    }, [searchParams]);

    // Fire once when user lands on Storyboard (reviewStep 3) with pending screenplay
    const studioReturnChecked = useRef(false);
    useEffect(() => {
        if (reviewStep !== 3) return;
        if (studioReturnChecked.current) return;
        if (!pendingScreenplayText.trim()) return;
        if (autoImportPhase !== 'idle') return;

        // The ONE importer (importScreenplayFile) — the shot list's own directing style makes the shots.
        autoImportScreenplay(pendingScreenplayText);
    }, [reviewStep]); // eslint-disable-line react-hooks/exhaustive-deps

    // When the import has landed, clear the pending text
    useEffect(() => {
        if (autoImportPhase === 'complete') {
            autoResetImport();
            setPendingScreenplayText('');
        }
    }, [autoImportPhase]); // eslint-disable-line react-hooks/exhaustive-deps

    const isAutoImporting = autoImportPhase === 'parsing';

    // ── Stable, memoized data for the wizard's ShotListPanel ──
    // Uses the EXACT SAME extractEntities() function as the Writer's Room.
    // Writer's Room: extractEntities(slateDocument.lines) → sceneGraph
    // Wizard:        extractEntities(parseScreenplayTextToLines(text)) → sceneGraph
    // Same function, same output, zero divergence.
    const wizardScreenplayLines = useMemo(() => {
        if (!activeConcept) return undefined;
        // v1.8: the screenplay record's real lines — never a re-guess of its text.
        const recordLines = screenplayLinesOf(activeConcept);
        if (recordLines && recordLines.length) return recordLines;
        const rawText = activeConcept.visualScript || activeConcept.screenplay || '';
        return rawText ? parseScreenplayTextToLines(rawText) : undefined;
    }, [activeConcept?.visualScript, activeConcept?.screenplay, activeConcept?.screenplayDoc]);

    const wizardSceneGraph = useMemo(() => {
        if (!wizardScreenplayLines || wizardScreenplayLines.length === 0) return [];
        const extracted = extractEntities(wizardScreenplayLines);
        return extracted.sceneGraph;
    }, [wizardScreenplayLines]);

    // Shot pictures — ONE source, chosen by step (no double writes):
    //   Storyboard (step 3): the live Storyboard's onStateSync (fresh generations show at once).
    //   Muybridge (step 4): useShotPictureStates() reads project.shotRows + the media URL cache directly,
    //   so the Storyboard is no longer mounted (hidden) just to feed Muybridge its pictures.
    const [liveVpbShotStates, setLiveVpbShotStates] = useState<ShotImageState[]>([]);
    // Stable callback — prevents infinite loop (onStateSync is a useEffect dep in use-vpb-generation)
    const handleVpbStateSync = useCallback((data: { shotStates: unknown[]; videoStates: unknown[] }) => {
        setLiveVpbShotStates(data.shotStates as ShotImageState[]);
    }, []);

    // (Auto-restore vpbShotStates deleted — hydration handled by use-vpb-generation.ts)
    // ── Phase 4A: project-store gate for Storyboard rendering ──
    // project-store gate for Storyboard rendering
    // Other slides (Story, Shot List, Bible) keep their `selectedConcept` gates
    // until their respective sub-phases (4B, 4C) migrate their data sources.
    const projectScenes = useProjectStore(s => s.project?.scenes);
    const hasProjectData = (projectScenes?.length ?? 0) > 0;
    const projectName = useProjectStore(s => s.project?.name);
    const projectShotCount = useProjectStore(s => s.project?.shotRows.length);
    const projectId = useProjectStore(s => s.project?.id);

    // Muybridge's picture source (see "Shot pictures" above). Only active on step 4: passing no project id
    // elsewhere keeps it idle, and entering Muybridge re-reads the latest pictures from the project.
    const { shotStates: storedShotStates } = useShotPictureStates(reviewStep === 4 ? projectId : undefined);
    const vpbShotStates = reviewStep === 4 ? storedShotStates : liveVpbShotStates;

    // ── Page-switch loader (t_bc409ffd): "ready" = the first screen of pictures is drawn ──
    // Storyboard and Muybridge say ready themselves (the layout's route signal no longer does for them):
    // the shot pictures are hydrated (when the project has any) AND the first ~8 pictures in view inside
    // the page have loaded (Muybridge: and its graph cards are placed). See useFirstScreenReady.
    const projectHasPictures = useProjectStore(s =>
        (s.project?.shotRows ?? []).some(r => !!(r.media?.imageRef || r.media?.imageVersions?.length)));
    const storyboardPaneRef = useRef<HTMLDivElement>(null);
    const muybridgePaneRef = useRef<HTMLDivElement>(null);
    const storyboardDataReady = reviewStep === 3 && (
        !hasProjectData || storyboardViewMode === 'list' || !projectHasPictures ||
        liveVpbShotStates.some(s => !!s.image));
    const muybridgeDataReady = reviewStep === 4 && (!projectHasPictures || storedShotStates.some(s => !!s.image));
    const storyboardFirstScreen = useFirstScreenReady(storyboardPaneRef, storyboardDataReady);
    const muybridgeFirstScreen = useFirstScreenReady(
        muybridgePaneRef, muybridgeDataReady, (projectShotCount ?? 0) > 0 ? '.react-flow__node' : undefined);

    // ── Phase 4B: derive sceneGraph from project-store scenes ──
    // For structured-ingest projects that bypass the wizard screenplay.
    // ShotListPanel uses sceneGraph only for scene boundaries/headings;
    // actual shot data comes from project.shotRows via shotsForScene().
    const projectSceneGraph = useMemo((): SceneNode[] => {
        if (wizardSceneGraph.length > 0) return []; // wizard has data, skip
        if (!projectScenes?.length) return [];
        return projectScenes.map((scene, i) => ({
            index: i,
            heading: scene.heading,
            location: scene.heading,
            characters: [],
            actions: [],
        }));
    }, [projectScenes, wizardSceneGraph.length]);
    // ── [DELETED] ReviewPage-level hydration effect ──
    // Removed: this was a duplicate of the hydration in use-vpb-generation.ts
    // and created a second bidirectional sync path:
    //   projectShotRows changes → effect re-runs → setVpbShotStates(new array)
    //   → vpbShotStates flows to VPB via bridge → re-renders → store writes → ∞
    // Hydration is now handled solely by use-vpb-generation.ts (Phase 1 + Phase 2).
    // Compute cssAspect from platform — same logic as use-vpb-generation
    const cssAspect = platformToAspectRatio(projPlatform || '16:9').replace(':', '/');

    // ── Project Bridge: syncs legacy state ↔ project-store ──
    const { approvedShots, playableShots, allApproved, handleShotListChange, projectDerivedShots } = useProjectBridge({
        concept: activeConcept ?? null,
        vpbShotStates,
    });
    // M3.2s: removed ORDER-SNAPSHOT diagnostic (subscribed to shotRows array = new ref each store update → re-render storm)

    // ── Concept update handler — canonical write to project-store ──
    const updateShotRow = useProjectStore((s) => s.updateShotRow);
    // M3.2s: use getState() inside callback instead of subscribing to entire project (was a re-render source)

    const handleConceptUpdateWithSync = useCallback((updated: GeneratedConcept) => {
        // Canonical write to project-store
        useProjectStore.getState().updateConcept(updated.id, updated);

        // Sync changed shot fields to project-store
        const projectForSync = useProjectStore.getState().project;
        if (!projectForSync || !updated.shots) return;
        for (let i = 0; i < updated.shots.length; i++) {
            const shot = updated.shots[i];
            const shotId = shot.shotId || `legacy-${i}`;
            const existing = projectForSync.shotRows.find((sr) => sr.id === shotId);
            if (!existing) continue;

            const updates: Record<string, unknown> = {};
            if (shot.action && shot.action !== existing.action) updates.action = shot.action;
            if (shot.scriptText !== undefined && shot.scriptText !== existing.scriptText) updates.scriptText = shot.scriptText;
            if (shot.subjectDescription !== undefined && shot.subjectDescription !== existing.subjectDescription) updates.subjectDescription = shot.subjectDescription;
            if (shot.setting !== undefined && shot.setting !== existing.setting) updates.setting = shot.setting;
            if (shot.emotion !== undefined && shot.emotion !== existing.emotion) updates.emotion = shot.emotion;
            if (shot.voiceover !== undefined && shot.voiceover !== existing.voiceover) updates.voiceover = shot.voiceover;
            if (shot.beatLabel !== undefined && shot.beatLabel !== existing.beatLabel) updates.beatLabel = shot.beatLabel;
            if (shot.visualPrompt !== undefined && shot.visualPrompt !== existing.prompt) updates.prompt = shot.visualPrompt;
            if (shot.durationSeconds !== undefined && shot.durationSeconds !== existing.durationSeconds) updates.durationSeconds = shot.durationSeconds;

            if (Object.keys(updates).length > 0) {
                updateShotRow(shotId, updates);
            }
        }
    }, [updateShotRow]);


    // Vision Check gatekeeper modal
    const [visionModalOpen, setVisionModalOpen] = useState(false);
    const [, setPendingConceptId] = useState<number | null>(null);

    // Phase 2.1 Fix 2: Orchestrator pipeline vision report — lifted from StoryDevelopment
    const [orchVisionReport, setOrchVisionReport] = useState<VisionReport | null>(null);
    const orchVisionResolveRef = useRef<((answers: GapAnswer[]) => void) | null>(null);

    /** Callback passed to StoryDevelopment — receives the vision report and resolve fn from the pipeline orchestrator */
    const handleOrchVisionReport = useCallback((report: VisionReport, resolve: (answers: GapAnswer[]) => void) => {
        setOrchVisionReport(report);
        orchVisionResolveRef.current = resolve;
    }, []);

    // Show Vision Check modal when user selects a concept

    const handleVisionContinue = async (answers?: Record<string, string>, enrichedConcept?: Record<string, unknown>) => {
        setVisionModalOpen(false);

        // If the enrichment agent returned an improved concept, apply it
        if (enrichedConcept && activeConcept) {
            const conceptUpdate = {
                script: (enrichedConcept.script as string) || undefined,
                storySummary: (enrichedConcept.storySummary as string) || undefined,
                treatment: (enrichedConcept.treatment as string) || undefined,
                enrichedVisionNotes: (enrichedConcept.enrichedVisionNotes as string) || undefined,
                shots: (enrichedConcept.shots as any[]) || undefined,
                scenes: (enrichedConcept.scenes as any[]) || undefined,
                beatSheet: (enrichedConcept.beatSheet as any[]) || undefined,
            };
            // Canonical write to project-store
            useProjectStore.getState().updateConcept(activeConcept.id, conceptUpdate);
            useToastStore.getState().showToast('Story enriched with your vision answers!', 'success');

            // Phase 2: Auto-populate Writer's Room treatment from enriched concept.treatment
            const updatedConcept = enrichedConcept as Record<string, unknown>;
            const treatmentText = (updatedConcept.enrichedVisionNotes as string) || (updatedConcept.treatment as string);
            if (treatmentText && activeConcept) {
                try {
                    const { useStoryStore } = await import('@/stores/story-store');
                    const storyStore = useStoryStore.getState();
                    storyStore.loadForConcept(activeConcept.id);
                    // Only populate if treatment sections are empty (don't overwrite user edits)
                    const currentDoc = useStoryStore.getState().document;
                    if (currentDoc && currentDoc.treatment.length === 0) {
                        // Split treatment into paragraphs → one section each
                        const paragraphs = treatmentText.split(/\n\n+/).map(p => p.trim()).filter(Boolean);
                        for (const para of paragraphs) {
                            storyStore.addTreatmentSection(para);
                        }
                        console.log(`[ReviewPage] Auto-populated ${paragraphs.length} treatment sections from Vision Check`);
                    }
                } catch (e) {
                    console.warn('[ReviewPage] Failed to auto-populate treatment:', e);
                }
            }
        }

        // Also append answers to storyVision as context for future calls
        if (answers) {
            const answerText = Object.values(answers).filter(a => a.trim()).join('\n');
            if (answerText) {
                const currentVision = projStoryVision;
                const updatedVision = currentVision + '\n\n--- Vision Check Answers ---\n' + answerText;
                // Canonical write: project-store only
                useProjectStore.getState().updateProjectMeta({ storyVision: updatedVision });
            }
        }

        setPendingConceptId(null);
        // Navigate to Story tab
        nav.navigateToStep(3);
    };

    return (
        <div className="review-page">

            {/* Carousel viewport — zoom applied centrally at layout level (A11) */}
            <div className="generate-carousel-viewport">
                {/* AD-UNIFY #6: daily-master photographer background removed (unused). */}

                {/* Carousel track with slide animation */}
                <div
                    className="generate-carousel-track"
                    style={{ transform: `translateX(-${reviewStep * 100}%)` }}
                >
                    {/* Speed card (t_9e393d67): ONLY the page you're on is drawn; the other slides stay as empty
                        boxes of the same size so the track keeps its layout. (All five used to be mounted at once:
                        6,528 DOM nodes on /muybridge, and the hidden Bible + Shot List re-rendered on every store
                        write.) Muybridge is only Muybridge: its pictures come from useShotPictureStates (the
                        project), not from a hidden Storyboard; see MAP.md Traps. */}
                    {/* Slide 1: Story Development (primary surface — Phase 2.1) */}
                    <div className="generate-slide">
                        <div className="generate-slide-inner">
                            {reviewStep === 0 && activeConcept && (
                                <StoryDevelopment
                                    concept={activeConcept}
                                    activeSection={storySection}
                                    onSectionChange={setStorySection}
                                    isGeneratingScreenplay={usePipelineUIStore.getState().isGeneratingScreenplay}
                                    isBreakingDownShots={usePipelineUIStore.getState().isBreakingDownShots}
                                    onRebuild={async () => {
                                        if (!activeConcept?.scenes?.length) {
                                            useToastStore.getState().showToast('No scenes available — analyze screenplay or generate a story first', 'warning');
                                            return;
                                        }
                                        try {
                                            await generateShotList(activeConcept.id);
                                            const updated = useProjectStore.getState().selectedConcept();
                                            useToastStore.getState().showToast(
                                                `Rebuilt ${updated?.shots?.length || 0} shots from ${activeConcept.scenes.length} scenes`,
                                                'success'
                                            );
                                            setShotsNeedRebuild(false);
                                        } catch (err) {
                                            console.error('[ReviewPage] Rebuild failed:', err);
                                            useToastStore.getState().showToast('Rebuild failed — try again', 'error');
                                        }
                                    }}
                                    onConceptUpdate={(updated: GeneratedConcept) => {
                                        if (activeConcept && (
                                            updated.screenplay !== activeConcept.screenplay ||
                                            updated.script !== activeConcept.script
                                        )) {
                                            setShotsNeedRebuild(true);
                                        }
                                        handleConceptUpdateWithSync(updated);
                                    }}
                                    onVisionReport={handleOrchVisionReport}
                                />
                            )}
                        </div>
                    </div>

                    {/* Slide 2: Shot List (index 1). No route lands here any more (?tab=shots opens the Storyboard's
                        list view), so it is never drawn. It used to be mounted hidden on every page, and on /bible
                        (isActive={reviewStep === 2}) it even ran the shot pipeline. */}
                    <div className="generate-slide generate-slide--canvas">
                        {(reviewStep as number) === 1 && (
                        <div style={{ width: '100%', height: '100%', padding: 0, display: 'flex', justifyContent: 'center', overflow: 'auto' }}>
                            {hasProjectData && wizardSceneGraph.length === 0 && projectSceneGraph.length === 0 && !projectShotCount && (
                                <div className="step-content">
                                    <div className="step-header">
                                        <div className="step-icon">
                                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                                                <circle cx="12" cy="13" r="4" />
                                            </svg>
                                        </div>
                                        <div>
                                            <h2 className="step-title">Shot List</h2>
                                            <p className="step-description">No shots yet &mdash; generate from your screenplay in the Writer&apos;s Room</p>
                                        </div>
                                    </div>
                                    <div style={{ textAlign: 'center', padding: '40px 20px', opacity: 0.4 }}>
                                        <p style={{ fontSize: '0.85rem', margin: '0 0 12px' }}>
                                            Open the Writer&apos;s Room to analyze your screenplay and generate a shot list.
                                        </p>
                                    </div>
                                </div>
                            )}
                            {hasProjectData && (wizardSceneGraph.length > 0 || projectSceneGraph.length > 0 || (projectShotCount ?? 0) > 0) && (
                                <Suspense fallback={<div style={{ padding: 40, textAlign: 'center', opacity: 0.5 }}>Loading Shot List…</div>}>
                                    <ErrorBoundary section="Shot List">
                                        <div className="spe-navigator-shotlist-embed" style={{ width: '100%', height: '100%' }}>
                                            <ShotListPanel
                                                sceneGraph={wizardSceneGraph.length > 0 ? wizardSceneGraph : projectSceneGraph}
                                                screenplayLines={wizardSceneGraph.length > 0 ? wizardScreenplayLines : undefined}
                                                isOpen={true}
                                                onToggle={() => {}}
                                                embedded={true}
                                                isActive={(reviewStep as number) === 1}
                                                directingStyleId={preferredDirectingStyle}
                                            />
                                        </div>
                                    </ErrorBoundary>
                                </Suspense>
                            )}
                        </div>
                        )}
                    </div>

                    {/* Slide 3: Story Bible Studio */}
                    <div className="generate-slide generate-slide--canvas">
                        {reviewStep === 2 && (
                        <div style={{ width: '100%', height: '100%', padding: 0 }}>
                            {/* One Story Bible: the page always opens — no "Create your story first" lock (script-first projects) */}
                            <Suspense fallback={<div style={{ padding: 40, textAlign: 'center', opacity: 0.5 }}>Loading Bible Studio…</div>}>
                                <ErrorBoundary section="Bible Studio">
                                <BibleStudio
                                    concept={storyBibleConcept(activeConcept, projectName)}
                                    onToast={(msg, type) => useToastStore.getState().showToast(msg, type)}
                                />
                                </ErrorBoundary>
                            </Suspense>
                        </div>
                        )}
                    </div>

                    {/* Slide 4: Storyboard (index 3) — with Cards/List toggle. Mounted only on step 3. */}
                    <div className="generate-slide generate-slide--canvas">
                        {reviewStep === 3 && (
                        <div ref={storyboardPaneRef} style={{ width: '100%', height: '100%', padding: 0, display: 'flex', flexDirection: 'column', overflow: 'auto' }}>
                            {storyboardFirstScreen && <PageReadySignal pageKey="/storyboard" />}
                            {/* ── Cards / List view toggle ──
                                2026-10-17 (Alejandro: "that could be just one line"): in Cards view the
                                toggle rides at the left of the Storyboard header row (VpbHeader viewSwitch);
                                only the List view, which has no header, shows it on its own.
                                Job 23 (t_aa49eba5): that header is no longer rendered, so in Cards view
                                no switch shows (Model + Film moved into each scene banner). */}
                            {storyboardViewMode === 'list' && storyboardViewToggle}

                            {/* Campaign video tabs removed in v0.2 */}
                            {/* ── Director Brain auto-import banner ── */}
                            {isAutoImporting && (
                                <div className="directors-brain-banner">
                                    <div className="dbb-icon">🎬</div>
                                    <div className="dbb-content">
                                        <span className="dbb-title">Bringing in your screenplay</span>
                                        <span className="dbb-stage">Reading scenes and making the shot list...</span>
                                        <div className="dbb-progress-track">
                                            <div className="dbb-progress-fill indeterminate" />
                                        </div>
                                    </div>
                                </div>
                            )}
                            {hasProjectData && (
                                <>
                                    {/* ── Rebuild storyboard banner — only when script changed ── */}
                                    {!isAutoImporting && shotsNeedRebuild && (
                                        <div className="directors-brain-banner stale-shots-banner">
                                            <div className="dbb-icon">📝</div>
                                            <div className="dbb-content">
                                                <span className="dbb-title">
                                                    Script has changed since last storyboard build
                                                </span>
                                                <span className="dbb-stage">
                                                    Rebuild the storyboard to reflect your latest edits.
                                                </span>
                                            </div>
                                            <button
                                                className="btn btn-primary stale-shots-rebuild-btn"
                                                onClick={async () => {
                                                    if (!activeConcept?.scenes?.length) {
                                                        useToastStore.getState().showToast('No scenes available — analyze screenplay or generate a story first', 'warning');
                                                        return;
                                                    }
                                                    try {
                                                        await generateShotList(activeConcept.id);
                                                        const updated = useProjectStore.getState().selectedConcept();
                                                        useToastStore.getState().showToast(
                                                            `Rebuilt ${updated?.shots?.length || 0} shots from ${activeConcept.scenes.length} scenes`,
                                                            'success'
                                                        );
                                                        setShotsNeedRebuild(false);
                                                    } catch (err) {
                                                        console.error('[ReviewPage] Storyboard rebuild failed:', err);
                                                        useToastStore.getState().showToast('Rebuild failed — try again', 'error');
                                                    }
                                                }}
                                            >
                                                🔄 Rebuild Storyboard
                                            </button>
                                        </div>
                                    )}

                                {/* ── View: Cards (VPB) or List (ShotListPanel) ── */}
                                {storyboardViewMode === 'list' ? (
                                    <Suspense fallback={<div style={{ padding: 40, textAlign: 'center', opacity: 0.5 }}>Loading Shot List…</div>}>
                                        <ErrorBoundary section="Shot List">
                                            <div className="spe-navigator-shotlist-embed" style={{ width: '100%', height: '100%' }}>
                                                <ShotListPanel
                                                    sceneGraph={wizardSceneGraph.length > 0 ? wizardSceneGraph : projectSceneGraph}
                                                    screenplayLines={wizardSceneGraph.length > 0 ? wizardScreenplayLines : undefined}
                                                    isOpen={true}
                                                    onToggle={() => {}}
                                                    embedded={true}
                                                    isActive={reviewStep === 3}
                                                    directingStyleId={preferredDirectingStyle}
                                                />
                                            </div>
                                        </ErrorBoundary>
                                    </Suspense>
                                ) : (
                                    <Suspense fallback={<div style={{ padding: 40, textAlign: 'center', opacity: 0.5 }}>Loading Storyboard…</div>}>
                                        <ErrorBoundary section="Storyboard" onError={pageSwitchFailed}>
                                        <VisualPromptBuilder
                                        viewSwitch={storyboardViewToggle}
                                        shotList={projectDerivedShots}
                                        conceptTitle={activeConcept?.title ?? projectName ?? ''}
                                        concept={activeConcept ?? undefined}
                                        platform={projPlatform}
                                        onToast={(msg: string, type: 'success' | 'info' | 'warning' | 'error') => useToastStore.getState().showToast(msg, type)}
                                        locationContext={municipalityProfile ? `${municipalityProfile.city}, ${municipalityProfile.state}` : undefined}
                                        visualTone={projVisualTone}
                                        timeOfDay={projTimeOfDay}
                                        messageType={projMessageType}
                                        municipalityName={municipalityProfile?.city}
                                        onStateSync={handleVpbStateSync}
                                        onShotListChange={(updatedShots) => {
                                            // Project-store only (Phase 1 SSoT migration)
                                            handleShotListChange(updatedShots);
                                        }}
                                    />
                                    </ErrorBoundary>
                                    </Suspense>
                                )}
                                </>
                            )}
                        </div>
                        )}
                    </div>

                    {/* Slide 5: The Muybridge (index 4) — canvas mode: no scroll, no padding */}
                    <div className="generate-slide generate-slide--canvas">
                        <div ref={muybridgePaneRef} style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column' }}>
                            {reviewStep === 4 && muybridgeFirstScreen && <PageReadySignal pageKey="/muybridge" />}
                            {reviewStep === 4 ? (
                                <Suspense fallback={<div style={{ padding: 40, textAlign: 'center', opacity: 0.5 }}>Loading Muybridge…</div>}>
                                <ErrorBoundary section="Muybridge" onError={pageSwitchFailed}>
                                <LtxEditorMount centerContent={
                                    <MuybridgeCanvasBridge
                                        approvedShots={allApproved ? approvedShots : playableShots}
                                        cssAspect={cssAspect}
                                        platform={projPlatform}
                                        shots={projectDerivedShots}
                                        scenes={(projectScenes ?? []) as any}
                                        onToast={(msg, type) => useToastStore.getState().showToast(msg, type)}
                                        shotsWithImages={playableShots.length}
                                        totalShots={projectDerivedShots.length}
                                    />
                                } />
                                </ErrorBoundary>
                                </Suspense>
                            ) : null}
                        </div>
                    </div>
                </div>
            </div>

            {/* Bottom nav bar removed — menu bar supersedes carousel walker (owner decision, #63) */}

            {/* Vision Check gatekeeper modal — runs when user selects a concept */}
            {visionModalOpen && activeConcept && (
                <VisionCheckModal
                    concept={{
                        title: activeConcept.title,
                        script: activeConcept.script || '',
                        storySummary: activeConcept.storySummary || projStoryVision,
                        storyWorld: projStoryWorld,
                        sequenceMode: projSequenceMode,
                        storyScale: projStoryScale,
                        screenplay: activeConcept.screenplay || activeConcept.script || '',
                        scenes: activeConcept.scenes || [],
                        beatSheet: (activeConcept as any).beatSheet || [],
                        shots: activeConcept.shots || [],
                    }}
                    shots={(activeConcept.shots || []) as any[]}
                    storyVision={projStoryVision}
                    onSkip={() => {
                        setVisionModalOpen(false);
                        setPendingConceptId(null);
                        nav.navigateToStep(3); // go to Story tab
                    }}
                    onComplete={(answers, enrichedConcept) => handleVisionContinue(answers, enrichedConcept)}
                />
            )}

            {/* Phase 2.1 Fix 2: Orchestrator pipeline VisionCheckModal — lifted from StoryDevelopment
                so it renders above the carousel at ReviewPage level (no z-index clipping) */}
            {orchVisionReport && activeConcept && (
                <VisionCheckModal
                    concept={activeConcept as unknown as Record<string, unknown>}
                    storyVision={useProjectStore.getState().project?.storyVision || activeConcept.storySummary}
                    preloadedReport={orchVisionReport}
                    collectOnly={true}
                    onComplete={(answers) => {
                        if (!orchVisionReport) return;
                        const gapAnswers: GapAnswer[] = orchVisionReport.issues
                            .filter(issue => (answers[issue.id] || '').trim())
                            .map(issue => ({
                                category: issue.category,
                                question: issue.suggestedOps?.[0]?.payload?.question || issue.description,
                                answer: answers[issue.id],
                            }));
                        orchVisionResolveRef.current?.(gapAnswers);
                        orchVisionResolveRef.current = null;
                        setOrchVisionReport(null);
                    }}
                    onSkip={() => {
                        orchVisionResolveRef.current?.([]);
                        orchVisionResolveRef.current = null;
                        setOrchVisionReport(null);
                    }}
                />
            )}
        </div>
    );
}
