/* ═══════════════════════════════════════════════════════════════
   Lab Commit Handler

   Thin wrapper that calls the canvas execution callback passed
   via focusContext. The actual canvas dispatch logic lives in
   app/lab/page.tsx (executeCommands).
   ═══════════════════════════════════════════════════════════════ */

import type { CommitHandler } from '@/lib/ai-chat/commit-handler';
import type { LabExtraction } from '@/lib/ai-chat/prompts/lab-agent';

/**
 * The Lab commit handler receives a LabExtraction and calls the
 * canvas execution callback that was stashed in focusContext.
 *
 * This is a thin wrapper — the canvas already handles command
 * execution, phase ordering, and workflow memory recording.
 */
export const labCommitHandler: CommitHandler<LabExtraction> = async ({ extraction, focusContext }) => {
    if (!extraction.commands?.length) {
        return { ok: false, reason: 'No commands to execute', retryable: false };
    }

    // The canvas execution callback is passed via focusContext.meta
    const executeCommands = focusContext?.meta?.executeCommands as
        ((commands: unknown[], intent?: unknown) => void) | undefined;

    if (!executeCommands) {
        return { ok: false, reason: 'Canvas not connected', retryable: true };
    }

    try {
        executeCommands(extraction.commands, extraction.intent);
        return { ok: true };
    } catch (err) {
        return {
            ok: false,
            reason: err instanceof Error ? err.message : 'Canvas execution failed',
            retryable: true,
        };
    }
};
