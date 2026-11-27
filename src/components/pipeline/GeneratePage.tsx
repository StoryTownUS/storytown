'use client';

import { useCallback, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { useToastStore } from '@/stores/toast-store';
import { useGenerationActions } from '@/hooks/use-generation-actions';
import { useDailyMaster } from '@/hooks/use-daily-master';

import LoadingOverlay from '@/components/LoadingOverlay';
import { openStorytownFilePicker } from '@/lib/storytown-project';
import { useBibleStore } from '@/stores/bible-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import type {
    ProductionSettings,
    CreativeControls as CreativeControlsType,
    VisualTone,
    Platform,
} from '@/lib/types';
import Production from '@/components/Production';
import { useProjectStore } from '@/stores/project-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { activePersonaDirectingStyle } from '@/lib/assistant-director/ad-persona-presets';
import { useNavigation } from '@/hooks/use-navigation';

// Stable fallback references — MUST be module-scope, not inline in the selector.
// An inline `?? []` / `?? {}` mints a new object every render, which makes
// Zustand's useSyncExternalStore see "changed" every time → infinite render loop
// (the "getSnapshot should be cached" crash). These constants keep the reference
// stable when the project hasn't populated those fields yet (e.g. imported projects).
const EMPTY_FACTS: string[] = [];
const DEFAULT_SLIDERS = { voice: 50, tension: 50, poetics: 30, wit: 10, texture: 50 };

/**
 * Full-width Generate phase — single-card layout.
 * Shows Production settings over cinematic B&W backgrounds.
 *
 * Legacy: Previously had a two-tab carousel (Your Story → Production).
 * "Your Story" (step 0) was removed in Slice 1 of the wizard-store removal refactor.
 * YourStory.tsx (old wizard) was deleted 2026-11-08 — see git history.
 */
export default function GeneratePage() {
    const { t } = useI18n();
    const { handleGenerate } = useGenerationActions();
    const nav = useNavigation();
    const { today } = useDailyMaster();
    const [showStory, setShowStory] = useState(false);



    // ── 5d-2.1: All reads from project-store (SSoT) ──
    const projectName = useProjectStore((s) => s.project?.name ?? '');
    const storyVision = useProjectStore((s) => s.project?.storyVision ?? '');
    const projVisualTone = useProjectStore((s) => s.project?.visualTone) as VisualTone | undefined;
    const projCampaignMode = useProjectStore((s) => s.project?.projectMode) === 'campaign';
    const projPlatform = useProjectStore((s) => s.project?.platform ?? 'vertical') as Platform;
    const projMustIncludeFacts = useProjectStore((s) => s.project?.mustIncludeFacts ?? EMPTY_FACTS);
    const projSliders = useProjectStore((s) => s.project?.sliders ?? DEFAULT_SLIDERS);
    const projStructureType = useProjectStore((s) => s.project?.structureType ?? 'classic-three-acts');
    const projRiskMode = useProjectStore((s) => s.project?.riskMode ?? 'standard');
    const projPacing = useProjectStore((s) => s.project?.pacing ?? 'moderate');
    const isGenerating = usePipelineUIStore((s) => s.isGenerating);
    const hasConcepts = useProjectStore((s) => (s.project?.concepts?.length ?? 0) > 0);
    const isDark = usePipelineUIStore((s) => s.isDark);
    const canGenerate =
        projectName.trim().length > 0 &&
        storyVision.trim().length > 0;

    // ── Derived Production/Creative objects for the Production component ──
    const production: ProductionSettings = {
        platform: projPlatform,
        mustIncludeFacts: projMustIncludeFacts,
        pinnedFactIndices: [],  // TODO: expose pinnedFactIndices on Project if needed
    };
    const creative: CreativeControlsType = {
        sliders: projSliders,
        structureType: projStructureType,
        riskMode: projRiskMode,
        pacing: projPacing,
    };

    const bg = today;

    // ── 5d-2.1: .storytown load — writes exclusively to project-store ──
    const handleLoad = useCallback(async () => {
        const loaded = await openStorytownFilePicker();
        if (!loaded) return;

        if (loaded.bibles) useBibleStore.getState().setProductionBibles(loaded.bibles);
        if (loaded.visualStyle) useBibleStore.getState().setVisualStyle(loaded.visualStyle as any);

        if (loaded.screenplay?.lines && loaded.screenplay.lines.length > 0) {
            const spStore = useScreenplayStore.getState();
            if (!spStore.document) {
                spStore.loadForConcept(0, loaded.titleCard?.title || 'Loaded Project');
            }
            spStore.updateLines(loaded.screenplay.lines as any[]);
        }

        const projStore = useProjectStore.getState();

        if (loaded.wizardState) {
            const ws = loaded.wizardState;
            // Hydrate project-store flat fields from wizardState.form
            if (ws.form) {
                const form = ws.form as any;
                const metaUpdates: Record<string, unknown> = {};
                if (form.anchor?.projectName) metaUpdates.name = form.anchor.projectName;
                if (form.anchor?.storyVision) metaUpdates.storyVision = form.anchor.storyVision;
                if (form.anchor?.visualTone) metaUpdates.visualTone = form.anchor.visualTone;
                if (form.anchor?.emotionalArc) metaUpdates.emotionalArc = form.anchor.emotionalArc;
                if (form.production?.platform) metaUpdates.platform = form.production.platform;
                if (form.production?.mustIncludeFacts) metaUpdates.mustIncludeFacts = form.production.mustIncludeFacts;
                if (form.creative?.sliders) metaUpdates.sliders = form.creative.sliders;
                if (form.creative?.structureType) metaUpdates.structureType = form.creative.structureType;
                if (form.creative?.riskMode) metaUpdates.riskMode = form.creative.riskMode;
                if (form.creative?.pacing) metaUpdates.pacing = form.creative.pacing;
                if (Object.keys(metaUpdates).length > 0) {
                    projStore.updateProjectMeta(metaUpdates as any);
                }
            }
            if (ws.output) {
                const output = ws.output as any;
                if (output.concepts?.length) {
                    projStore.setConcepts(output.concepts, output.validationResults ?? []);
                }
            }
            if (ws.selectedConceptId !== null && ws.selectedConceptId !== undefined) {
                projStore.setSelectedConceptId(ws.selectedConceptId as number);
            }
            if (ws.editorialSettings) usePipelineUIStore.getState().setEditorialSettings(ws.editorialSettings);
            // TRAP t_0d499d29: the AD picked in Settings wins over the project's saved style (always 'classical').
            { const st = activePersonaDirectingStyle() || ws.preferredDirectingStyle; if (st) usePipelineUIStore.getState().setPreferredDirectingStyle(st); }
        } else {
            const tc = loaded.titleCard;
            const ps = loaded.prodSettings;
            if (tc?.title) {
                projStore.updateProjectMeta({ name: tc.title });
            }
            if (ps?.format) {
                projStore.updateProjectMeta({ platform: ps.format as any });
            }
            if (ps) {
                usePipelineUIStore.getState().setEditorialSettings({
                    targetDuration: parseInt(ps.targetLength, 10) || 30,
                    pacing: (ps.pacing as 'slow' | 'moderate' | 'fast') || 'moderate',
                    directingStyle: ps.directingStyle || 'classical',
                });
            }
            if (ps?.genre) {
                projStore.updateProjectMeta({ emotionalArc: ps.genre as any });
            }
        }

        if (loaded.wizardState?.currentStep !== undefined) {
            nav.navigateToStep(loaded.wizardState.currentStep);
        }

        useToastStore.getState().showToast('Project loaded!', 'success');
        (await import('@/hooks/use-authorship-capture')).joinAuthorshipRecord(loaded);
    }, [nav]);

    return (
        <div className="generate-page">
            <LoadingOverlay visible={isGenerating} message={t('loading.subtitle')} />

            {/* Single-card viewport with cinematic background — zoom applied at layout level (A11) */}
            <div className="generate-carousel-viewport">
                <div
                    className="generate-bg-layer active"
                    style={{ backgroundImage: `url(${today.imageUrl})` }}
                />

                {/* Single card — Production */}
                <div className="generate-carousel-track">
                    <div className="generate-slide">
                        <div className="generate-slide-inner">
                            <Production
                                production={production}
                                creative={creative}
                                visualTone={projVisualTone}
                                onProductionChange={(p: ProductionSettings) => {
                                    // 5d-2.1: Write directly to project-store flat fields
                                    useProjectStore.getState().updateProjectMeta({
                                        platform: p.platform,
                                        mustIncludeFacts: p.mustIncludeFacts,
                                    });
                                }}
                                onCreativeChange={(c: CreativeControlsType) => {
                                    // 5d-2.1: Write directly to project-store flat fields
                                    useProjectStore.getState().updateProjectMeta({
                                        sliders: c.sliders,
                                        structureType: c.structureType,
                                        riskMode: c.riskMode,
                                        pacing: c.pacing,
                                    });
                                }}
                                onVisualToneChange={(tone: VisualTone) => {
                                    // 5d-2.1: Single write to project-store
                                    useProjectStore.getState().updateProjectMeta({ visualTone: tone });
                                }}
                                campaignMode={projCampaignMode}
                            />
                        </div>
                    </div>
                </div>

                {/* Artist info icon + popup */}
                <button
                    className="generate-bg-info-btn"
                    onClick={() => setShowStory(!showStory)}
                    title={`About this photograph — ${bg.name}`}
                >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10" />
                        <path d="M12 16v-4" />
                        <path d="M12 8h.01" />
                    </svg>
                </button>

                <div className="generate-bg-credit">
                    <span className="bg-credit-artist">{bg.name}</span>
                    <span className="bg-credit-title">{bg.title}, {bg.year}</span>
                </div>

                {showStory && (
                    <div className="generate-story-popup">
                        <div className="story-popup-header">
                            <div className="story-popup-title">
                                <span className="story-popup-artist">{bg.name}</span>
                                <span className="story-popup-work">{bg.title}, {bg.year}</span>
                                <span className="story-popup-medium">{bg.medium}</span>
                            </div>
                            <button className="story-popup-close" onClick={() => setShowStory(false)}>✕</button>
                        </div>
                        <p className="story-popup-text">{bg.story}</p>
                        <div className="story-popup-insight">
                            <span className="story-popup-insight-label">🔬 Technical Insight</span>
                            <p className="story-popup-text">{bg.technicalInsight}</p>
                        </div>
                        <div className="story-popup-lesson">
                            <span className="story-popup-lesson-label">Daily Lesson</span>
                            <p className="story-popup-text">{bg.dailyLesson}</p>
                        </div>
                    </div>
                )}
            </div>

            {/* Bottom bar — centered: Logo | Generate */}
            <div className="generate-actions" style={{ justifyContent: 'center' }}>
                <div className="generate-nav-btns" style={{ justifyContent: 'center', width: '100%' }}>
                    {/* Story Town logo — center anchor */}
                    <div className="bottom-bar-logo">
                        <img
                            src={isDark ? '/logo-dark.svg' : '/logo.svg'}
                            alt="Story Town"
                            width="24"
                            height="24"
                            style={{ objectFit: 'contain' }}
                        />
                    </div>

                    <button
                        className="btn btn-generate"
                        onClick={handleGenerate}
                        disabled={isGenerating || !canGenerate}
                    >
                        {isGenerating ? (
                            <><span className="btn-spinner" />{t('common.generating')}</>
                        ) : (
                            t('common.generate')
                        )}
                    </button>

                    {hasConcepts && (
                        <button className="btn btn-primary btn-sm" onClick={() => nav.navigateTo('concepts')}>
                            View Results →
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
