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
    /** The personal copy line (personalCopyLine) or "personal copy info not read (reason)"; absent = no personal copy. */
    personalCopy?: string;
}

/** "Personal copy · v2.16 · last opened 2026-11-26 · licence agreed 2026-11-24 (version)" from the person's auth
 *  user_metadata (personal_copy = the update check, licence_accepted = the first-launch tick). null = neither. */
export function personalCopyLine(meta: Record<string, unknown> | null | undefined): string | null {
    const pc = meta?.personal_copy as { version?: unknown; last_opened?: unknown } | undefined;
    const lic = meta?.licence_accepted as { version?: unknown; at?: unknown } | undefined;
    if (!pc && !lic) return null;
    const day = (v: unknown) => (typeof v === 'string' ? v.slice(0, 10) : '?');
    const copy = pc ? `${typeof pc.version === 'string' ? pc.version : '?'} · last opened ${day(pc.last_opened)}` : 'version not recorded yet';
    const licence = lic ? `licence agreed ${day(lic.at)} (${typeof lic.version === 'string' ? lic.version : '?'})` : 'licence not agreed';
    return `Personal copy · ${copy} · ${licence}`;
}
