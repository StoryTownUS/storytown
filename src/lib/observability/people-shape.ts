/* ═══════════════════════════════════════════════════════════════
   People shape (OBS-2) — types + tiny constants only, CLIENT-SAFE.
   The People tab imports this; the grouping lives in people.ts
   (server only: it hashes ids with node:crypto).
   ═══════════════════════════════════════════════════════════════ */

import type { ConversationLine } from './conversations';

/** A project whose title can't be read. Never the raw id as a title. */
export const NAME_NOT_SAVED = 'Project (name not saved)';
/** Conversations held outside any project. */
export const NO_PROJECT = 'No project';

export interface PersonProject {
    /** The project id, or '' for "No project". Identity for clicks, never shown. */
    key: string;
    name: string;
    conversations: number;
    jobs: number;
    cost: number;
    lastSeen: string;
    /** Newest first. */
    sessions: ConversationLine[];
    // Later (one-record plan step 5): this person's steps on Write / Visualize / Muybridge in this project.
}

export interface PersonRow {
    /** Opaque (hash of the id). Identity for clicks, never shown. */
    key: string;
    label: string;
    isYou: boolean;
    /** The research switch (user_tiers.research_consent); null = it could not be read. */
    research: boolean | null;
    conversations: number;
    jobs: number;
    cost: number;
    lastSeen: string;
    /** Newest seen first. */
    projects: PersonProject[];
}
