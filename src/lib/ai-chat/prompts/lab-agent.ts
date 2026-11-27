/* ═══════════════════════════════════════════════════════════════
   Lab Agent — Client-Side Prompt Stub & Extraction Schema

   The real system prompt lives server-side in /api/lab/chat/route.ts
   where it has access to codebase context, model list, and canvas
   state via server-side injection. This file provides the client-side
   contract for the unified useAIChat hook.

   Pattern: "Server-side prompt augmentation" — surfaces can inject
   dynamic context (file contents, canvas state, error logs) server-side
   before the LLM call. Lab is the reference implementation.
   ═══════════════════════════════════════════════════════════════ */

import type { ExtractionSchema } from '@/lib/ai-chat/types';
import type { CanvasCommand, CanvasIntent } from '@/lib/lab/canvasCommands';

/* ─── Extraction ─── */

export interface LabExtraction {
    /** Parsed intent from AI response */
    intent?: CanvasIntent | null;
    /** Parsed canvas commands */
    commands?: CanvasCommand[];
}

/* ─── System Prompt (client-side stub) ─── */

/**
 * Returns a minimal identifier string. The real prompt is assembled
 * server-side in /api/lab/chat/route.ts with codebase context,
 * model registry, canvas state, and error log injected dynamically.
 */
export function buildLabAgentPrompt(): string {
    return 'Lab Agent (server-side prompt)';
}

/* ─── Extraction Schema ─── */

export const labExtractionSchema: ExtractionSchema<LabExtraction> = {
    fields: [
        { name: 'intent', description: 'Workflow intent (goal, strategy, reasoning)' },
        { name: 'commands', description: 'Canvas commands to execute' },
    ],
    isCommittable: (ext) => (ext.commands?.length ?? 0) > 0,
};
