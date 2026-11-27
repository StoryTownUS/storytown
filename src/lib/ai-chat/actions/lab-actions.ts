/* ═══════════════════════════════════════════════════════════════
   Lab Actions — Canvas Command Types & Confirmation Policy

   Re-exports existing CanvasCommand/CanvasIntent types from
   canvasCommands.ts and adds confirmation policy for the
   unified useAIChat dispatcher.
   ═══════════════════════════════════════════════════════════════ */

export type { CanvasCommand, CanvasIntent } from '@/lib/lab/canvasCommands';
export { parseAgentResponse, sortCommandsByPhase } from '@/lib/lab/canvasCommands';

/* ─── Confirmation Policy ─── */

export type LabConfirmationPolicy = 'auto-execute' | 'ask-first';

/**
 * Determines whether a canvas command should auto-execute or require
 * user confirmation before applying to the canvas.
 *
 * Build actions (addModel, addInput, addOutput, connect, setParam)
 * auto-execute because they're constructive and non-destructive.
 *
 * replaceNode changes model identity, clear is destructive, run costs
 * money — all require explicit user approval.
 */
export function getLabConfirmationPolicy(action: string): LabConfirmationPolicy {
    switch (action) {
        case 'addModel':
        case 'addInput':
        case 'addOutput':
        case 'connect':
        case 'setParam':
            return 'auto-execute';
        case 'replaceNode':
        case 'clear':
        case 'run':
            return 'ask-first';
        default:
            return 'ask-first';
    }
}
