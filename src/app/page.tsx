'use client';

/**
 * Root Page — Welcome + Redirect Dispatcher (Slice 4)
 *
 * The root URL (/) now serves two purposes:
 * 1. Cold start (no project) → Welcome page
 * 2. Deep-link / mode param → redirect to appropriate workspace route
 *
 * All pipeline workspaces live under (pipeline)/ route group.
 * This page is NOT in the (pipeline) group — it has no StepSync or header.
 */

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import WelcomePage from '@/components/WelcomePage';
import OnboardingOverlay from '@/components/OnboardingOverlay';
// wizard-store fully removed — project-store is the sole SSoT
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { activePersonaDirectingStyle } from '@/lib/assistant-director/ad-persona-presets';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useBibleStore } from '@/stores/bible-store';
import { openStorytownFilePicker } from '@/lib/storytown-project';
import { resetAllProjectScoped } from '@/lib/project-lifecycle';
import { getStoredLanguage, setStoredLanguage, detectBrowserLanguage } from '@/lib/language-store';
import { useI18n } from '@/lib/i18n';

import { useToastStore } from '@/stores/toast-store';
import { migrateChatStoreToAIChat } from '@/lib/ai-chat/migration';
import { useAuth } from '@/lib/auth';
import { readReturnTo, peekReturnTo, takeReturnTo } from '@/lib/return-to';
import { goToPage } from '@/components/ui/page-loader';

type RootMode = 'loading' | 'onboarding' | 'welcome' | 'landing-room';

export default function Home() {
  const { setLocale } = useI18n();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [mode, setMode] = useState<RootMode>('loading');

  useEffect(() => {
    // ── FIRST: run one-time chat-store → ai-chat-store migration ──
    migrateChatStoreToAIChat();

    // ── Return-to (Job 55): the pipeline guard sent a signed-out user here from a real page
    // (e.g. back from Stripe: /storyboard?billing=done). Once signed in they go back THERE — this
    // wins over the stale studio-return keys below (that's how a Stripe return ended on /bible).
    if (readReturnTo(window.location.search) || peekReturnTo()) {
      setMode('welcome');
      return;
    }
    // ── Studio return: redirect to appropriate workspace ──
    const hasStudioReturnStep = localStorage.getItem('storytown-studio-return-step');
    const hasStudioReturnMode = localStorage.getItem('storytown-studio-return-mode');
    if (hasStudioReturnStep || hasStudioReturnMode) {
      console.log('[App] Studio return detected — redirecting to workspace');

      if (!getStoredLanguage()) {
        const detected = detectBrowserLanguage();
        setStoredLanguage(detected);
        setLocale(detected);
      }

      if (hasStudioReturnMode === 'expert') {
        // Writer's Room = /develop?tab=write
        localStorage.removeItem('storytown-studio-return-mode');
        const returnProjectId = localStorage.getItem('storytown-studio-return-project');
        localStorage.removeItem('storytown-studio-return-project');

        if (returnProjectId) {
          import('@/stores/project-store').then(async ({ useProjectStore }) => {
            await useProjectStore.getState().loadProjectByIdAsync(returnProjectId);
            router.replace('/develop?tab=write');
          });
        } else {
          router.replace('/develop?tab=write');
        }
      } else {
        // Pipeline step — derive route from stored step number
        const step = parseInt(hasStudioReturnStep || '1', 10);
        const returnProjectId = localStorage.getItem('storytown-studio-return-project');
        // Clean up return flags so they don't fire again
        localStorage.removeItem('storytown-studio-return-step');
        localStorage.removeItem('storytown-studio-return-project');

        const { STEP_TO_ROUTE } = require('@/lib/routes');
        const mapping = STEP_TO_ROUTE[step];
        const path = mapping?.tab
          ? `${mapping.route}?tab=${mapping.tab}`
          : (mapping?.route || '/develop');

        // Load the project from IDB BEFORE redirecting so VPB can hydrate images
        if (returnProjectId) {
          import('@/stores/project-store').then(async ({ useProjectStore }) => {
            await useProjectStore.getState().loadProjectByIdAsync(returnProjectId);
            router.replace(path);
          });
        } else {
          router.replace(path);
        }
      }
      return;
    }

    // ── Deep-link mode params → redirect ──
    const params = new URLSearchParams(window.location.search);
    const urlMode = params.get('mode');

    if (!getStoredLanguage()) {
      const detected = detectBrowserLanguage();
      setStoredLanguage(detected);
      setLocale(detected);
    }

    if (urlMode === 'write' || params.get('dev') === '1') {
      router.replace('/develop?tab=write');
      return;
    }

    if (urlMode === 'chat') {
      // NOTE: Do NOT call resetSurface('develop') here. Under Pattern C,
      // the new project already has an empty bucket via switchProject().
      // Calling resetSurface would destroy chat history in the active bucket.
      router.replace('/develop');
      return;
    }

    if (urlMode === 'visualize') {
      router.replace('/storyboard');
      return;
    }

    // Cold start: project-scoped reset handled by resetAllProjectScoped() on each
    // 'New Project' flow. No separate wizard reset needed.
    // Legacy pipeline keys cleanup (safe — these are not project-scoped)

    // Clean up legacy one-shot pipeline keys (safe — these are not project-scoped)
    try {
      const PIPELINE_KEYS = ['storytown-draft-v2', 'storytown-sticky-notes'];
      PIPELINE_KEYS.forEach(k => localStorage.removeItem(k));
    } catch { /* localStorage unavailable */ }

    // Cold start / clean start. Whether we land in the Writer's Room (signed-in)
    // or show the welcome/auth screen (signed-out) is decided once auth resolves,
    // in the effect below — so filmmakers land on the page, not a launcher menu.
    setMode('welcome');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Land in the Writer's Room (StoryTown's thesis: you start on the page) ──
  // A signed-in user should NOT see a "how do you want to start?" launcher — the
  // empty Writer's Room IS the landing surface, with the Assistant Director
  // floating on top (its 3 doors ask "where are you starting from"). Signed-out
  // users still get the welcome/auth wall. Only fires from the clean-start path
  // (mode==='welcome'); deep-links / studio-return already redirected above.
  useEffect(() => {
    if (mode !== 'welcome') return;
    if (authLoading) return;
    if (!user) return; // signed-out → keep the welcome/auth screen
    setMode('landing-room');
    router.replace(takeReturnTo(window.location.search) ?? '/develop?tab=write');
  }, [mode, authLoading, user, router]);

  // Loading state — mode not yet resolved
  if (mode === 'loading') return null;
  // Redirecting a signed-in user straight into the Writer's Room — render nothing
  // (no welcome flash) while the route change happens.
  if (mode === 'landing-room') return null;

  // Language onboarding
  if (mode === 'onboarding') {
    return (
      <OnboardingOverlay
        onComplete={(lang) => {
          setLocale(lang);
          setMode('welcome');
        }}
      />
    );
  }

  // Welcome page
  return (
    <WelcomePage
      onContinue={async () => {
        await resetAllProjectScoped('Untitled');
        goToPage(router, '/develop?tab=console');
      }}
      onExpert={async () => {
        await resetAllProjectScoped('Untitled');
        goToPage(router, '/develop?tab=write');
      }}
      onChat={async () => {
        await resetAllProjectScoped('Untitled');
        goToPage(router, '/develop');
      }}
      onChangeLanguage={() => setMode('onboarding')}
      onLoad={async () => {
        const loaded = await openStorytownFilePicker();
        if (!loaded) return;

        // Hydrate Bible store
        if (loaded.bibles) useBibleStore.getState().setProductionBibles(loaded.bibles);
        if (loaded.visualStyle) useBibleStore.getState().setVisualStyle(loaded.visualStyle as any);

        // Hydrate Screenplay store
        if (loaded.screenplay?.lines && loaded.screenplay.lines.length > 0) {
          const spStore = useScreenplayStore.getState();
          if (!spStore.document) {
            spStore.loadForConcept(0, loaded.titleCard?.title || 'Loaded Project');
          }
          spStore.updateLines(loaded.screenplay.lines as any[]);
        }

        // Hydrate project-level state (wizard-store removed — project-store is SSoT)
        if (loaded.wizardState) {
          const ws = loaded.wizardState;
          if (ws.editorialSettings) usePipelineUIStore.getState().setEditorialSettings(ws.editorialSettings);
          // TRAP t_0d499d29: the AD picked in Settings wins over the project's saved style (always 'classical').
          { const st = activePersonaDirectingStyle() || ws.preferredDirectingStyle; if (st) usePipelineUIStore.getState().setPreferredDirectingStyle(st); }
          if (ws.storySection) usePipelineUIStore.getState().setStorySection(ws.storySection as any);
        }

        useToastStore.getState().showToast('Project loaded!', 'success');
        (await import('@/hooks/use-authorship-capture')).joinAuthorshipRecord(loaded);

        // Derive best route from loaded state
        const step = loaded.wizardState?.currentStep;
        if (step && step >= 1) {
          const { STEP_TO_ROUTE } = require('@/lib/routes');
          const mapping = STEP_TO_ROUTE[step];
          if (mapping) {
            const path = mapping.tab
              ? `${mapping.route}?tab=${mapping.tab}`
              : mapping.route;
            goToPage(router, path);
            return;
          }
        }
        goToPage(router, '/develop?tab=console');
      }}
    />
  );
}
