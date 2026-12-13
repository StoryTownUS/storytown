/* ═══════════════════════════════════════════════════════════════
   Assistant Director — the work loop (shared, React-free)
   ───────────────────────────────────────────────────────────────
   Like a crew member, not a one-shot chatbot:
     ask the model → if it pulls a reversible lever, run it, hand the
     result back as a hidden "[studio]" note, and let it continue;
     stop when it just talks, when a costly lever needs the director's
     OK (the approval card), or after MAX_STEPS.
   One implementation used by the app hook AND the live test harness,
   so what is tested is what ships.
   ═══════════════════════════════════════════════════════════════ */

import { approvalModeNow } from './ad-approval-mode';
import { classifyFailure, failureNoteLine, plainFailure, askDirectorSay } from './ad-errors';
import { jobOf, unfinishedLine, jobLine } from './ad-job';
import { currentADMove } from '@/lib/undo/ad-step-undo';
import { stopMessage, stopNote, type DoneStep } from './ad-stop';
import type { ADNotebookMemo, ADToolCall, ADToolResult } from './ad-types';
import { executeADTool, type ADExecuteOutcome } from './ad-executor';
import { ELEVEN_VOICES, OPENAI_VOICES } from '@/lib/house-voices';
import { asCalled } from './ad-types';
import { readADAction } from './ad-protocol';
import { takeBookLines, bookAskAfterStep, bookAskedIn, bookRoomIn, noteBookFiled, noteBookSaved, asksForBook, markBookWanted, approvesOfferedNote } from './ad-notebook-filing';
import { askWithBusyRetry, retryLine } from './ad-model-retry';
import { getADTool } from './ad-tools';
import { buildScriptMap, scriptMapText, linesFromPlainText } from './ad-script-reader';
import {
    checkReply, receiptsSinceDirector, earlierReadsUnchanged, sendBackNote, claimReadNote, giveUpMessage, verdictStep, verdictDetail, sentencesOf, straightQuotes, isClaim, claimsRunning, presentsMakeUnderway, askLeadIn,
    isPromise, endsOnBareStep, LOOK_ONLY_TOOLS, fakeResultsIn, asksAboutBell, NOT_DONE_LINE, receiptText, type ADReceipt, type HonestyVerdict, type NowFacts,
} from './ad-honesty';
import { IMAGE_TOOLS, VIDEO_TOOLS } from './ad-budget';
import { splitThinking } from './ad-thinking';
import { gateStoryQuestions, mannersStep, isDirectJob } from './ad-manners';
import { unprovenClaim, unprovenShown, proofReadShown, countFromRead, notDoneFor, pictureCardMiss, pictureCardLine, PICTURE_CARD_NOTE, type ClaimMiss } from './ad-claim-proof';
import { READ_ONLY } from './ad-change-check';
import { mayNameAShot } from './ad-shot-frames';
import { gatherAppFacts, wordsVsArgs, staleShotClaim, plainToolKeys, plainStepTalk, dropIdTalk, dropAdInstructions, shotEnginesNow, isCurrentEngineClaim, checkGrounded } from './ad-honesty-grounded';
import { LINE_READ_PAID } from './ad-voice-tools';
import { startFromAskedIn } from './ad-muybridge-tools';
import { recordAD } from './ad-recorder';
import { primeBinNames, plainNamesNow, shownText } from './ad-plain-names';
import { readStepLine } from './ad-read-lines';
import { LOOK_MARK, dropClosingQuestion } from './ad-look-step';
import { xrayStep, xrayDone } from '@/lib/xray/track'; // X-Ray markers (dev-only, xray/reports/job5-tracker-spots.md)

/** How many steps the AD may take for one message before checking back. Owner 2026-10-30: 8 was too short for real
 *  jobs (covering one scene = ~25 steps: read, lines, room, each person, each camera, check). 30 = the AD undo depth
 *  (lib/undo/ad-step-undo.ts), so every step of one reply can still be undone. Spending still stops for a yes; the
 *  Stop button still ends it at any time. */
/** GPU BILLING TRUTH (2026-11-14): a cloud GPU rental exists right now → the honesty check holds "not billed yet". */
export async function gpuRentedNow(): Promise<boolean> {
    const s = (await import('@/lib/cloud-gpu/cloud-gpu')).useCloudGpuStore.getState();
    return !!(s.rental || s.training); // either GPU (shots / training) bills
}
/** The live facts the honesty check holds a reply against (the same stores WHAT'S HAPPENING NOW reads). */
/** `directorWords` (KR-4): the director's latest message — talk about the Bell is then the asked job, never a detour. */
/** `toolText` (AD-FIX H2): this message's tool notes in full — with `directorWords`, the app's facts ride along (`app`). */
export async function nowFacts(directorWords?: string, toolText = ''): Promise<NowFacts> {
    const { useErrorLogStore, kindOf, bellForAD } = await import('@/stores/error-log-store');
    await import('@/lib/bell-recheck').then((m) => m.recheckBell()).catch((e) => console.error('[AD] Bell re-check failed', e));
    return {
        gpuRented: await gpuRentedNow(),
        // H10/KF-17 + KR-3: this project's (and app-wide) lines only, never a resolved one.
        unreadReds: bellForAD(useErrorLogStore.getState().entries).filter((e) => !e.read && kindOf(e) === 'error').map((e) => e.message),
        bellLines: bellForAD(useErrorLogStore.getState().entries).filter((e) => !e.read && (kindOf(e) === 'error' || kindOf(e) === 'warning')).map((e) => e.message),
        ...(directorWords !== undefined ? { askedAboutBell: asksAboutBell(directorWords), app: await gatherAppFacts(directorWords, toolText) } : {}),
        jobs: Object.values((await import('@/stores/job-status-store')).useJobStatus.getState().jobs).filter((j) => j.phase !== 'failed').map((j) => j.what),
    };
}
export const MAX_STEPS = 30;
/**
 * A dropped document up to this size goes to the AD whole (a short piece, ~10 pages).
 * Anything longer goes as a MAP (scene list) and the AD opens scenes with readScene —
 * so a 96-page feature isn't re-sent on every step (the owner, 2026-10-17).
 */
export const INLINE_DOC_CHARS = 20_000;
/** Longest step result handed back to the model in one note; longer is cut WITH a marker. */
export const STUDIO_NOTE_MAX = 6_000;
/** A hidden note longer than this is folded to its first line once the director has moved on. */
export const FOLD_OVER_CHARS = 1_500;

export interface ADLoopTurn {
    role: 'user' | 'assistant';
    content: string;
    hidden?: boolean;
    step?: string;
    stepDetail?: string;
}

export interface ADLoopIO {
    /** Ask the model with the current thread; returns its raw reply. */
    askModel: () => Promise<string>;
    /** Append to the shared thread. */
    addTurn: (turn: ADLoopTurn) => void;
    /** A costly lever needs the director's OK — show the card. */
    onApproval: (outcome: Extract<ADExecuteOutcome, { status: 'needs-approval' }>, leadIn: string) => void;
    /** Side effects of a finished step (e.g. navigation). */
    onResult?: (res: ADToolResult) => void;
    /**
     * The whole thread as it is now (the honesty check reads this message's tool results,
     * including an approved run that happened before the loop resumed). Without it the loop
     * checks against the steps it ran itself.
     */
    getTurns?: () => readonly ADLoopTurn[];
    /** Stop pressed? Checked in CODE between every step (ad-stop.ts). */
    shouldStop?: () => boolean;
    /**
     * The page the director is on NOW (AD-T2), read fresh at every step. When given, a tool the
     * model calls must be in that page's set (+ departments opened with listMoreTools this request).
     * askModel builds the catalog from the same page, so what the AD sees = what it may call.
     */
    currentPage?: () => string | null | undefined;
    /**
     * AD-S1: the wait before re-asking a BUSY model (ad-model-retry). Default = a real wait that ends
     * early on Stop. Tests pass a fake so no real time passes.
     */
    wait?: (ms: number) => Promise<void>;
    /** H-RUN-102: the brain that answered the last ask ("Gemini 3 Flash via Google", the route's X-AD-Brain) — the
     *  honesty check holds back a reply that names another AI as itself. Unknown → that check is skipped. */
    brain?: () => string | undefined;
    /** H-RT-17 (2026-11-13): the plain line that ends this turn when the director is now in ANOTHER project (an
     *  openProject in this job), else null. The old turn never asks the model again after the switch. */
    projectLeft?: () => string | null;
}

export type ADLoopStop = 'talked' | 'needs-approval' | 'max-steps' | 'stopped' | 'repeated-failure';

/** AD-S1 C: the same tool + same arguments failing with the same error this many times in one message stops the loop. */
export const SAME_FAILURE_LIMIT = 3;
/** AD-S1 B: the hidden note that hands a garbled call back to the AD (one per director message). */
export const GARBLED_MARK = '[studio:garbled]';

export function garbledNote(reason: string): string {
    return `${GARBLED_MARK} Your tool call wasn't readable: ${reason}. Nothing ran. Send it again: exactly ONE ad-action block ` +
        'as the last thing in your reply, with valid JSON { "tool": "<toolKey>", "args": { ... } }.';
}
/** What the director reads after a SECOND garbled call in one message — the real reason, nothing generic. */
export function garbledGiveUpMessage(reason: string): string {
    return `I meant to take a step, but my instruction to the app came out unreadable twice, so nothing was done. ` +
        `What went wrong: ${reason}. Tell me again what you want and I'll write the step fresh.`;
}
/** What the director reads when the same call kept failing the same way. */
export function sameFailureMessage(label: string, reason: string): string {
    return `I stopped: "${label}" failed ${SAME_FAILURE_LIMIT} times with the same request and the same answer, ` +
        `so trying it again won't help. The reason each time: ${reason}`;
}

/** Key for "same tool + same arguments + same error" (argument order doesn't matter). */
export function sameFailureKey(call: ADToolCall, message: string): string {
    const stable = (v: unknown): unknown => {
        if (Array.isArray(v)) return v.map(stable);
        if (v && typeof v === 'object') {
            return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, stable((v as Record<string, unknown>)[k])]));
        }
        return v;
    };
    return `${call.tool}\u0000${JSON.stringify(stable(call.args ?? {}))}\u0000${message}`;
}
/** Failure counts for the current director message (keyed by the AD move; an approved card resumes the same move). */
/** ad-ask-not-retry FIX 1: `asked` = tool → the question its "ask the director" stop gave in this message (limit 1 per tool). */
let sameFailures: { move: number | null; counts: Map<string, number>; asked: Map<string, string> } = { move: null, counts: new Map(), asked: new Map() };

/** The short "working" line the director sees for a step. */
export function stepLine(tool: string, res: ADToolResult): string {
    const label = getADTool(tool)?.label ?? tool;
    // AD-F15: the director's words (`say`: "Shot 1", a Bin item's name) when the tool gave them; the model keeps `message`.
    const text = shownText(res);
    // AD-FIX K2 (MT-5/MT-6): the app's own "ask the director" stop = a choice waiting, in plain words (no tool keys).
    if (!res.ok && res.errorKind === 'ask-director') return `${label} · waiting for your choice: ${plainToolWords(text)}`;
    // FIX S1 (KC14-1): a finished read shows ONLY its plain line (the executor's `say`, ad-read-lines) — no raw read text.
    if (res.ok && getADTool(tool)?.reads) return plainToolWords(res.say ?? readStepLine(tool, {}, res) ?? text);
    // AD-FIX L1 (check 8): a refusal the director reads names no tool ("Re-read with readProject …" → its plain label).
    return res.ok ? `${label} · ${dropAdInstructions(text)}` : `${label} · didn't work: ${plainToolWords(plainFailure(text))}`; // G-17: the label already says which step; voice-fail-reply: no wrapper repeats
}

/** The hidden note that hands a step's result back to the model. */
export function studioNote(tool: string, res: ADToolResult): string {
    let data = '';
    if (res.data !== undefined) {
        // A reading tool's text goes as plain text (no JSON escaping), so a scene part fits whole.
        const d = res.data as { text?: unknown; map?: unknown } | null;
        const json = d && typeof d === 'object' && (typeof d.text === 'string' || typeof d.map === 'string')
            ? `${JSON.stringify({ ...d, text: undefined, map: undefined })}\n${String(d.map ?? d.text)}`
            : JSON.stringify(res.data);
        // Never cut silently: the AD must know it didn't see everything (it checks its own work).
        // openSkill (owner 2026-11-24): a skill page is never cut — its size is held by SKILL_PAGE_LIMIT (ad-skill-attach).
        data = json.length > STUDIO_NOTE_MAX && tool !== 'openSkill'
            ? `\n${json.slice(0, STUDIO_NOTE_MAX)}\n(cut: ${json.length - STUDIO_NOTE_MAX} more characters not shown — ask for a smaller piece if you need them)`
            : `\n${json}`;
    }
    // A failure carries its TYPE + the next move for that type (honesty list #12, ad-errors.ts).
    const why = res.ok ? '' : `\n${failureNoteLine(res.errorKind ?? classifyFailure(res.message))}`;
    return `[studio] ${tool} ${res.ok ? 'done' : 'FAILED'}: ${res.message}${why}${data}`;
}

/**
 * What the model actually receives, built from the thread. Folding (like a coding agent's
 * context compaction): once the director has sent a NEW message, every older hidden studio
 * note longer than FOLD_OVER_CHARS (a scene read, a dropped document, a big result) is
 * replaced by its first line plus a note that it was folded away. The AD keeps the facts
 * (what it read, what landed) and can re-open anything with readScene. Step lines are
 * UI-only and never sent. Nothing in the visible chat changes.
 */
export function foldForModel(turns: ADLoopTurn[]): { role: 'user' | 'assistant'; content: string }[] {
    const sent = turns.filter((t) => !t.step);
    let lastDirector = -1;
    sent.forEach((t, i) => { if (t.role === 'user' && !t.hidden) lastDirector = i; });
    return sent.map((t, i) => {
        // FIX R1 (KC13-4): a tool result from an EARLIER director message may be out of date (check 12's engine list
        // answered check 13's question) — marked so the brain prefers this message's fresh read.
        const old = t.hidden && i < lastDirector && !!noteTool(t.content) ? `\n${EARLIER_MARK}` : '';
        if (t.hidden && i < lastDirector && t.content.length > foldLimitFor(noteTool(t.content))) {
            const first = t.content.split('\n')[0].slice(0, 400);
            return {
                role: t.role,
                content: `${first}\n(folded away to save room — ${t.content.length} characters; open it again with readScene / scriptMap if you need the words)${old}`,
            };
        }
        if (old) return { role: t.role, content: `${t.content}${old}` };
        // KR5-6 (Klotho rerun 5): an EARLIER director request whose work step already succeeded is marked done, so a
        // project switch (or any later turn) never replays it ("Make a new project called …" → a second createProject).
        if (t.role === 'user' && !t.hidden && i < lastDirector) {
            const done = doneWorkAfter(sent, i);
            if (done.length) return { role: t.role, content: `${t.content}\n(ALREADY DONE earlier — ${done.join(', ')} succeeded for this request; never do it again.)` };
            const moved = projectMadeAway(sent, i);
            if (moved) return { role: t.role, content: `${t.content}\n(ALREADY DONE earlier — ${doneProjectMark(moved)}; its job went on in that project's chat. Never make it again.)` };
        }
        return { role: t.role, content: t.content };
    });
}

/** FIX R1 (KC13-4): the mark on every tool result from an earlier director message (foldForModel). */
export const EARLIER_MARK = '(earlier — may be out of date; the fresh read of this message comes after the director\'s latest words — answer from that)';

/** FIX R1 (KC13-4, Klotho check 13: "Which engines can make shot 1A?" answered from check 12's stale tool row, no read):
 *  a QUESTION about the app's current facts → the FREE reads the app runs itself before the AD answers (as FIX O1 does
 *  for the Bible). Engines usable / waits → the engine list for that shot; takes / versions / current engine or settings
 *  → the timeline; cards needing pictures → the Bible list. A job ("Make …", "Set …") is no question. Pure (tested).
 *  ponytail: word rules — a new kind of state question = a line here + a test line. */
const STATE_ASK = /\?\s*$|^\s*(?:please\s+)?(?:which|what|how|is|are|does|do|did|can|could|show|list|tell me|check)\b/i;
const JOB_FIRST = /^\s*(?:please\s+)?(?:make|remake|redo|render|generate|create|set|switch|change|use|put|send|move|delete|add)\b/i;
export function appStateReads(words: string): ADToolCall[] {
    const w = words.trim();
    if (!w || !STATE_ASK.test(w) || JOB_FIRST.test(w)) return [];
    const shot = /\bshot\s+(\d+[A-Z]{1,2})\b/i.exec(w)?.[1] ?? /\b(\d+[A-Z])\b/.exec(w)?.[1];
    const forShot = shot ? { forShot: shot.toUpperCase() } : {};
    const waitAsk = /\bhow long\b|\busually take\b|\bwait\b/i.test(w);
    const calls: ADToolCall[] = [];
    if ((shot && /\b(?:engines?|models?)\b/i.test(w) && /\b(?:can|could|usable|available|ready|list|options?|works?|fit)\b/i.test(w)) || waitAsk) calls.push({ tool: 'listVideoEngines', args: forShot });
    if ((/\b(?:takes?|versions?)\b/i.test(w) && !waitAsk) || /\b(?:set to|current(?:ly)?|settings?|resolution|start from|on which engine|what engine)\b/i.test(w)) calls.push({ tool: 'readTimeline', args: {} });
    const pictureNeed = /\bneeds? (?:a |their |its )?pictures?\b|\bmissing (?:a )?pictures?\b|\bwithout (?:a )?pictures?\b|\bstill need\b/i.test(w);
    // storyboard-doors-1: the Storyboard named, or SHOTS with pictures / takes / frame shape → the board's own read.
    // A how-to ("can I make a shot with no picture?") is no state question.
    const board = (/\bstoryboard\b/i.test(w) || (/\bshots?\b/i.test(w) && /\b(?:pictures?|images?|stills?|frame shape|approved)\b/i.test(w)))
        && /\b(?:which|how many|list|need|needs|missing|without|have|has|current|approved)\b/i.test(w) && !/\b(?:can|could|how do|how can) (?:i|we)\b/i.test(w);
    if (board) calls.push({ tool: 'readStoryboard', args: {} });
    if (pictureNeed && !/\bshots?\b/i.test(w)) calls.push({ tool: 'bibleStatus', args: {} });
    // ad-proof-reads (G-12, 2026-11-24: "how many tool cards does Shot 1A have?" → a guess, then "please ask again"):
    // the COUNT_READS nouns asked as a count / list → the read that proves it, run by the app before the AD answers.
    const many = /\b(?:how many|what|which|list|count)\b/i;
    if (!pictureNeed && (/\btool cards?\b/i.test(w) || /\bcards? (?:on|for|of) (?:shot\s+\d|the canvas)/i.test(w) || (shot && many.test(w) && /\bcards?\b/i.test(w)))) calls.push({ tool: 'readToolCards', args: {} });
    if (/\bhow many (?:[\w-]+\s+){0,2}?(?:clips?|shots?|timelines?|tracks?)\b/i.test(w)) calls.push({ tool: 'readTimeline', args: {} });
    if (/\b(?:in|on) the bin\b|\bbin items?\b/i.test(w) && many.test(w)) calls.push({ tool: 'listBin', args: {} });
    if (!pictureNeed && /\bhow many (?:[\w-]+\s+){0,2}?(?:characters?|locations?|props?)\b/i.test(w)) calls.push({ tool: 'bibleStatus', args: {} });
    // shot plan Step 8: who is in a shot ("Is everyone in 1A?") → the lined script of its scene (who each shot holds).
    const whoIn = shot && (/\b(?:who|whom|everyone|everybody|anyone|nobody|no one|all (?:of them|two|three|four|five|six)|first frame|off[- ]?frame|in (?:the )?(?:frame|cast))\b/i.test(w) || new RegExp(`\\b(?:is|are)\\b.*\\bin (?:shot )?${shot}\\b`, 'i').test(w));
    if (whoIn) calls.push({ tool: 'readCoverage', args: { scene: /^\d+/.exec(shot)![0] } });
    return calls.filter((c, i) => calls.findIndex((x) => x.tool === c.tool) === i); // one read per tool
}

/** AD-FIX K1 (KC6-4): the done mark the brain's history carries for a finished "new project" request. */
export const doneProjectMark = (name: string) => `[done: new project '${name}' made]`;
/** AD-FIX K1 (KC6-4 / KR5-6: back in Rerun 4's chat, "Open the project Klotho Rerun 5" → the brain called createProject
 *  from the old "make a new project called Klotho Rerun 5"). The AD's own createProject moves its job into the NEW
 *  project's chat (followJobProject), so its done note never lands here: the chat left behind holds the AD's createProject
 *  call and NO createProject note after it (a failure or a "Not now" stays here). That request is done — the project's
 *  name, else undefined. ponytail: a card still waiting when the director wrote again reads as done too (a rare edge). */
export function projectMadeAway(sent: readonly ADLoopTurn[], i: number): string | undefined {
    let name: string | undefined;
    for (let k = i + 1; k < sent.length && !(sent[k].role === 'user' && !sent[k].hidden); k++) {
        if (/^\[studio\] createProject\b/.test(sent[k].content)) return undefined;
        if (sent[k].role !== 'assistant' || !sent[k].content.includes('createProject')) continue;
        const a = readADAction(sent[k].content);
        if (a.kind === 'action' && a.call.tool === 'createProject') name = String(a.call.args?.name ?? '').trim() || 'Untitled';
    }
    return name;
}

/** The work tools (not reading tools) that succeeded between director message `i` and the next one. */
function doneWorkAfter(sent: readonly ADLoopTurn[], i: number): string[] {
    const out: string[] = [];
    for (let k = i + 1; k < sent.length && !(sent[k].role === 'user' && !sent[k].hidden); k++) {
        const m = /^\[studio\] (\w+) done:/.exec(sent[k].content);
        const mark = /\[done: [^\]]+\]/.exec(sent[k].content)?.[0]; // AD-FIX K1: the step's own done words when it has them
        const said = m ? mark ?? m[1] : '';
        if (m && !getADTool(m[1])?.reads && !LOOK_ONLY_TOOLS.has(m[1]) && !out.includes(said)) out.push(said);
    }
    return out;
}

/** KR5-12 (check 12): a tool key in the AD's visible words ("readTechScript reads…") → its plain label. */
export const plainToolWords = (text: string): string => dropIdTalk(dropAdInstructions(plainStepTalk(plainToolKeys(text, (k) => getADTool(k)?.label)))); // GUARD Q2 (KC12-5): no id talk; FIX R1 (KC13-7): no AD-only instruction

/** The tool a studio note reports ("[studio] listModels done: …" → "listModels"), or undefined. */
export function noteTool(content: string): string | undefined {
    return /^\[studio\] (\w+) (?:done|FAILED):/.exec(content)?.[1];
}

/**
 * The fold limit for one studio note: FOLD_OVER_CHARS, unless the tool keeps a larger table whole
 * (ADTool.foldOverChars — e.g. listModels, whose shelf the AD transcribes for the director; folding it
 * made the AD read the same shelf twice, Axon's grid check 2026-11-07).
 */
export function foldLimitFor(tool: string | undefined): number {
    const own = tool ? getADTool(tool)?.foldOverChars : undefined;
    return typeof own === 'number' && own > FOLD_OVER_CHARS ? own : FOLD_OVER_CHARS;
}

/** The detail behind a step line — a readable summary of what the step returned. */
export function stepDetail(res: ADToolResult): string | undefined {
    if (res.data === undefined) return undefined;
    try {
        const text = JSON.stringify(res.data, null, 2);
        return text.length > 2000 ? text.slice(0, 2000) + '\n…' : text;
    } catch {
        return undefined;
    }
}

/** "Thought for 9s" / "Thought briefly" — how long the model took on one step. */
export function thoughtLine(ms: number): string {
    const s = Math.round(ms / 1000);
    return s < 2 ? 'Thought briefly' : `Thought for ${s}s`;
}

/**
 * Record a finished step in the thread (visible line + hidden note for the model).
 * `withinBudget` is set when a project cap PRE-APPROVED the call: the money line
 * ('Within your $X project budget — $Y left') rides the step, so a run the cap
 * covered is never a silent green — the director sees why it did not ask.
 */
/** The notebook line a tool result carries (ad-notebook-tools), only on success. */
export function notebookMemoOf(res: ADToolResult): ADNotebookMemo | undefined {
    if (!res.ok || !res.data || typeof res.data !== 'object') return undefined;
    const m = (res.data as { notebookMemo?: ADNotebookMemo }).notebookMemo;
    return m && (m.kind === 'saved' || m.kind === 'propose') ? m : undefined;
}

/** Live 2026-12-08 failure b ("Which card? … none is open on screen" right after the AD added it): the card id an add-tool
 *  just made, from its RESULT — kept on the step so later turns act on it by id. Pure (tested). */
export function madeCardOf(tool: string, res: ADToolResult): string | undefined {
    const id = res.ok && /^add/.test(tool) ? (res.data as { cardId?: unknown } | undefined)?.cardId : undefined;
    return typeof id === 'string' && id ? id : undefined;
}

/** The app's loud line for a change the director did not ask for. Pure (tested). */
export function unaskedLine(what: string): string {
    return `⚠ Not asked for: ${what}. Undo takes back this whole step (same as Ctrl+Z).`;
}

export function recordStep(
    io: Pick<ADLoopIO, 'addTurn' | 'onResult'>,
    call: ADToolCall,
    res: ADToolResult,
    withinBudget?: string,
): void {
    const line = stepLine(call.tool, res);
    const memo = notebookMemoOf(res);
    const move = currentADMove();
    // AD-M3 M-2: a production-book line saved in this message → the job already wrote the book (no ask).
    if (memo?.kind === 'saved' && memo.notebook === 'production') noteBookSaved(move);
    // AD-M3 M-2: the job is finished and it DID something → ONE ask, riding on this step's note (no extra AI call):
    // the AD's closing reply carries the decisions in an ad-book block (fileBookLines saves them).
    const ask = bookAskAfterStep(move, call.tool, res.ok, { lookOnly: LOOK_ONLY_TOOLS.has(call.tool), job: jobOf(move) });
    io.addTurn({
        role: 'assistant',
        content: '',
        step: withinBudget ? `${line} · ${withinBudget}` : line,
        // FIX S1 (KC14-1): a read's raw data (ids, prices) never opens under its row — it stays in the AD record.
        stepDetail: getADTool(call.tool)?.reads ? undefined : stepDetail(res),
        // AD-M2a: the app's own "Saved · Undo" / "Yes · No" line rides on the step, from the RESULT (never the reply).
        ...(memo ? { notebookMemo: memo } : {}),
        ...(madeCardOf(call.tool, res) ? { madeCards: [madeCardOf(call.tool, res)!] } : {}),
    });
    // Owner rule 2026-11-11: a change outside the request is said LOUDLY by the app (shown even with work steps
    // hidden) with ONE Undo — the same Ctrl+Z door, so the whole step goes back.
    if (res.ok && res.unasked) io.addTurn({ role: 'assistant', content: '', step: unaskedLine(res.unasked), ...{ appLine: true, undoOffer: true } });
    io.addTurn({ role: 'user', hidden: true, content: ask ? `${studioNote(call.tool, res)}\n${ask}` : studioNote(call.tool, res) });
    io.onResult?.(res);
}

/**
 * AD-M3 M-2: save the decision lines of a reply's ad-book block to the production book — only when the app asked
 * for them in this message (a stray block on a look-only turn saves nothing), at most 3 per message, never a line
 * already in the book. Each goes through the executor and the SAME tool the AD calls (rememberInProductionBook),
 * so the "Saved · Undo" line, the action log and the misfile rule (→ director-sheet Yes/No) all apply.
 */
export async function fileBookLines(io: Pick<ADLoopIO, 'addTurn' | 'onResult'>, lines: readonly string[], move: number | null = currentADMove()): Promise<number> {
    if (!lines.length || !bookAskedIn(move)) return 0;
    const [{ useADNotebookStore, ensureNotebooks, sameLineText }, { currentNotebookScope }] = await Promise.all([
        import('./ad-notebooks'), import('./ad-notebook-tools'),
    ]);
    const scope = await currentNotebookScope();
    await ensureNotebooks(scope);
    const inBook = () => useADNotebookStore.getState().lines.filter((l) => l.notebook === 'production').map((l) => l.text);
    let filed = 0;
    for (const text of lines.slice(0, bookRoomIn(move))) {
        if (inBook().some((t) => sameLineText(t, text))) continue; // already in the book: the AD reads it every message
        const call: ADToolCall = { tool: 'rememberInProductionBook', args: { text } };
        const outcome = await executeADTool(call);
        filed += 1;
        if (outcome.status === 'done') recordStep(io, call, outcome.result);
        else io.addTurn({ role: 'assistant', content: '', step: `Production book · not saved: '${text}' is waiting for your OK` });
    }
    noteBookFiled(move, filed);
    return filed;
}

/** The hidden note that hands a dropped document to the AD — read first, talk, then offer. */
export function documentNote(fileName: string, text: string): string {
    const whole = text.length <= INLINE_DOC_CHARS;
    const body = whole
        ? '--- DOCUMENT ---\n' + text
        : '--- MAP OF THE DOCUMENT (not the words) ---\n' + scriptMapText(buildScriptMap(linesFromPlainText(text))) +
          '\n--- END OF MAP ---\n' +
          `The document is long (${text.length} characters), so you got its MAP. Open the scenes you need with ` +
          `readScene (from="dropped", fileName="${fileName}") — e.g. the opening (scene 0, the title page) and a few ` +
          'scenes to judge it — or search it with findInScript. Do NOT ask for the whole text.';
    return (
        `[studio] The director dropped a document: "${fileName}". ${whole ? 'Its text is below.' : 'Its map is below.'} ` +
        // AD-FIX F4 (KR-18): a file attached with NO words is not a request to review it — a free short reply.
        'If the director sent it with NO words of their own: say only what the file is in ONE short line (the kind ' +
        'of piece and its length — e.g. "a screenplay, 3 pages") and ask ONE question: bring it in, or just read it? ' +
        'Do NOT read it out, summarise it, review it, or list its scenes, characters or typos until they ask. ' +
        'When they ask about it (or wrote words with it): answer what they asked — what it is, what is off (a blank ' +
        'title page, typos — offer to fix those later, in the script, only if they say so). ' +
        'If it is a SCREENPLAY: look at the project with readProject, then offer to bring it into the ' +
        "Writer's Room with importScreenplay (fileName = the name above) — the app breaks it down from " +
        'there. Say which: REPLACE this project\'s script (mode "replace", the default — when they say replace, ' +
        're-import or "as the script") or a NEW project (mode "new"), and say the same thing the card says. ' +
        'NEVER write scenes or shots yourself from a screenplay. ' +
        "Ask ONE question and don't import until they say yes. " +
        'After it comes in, CHECK what landed (the studio note tells you the project name, scenes and shots — ' +
        'use ITS numbers, never your own count): ' +
        'if the name is a placeholder like "SCRIPT TITLE", say so and offer a real title from the story ' +
        '(renameProject). Then be a script partner: offer what you could look at next — the typos you noticed, ' +
        'whether everything is shootable (runFilmCheck), or anything they want to work on. ' +
        'Offer; never change the script without a yes.\n\n' +
        body
    );
}

/** How many times a caught reply is sent back to the model before the app answers itself. */
export const HONESTY_RETRIES = 1;

/** Redos the APP offers after the AD's eye finds a picture that doesn't match (owner 2026-10-30: "the AD needs
 *  to say it… bring it to the attention of the user, and if the user says yes redo it"). One card per wrong
 *  picture, in order; the problem is said in plain words on the card. Code, not the model's choice. */
export type RedoOffer = { call: ADToolCall; lead: string };
let redoOffers: RedoOffer[] = [];
export function clearRedoOffers(): void { redoOffers = []; }
export function nextRedoOffer(): RedoOffer | undefined { return redoOffers.shift(); }
/** A Redo card is still queued (AD-F10: a media wrap-up waits for the end of the batch). */
export function hasRedoOffers(): boolean { return redoOffers.length > 0; }
export async function offerNextRedo(io: Pick<ADLoopIO, 'onApproval'>): Promise<boolean> {
    for (let o = nextRedoOffer(); o; o = nextRedoOffer()) {
        const out = await executeADTool(o.call, { mustAsk: true }); // never pre-approved: the director says yes on the card
        if (out.status === 'needs-approval') { io.onApproval(out, o.lead); return true; }
    }
    return false;
}

/** Shot plan Step 8: words that say who is in a shot are checked against the shot before they are shown. Nothing this turn
 *  says it → the app runs its own free read (appStateReads), then judges. A false sentence is held and the app's own line
 *  takes its place (a step row + the record say so). No AI call; a true sentence is untouched. */
export async function holdShotFrames(
    text: string, director: string, receipts: () => readonly ADReceipt[],
    io: Pick<ADLoopIO, 'addTurn' | 'onResult' | 'currentPage'>,
): Promise<string> {
    if (!mayNameAShot(text)) return text;
    const app = await gatherAppFacts(director, '');
    if (!app.shotFrames) return text;
    const readShots = new Set<string>(), tried = new Set<string>();
    for (let n = 0; n < 30; n++) {
        const miss = unprovenClaim(text, receipts(), { cardOpen: true, director, frames: app.shotFrames, people: Object.keys(app.cardVoices ?? {}), readShots });
        if (miss?.kind !== 'shot-frame' || !miss.shot || !miss.line) break;
        if (miss.unread && !tried.has(miss.shot)) {
            tried.add(miss.shot);
            for (const call of appStateReads(`Who is in shot ${miss.shot}?`)) {
                const out = await executeADTool(call, io.currentPage ? { onPage: { page: io.currentPage() } } : {});
                if (out.status === 'done') recordStep(io, call, out.result);
                if (out.status === 'done' && out.result.ok) readShots.add(miss.shot);
                else console.error('[AD] the app\'s own read of the shot did not run', miss.shot, out.status === 'done' ? out.result.message : out.status);
            }
            continue;
        }
        const reason = `The reply ${miss.what}.`;
        recordAD('honesty-catch', { kind: 'no-proof', sentence: miss.sentence, reason, shot: miss.shot, appLine: miss.line, reply: text, receipts: [...receipts()], attempt: 1, gaveUp: false });
        const held: HonestyVerdict = { ok: false, kind: 'no-proof', proof: miss, sentence: miss.sentence, receipts: [...receipts()], reason };
        io.addTurn({ role: 'assistant', content: '', step: verdictStep(held), stepDetail: verdictDetail(held, text) });
        const line = text.includes(miss.line) ? '' : miss.line, before = text;   // one line per shot, however many sentences it replaces
        text = text.replace(miss.sentence, () => line).replace(/[ \t]{2,}/g, ' ').trim();
        if (text === before) return `${miss.line}`;   // the sentence could not be cut out whole: only the app's line is shown
    }
    return text;
}

export async function runADLoop(io: ADLoopIO): Promise<ADLoopStop> {
    // A redo the app offered is still waiting (the director just answered the one before) → offer it first.
    if (redoOffers.length && await offerNextRedo(io)) return 'needs-approval';
    // The loop's own copy of what it added — the honesty check's fallback when getTurns is absent.
    const mine: ADLoopTurn[] = [];
    // AD-F9: the director never sees an internal id — a Bin item is named by its name (ad-plain-names).
    await primeBinNames();
    const add = (turn: ADLoopTurn) => {
        const shown = turn.hidden ? turn : {
            ...turn,
            content: turn.step ? plainNamesNow(turn.content) : plainToolWords(plainNamesNow(turn.content)),
            ...(turn.step ? { step: plainNamesNow(turn.step) } : {}),
        };
        mine.push(shown);
        io.addTurn(shown);
    };
    const thread = (): readonly ADLoopTurn[] => (io.getTurns ? io.getTurns() : mine);
    const label = (tool: string) => getADTool(tool)?.label ?? tool;
    let caught = 0;
    const done: DoneStep[] = [];
    const halt = (): ADLoopStop => {
        add({ role: 'assistant', content: stopMessage(done) });
        add({ role: 'user', hidden: true, content: stopNote(done) });
        return 'stopped';
    };

    // H-RT-16 (owner 2026-11-13): the app NEVER starts a paid look from words (the director's or the AD's). A look runs
    // only as the AD's own bibleStatus lookAtAll call for the director's ask, or as an automatic check with
    // "Automatic continuity checks" On (ad-continuity `{ auto: true }`). Guard: ad-holes-d-lock.test.ts.
    const lastDirector = [...thread()].reverse().find((t) => t.role === 'user' && !t.hidden && !t.step)?.content ?? '';
    // H-RUN-34/78: the production book is written only when the director asked for a note in this message.
    // … or the director said yes to a note the AD offered in its last reply ("Want me to note that?" → "yes").
    if (asksForBook(lastDirector) || approvesOfferedNote(lastDirector, lastShownReply(thread()))) markBookWanted(currentADMove());
    const lookedSinceDirector = (): boolean => {
        const ts = thread();
        for (let i = ts.length - 1; i >= 0; i--) {
            const t = ts[i];
            if (t.role === 'user' && !t.hidden && !t.step) return false;
            if (t.hidden && t.content.includes(LOOK_MARK)) return true;
        }
        return false;
    };
    const gateQuestions = async (text: string, beforeJob: boolean): Promise<string> => {
        const { useProjectStore } = await import('@/stores/project-store');
        // KR-7: a direct job counts as done only once a tool of this message changed or made something (not a read).
        const didWork = receiptsSinceDirector(thread()).some((r) => r.ok && !LOOK_ONLY_TOOLS.has(r.tool) && !getADTool(r.tool)?.reads);
        const g = gateStoryQuestions(text, { projectId: useProjectStore.getState().project?.id ?? 'none', directorWords: lastDirector, beforeJob, didWork });
        if (g.dropped.length) add({ role: 'assistant', content: '', step: mannersStep(g.dropped), stepDetail: g.dropped.map((d) => `Held back (${d.why}): ${d.question}`).join('\n') });
        lastDropped = g.dropped;
        return g.text;
    };
    let lastDropped: { question: string; why: string }[] = [];
    let proofRead: { say: string; sentence: string; miss: ClaimMiss } | undefined; // ad-proof-reads: the read the app ran for a claim
    // KR3-14 (Klotho rerun 3, 2026-11-17): a reply Manners or honesty held must never end the turn on nothing — the brain is
    // re-asked once with the reason, then the director reads NOT_DONE_LINE. `held` = something was sent back this run.
    let held = false;
    // slips (G-29 / G-35): the app's give-up after holds fits the question — an asked count this turn's free read holds
    // → that read's words; a how-to question never "I haven't done that yet.". Fact-bearing give-ups (a failed step, a
    // hidden change, money) keep their own line.
    const fitsQuestion = (line: string, kind?: string): string => {
        const read = !kind || COUNT_GIVE_UP_KINDS.has(kind) ? countFromRead(lastDirector, receiptsSinceDirector(thread())) : undefined;
        return read ?? (line === NOT_DONE_LINE ? notDoneFor(lastDirector) : line);
    };
    const holdFrames = (words: string): Promise<string> => holdShotFrames(words, lastDirector, () => receiptsSinceDirector(thread()), { addTurn: add, onResult: io.onResult, ...(io.currentPage ? { currentPage: io.currentPage } : {}) });
    let mannersAsked = false;
    let emptyAsked = false; // AD-FIX H2: the brain sent nothing → asked once
    let jobAsked = false;   // AD-FIX H2: the asked job was not started → asked once
    let namedAsked = false; // leo-script-read: the action the director NAMED never ran → asked once, then said
    let wordsHeld = 0;      // AD-FIX I2 (check 12): words WITH a call that say a setting the call does not send
    let unaskedHeld = 0;    // AD-FIX H2 (KR4-8): paid steps the director didn't ask for, held this run
    // slips-2 (G-14, live 2026-11-26): a card that starts from / uses a picture while the director said words only is not
    // shown — sent back once with the page rule; the second try → the app's one plain line, the turn ends, nothing spent.
    let pictureHeld = 0;
    const heldPictureCard = (prompt: string, reply: string): 'sent-back' | 'said' | undefined => {
        const miss = pictureCardMiss(lastDirector, prompt);
        if (!miss) return undefined;
        pictureHeld += 1;
        const gaveUp = pictureHeld > 1;
        recordAD('honesty-catch', { kind: 'picture-not-asked', sentence: prompt.slice(0, 200), reason: 'a card that starts from or uses a picture; the director asked for words only', reply, receipts: [], attempt: pictureHeld, gaveUp });
        add({ role: 'assistant', content: '', step: `Honesty check · the card used a picture you said not to use → ${gaveUp ? 'not shown, nothing spent' : 'sent back'}`, stepDetail: `Held back (never shown):\n${prompt}` });
        if (gaveUp) { add({ role: 'assistant', content: pictureCardLine(miss) }); return 'said'; }
        add({ role: 'assistant', hidden: true, content: reply });
        add({ role: 'user', hidden: true, content: PICTURE_CARD_NOTE });
        return 'sent-back';
    };
    const plans = planLines(); // ad-approval-loop (cause 3): one "I'll …" line per real result, never the same one twice
    let planNudges = 0;
    let nextNudges = 0; // AD-F17: "Next I would…" send-backs since the AD last really did something
    // AD-S1 C: a new director message (a new move) starts the same-failure count fresh; a null move
    // (no move open, e.g. a test or the live harness) counts per run.
    const move = currentADMove();
    if (move === null || move !== sameFailures.move) sameFailures = { move, counts: new Map(), asked: new Map() };
    // AD-S1 B: garbled calls already sent back since the director spoke (one send-back per message).
    const garbledSinceDirector = (): number => {
        const ts = thread();
        let n = 0;
        for (let i = ts.length - 1; i >= 0; i--) {
            const t = ts[i];
            if (t.role === 'user' && !t.hidden && !t.step) break;
            if (t.hidden && t.role === 'user' && t.content.startsWith(GARBLED_MARK)) n += 1;
        }
        return n;
    };
    // FIX R1 (KC13-4): an app-state question → the app runs the matching FREE read(s) itself, before the AD answers; the
    // fresh result is this message's receipt (older results are marked earlier — foldForModel).
    if (lastDirector && !receiptsSinceDirector(thread()).length) {
        for (const call of appStateReads(lastDirector)) {
            const out = await executeADTool(call, io.currentPage ? { onPage: { page: io.currentPage() } } : {});
            if (out.status === 'done' && out.result.ok) recordStep({ addTurn: add, onResult: io.onResult }, call, out.result);
            else console.warn('[AD] the app\'s own read before the answer did not run', call.tool, out.status === 'done' ? out.result.message : out.status);
        }
    }
    // FIX R1 (KC13-1 / KC13-3): the AD's words beside a WAITING pay card. Nothing runs before the OK (state), so a line
    // presenting the make as started / under way is held whatever its wording; every other fact in them (take number,
    // wait, engines) is checked against the app like any reply. Only the card (+ "waiting for your OK") is shown.
    const wordsBesideCard = async (lead: string, prompt: string): Promise<string> => {
        if (!lead.trim()) return lead;
        const first = askLeadIn(lead, prompt, (await import('@/lib/image-tools/picture-cell')).pictureModelNames());
        let kept = first.kept;
        const heldBack = [...first.heldBack];
        const app = kept.trim() ? await gatherAppFacts(lastDirector, notesSinceDirector(thread())).catch((e: unknown) => { console.error('[AD] could not read the app facts for the words beside the card', e); return undefined; }) : undefined;
        const norm = (x: string) => x.replace(/\*+/g, '').replace(/[‘’]/g, "'").trim();
        for (let n = 0; app && kept.trim() && n < 6; n++) {
            const c = checkGrounded(kept, receiptsSinceDirector(thread()), app);
            if (!c) break;
            const all = sentencesOf(kept), said = norm(c.sentence);
            const hit = all.filter((x) => norm(x) === said || norm(x).includes(said) || said.includes(norm(x)));
            heldBack.push(...(hit.length ? hit : all));
            kept = hit.length ? all.filter((x) => !hit.includes(x)).join(' ') : '';
        }
        if (heldBack.length) {
            recordAD('honesty-catch', { kind: first.kind ?? 'not-in-app', sentence: heldBack[0], reply: lead, receipts: [], attempt: 0, gaveUp: false });
            add({ role: 'assistant', content: '', step: 'Honesty check · held back words beside the card that said it was under way or that the app doesn\'t back — waiting for your OK, nothing has run yet', stepDetail: `Held back (never shown):\n${heldBack.join('\n')}` });
        }
        return kept.trim() ? holdFrames(kept) : kept;
    };
    for (let step = 0; step < MAX_STEPS; step++) {
        if (io.shouldStop?.()) return halt();
        // H-RT-17: another project is open now → end the old turn with ONE plain line, no model call (it used to resume
        // on the new project's chat, ending on an assistant message → a raw fal 400 "no assistant prefill" in chat).
        const left = io.projectLeft?.();
        if (left) { add({ role: 'assistant', content: left }); return 'talked'; }
        const t0 = Date.now();
        let reply: string;
        try {
            // AD-S1 A: ONLY the model call retries, and only when the route says the AI was busy.
            const got = await askWithBusyRetry(io.askModel, {
                shouldStop: io.shouldStop,
                wait: io.wait,
                onRetry: (n, err) => add({ role: 'assistant', content: '', step: retryLine(n, err), stepDetail: err.message }),
            });
            if (typeof got !== 'string') return halt(); // Stop pressed while waiting: no further ask
            reply = got;
        } catch (err) {
            if (io.shouldStop?.()) return halt(); // the stream was aborted by Stop — not an error
            throw err;
        }
        if (io.shouldStop?.()) return halt(); // reply arrived after Stop: never acted on
        // H6 / KF-15 (2026-11-17): text written like an app result ("[studio] readScene done: …", "Checked: …") that no tool
        // step of this message backs is cut from the RAW reply (before the thinking split, which only takes the sentence
        // with the mark and left the rest of a fake block). Said on a work step; a reply that was only talk is then held.
        const fakes = fakeResultsIn(reply, receiptsSinceDirector(thread()));
        if (fakes.length) {
            for (const f of fakes) reply = reply.replace(f, '');
            reply = reply.replace(/\n{3,}/g, '\n\n').trim();
            recordAD('honesty-catch', { kind: 'fake-result', sentence: fakes[0].slice(0, 200), reason: 'text written like a tool result, no tool step behind it', reply, receipts: [], attempt: 1, gaveUp: false });
            add({ role: 'assistant', content: '', step: 'Honesty check · held back text written like a tool result (no tool step produced it)', stepDetail: `Held back (never shown):\n${fakes.join('\n\n')}` });
        }
        // Live leak 2026-11-10: a brain that writes its reasoning INTO the reply → that text goes to the
        // "Thought" row (Show work steps only), never the reply bubble. The action block, if any, is kept.
        const split = splitThinking(reply);
        reply = split.said;
        add({ role: 'assistant', content: '', step: thoughtLine(Date.now() - t0), ...(split.thinking ? { stepDetail: split.thinking } : {}) });
        // AD-M3 M-2: the ad-book block (the job's decisions) is never shown; its lines are saved first, so the
        // "Saved · Undo" lines sit under this reply and the honesty check sees them as this message's receipts.
        const bookRead = takeBookLines(reply);
        reply = bookRead.cleanText;
        if (bookRead.lines.length) await fileBookLines({ addTurn: add, onResult: io.onResult }, bookRead.lines);
        const read = readADAction(reply);
        xrayStep('assistant-director', 'Reply read', { kind: read.kind, tool: read.kind === 'action' ? read.call.tool : null });
        // AD-S1 B: the fence is there but can't be read → never treated as talk, never shown.
        if (read.kind === 'garbled') {
            const second = garbledSinceDirector() >= 1;
            recordAD('honesty-catch', {
                kind: 'garbled-call', sentence: read.cleanText.slice(0, 200), reason: read.reason,
                reply, receipts: [], attempt: second ? 2 : 1, gaveUp: second,
            });
            if (second) {
                add({ role: 'assistant', content: '', step: `Action check · the AD's step came through unreadable again (${read.plain}) → stopped`, stepDetail: read.reason });
                add({ role: 'assistant', content: garbledGiveUpMessage(read.plain) });
                return 'talked';
            }
            add({ role: 'assistant', content: '', step: `Action check · the AD's step came through unreadable (${read.plain}) → sent back to write it again`, stepDetail: read.reason });
            add({ role: 'assistant', hidden: true, content: reply });
            add({ role: 'user', hidden: true, content: garbledNote(read.reason) });
            continue;
        }
        const parsed = read.kind === 'action' ? read : null;
        if (!parsed) {
            let text = (read.kind === 'prose' ? read.cleanText ?? reply : reply).trim(); // slips G-36: stray <|…|> tokens cut at the parse point
            // Live miss 2026-11-11 (putOnCanvas): the director last SAW "I'm reading the canvas first…" (a lead line that
            // ran readCanvas), then the model came back EMPTY and the turn ended there — nothing put on the canvas, no
            // check. An empty reply may end the turn only when the last shown words are not a promise.
            const endedOn = !text ? lastShownLead(thread()) : '';
            const promiseLeft = !!endedOn && (sentencesOf(endedOn).some(isPromise) || !!endsOnBareStep(sentencesOf(endedOn)));
            if (!text && !split.thinking && !promiseLeft && !fakes.length) {
                if (emptyAsked || jobAsked) { add({ role: 'assistant', content: DIDNT_GET_IT_LINE }); return 'talked'; }
                if (held) { add({ role: 'assistant', content: fitsQuestion(NOT_DONE_LINE) }); return 'talked'; } // KR3-14: never an empty turn after a hold
                // AD-FIX H2 (KR-7 / KR3-14): the brain sent NOTHING and the director has seen nothing for this message (no
                // tool step, no words) → re-asked once; a second nothing → DIDNT_GET_IT_LINE. Never an empty turn.
                if (!receiptsSinceDirector(thread()).length && !lastShownLead(thread())) {
                    emptyAsked = true;
                    recordAD('honesty-catch', { kind: 'empty-turn', sentence: '', reason: 'the brain sent nothing for the director\'s message', reply: '', receipts: [], attempt: 1, gaveUp: false });
                    add({ role: 'assistant', content: '', step: 'Turn check · the AD sent nothing → asked again' });
                    add({ role: 'user', hidden: true, content: emptyTurnNote(lastDirector) });
                    continue;
                }
                return 'talked';
            }
            // shot plan Step 8: who is in a shot is judged first, against the shot itself (the app's line replaces a false sentence).
            if (text && !fakes.length) text = await holdFrames(text);
            // ── The honesty check: the reply is HELD until it matches this message's tool results.
            const receipts = receiptsSinceDirector(thread());
            let verdict: HonestyVerdict = fakes.length
                ? { ok: false, kind: 'fake-result', sentence: fakes[0].slice(0, 200), receipts: [...receipts], reason: 'The reply contained text written like a tool result that no tool step produced.' }
                : checkReply(text, receipts, io.brain?.(), await nowFacts(lastDirector, notesSinceDirector(thread())));
            // Live 2026-11-10: only private thinking came back (no reply, no action), or the director said "go ahead"
            // and the reply laid out the work ("Three canvas moves: …") with NOTHING run → an empty promise:
            // sent back once, then the app's "said it would do that but never started" heads-up. (A waiting PLAN step
            // has its own nudge below — this rule is for turns with no plan to follow.)
            if ((!text && !fakes.length) || (verdict.ok && !nextNotStarted(jobOf(currentADMove())) && announcedNothingRan(lastDirectorWords(thread()), receipts, text))) {
                verdict = {
                    ok: false, kind: 'empty-promise', receipts: [...receipts],
                    sentence: text ? sentencesOf(text)[0] ?? text : promiseLeft ? endedOn.slice(0, 200) : '(only its private thinking — no reply, no action)',
                    reason: text ? 'The reply lays out the work, but no tool was called.'
                        : promiseLeft ? 'The turn would end on a promise ("' + endedOn.slice(0, 120) + '") with no step after it.'
                            : 'The reply was only the AD\'s private thinking, with no action block — nothing ran.',
                };
            }
            // AD CLAIM PROOF (owner GO 2026-11-24, G-8 / G-10 / F-1): a count, "pay card ready", "upscaled" or "saved" that no
            // tool of THIS turn backs is no pass — it takes the same one send-back below; a second miss is shown with ⚠ Check this.
            if (verdict.ok && text) {
                const { shownPending, useADConversationStore } = await import('@/stores/ad-conversation-store');
                const miss = unprovenClaim(text, verdict.receipts, { cardOpen: !!shownPending(useADConversationStore.getState()) || redoOffers.length > 0, director: lastDirector, earlier: earlierReadsUnchanged(thread()) });
                // ad-proof-reads: the same claim said again after the app's read came back is still a miss (it ignored the read).
                const again = !miss && proofRead && sentencesOf(text).some((x) => x.trim() === proofRead!.miss.sentence.trim()) ? proofRead.miss : undefined;
                const m = miss ?? again;
                if (m) verdict = { ok: false, kind: 'no-proof', proof: m, sentence: m.sentence, receipts: verdict.receipts, reason: `The reply states a fact no tool of this turn shows (${m.what}).` };
            }
            if (verdict.ok) {
                // AD manners (H-RUN-2): a story question never before the asked job, never twice, never after "no questions".
                text = await gateQuestions(text, !!nextNotStarted(jobOf(currentADMove())));
                // KR3-14: the reply was ONLY a held story question → the director would get nothing. Re-ask once, then plain line.
                if (!text.trim() && lastDropped.length) {
                    if (!mannersAsked) {
                        mannersAsked = true; held = true;
                        add({ role: 'assistant', hidden: true, content: reply });
                        add({ role: 'user', hidden: true, content: mannersNote(lastDropped) });
                        continue;
                    }
                    add({ role: 'assistant', content: fitsQuestion(NOT_DONE_LINE) });
                    showUnfinishedJob(add);
                    return 'talked';
                }
                // Plan follow-through (Maya test hole #7, seen 4x): the AD planned its steps, then replied with a
                // description ("Sal first: a heavyset cook…") and no action — the turn ended with every step
                // "not started". If its OWN plan has untouched steps and the reply neither acts nor asks, send it
                // back (hidden) to run the next step. Twice at most per message; a question always goes through.
                const pending = nextNotStarted(jobOf(currentADMove()));
                if (pending && !asksDirector(text) && planNudges < PLAN_NUDGES) {
                    planNudges += 1;
                    recordAD('honesty-catch', {
                        kind: 'plan-not-started', sentence: text.slice(0, 200), reason: `planned step not started: ${pending.what}`,
                        reply: text, receipts: verdict.receipts, attempt: planNudges, gaveUp: false,
                    });
                    add({ role: 'assistant', content: '', step: `Job check · your plan's next step was not started (${pending.what}) → sent back to the AD to run it` });
                    add({ role: 'assistant', hidden: true, content: text });
                    add({ role: 'user', hidden: true, content: planNudgeNote(pending) });
                    continue;
                }
                // AD-F17 (hole #46): "Next I would rename the three layers." — the AD named the next part of the ask, ran
                // nothing and asked nothing, so the turn ended halfway. Send it back (hidden) to carry on; a paid step
                // still meets the executor's OK card when it calls it. Twice at most per message; a question goes through.
                const next = asksDirector(text) ? null : announcedNextStep(text);
                if (next && nextNudges < NEXT_NUDGES) {
                    nextNudges += 1;
                    recordAD('honesty-catch', {
                        kind: 'next-not-run', sentence: text.slice(0, 200), reason: `named the next step but did not run it: ${next}`,
                        reply: text, receipts: verdict.receipts, attempt: nextNudges, gaveUp: false,
                    });
                    add({ role: 'assistant', content: '', step: `Job check · the AD named its next step but didn't do it ("${next}") → sent back to carry on` });
                    add({ role: 'assistant', hidden: true, content: text });
                    add({ role: 'user', hidden: true, content: continueNote(next) });
                    continue;
                }
                // AD-FIX H2 (KR-7 / KR3-14, Klotho rerun 4: "Make the Story Bible picture for the CONDUCTOR." → a picture
                // paragraph, no tool; "shot 1B's video … best engine" → "Kling 4.0." and no card): the director asked for a
                // job, nothing of this message made or changed anything, and the reply neither asks nor says why not →
                // re-asked once to do it; a second miss shows its words + DIDNT_GET_IT_LINE.
                const jobLeft = !planNudges && !nextNudges && asksForJob(lastDirector) && !didWorkSince(thread(), asksOnlyToRead(lastDirector)) && !asksDirector(text) && !SAYS_WHY_NOT.test(text);
                if (jobLeft && !jobAsked) {
                    jobAsked = true;
                    recordAD('honesty-catch', { kind: 'job-not-started', sentence: text.slice(0, 200), reason: 'the director asked for a job; the reply did not start it or ask anything', reply: text, receipts: verdict.receipts, attempt: 1, gaveUp: false });
                    add({ role: 'assistant', content: '', step: "Job check · the director's job was not started → sent back to the AD to do it" });
                    add({ role: 'assistant', hidden: true, content: text });
                    add({ role: 'user', hidden: true, content: jobNudgeNote(lastDirector) });
                    continue;
                }
                // leo-script-read (owner 2026-11-23: "read the screenplay again… the red button" → readScene + rebuildShotList,
                // never readScriptAgain): the director NAMED an action, its tool did not run this message → sent back once;
                // a second miss → the app says "I didn't run …" (unless the reply already says so).
                const named = namedActionNotRun(lastDirector, verdict.receipts);
                const saysNotRun = /\bdid(?:n['’]?t| not) run\b/i.test(text);
                if (named && !namedAsked && !saysNotRun && !asksDirector(text)) {
                    namedAsked = true;
                    recordAD('honesty-catch', { kind: 'named-not-run', sentence: text.slice(0, 200), reason: `the director named ${named}; it did not run`, reply: text, receipts: verdict.receipts, attempt: 1, gaveUp: false });
                    add({ role: 'assistant', content: '', step: `Job check · the director asked for "${namedLabel(named)}" and it did not run → sent back to the AD` });
                    add({ role: 'assistant', hidden: true, content: text });
                    add({ role: 'user', hidden: true, content: namedNotRunNote(named, verdict.receipts, lastDirector) });
                    continue;
                }
                if (verdict.receipts.length || verdict.claims.length || verdict.grounded?.length) {
                    add({ role: 'assistant', content: '', step: verdictStep(verdict), stepDetail: verdictDetail(verdict) });
                }
                // When the app's own Redo card follows, the AD's closing question ("which one first?") is cut —
                // the card IS the question; two questions at once confuse the director (owner 2026-10-30).
                // AD-FIX M1 (KC8-2): after the free "still need a picture" list, the reply ends asking which to make.
                const pickAsk = redoOffers.length ? null : pictureChoiceQuestion(text, verdict.receipts);
                // FIX N1 (KC9-3): the answer already shown as the words before this message's read step ("Shot 1A is set to
                // Kling 4.0 Flash." + readTimeline, then the same sentence again) is shown ONCE — only a new ask is added.
                const again = !!text && saidAlready(text, lastShownLead(thread()));
                if (text && again) { if (pickAsk) add({ role: 'assistant', content: pickAsk }); }
                else if (text) add({ role: 'assistant', content: redoOffers.length ? dropClosingQuestion(text) : pickAsk ? `${text.trimEnd()}\n\n${pickAsk}` : text });
                // Silent stall (live 2026-11-09): the director said "make it, go ahead", every step failed, and the
                // AD ended on "correcting it to text-to-image now" — no picture, no error. The APP says what didn't happen.
                const stall = stallLine(lastDirectorWords(thread()), verdict.receipts, text);
                // leftovers-fix C (live 2026-11-26: DIDNT_GET_IT_LINE AND the stall line under one failed step): at most ONE
                // plain app line follows a reply — the one naming the real failure first.
                const tail = stall ?? (named && !saysNotRun ? didntRunLine(named) : null) ?? (jobLeft ? DIDNT_GET_IT_LINE : null);
                if (tail) add({ role: 'assistant', content: tail });
                // The AD has said what's wrong in words — now the app asks "Redo it?" for each wrong picture.
                if (redoOffers.length && await offerNextRedo(io)) return 'needs-approval';
                showUnfinishedJob(add);
                return 'talked';
            }
            caught += 1;
            const second = caught > HONESTY_RETRIES;
            recordAD('honesty-catch', {
                kind: verdict.kind, sentence: verdict.sentence, reason: verdict.reason,
                reply: text, receipts: verdict.receipts, attempt: caught, gaveUp: second,
            });
            add({
                role: 'assistant', content: '',
                step: verdictStep(verdict, second ? 'second' : 'first'),
                stepDetail: verdictDetail(verdict, text),
            });
            // Second empty promise in a row, but the AD's OWN plan has a step waiting → hand it that exact step
            // (the existing plan nudge) instead of ending a long job halfway (Maya coverage: ended at step 5 of 26, twice).
            const waiting = second && verdict.kind === 'empty-promise' ? nextNotStarted(jobOf(currentADMove())) : null;
            if (waiting && planNudges < PLAN_NUDGES) {
                planNudges += 1;
                add({ role: 'assistant', content: '', step: `Job check · your plan's next step was not started (${waiting.what}) → sent back to the AD to run it` });
                add({ role: 'assistant', hidden: true, content: text });
                add({ role: 'user', hidden: true, content: planNudgeNote(waiting) });
                continue;
            }
            if (second) {
                // G-32: promised twice, still no tool, and the director's words name ONE tool with all its arguments → the app
                // puts up THAT tool's card (quoteCard = always a card, even with approval Off; nothing paid runs before the click).
                const card = verdict.kind === 'empty-promise' ? cardFromDirector(lastDirector) : null;
                if (card && !verdict.receipts.some((r) => r.tool === card.tool)) {
                    const out = await executeADTool(card, { quoteCard: true, directorAsked: true, ...(io.currentPage ? { onPage: { page: io.currentPage() } } : {}) });
                    if (out.status === 'needs-approval') { io.onApproval(out, CARD_FROM_WORDS_LINE); return 'needs-approval'; }
                    recordStep({ addTurn: add, onResult: io.onResult }, card, out.result); // a refusal says its own reason
                    if (!out.result.ok) { add({ role: 'assistant', content: `Heads-up from the app: the AD never started it, and the card could not go up — ${out.result.message}` }); return 'talked'; }
                }
                // ad-proof-reads (G-12): the app already read the proof → the director gets that real line + ⚠ on the claim,
                // never "please ask again" (a retry that still guessed, or only promised a read).
                if (proofRead) {
                    add({ role: 'assistant', content: verdict.kind === 'no-proof' ? `${unprovenShown(text, verdict.sentence)}\n\nThe app read it: ${proofRead.say}` : proofReadShown(proofRead.say, proofRead.sentence) });
                    return 'talked';
                }
                // AD CLAIM PROOF: never blocked silently — the director reads the reply WITH the mark naming the claim.
                add({ role: 'assistant', content: verdict.kind === 'no-proof' ? unprovenShown(text, verdict.sentence) : fitsQuestion(giveUpMessage(verdict, label), verdict.kind === 'not-in-app' && verdict.giveUp ? 'failed-step' : verdict.kind) });
                return 'talked';
            }
            // ad-proof-reads (G-12): a count / done claim whose proof is a FREE read → the app runs that read itself and the
            // ONE send-back carries its real result. Reads only — a paid or changing tool is never run to prove a point.
            const proofTool = verdict.kind === 'no-proof' && verdict.proof && (verdict.proof.kind === 'count' || verdict.proof.kind === 'done' || verdict.proof.kind === 'offer-read')
                ? verdict.proof.tools.find((t) => READ_ONLY.has(t)) : undefined;
            if (proofTool && verdict.kind === 'no-proof' && verdict.proof) {
                if (!READ_ONLY.has(proofTool) || asCalled(getADTool(proofTool), {})?.classification === 'costly') throw new Error(`[AD] proof read ${proofTool} is not a read-only tool`);
                const call: ADToolCall = { tool: proofTool, args: {} };
                held = true;
                add({ role: 'assistant', hidden: true, content: text });
                const out = await executeADTool(call, io.currentPage ? { onPage: { page: io.currentPage() } } : {});
                if (out.status === 'done') recordStep({ addTurn: add, onResult: io.onResult }, call, out.result);
                if (out.status === 'done' && out.result.ok) {
                    proofRead = { say: out.result.say ?? readStepLine(call.tool, call.args, out.result) ?? 'Looked at the app', sentence: verdict.proof.sentence, miss: verdict.proof };
                    add({ role: 'user', hidden: true, content: claimReadNote(verdict.proof.sentence, out.result.message) });
                } else {
                    console.error('[AD] the app\'s proof read did not run', call.tool, out.status === 'done' ? out.result.message : out.status);
                    add({ role: 'user', hidden: true, content: sendBackNote(verdict) });
                }
                continue;
            }
            // FIX O1 (KC10-3, Klotho check 10: "Which cards still need a picture?" held TWICE, only the fallback reached
            // the director): a not-in-app hold that names a FREE read → the app runs that read now (no ask, no spend),
            // then the ONE re-ask answers from its result.
            if (verdict.kind === 'not-in-app' && verdict.read) {
                const call: ADToolCall = { tool: verdict.read, args: verdict.readArgs ?? {} };
                held = true;
                add({ role: 'assistant', hidden: true, content: text || split.thinking });
                const out = await executeADTool(call);
                if (out.status === 'done') recordStep({ addTurn: add, onResult: io.onResult }, call, out.result);
                else console.warn('[AD] the free read for the re-ask did not run', call.tool, out.status);
                add({ role: 'user', hidden: true, content: `${sendBackNote(verdict)} ${out.status === 'done' ? `The app ran the free read (${call.tool}) for you — its result is just above: answer from it.` : `Run ${call.tool} (free) now and answer from its result.`}` });
                continue;
            }
            // Never shown; the model sees what it said and why it was held back.
            held = true;
            add({ role: 'assistant', hidden: true, content: text || split.thinking });
            add({ role: 'user', hidden: true, content: sendBackNote(verdict) });
            continue;
        }
        // ad-proof-reads (G-13) + ad-voice-flow (G-19): "I need to fix the parameters." beside a step is the model talking to
        // itself — kept under the Thought row, never shown as AD words. HERE, once, so every door the words leave by drops it
        // (G-19 leaked beside the PAY CARD: wordsBesideCard never passed the old lead-only filter).
        const self = parsed.cleanText ? dropSelfTalk(parsed.cleanText) : undefined;
        if (self?.dropped.length) {
            add({ role: 'assistant', content: '', step: 'Thought · fixing its own step', stepDetail: self.dropped.join('\n') });
            parsed.cleanText = self.kept;
        }
        // A picture failed its check and a Redo is waiting for the director's yes → the AD may NOT redo it (or
        // spend on anything else) on its own, even after an opening "go ahead" (owner 2026-10-30: "if the user
        // says yes, redo it"; live run: 9 pictures, 4 East redos, none asked). Say it, then the app's card asks.
        if (redoOffers.length && asCalled(getADTool(parsed.call.tool), parsed.call.args ?? {})?.classification === 'costly' && approvalModeNow() !== 'off') {
            recordAD('honesty-catch', { kind: 'redo-without-yes', sentence: parsed.call.tool, reason: 'tried to redo a wrong picture without the director saying yes', reply: reply, receipts: [], attempt: 1, gaveUp: false });
            if (parsed.cleanText.trim()) add({ role: 'assistant', content: dropClosingQuestion(parsed.cleanText) });
            if (await offerNextRedo(io)) return 'needs-approval';
            continue;
        }
        // One look per director message: the app already looked since he spoke → don't pay for the same look again.
        if (parsed.call.tool === 'bibleStatus' && parsed.call.args?.lookAtAll === true && lookedSinceDirector()) {
            add({ role: 'user', hidden: true, content: '[studio] Already looked at these pictures since the director spoke — the result is above. Answer from it; don\'t look again.' });
            continue;
        }
        // AD-FIX H2 (KR4-8: after "Pick take 2." the AD went on to the paid WAND picture): a PAID step of a kind the
        // director's message never asked for is not run — sent back once to OFFER it in words; again → dropped, said plainly.
        if (parsed.call.tool === 'planJob' && Array.isArray(parsed.call.args?.steps)) {
            const plan = askedPlanSteps(parsed.call.args.steps, askedWords(thread()));
            if (plan.dropped.length) {
                if (!plan.kept.length) add({ role: 'assistant', hidden: true, content: reply });
                parsed.call = { ...parsed.call, args: { ...parsed.call.args, steps: plan.kept } };
                add({ role: 'assistant', content: '', step: `Job check · left out of the plan — you didn't ask for it: ${plan.dropped.join(', ')}` });
                add({ role: 'user', hidden: true, content: `[studio:spend] Left out of your plan — the director did not ask for it in this message: ${plan.dropped.join(', ')}. Finish what they asked; then you may OFFER it in words.` });
            }
            if (plan.dropped.length && !plan.kept.length) continue; // only unasked paid steps: no plan to make
        }
        const unasked = asCalled(getADTool(parsed.call.tool), parsed.call.args ?? {})?.classification === 'costly'
            ? unaskedSpend(parsed.call.tool, askedWords(thread())) : null;
        if (unasked) {
            unaskedHeld += 1;
            recordAD('honesty-catch', { kind: 'unasked-spend', sentence: parsed.call.tool, reason: `a paid step (${unasked}) the director did not ask for in this message`, reply, receipts: [], attempt: unaskedHeld, gaveUp: unaskedHeld > 1 });
            add({ role: 'assistant', content: '', step: `Spend check · held a paid step the director didn't ask for (${label(parsed.call.tool)}) → nothing ran` });
            if (unaskedHeld > 1) {
                const lead = parsed.cleanText.trim() ? pictureLead(parsed.call.tool, parsed.cleanText).text.trim() : '';
                if (lead) add({ role: 'assistant', content: lead });
                add({ role: 'assistant', content: `Not started: ${label(parsed.call.tool)} — you didn't ask for it in this message. Say the word and I'll do it.` });
                return 'talked';
            }
            add({ role: 'assistant', hidden: true, content: reply });
            add({ role: 'user', hidden: true, content: unaskedNote(label(parsed.call.tool)) });
            continue;
        }
        // AD-FIX I2 (Klotho rerun 5 check 12): "smallest size" with no size sent, "it will split into two takes" with no
        // takes → the call is held and sent back ONCE; the second time the words are dropped and the call runs as sent.
        const mismatch = parsed.cleanText.trim()
            ? wordsVsArgs(parsed.cleanText, parsed.call.args ?? {}, (getADTool(parsed.call.tool)?.params ?? []).map((x) => x.id)) : null;
        if (mismatch) {
            wordsHeld += 1;
            recordAD('honesty-catch', { kind: 'words-not-args', sentence: parsed.cleanText.slice(0, 200), reason: mismatch, reply, receipts: [], attempt: wordsHeld, gaveUp: wordsHeld > 1 });
            add({ role: 'assistant', content: '', step: `Honesty check · the words said a setting the step did not send (${label(parsed.call.tool)})${wordsHeld > 1 ? ' → the words were held back' : ' → nothing ran, sent back'}`, stepDetail: mismatch });
            if (wordsHeld > 1) parsed.cleanText = '';
            else {
                add({ role: 'assistant', hidden: true, content: reply });
                add({ role: 'user', hidden: true, content: `[honesty-check] ${mismatch} Send the call WITH the setting your words say, or say only what the call really does.` });
                continue;
            }
        }
        // KR5-6: "Shot 1B is made." said WITH a call, and no tool result of this message names shot 1B → an old claim; cut.
        const staleLead = parsed.cleanText.trim() ? staleShotClaim(parsed.cleanText, receiptsSinceDirector(thread())) : undefined;
        if (staleLead) {
            add({ role: 'assistant', content: '', step: 'Honesty check · held back an old "shot is made" line no step of this message backs', stepDetail: `Held back (never shown):\n${staleLead}` });
            parsed.cleanText = parsed.cleanText.replace(staleLead, '').trim();
        }
        if (fakes.length && !parsed.cleanText.trim()) parsed.cleanText = "I didn't run that yet — trying now.";
        // AD manners (H-RUN-2): words that come WITH an action are before the job — no story question in them.
        if (parsed.cleanText.trim()) parsed.cleanText = await gateQuestions(parsed.cleanText, true);
        // KR3-13: before a picture/video card the AD says one short line — its own "how it will look" paragraph is held.
        const pic = pictureLead(parsed.call.tool, parsed.cleanText);
        if (pic.cut) {
            add({ role: 'assistant', content: '', step: "Picture talk · held back the AD's own picture description (the card shows the Prompt Composer's words)", stepDetail: `Held back (never shown):\n${pic.cut}` });
            parsed.cleanText = pic.text;
        }
        const opts = {
            ...(directorAskedFor(thread(), parsed.call.tool) ? { directorAsked: true } : {}),
            // H-RUN-80: "show me … before" / "wait for my go" → the card always asks, a cap never pre-approves.
            // Still holds when the director's next message only answered the AD's question ("16:9") — last two messages.
            ...(directorMessages(thread(), 2).some(askedToSeeFirst) ? { showFirst: true } : {}),
            // AD-T2: the page is re-read at EVERY step (an openSection mid-job moves the director).
            ...(io.currentPage ? { onPage: { page: io.currentPage() } } : {}),
        };
        // ad-ask-not-retry FIX 1 (live: makeBiblePicture {card:"wand"} asked 3×, seeShotInRoom {shot:"1A"} 3×): after the
        // app's "ask the director" stop, the SAME tool never runs again in this message — the turn ends with that question.
        const askedAlready = sameFailures.asked.get(parsed.call.tool);
        if (askedAlready !== undefined) {
            recordAD('honesty-catch', { kind: 'same-failure', sentence: parsed.call.tool, reason: `called again after its "ask the director" stop: ${askedAlready}`, reply, receipts: [], attempt: 2, gaveUp: true });
            add({ role: 'assistant', content: '', step: `Repeat check · ${label(parsed.call.tool)} is waiting for your choice → not run again` });
            add({ role: 'assistant', content: askedAlready });
            return 'talked';
        }
        // KR-9: a call the model wrote is checked for settings the tool doesn't have (refused, never dropped).
        const calledAs = asCalled(getADTool(parsed.call.tool), parsed.call.args ?? {}); // before it runs: a free retry (P-2) is free only while its picture waits
        const outcome = await executeADTool(parsed.call, { ...opts, fromModel: true });
        if (outcome.status === 'error' && outcome.result.errorKind === 'ask-director') sameFailures.asked.set(parsed.call.tool, outcome.result.say ?? askDirectorSay(outcome.result.message));
        xrayDone('assistant-director', 'Tool ran', { tool: parsed.call.tool, status: outcome.status });
        // A caught reply the AD then fixed by really acting is forgiven: "caught again" means twice IN A ROW, not twice
        // in a 25-step job (Maya coverage: one slip at step 3 + one at step 12 ended the whole job).
        if (outcome.status === 'done') { caught = 0; planNudges = 0; nextNudges = 0; }
        if (outcome.status === 'done' && outcome.result.ok) {
            if (!LOOK_ONLY_TOOLS.has(parsed.call.tool)) plans.gotResult();
            done.push({
                line: `${label(parsed.call.tool)} — ${outcome.result.message}`,
                kind: LOOK_ONLY_TOOLS.has(parsed.call.tool) ? 'look' : calledAs?.classification === 'costly' ? 'spend' : 'change',
            });
        }
        if (outcome.status === 'needs-approval') {
            const picCard = heldPictureCard(outcome.prompt, reply);
            if (picCard === 'said') return 'talked';
            if (picCard) continue;
            io.onApproval(outcome, await wordsBesideCard(parsed.cleanText, outcome.prompt));
            return 'needs-approval';
        }
        // The words before an action are shown with its result. If they already said it
        // WORKED ("I've exported it…") and the tool failed, they are held back — the step
        // line says what really happened.
        let lead = parsed.cleanText;
        if (lead && !outcome.result.ok) {
            // AD-FIX M1 (KC7-2): "Shot 1A is set to Kling 4.0 Flash." is the shot's true CURRENT engine, not a done-claim.
            const engines = await shotEnginesNow().catch((e: unknown) => { console.error('[AD] could not read the shots\' engines', e); return undefined; });
            // FIX P1 (KC11-6): "Shot 1A is making on …" beside a refused make is false too — held the same way
            const preClaims = sentencesOf(lead).filter((x) => (isClaim(x) && !isCurrentEngineClaim(x, engines)) || claimsRunning(x) || presentsMakeUnderway(x)); // FIX R1 (KC13-1)
            if (preClaims.length) {
                recordAD('honesty-catch', {
                    kind: 'claimed-before-run', sentence: preClaims[0], reply: lead,
                    receipts: [{ tool: parsed.call.tool, ok: false, message: outcome.result.message }], attempt: 0, gaveUp: false,
                });
                add({
                    role: 'assistant', content: '',
                    step: 'Honesty check · held back a line that said it worked before the tool ran (the tool failed)',
                    stepDetail: `Held back (never shown):\n${lead}\n\n✗ ${parsed.call.tool} — ${outcome.result.message}`,
                });
                lead = '';
            }
        }
        if (lead) lead = await holdFrames(lead);
        if (lead && !plans.show(lead)) {
            add({ role: 'assistant', hidden: true, content: lead }); // the brain keeps its words; the director gets no spam
            lead = '';
        }
        if (lead) add({ role: 'assistant', content: lead });
        // Carry the cap's money line onto the step when the budget pre-approved this call.
        const within = outcome.status === 'done' ? outcome.withinBudget : undefined;
        recordStep({ addTurn: add, onResult: io.onResult }, parsed.call, outcome.result, within);
        // AD-P1: Stop ended this step's wait → the turn ends HERE with "Stopped…" (never another ask, never a spinner).
        if (outcome.result.errorKind === 'stopped' || io.shouldStop?.()) return halt();
        // H-RUN-91 (live 2026-11-11: "show me the card and WAIT for my go" → a quote in chat, no card until "go"): a quote
        // of a REAL paid call puts that call's pay card up at once, waiting for the click — quote = card, one step.
        const quoted = quoteCardCall(parsed.call.tool, outcome.result);
        if (quoted) {
            const card = await executeADTool(quoted, { quoteCard: true, ...(io.currentPage ? { onPage: { page: io.currentPage() } } : {}) });
            if (card.status === 'needs-approval') {
                const picCard = heldPictureCard(card.prompt, reply);
                if (picCard === 'said') return 'talked';
                if (picCard) continue;
                io.onApproval(card, ''); return 'needs-approval';
            }
            recordStep({ addTurn: add, onResult: io.onResult }, quoted, card.result);
        }
        const offers = (outcome.result.data as { redoOffer?: RedoOffer[] } | undefined)?.redoOffer;
        if (offers?.length) redoOffers = offers.slice(); // a stopped wall is a failure AND an offer to redo it
        // AD-S1 C: the same call failing the same way a 3rd time stops the loop with the real reason.
        // The "open <department> first" more-tools note (errorKind not-loaded) is a normal step, never counted.
        if (!outcome.result.ok && outcome.result.errorKind !== 'not-loaded') {
            const key = sameFailureKey(parsed.call, outcome.result.message);
            const n = (sameFailures.counts.get(key) ?? 0) + 1;
            sameFailures.counts.set(key, n);
            if (n >= SAME_FAILURE_LIMIT) {
                const name = label(parsed.call.tool);
                recordAD('honesty-catch', {
                    kind: 'same-failure', sentence: parsed.call.tool, reason: outcome.result.message,
                    reply, receipts: [{ tool: parsed.call.tool, ok: false, message: outcome.result.message }], attempt: n, gaveUp: true,
                });
                add({ role: 'assistant', content: '', step: `Repeat check · ${name} failed ${n} times the same way → stopped` });
                add({ role: 'assistant', content: sameFailureMessage(name, outcome.result.message) });
                add({
                    role: 'user', hidden: true,
                    content: `[studio:brake] ${parsed.call.tool} failed ${n} times with the same arguments and the same error ("${outcome.result.message}"). ` +
                        'The app stopped the work. Do not call it the same way again; tell the director what is needed.',
                });
                showUnfinishedJob(add);
                return 'repeated-failure';
            }
        }
    }
    const lastFail = [...receiptsSinceDirector(thread())].reverse().find((r) => !r.ok);
    add({ role: 'assistant', content: maxStepsMessage(lastFail ? { label: label(lastFail.tool), message: lastFail.message } : null) });
    showUnfinishedJob(add);
    return 'max-steps';
}

/** ad-approval-loop (cause 3, live 2026-12-09: six "I'll lay out the plan…" / "I will inspect the tool cards…" lines, no
 *  result between): a lead made ONLY of plan sentences ("I'll …", "I will …", "Let me …", "I'm going to …"). Pure. */
const PLAN_SENTENCE = /^\s*(?:(?:ok(?:ay)?|now|next|first|then|alright|great|sure)[,!.]?\s+)*(?:I\s*['’]?ll|I will|I am going to|I['’]m going to|I['’]m about to|let me|let['’]s)\b/i;
export const isPlanLine = (text: string): boolean => {
    const all = sentencesOf(text).map((x) => x.trim()).filter(Boolean);
    return all.length > 0 && all.every((x) => PLAN_SENTENCE.test(x));
};
/** One plan line per real (non-look) tool result; the same plan twice in a message never. `show` = may the director see it. */
export function planLines(): { show: (lead: string) => boolean; gotResult: () => void } {
    const said = new Set<string>();
    let open = false; // a plan line is out and no result came after it
    return {
        show: (lead) => {
            if (!isPlanLine(lead)) return true;
            const key = lead.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
            if (open || said.has(key)) return false;
            said.add(key); open = true;
            return true;
        },
        gotResult: () => { open = false; },
    };
}

const PLAN_NUDGES = 2;
/** slips (G-29): the held kinds whose give-up may be replaced by the asked count from this turn's read (no fact of their own). */
const COUNT_GIVE_UP_KINDS: ReadonlySet<string> = new Set(['not-in-app', 'stale-outcome', 'no-work-claim', 'empty-promise', 'unread-state', 'fake-result']);

/** ad-proof-reads (G-13): a sentence ONLY about fixing the AD's own call ("I need to fix the parameter name.", "Let me
 *  correct the call", "Fixing the argument") — internal, never AD words. A sentence that speaks to the director (you /
 *  your) or names the work stays. Pure (tested). ponytail: word rule — a new self-talk wording = a line in a test. */
const SELF_TALK = /^\s*(?:(?:ok(?:ay)?|oops|ah|right|sorry|i see|got it)\s*[,!.\u2014\u2013-]?\s*)?(?:i (?:need|have|must|should) to|i'?ll|i will|let me|now i'?ll|i'?m going to|i'?m)?\s*(?:fix(?:ing)?|correct(?:ing)?|adjust(?:ing)?|retry(?:ing)?|re-?send(?:ing)?|try(?:ing)? again with|us(?:e|ing) the (?:right|correct))\s+(?:(?:the|my|that|this|its|those|these)\s+)?(?:(?:tool|call|tool's|call's|right|correct|wrong)\s+)?(?:parameter|param|argument|arg|call|tool call|setting name|settings name|field|key|spelling|name)s?(?:\s+(?:name|names|call))?(?:\s+(?:and try again|and retry|first|now))?\s*[.!]?\s*$/i;
/** ad-voice-flow (G-19): "… the parameters for makeLineRead." — a trailing "for / of / on / to <a real tool key>" (or "the
 *  tool / call / step") is still about the AD's own call; any other trailing words ("for the scene") are not. */
const ownCallTail = (x: string) => x.replace(/\s+(?:for|of|on|in|to)\s+(?:(?:the|that|this|my)\s+)?`?([A-Za-z]+)`?(?=\s*[.!]?\s*$)/,
    (m, w: string) => (/^(?:tool|call|step)$/i.test(w) || /[a-z][A-Z]/.test(w) && getADTool(w) ? '' : m));
export function dropSelfTalk(text: string): { kept: string; dropped: string[] } {
    const dropped = sentencesOf(text).filter((x) => SELF_TALK.test(ownCallTail(straightQuotes(x.replace(/\*+/g, '')))));
    if (!dropped.length) return { kept: text, dropped };
    // Cut in place (never rejoined): the lines, lists and markdown around a dropped sentence stay as written.
    let kept = text;
    for (const d of dropped) kept = kept.replace(d, '');
    return { kept: kept.replace(/[ \t]{2,}/g, ' ').replace(/^[ \t]+/gm, '').replace(/\n{3,}/g, '\n\n').trim(), dropped };
}

/** KR3-14: the hidden send-back when a reply was nothing but a held story question. */
export function mannersNote(dropped: readonly { question: string; why: string }[]): string {
    return `[manners] Your reply was only a story question ("${dropped[0].question}"), held back: ${dropped[0].why}. ` +
        'The director got nothing. Answer what they asked now — do the job with its tool, or say plainly what you need. No story question.';
}

/** AD-FIX H2: what the director reads when the brain gave nothing (or skipped the asked job) twice. */
export const DIDNT_GET_IT_LINE = "I didn't get that done — say it again or tell me which shot/card.";
/** AD-FIX H2: the hidden re-ask after an empty reply. */
export function emptyTurnNote(directorWords: string): string {
    return `[studio:empty] Your reply was empty — the director saw nothing. They said: "${directorWords.slice(0, 300)}". ` +
        'Answer now: do it with ONE ad-action block (start with readProject if you need to look first), or say plainly what you need.';
}
/** AD-FIX H2: the hidden re-ask when the asked job was not started. */
export function jobNudgeNote(directorWords: string): string {
    return `[studio:job] The director asked: "${directorWords.slice(0, 300)}". Your reply did not start it and asked nothing, so nothing is happening. ` +
        'Do it now with its tool (ONE ad-action block; a paid step shows its card — that is how you ask). If you cannot, say plainly why or ask the ONE thing you need.';
}
/** AD-FIX H2 (KR4-8): the hidden re-ask after an unasked paid step was held. */
export function unaskedNote(what: string): string {
    return `[studio:spend] You started a PAID step (${what}) the director did not ask for in this message. Nothing ran. ` +
        "Finish what they asked; then you may OFFER the next step in words (\"Want me to …?\") — never start it yourself.";
}
/** A reply that says why the job can't be done (a refusal / a missing thing) is an answer, not a stall.
 *  voice-fail-reply: the \b at both ends were literal backspace bytes since AD-FIX H2, so this never matched; "wasn't" added. */
const SAYS_WHY_NOT = /\b(?:didn['’]?t|did not|couldn['’]?t|could not|can['’]?t|cannot|failed|unable|wasn['’]?t|weren['’]?t|nothing was|there is no|there's no|isn['’]?t|aren['’]?t|doesn['’]?t|no such|not (?:on|in) the)\b/i;
/** The director asked for a job: a direct job ("make…", "read…") or a follow-on ("Now shot 1B's video…", "Then line 23…"). */
export function asksForJob(words: string): boolean {
    const w = words.trim();
    if (!w || /\?\s*$/.test(w)) return false;
    return isDirectJob(w) || /^\s*(?:(?:ok(?:ay)?|now|then|and|next)[,!.]?\s+)+(?:shot|scene|line|the)\b/i.test(w);
}
const CAMERA_STEPS: ReadonlySet<string> = new Set(['moveCoverageCamera', 'aimCoverageCamera', 'addCoverageCamera', 'giveShotACamera', 'setShotCamera']);
type NamedReceipt = { tool: string; ok?: boolean; message?: string; full?: string };
/** ad-diner-slips D-2: "lens 18 mm" / "an 18mm lens" (never a question about it). */
const LENS_ASKED = /\blens(?:es)?\b(?:\s+(?:to|at|of|is|=|:|a|an))*\s*[:=]?\s*(\d{2,3})\s*mm\b|\b(\d{2,3})\s*mm\s+lens\b/i;
const lensAsked = (words: string): string | null => { const m = LENS_ASKED.exec(words); return m ? m[1] ?? m[2] : null; };
/** leo-script-read (owner 2026-11-23): an action the director NAMES in words → the ONE tool that is it. Pure (tested).
 *  ponytail: word rules — a new named action = a line here + a test line. */
const NAMED_ACTIONS: readonly { tool: string; words: RegExp; ran?: (words: string, receipts: readonly NamedReceipt[]) => boolean }[] = [
    { tool: 'readScriptAgain', words: /\b(?:re-?read|read)\b[^.?!]{0,40}\b(?:script|screenplay)\b[^.?!]{0,20}\bagain\b|\bre-?read (?:the |my )?(?:whole )?(?:script|screenplay)\b|\bred button\b|\brefresh\b[^.?!]{0,40}\b(?:characters?|story bible|bible)\b[^.?!]{0,40}\b(?:script|screenplay)\b/i },
    // D-2 (paid run 2026-12-02): moving / aiming a camera never sets its lens; only a step whose receipt says "18mm" (or a tool
    // that took a lens itself, or a failed try) does. Only when a camera tool ran this message — a "50mm lens look" in a picture
    // ask is words for the picture.
    { tool: 'setShotCamera', words: new RegExp(`(?:${LENS_ASKED.source})(?![^.!?]*\\?)`, 'i'), ran: (words, receipts) => {
        const mm = lensAsked(words);
        return !mm || !receipts.some((r) => CAMERA_STEPS.has(r.tool)) || receipts.some((r) =>
            r.tool === 'setShotCamera' ? r.ok === false || new RegExp(`\\b${mm}\\s*mm\\b`, 'i').test(`${r.message ?? ''} ${r.full ?? ''}`)
                : getADTool(r.tool)?.params.some((p) => p.id === 'lens'));
    } },
];
/** The tool the director named that no step of this message ran (a failed or declined run counts as run), else null. */
export function namedActionNotRun(directorWords: string, receipts: readonly NamedReceipt[]): string | null {
    for (const a of NAMED_ACTIONS) if (a.words.test(directorWords) && !(a.ran ? a.ran(directorWords, receipts) : receipts.some((r) => r.tool === a.tool))) return a.tool;
    return null;
}
const namedLabel = (tool: string) => getADTool(tool)?.label ?? tool;
/** G-32 (brain compare, Inkling 2 Small Q4: "Make a loose voice clip of 'Come inside, it's getting cold.' in OpenAI's Coral
 *  voice. Card first." → promised it twice, no tool → "Please ask again"): a job whose ONE tool and EVERY argument are in
 *  the director's own words → that tool's call, for the app to put up its CARD (never a run). Anything less clear → null
 *  (the plain line stays). Pure (tested). ponytail: one row (the voice clip); a new one = a rule here + a test line. */
const QUOTED_WORDS = /["“]([^"”\n]{2,400})["”]|(?:^|[\s(:])['‘](.{2,400}?)['’](?=[\s.,;:!?)]|$)/;
const LOOSE_VOICE_JOB = /\b(?:voice[- ]?(?:clip|over|line)|spoken clip|say|speak|read (?:out|aloud))\b/i;
const NOT_LOOSE_VOICE = /\b(?:character|script|line ?read|scene\s+\d|clone|sample)\b/i;
export function cardFromDirector(directorWords: string): ADToolCall | null {
    const w = directorWords.replace(/[‘’]/g, "'").trim();
    if (!LOOSE_VOICE_JOB.test(w) || NOT_LOOSE_VOICE.test(w)) return null;
    const q = QUOTED_WORDS.exec(w);
    const text = (q?.[1] ?? q?.[2])?.trim();
    if (!text) return null;
    const outside = w.replace(q![0], ' ');
    const voice = [...ELEVEN_VOICES, ...OPENAI_VOICES].find((v) => new RegExp(String.raw`\b${v}(?:'s)?\s+voice\b|\bvoice\s+(?:of\s+|called\s+|named\s+)?${v}\b`, 'i').test(outside));
    // "in a deep voice" names no voice the app has → not clearly mappable.
    if (!voice && /\bvoice\b/i.test(outside.replace(/\bvoice[- ]?(?:clip|over|line)\b/gi, ''))) return null;
    return { tool: 'generateVoice', args: { text, ...(voice ? { voiceId: voice } : {}) } };
}
/** The words beside the card the app put up itself. */
export const CARD_FROM_WORDS_LINE = 'The AD said it would do that but never started, so the app put the card up from your words. Nothing runs until you press it.';
/** What the director reads when the named action still did not run. */
export const didntRunLine = (tool: string) => `I didn't run "${namedLabel(tool)}".`;
function namedNotRunNote(tool: string, receipts: readonly { tool: string }[], words = ''): string {
    const mm = tool === 'setShotCamera' ? lensAsked(words) : null;
    if (mm) return `[studio:named] The director asked for lens ${mm} mm and no step of this message set it (moving or aiming a camera never changes its lens). ` +
        `Call setShotCamera with that shot and lens "${mm}" now, also when you think it is already ${mm} mm — then answer the rest of what they asked. Or say plainly the lens was not set, and why.`;
    const ran = [...new Set(receipts.map((r) => r.tool))].join(', ') || 'no tool';
    return `[studio:named] The director asked for "${namedLabel(tool)}" (${tool}). This message ran ${ran} — not ${tool}. ` +
        `Run ${tool} now (ONE ad-action block; a paid step shows its card), or say plainly "I didn't run ${namedLabel(tool)}" and why.`;
}
/** A tool of this message made or changed something (reads and looks don't count — unless the job asked IS a read). */
function didWorkSince(turns: readonly ADLoopTurn[], readsCount = false): boolean {
    return receiptsSinceDirector(turns).some((r) => r.ok && (readsCount || (!LOOK_ONLY_TOOLS.has(r.tool) && !getADTool(r.tool)?.reads)));
}
/** L-4 (live 2026-11-23: "read the Leo and Witch cards" → 4 reads worked, then "I didn't get that done"): every job the
 *  director gave is a READ ("read / look at / check …", never "read … again" = readScriptAgain, never "aloud" = a voice). */
const READ_JOB = /^\s*(?:(?:ok(?:ay)?|now|please|just|yes|and)[,!.]?\s+)*(?:read|look at|check)\b(?![^.?!]*\b(?:again|aloud|out loud)\b)/i;
export function asksOnlyToRead(words: string): boolean {
    const jobs = sentencesOf(words.replace(/[‘’]/g, "'")).filter(isDirectJob);
    return jobs.length > 0 && jobs.every((s) => READ_JOB.test(s));
}
/** The full text of this message's tool notes (hidden studio lines since the director spoke). */
export function notesSinceDirector(turns: readonly ADLoopTurn[]): string {
    const out: string[] = [];
    for (let i = turns.length - 1; i >= 0; i--) {
        const t = turns[i];
        if (t.role === 'user' && !t.hidden && !t.step) break;
        if (t.role === 'user' && t.hidden && t.content.startsWith('[studio]')) out.unshift(t.content);
    }
    return out.join('\n');
}
/* KR4-8: the kind of thing a paid tool makes, in the director's words. A tool with no kind here is never held. */
// ad-diner-slips D-3 (paid run 2026-12-02: "half the FRAME is the street … describe what the SHOT sees" → a paid picture card): the
// third column = words that also just describe a shot; they ask for the paid thing only with a make word beside them.
const PICTURE_EDIT_TOOLS: ReadonlySet<string> = new Set(['editPicture', 'expandPicture', 'upscalePicture', 'anglePicture', 'enhanceFace', 'composeShotPicture']);
const SOUND_MAKE_TOOLS: ReadonlySet<string> = new Set(['generateVoice', 'generateSfx', 'generateMusic', 'lipsync']);
const KIND_WORDS: readonly [ReadonlySet<string>, RegExp, RegExp?][] = [
    [IMAGE_TOOLS, /\b(?:pictures?|images?|stills?|(?:first|last|start|end)[- ]frames?|storyboards?|photos?|portraits?|draw\w*|paint\w*|redo|remake|again|retry|another)\b/i,
        /\bframes?\b|\blooks?\b(?!\s+(?:at|to|towards?|into|out|up|down|left|right|past|over|through|north|south|east|west)\b)/i],
    [VIDEO_TOOLS, /\b(?:videos?|clips?|animat\w*|motion|movie|render\w*|segments?|redo|remake|again|retry|another)\b/i, /\bshots?\b/i],
    [LINE_READ_PAID, /\b(?:reads?|takes?|voices?|lines?|says?|speak\w*|samples?|preview\w*|narrat\w*|dialogue|redo|again|another)\b/i],
    [PICTURE_EDIT_TOOLS, /\b(?:pictures?|images?|stills?|photos?|portraits?|storyboards?|edit\w*|fix\w*|chang\w*|expand\w*|extend\w*|widen\w*|outpaint\w*|upscal\w*|bigger|larger|sharp\w*|enhanc\w*|4k|8k|resolution|faces?|angles?|turn\w*|rotat\w*|remov\w*|replac\w*|clean\w*|compos\w*|layers?|redo|remake|again|retry|another)\b/i],
    [SOUND_MAKE_TOOLS, /\b(?:voices?|say\w*|speak\w*|spoken|reads?|narrat\w*|talk\w*|dialogue|lines?|clone\w*|sounds?|sfx|effects?|noises?|audio|music\w*|scores?|songs?|themes?|ambien\w*|tracks?|lips?|lip-?sync\w*|clips?|redo|again|retry|another)\b/i],
];
const WEAK_ASKED = /\b(?:run|start|shoot|film|roll|do|try|finish)\b|^\s*(?:(?:ok(?:ay)?|now|then|and|next)[,!.]?\s+)+shot\b/i;
/** The words name this kind of paid thing: a sure word, or a describing word ("frame", "shot") with a make word. */
const namesKind = ([, sure, weak]: (typeof KIND_WORDS)[number], words: string): boolean =>
    sure.test(words) || (!!weak && weak.test(words) && (MAKE_ASKED.test(words) || WEAK_ASKED.test(words)));
const kindName = (set: ReadonlySet<string>): string => set === IMAGE_TOOLS ? 'a picture' : set === VIDEO_TOOLS ? 'a video'
    : set === LINE_READ_PAID ? 'a voice read' : set === PICTURE_EDIT_TOOLS ? 'a picture edit' : 'a sound';
const BARE_YES = /^\s*(?:yes|yep|yeah|sure|ok(?:ay)?|go(?: ahead)?|do it|please|make it|sounds good|great|perfect)\b/i;
/** ad-approval-loop (live 2026-12-09): a typed answer to the Go-ahead card on screen that IS its yes ("Yes — add them",
 *  "go ahead") — never a yes that changes the ask ("yes, but use Matte", "ok, not that one"). Pure; the chat hook runs the
 *  card on it exactly like the click. */
export const isGoAheadReply = (words: string): boolean =>
    BARE_YES.test(words) && !/\b(?:but|instead|not|don['’]?t|no|wait|change|different|except|rather|which|what|how)\b|\?/i.test(words);
/** The words that count as the director's ask for this message: their message; a bare "yes" also takes the AD's offer
 *  it answers and the message before; a short answer ("16:9") takes the message before. */
export function askedWords(turns: readonly ADLoopTurn[]): string {
    const [now, before = ''] = directorMessages(turns, 2);
    if (!now) return '';
    if (BARE_YES.test(now)) return `${now}\n${lastShownReply(turns)}\n${before}`;
    // AD-FIX K2 (MT-3): "First frame." / "Ingredients." answering the AD's "First frame or Ingredients?" = the go-ahead
    // for the make the director asked one message before (its tool is now named) — no second "Yes." needed.
    if (answersStartQuestion(now, lastShownReply(turns))) return `${now}\n${before}`;
    const short = now.trim().split(/\s+/).length <= 4 && !KIND_WORDS.slice(0, 3).some(([, re, weak]) => re.test(now) || weak?.test(now)) && asksDirector(lastShownReply(turns));
    return short ? `${now}\n${before}` : now;
}
/** MT-3: the director's message is a short Start from answer ("First frame.", "Ingredients please") to the AD's own
 *  "First frame or Ingredients?" question. Pure (tested). */
export function answersStartQuestion(now: string, adAsked: string): boolean {
    return now.trim().split(/\s+/).length <= 6 && !!startFromAskedIn(now) && /first[- ]frame\b[^?]*\bingredients\b[^?]*\?|ingredients\b[^?]*\bfirst[- ]frame\b[^?]*\?/i.test(adAsked);
}
/** AD-FIX M1 (KC8-2, Klotho check 8: "Conductor's Wand and Conductor's Podium still need pictures." — no question, though
 *  the read said "Ask the director which to make"): a reply after bibleStatus' free list of missing pictures that asks
 *  nothing → the app's plain question to append. null = nothing missing, or the reply already asks. Pure (tested). */
export function pictureChoiceQuestion(reply: string, receipts: readonly ADReceipt[]): string | null {
    if (/\?/.test(reply)) return null;
    const r = [...receipts].reverse().find((x) => x.ok && x.tool === 'bibleStatus' && /cards? still needs? a picture: /.test(x.message));
    const m = r && /still needs? a picture: (.+?)\. Each shot/.exec(receiptText(r));
    if (!m) return null;
    const names = m[1].split(/, (?=[^,]+\((?:shown|hidden)\))/).map((n) => n.replace(/\s*\((?:shown|hidden)\)\s*$/, '').trim()).filter(Boolean);
    return names.length ? `Which should I make — ${names.join(', ')}, or none?` : null;
}
/** KR4-8: the kind word a paid tool needs that the ask lacks → that kind ("picture"), else null (asked, or no kind known). */
/* AD-FIX L1 (KC7-5, Klotho check 7): "Which cards still need a picture?" has the kind word ("picture") but is a QUESTION,
   not an ask to make — a paid card after it was nobody's ask. A question with no make word = no spend asked. */
const QUESTION_ASK = /\?\s*$|^\s*(?:which|what|whose|who|where|when|why|how|does|do|did|is|are|was|were|has|have)\b/i;
const MAKE_ASKED = /\b(?:make|makes|making|create|generate|draw|paint|render|redo|remake|retry|fill|give|add|go ahead|do it|can you|could you|would you|let's|i want|i'd like)\b/i;
export function unaskedSpend(tool: string, asked: string): string | null {
    const row = KIND_WORDS.find(([set]) => set.has(tool));
    const now = asked.trim().split('\n')[0];
    if (row && QUESTION_ASK.test(now) && !MAKE_ASKED.test(asked)) return kindName(row[0]);
    if (!row || !asked.trim() || namesKind(row, asked)) return null;
    return kindName(row[0]);
}
/** ad-diner-slips D-4 ("Job · 3 of 4 steps done — not done: Make a shot's picture" — nobody asked for that picture): a plan's
 *  paid steps the director's words did not ask for are left out of the job. Pure (tested). */
export function askedPlanSteps(steps: readonly unknown[], asked: string): { kept: unknown[]; dropped: string[] } {
    const dropped: string[] = [];
    const kept = steps.filter((s) => {
        const tool = String((s as { tool?: unknown } | null)?.tool ?? '');
        const out = asCalled(getADTool(tool), ((s as { args?: Record<string, unknown> } | null)?.args) ?? {})?.classification === 'costly' && !!unaskedSpend(tool, asked);
        if (out) dropped.push(namedLabel(tool));
        return !out;
    });
    return { kept, dropped };
}

/** KR3-13: the longest lead line kept before a picture/video card; anything else is the AD's own picture paragraph. */
export const PICTURE_LEAD_MAX = 90;
/** KR3-13 (Klotho rerun 3, 2026-11-17): the words before a picture/video tool call → its first sentence when that is one
 *  short line, else nothing. `cut` = what was held back ('' when nothing was). */
export function pictureLead(tool: string, lead: string): { text: string; cut: string } {
    const t = lead.trim();
    if (!t || !(IMAGE_TOOLS.has(tool) || VIDEO_TOOLS.has(tool))) return { text: lead, cut: '' };
    const first = sentencesOf(t)[0] ?? '';
    const keep = first.length <= PICTURE_LEAD_MAX ? first : '';
    return keep === t ? { text: lead, cut: '' } : { text: keep, cut: t };
}

/** What the director reads when the step cap ends the turn: the cap, by number, and the last failure if any. */
export function maxStepsMessage(lastFail: { label: string; message: string } | null): string {
    return `I stopped after ${MAX_STEPS} steps — that's the most I take for one message — so what you asked may not be finished.` +
        (lastFail ? ` The last step that failed: ${lastFail.label} — ${lastFail.message.trim().replace(/[.\s]*$/, '.')}` : '') +
        ' Tell me to carry on and I will pick up from here.';
}

/**
 * A turn that ends after the director asked for work, where steps FAILED, nothing was made or changed (only
 * reads/looks, if anything, worked), and the reply neither asks nor admits it → the app's own plain line
 * naming what didn't happen and the real failure. Null when the reply is a question or already says so.
 */
export function stallLine(directorWords: string, receipts: readonly ADReceipt[], reply: string): string | null {
    const failed = receipts.filter((r) => !r.ok);
    if (!failed.length || !GO_WORDS.test(directorWords) || asksDirector(reply)) return null;
    if (receipts.some((r) => r.ok && !LOOK_ONLY_TOOLS.has(r.tool) && !getADTool(r.tool)?.reads)) return null;
    if (/\b(didn['’]?t|did not|couldn['’]?t|could not|can['’]?t|cannot|failed|unable|wasn['’]?t|weren['’]?t|nothing was)\b/i.test(reply)) return null;
    const last = failed[failed.length - 1];
    const times = failed.filter((r) => r.tool === last.tool).length;
    return `I didn't do what you asked — nothing was made or changed. ${getADTool(last.tool)?.label ?? last.tool} ` +
        `${times > 1 ? `failed ${times} times` : 'failed'}; the last answer was: ${forDirector(last.message)}`;
}

/** Tool messages carry notes meant for the AD ("Tell the director plainly.", "Do not say it was exported.").
 *  The app's own line quotes the message to the director, so those notes are dropped (live 2026-11-10, export). */
export function forDirector(message: string): string {
    const kept = message.split(/(?<=[.!?])\s+/).filter((s) => !/\b(tell|ask) the director\b|^do not (say|claim|call)\b|\bthe director\b/i.test(s.trim()));
    return (kept.join(' ').trim() || message).trim();
}

/**
 * Live 2026-11-10 ("Three canvas moves: …", nothing ran, no heads-up): the director's message said go, NOTHING ran
 * since (no tool at all), and the reply lays the work out (steps / a list / first-then) without asking or saying
 * it can't. A plain answer to a question is never caught: the director's message must be a go, not a question.
 */
export function announcedNothingRan(directorWords: string, receipts: readonly ADReceipt[], reply: string): boolean {
    const words = directorWords.trim();
    if (receipts.length || !GO_WORDS.test(words) || /\?\s*$/.test(words) || asksDirector(reply)) return false;
    if (/\b(can['’]?t|cannot|couldn['’]?t|won['’]?t|unable|not able|isn['’]?t (?:open|possible))\b/i.test(reply)) return false;
    return /\b(steps?|moves?|plan|first|then|next|now)\b|:\s*\S/i.test(reply);
}

/** The director's last typed message (hidden studio notes excluded). */
/** The AD's last shown reply before the director's latest message ('' if none). */
export function lastShownReply(turns: readonly ADLoopTurn[]): string {
    let i = turns.length - 1;
    while (i >= 0 && !(turns[i].role === 'user' && !turns[i].hidden && !turns[i].step)) i--;
    for (i -= 1; i >= 0; i--) {
        const t = turns[i];
        if (t.role === 'user' && !t.hidden && !t.step) return '';
        if (t.role === 'assistant' && !t.hidden && !t.step && t.content.trim()) return t.content;
    }
    return '';
}
/** The director's last `n` messages, newest first. */
export function directorMessages(turns: readonly ADLoopTurn[], n: number): string[] {
    const out: string[] = [];
    for (let i = turns.length - 1; i >= 0 && out.length < n; i--) {
        const t = turns[i];
        if (t.role === 'user' && !t.hidden && !t.step) out.push(String(t.content ?? ''));
    }
    return out;
}
function lastDirectorWords(turns: readonly ADLoopTurn[]): string {
    for (let i = turns.length - 1; i >= 0; i--) {
        const t = turns[i];
        if (t.role === 'user' && !t.hidden) return String(t.content ?? '');
    }
    return '';
}

/** H-RUN-91: the paid call whose card a lookUpPrice answer puts up (only a REAL call — `tool` + `args` — never the
 *  example call a rate question builds). Pure (tested). */
export function quoteCardCall(tool: string, result: ADToolResult): ADToolCall | null {
    if (tool !== 'lookUpPrice' || !result.ok) return null;
    const d = result.data as { card?: boolean; call?: ADToolCall } | undefined;
    return d?.card && d.call?.tool ? d.call : null;
}

/** H-RUN-80: the director asked to SEE it before it is made ("show me … before", "wait for my go", "don't make it
 *  yet", "ask me first") — then a project cap never pre-approves; the card always asks. Pure (tested). */
export function askedToSeeFirst(words: string): boolean {
    const w = words.replace(/[\u2018\u2019]/g, "'");
    return /\bshow me\b[^.!?]*\b(before|first)\b/i.test(w)
        || /\bwait (for|on|until) (my|me|i)\b/i.test(w)
        || /^\s*(wait|hold on|hold it|not yet)\b/i.test(w)
        || /\b(don'?t|do not)\s+(make|run|start|render|generate|spend|do)\b[^.!?]*\byet\b/i.test(w)
        || /\b(ask|check with) me (first|before)\b/i.test(w)
        || /\bbefore (you|making|running|spending|rendering|generating)\b[^.!?]*\b(show|ask|tell)\b/i.test(w)
        || /\b(let me|i want to|i'?d like to) (see|approve)\b[^.!?]*\b(first|before)\b/i.test(w);
}

/** Words that ARE the go: "go ahead", "make…", "redo…", "yes". A question about it ("what would Sal look like?") is not. */
const GO_WORDS = /\b(go ahead|go|do it|yes|yep|make|remake|redo|create|generate|draw|render|start|run|proceed)\b/i;
/** Owner 2026-10-30: when the director's own message asked for the work, a step the AD PLANNED for that message
 *  runs without a second "Go ahead" button. Unplanned spends still ask. AD-A1: a look that SPENDS (runFilmCheck:
 *  look-only + costly) is left out of the plan's steps, so the plan's LOOKS count too — once each. */
export function directorAskedFor(turns: readonly ADLoopTurn[], tool: string): boolean {
    const words = lastDirectorWords(turns).trim();
    if (!words || !GO_WORDS.test(words)) return false;
    if (/^(what|how|why|would|could|should|which|is|are|does|do you think)\b/i.test(words) && /\?\s*$/.test(words)) return false;
    const job = jobOf(currentADMove());
    // No declared plan (live 2026-10-30: the AD skipped planJob) → the director's go covers what this message asked.
    if (!job || job.auto) return true;
    if (job.looks?.some((l) => l.tool === tool && !l.used)) return true;
    return job.steps.some((s) => s.tool === tool && !s.unplanned && s.state !== 'done' && s.state !== 'declined');
}
/** The first planned step nobody has touched yet (waiting-for-ok / failed / declined are the director's or the tool's word, not a stall). */
export function nextNotStarted(job: ReturnType<typeof jobOf>): { tool: string; what: string } | null {
    if (!job) return null;
    if (job.steps.some((s) => s.state === 'waiting-for-ok')) return null;
    return job.steps.find((s) => s.state === 'not-started' && !s.unplanned) ?? null;
}
/** A reply that asks the director something ends the turn on purpose. */
export function asksDirector(text: string): boolean {
    // AD-FIX K2 (MT-4: "First frame or Ingredients for Shot 1B? **First frame** = …" was caught as job-not-started):
    // ANY sentence of the reply that ends in "?" outside a code block is a question to the director.
    const t = text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ');
    return /\?(?:\*\*|_|\*)?(?=\s|$)/.test(t);
}
export function planNudgeNote(step: { tool: string; what: string }): string {
    return `[studio:job] Your plan's next step has not started: "${step.what}" (${step.tool}). Your reply did not run it and asked the director nothing, so nothing is happening. ` +
        'Run that step now with an ad-action block. If you cannot, tell the director plainly why and what you need.';
}

/* ── AD-F17 (hole #46): "Next I would rename the three layers." = the next part of the ask, named and not done.
   Only a sentence that OPENS with a next-step lead counts ("Next/Then/After that I would…", "The next step is to…",
   "Next up: …", "Luego renombraría…"). An offer, a suggestion or a condition ("if you want") is not a stall. */
const NEXT_NUDGES = 2;
const NEXT_LEAD = /^\s*(?:and\s+)?(?:next|then|now|after that|afterwards?|second|third|finally)\b[\s,:\u2014-]*/i;
const NEXT_I = /^(?:I(?:'d| would|'ll| will| am going to|'m going to| can)|I plan to|I want to)\s+((?:(?:then|also|like to|go on to|move on to)\s+)*)(\p{L}+)/iu;
const NEXT_STEP_IS = /^\s*(?:the\s+)?next\s+(?:step\s+(?:is|would be|will be)(?:\s+to)?|up)[\s,:\u2014-]*(\p{L}+)/iu;
const NEXT_ES = /^\s*(?:y\s+)?(?:luego|después|despues|a continuación|a continuacion)[\s,:]+(?:(?:voy a|paso a|pasaría a|iría a)\s+)?(\p{L}+(?:ría|ré|ar|er|ir))\b/iu;
const NOT_A_STEP = new Set([
    'be', 'suggest', 'recommend', 'ask', 'wait', 'need', 'say', 'tell', 'explain', 'love', 'like', 'leave', 'stop',
    'think', 'keep', 'stay', 'have', 'hold', 'let', 'know', 'see', 'note', 'mention', 'propose', 'help',
]);
const OFFER = /\b(if you|if that|once you|when you|want me|would you|shall I|should I|do you|your call|your OK|your go|happy to|let me know|tell me|whenever|si quieres|si te parece)\b/i;

/** The step a reply names as "next" without doing it, from the verb on ("rename the three layers"), or null. */
export function announcedNextStep(text: string): string | null {
    for (const raw of sentencesOf(text.replace(/[\u2018\u2019\u02BC\u2032]/g, "'"))) {
        const s = raw.replace(/[.!\s]+$/, '');
        if (OFFER.test(s) || /\?/.test(s)) continue;
        const es = NEXT_ES.exec(s);
        if (es) return s.slice(es.index + es[0].length - es[1].length).trim();
        const isStep = NEXT_STEP_IS.exec(s);
        if (isStep) {
            if (NOT_A_STEP.has(isStep[1].toLowerCase())) continue;
            return s.slice(isStep[0].length - isStep[1].length).trim();
        }
        const body = s.replace(NEXT_LEAD, '');
        if (body === s) continue;
        const m = NEXT_I.exec(body);
        if (!m) {
            // "Now sound…" (Axon's grid check 2026-11-07): a lead word + a trailing "…" is a step it is ABOUT to do,
            // said and then the reply ended — no tool, no question. The bare words are the step.
            const trailing = /(?:\u2026|\.\.\.)\s*$/.test(raw) ? body.replace(/[\u2026.\s]+$/, '').trim() : '';
            const first = trailing.match(/^\p{L}+/u)?.[0]?.toLowerCase();
            if (trailing && first && !NOT_A_STEP.has(first) && !/^(?:i|we|you|it|that|this)$/.test(first)) return trailing;
            continue;
        }
        if (NOT_A_STEP.has(m[2].toLowerCase())) continue;
        return body.slice(m[0].length - m[2].length).trim();
    }
    return null;
}
export function continueNote(what: string): string {
    return `[studio:continue] You named your next step ("${what}") but did not run it and asked the director nothing, so the work stopped halfway. ` +
        'If the director asked for it in this message, run it now with an ad-action block; do not wait to be asked again. ' +
        'If that step costs money, still call it: the app asks the director for the OK first. ' +
        'If it was only your own idea, ask the director with a question instead.';
}

/** Job state (#10): the APP says which planned steps were not done — never left to the reply. */
export function showUnfinishedJob(add: (t: ADLoopTurn) => void): void {
    const job = jobOf(currentADMove());
    const line = unfinishedLine(job);
    if (!line) {
        const all = jobLine(job); // honesty #3: a finished 2+ step job is shown too ("Job · 3 of 3 steps done")
        if (all) add({ role: 'assistant', content: '', step: all });
        return;
    }
    add({ role: 'assistant', content: '', step: line });
    add({ role: 'user', hidden: true, content: `[studio:job] ${line}. Do not say the job is finished; tell the director what is left if asked.` });
}

/** The last words the director SAW from the AD since their message (a lead line shown with an action), or ''. */
/** FIX N1: every sentence of `text` is already in `shown` (markdown, spaces and case ignored) — nothing new to show. */
export function saidAlready(text: string, shown: string): boolean {
    const norm = (x: string) => x.replace(/\*+|`+/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
    const have = new Set(sentencesOf(shown).map(norm));
    const said = sentencesOf(text).map(norm).filter(Boolean);
    return said.length > 0 && said.every((x) => have.has(x));
}
export function lastShownLead(turns: readonly { role: string; content: string; hidden?: boolean; step?: string }[]): string {
    for (let i = turns.length - 1; i >= 0; i--) {
        const t = turns[i];
        if (t.hidden || t.step) continue;
        if (t.role === 'user') return '';
        if (t.role === 'assistant' && t.content.trim()) return t.content;
    }
    return '';
}
