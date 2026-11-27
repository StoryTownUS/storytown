/* ═══════════════════════════════════════════════════════════════
   AI Chat — Develop Surface Prompt
   
   Lifts buildStoryChatSystemPrompt() from story-chat-prompt.ts
   into the unified system. The original file is NOT deleted yet —
   both exist during Phase A-D. Phase E removes the original.
   
   parseExtraction is IMPORTED from the original, not duplicated.
   ═══════════════════════════════════════════════════════════════ */

import { buildStoryChatSystemPrompt, getInitialAIMessage } from '@/lib/story-chat-prompt';
import type { ExtractionSchema } from '../types';

/* ─── Re-export from canonical source (no duplication) ─── */

export { buildStoryChatSystemPrompt as buildDevelopProducerPrompt };
export { getInitialAIMessage as getDevelopInitialMessage };

// parseExtraction stays in story-chat-prompt.ts — imported where needed
export { parseExtraction } from '@/lib/story-chat-prompt';

/* ─── Develop Extraction Interface ─── */

/**
 * DevelopExtraction — the structured data the AI extracts during
 * the develop/pitch conversation. Mirrors StoryChatExtraction from
 * story-chat-prompt.ts exactly (same shape, same field names).
 *
 * When Phase B migrates StoryChat, StoryChatExtraction becomes an
 * alias for this type. When Phase E deletes story-chat-prompt.ts,
 * this becomes the canonical definition.
 */
export interface DevelopExtraction {
    projectName?: string;
    storyVision?: string;
    storyWorld?: string;
    sequenceMode?: 'narrative' | 'freeform';
    duration?: number;
    emotionalArc?: string;
    treatment?: string;
    characters?: string[];
    locations?: string[];
    /** Confidence that we have enough for a Minimum Viable Story (0-1) */
    readiness?: number;
}

/* ─── Extraction Schema ─── */

export const developExtractionSchema: ExtractionSchema<DevelopExtraction> = {
    fields: [
        { name: 'projectName', description: 'Short, evocative working title', required: true },
        { name: 'storyVision', description: 'The user\'s core story idea (1-2 sentences)', required: true },
        { name: 'storyWorld', description: 'Setting/world description' },
        { name: 'sequenceMode', description: '"narrative" (characters, dialogue, scenes) or "freeform" (images, montage, mood)', required: true },
        { name: 'duration', description: 'Target duration in seconds' },
        { name: 'emotionalArc', description: 'Emotional genre (drama, comedy, horror, action, romance, documentary, hope)' },
        { name: 'treatment', description: '3-4 sentence treatment summarizing the story arc' },
        { name: 'characters', description: 'Character names mentioned in conversation' },
        { name: 'locations', description: 'Location names mentioned in conversation' },
        { name: 'readiness', description: 'Confidence score 0-1 that enough data exists for a Minimum Viable Story' },
    ],
    isCommittable: (extraction: DevelopExtraction): boolean => {
        // Structured documents (from ingest) have kind: 'structured' + scenes[]
        // They DON'T have sequenceMode — the commit handler sets it to 'narrative'.
        const ext = extraction as any;
        if (ext.kind === 'structured' && ext.scenes?.length > 0) {
            return true;
        }
        // Beat sheets (deterministic ingest) have kind: 'beatsheet' + beats[]
        if (ext.kind === 'beatsheet' && ext.beats?.length > 0) {
            return true;
        }
        // Loose-end placement (tray) and beat revisions (user-approved rewrites)
        if (ext.kind === 'loose-end' && ext.text && ext.target) {
            return true;
        }
        if (ext.kind === 'beat-revision' && ext.revisions?.length > 0) {
            return true;
        }
        if (ext.kind === 'visual-bible' && (ext.subjects?.length > 0 || ext.visualTone)) {
            return true;
        }
        if (ext.kind === 'look-revision' && ext.revisions?.length > 0) {
            return true;
        }
        if (ext.kind === 'treatment' && ext.treatmentText) {
            return true;
        }
        // Conversational: MVS = storyVision + projectName + sequenceMode
        return !!(extraction.storyVision && extraction.projectName && extraction.sequenceMode);
    },
};
