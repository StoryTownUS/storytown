/* ═══════════════════════════════════════════════════════════════
   AI Chat — Commit Handler Contract
   
   Commit handlers are the ONLY path for the AI assistant to write
   to canonical state. Each surface provides its own handler.
   
   The handler receives extracted data and writes to the appropriate
   stores (project-store, wizard-store, bible-store, etc.).
   ═══════════════════════════════════════════════════════════════ */

import type { Surface, FocusContext } from './types';

/** Result of a commit attempt */
export type CommitResult =
    | { ok: true; navigateTo?: string; destination?: 'writers-room' | 'storyboard'; toast?: string;
        /** Things that did NOT go as asked, for the director (also in `toast`): failed shots, untied shots. */
        notes?: string[] }
    | { ok: false; reason: string; retryable?: boolean };

/**
 * CommitHandler — surface-specific glue between extracted data and store actions.
 *
 * Rules (from AI_ASSISTANT_ARCHITECTURE.md §7):
 * - MUST write to project-store (or wizard-store as staging area)
 * - MUST NOT write to private stores that downstream surfaces don't read
 * - MUST use `updateShotRow` deep-merge for ShotRow writes (no manual spreading)
 * - MUST use `display*` helpers from shot-display.ts when reading shot fields
 */
export type CommitHandler<T> = (args: {
    extraction: T;
    surface: Surface;
    focusContext?: FocusContext;
}) => Promise<CommitResult>;
