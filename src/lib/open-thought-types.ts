/* ═══════════════════════════════════════════════════════════════
   Open Thought — Type Definitions

   Slimmed to the ONE live type: PageContext (the AD's "eyes").
   The old session / message / extraction / commit types are gone with
   the retired Open Thought panel; the AD's one shared thread lives in
   `ad-conversation-store` (its own ADTurn type). Keep this file to
   PageContext unless a real consumer needs more.
   ═══════════════════════════════════════════════════════════════ */

/* ─── Page Context ─── */

/**
 * Explicit context describing where the user is and what they're focused on.
 * Each page updates this when focus changes (shot click, entity select, etc.)
 * Without this, "context-aware" is meaningless — "this" and "that" have no referent.
 */
export interface PageContext {
    page: 'storyboard' | 'writer' | 'bible' | 'timeline' | 'review' | 'welcome' | 'onboarding' | 'generate' | 'develop' | 'coverage' | 'training';
    focusedShotId?: string;
    focusedSceneId?: string;
    selectedEntityId?: string;
    selectedEntityType?: 'character' | 'location' | 'prop';
}
