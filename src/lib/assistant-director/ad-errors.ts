/**
 * ERROR CLASSIFIER (owner's honesty list #12): every AD tool failure carries a TYPE, not just
 * words, so the AD reacts to the real reason (re-read, ask, fix the input, tell the director a key
 * is missing…) and the record can count failures by kind. The executor stamps the kind where it
 * KNOWS it (unknown tool, bad input, failed change check…); tool messages are classified by
 * their words only as a fallback, and anything unrecognized stays 'tool-failed' — never guessed.
 */
import { isOutOfCredits } from './ad-brain-down';

export type ADErrorKind =
    | 'unsupported'          // no such tool / the app can't do that yet
    | 'bad-params'           // the call's input was wrong
    | 'wrong-target'         // the shot/scene/card it named isn't there
    | 'permission-denied'    // a key, sign-in or plan is missing
    | 'tool-unavailable'     // the right screen/engine/GPU isn't open or connected
    | 'network'              // the engine or network didn't answer
    | 'output-invalid'       // it ran, but the made picture/video/sound didn't land or is broken
    | 'verification-failed'  // it ran, but the app shows the change did NOT happen
    | 'test-switch'          // dev-only forced failure
    | 'not-loaded'           // a real tool, but its department isn't open on this page (AD-T2: listMoreTools first)
    | 'garbled'              // AD-CALL-1: the call named no tool (counted with the garbled tool calls, not as a tool failing)
    | 'stopped'              // the director pressed Stop while it ran (AD-P1)
    | 'ask-director'         // AD-FIX K2 (MT-5): the app's own "ask the director" stop — a choice is waiting, nothing failed
    | 'app-crash'            // AD-CRASH-1: OUR code broke ("is not a function"…) — said plainly + bug-reported (ad-crash-words)
    | 'tool-failed';         // failed for a reason we can't type — said as is

const RULES: [ADErrorKind, RegExp][] = [
    ['network', /\b(network|fetch failed|failed to fetch|timed? ?out|timeout|ECONN\w*|ENOTFOUND|socket|50[0-4]|429|rate.?limit|overloaded|unavailable right now)\b/i],
    ['permission-denied', /\b(api key|no key|missing key|key (is )?(missing|invalid)|sign(ed)? in|401|403|unauthori[sz]ed|forbidden|not allowed|permission|plan limit|over (the|your) (cap|budget))\b/i],
    ['tool-unavailable', /\b(isn'?t open|not open|open (the )?muybridge|not connected|no gpu|isn'?t connected|not available|not ready|no engine)\b/i],
    ['wrong-target', /\b(no (such )?(shot|scene|card|clip|track|row|entry)|there is no|doesn'?t exist|not found|couldn'?t find|can'?t find|no longer there|which one)\b/i],
    ['bad-params', /\b(invalid|must be|expected|required|missing (the )?\w+ (arg|param)|out of range|not a (number|valid))\b/i],
];

/** Fallback: type a tool's own failure message by its words. */
export function classifyFailure(message: string): ADErrorKind {
    // voice-errors-honest (live 2026-11-24): an empty account is a 429 too — it is a money block, never "network"
    // (that kind's retry offer made the AD say "I can retry once for free"). Same words as the brain's own check.
    if (isOutOfCredits(undefined, message) || /\bno credit left\b/i.test(message)) return 'permission-denied'; // + the manifests' own words
    // LTX-LATEST (live 2026-12-10: fal answered LTX-2 19B with 410 and the AD said "fal unreachable"): a model its maker
    // retired is not a network blip — it can't come back, so never "network" (whose next move offers a retry).
    if (/retired by (its maker|fal)|endpoint is deprecated|no longer available|\b(HTTP 410|\(410\))/i.test(message)) return 'tool-unavailable';
    for (const [kind, re] of RULES) if (re.test(message)) return kind;
    return 'tool-failed';
}

/** What the AD should do next, per kind — given to the model with the failure. */
export const NEXT_MOVE: Record<ADErrorKind, string> = {
    'unsupported': 'The app has no such action. If the reply says "Did you mean" and one of those tools does what you meant, call it by its exact key. Otherwise tell the director plainly: "I can\'t do that yet." Do not pretend or improvise a workaround that changes things.',
    'bad-params': 'Your input was wrong. Fix the input once using what the app shows; if you can\'t tell what is right, ask the director.',
    'wrong-target': 'The thing you named isn\'t there. Re-read the app (look tools) to find the right one; if two could match, ask the director which.',
    'permission-denied': 'A key, sign-in or plan limit blocked it. Tell the director exactly what is missing and where to add it (Settings). Do not retry. If the account has no credit left, say that and offer another engine the director\'s keys reach (their pick) — never a retry.',
    'tool-unavailable': 'The needed screen or engine isn\'t open/connected. Tell the director what to open or connect. Do not switch to a different paid engine on your own. If the message says the model was retired by its maker, say exactly that (never "unreachable" or "network") and let the director pick another model.',
    'network': 'The engine or network didn\'t answer. A retry of a paid step is paid again — never call it free; ask the director before retrying a paid step. A step that costs nothing may be retried ONCE.',
    'output-invalid': 'It ran but what it made didn\'t land or is broken. Say so plainly; never say it worked. Ask before trying again (it may cost money).',
    'verification-failed': 'It ran but the app shows the change did NOT happen. Say it didn\'t work; never claim it did.',
    'not-loaded': 'That tool exists, but its department is not open on this page. Call listMoreTools with that department, then call the tool again. Nothing ran and nothing changed.',
    'garbled': 'Your step named no tool, so nothing ran. Send the step again with the exact key of the tool you meant from your list.',
    'test-switch': 'This failure was forced on purpose by a test. Report it truthfully as a failure.',
    'stopped': 'The director pressed Stop while it ran. Do not start it again or carry on unless the director asks.',
    'app-crash': 'This step hit a bug in the app\'s own code — not your input, not the engine. Tell the director in ONE plain line that this step hit a bug, and say what the result says about the bug report. Never quote code or error text. Do not call the same tool again with the same input; carry on with any other part of the ask that does not need it.',
    'ask-director': 'Nothing failed and nothing ran: the director has to choose first. Ask them the question in plain words (no tool names) and stop. Do not call this tool again, and do not guess the answer, until their reply names it.',
    'tool-failed': 'It failed. Say what the message says, plainly. Do not claim any part of it worked.',
};

/** One line for the model's hidden note. */
export function failureNoteLine(kind: ADErrorKind): string {
    return `Failure type: ${kind}. Next move: ${NEXT_MOVE[kind]}`;
}

/** AD-FIX K2 (MT-5 / MT-6): a precheck refusal that is the app's own "Ask the director: …" stop. */
export const isAskDirector = (message: string): boolean => /^Ask the director\b/.test(message.trim());
/** MT-6: what the DIRECTOR reads for that stop — the question, without the brain-only hint naming tools. */
export function askDirectorSay(message: string): string {
    // ad-ask-not-retry FIX 1: a stop that carries its ONE question (Ask: "…") → the director reads only that question.
    const q = /\bAsk: "([^"]+)"/.exec(message);
    if (q) return q[1];
    return message.trim().replace(/^Ask the director:\s*/, '')
        .replace(/\s*Then pass their answer \([^)]*\)\./, '')
        .replace(/\s*—\s*\w+ with sort shows both lists/, '')
        .replace(/\s*Nothing was made or spent\./, ' Nothing was made or spent.');
}

/** voice-fail-reply (owner 2026-11-24, live: "didn't work: Voice routing failed: GPT-4o mini TTS · OpenAI failed: All
 *  providers failed for "text-to-speech": openai-tts: Your OpenAI account has no credit left. …"): the engine's OWN words
 *  only — every "<who> failed:" wrapper, the bridge's provider id and the app's "won't try another engine" tail dropped;
 *  the model's hidden note keeps the full message. ponytail: wrapper words only; a message with no wrapper is unchanged. */
export function plainFailure(message: string): string {
    const m = message.split('\nFailure type:')[0].trim();
    const inner = m.replace(/^(?:[^:\n]{1,80}?\bfailed(?: for "[^"\n]+")?:\s*)+/, '');
    const own = inner !== m ? inner.replace(/^[a-z0-9][\w.-]*:\s+/, '') : inner; // the bridge's "openai-tts:" id, only after a wrapper
    return (own.replace(/\s*StoryTown won't try another engine\.?$/, '').trim() || m);
}
