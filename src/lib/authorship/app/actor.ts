/* Who is acting right now: the creator ("you") or the AD carrying out a request ("ad").
   The AD runs the app's OWN actions (one action, two doors), so the same taps fire either way; the AD's tool
   runner wraps each tool run in `runAsAd()` so those decisions are recorded `by: "ad"`, linked to the request.
   Limit (honest): a change the creator makes by hand WHILE an AD tool is running counts as the AD's. */

import type { Actor } from '../types.ts';

let adDepth = 0;
let adCause: number | null = null;
const listeners = new Set<(actor: Actor) => void>();

export function currentActor(): Actor {
    return adDepth > 0 ? 'ad' : 'you';
}
/** Seq of the creator's request the AD is carrying out (or null). */
export function currentCause(): number | null {
    return adDepth > 0 ? adCause : null;
}

/** Called just BEFORE the actor changes, so pending changes are written under the right actor. */
export function onActorChange(fn: (next: Actor) => void): () => void {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
}

/** Runs one AD tool. Everything the app records meanwhile is marked as done by the AD. */
export async function runAsAd<T>(fn: () => Promise<T> | T, cause: number | null = null): Promise<T> {
    if (adDepth === 0) for (const l of listeners) l('ad');
    adDepth++;
    if (cause !== null) adCause = cause;
    try {
        return await fn();
    } finally {
        adDepth--;
        if (adDepth === 0) {
            for (const l of listeners) l('you');
            adCause = null;
        }
    }
}

/** The seq of the creator's latest AD message (set by the capture when it records `ai.asked`) — in ITS project's chain.
 *  KR-1 (2026-11-17): asked in one project, the import wrote `write.script_saved` into a NEW project's chain with that
 *  seq as `cause` (≥ the new chain's seq → "bad entry: cause", a red Bell). A seq is only a cause in its own project. */
let lastAsk: { seq: number; projectId?: string } | null = null;
export function setLastAsk(seq: number | null, projectId?: string): void { lastAsk = seq === null ? null : { seq, projectId }; }
export function lastAskSeq(projectId?: string): number | null {
    if (!lastAsk) return null;
    return projectId && lastAsk.projectId && lastAsk.projectId !== projectId ? null : lastAsk.seq;
}
