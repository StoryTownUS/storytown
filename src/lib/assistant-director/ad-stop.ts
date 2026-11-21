/**
 * STOP at the orchestration layer (owner's honesty list #11): "Stop" halts the AD's work loop in
 * CODE — the model is not asked to please stop. The loop checks between every step, and the
 * model's reply stream is aborted. A step already running finishes (an engine call can't be
 * recalled halfway; money already spent stays spent) and the stop line says so plainly.
 */
let controller: AbortController | null = null;

/** Begin one director message's run; returns the signal the model request listens to. */
export function beginADRun(): AbortSignal {
    controller = new AbortController();
    return controller.signal;
}
export function endADRun(): void { controller = null; }
/** The Stop button. Returns false when nothing is running. */
export function requestADStop(): boolean {
    if (!controller || controller.signal.aborted) return false;
    controller.abort();
    return true;
}
export function adStopRequested(): boolean { return !!controller?.signal.aborted; }
export function currentADSignal(): AbortSignal | undefined { return controller?.signal; }

/** What the director reads after Stop: what DID happen, never "nothing happened" when it did. */
/** A finished step: 'look' read only, 'change' edited the project, 'spend' paid an engine. */
export interface DoneStep { line: string; kind: 'look' | 'change' | 'spend' }

export function stopMessage(doneSteps: DoneStep[]): string {
    const changes = doneSteps.filter((s) => s.kind !== 'look');
    if (!changes.length) return 'Stopped. Nothing in the project was changed.';
    const list = changes.map((s) => `• ${s.line}`).join('\n');
    const tail = [
        'Ctrl+Z undoes these one step at a time.',
        changes.some((s) => s.kind === 'spend') ? 'Money already spent with the engine can\'t be refunded.' : '',
    ].filter(Boolean).join(' ');
    return `Stopped. ${changes.length === 1 ? 'This change was' : 'These changes were'} already made before you pressed Stop:\n${list}\n${tail} Nothing after that was started.`;
}
/** Hidden note so the model knows on its next turn. */
export function stopNote(doneSteps: DoneStep[]): string {
    return `[studio:stop] The director pressed Stop. Your work loop was halted by the app. Steps that finished before the stop: ${doneSteps.length ? doneSteps.map((s) => s.line).join(' | ') : 'none'}. Do not continue or redo the plan unless the director asks.`;
}
