/* ═══════════════════════════════════════════════════════════════
   AD brain down (H-RUN-100, live 2026-11-11: "All providers failed for llm-chat: openai-llm 429 You have no
   credits remaining" on every turn; the changeClip failure and the 4K status never reached the chat).
     (a) `jobResultLines` — the paid jobs' results since the AD last spoke, as plain app lines, so they reach
         the chat even when no model can answer.
     (b) `outOfCreditsLine` — the brain's credit error in plain words, said loudly.
     (c) `switchedBrainLine` — Brain: Auto (nothing named) moved to another brain the keys reach; the chat
         says which. A named brain never switches (the chat route decides; see open-thought/route.ts).
   PURE (no stores, no keys) — the server route and the client hook both import it.
   ═══════════════════════════════════════════════════════════════ */

/** The makers' own "your account has no money" words (not a busy 429). */
const OUT_OF_CREDITS = /insufficient[_ ]quota|no credits|out of credits|credit balance is too low|exceeded your current quota|insufficient (?:funds|credits|balance)/i;

/** True when a failed brain call means the account ran out of credits (never retry it — it won't come back). */
export function isOutOfCredits(category: string | undefined, text: string): boolean {
    return category === 'insufficient_credits' || OUT_OF_CREDITS.test(text);
}

/** "OpenAI says your credits ran out — add credits at OpenAI or pick another brain in Settings" */
export function outOfCreditsLine(maker: string): string {
    return `${maker} says your credits ran out — add credits at ${maker} or pick another brain in Settings`;
}

/** ai-out-of-credits (owner 2026-11-27): the KNOWN reasons a brain can't answer that won't fix themselves this run. */
export type DeadReason = 'credits' | 'key' | 'access';

/** The plain reason, named for a director: "OpenAI says your credits ran out" / "OpenAI says this key isn't valid" /
 *  "Your OpenAI account can't use GPT-5.5". */
export function deadLine(reason: DeadReason, maker: string, model?: string): string {
    if (reason === 'key') return `${maker} says this key isn't valid`;
    if (reason === 'access') return `Your ${maker} account can't use ${model || 'that model'}`;
    return `${maker} says your credits ran out`;
}

/** "OpenAI is out of credits — using Claude Opus via Anthropic now" (bad key / no access say their own reason). */
export function switchedBrainLine(maker: string, model: string, via: string, reason: DeadReason = 'credits', firstModel?: string): string {
    const why = reason === 'credits' ? `${maker} is out of credits` : deadLine(reason, maker, firstModel);
    return `${why} — using ${brainName(model, via)} now`;
}

const SWITCHED = / — using .+ now$/;

/**
 * ai-fallback-honest C (live: the switch line on EVERY AD step, 7+ in one chat): say it once per chat — again only
 * when it changes (another brain) or after a turn ran on the first brain again (credit back).
 * `lastSaid` = what this chat said last ('' = a turn ran without a switch since; undefined = not known this
 * session → read from the chat's own turns, so a reload doesn't say it again).
 */
export function switchLineToSay(line: string | null | undefined, lastSaid: string | undefined, turns: readonly Turn[]): string | undefined {
    if (!line) return undefined;
    const before = lastSaid ?? [...turns].reverse().map((t) => (t.action as { message?: unknown } | undefined)?.message)
        .find((m): m is string => typeof m === 'string' && SWITCHED.test(m));
    return before === line ? undefined : line;
}

/** H-RUN-102: the brain answering THIS turn, named as the switch line names it ("Gemini 3 Flash via Google"). */
export const brainName = (modelLabel: string, maker: string): string => `${modelLabel} via ${maker}`;

/** H-RUN-102: the system line that tells the AD which brain answers THIS turn (Brain: Auto can change it per turn). */
export function thisTurnBrainLine(name: string): string {
    return `\n\nTHIS TURN'S BRAIN: you are answering as ${name} (the app picked it for this turn; it can change from turn to turn). ` +
        'If anyone asks which AI or model you are, say exactly that. Never name another model or maker as yourself.';
}

interface Turn { role: string; content: string; hidden?: boolean; step?: string; action?: unknown }

const NOTE = /^\[studio\] (\S+) (done|FAILED): ([^\n]*)/;

/**
 * (a) The paid jobs that finished (or failed) since the AD last said anything — one plain line each:
 * "Make a shot — done: New take 3 with LTX 2.5 Fast · fal.ai — 6.0 s on the timeline, cost $0.54." /
 * "changeClip failed: the engine can't do video to video". `isPaid` = the tool spends money (costly).
 */
export function jobResultLines(turns: readonly Turn[], isPaid: (tool: string) => boolean, label: (tool: string) => string = (t) => t): Array<{ message: string; ok: boolean }> {
    const out: Array<{ message: string; ok: boolean }> = [];
    for (let i = turns.length - 1; i >= 0; i--) {
        const t = turns[i];
        // The AD / the director last spoke here, or an app line already showed a result — nothing older is unsaid.
        if (!t.hidden && !t.step && (t.content.trim() || t.action)) break;
        if (t.role !== 'user' || !t.hidden) continue;
        const m = NOTE.exec(t.content);
        if (!m || !isPaid(m[1])) continue;
        const said = m[3].trim().slice(0, 300);
        out.unshift(m[2] === 'done' ? { message: `${label(m[1])} — done: ${said}`, ok: true } : { message: `${label(m[1])} failed: ${said}`, ok: false });
    }
    return out;
}
