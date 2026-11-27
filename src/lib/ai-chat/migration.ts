/* ═══════════════════════════════════════════════════════════════
   AI Chat — One-Time Chat-Store Migration

   Migrates data from the legacy `storytown-chat` localStorage key
   (used by chat-store.ts) to the new `storytown-ai-chat` key
   (used by ai-chat-store.ts), keyed by surface: 'develop'.

   Runs once on first app load from page.tsx's boot effect.
   Idempotent: checks for `storytown-chat-migrated` flag.

   Phase B — see implementation_plan.md §2.
   ═══════════════════════════════════════════════════════════════ */

/* ─── PostHog Helper (inline to avoid circular deps) ─── */

function emitMigrationEvent(event: string, props: Record<string, unknown>) {
    try {
        if (typeof window !== 'undefined' && (window as any).posthog?.capture) {
            (window as any).posthog.capture(event, props);
        }
    } catch { /* non-critical */ }
}

/* ─── Migration ─── */

export function migrateChatStoreToAIChat(): void {
    if (typeof window === 'undefined') return;
    if (localStorage.getItem('storytown-chat-migrated')) return;

    try {
        const raw = localStorage.getItem('storytown-chat');
        if (!raw) {
            localStorage.setItem('storytown-chat-migrated', 'true');
            return;
        }

        let parsed: any;
        try {
            parsed = JSON.parse(raw);
        } catch {
            // Corrupted JSON — unrecoverable, mark done and move on
            console.warn('[ai-chat/migration] Corrupted chat-store JSON, skipping');
            localStorage.setItem('storytown-chat-migrated', 'true');
            emitMigrationEvent('ai_chat_error', {
                category: 'migration_failed',
                reason: 'corrupted_json',
            });
            return;
        }

        const state = parsed?.state;
        if (!state?.messages?.length) {
            localStorage.setItem('storytown-chat-migrated', 'true');
            return;
        }

        // Read existing ai-chat-store — MERGE, don't overwrite
        let aiChat: any;
        try {
            const aiChatRaw = localStorage.getItem('storytown-ai-chat');
            aiChat = aiChatRaw
                ? JSON.parse(aiChatRaw)
                : {
                      state: {
                          conversations: {},
                          extractions: {},
                          lastCommits: {},
                          surfaceState: {},
                          crossSurfaceSummary: '',
                      },
                  };
        } catch {
            // ai-chat-store itself is corrupted — start fresh
            aiChat = {
                state: {
                    conversations: {},
                    extractions: {},
                    lastCommits: {},
                    surfaceState: {},
                    crossSurfaceSummary: '',
                },
            };
        }

        // Ensure state sub-objects exist
        aiChat.state = aiChat.state || {};
        aiChat.state.conversations = aiChat.state.conversations || {};
        aiChat.state.extractions = aiChat.state.extractions || {};
        aiChat.state.surfaceState = aiChat.state.surfaceState || {};

        // Skip if develop surface already has data (don't overwrite)
        const existingDevelop = aiChat.state.conversations?.develop;
        if (existingDevelop && existingDevelop.length > 0) {
            console.log('[ai-chat/migration] develop surface already populated, skipping');
            localStorage.setItem('storytown-chat-migrated', 'true');
            return;
        }

        // ── Migrate messages ──
        aiChat.state.conversations.develop = state.messages.map((m: any) => ({
            ...m,
            timestamp: m.timestamp || new Date().toISOString(),
        }));

        // ── Migrate extraction ──
        if (state.extraction) {
            aiChat.state.extractions.develop = state.extraction;
        }

        // ── Migrate treatments (Critical #1) ──
        if (state.treatments?.length > 0) {
            aiChat.state.surfaceState.develop = {
                treatments: state.treatments,
                selectedTreatmentIndex: state.selectedTreatmentIndex ?? 0,
            };
        }

        localStorage.setItem('storytown-ai-chat', JSON.stringify(aiChat));
        localStorage.setItem('storytown-chat-migrated', 'true');
        // DO NOT delete storytown-chat — safety belt for one release

        // Success-side PostHog event (small item #3)
        emitMigrationEvent('ai_chat_migration_completed', {
            messagesCount: state.messages.length,
            treatmentsCount: state.treatments?.length || 0,
            hasExtraction: !!state.extraction,
            surface: 'develop',
        });

        console.log(
            `[ai-chat/migration] Migrated ${state.messages.length} messages, ` +
            `${state.treatments?.length || 0} treatments to ai-chat-store (develop)`,
        );
    } catch (err) {
        // Catch-all: mark done, log, proceed
        console.error('[ai-chat/migration] Unexpected error:', err);
        localStorage.setItem('storytown-chat-migrated', 'true');
        emitMigrationEvent('ai_chat_error', {
            category: 'migration_failed',
            reason: 'unexpected',
        });
    }
}
