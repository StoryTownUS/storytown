/**
 * ERROR CLASSIFIER (owner's honesty list #12): every AD tool failure carries a TYPE, not just
 * words, so the AD reacts to the real reason (re-read, ask, fix the input, tell the director a key
 * is missing…) and the record can count failures by kind. The executor stamps the kind where it
 * KNOWS it (unknown tool, bad input, failed change check…); tool messages are classified by
 * their words only as a fallback, and anything unrecognized stays 'tool-failed' — never guessed.
 */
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
    for (const [kind, re] of RULES) if (re.test(message)) return kind;
    return 'tool-failed';
}

/** What the AD should do next, per kind — given to the model with the failure. */
export const NEXT_MOVE: Record<ADErrorKind, string> = {
    'unsupported': 'The app has no such action. If the reply says "Did you mean" and one of those tools does what you meant, call it by its exact key. Otherwise tell the director plainly: "I can\'t do that yet." Do not pretend or improvise a workaround that changes things.',
    'bad-params': 'Your input was wrong. Fix the input once using what the app shows; if you can\'t tell what is right, ask the director.',
    'wrong-target': 'The thing you named isn\'t there. Re-read the app (look tools) to find the right one; if two could match, ask the director which.',
    'permission-denied': 'A key, sign-in or plan limit blocked it. Tell the director exactly what is missing and where to add it (Settings). Do not retry.',
    'tool-unavailable': 'The needed screen or engine isn\'t open/connected. Tell the director what to open or connect. Do not switch to a different paid engine on your own.',
    'network': 'The engine or network didn\'t answer. You may retry ONCE only if it costs nothing; for a paid step, ask the director first.',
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
    return message.trim().replace(/^Ask the director:\s*/, '')
        .replace(/\s*Then pass their answer \([^)]*\)\./, '')
        .replace(/\s*—\s*\w+ with sort shows both lists/, '')
        .replace(/\s*Nothing was made or spent\./, ' Nothing was made or spent.');
}
