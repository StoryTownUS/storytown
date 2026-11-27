/* ═══════════════════════════════════════════════════════════════
   Commit Types — The data model for the companion app
   
   This app is not where stories are written —
   it's where they are captured before they disappear.
   ═══════════════════════════════════════════════════════════════ */

// ── Commit: the atomic unit of thought capture ──

export type CommitType = 'beat' | 'character' | 'location' | 'prop' | 'note';
export type CommitSource = 'mobile' | 'desktop';

export interface ThoughtCommit {
    id: string;              // uuid — idempotent key, prevents duplicates on retry
    createdAt: string;       // ISO timestamp
    source: CommitSource;    // where the commit originated
    projectId: string;       // which project this belongs to
    userId: string;          // who made it
    type: CommitType;        // what kind of thought
    payload: CommitPayload;  // typed data
    conversationRef?: string; // link to source OT conversation
    synced: boolean;         // has this been pushed to cloud?
}

// ── Typed payloads per commit type ──

export type CommitPayload =
    | BeatPayload
    | CharacterPayload
    | LocationPayload
    | PropPayload
    | NotePayload;

export interface BeatPayload {
    type: 'beat';
    text: string;          // the beat description
    act?: number;          // optional act number
    sequence?: number;     // ordering hint
}

export interface CharacterPayload {
    type: 'character';
    name: string;
    description?: string;
    appearance?: string;
    psychology?: string;
    role?: string;         // protagonist, antagonist, supporting
}

export interface LocationPayload {
    type: 'location';
    name: string;
    description?: string;
    mood?: string;
    timeOfDay?: string;
}

export interface PropPayload {
    type: 'prop';
    name: string;
    description?: string;
    significance?: string;
}

export interface NotePayload {
    type: 'note';
    text: string;          // freeform note
    tags?: string[];       // optional categorization
}

// ── Project: synced between desktop and mobile ──

export interface SyncedProject {
    id: string;            // uuid
    userId: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    metadata?: {
        genre?: string;
        logline?: string;
    };
}

// ── OT Message: conversation history ──

export interface OTMessage {
    id: string;            // uuid
    projectId: string;
    userId: string;
    role: 'user' | 'assistant';
    content: string;
    createdAt: string;
    source: CommitSource;
    // Structure awareness: what the AI detected in this exchange
    detectedStructure?: {
        beats: number;
        characters: string[];
        locations: string[];
    };
}
