/* ═══════════════════════════════════════════════════════════════
   ad-chat-summary.ts — the app's written summary of the older AD
   chat (AD-M1 §5, design internal/ad-memory-design-2026-11-05.md §2).
   ───────────────────────────────────────────────────────────────
   When messages fall out of the AD's recent window (ad-send-order
   sendWindow), every SUMMARY_EVERY dropped entries the app writes ONE
   summary of everything dropped so far = the previous summary + the
   newly dropped entries, with the CHEAPEST text model on the user's own
   key, through /api/ad-chat-summary → Studio Bridge route() (BYOK).
   It is sent to the AD as "SUMMARY OF EARLIER CHAT (written by the
   app): …" instead of the plain "not resent" note (droppedNote).

   Rules: ≤ 500 words (the server cuts; the client checks again);
   keeps decisions, the director's preferences, open questions, what was
   built/changed; never splits a tool call from its result (the input
   ends at an exchange boundary); never invents.
   Failure (no key, error) = a loud bell line, droppedNote is used, the
   chat goes on. Summaries run for chats that live in the cloud only
   (signed out = today's behaviour).
   ═══════════════════════════════════════════════════════════════ */

import type { ADTurn, ADChatSummary } from '@/stores/ad-conversation-store';
import { droppedNote, summaryNote } from './ad-send-order';

/** A summary is (re)written once this many entries have dropped out since the last one. */
export const SUMMARY_EVERY = 20;
/** The summary's hard cap. */
export const SUMMARY_MAX_WORDS = 500;
/** One entry's words in the summary's input are cut at this many characters (a whole scene read is not needed). */
export const ENTRY_MAX_CHARS = 1500;
/** The whole input's cap; past it, entries are cut harder (every entry stays — nothing is skipped). */
export const INPUT_MAX_CHARS = 60_000;

/* ─── Pure parts (tested) ─── */

/** The last entry the current summary may build on: a summary written before the latest Clear is about
 *  the archived chat → not used (the new chat starts with no summary). */
export function usableSummary(summary: ADChatSummary | undefined | null, panelStart: number): ADChatSummary | null {
    if (!summary || !summary.text.trim()) return null;
    return summary.coversThroughSeq >= panelStart ? summary : null;
}

/**
 * Is a new summary due? `droppedThroughSeq` = the last entry not resent (sendWindow). The base is what the
 * usable summary already covers (or the chat's start). Due when SUMMARY_EVERY or more entries are uncovered.
 */
export function summaryDue(droppedThroughSeq: number | null, summary: ADChatSummary | null, panelStart: number): boolean {
    if (droppedThroughSeq === null) return false;
    const base = summary ? summary.coversThroughSeq : panelStart - 1;
    return droppedThroughSeq - base >= SUMMARY_EVERY;
}

const isDirector = (t: Pick<ADTurn, 'role' | 'hidden' | 'step'>) => t.role === 'user' && !t.hidden && !t.step;

/**
 * Never split a tool call from its result: the summary's input must END right before a director message
 * (an exchange = the director's message, the AD's reply/calls and the studio's results, until the next director
 * message). `next` = the first entry after the list (null = the list runs to the end of what exists).
 * Returns the safe prefix (possibly empty).
 */
export function wholeExchanges(turns: ADTurn[], next: ADTurn | null): ADTurn[] {
    if (!turns.length) return turns;
    if (next === null || isDirector(next)) return turns;
    for (let i = turns.length - 1; i > 0; i--) if (isDirector(turns[i])) return turns.slice(0, i);
    return [];
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)} […cut]` : s);

/** One entry as a plain line for the summarizer. */
function lineOf(t: ADTurn, max: number): string | null {
    if (t.step) return `AD step: ${cut(t.step, 200)}`;
    const text = (t.content ?? '').trim();
    if (!text) return null;
    if (t.role === 'user' && t.hidden) return `Studio (result of the AD's step): ${cut(text, max)}`;
    if (t.role === 'user') return `Director: ${cut(text, max)}`;
    return `AD: ${cut(text, max)}${t.action ? ` [${t.action.ok ? 'done' : 'failed'}: ${cut(t.action.message, 300)}]` : ''}`;
}

/** The dropped entries as a transcript, one exchange per paragraph (a call and its result stay together). */
export function transcriptOf(turns: ADTurn[]): string {
    const build = (max: number) => {
        const blocks: string[][] = [];
        for (const t of turns) {
            const line = lineOf(t, max);
            if (!line) continue;
            if (isDirector(t) || !blocks.length) blocks.push([]);
            blocks[blocks.length - 1].push(line);
        }
        return blocks.map((b) => b.join('\n')).join('\n\n');
    };
    let max = ENTRY_MAX_CHARS;
    let text = build(max);
    while (text.length > INPUT_MAX_CHARS && max > 200) { max = Math.floor(max / 2); text = build(max); }
    return text;
}

export const wordCount = (s: string): number => (s.trim() ? s.trim().split(/\s+/).length : 0);

/** Enforce the ≤ SUMMARY_MAX_WORDS cap (a model can overrun): cut at the last full sentence inside the cap,
 *  else at the word cap. */
export function clampWords(text: string, max = SUMMARY_MAX_WORDS): string {
    const t = text.trim();
    const words = t.split(/\s+/);
    if (words.length <= max) return t;
    const head = words.slice(0, max).join(' ');
    const lastStop = Math.max(head.lastIndexOf('. '), head.lastIndexOf('.\n'), head.endsWith('.') ? head.length - 1 : -1);
    return lastStop > head.length * 0.6 ? head.slice(0, lastStop + 1) : `${head}…`;
}

/** The summarizer's fixed instructions (byte-stable). */
export const SUMMARY_SYSTEM = [
    'You write the memory of a film director\'s chat with their Assistant Director (the AD, an AI inside a filmmaking app).',
    'The AD will read your summary instead of the older messages, so keep exactly what it needs to carry on:',
    '- decisions made (what was chosen, approved or rejected, and why if said);',
    '- the director\'s preferences and ways of working (style, tone, things they like or dislike);',
    '- open questions and promises not yet done;',
    '- what was built or changed in the project (scenes, shots, pictures, the Story Bible), and what failed.',
    'Rules: at most 500 words. Plain sentences or short dash lines, past tense, no headings beyond "Decisions:", "Preferences:",',
    '"Open:", "Built or changed:" (leave out an empty one). Use only what the text below says — never invent, never guess.',
    'An AD step and the studio result that follows it are ONE event: report them together (what was tried and how it came out).',
    'If a previous summary is given, merge it with the new messages into one summary (newer facts win; drop what was undone).',
    'Write in the language the director writes in.',
].join('\n');

/** The user message for the summarizer: the previous summary (if any) + the newly dropped exchanges. */
export function summaryRequestText(previous: string | null, transcript: string): string {
    return (previous?.trim() ? `PREVIOUS SUMMARY:\n${previous.trim()}\n\n` : '') +
        `NEW MESSAGES (oldest first):\n${transcript}\n\nWrite the updated summary now.`;
}

/* ─── The client step (called from the AD's send path) ─── */

export interface SummaryResponse {
    text: string;
    words: number;
    inputTokens: number;
    outputTokens: number;
    cost: number | null;
    model: string;
    provider: string;
}

export interface SummaryDeps {
    /** POST to /api/ad-chat-summary; resolves the JSON or throws with the real reason. */
    post: (body: { previous: string | null; transcript: string; projectId: string; llmKeys: Record<string, string | undefined> }) => Promise<SummaryResponse>;
    /** The dropped entries base+1..through, oldest first (local first, then the cloud). null = unavailable. */
    entries: (projectId: string, fromSeq: number, toSeq: number) => Promise<ADTurn[] | null>;
    /** The entry right after `seq` (to check the exchange boundary), null = none. */
    entryAfter: (projectId: string, seq: number) => ADTurn | null;
    /** Save the summary (store + cloud). Throws with the reason when the cloud refuses. */
    save: (projectId: string, s: ADChatSummary) => Promise<void>;
    llmKeys: () => Record<string, string | undefined>;
    bell: (message: string, kind: 'error' | 'warning') => void;
}

/** One failed try per project + coverage point: don't re-ask (and re-ring) every message until more drops. */
const failedAt = new Map<string, number>();
export function _resetSummaryFailuresForTests(): void { failedAt.clear(); rung.clear(); }

/**
 * Write a new summary when due. Returns the summary to send (new or existing usable), or null = use droppedNote.
 * Never throws: a failure rings the bell with the real reason and returns the previous usable summary / null.
 */
export async function ensureSummary(a: {
    projectId: string;
    droppedThroughSeq: number | null;
    summary: ADChatSummary | null;
    panelStart: number;
}, deps: SummaryDeps): Promise<ADChatSummary | null> {
    const { projectId, droppedThroughSeq, summary, panelStart } = a;
    if (!summaryDue(droppedThroughSeq, summary, panelStart)) return summary;
    const key = `${projectId}:${summary?.coversThroughSeq ?? panelStart - 1}`;
    const lastFail = failedAt.get(key);
    if (lastFail !== undefined && (droppedThroughSeq as number) - lastFail < SUMMARY_EVERY) return summary;
    const from = (summary ? summary.coversThroughSeq : panelStart - 1) + 1;
    try {
        const got = await deps.entries(projectId, from, droppedThroughSeq as number);
        if (!got) throw new Error('the older messages could not be read');
        const ordered = got.filter((t) => typeof t.seq === 'number' && t.seq >= from && t.seq <= (droppedThroughSeq as number))
            .sort((x, y) => (x.seq as number) - (y.seq as number));
        if (!ordered.length) throw new Error(`none of the older messages (${from}–${droppedThroughSeq}) came back from your account`);
        const safe = wholeExchanges(ordered, deps.entryAfter(projectId, droppedThroughSeq as number));
        if (!safe.length) {
            // Not a failure: the dropped part is the start of ONE exchange still going on (a tool call must not be
            // summarised without its result). The AD gets the plain note; the next message tries again.
            console.warn(`[AD] chat summary waits: messages ${from}–${droppedThroughSeq} are one unfinished exchange`);
            return summary;
        }
        const transcript = transcriptOf(safe);
        if (!transcript.trim()) throw new Error('the older messages hold no words to summarise');
        const res = await deps.post({ previous: summary?.text ?? null, transcript, projectId, llmKeys: deps.llmKeys() });
        const text = clampWords(String(res.text ?? ''));
        if (!text.trim()) throw new Error('the summary came back empty');
        const next: ADChatSummary = { text, coversThroughSeq: safe[safe.length - 1].seq as number, words: wordCount(text) };
        try {
            await deps.save(projectId, next);
        } catch (e) {
            // Still used for this chat in this browser — but say it isn't kept.
            deps.bell(`The AD's summary of the older chat was written but not saved to your account (${e instanceof Error ? e.message : String(e)}).`, 'warning');
        }
        failedAt.delete(key);
        return next;
    } catch (e) {
        failedAt.set(key, droppedThroughSeq as number);
        deps.bell(
            `The AD's summary of the older chat could not be written (${e instanceof Error ? e.message : String(e)}). ` +
            'The AD is told those messages aren\'t resent instead, and the chat goes on.',
            'error',
        );
        return summary;
    }
}

/**
 * The AD's send path (use-assistant-director): the summary to send for this message, writing a new one first
 * when due. Only for chats that live in the cloud (signed out → null → droppedNote, today's behaviour).
 * Never throws (a failure rang the bell and returns the previous usable summary or null).
 */
export async function summaryForSend(projectId: string, droppedThroughSeq: number | null): Promise<ADChatSummary | null> {
    try {
        const { useADConversationStore } = await import('@/stores/ad-conversation-store');
        const st = useADConversationStore.getState();
        if (st.cloudSaved[projectId] === undefined) return null; // a browser-only chat: droppedNote, today's behaviour
        const panelStart = st.panelStart[projectId] ?? 0;
        const current = usableSummary(st.chatSummary[projectId], panelStart);
        const { adChatCloud } = await import('./ad-chat-cloud');
        const cloud = adChatCloud();
        if (!cloud) {
            if (summaryDue(droppedThroughSeq, current, panelStart)) {
                loudOnce(`${projectId}:offline:${current?.coversThroughSeq ?? panelStart - 1}`,
                    'The AD\'s summary of the older chat could not be written (the chat is not connected to your account yet). ' +
                    'The AD is told those messages aren\'t resent instead, and the chat goes on.');
            }
            return current;
        }
        const { getLLMKeyBag } = await import('@/lib/llm/llm-keys-client');
        const notSteps = (list: ADTurn[]) => list.filter((t) => !t.step && typeof t.seq === 'number');
        const next = await ensureSummary({ projectId, droppedThroughSeq, summary: current, panelStart }, {
            post: postSummary,
            entries: async (pid, from, to) => {
                const local = notSteps(useADConversationStore.getState().turns);
                const firstLocal = local[0]?.seq;
                if (typeof firstLocal === 'number' && firstLocal <= from) return local.filter((t) => (t.seq as number) >= from && (t.seq as number) <= to);
                const fromCloud = await cloud.range(pid, from, to);
                return fromCloud ? notSteps(fromCloud) : null;
            },
            entryAfter: (_pid, seq) => notSteps(useADConversationStore.getState().turns).find((t) => (t.seq as number) > seq) ?? null,
            save: async (pid, s) => {
                useADConversationStore.getState().setChatSummary(pid, s);
                await cloud.putSummary(pid, s);
            },
            llmKeys: () => getLLMKeyBag() as Record<string, string | undefined>,
            bell: ringBell,
        });
        return next;
    } catch (e) {
        const reason = e instanceof Error ? e.message : String(e);
        loudOnce(`${projectId}:step:${reason}`,
            `The AD's summary of the older chat could not be written (${reason}). The AD is told those messages aren't resent instead, and the chat goes on.`);
        return null;
    }
}

/** The bell (lazy: this module stays importable headless). Every summary failure is ALSO a console.error. */
function ringBell(message: string, kind: 'error' | 'warning'): void {
    if (kind === 'error') console.error(`[AD] ${message}`); else console.warn(`[AD] ${message}`);
    void import('@/stores/error-log-store')
        .then(({ bell }) => bell(message, kind, undefined, 'assistant-director'))
        .catch((e) => console.error('[AD] the bell could not ring', e));
}

/** A failure outside ensureSummary rings ONCE per project + reason (not on every message). */
const rung = new Set<string>();
function loudOnce(key: string, message: string): void {
    if (rung.has(key)) { console.error(`[AD] ${message}`); return; }
    rung.add(key);
    ringBell(message, 'error');
}

/**
 * AD-M1b — what the AD gets for the older part of the chat, this message: the app's summary (written first when
 * due) or the plain droppedNote. NEVER empty when something was left out — "no summary, no note" was the live
 * silent miss. `summaryChars` = the note's size when it is a summary (the O1a `summary` part), else 0.
 */
export async function olderForSend(projectId: string | null | undefined, win: { dropped: number; droppedThroughSeq: number | null }): Promise<{ note: string; summaryChars: number }> {
    if (win.dropped <= 0) return { note: '', summaryChars: 0 };
    if (!projectId) return { note: droppedNote(win.dropped), summaryChars: 0 };
    const summary = await summaryForSend(projectId, win.droppedThroughSeq);
    if (!summary) return { note: droppedNote(win.dropped), summaryChars: 0 };
    const notCovered = win.droppedThroughSeq === null ? 0 : Math.max(0, win.droppedThroughSeq - summary.coversThroughSeq);
    const note = summaryNote(summary.text, notCovered);
    return { note, summaryChars: note.length };
}

/** The real POST (browser): the user's own keys ride in the body, never logged. */
export async function postSummary(body: Parameters<SummaryDeps['post']>[0]): Promise<SummaryResponse> {
    const { getAuthHeaders } = await import('@/lib/getAuthHeaders');
    const res = await fetch('/api/ad-chat-summary', { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify(body) });
    let data: Record<string, unknown> = {};
    try { data = await res.json(); } catch { /* reported below */ }
    if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : `the summary service answered ${res.status}`);
    return data as unknown as SummaryResponse;
}
