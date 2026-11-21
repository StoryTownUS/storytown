/* ═══════════════════════════════════════════════════════════════
   Assistant Director — notebook FILING (AD-M3)

   M-1 · Which notebook a line belongs in is decided in CODE, not left to the prompt
   (live misfile 2026-11-06: "The director prefers answers in one short line." landed in
   Pyotr's own notes although the tool said NEVER). `aboutDirectorsWay` spots a line about
   the director's way of working; rememberInMyNotes / rememberInProductionBook then turn it
   into the director-sheet Yes/No card instead of saving it (ad-notebook-tools.ts).

   M-2 · The production book gets written. When a job the director decided something in
   finishes, the app adds ONE hidden ask to the step note (or the F10 wrap-up note) that the
   AD's closing reply answers with an ```ad-book``` block of 1–3 short lines — no extra AI
   call. The loop takes the block out of the shown text and saves each line through the
   SAME tool the AD calls (rememberInProductionBook), so the "Saved · Undo" line, the dedupe
   and the misfile rule all apply. Asked at most once per director message, never after a
   look-only step, never when the AD already saved a book line in that message.
   H-RUN-34/78 (owner 2026-11-11): a production-book line is an app change — the ask is sent ONLY when the director's
   message asked for a note (`asksForBook`: "note it", "remember", "production book", "anótalo"…). A make alone never
   writes the book ("Saved to the production book: …" after a paid run nobody asked to note).
   Pure: no store imports (the loop passes the job and the saver in).
   ═══════════════════════════════════════════════════════════════ */

/* ─── M-1 · the director's way of working ─── */

/** Habit words: always about how the director works, even when a shot is named. */
const HABIT = String.raw`(?:always|never|usually|normally|tends? to|generally)`;
/** Liking words: about how they work UNLESS the line names one thing in this project (then it is a decision). */
const LIKING = String.raw`(?:prefers?|likes?|loves?|hates?|dislikes?|would rather|'d rather|wants?|expects?|asks? for)`;

const DIRECTOR = String.raw`\b(?:the\s+)?director`;
const DIRECTORS_WAY: RegExp[] = [
    new RegExp(String.raw`${DIRECTOR}\s+(?:\w+\s+)?${HABIT}\b`, 'i'), // "the director always/never/usually…"
    new RegExp(String.raw`${DIRECTOR}(?:'s|s')\s+(?:way|style|habit|habits|preference|preferences|taste|rule|rules|workflow|way of working)\b`, 'i'),
    new RegExp(String.raw`\byou\s+(?:${HABIT}\s+)?(?:prefer|like|tend to)\b|\byou(?:'d|\s+would)\s+rather\b`, 'i'),
    // (they/he/she alone could be a character — "she prefers the dark" — so only the "… first" form counts: WANT_FIRST.)
    // Spanish: "el director prefiere / quiere / siempre / nunca / suele", "al director le gusta(n)", "prefieres / te gusta / sueles".
    /\b(?:el|la)\s+director(?:a)?\s+(?:prefiere|quiere|siempre|nunca|suele)\b/i,
    /\b(?:al|a la)\s+director(?:a)?\s+le\s+gusta/i,
    /(?:^|[\s¿¡])(?:prefieres|te gusta|te gustan|sueles)\b/i,
];
/** "The director prefers/wants …" — counted only when the line names no single thing of this project. */
const DIRECTOR_LIKING = new RegExp(String.raw`${DIRECTOR}\s+${LIKING}\b`, 'i');
/** "you want …, then …" / "they want X first" / "they'd rather have drafts first". */
const WANT_FIRST = /\b(?:you|they|he|she)(?:\s+(?:wants?|prefers?|likes?)|(?:'d|\s+would)\s+rather)\b.*\bfirst\b/i;
/** One named thing of this project: "the walk shot", "Scene 3", "this film". */
const NAMES_ONE_THING = /\b(?:the|this|that)\s+(?:[\w-]+\s+){0,2}(?:shot|scene|clip|picture|frame|layer|sequence|cut|take|ending|opening|title|poster|film|project|act|episode)\b|\b(?:shot|scene|act)\s*\d+\b/i;

/** Is this line about the director's way of working (→ director sheet, asked Yes/No), not a take or a decision? */
export function aboutDirectorsWay(rawText: string): boolean {
    const text = String(rawText ?? '').replace(/[\u2018\u2019\u02BC\u2032]/g, "'").trim();
    if (!text) return false;
    if (DIRECTORS_WAY.some((p) => p.test(text))) return true;
    if (WANT_FIRST.test(text)) return true;
    return DIRECTOR_LIKING.test(text) && !NAMES_ONE_THING.test(text);
}

/* ─── M-2 · the ad-book block ─── */

export const BOOK_MARK = '[studio:book]';
export const BOOK_LINES_MAX = 3;
const BOOK_FENCE = /```ad-book\s*([\s\S]*?)(?:```|$)/g;

/** The decision lines in a reply's ad-book block(s) (at most 3), and the reply without them. */
export function takeBookLines(text: string): { lines: string[]; cleanText: string } {
    const lines: string[] = [];
    let found = false;
    const cleanText = String(text ?? '').replace(BOOK_FENCE, (_m, body: string) => {
        found = true;
        for (const raw of body.split('\n')) {
            const l = raw.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim();
            if (l) lines.push(l);
        }
        return '';
    });
    if (!found) return { lines: [], cleanText: text };
    return { lines: lines.slice(0, BOOK_LINES_MAX), cleanText: cleanText.replace(/\n{3,}/g, '\n\n').trim() };
}

/** The hidden ask (one per director message). */
export function bookAskNote(): string {
    return `${BOOK_MARK} This request's work is done. If the director decided anything in it (a model, a look, a size, a length, ` +
        'a story fact), end your closing reply with those decisions for the production book: 1 to 3 short lines in plain words, ' +
        'in this block (the app saves them and shows the director the saved lines, so do not say you saved them):\n' +
        '```ad-book\nWalk shot: Seedance 2.5, 8 s, 1080p, she dissolves into gold.\n```\n' +
        "Leave out what is already in the production book and anything about how the director likes to work. " +
        'If nothing was decided, leave the block out.';
}

/** H-RUN-34/78: did the director's message ask for a note in the book? (EN + ES; "don't note it" is not a request.) */
const BOOK_REQUEST = /\b(?:note|jot|log|record|write)\s+(?:it|that|this|them|these|those|down|the\b)|\bremember\b|\bkeep (?:a )?(?:note|record)\b|\bproduction book\b|\bthe book\b|\b(?:an[oó]ta(?:lo|la|los|las)?|ap[uú]nta(?:lo|la|los|las)?|recu[eé]rda(?:lo|la)?|gu[aá]rda(?:lo|la)? en el libro)\b/i;
const BOOK_REFUSAL = /\b(?:don'?t|do not|no need to|never|no)\s+(?:\w+\s+){0,2}(?:note|log|record|remember|write)|\bno (?:lo )?anotes\b/i;
export function asksForBook(directorText: string): boolean {
    const t = String(directorText ?? '').replace(/[\u2018\u2019\u02BC\u2032]/g, "'");
    return BOOK_REQUEST.test(t) && !BOOK_REFUSAL.test(t);
}

/** Owner 2026-11-11: a note is a change — saved on "note it"/"remember", or when the director says yes to a note
 *  the AD OFFERED in its last reply ("Want me to note that in the production book?" → "yes"). Pure (tested). */
const YES = /^\s*(?:yes|yeah|yep|sure|ok(?:ay)?|please|do it|go ahead|s[ií]|claro|dale)\b/i;
const OFFERED_NOTE = /\b(?:note|jot|log|record|remember|write)\b[^?]*\?|\bproduction book\b[^?]*\?/i;
export function approvesOfferedNote(directorText: string, lastReply: string): boolean {
    return YES.test(String(directorText ?? '')) && OFFERED_NOTE.test(String(lastReply ?? '')) && !BOOK_REFUSAL.test(directorText);
}

/* ─── M-2 · once per director message ─── */

const MEMORY_TOOLS = new Set(['rememberInProductionBook', 'rememberInMyNotes', 'proposeForDirectorSheet', 'forgetLine']);
type MoveKey = number | 'none';
const state = new Map<MoveKey, { asked: boolean; saved: boolean; filed: number; wanted: boolean }>();
const of = (move: number | null) => {
    const k: MoveKey = move ?? 'none';
    let s = state.get(k);
    if (!s) {
        s = { asked: false, saved: false, filed: 0, wanted: false };
        state.set(k, s);
        if (state.size > 50) state.delete(state.keys().next().value as MoveKey);
    }
    return s;
};

/** A production-book line was saved in this message (by the AD's own call or the filing). */
export function noteBookSaved(move: number | null): void { of(move).saved = true; }
export function bookSavedIn(move: number | null): boolean { return of(move).saved; }
/** Was the ask sent in this message? Only then is an ad-book block saved (a stray block on a look-only turn is not). */
export function bookAskedIn(move: number | null): boolean { return of(move).asked; }
/** The director's message for this move asked for a book note (set by the loop from `asksForBook`). */
export function markBookWanted(move: number | null): void { of(move).wanted = true; }
export function bookWantedIn(move: number | null): boolean { return of(move).wanted; }
/** Mark the ask as sent (the F10 wrap-up note carries it). */
export function markBookAsked(move: number | null): void { of(move).asked = true; }

/** Job step states that mean "still to come". */
const OPEN_STATES = new Set(['not-started', 'waiting-for-ok']);

/**
 * After a step's result: the ask to add to its hidden note, or null. Asked (only when the director's message asked
 * for a note — `markBookWanted`) when a step that DID something
 * (a change or an approved run, never a look or a notebook call) succeeded, the job has nothing left to run,
 * the book was not written in this message and the ask was not sent yet.
 */
export function bookAskAfterStep(
    move: number | null, tool: string, ok: boolean,
    opts: { lookOnly: boolean; job: { steps: { state: string }[] } | null },
): string | null {
    if (move === null || !ok || opts.lookOnly || MEMORY_TOOLS.has(tool)) return null;
    const s = of(move);
    if (!s.wanted || s.asked || s.saved) return null; // H-RUN-34/78: only when the director asked for a note
    if (opts.job?.steps.some((st) => OPEN_STATES.has(st.state))) return null; // the job's last step asks
    s.asked = true;
    return bookAskNote();
}

/** Room left for filed lines in this message (3 at most per director message). */
export function bookRoomIn(move: number | null): number { return Math.max(0, BOOK_LINES_MAX - of(move).filed); }
export function noteBookFiled(move: number | null, n: number): void { of(move).filed += n; }

export function __resetBookFiling(): void { state.clear(); }
