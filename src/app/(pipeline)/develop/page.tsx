'use client';

/**
 * /develop — Develop workspace route page (Slice 4)
 *
 * Zero-write: no useEffect for step syncing, no setCurrentStep, no store interaction.
 * Route-based URL → step derivation.
 * One guard: redirects /develop?tab=write → /develop if no active project.
 *
 * Sub-tabs via ?tab= query param:
 *   - anything else (legacy chat, typos): Writer's Room — the old StoryChat is retired
 *   - console (step 1): GeneratePage
 *   - concepts (step 2): ReviewPage
 *   - story (step 3): ReviewPage
 *   - write: ScreenplayEditor
 */

import { Suspense, useEffect } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import type { DevelopTab } from '@/lib/routes';
import ScreenplayEditor from '@/components/ScreenplayEditor';
import GeneratePage from '@/components/pipeline/GeneratePage';
import ReviewPage from '@/components/pipeline/ReviewPage';
import { useProjectStore } from '@/stores/project-store';
import { goToPage } from '@/components/ui/page-loader';

function DevelopContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const tab = (searchParams.get('tab') as DevelopTab) || 'write';

  // ── Guard: Writer's Room reached without a project ──
  // AD-UNIFY: do NOT bounce to the chat page (that broke "Write lands in the
  // Writer's Room"). With no project we stay on ?tab=write and let the room
  // render its non-destructive empty state; the AD overlay floats on top with
  // the 3 doors (auto-opened by OpenThoughtProvider on an empty project).
  // No redirect here anymore.

  // Rule 7 (Sacred Input): use the route wrapper so ScreenplayEditor receives the
  // real concept from project-store, not the EMPTY_CONCEPT default that would
  // clobber the stored screenplay on close.
  if (tab === 'write') return <ScreenplayEditorRouteWrapper onClose={() => goToPage(router, '/develop?tab=story')} />;
  if (tab === 'console') return <GeneratePage />;
  // 'concepts' is a legacy alias for 'story' after tab merge (Phase 2.1 Fix 5)
  if (tab === 'concepts' || tab === 'story') return <ReviewPage />;
  // The old centre chat (StoryChat) is RETIRED (owner, 2026-10-23): the AD is the
  // one assistant. Any other tab (legacy 'chat', typos like ?tab=muybridge) lands
  // in the Writer's Room instead of the old chat.
  return <ScreenplayEditorRouteWrapper onClose={() => goToPage(router, '/develop?tab=story')} />;
}

/**
 * Rule 7 Route Wrapper — passes the canonical concept from project-store
 * to ScreenplayEditor so it never runs on EMPTY_CONCEPT.
 *
 * Without this, opening Writer's Room via ?tab=write would:
 *  1. Mount ScreenplayEditor with concept.screenplay = '' (EMPTY_CONCEPT default)
 *  2. Display an empty editor despite the real screenplay sitting in project-store
 *  3. On close, syncToPipeline() overwrites the real concept with empty content
 *
 * This wrapper reads the real concept and passes it as a prop, breaking that chain.
 */
function ScreenplayEditorRouteWrapper({ onClose }: { onClose: () => void }) {
  const concept = useProjectStore((s) => s.selectedConcept());
  const sequenceMode = useProjectStore((s) => s.project?.sequenceMode ?? 'narrative');

  // AD-UNIFY: Write LANDS in the Writer's Room — the empty room IS the page, no
  // "Opening the Writer's Room…" flash and no dead-end. If there's no project
  // yet, seed a blank one for persistence, but mount the editor IMMEDIATELY on a
  // blank document so there is zero transition. (ScreenplayEditor defaults to its
  // own EMPTY_CONCEPT when no concept prop is passed.)
  // Only when there is truly no project to come back to: if one is remembered (incl. an
  // unsaved "New Project" blank), the layout's hydration loads it — seeding a second blank
  // here raced it and switched the user to a different project (2026-10-15).
  const isHydrated = useProjectStore((s) => s.isHydrated);
  useEffect(() => {
    if (concept) return;
    const st = useProjectStore.getState();
    if (st.project?.id) return;
    let remembered: string | null = null;
    try { remembered = localStorage.getItem('storytown-active-project-id'); } catch { /* ok */ }
    if (remembered && !isHydrated) {
      // hydration is on it; if it can't load the remembered project it clears the id → we seed then
      const t = setTimeout(() => {
        let still: string | null = null;
        try { still = localStorage.getItem('storytown-active-project-id'); } catch { /* ok */ }
        const s = useProjectStore.getState();
        if (!s.project?.id && (!still || still === remembered)) s.newProject('Untitled');
      }, 4000);   // safety net: never leave the Writer's Room without a project
      return () => clearTimeout(t);
    }
    if (!useProjectStore.getState().project?.id) st.newProject('Untitled');
  }, [concept, isHydrated]);

  return (
    <ScreenplayEditor
      concept={concept ?? undefined}
      onClose={onClose}
      sequenceMode={sequenceMode}
      onSequenceModeChange={(mode) => {
        useProjectStore.getState().setSequenceMode(mode as any);
      }}
    />
  );
}

export default function DevelopPage() {
  return (
    <Suspense fallback={null}>
      <DevelopContent />
    </Suspense>
  );
}
