/* ═══════════════════════════════════════════════════════════════
   AI Chat — Core Types
   
   Shared type definitions for the unified AI assistant system.
   Every chat-using surface depends on these types.
   ═══════════════════════════════════════════════════════════════ */

/**
 * Surface — which chat-capable area of the app is active.
 *
 * These map 1:1 to existing chat components in the codebase:
 *   develop   → StoryChat.tsx
 *   shot      → (vpb/ShotChatPanel.tsx DELETED — the per-shot AD is the 1st AD overlay)
 *   vpb       → (vpb/FloatingChatBar.tsx DELETED — no canvas chat; AD has its own button)
 *   moodboard → (BrainstormingChat.tsx deleted in C-2; stub for Phase D Open Thought)
 *   lab       → lab/LabChat.tsx
 *   bible     → (proposed in architecture doc, no component yet)
 *
 * Open Thought is NOT a surface — it's the global UI renderer that
 * mounts useAIChat with whatever surface is currently active based
 * on page context. See Phase D of AI_ASSISTANT_ARCHITECTURE.md.
 */
export type Surface = 'develop' | 'shot' | 'vpb' | 'moodboard' | 'lab' | 'bible';

/** A single message in the AI chat conversation */
export interface ChatMessage {
    id: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    /** ISO timestamp */
    timestamp?: string;
    /** Hidden context messages are sent to the model but never rendered
     *  (e.g. "the user just landed their beat sheet — give your read"). */
    hidden?: boolean;
}

/** Optional context about what the user is currently focused on */
export interface FocusContext {
    shotId?: string;
    sceneId?: string;
    bibleEntityId?: string;
    /** Additional surface-specific context */
    meta?: Record<string, unknown>;
}

/* ─── Ingest Types ─── */

export interface IngestInput {
    kind: 'file' | 'text' | 'image';
    file?: File;
    text?: string;
}

export interface IngestResult<T> {
    confidence: 'structured' | 'partial' | 'raw';
    /** Extracted data for the surface UI to render as a preview */
    preview?: T;
    /** Raw text content (for 'raw' confidence, seeded into conversation) */
    rawText?: string;
    /** Fires the surface's commit handler with the extracted data */
    commit?: () => Promise<void>;
    /** Deterministic document shape (shape-classifier.ts) — set when a
     *  structured shape was recognized without any LLM call. */
    shape?: import('./shape-classifier').DocShape;
}

/* ─── Extraction Schema ─── */

/**
 * ExtractionSchema — plain TypeScript interface describing what the AI
 * should extract from conversation/input for a given surface.
 *
 * This is a type-level contract, not a runtime validator.
 * The LLM's JSON output is parsed via JSON.parse + the existing graceful
 * JSON repair logic (story-chat-prompt.ts:140-159). No Zod; no JSON Schema.
 *
 * Each surface defines its own extraction interface (e.g. DevelopExtraction,
 * ShotExtraction) and passes it as the generic parameter to useAIChat.
 */
export interface ExtractionSchema<T> {
    /** Field descriptions included in the system prompt so the LLM knows what to extract */
    fields: Array<{
        name: keyof T & string;
        description: string;
        required?: boolean;
    }>;
    /** Check if extraction has enough data to commit */
    isCommittable: (extraction: T) => boolean;
}

/* ─── Surface Configuration ─── */

export interface SurfaceConfig<T> {
    /** Builds the system prompt for this surface */
    systemPrompt: () => string;
    /** Schema describing what the AI should extract */
    extractionSchema: ExtractionSchema<T>;
    /** Called when commit intent fires AND extraction is committable */
    commitHandler: import('./commit-handler').CommitHandler<T>;
    /** Phrases that count as commit intent. Defaults provided by commit-intent.ts */
    commitIntentPhrases?: string[];
}

/* ─── Hook Result ─── */

export interface AIChatError {
    category: 'api_failure' | 'extraction_parse' | 'commit_failed' | 'stream_interrupted' | 'auth_denied';
    message: string;
    recoverable: boolean;
}

/** Attachment for multimodal messages (images) */
export interface ImageAttachment {
    /** base64 data URL (e.g. data:image/png;base64,...) */
    url: string;
}

export interface UseAIChatResult<T> {
    messages: ChatMessage[];
    extraction: T | null;
    isStreaming: boolean;
    error: AIChatError | null;
    commitError: AIChatError | null;

    /** Send a free-text message, optionally with image attachments */
    send: (text: string, attachments?: ImageAttachment[], opts?: { hidden?: boolean }) => Promise<void>;
    /** Ingest a structured input (file, document, image) */
    ingest: (input: IngestInput) => Promise<IngestResult<T>>;
    /** Manually fire commit (for explicit-button surfaces).
     *  Returns the CommitResult on success/failure, or null if nothing to commit. */
    commit: () => Promise<import('./commit-handler').CommitResult | null>;
    /** Reset conversation for this surface */
    reset: () => void;
    /** Clear error state */
    clearError: () => void;
    /** Invalidate cached wakeUp context — call after external
     *  creative actions (Bible edits, shot changes, etc.) so the next
     *  send() picks up fresh project state. */
    invalidateWakeUp: () => void;
}
