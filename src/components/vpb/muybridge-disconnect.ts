/* ═══════════════════════════════════════════════════════════════════════
   t_3cfafcfc — THE CUT DOOR: cut a cable between two cards (for the AD).

   Today the ONLY way to cut a cable is the user's Shift/Alt-click on it, which
   throws `{type:'remove', id}` at `handleEdgesChange` in `MuybridgeNodeGraph.tsx`.
   The AD has `connectNodes` (the canvas connector door) but NO way to un-cable.

   ONE ACTION, TWO DOORS: this module is the BODY of the cut. It finds the cable(s)
   between two card ids, hands them to the SAME removal the user's gesture runs, and
   answers ONLY AFTER the cable is really gone.

     · gold (timeline) cut → the shared path still ASKS "Take shot B off the
       timeline?" first; a No/Cancel leaves the timeline AND the cable as they were
       → `{ok:false, message:'Nothing cut — you said no.'}`
     · green (sound) cut → the shared path still un-links the shot (`unlinkShots`).
     · one Ctrl+Z per cut → the shared path takes the snapshot.

   The canvas registers a thin wrapper (`registerCanvasDisconnector`) that supplies
   the real deps (the live edges, the shared `handleEdgesChange`, React Flow's own
   edge list); the test supplies fakes. No React, no store, no editor import here.

   TRAP (t_3cfafcfc): never write a SECOND removal. The cut MUST go through the same
   `handleEdgesChange` the Shift/Alt-click uses — a private `setEdges(filter)` here
   would cut the cable WITHOUT asking the gold question and WITHOUT the sound un-link
   (one action, two answers — the exact class of bug this repo keeps closing). Never
   resolve `ok:true` before the cable is verified gone; a Cancel is `ok:false`.

   t_78a09fed — A "NO" ANSWERS AT ONCE. `removeEdges` may REPORT the user's answer
   (`cut` | `refused`). A gold cable's removal only resolves AFTER the director
   answers StoryTown's own box, so waiting for it is how the door learns the answer —
   and it must never wait a second longer: polling for "is it gone?" up to
   CUT_WAIT_MS (120 s) made the AD look frozen for two minutes after a No.
     · `'refused'` → `{ok:false, 'Nothing cut — you said no.'}` IMMEDIATELY (no poll).
     · `'cut'`     → resolve the moment the cable is gone; the wait stays the only
       evidence for a deps that cannot report (back-compat).
   The wait is still the last resort, never the first answer.
   ═══════════════════════════════════════════════════════════════════════ */

/** The meaning of a cable, read off WHAT it joins (the handle pair), never off position. */
export interface CableLike {
    id: string;
    source: string;
    target: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
}

/** The meaning a cable carries: 'picture' | 'sound' | 'timeline' | 'prompt' | the raw handle pair. */
export function cableMeaning(e: Pick<CableLike, 'sourceHandle' | 'targetHandle'>): string {
    if (e.sourceHandle === 'sequence-out' && e.targetHandle === 'sequence-in') return 'timeline';
    if (e.sourceHandle === 'audio-out' && e.targetHandle === 'audio-in') return 'sound';
    if (e.targetHandle === 'pictures' || e.targetHandle === 'first' || e.targetHandle === 'last' || e.targetHandle === 'image-in') return 'picture';
    if (e.targetHandle === 'prompt-in' || e.targetHandle === 'prompt') return 'prompt';
    if (e.targetHandle === 'bible-in') return 'reference';   // Job 4: a Story Bible / camera cable (canvas-cables CABLE_IN)
    return `${e.sourceHandle ?? '?'}→${e.targetHandle ?? '?'}`;
}

/** The plain word for what got cut, so the caller's sentence matches the cable's role. */
export function cableWord(meaning: string): string {
    return meaning === 'timeline' ? 'the gold timeline cable'
        : meaning === 'sound' ? 'the green sound cable'
        : meaning === 'picture' ? 'the picture cable'
        : meaning === 'prompt' ? 'the prompt cable'
        : meaning === 'reference' ? 'the Story Bible / camera cable'
        : `the cable (${meaning})`;
}

export interface CutCableResult {
    ok: boolean;
    message: string;
    meaning?: string;
    /** H-RT-20: the id(s) of the cable(s) cut — the caller reads THOSE back from the live canvas. */
    edgeIds?: string[];
}

/** What a removal can REPORT back (t_78a09fed): the user's own answer to the gold box. */
export type RemoveAnswer = 'cut' | 'refused';

/** Everything the cut needs from its caller — the canvas supplies the real ones; a test, fakes. */
export interface DisconnectDeps {
    /** The cables on the canvas RIGHT NOW (React Flow's own list on the canvas). */
    getEdges: () => CableLike[];
    /**
     * THE SAME removal the user's Shift/Alt-click runs (`handleEdgesChange`). NEVER a copy.
     *
     * It MAY report the director's answer (`'cut'` | `'refused'`) — the gold branch of the shared
     * path resolves only once StoryTown's own box has been answered, so THAT promise IS the answer.
     * A deps that cannot report (the user's own gesture, whose browser event is gone by the time the
     * box closes) returns `void` and the cut falls back to the wait-for-it-to-be-gone check.
     */
    removeEdges: (ids: string[]) => RemoveAnswer | void | Promise<RemoveAnswer | void>;
    /** Resolve true once NO cable between the two cards remains. Bounded — false on timeout. */
    waitGone: (sourceNodeId: string, targetNodeId: string, ms?: number) => Promise<boolean>;
}

/**
 * Cut the cable(s) between two cards. Returns `ok:true` ONLY when the cable really
 * disappeared; a refusal (no cable, or a gold cut the user said No to) is `ok:false`
 * with a plain sentence. Identity is the node id pair — never an array position.
 */
export async function cutCableBetween(
    sourceNodeId: string,
    targetNodeId: string,
    deps: DisconnectDeps,
): Promise<CutCableResult> {
    const a = String(sourceNodeId ?? '').trim();
    const b = String(targetNodeId ?? '').trim();
    if (!a || !b) {
        return { ok: false, message: 'Name both cards: sourceNodeId and targetNodeId (read the canvas for the node ids).' };
    }
    const found = deps.getEdges().filter(e => e.source === a && e.target === b);
    if (found.length === 0) {
        return { ok: false, message: 'There is no cable between those cards.' };
    }
    const meaning = cableMeaning(found[0]);
    // THE SAME PATH the user's gesture takes — one `remove` change per cable.
    // (t_78a09fed) The removal may ANSWER with the director's own click on the gold box; that
    // promise settles the moment they click, so a No never waits.
    const answer = await Promise.resolve(deps.removeEdges(found.map(e => e.id)));
    // NO → at once: the cable is still drawn BY DESIGN, so polling for it to leave would burn the
    // whole budget (120 s) and make the AD look frozen. The answer IS the verdict.
    if (answer === 'refused') {
        return { ok: false, message: meaning === 'timeline' ? 'Nothing cut — you said no.' : 'Nothing cut — the cable is still there.' };
    }
    const gone = await deps.waitGone(a, b);
    if (!gone) {
        return { ok: false, message: meaning === 'timeline' ? 'Nothing cut — you said no.' : 'Nothing cut — the cable is still there.' };
    }
    return { ok: true, message: `Cut ${cableWord(meaning)}. Ctrl+Z puts it back.`, meaning, edgeIds: found.map(e => e.id) };
}

/**
 * A `waitGone` built on a live edge reader: resolves true the moment no cable joins the
 * two cards, false once `ms` elapse (never hangs — a removal that didn't stick must be a
 * loud refusal, not a wait forever). Uses the injected timers so a test can drive it.
 *
 * TRAP: the budget must cover a HUMAN answering the gold question. Cutting a gold cable runs the
 * shared path, which AWAITS `askConfirm` ("Take shot B off the timeline?") before it removes anything —
 * a 1.5 s budget would time out while the box was still open and report "Nothing cut — you said no."
 * even when the user then clicked Yes (a lie the other way). 120 s is long enough for a person and
 * still bounded, so a removal that never applies cannot hang the door.
 */
export const CUT_WAIT_MS = 120_000;
export function makeWaiter(
    getEdges: () => CableLike[],
    now: () => number = () => Date.now(),
    schedule: (fn: () => void, ms: number) => void = (fn, ms) => { setTimeout(fn, ms); },
    intervalMs = 30,
): (a: string, b: string, ms?: number) => Promise<boolean> {
    return (a, b, ms = CUT_WAIT_MS) => new Promise<boolean>((resolve) => {
        const start = now();
        const tick = () => {
            if (!getEdges().some(e => e.source === a && e.target === b)) return resolve(true);
            if (now() - start >= ms) return resolve(false);
            schedule(tick, intervalMs);
        };
        tick();
    });
}
