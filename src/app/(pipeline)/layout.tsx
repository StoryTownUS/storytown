'use client';

/**
 * Pipeline Route Group Layout — Slice 4
 *
 * Wraps all pipeline workspace routes (/develop, /bible, /storyboard, /muybridge).
 * Mounts PipelineShell for shared header, settings, toast, and keyboard shortcuts.
 *
 * Studio (/studio) was deleted 2026-11-08 (owner OK); it is in git history.
 */

import React, { Suspense, useState, useEffect, useCallback, useMemo } from 'react';
import { usePathname, useSearchParams, useRouter } from 'next/navigation';
import AppHeader from '@/components/AppHeader';
import type { AppSection } from '@/components/AppHeader';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useProjectStore } from '@/stores/project-store';
import { derivePhase, toLegacyPhase } from '@/lib/project-derivation';
import { useGenerationActions } from '@/hooks/use-generation-actions';
import { useNavigation } from '@/hooks/use-navigation';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { bounceUrl, rememberReturnTo } from '@/lib/return-to';
import { purgeLargeLocalStorage } from '@/lib/projectStore';
import { useProjectHydration } from '@/hooks/use-project-hydration';
import type { MunicipalityProfile } from '@/lib/municipalityStore';
import OnboardingOverlay from '@/components/OnboardingOverlay';
// import KeyGate from '@/components/KeyGate'; // AD-UNIFY #1: folded into the Assistant Director
import SettingsPanel from '@/components/SettingsPanel';
import { TrainKindHost } from '@/components/bible/TrainKindHost';
import Toast from '@/components/Toast';
import KeyboardShortcutsModal from '@/components/KeyboardShortcutsModal';
import ErrorLogPanel from '@/components/ErrorLogPanel';
import ErrorBoundary from '@/components/ErrorBoundary';
import { PageLoaderHost, PageReadySignal, beginPageSwitch, pageKeyOf, pageSwitchFailed } from '@/components/ui/page-loader';
import { sendBinAssetToCanvas } from '@/components/vpb/use-bin-item-actions';
import BinDrawer from '@/components/vpb/BinDrawer';
import { useI18n } from '@/lib/i18n';
import { useToastStore } from '@/stores/toast-store';
import { installADMcpLiveBridge } from '@/lib/assistant-director/ad-mcp-live-bridge-hook';
import { useAuthorshipCapture } from '@/hooks/use-authorship-capture';
import { useAutoScriptRead } from '@/hooks/use-auto-script-read';
import { readBillingReturn } from '@/lib/billing/stripe-map';
import { appToast } from '@/hooks/use-app-toast';

/**
 * Determines which global nav section is active from the pathname.
 */
function deriveActiveSection(pathname: string): AppSection | undefined {
  if (pathname === '/training') return undefined; // Settings → Training's page: no film stage is lit (owner 2026-11-19)
  if (pathname === '/bible' || pathname === '/coverage' || pathname === '/storyboard') return 'visualize';
  if (pathname === '/muybridge') return 'muybridge';
  return 'write';
}

function PipelineLayoutInner({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const pui = usePipelineUIStore();
  const toast = useToastStore();
  const project = useProjectStore((s) => s.project);
  const { handleGenerate } = useGenerationActions();
  useAuthorshipCapture(); // the creator's authorship record (Write, Visualize, Bible); no UI
  // script-read-on-need: the ONE script read runs on leaving Write / opening a page that uses it (never on a typing pause)
  useAutoScriptRead(pathname === '/develop' && !['story', 'concepts', 'console'].includes(searchParams.get('tab') ?? 'write'),
    pathname === '/storyboard' || pathname === '/bible' || pathname === '/coverage');
  useNavigation();
  const { setLocale } = useI18n();

  // ── AUTH GUARD ── login is never skippable. If there's no signed-in user,
  // bounce to the root, which shows the sign-in wall. (Supabase session hydrates
  // async, so wait for loading to finish before deciding — no premature bounce.)
  const { user, loading: authLoading } = useAuth();
  useEffect(() => {
    if (authLoading || user) return;
    // Job 55 return bug: a full page load back from Stripe (?billing=…) used to be bounced to "/"
    // on the first "no user" — then "/" sent people to the Writer's Room or a stale studio-return
    // route (/bible). Now: ask Supabase once more (the session may still be restoring/refreshing),
    // and if we really must bounce, remember the exact page so sign-in brings them back to it.
    let alive = true;
    const here = `${window.location.pathname}${window.location.search}`;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!alive || data.session) return;
      console.warn(`[auth-guard] No signed-in session on ${here}${error ? ` (${error.message})` : ''} — sending you to sign in; you'll come back here.`);
      rememberReturnTo(here);
      router.replace(bounceUrl(here));
    });
    return () => { alive = false; };
  }, [authLoading, user, router]);

  // ── Bin drawer (global, lives at app-shell level) ──
  const showBin = usePipelineUIStore(s => s.showBin);
  // Send to Canvas = ONE function (vpb/use-bin-item-actions), shared with the AD drawer's right-click.
  const handleBinSendToCanvas = sendBinAssetToCanvas;

  // ── Listen for legacy bin:toggle-drawer event (keyboard shortcut bridge) ──
  React.useEffect(() => {
      const handler = () => usePipelineUIStore.getState().toggleBin();
      window.addEventListener('bin:toggle-drawer', handler);
      return () => window.removeEventListener('bin:toggle-drawer', handler);
  }, []);

  // ── Auto-hydrate project from IDB on cold mount ──
  const { status: hydrationStatus } = useProjectHydration();

  // A11: Persist zoom to localStorage — owner's daily-use setting, not a session toy.
  // HYDRATION-SAFE: initialize to the default (2 = 100%) on BOTH server and first
  // client paint so the SSR markup matches, THEN load the saved value in an effect.
  // Reading localStorage in the useState initializer caused a hydration mismatch
  // (server rendered 100%, client rendered the saved 125%) surfaced in ZoomControl.
  const [zoomLevel, setZoomLevel] = useState(2);
  useEffect(() => {
    const saved = localStorage.getItem('storytown-zoom-level');
    if (saved !== null) setZoomLevel(Number(saved));
  }, []);
  const handleZoomChange = useCallback((level: number) => {
    setZoomLevel(level);
    localStorage.setItem('storytown-zoom-level', String(level));
  }, []);
  // A11: Zoom scale factors — 0=80% 1=90% 2=100% 3=115% 4=130%
  const ZOOM_SCALES = useMemo(() => [0.8, 0.9, 1, 1.15, 1.3], []);
  // ponytail: Muybridge is the one route with its own zooms — the node canvas (bottom-left
  // cluster) and the timeline (bottom-right slider). The global app zoom was a third,
  // and the canvas explicitly counter-zoomed to cancel it, so it only ever rescaled the
  // chrome. Pinned to 1 here and its header control hidden; the surface owns its zoom.
  const appZoom = deriveActiveSection(pathname) === 'muybridge' ? 1 : (ZOOM_SCALES[zoomLevel] ?? 1);

  // Back from Stripe Checkout / Portal (?billing=…, Job 54) → open Settings (it lands on Plan).
  useEffect(() => {
    if (readBillingReturn(window.location.search)) usePipelineUIStore.getState().setShowSettings(true);
  }, []);

  // Back from the OpenRouter "Connect" OAuth round trip (?orConnect=…, KEY-OR1) → open
  // Settings → Access and show the ONE plain result line, then strip the param so a
  // refresh doesn't replay it.
  useEffect(() => {
    let active = true;
    (async () => {
      const { readOrConnectReturn, withoutOrConnectReturn } = await import('@/lib/openrouter-connect');
      if (!active) return;
      const result = readOrConnectReturn(window.location.search);
      if (!result) return;
      usePipelineUIStore.getState().setShowSettings(true);
      if (result.ok) appToast.success('OpenRouter connected · key checked');
      else appToast.error('OpenRouter connect failed', result.reason);
      const cleanSearch = withoutOrConnectReturn(window.location.search);
      router.replace(`${pathname}${cleanSearch}`);
    })();
    return () => { active = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Init on mount ──
  useEffect(() => {
    purgeLargeLocalStorage();
    installADMcpLiveBridge(); // dev-only, opt-in — see the hook's own doc comment

    // ── Clean orphan IndexedDB databases ──
    if (typeof indexedDB !== 'undefined' && indexedDB.databases) {
      indexedDB.databases().then(dbs => {
        for (const db of dbs) {
          if (!db.name) continue;
          if (db.name.startsWith('video-editor-') || db.name === 'storytown-image-cache') {
            indexedDB.deleteDatabase(db.name);
          }
        }
      }).catch(() => {});
    }

    const html = document.documentElement;
    usePipelineUIStore.getState().setIsDark(html.getAttribute('data-theme') === 'dark');
    const obs = new MutationObserver(() => {
      usePipelineUIStore.getState().setIsDark(html.getAttribute('data-theme') === 'dark');
    });
    obs.observe(html, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Wizard-store hydration bridge removed (Slice 6) — project-store is the sole SSoT.
  // Legacy wizard-store force-step cleanup
  useEffect(() => {
    const forceStep = localStorage.getItem('storytown-force-step');
    if (forceStep) localStorage.removeItem('storytown-force-step');
  }, []);

  // First-run users with no API key are handled by <KeyGate /> (hard gate),
  // which walks them through getting a free Google key. No soft auto-open here.

  const onConceptsStep = pathname === '/develop' && searchParams.get('tab') === 'concepts';
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      if (meta && e.key === 'Enter') {
        e.preventDefault();
        if (onConceptsStep && !usePipelineUIStore.getState().isGenerating) {
          handleGenerate();
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onConceptsStep, handleGenerate]);

  const activeSection = deriveActiveSection(pathname);
  // The page you are on, as the page loader names it (pathname + the tab where the tab picks the page).
  const search = searchParams.toString();
  const pageKey = pageKeyOf(search ? `${pathname}?${search}` : pathname);
  /** Every top-nav door: start the 2-second page-switch clock, then navigate. */
  const goPage = (href: string) => { beginPageSwitch(href); router.push(href); };

  // Derive phase from project-store (canonical SSoT)
  const currentPhase = toLegacyPhase(derivePhase(project));
  const completedPhases = (() => {
    const current = derivePhase(project);
    const phases: Array<'generate' | 'review' | 'edit'> = [];
    if (current === 'design' || current === 'produce') phases.push('generate');
    if (current === 'produce') phases.push('review');
    return phases;
  })();
  const unlockedPhases = (() => {
    const phases: Array<'generate' | 'review' | 'edit'> = ['generate'];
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
      {/* AD-UNIFY #1: the forced KeyGate popup is retired — the Assistant Director
          now surfaces the "add a key" nudge inline, so there's one presence, not
          two competing popups. (KeyGate component kept for reference/rollback.) */}
      {/* <KeyGate /> */}

      {pui.showOnboarding && (
        <OnboardingOverlay
          onComplete={(lang) => {
            setLocale(lang);
            usePipelineUIStore.getState().setShowOnboarding(false);
          }}
        />
      )}

      <div className="pipeline-page-container">


        <AppHeader
          mode="wizard"
          activeSection={activeSection}
          onSectionChange={async (section) => {
            if (section === 'write') { goPage('/develop'); return; }
            if (section === 'visualize') { goPage('/storyboard'); return; }
            if (section === 'muybridge') { goPage('/muybridge'); return; }
          }}
          currentPhase={currentPhase}
          completedPhases={completedPhases}
          unlockedPhases={unlockedPhases}
          onPhaseClick={(phase) => {
            usePipelineUIStore.getState().setShowHistory(false);
            // Navigate to the phase's canonical route
            if (phase === 'generate') goPage('/develop');
            else if (phase === 'review') goPage('/storyboard');
            else if (phase === 'edit') goPage('/muybridge'); // the old Studio phase → Muybridge
          }}
          zoomLevel={zoomLevel}
          onZoomChange={handleZoomChange}
          showZoom={activeSection === 'visualize'}
        />

        {/* A11: Zoom wrapper — applies zoom once, centrally.
            React Flow canvas exempts itself via counter-zoom (see muybridge.css).
            --app-zoom CSS var lets child components read the current scale. */}
        <div
          className="pipeline-zoom-wrapper"
          style={{
            zoom: appZoom,
            '--app-zoom': appZoom,
          } as React.CSSProperties}
        >
          <ErrorBoundary onError={pageSwitchFailed}>
            {hydrationStatus === 'loading' ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '60vh', opacity: 0.5, fontSize: 14 }}>
                Loading project...
              </div>
            ) : (
              children
            )}
          </ErrorBoundary>
          {/* Page-switch loader (t_0ef88423, t_bc409ffd): this signal commits together with the page's first
              render. It ends the switch for pages that draw at once; Storyboard and Muybridge end it themselves
              when their first screen of pictures is drawn. The horse shows only if that took over 2 s. */}
          {hydrationStatus !== 'loading' && <PageReadySignal pageKey={pageKey} source="route" />}
        </div>
        <PageLoaderHost />
      </div>

      {/* 5c: toast from toast-store (canonical) */}
      {toast.toastMessage && (
        <Toast
          message={toast.toastMessage}
          type={toast.toastType}
          onDismiss={toast.dismissToast}
        />
      )}

      {pui.showSettings && (
        <SettingsPanel
          onClose={() => usePipelineUIStore.getState().setShowSettings(false)}
          onProfileUpdate={(profile: MunicipalityProfile) => usePipelineUIStore.getState().setMunicipalityProfile(profile)}
        />
      )}

      {/* Settings → Training "+ New LoRA" closes Settings and opens the menu here (never behind the window) */}
      <TrainKindHost />
      <KeyboardShortcutsModal />
      <ErrorLogPanel />

      {/* Bin Drawer — global, available from all sections */}
      <BinDrawer
        open={showBin}
        onClose={() => usePipelineUIStore.getState().setShowBin(false)}
        onSendToCanvas={handleBinSendToCanvas}
      />
    </>
  );
}

export default function PipelineLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={null}>
      <PipelineLayoutInner>{children}</PipelineLayoutInner>
    </Suspense>
  );
}
