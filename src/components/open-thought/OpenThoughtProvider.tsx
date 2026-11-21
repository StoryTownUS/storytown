'use client';

/* ═══════════════════════════════════════════════════════════════
   Open Thought — Provider
   ───────────────────────────────────────────────────────────────
   Now a thin host for the unified Assistant Director:
   - keeps the AD "eyes" (PageContext ↔ route) in sync
   - auto-opens the AD's 3-door welcome on an empty project
   - global shortcut (Cmd/Ctrl+Shift+T) toggles the AD overlay
   - Escape closes it

   The old standalone floating Open Thought droplet/panel is retired — the
   AD is the single face. Its rich powers (voice-out, commit/extraction,
   assets, history) now live INSIDE the AD's large view (see
   AssistantDirectorOverlay → OpenThoughtPanel).
   ═══════════════════════════════════════════════════════════════ */

import React, { useEffect } from 'react';
import { useOpenThoughtStore } from '@/stores/open-thought-store';
import { useADPageContextSync } from '@/lib/assistant-director/use-ad-page-context';
import { AssistantDirectorOverlay } from '@/components/assistant-director/AssistantDirectorOverlay';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { useProjectStore } from '@/stores/project-store';
import { useAuth } from '@/lib/auth';

export function OpenThoughtProvider({ children }: { children: React.ReactNode }) {
    const page = useOpenThoughtStore((s) => s.pageContext.page);
    // The AD lives in the WORKSPACE, for a signed-in director only. Signed-out visitors on the
    // landing/FAQ never see it (2026-10-15: a visitor sent to /develop got the AD auto-opened,
    // then was bounced to the landing page with the AD still on screen).
    const { user, loading: authLoading } = useAuth();
    const inWorkspace = !!user && page !== 'welcome' && page !== 'onboarding';

    // AD "eyes": keep PageContext.page in sync with the current route.
    useADPageContextSync();

    // House law: any media the app writes must appear in the Bin. Install the
    // vault-level auto-indexer once so no generation path can orphan a clip
    // (playable but invisible in the Bin) — the backstop files any unindexed write.
    useEffect(() => {
        void import('@/lib/bin-auto-indexer').then((m) => m.installBinAutoIndexer());
    }, []);

    // Research zone: the AD's experience record. Only switches on for a recorded account
    // (the server decides — the research account only, for now). See ad-record-host.ts.
    useEffect(() => {
        if (!user) return;
        void import('@/lib/assistant-director/ad-record-host').then((m) => m.installADRecordHost());
    }, [user]);

    // AD-M1: signed in → the AD chat lives in the cloud (ad-chat-cloud). Installing opens the current project
    // (load the latest 50; move a browser-only chat once). Signed out → nothing (the browser keeps the chat).
    useEffect(() => {
        if (!user) return;
        void import('@/lib/assistant-director/ad-chat-cloud').then((m) => {
            const cloud = m.installADChatCloud();
            const pid = useADConversationStore.getState().activeProjectId;
            if (pid) void cloud.openProject(pid);
        });
    }, [user]);

    // ── AD context-aware welcome ──
    // On a brand-new / empty project, auto-open the overlay with the 3 doors so
    // nobody faces a blank page alone. Once there's content it stays summon-only.
    const openOverlay = useADConversationStore((s) => s.openOverlay);
    const closeOverlay = useADConversationStore((s) => s.closeOverlay);
    const markAutoOpenDone = useADConversationStore((s) => s.markAutoOpenDone);
    const welcomeEmptyProject = useADConversationStore((s) => s.welcomeEmptyProject);
    const syncProject = useADConversationStore((s) => s.syncProject);
    const activeProjectId = useProjectStore((s) => s.project?.id ?? null);
    const projectHydrated = useProjectStore((s) => s.isHydrated);
    // ONE AD per project: when the active project changes, load ITS saved conversation
    // into the live thread (each project keeps its own AD history across refreshes).
    useEffect(() => {
        syncProject(activeProjectId);
    }, [activeProjectId, syncProject]);
    const hasContent = useProjectStore(
        (s) => (s.project?.concepts?.length ?? 0) > 0 || (s.project?.scenes?.length ?? 0) > 0,
    );
    // Auto-open the welcome AT MOST ONCE, and NEVER again once the user has closed
    // the AD. `suppressAutoOpen` lives in the store (survives page navigation), so a
    // closed AD stays closed as you move between Write / Muybridge / Bible etc. It
    // only ever reopens when the user opens it themselves. (The old useRef reset on
    // every route remount, which is why the AD kept popping up on each page.)
    useEffect(() => {
        // Wait until the project has actually hydrated before judging "empty".
        // Otherwise the load-race makes a project-with-content look empty at mount
        // and the doors pop on every refresh.
        if (!projectHydrated || authLoading) return;
        if (!inWorkspace) {
            // Left the workspace (signed out, or on the landing page): fold the AD away.
            if (useADConversationStore.getState().overlayOpen) useADConversationStore.setState({ overlayOpen: false, cleanThinking: false });
            return;
        }
        // AD-F3 (owner rule): an EMPTY project opens the AD large with the welcome — on reload too, and
        // whatever the auto-open history says. `suppressAutoOpen` (the first time the director ever closed
        // the AD) only keeps it from popping open on projects WITH work. Once per project per session
        // (welcomeEmptyProject remembers), so moving between pages does not force it back after he typed.
        // The SAME store action lib/project-open calls after New / Load project (one action, two doors).
        if (inWorkspace && !hasContent) welcomeEmptyProject(useProjectStore.getState().project);
        if (inWorkspace) markAutoOpenDone(); // first workspace visit with work → never greet
    }, [inWorkspace, authLoading, hasContent, projectHydrated, activeProjectId, welcomeEmptyProject, markAutoOpenDone]);

    // The Bible's Ctrl+Z door (a card deleted by hand): always on, capture phase like the AD's
    // door; it only takes the key when that delete is the newest step in the app (undo-order).
    useEffect(() => {
        let off = () => {};
        let live = true;
        void Promise.all([import('@/lib/undo/bible-undo'), import('@/stores/toast-store')]).then(([m, t]) => {
            if (!live) return;
            const onKey = (e: KeyboardEvent) => { m.handleBibleUndoKey(e, (r) => t.useToastStore.getState().showToast(r.message, r.ok ? 'success' : 'error')); };
            window.addEventListener('keydown', onKey, true);
            off = () => window.removeEventListener('keydown', onKey, true);
        });
        return () => { live = false; off(); };
    }, []);

    // The Coverage Ctrl+Z / Ctrl+Shift+Z door (C14: every change on the Coverage page by hand): always
    // on like the Bible's, so a Coverage step never blocks another system's Ctrl+Z on another page.
    useEffect(() => {
        let off = () => {};
        let live = true;
        void Promise.all([import('@/lib/undo/coverage-undo'), import('@/stores/toast-store')]).then(([m, t]) => {
            if (!live) return;
            const onKey = (e: KeyboardEvent) => { m.handleCoverageUndoKey(e, (r) => t.useToastStore.getState().showToast(r.message, r.ok ? 'success' : 'error')); };
            window.addEventListener('keydown', onKey, true);
            off = () => window.removeEventListener('keydown', onKey, true);
        });
        return () => { live = false; off(); };
    }, []);

    // ── Global keyboard shortcuts (now drive the AD overlay) ──
    useEffect(() => {
        function handleKeyDown(e: KeyboardEvent) {
            if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'T') {
                e.preventDefault();
                if (page !== 'welcome' && page !== 'onboarding') {
                    if (useADConversationStore.getState().overlayOpen) closeOverlay();
                    else openOverlay('converse');
                }
                return;
            }
            if (e.key === 'Escape' && useADConversationStore.getState().overlayOpen) {
                e.preventDefault();
                closeOverlay();
            }
        }
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [openOverlay, closeOverlay, page]);

    return (
        <>
            {children}
            {inWorkspace && <AssistantDirectorOverlay />}
        </>
    );
}
