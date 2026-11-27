/**
 * compose-history.ts — undo / redo for the Compose Layers tool (step 3). PURE, no React.
 *
 * Each step is a full snapshot: the (immutable) ComposeDoc plus the pixel snapshots of every
 * layer's mask / picture. Unchanged pixels are SHARED by reference between steps (a stroke
 * only replaces the one layer it touched), so a step costs one ImageData, not the whole stack.
 */
import type { ComposeDoc } from './compose-doc';
import type { SelMask } from './compose-selection';

export interface ComposeStep<P = unknown> {
    doc: ComposeDoc;
    /** layerId → mask pixels (white/opaque = keep). Missing = fully kept. */
    masks: Record<string, P>;
    /** layerId (or BASE_LAYER_ID) → picture pixels, only once the Blur brush changed them. */
    pix: Record<string, P>;
    /** Plain words for the notice ("Erase on Layer 2", "Delete Layer 3"). */
    label: string;
    /** Job 40 — THE selection (doc pixels, compose-selection). Missing / null = nothing selected. Shared by reference. */
    selection?: SelMask | null;
}

export interface ComposeHistory<P = unknown> {
    past: ComposeStep<P>[];
    present: ComposeStep<P>;
    future: ComposeStep<P>[];
}

/** Full-size snapshots are big — keep this many undo steps. */
export const HISTORY_CAP = 15;

export function startHistory<P>(present: ComposeStep<P>): ComposeHistory<P> {
    return { past: [], present, future: [] };
}

/** New step on top; clears redo. Oldest steps fall off past `cap`. */
export function pushStep<P>(h: ComposeHistory<P>, next: ComposeStep<P>, cap = HISTORY_CAP): ComposeHistory<P> {
    const past = [...h.past, h.present];
    while (past.length > cap) past.shift();
    return { past, present: next, future: [] };
}

export function undoStep<P>(h: ComposeHistory<P>): ComposeHistory<P> {
    if (h.past.length === 0) return h;
    const past = h.past.slice();
    const prev = past.pop()!;
    return { past, present: prev, future: [h.present, ...h.future] };
}

export function redoStep<P>(h: ComposeHistory<P>): ComposeHistory<P> {
    if (h.future.length === 0) return h;
    const [next, ...future] = h.future;
    return { past: [...h.past, h.present], present: next, future };
}

/** Drops pixel snapshots for layers that no longer exist in the doc (after delete). */
export function prunePixels<P>(rec: Record<string, P>, keepIds: string[]): Record<string, P> {
    const out: Record<string, P> = {};
    for (const id of keepIds) if (id in rec) out[id] = rec[id];
    return out;
}
