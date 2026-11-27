/* ═══════════════════════════════════════════════════════════════════════
   ad-send-order.ts — what order the AD's message goes to the model in, so
   the maker's prompt cache works (owner 2026-11-03).

   Every AI app resends the whole package each message. The maker re-reads an
   UNCHANGED START at ~10% of the price (prompt caching: automatic on OpenAI and
   Google, asked-for on Anthropic). So: fixed parts first, the changing page
   context last, and the chat trimmed in STEPS (not one message at a time),
   so the start stays identical for many messages in a row.
   ═══════════════════════════════════════════════════════════════════════ */

/**
 * The page context goes on the LATEST message (not in the system prompt) so the system prompt and
 * the older chat stay byte-identical between messages = cacheable. Only what is sent changes —
 * the saved chat is untouched. 
 */
export function withContextOnLatest<M extends { role: string; content: unknown }>(messages: M[], contextBlock: string): M[] {
    const list = Array.isArray(messages) ? [...messages] : [];
    if (!contextBlock.trim() || list.length === 0) return list;
    const i = list.length - 1;
    const last = list[i];
    if (typeof last.content !== 'string') return list;
    list[i] = { ...last, content: `${last.content}\n\n[Where the director is right now]${contextBlock}` };
    return list;
}


/** H-RT-17 (2026-11-13): the chat sent to the model always ENDS on a user message. A thread that ends on the AD's own
 *  words is an "assistant prefill", which Claude via fal (and others) refuse with a raw 400 — so a studio line is added
 *  instead. Never a prefill, for any brain. Pure. */
export const NOT_A_PREFILL = '[studio] (No new words from the director since your last reply. Do not repeat it; if nothing is waiting, say nothing.)';
export function endOnUser<M extends { role: string; content: unknown }>(messages: M[]): M[] {
    const list = Array.isArray(messages) ? messages : [];
    if (!list.length || list[list.length - 1].role === 'user') return list;
    return [...list, { role: 'user', content: NOT_A_PREFILL } as M];
}

/** H-RT-17: the one plain line that ends an AD turn whose job started in another project, or null (same project /
 *  no job / nothing open). Ids only — never a name match. */
export function projectLeftLine(jobProjectId: string | null | undefined, open: { id: string; name?: string } | null | undefined): string | null {
    if (!jobProjectId || !open || open.id === jobProjectId) return null;
    const name = open.name?.trim() || 'The other project';
    return `${name} is open now. This chat stays with the project you left — talk to me in ${name}'s chat.`;
}

/** Recent window: at least this many most-recent turns are always sent in full. */
export const RECENT_TURNS = 40;
/** Older turns are dropped in blocks of this size, so the cached start changes once per block, not every message. */
export const TRIM_STEP = 20;

/**
 * Send only the recent part of the project's chat. The full chat stays saved and on screen;
 * the AD re-reads the real project with its tools, so the old turns are not its source of truth.
 * Dropped turns become ONE note at the top that says so plainly (never a silent cut).
 * Cut point moves in TRIM_STEP blocks and never splits right after a director message mid-exchange:
 * it is moved forward to the next director (user, not hidden) message so a tool exchange stays whole.
 */
export function recentWindow<M extends { role: string; content: string; hidden?: boolean }>(turns: M[]): { kept: M[]; dropped: number } {
    if (turns.length <= RECENT_TURNS + TRIM_STEP) return { kept: turns, dropped: 0 };
    let cut = Math.floor((turns.length - RECENT_TURNS) / TRIM_STEP) * TRIM_STEP;
    while (cut < turns.length - 1 && !(turns[cut].role === 'user' && !turns[cut].hidden)) cut++;
    if (cut >= turns.length - 1) return { kept: turns, dropped: 0 };
    return { kept: turns.slice(cut), dropped: cut };
}

/** The plain note that replaces the dropped part (same text for a whole block = cache-stable). */
export function droppedNote(dropped: number): string {
    return `[studio] Earlier in this project's chat: ${dropped} older messages are not resent (they stay saved on the director's screen). ` +
        'Do not rely on memory of them — the project itself is the truth: read it with your tools (readProject, readScene, readTimeline, the Bible) before acting. ' +
        'If the director refers to something from earlier that you cannot see, ask them.';
}

/* ─── AD-M1: the window over a chat that lives in the cloud ─── */

/** What goes to the AD this message, and what was left out (by number). */
export interface SendWindow<M> {
    kept: M[];
    /** How many older messages are not resent: those cut here + the panel's older ones not loaded in the browser. */
    dropped: number;
    /** The number (seq) of the last message left out, or null when nothing is left out / the turns have no numbers. */
    droppedThroughSeq: number | null;
}

/**
 * recentWindow over the turns the browser holds, plus `olderInPanel` = the current chat's older messages that
 * are only in the cloud (the panel loads the last 50). When some are only in the cloud, the first turns held
 * here may be the END of an exchange whose start is in the cloud (a studio note answering an older call):
 * the window then starts at the next director message, so a tool call is never sent without its result.
 */
export function sendWindow<M extends { role: string; content: string; hidden?: boolean; seq?: number }>(turns: M[], olderInPanel = 0): SendWindow<M> {
    let { kept, dropped } = recentWindow(turns);
    if (olderInPanel > 0 && dropped === 0) {
        const cut = turns.findIndex((t) => t.role === 'user' && !t.hidden);
        if (cut > 0) { kept = turns.slice(cut); dropped = cut; }
    }
    const total = dropped + Math.max(0, olderInPanel);
    if (total === 0) return { kept, dropped: 0, droppedThroughSeq: null };
    const first = kept[0]?.seq;
    return { kept, dropped: total, droppedThroughSeq: typeof first === 'number' ? first - 1 : null };
}

/**
 * How many entries of the CURRENT chat are older than what the browser holds (they live only in the cloud).
 * AD-M1b: never trust `panelOlder` alone — it is in memory only, set by a finished cloud load, so after a reload
 * whose load was skipped/raced it stayed 0 and the AD got NOTHING for the older part (no summary, no note). The
 * numbers say it too: every entry has a seq, the chat starts at `panelStart`, so the first held seq − panelStart
 * entries are older. Only for a chat that lives in the cloud (a browser-only chat holds every entry).
 */
export function olderOnlyInCloud(a: {
    panelOlder: number;
    panelStart: number | undefined;
    inCloud: boolean;
    /** The seq of the first entry the browser holds (step lines included: they are entries in the cloud too). */
    firstHeldSeq: number | undefined;
}): number {
    const byNumbers = a.inCloud && typeof a.firstHeldSeq === 'number'
        ? Math.max(0, a.firstHeldSeq - (a.panelStart ?? 0))
        : 0;
    return Math.max(Math.max(0, a.panelOlder || 0), byNumbers);
}

/** The exact start of the summary note (the card's words; tests and the metrics key on it). */
export const SUMMARY_PREFIX = 'SUMMARY OF EARLIER CHAT (written by the app): ';

/**
 * The note sent in place of droppedNote when the app has written a summary of the older chat.
 * `notCovered` = older messages dropped AFTER the summary was written (the next summary will cover them).
 */
export function summaryNote(summary: string, notCovered: number): string {
    const gap = notCovered > 0
        ? `\n(${notCovered} older messages after this summary are not resent.)`
        : '';
    return `${SUMMARY_PREFIX}${summary.trim()}${gap}\n` +
        'The summary may be incomplete — the project itself is the truth: read it with your tools before acting. ' +
        'If the director refers to something from earlier that you cannot see, ask them.';
}
