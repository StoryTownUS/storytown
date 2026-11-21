'use client';

import { useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useProjectStore } from '@/stores/project-store';
import { derivePhase, toLegacyPhase } from '@/lib/project-derivation';
import type { PipelinePhase } from '@/components/pipeline/PhaseBar';
import { useNavigation } from '@/hooks/use-navigation';
import { useGenerationActions } from '@/hooks/use-generation-actions';
import { deriveStepFromURL } from '@/lib/routes';

import { purgeLargeLocalStorage } from '@/lib/projectStore';
import type { MunicipalityProfile } from '@/lib/municipalityStore';

// Pipeline phase pages
import GeneratePage from '@/components/pipeline/GeneratePage';
import ReviewPage from '@/components/pipeline/ReviewPage';
import FinishPage from '@/components/finish/FinishPage';
import AppHeader from '@/components/AppHeader';

// Shared UI
import OnboardingOverlay from '@/components/OnboardingOverlay';
import SettingsPanel from '@/components/SettingsPanel';
import Toast from '@/components/Toast';
import KeyboardShortcutsModal from '@/components/KeyboardShortcutsModal';
import ErrorLogPanel from '@/components/ErrorLogPanel';

import { getProviderConfig } from '@/lib/providerStore';
import { useToastStore } from '@/stores/toast-store';


export default function WizardShell({ onSectionChange }: { onSectionChange?: (section: string) => void }) {
    const pui = usePipelineUIStore();
    const project = useProjectStore((s) => s.project);
    const { handleGenerate } = useGenerationActions();
    const nav = useNavigation();
    // Derive step from current URL (replaces legacy store.currentStep)
    const [currentStep, setCurrentStep] = useState(1);
    useEffect(() => {
        const step = deriveStepFromURL(window.location.pathname, new URLSearchParams(window.location.search).get('tab'));
        setCurrentStep(step);
    }, []);
    const { setLocale } = useI18n();


    // Toast state (reactive — triggers re-render when toast changes)
    const toastMessage = useToastStore((s) => s.toastMessage);
    const toastType = useToastStore((s) => s.toastType);
    const dismissToast = useToastStore((s) => s.dismissToast);



    // ── Init on mount ──
    useEffect(() => {
        purgeLargeLocalStorage(); // clean up any oversized base64 data from old saves

        // ── Studio return: if the user came from the Generative Studio, jump to the target step ──
        const returnStep = localStorage.getItem('storytown-studio-return-step');
        const returnProjectId = localStorage.getItem('storytown-studio-return-project');
        if (returnStep) {
            const step = parseInt(returnStep, 10);
            if (!isNaN(step) && step >= 0 && step <= 8) {
                setCurrentStep(step);
                console.log(`[WizardShell] Returning from Studio -> step ${step}`);
            }
            // Load the project from IDB so the wizard has data
            if (returnProjectId) {
                const projStore = useProjectStore.getState();
                projStore.loadProjectByIdAsync(returnProjectId).then(success => {
                    if (success) {
                        const proj = projStore.project;
                        console.log(`[WizardShell] Project loaded from IDB: ${proj?.name}`);
                    }
                });
            }
            localStorage.removeItem('storytown-studio-return-step');
            localStorage.removeItem('storytown-studio-return-project');
        }

        // ── Clean orphan IndexedDB databases (one-time, non-blocking) ──
        if (typeof indexedDB !== 'undefined' && indexedDB.databases) {
            indexedDB.databases().then(dbs => {
                for (const db of dbs) {
                    if (!db.name) continue;
                    // Kill OpenCut orphans (video-editor-*) and legacy image cache
                    if (db.name.startsWith('video-editor-') || db.name === 'storytown-image-cache') {
                        indexedDB.deleteDatabase(db.name);
                        console.log(`[cleanup] Deleted orphan DB: ${db.name}`);
                    }
                }
            }).catch(() => { /* non-fatal */ });
        }

        const html = document.documentElement;
        // 5c: theme sync → pipeline-ui-store (canonical owner)
        usePipelineUIStore.getState().setIsDark(html.getAttribute('data-theme') === 'dark');
        const obs = new MutationObserver(() => {
            usePipelineUIStore.getState().setIsDark(html.getAttribute('data-theme') === 'dark');
        });
        obs.observe(html, { attributes: true, attributeFilter: ['data-theme'] });
        return () => obs.disconnect();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Wizard-store hydration bridge removed — project-store is the sole SSoT.
    // WizardShell has zero mounts; this entire component is retained only for
    // compilation backwards-compat. The active shell is (pipeline)/layout.tsx.

    // ── Auto-open Control Center for first-time users with no API keys ──
    useEffect(() => {
        const config = getProviderConfig();
        const hasAnyKey = !!(config.openaiKey || config.googleKey || config.siliconflowKey || config.falKey || config.klingKey || config.replicateKey || config.bflKey);
        const dismissed = localStorage.getItem('storytown-settings-seen');
        if (!hasAnyKey && !dismissed && !pui.showSettings) {
            // Small delay so the wizard renders first
            const timer = setTimeout(() => {
                usePipelineUIStore.getState().setShowSettings(true);
                localStorage.setItem('storytown-settings-seen', '1');
            }, 800);
            return () => clearTimeout(timer);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // ── Keyboard Shortcuts ──
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            const meta = e.metaKey || e.ctrlKey;

            if (meta && e.key === 'Enter') {
                e.preventDefault();
                if (currentStep === 2 && !usePipelineUIStore.getState().isGenerating) {
                    handleGenerate();
                }
            }

            if (meta && e.key === 's') {
                e.preventDefault();
                // Save as .storytown file
                import('@/lib/storytown-project').then(({ saveStorytownProject }) => {
                    saveStorytownProject({}).then(() => {
                        useToastStore.getState().showToast('Project saved!', 'success');
                    }).catch(() => {
                        useToastStore.getState().showToast('Failed to save', 'error');
                    });
                });
            }
        };

        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [currentStep, handleGenerate]);

    // ── Derived values ──
    const currentPhase = toLegacyPhase(derivePhase(project));
  // 5c: derive completedPhases / unlockedPhases from project-store directly
  const completedPhases = (() => {
    const current = derivePhase(project);
    const phases: PipelinePhase[] = [];
    if (current === 'design' || current === 'produce') phases.push('generate');
    if (current === 'produce') phases.push('review');
    return phases;
  })();
  const unlockedPhases = (() => {
    const phases: PipelinePhase[] = ['generate'];
    const hasContent = project && (project.shotRows.length > 0 || project.scenes.length > 0);
    const hasConceptSelected = project && project.selectedConceptId !== null && project.selectedConceptId !== undefined;
    if (hasContent || hasConceptSelected) {
      phases.push('review');
      phases.push('edit');
    }
    return phases;
  })();



    return (
        <>
            {pui.showOnboarding && (
                <OnboardingOverlay
                    onComplete={(lang) => {
                        setLocale(lang);
                        usePipelineUIStore.getState().setShowOnboarding(false);
                    }}
                />
            )}

            <div className="pipeline-page-container">
                {/* Unified Header — sub-tabs injected per phase */}
                <AppHeader
                    mode="wizard"
                    activeSection={currentPhase === 'review' ? 'visualize' : currentPhase === 'edit' ? 'muybridge' : 'write'}
                    onSectionChange={async (section) => {
                        if (section === 'write') { onSectionChange?.('develop'); return; }
                        if (section === 'visualize') {
                            // Jump to Storyboard (step 6) — don't just stay if on generate phase
                            if (currentPhase !== 'review') {
                                nav.navigateToStep(6);
                            }
                            return;
                        }
                        if (section === 'muybridge') {
                            nav.navigateToStep(6);
                            return;
                        }
                    }}
                    currentPhase={currentPhase}
                    completedPhases={completedPhases}
                    unlockedPhases={unlockedPhases}
                    onPhaseClick={(phase: PipelinePhase) => {
                        usePipelineUIStore.getState().setShowHistory(false);
                        // Navigate to the phase's canonical route
                        if (phase === 'generate') nav.navigateToStep(1);
                        else if (phase === 'review') nav.navigateToStep(6);
                        // 'edit' handled by PhaseBar directly (window.location.href to /studio)
                    }}
                    zoomLevel={2}
                    onZoomChange={() => {}}
                    showZoom={currentPhase === 'review' || currentPhase === 'generate'}
                />

                {/* Phase Content — both stay mounted, toggled via CSS to avoid jump */}
                <div style={{ display: currentStep <= 1 ? 'flex' : 'none', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                    <GeneratePage key={usePipelineUIStore.getState().generatePhaseKey} />
                </div>
                <div style={{ display: (currentStep >= 2 && currentStep <= 7) ? 'flex' : 'none', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                    <ReviewPage />
                </div>
                {currentStep >= 8 && <FinishPage />}
            </div>

            {toastMessage && (
                <Toast
                    message={toastMessage}
                    type={toastType}
                    onDismiss={dismissToast}
                />
            )}

            {pui.showSettings && (
                <SettingsPanel
                    onClose={() => usePipelineUIStore.getState().setShowSettings(false)}
                    onProfileUpdate={(profile: MunicipalityProfile) => usePipelineUIStore.getState().setMunicipalityProfile(profile)}
                />
            )}

            <KeyboardShortcutsModal />
            <ErrorLogPanel />
        </>
    );
}
