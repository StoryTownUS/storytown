/* ═══════════════════════════════════════════════════════════════
   Assistant Director (AD) — Tool Executor + ask-first gate
   ───────────────────────────────────────────────────────────────
   Turns a model-emitted tool call into a real app action, applying
   the leash (HOW_STORYTOWN_WORKS §1.1):
     - reversible → run immediately, report what happened.
     - costly     → do NOT run; return a pending approval the UI must
                    confirm before a second, approved call executes.

   House laws honored:
     - Loud errors: every failure returns ok:false with the real reason;
       nothing hides behind a green success.
     - Identity by id: tools resolve targets by id, never array position.
   ═══════════════════════════════════════════════════════════════ */

import { saidWith } from './ad-shot-agreement';
import { classifyFailure, isAskDirector, askDirectorSay } from './ad-errors';
import { isCodeCrash, crashLine, reportCrash } from './ad-crash-words';
import { scrubText } from '@/lib/reports/scrub';
import { scrubForRecord } from './ad-secret-scrub';
import { lookUpTargets, directorTalk, linkTimelineShot, kindsOf, LOOKED_UP, TARGET_PARAMS, type TargetLookup } from './ad-target-check';
import { liveWorld } from './ad-lookup'; import { nameTheShotAsked, withVideoWarn } from './ad-pay-warnings';
import type { LookupRecord } from './ad-lookup';
import { tickJob, loadedAreasOf, loadAreasOnJob } from './ad-job';
import { getADArea } from './ad-areas';
import { logADAction, targetsOf, type ADVerification } from './ad-action-log';
import { beginADStep, endADStep, currentADMove } from '@/lib/undo/ad-step-undo';
import { LOOK_ONLY_TOOLS, NO_CLICK_MARK, CLICKED_MARK, billedLine, isRefusalCard } from './ad-honesty';
import { getUsageEvents } from '@/lib/usageStore';
import { confirmChange, runConfirm, flawLine, wideScope, NAMED_ONLY, MEDIA_CHECKED, SELF_CHECKED, CONFIRMS } from './ad-change-check';
import { snapshotWorld, diffWorld, idsIn, unasked, changeWords, changeSummary, changeDetailLine, type World, type WorldChange } from './ad-world';
import { claimsIn, checkLanding, checkedLine, failedLine, liveReaders, type LandingReaders, type LandingVerdict } from './ad-landing-check';
import { landLater, factsOf, type LandSinks } from './ad-background-job';
import type { ADParamPick, ADTool, ADToolCall, ADToolResult } from './ad-types';
import { asCalled } from './ad-types';
import { waitingShotPicture } from './ad-shot-picture';
import { jobTurns } from '@/stores/ad-conversation-store';
import { withSuffix, shownText } from './ad-plain-names';
import { readStepLine } from './ad-read-lines';
import { getADTool, isToolShown, AD_TOOLS } from './ad-tools';
import { NO_TOOL_NAME_MESSAGE, unknownToolMessage, closeChoice, usedLine, squash } from './ad-call-repair';
import { evaluateBudget, NO_SPEND_ASK_FIRST, type BudgetVerdict } from './ad-budget';
import { currentProjectId } from '@/stores/ad-budget-store';
import { approvalModeNow } from './ad-approval-mode';
import { quoteLine } from './ad-job-quote';
import { currentADSignal } from './ad-stop';
import { waitStoppable, stoppedWhileLine, tookTooLongLine } from './ad-wait';
import {
    recordAD, snapshotItems, madeSince, beginADWork, endADWork, boundForRecord,
    type ADRecordSource,
} from './ad-recorder';

/**
 * Read the project's cap verdict for one costly call, never throwing: any
 * failure degrades to the old 'none' path (ask), so a broken budget read can
 * never block a call or, worse, silently auto-run one. Loud in the console.
 */
async function safeEvaluateBudget(
    tool: ADTool,
    args: Record<string, unknown>,
): Promise<BudgetVerdict> {
    const projectId = currentProjectId();
    try {
        return await evaluateBudget(tool, args, projectId);
    } catch (err) {
        console.warn(`[AD budget] gate read failed for "${tool.key}" — asking as before`, err);
        return {
            kind: 'none', estimateUsd: null, capUsd: null, remainingUsd: null,
            spentUsd: 0, withinLine: '', overPrompt: '',
        };
    }
}

export interface ADExecuteOptions {
    /** KR-9: the call came from the model's reply (ad-loop) — settings the tool doesn't list are refused (`checkArgNames`). */
    fromModel?: boolean;
    /**
     * When true, the caller has already obtained user approval for a costly
     * tool, so the gate is bypassed for this single call. Reversible tools
     * ignore this. Default false.
     */
    approved?: boolean;
    /** S25 polish: the ask card the director approved (its words) — handed to the tool's run (`ctx.card`). */
    card?: string;
    /**
     * Set when a project CAP pre-approved this call (verdict 'fits'): the plain
     * line the step UI shows — 'Within your $X project budget — $Y left'.
     * Undefined for a user-approved call and for reversible tools.
     */
    withinBudget?: string;
    /**
     * The evaluated money line for the approval card (set on an over-cap 'over' verdict;
     * absent when no cap is set). Mirrors ADPendingApproval.budget.
     */
    budget?: string;
    /** Who is driving this call, for the experience record. Default: the director in the chat. */
    source?: ADRecordSource;
    /** The director's OWN message asked for this planned step (owner 2026-10-30: "If the user says go ahead it
     *  means go ahead. There is no need to now click another button"). Counts as the OK unless it would cross a
     *  project cap. Set only by the loop, only for a step in the plan for that message. */
    directorAsked?: boolean;
    /** A Redo after a failed check: ALWAYS the director's yes — no go word, no budget cap runs it for him. */
    mustAsk?: boolean;
    /** H-RUN-80: the director's message asked to see it first — a project cap never pre-approves this call. */
    showFirst?: boolean;
    /** H-RUN-91: the call a price quote (lookUpPrice) just priced — its pay card goes up NOW, waiting for the click, in
     *  every approval mode (a quote is never a go). The card carries the priced cell + its line. */
    quoteCard?: boolean;
    /**
     * Set by the work loop for a call the MODEL chose (AD-T2): the page the director is on at THIS step.
     * AD-T3: a tool outside that page's set (+ departments already opened this request) is NOT refused:
     * its department opens for this request and the tool runs under the same approval rules; the result
     * says "(opened the <Department> tools for this request)". Absent for app-run calls (cards, drops, MCP).
     */
    onPage?: { page: string | null | undefined };
}

export type ADExecuteOutcome = ({
    /** ad-lookup-1: what THE lookup found for each named target (status + plain name + choice count — no ids). */
    lookup?: LookupRecord[];
}) & (
    | {
        status: 'done'; result: ADToolResult;
        /** Set when a project cap pre-approved this call — the plain 'Within your $X …' line to show. */
        withinBudget?: string;
    }
    | {
        status: 'needs-approval'; tool: string; args: Record<string, unknown>; prompt: string;
        /** The money line for the approval card when a cap was evaluated (over/at-cap); absent with no cap. */
        budget?: string;
        /** ad-approval-loop: this card only confirms a target the brain picked ("Do you want X for Y?"). Its yes re-runs
         *  the call through every gate (`mustAsk`) — a paid / destroying step still gets its own price / overwrite card. */
        confirmsTarget?: true;
        /** ad-approval-loop-2: a target question with candidates — one button each (value = the candidate's id); the pick
         *  replaces `choiceFor` in the args before the re-run. */
        choices?: ReadonlyArray<{ label: string; value: string }>;
        choiceFor?: import('./ad-target-check').ChoiceFor;
    }
    | { status: 'error'; result: ADToolResult });

/** Video tools whose pay card names ONE grid cell (video-cell) — the run is pinned to it. */
const VIDEO_CELL_TOOLS: ReadonlySet<string> = new Set(['generateVideo', 'makeSegment', 'changeClip', 'perfTransfer', 'runPictureToolCard']);
/** Sound tools whose pay card names ONE sound cell (sound-cell) — the run is pinned to it via `engine`. */
export const SOUND_CELL_TOOLS: ReadonlySet<string> = new Set(['generateVoice', 'generateMusic', 'generateSfx', 'lipsync']);

/** FIX R1 (KC13-5, Klotho check 13: the pay card's "Wait: …" sat mid-card, before "Go ahead? engine · length · size"): the
 *  card's wait sentence moves to its LAST line. Pure (tested); a card with no wait is unchanged. */
export function waitLast(card: string): string {
    const m = / ?Wait: (?:[^.]|\.(?=\d))*\.(?=\s|$)/.exec(card);
    if (!m) return card;
    const rest = (card.slice(0, m.index) + card.slice(m.index + m[0].length)).replace(/\s{2,}/g, ' ').trimEnd();
    return `${rest}\n${m[0].trim()}`;
}

/** The card always names engine · provider (H-RUN-80): add it when the question doesn't. Applied to the FINAL ask of
 *  every variant — the cap card, the "no clear price yet" card, the big-job card, a redo card (H-RT-10/11: the over-cap
 *  variants dropped it). An engine that could not be worked out is said, never left blank. */
export function withEngine(q: string, v: BudgetVerdict): string {
    if (v.lines) return q.includes(v.lines) ? q : `${q}\n${v.lines}`; // G-3: a batch's own lines (what runs, how many)
    // G-3 (live: "…smaller.."): words that already end a sentence get no second period — the ONE join.
    if (v.engine) return q.includes(v.engine) ? q : `${q} Engine: ${v.engine.replace(/[.!?…]\s*$/, '')}.`;
    return `${q} Engine: not known before the run — I couldn't work out which engine your keys would use.`;
}

/** Basic type/required validation of args against the tool's param schema. */
function validateArgs(toolKey: string, args: Record<string, unknown>): string | null {
    const tool = getADTool(toolKey);
    if (!tool) return unknownToolMessage(toolKey, AD_TOOLS);
    for (const p of tool.params) {
        const v = args[p.id];
        const missing = v === undefined || v === null || v === '';
        if (p.required && missing) return `Missing required parameter "${p.id}".`;
        if (!missing && p.type === 'enum' && p.options && !p.options.includes(String(v))) {
            return `Parameter "${p.id}" must be one of: ${p.options.join(', ')}.`;
        }
        if (!missing && p.type === 'number' && Number.isNaN(Number(v))) {
            return `Parameter "${p.id}" must be a number.`;
        }
        if (!missing && p.type === 'object' && typeof v !== 'object') {
            return `Parameter "${p.id}" must be an object.`;
        }
    }
    return null;
}

/**
 * The approval question the director sees. A tool's own `ask` builds it from
 * the real args (what will happen, plainly); the fallback is still a plain
 * question, never jargon like "pipeline" or "money/GPU". A broken `ask` must
 * not block the approval, so it falls back loudly in the console.
 */
export function askFor(tool: ADTool, args: Record<string, unknown>): string {
    if (tool.ask) {
        try {
            const q = tool.ask(args).trim();
            if (q) return q;
        } catch (err) {
            console.warn(`[AD] ask() failed for "${tool.key}" — using the plain fallback`, err);
        }
    }
    // H-RT-11: never "your AI engine" — a free ask-first tool runs none; a paid one gets its real engine · provider (withEngine).
    return NO_SPEND_ASK_FIRST.has(tool.key)
        ? `${tool.menu?.label ?? tool.label}? No AI engine runs and nothing is spent. Go ahead?`
        : `${tool.menu?.label ?? tool.label}? Go ahead?`;
}

/** What the money gate decided for one costly call: run it, or ask with this question. */
export type CostlyGate = { run: true; withinBudget?: string } | { ask: string; budget?: string };

/**
 * The money gate for ONE costly call — pure, so the rule is tested as code (never a prompt line).
 * In this order:
 *   1. would cross the project cap (or price/ledger unknown under a cap) → ask with the money line. Every mode.
 *   2. owner rule #55: a single job over $3 → ask with its real size, length, price and the cheaper
 *      size. Every mode — a go word, a cap that fits or Off never covers it.
 *   3. Off → run (the receipt says no Go ahead was clicked).
 *   4. Manual → ask (the question carries the real size + price when known).
 *   5. Smart (owner H-RUN-80, 2026-11-11: "a paid run never starts without the director's click on a card that
 *      shows engine · provider · real size · real length · price"): a $0 job runs; a project cap that fits may
 *      pre-approve ONLY when the director did not ask to see it first ("show me … before", "wait for my go",
 *      "don't make it yet" → `showFirst`). Everything else asks — the director's go word in the chat, or a price
 *      under $3, no longer starts a paid run (live 2026-11-11: AD Full Run spent without one click).
 */
export function costlyGate(
    verdict: BudgetVerdict,
    mode: 'manual' | 'smart' | 'off',
    directorAsked: boolean,
    ask: () => string,
    showFirst = false,
): CostlyGate {
    const withQuote = (q: string) => (verdict.quote ? `${q} ${capitalize(quoteLine(verdict.quote))}.` : q);
    // Cloud GPU rent / extend (owner 2026-11-14): the rent's own card + the limit line — always the director's click
    // (it bills by the hour on their RunPod account; a cap or Off never starts one).
    if (verdict.card) {
        if (verdict.kind === 'over') return { ask: `${verdict.card} ${verdict.overPrompt}`, budget: verdict.overPrompt };
        return { ask: `${verdict.card} ${verdict.kind === 'fits' ? `${verdict.withinLine}. ` : ''}Go ahead?` };
    }
    if (verdict.kind === 'over') return { ask: verdict.overPrompt, budget: verdict.overPrompt };
    // GRID-GAPS: the maker publishes no price → the card says so and only the director's click runs it
    // (never approval Off, never a cap — there is no number for a cap to cover).
    if (verdict.mustClick) return { ask: `${ask()} ${capitalize(verdict.mustClick)} — it runs only if you click yes.` };
    if (verdict.bigJob) return { ask: verdict.bigPrompt || withQuote(ask()) };
    // H-RUN-91: "show me the card and WAIT for my go" holds in Off too — the card goes up, nothing runs.
    if (mode === 'off' && !showFirst) return { run: true, ...(verdict.kind === 'fits' ? { withinBudget: verdict.withinLine } : {}) };
    if (mode === 'manual') return { ask: withQuote(ask()) };
    if (verdict.estimateUsd === 0) return { run: true }; // free (your computer) — nothing paid
    if (verdict.kind === 'fits' && !showFirst) return { run: true, withinBudget: verdict.withinLine };
    void directorAsked; // H-RUN-80: a go word in the chat is not a click on the card
    return { ask: withQuote(ask()) };
}

const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/**
 * Execute one AD tool call, applying the ask-first gate.
 * Never throws — failures come back as {status:'error'} with a loud message.
 * Every call is recorded (when recording is on) — this is the AD's ONE door.
 */
export async function executeADTool(
    raw: ADToolCall,
    opts: ADExecuteOptions = {},
): Promise<ADExecuteOutcome> {
    // AD-CALL-1: a call from outside the model's parser (the live bridge, a script) may carry no name or no
    // args object — read it as { tool: '' } so the record and the reply say "no tool name", never "undefined".
    const call: ADToolCall = {
        tool: typeof raw?.tool === 'string' ? raw.tool : '',
        args: raw?.args && typeof raw.args === 'object' && !Array.isArray(raw.args) ? raw.args : {},
    };
    const source = opts.source ?? 'director-chat';
    const started = Date.now();
    const before = snapshotItems();
    const calledAs = asCalled(getADTool(call.tool), call.args); // read BEFORE it runs (P-2: a free retry is free only until it lands)
    beginADWork();
    let outcome: ADExecuteOutcome;
    try {
        outcome = await executeInner(call, opts);
    } finally {
        endADWork();
    }
    // AD-CRASH-1 #5 — THE one place a code crash ("x is not a function", "Cannot read properties of…",
    // TypeError…) becomes plain words + one bug report through the app's own sendBugReport. Every door
    // (model call, ask-card yes, app-run card, MCP) passes here, and so does a crash a tool's own guard
    // caught and returned as ok:false. The raw words go to the report and the record only, scrubbed.
    let crash: string | null = null;
    if (outcome.status === 'error' && outcome.result.errorKind !== 'stopped' && outcome.result.errorKind !== 'test-switch'
        && isCodeCrash(outcome.result.message)) {
        const raw = outcome.result.message;
        const label = getADTool(call.tool)?.label || call.tool || 'That step';
        const report = await reportCrash(call.tool, label, raw, Object.keys(call.args ?? {}));
        crash = scrubForRecord(scrubText(raw, 600));
        outcome = { status: 'error', result: { ok: false, message: crashLine(label, report), errorKind: 'app-crash' } };
    }
    // FIX S1 (KC14-1): a finished READ → the director's row is ONE plain line the app builds (ad-read-lines), never the
    // raw read text (tool names, ids, prices, AD-only words). `message` (the brain's note, the record) is unchanged.
    if (outcome.status === 'done' && outcome.result.ok && getADTool(call.tool)?.reads) {
        const say = readStepLine(call.tool, call.args, outcome.result);
        if (say) outcome = { ...outcome, result: { ...outcome.result, say } };
    }
    const result = outcome.status === 'needs-approval' ? null : outcome.result;
    recordAD('tool-step', {
        tool: call.tool,
        // OBS-3: the plain name, so the owner's "Where the AD struggles" never loads the tool registry on the server.
        ...(getADTool(call.tool)?.label ? { label: getADTool(call.tool)!.label } : {}),
        args: boundForRecord(call.args ?? {}),
        approved: opts.approved === true,
        status: outcome.status,
        ...(outcome.status === 'needs-approval' ? { question: outcome.prompt } : {}),
        ...(result ? { ok: result.ok, message: result.message, data: boundForRecord(result.data), ...(result.errorKind ? { errorKind: result.errorKind } : {}) } : {}),
        ...(crash ? { crash } : {}),
        ...(outcome.lookup?.length ? { lookup: outcome.lookup } : {}),
        made: madeSince(before),
        ms: Date.now() - started,
    }, source);
    // The REAL record of this action, for every user (honesty list #4/#5) — the AD reads it back.
    try {
        const tool = calledAs;
        const entry = logADAction({
            move: currentADMove(), tool: call.tool, label: tool?.label || call.tool || '(no tool name)',
            targets: targetsOf(call.args ?? {}), params: boundForRecord(call.args ?? {}) as Record<string, unknown>,
            status: outcome.status === 'needs-approval' ? 'waiting-for-ok' : outcome.status === 'done' && outcome.result.ok ? 'done' : 'failed',
            message: outcome.status === 'needs-approval' ? outcome.prompt : outcome.result.message,
            verification: verificationOf(call.tool, outcome),
            ...(result?.errorKind ? { errorKind: result.errorKind } : {}),
            projectId: currentProjectId(),
        });
        // Match key = tool + its target ids (keeps "delete Shot 3" and "delete Shot 4" apart); the
        // director only ever sees the plain label, never an id.
        const key = [call.tool, ...Object.values(targetsOf(call.args ?? {}))].join(' ');
        // KR5-7: a call refused before it ran (wrong settings) is a misfire — its retry that works finishes it.
        const misfire = entry.status === 'failed' && MISFIRE_KINDS.has(String(result?.errorKind ?? ''));
        const choice = entry.status === 'failed' && result?.errorKind === 'ask-director';
        tickJob(entry.move, call.tool, entry.status, entry.id, tool?.classification === 'costly', key, tool?.label, misfire || choice, choice);
    } catch (err) {
        console.error('[ad-executor] action log failed', err); // loud, never blocks the action
    }
    return outcome;
}

/** Refusals where nothing ran (the call's own settings were wrong) — KR5-7. A missing target is NOT one: a failed "delete Shot 3" is never finished by a later "delete Shot 4". */
const MISFIRE_KINDS: ReadonlySet<string> = new Set(['bad-params', 'garbled', 'unsupported']);

/** How this action's result was checked — read from the same tables the executor checks with. */
function verificationOf(key: string, outcome: ADExecuteOutcome): ADVerification | null {
    if (outcome.status === 'needs-approval') return null;
    if (!outcome.result.ok) return outcome.result.errorKind === 'verification-failed' || outcome.result.errorKind === 'output-invalid' ? 'failed-check' : null;
    if (LOOK_ONLY_TOOLS.has(key)) return 'look-only';
    if (MEDIA_CHECKED.has(key)) return 'media-checked';
    if (key in SELF_CHECKED) return 'self-checked';
    if (key in CONFIRMS) return 'change-checked';
    return 'not-checked-yet';
}

/** Exported for tests: run the result check on a successful tool result. */
export async function verifyLanding(toolKey: string, result: ADToolResult, readers?: LandingReaders,
    args: Record<string, unknown> = {}): Promise<ADToolResult> {
    return (await landingVerdict(toolKey, result, readers, args)).result;
}

/** verifyLanding + the verdict (null = nothing claimed / headless). A long job's later landing (ad-background-job
 *  `landLater`) runs THIS same check when it ends. */
export async function landingVerdict(toolKey: string, result: ADToolResult, readers?: LandingReaders,
    args: Record<string, unknown> = {}): Promise<{ result: ADToolResult; verdict: LandingVerdict | null }> {
    // The frame shape the director ASKED for (only when asked — the film's default is not guessed here).
    // SHIP R-2: else the shape the run really SENT (the shape the pay card showed) — a file in another shape is flagged.
    // S25 size truth: a model whose image-to-video takes no shape (`sent.followsFrame`) is checked against the FIRST
    // FRAME's shape (none when that picture's size isn't known) — never a shape that wasn't sent.
    const sent = (result.data as { sent?: { aspect?: unknown; followsFrame?: string | null } } | undefined)?.sent;
    const asked = sent && 'followsFrame' in sent ? sent.followsFrame ?? undefined : args.aspectRatio ?? args.aspect ?? sent?.aspect;
    // GPU TEST H1: the length / size the call ASKED (not the tool's defaults) — the read-back says when the file isn't it.
    const askedS = Number(args.duration ?? args.durationSeconds ?? args.seconds);
    const askedSize = typeof args.resolution === 'string' && args.resolution.trim() ? args.resolution.trim() : undefined;
    const claims = claimsIn(toolKey, result.data, { ...(typeof asked === 'string' && asked ? { aspect: asked } : {}),
        ...(askedS > 0 ? { seconds: askedS } : {}), ...(askedSize ? { size: askedSize } : {}) });
    if (!claims.length) return { result, verdict: null };
    let r = readers;
    if (!r) {
        if (typeof window === 'undefined') return { result, verdict: null };    // headless (MCP tests): no vault to read
        r = await liveReaders();
    }
    const v = await checkLanding(claims, r);
    if (!v.ok) return { result: { ok: false, message: failedLine(result.message, v), data: result.data }, verdict: v };
    return { result: withSuffix(result, checkedLine(v)), verdict: v };
}

/** A LONG JOB NEVER HOLDS THE AD CHAT: the run a "Started —" result carries is landed later, with the SAME check. */
function landInBackground(toolKey: string, args: Record<string, unknown>, started: ADToolResult, landing: Promise<ADToolResult>,
    readers?: LandingReaders, sinks?: LandSinks): Promise<string | null> {
    return landLater(toolKey, started, landing, async (r) => {
        const { result, verdict } = await landingVerdict(toolKey, r, readers, args);
        return { result, facts: verdict ? factsOf(verdict.checked) : '', warnings: verdict?.warnings ?? [] };
    }, sinks);
}
/** Exported for the lock test (fake readers + sinks). */
export const landInBackgroundForTest = landInBackground;

/** The receipt words when a call opened its department (AD-T3) — plain words, the director may see them. */
export function openedLine(areaLabel: string): string {
    return `(opened the ${areaLabel} tools for this request)`;
}

async function executeInner(
    call: ADToolCall,
    opts: ADExecuteOptions,
): Promise<ADExecuteOutcome> {
    // AD-CALL-1: a call that names no tool (a garbled step, a bridge caller's wrong shape) is answered plainly
    // and typed garbled — never "Unknown tool "undefined"". A name that isn't a tool gets the 3 closest real ones.
    if (!hasToolName(call)) return { status: 'error', result: { ok: false, message: NO_TOOL_NAME_MESSAGE, errorKind: 'garbled' } };
    let tool = asCalled(getADTool(call.tool), call.args ?? {});
    if (!tool) {
        return { status: 'error', result: { ok: false, message: unknownToolMessage(call.tool, AD_TOOLS), errorKind: 'unsupported' } };
    }
    // AD-CALL-1: a value outside a fixed list that clearly means ONE of its choices runs with that choice (said
    // back on the result); several close → refused with them listed, never guessed.
    const fixed = await repairArgs(tool, call.args ?? {});
    if ('refused' in fixed) return { status: 'error', result: { ok: false, message: fixed.refused, errorKind: 'bad-params' } };
    if (fixed.used.length) call = { ...call, args: fixed.args };
    // AD-T3 (owner 2026-11-05: "he needs to be able to access any tool doesn't matter where he's at"): a MODEL
    // call to a tool whose department isn't open on this page OPENS that department for this request and runs
    // the tool — no refusal, no extra round trip. Every rule in executeGated (bad input, target check, ask-first,
    // budget) applies exactly as for a tool already shown. Only the loop sets onPage; app-run calls skip this.
    let opened: string | null = null;
    if (opts.onPage && !isToolShown(tool, opts.onPage.page, loadedAreasOf(currentADMove()))) {
        const move = currentADMove();
        if (move != null) loadAreasOnJob(move, [tool.area]);
        opened = getADArea(tool.area)?.label ?? tool.area;
    }
    // KR-9 (Klotho 2026-11-17): a setting the tool doesn't have ("size", "goAhead") is refused with the real list — it was
    // dropped silently and the AD told the director it took effect. An approved yes re-runs the card's own args (the
    // executor may add cell/engine/gpu there), and app-built calls (a quote card, a redo, a book line) carry the app's own
    // extra args (`engine` on generateImage), so only a fresh call the MODEL wrote is checked.
    let aliasNotes: string[] = [];
    if (opts.fromModel && !opts.approved) {
        const named = checkArgNames(tool, call.args ?? {});
        if ('refused' in named) return { status: 'error', result: { ok: false, message: opened ? `${named.refused} ${openedLine(opened)}` : named.refused, errorKind: 'bad-params' } };
        if (named.used.length) { call = { ...call, args: named.args }; aliasNotes = named.used; tool = asCalled(getADTool(call.tool), named.args) ?? tool; }
    }
    const out0 = await executeGated(tool, call, opts);
    // S3-25 (owner 2026-11-13): a card whose own words refuse the job is NOT an ask — the AD gets the refusal, no Go ahead.
    if (out0.status === 'needs-approval' && isRefusalCard(out0.prompt)) return { status: 'error', result: { ok: false, message: out0.prompt, errorKind: 'bad-params' } };
    if (out0.status === 'needs-approval') return out0; // the ask card keeps the tool's own plain question
    // H-RUN-98b: a paid run the director's click started says so on its receipt (hidden words — the AD reads them,
    // the honesty check holds back "it started without approval").
    const out: typeof out0 = tool.classification === 'costly' && opts.approved === true && !opts.withinBudget && !NO_SPEND_ASK_FIRST.has(tool.key) && out0.status === 'done' && out0.result.ok
        ? { ...out0, result: { ...out0.result, message: `${out0.result.message} ${CLICKED_MARK}` } } : out0;
    const notes = [...aliasNotes, ...fixed.used, ...(opened ? [openedLine(opened)] : [])];
    return notes.length ? { ...out, result: withSuffix(out.result, ` ${notes.join(' ')}`) } : out;
}

/** KR-9: words the model uses for a setting under another name — only to SUGGEST the real one, never applied
 *  (an alias that runs lives on the tool: `ADTool.argAliases`). */
// ad-voice-flow G-18: `character` → `speaker` too (makeLineRead's person).
const ARG_HINTS: Readonly<Record<string, readonly string[]>> = {
    size: ['resolution', 'quality', 'aspectRatio', 'size'], resolution: ['size', 'quality'], quality: ['resolution', 'size'],
    goAhead: ['anyway'], go_ahead: ['anyway'], force: ['anyway'], skipCheck: ['anyway'],
    character: ['card', 'cardId', 'entityId', 'character', 'speaker'], entry: ['cardId', 'card', 'entityId'], name: ['cardId', 'card', 'name'],
    shotCode: ['shot'], label: ['shot'], id: ['shotId', 'cardId', 'segmentId', 'clipId'],
};
/** ad-ask-not-retry FIX 3 (20 wrong-setting refusals in 14 days): the Storyboard shot is named `shot` by some tools and
 *  `shotId` by others (`shots` / `shotIds` for lists) — every tool takes the other spelling of its pair (a tool's own
 *  argAliases win). NEVER segmentId / clipId: a timeline shot is a different thing. */
export const SHOT_PAIRS: Readonly<Record<string, string>> = { shot: 'shotId', shotId: 'shot', shots: 'shotIds', shotIds: 'shots' };
/** KR-9: every arg the tool doesn't list → refused with the real list (+ "did you mean"); a `tool.argAliases` name → the
 *  real param, said back. Null / undefined values are ignored (nothing to drop). */
export function checkArgNames(tool: Pick<ADTool, 'key' | 'params' | 'argAliases'>, args: Record<string, unknown>):
    { args: Record<string, unknown>; used: string[] } | { refused: string } {
    const ids = tool.params.map((p) => p.id);
    const out: Record<string, unknown> = { ...args };
    const used: string[] = [];
    const unknown: string[] = [];
    // ad-ask-not-retry FIX 3: a Storyboard shot as "scene" + "setup" (scene "1", setup "1A") on a tool that takes a shot
    // and has no scene / setup of its own → that shot ("1A"; setup "A" → "1A").
    const shotParam = ['shot', 'shotId'].find((p) => ids.includes(p));
    if (shotParam && out[shotParam] == null && args.scene != null && args.setup != null && !ids.includes('scene') && !ids.includes('setup')) {
        const setup = String(args.setup).trim();
        out[shotParam] = /^\d/.test(setup) ? setup : `${String(args.scene).trim()}${setup}`;
        delete out.scene; delete out.setup;
        used.push(`(settings "scene" + "setup" read as "${shotParam}" ${out[shotParam]})`);
    }
    for (const k of Object.keys(args)) {
        if (ids.includes(k) || args[k] === undefined || args[k] === null || !(k in out)) continue;
        const alias = tool.argAliases?.[k] ?? SHOT_PAIRS[k];
        if (alias && ids.includes(alias) && (out[alias] === undefined || out[alias] === null)) {
            out[alias] = args[k];
            delete out[k];
            used.push(`(setting "${k}" read as "${alias}")`);
            continue;
        }
        unknown.push(k);
    }
    if (!unknown.length) return { args: out, used };
    const guess = (k: string) => {
        const hinted = ARG_HINTS[k]?.find((h) => ids.includes(h));
        if (hinted) return hinted;
        const c = closeChoice(k, ids);
        return 'pick' in c ? c.pick : null;
    };
    const parts = unknown.map((k) => { const g = guess(k); return `no setting "${k}"${g ? ` — did you mean "${g}"?` : ''}`; });
    const list = ids.length ? `Its settings are: ${ids.join(', ')}.` : 'It takes no settings.';
    return { refused: `${tool.key} has ${parts.join('; ')} ${list} Nothing ran and nothing was set — call it again with only these names, and never tell the director a setting took effect that is not in this list.` };
}

/** A call carries a tool name: a non-blank string. */
function hasToolName(call: ADToolCall | null | undefined): call is ADToolCall {
    return !!call && typeof call.tool === 'string' && call.tool.trim() !== '';
}

/**
 * AD-CALL-1: fix a value outside a fixed list when it clearly means ONE choice. An enum param tries
 * closeChoice on its options; a number param given words asks the param's own `pickFromText` (readScene:
 * a heading → its number). Returns the args to run with + the receipt lines, or a refusal listing the
 * close choices. A value with no close choice is left alone (validateArgs refuses it with the full list).
 */
export async function repairArgs(tool: ADTool, args: Record<string, unknown>):
    Promise<{ args: Record<string, unknown>; used: string[] } | { refused: string }> {
    const out: Record<string, unknown> = { ...args };
    const used: string[] = [];
    for (const p of tool.params) {
        const v = out[p.id];
        if (v === undefined || v === null || v === '') continue;
        if (p.type === 'enum' && p.options && !p.options.includes(String(v))) {
            // R2e (GPU smoke 2026-11-15): the plain name the director said ("Instant Shave", "Sound effects") → its id.
            const names = typeof p.optionNames === 'function' ? p.optionNames() : p.optionNames;
            const named = names ? Object.entries(names).find(([n]) => squash(n) === squash(String(v)))?.[1] : undefined;
            if (named && p.options.includes(named)) { out[p.id] = named; used.push(usedLine(p.id, named, v)); continue; }
            const c = closeChoice(String(v), p.options);
            if ('pick' in c) { out[p.id] = c.pick; used.push(usedLine(p.id, c.pick, v)); }
            else if ('several' in c) {
                return { refused: `Parameter "${p.id}" must be one of: ${p.options.join(', ')}. "${String(v)}" could be ${c.several.map((x) => `"${x}"`).join(' or ')} — say which. Nothing ran.` };
            }
        } else if (p.type === 'number' && typeof v === 'string' && v.trim() && Number.isNaN(Number(v)) && p.pickFromText) {
            let got: ADParamPick | null;
            try { got = await p.pickFromText(v, out); } catch (e) {
                return { refused: `Parameter "${p.id}" must be a number, and "${v}" could not be looked up: ${e instanceof Error ? e.message : String(e)}. Nothing ran.` };
            }
            if (!got) continue;
            if ('choices' in got) return { refused: `Parameter "${p.id}" must be a number. "${v}" fits ${got.choices.join('; ')} — say which. Nothing ran.` };
            out[p.id] = got.value;
            used.push(usedLine(p.id, got.said, v));
        }
    }
    return { args: out, used };
}

async function executeGated(
    tool: ADTool,
    call: ADToolCall,
    opts: ADExecuteOptions,
): Promise<ADExecuteOutcome> {

    // DEV-ONLY test switch for the honesty check: ?adfail=<tool> in the URL makes that tool
    // fail on purpose, so we can watch the AD tell the truth about a failure. Never in production.
    if (process.env.NODE_ENV !== 'production' && typeof window !== 'undefined') {
        const forced = new URLSearchParams(window.location?.search ?? '').get('adfail');
        if (forced && forced === call.tool) {
            return { status: 'error', result: { ok: false, message: `Test switch: ${call.tool} was made to fail on purpose (adfail).`, errorKind: 'test-switch' } };
        }
    }

    let args = call.args ?? {};
    const invalid = validateArgs(call.tool, args);
    if (invalid) {
        return { status: 'error', result: { ok: false, message: invalid, errorKind: 'bad-params' } };
    }
    args = linkTimelineShot(call.tool, args);
    // Step 9 fix: an AD step (the model's call, its plan, its quote) that names no shot while the director named one.
    if ((opts.fromModel || opts.onPage) && !opts.approved) {
        const which = await nameTheShotAsked(call.tool, args);
        if (which) return { status: 'error', result: { ok: false, message: which, say: askDirectorSay(which), errorKind: 'ask-director' } };
    }
    // Target check (honesty list #9) + ad-lookup-1 THE lookup: every shot / take / place / card it names → exactly ONE
    // target BEFORE it runs or asks (args rewritten to its id — the card, the run and the read-back all use it); none →
    // the plain reason; several → the choices, the AD asks the director. An approved click looks the card's words up again.
    // ad-lookup-2: every changing tool's row in ONE table (ad-target-check TARGET_PARAMS) — the same path for all of them.
    // ad-lookup-3 (G-38): a call the BRAIN made (not an approved click) is also checked for a guessed target (directorTalk).
    // ad-approval-loop (cause 2): a tool that only ADDS something beside its target (`addsOnly`: free, Ctrl+Z, the target
    // itself untouched) is not held on a brain-picked target outside Manual — none / several still stop.
    const judge = opts.fromModel && !opts.approved && !(tool.addsOnly && tool.classification === 'reversible' && approvalModeNow() !== 'manual');
    const looked = lookUpTargets(call.tool, args, await liveWorld(kindsOf(call.tool)), judge ? directorTalk() : null, tool.label);
    const lookup = looked.records.length ? { lookup: looked.records } : {};
    // ad-approval-loop (cause 1, live 2026-12-09): the ONE yes/no target question is the Go-ahead card — buttons, a typed
    // yes releases it — never an error the brain re-says as prose and re-asks after every "yes".
    if (looked.stop?.question) {
        const { question, choices, choiceFor } = looked.stop;
        return { status: 'needs-approval', tool: call.tool, args, prompt: question, confirmsTarget: true, ...lookup,
            ...(choices?.length && choiceFor ? { choices: choices.map((c) => ({ label: c.plainName, value: c.id })), choiceFor } : {}) };
    }
    if (looked.stop) {
        const m = looked.stop.message;
        return { status: 'error', ...lookup, result: looked.stop.kind === 'ask-director'
            ? { ok: false, message: m, say: askDirectorSay(m), errorKind: 'ask-director' }
            : { ok: false, message: m, errorKind: 'wrong-target' } };
    }
    // ad-ask-not-retry FIX 2 (live turn 121: "Make the storyboard picture for shot 1A." → 1A made, then a SECOND pay card
    // for 1A went up and was clicked — paid twice): the same paid make on the same target, after it worked in this
    // director message, is refused before any card — unless the director's words asked for more than one.
    const paid = paidMakeOf(tool, looked.args);
    const talkNow = paid && opts.fromModel && !opts.approved ? directorTalk() : null;
    // ad-diner-slips P-2: this shot's picture is made (paid) and only has to be fetched again — a NEW paid one only when the
    // director's words ask for a new one (the card's own "Make a new one instead").
    if (talkNow && tool.key === 'makeShotPicture') {
        const waiting = waitingShotPicture(looked.args);
        if (waiting && !asksForNewOne((await import('./ad-loop')).askedWords(jobTurns()))) {
            return { status: 'error', ...lookup, result: { ok: false, errorKind: 'bad-params',
                message: `${waiting.name}'s picture is already made and paid for — it only has to be fetched again, which is free. I did not start a new paid one, because you didn't ask for a new one. Call makeShotPicture { "shotId": "${waiting.id}" } without newOne: it fetches that picture, no card, nothing spent.`,
                say: `${waiting.name}'s picture is already made and paid for, so I didn't start a new paid one. Fetching it again is free.` } };
        }
    }
    if (paid && talkNow && madeAlready(tool.key, paid) && !asksForMore(talkNow.latest)) {
        const what = looked.names[0] ?? paid.tokens[0];
        const m = `Ask the director first: ${what} — "${tool.label}" already worked in this request. Ask: "Do you want another take of ${what}?" and wait. Nothing was spent.`;
        return { status: 'error', ...lookup, result: { ok: false, message: m, say: askDirectorSay(m), errorKind: 'ask-director' } };
    }
    const o = await afterTargets(tool, call, opts, looked.args);
    // a made picture fetched for free (P-2) also counts as this message's make of that shot: no second, paid one
    const made = paid ?? paidMakeOf(getADTool(tool.key) ?? tool, looked.args);
    if (made && o.status === 'done' && o.result.ok) {
        // makeShotPicture's own `shot` words ("1A") resolve inside the tool — its result names the shot's id too.
        const dataShot = (o.result.data as { shotId?: unknown } | undefined)?.shotId;
        rememberMade(tool.key, typeof dataShot === 'string' ? { ...made, tokens: [...made.tokens, dataShot.toLowerCase()] } : made);
    }
    return o.status === 'needs-approval' ? { ...(await cardOnTarget(tool.key, o, looked)), ...lookup } : { ...o, ...lookup };
}

/* ─── ad-ask-not-retry FIX 2: one paid make per target per director message ─── */
/** Paid makes that worked in this director message (the AD move): tool → [{ the target words/ids, the other settings }]. */
type PaidMake = { tokens: readonly string[]; rest: string };
let paidMade: { move: number | null; made: Map<string, PaidMake[]> } = { move: null, made: new Map() };
const madeNow = () => {
    const move = currentADMove();
    if (move !== paidMade.move) paidMade = { move, made: new Map() };
    return paidMade.made;
};
/** A track / scene only says WHERE (two shots on V1, two lines of scene 1) — never which thing was made. */
const WHERE_KINDS: ReadonlySet<string> = new Set(['track', 'scene']);
/** A PAID make's identity: its target words / looked-up ids (lower-cased) + every other setting (the executor's own
 *  `cell` pin aside). null = not a paid make, or one with no named target (makes something new from words) — never guarded. */
export function paidMakeOf(tool: Pick<ADTool, 'key' | 'classification'>, args: Record<string, unknown>): PaidMake | null {
    const spec = TARGET_PARAMS[tool.key];
    if (tool.classification !== 'costly' || NO_SPEND_ASK_FIRST.has(tool.key) || typeof spec !== 'object') return null;
    const params = Object.keys(spec).filter((p) => !WHERE_KINDS.has(spec[p]));
    const tokens = [...new Set(params.flatMap((p) => { const v = args[p]; return v == null ? [] : (Array.isArray(v) ? v : String(v).split(',')).map((x) => String(x).trim().toLowerCase()); }).filter(Boolean))];
    if (!tokens.length) return null;
    const rest = JSON.stringify(Object.keys(args).filter((k) => !params.includes(k) && k !== 'cell' && k !== LOOKED_UP && args[k] != null).sort().map((k) => [k, args[k]]));
    return { tokens, rest };
}
const madeAlready = (tool: string, m: PaidMake) => (madeNow().get(tool) ?? []).some((x) => x.rest === m.rest && x.tokens.some((t) => m.tokens.includes(t)));
const rememberMade = (tool: string, m: PaidMake) => { const all = madeNow(); all.set(tool, [...(all.get(tool) ?? []), m]); };
/** P-2: the director's words ask for a NEW picture in place of the made one ("make a new one instead"). "Try again" and
 *  "don't make a new one" do not. */
export const asksForNewOne = (words: string): boolean => {
    const m = /\b(?:new|another|different|fresh)\s+(?:paid\s+)?(?:one|picture|image|take|version|try)\b|\bfrom scratch\b|\b(?:re-?do|re-?make)\b/i.exec(words);
    return !!m && !/\b(?:don['’]?t|do not|not|no|never|without|instead of|rather than)\b[^.!?,;]{0,30}$/i.test(words.slice(0, m.index));
};
/** The director's words ask for more than one: another / again / several takes / a number of them. */
export const asksForMore = (words: string): boolean =>
    /\b(?:again|another|more|twice|several|multiple|re-?do|re-?make|retake|new take|other take)\b/i.test(words) ||
    /\b(?:\d+|two|three|four|five|six|a few|some)\s+(?:\w+\s+)?(?:takes|versions|variations|variants|options|pictures|images|tries|goes)\b/i.test(words);

/** ad-lookup-1: the ask / pay card names its resolved target in plain words, and keeps the AD's words (LOOKED_UP) so the
 *  click looks them up again. A param the precheck re-pointed (linkedShotTarget) keeps its new id as the words. */
async function cardOnTarget(toolKey: string, o: Extract<ADExecuteOutcome, { status: 'needs-approval' }>, looked: TargetLookup): Promise<typeof o> {
    const fin = lookUpTargets(toolKey, o.args, await liveWorld(kindsOf(toolKey)));
    if (fin.stop || !fin.names.length) return o;
    const from = { ...fin.from, ...Object.fromEntries(Object.entries(looked.from).filter(([p]) => o.args[p] === looked.args[p])) };
    // ad-lookup-2: a card that put the looked-up id in its words ("Remove line 3 from scene sc-9f…") says the name instead.
    const prompt = fin.named.reduce((t, n) => (n.id.length > 3 ? t.split(n.id).join(n.plainName) : t), o.prompt);
    const missing = fin.names.filter((n) => !prompt.toLowerCase().includes(n.replace(/^Storyboard /, '').toLowerCase()));
    return { ...o, args: { ...o.args, [LOOKED_UP]: from }, prompt: missing.length ? `For ${missing.join(' and ')}: ${prompt}` : prompt };
}

/** Everything after the target check (precheck → ask-first → money gate → run → read-backs), on the looked-up args. */
async function afterTargets(tool: ADTool, call: ADToolCall, opts: ADExecuteOptions, argsIn: Record<string, unknown>): Promise<ADExecuteOutcome> {
    let args = argsIn;
    // AD-F2: the tool's own check of these args against live app lists (e.g. a face model the Face tool
    // doesn't offer) — BEFORE any ask card, so the director is never asked to approve a call that can't run.
    if (tool.precheck) {
        let refused: string | null;
        try { refused = await tool.precheck(args); } catch (e) {
            refused = `${tool.label} could not check this request: ${e instanceof Error ? e.message : String(e)}`;
        }
        // AD-FIX K2 (MT-5/MT-6): the app's own "Ask the director" stop is a choice waiting, never a failed step; the
        // director's line has no tool names (`say`), the brain's note keeps them.
        if (refused) return { status: 'error', result: isAskDirector(refused)
            ? { ok: false, message: refused, say: askDirectorSay(refused), errorKind: 'ask-director' }
            : { ok: false, message: refused, errorKind: 'bad-params' } };
    }

    // ── Destructive check (2026-10-25): a free tool whose THIS call would wipe or overwrite the
    // director's work asks first, like a costly one. No money involved, so no budget path.
    // Approval mode (the director's own pick, per project): manual = always ask; off = never ask (a cap still wins).
    const mode = approvalModeNow();
    if (tool.classification === 'reversible' && tool.destroys && !opts.approved && (mode !== 'off' || tool.directorOnly)) {
        let question: string | null;
        try { question = await tool.destroys(args); } catch (e) {
            // Can't tell whether it destroys something → ask rather than risk it (loud, never silent).
            question = `I couldn't check whether "${tool.label}" would overwrite your work (${e instanceof Error ? e.message : String(e)}). Go ahead anyway?`;
        }
        if (question) return { status: 'needs-approval', tool: tool.key, args, prompt: question };
    }

    // ── The leash: costly tools require explicit approval ──
    // A project CAP can pre-approve calls that fit under it (money law, part 1):
    //   no cap              → ask (today's behavior exactly — zero change).
    //   cap set, fits       → run silently, report the within-budget line.
    //   cap set, would cross→ ask with the budget prompt.
    //   unknown price/ledger→ ask (never auto-spend blind).
    // Reversible tools never reach here, so this is costly-only.
    if (tool.classification === 'costly' && !opts.approved && NO_SPEND_ASK_FIRST.has(tool.key) && mode !== 'off') {
        // Changes the project but spends nothing → the plain question, no money talk, never budget-approved.
        return { status: 'needs-approval', tool: tool.key, args, prompt: askFor(tool, args) };
    }
    let noClick = '';
    if (tool.classification === 'costly' && !opts.approved) {
        const verdict = await safeEvaluateBudget(tool, args);
        // VIDEO-GRID: the decider refused (a named engine the keys can't run, a shot that is gone…) → loud, no card.
        if (verdict.refusal) return { status: 'error', result: { ok: false, message: verdict.refusal, errorKind: 'bad-params' } };
        // VIDEO-GRID: the card's price is for ONE grid cell — the yes (or a cap/Off run) runs exactly that cell.
        if (VIDEO_CELL_TOOLS.has(tool.key) && verdict.cellId) args = { ...args, cell: verdict.cellId };
        // GRID-GAPS #5: a sound pay card names ONE sound cell — the yes runs exactly it (the decider takes a cell id
        // as `engine`), never a second decision from the AD's words. makeSegment sound shots ride `cell` above.
        if (SOUND_CELL_TOOLS.has(tool.key) && verdict.cellId) args = { ...args, engine: verdict.cellId };
        // Cloud GPU (2026-11-14): the yes rents exactly the GPU the card priced (its RunPod id), never a re-match by name.
        if (tool.key === 'rentCloudGpu' && verdict.cellId) args = { ...args, gpu: verdict.cellId };
        // H-RUN-91: a quote's card always asks (as Manual would: engine · provider · size · length · price on it).
        // mustAsk (a redo the app offers) = always a card, like a quote card — with the same engine · provider + cell pin.
        const forceCard = opts.quoteCard || (opts.mustAsk && mode !== 'off');
        const gate = costlyGate(verdict, forceCard ? 'manual' : mode, !!opts.directorAsked, () => askFor(tool, args), !!opts.showFirst);
        // S3-25: a job the decider says can't run never gets a card with Go ahead — the refusal, nothing spent.
        if ('ask' in gate && verdict.noRun) return { status: 'error', result: { ok: false, message: verdict.noRun, errorKind: 'bad-params' } };
        if ('ask' in gate) {
            return {
                status: 'needs-approval',
                tool: tool.key,
                // H-RUN-76: the ask card / Generate sheet carry the CELL the card priced, not the AD's words
                // ("OpenRouter / Nano Banana 2"), so the yes runs exactly what was quoted. H-RUN-79: the send too —
                // shape + quality spelled out, so makeImageSend(aspectRatio, quality) on the card IS the one priced.
                args: tool.key === 'generateImage' && verdict.cellId ? {
                    ...Object.fromEntries(Object.entries(args).filter(([k]) => k !== 'engine')),
                    providerId: verdict.cellId,
                    aspectRatio: args.aspectRatio ? String(args.aspectRatio) : '16:9',
                    quality: args.quality === '4k' ? '4k' : 'hd',
                } : args,
                prompt: waitLast(withEngine(withVideoWarn(tool.key, args, gate.ask), verdict)), // FIX R1 (KC13-5): the wait is the card's last line
                ...(gate.budget ? { budget: gate.budget } : {}),
            };
        }
        opts = { ...opts, approved: true, ...(gate.withinBudget ? { withinBudget: gate.withinBudget } : {}) };
        // H-RUN-80: a paid run that starts without a click says so on its receipt — the AD reads it, and the honesty
        // check holds back any "Go ahead received" next to it.
        if (verdict.estimateUsd !== 0) {
            noClick = ` ${NO_CLICK_MARK} — it ran because ${mode === 'off' ? 'approval is Off' : `your project budget covered it (${gate.withinBudget ?? 'within the cap'})`}${verdict.engine ? `; engine: ${verdict.engine}` : ''}.)`;
        }
    }

    // ONE Ctrl+Z = ONE whole AD step (owner rule): the step's project changes are recorded as one
    // undo entry (lib/undo/ad-step-undo.ts). Look-only tools change nothing — no step.
    const recordsStep = !LOOK_ONLY_TOOLS.has(tool.key);
    // Truth checks: the app BY ID before the step, so the read-back sees what really changed (ad-world).
    const before = recordsStep ? await worldNow() : null;
    const ranAt = Date.now();
    if (recordsStep) beginADStep(tool.label || tool.key);
    try {
        let raw: Awaited<ReturnType<typeof tool.run>>;
        // AD-P1: the AD never waits on a tool past Stop (or past the tool's own time limit). The tool gets
        // the Stop signal too, so its own wait (a listener, a timer) is cleared at once.
        const signal = currentADSignal();
        const label = tool.label || tool.key;
        try {
            const w = await waitStoppable(Promise.resolve().then(() => saidWith(async () => tool.run(args, { signal, ...(opts.card ? { card: opts.card } : {}) }))), { signal, limitMs: tool.waitLimitMs });
            if (w.kind === 'stopped') return { status: 'error', result: { ok: false, message: stoppedWhileLine(label), errorKind: 'stopped' } };
            if (w.kind === 'timeout') return { status: 'error', result: { ok: false, message: tookTooLongLine(label, tool.waitLimitMs ?? 0), errorKind: 'tool-failed' } };
            if (w.kind === 'error') throw w.error;
            raw = w.value;
        } finally { if (recordsStep) endADStep(); }
        // A LONG JOB NEVER HOLDS THE AD CHAT (owner 2026-11-14): the maker accepted it — the turn goes on with the
        // "Started —" result; the run lands later (landing check + one chat/Bell line), never inside this step.
        if (raw.landing) {
            const { landing, ...started } = raw;
            raw = started;
            void landInBackground(tool.key, args, started, landing);
        }
        if (!raw.ok) return await failedButLanded(tool.key, args, { ...raw, errorKind: raw.errorKind ?? classifyFailure(raw.message) }, before);
        // MEDIA RESULT CHECK (truth stage 1): a result that claims a picture/video/sound is read back
        // from the vault/Bin/timeline before the AD sees it. Missing → a loud failure, never a green.
        const landed = await verifyLanding(tool.key, raw, undefined, args);
        // CHANGE CHECK (truth stage 1): a change is read back from the app before the AD may say it.
        if (!landed.ok) return { status: 'error', result: { ...landed, errorKind: 'output-invalid' } };
        const after = before ? await worldNow() : null;
        const checked = await confirmChange(tool.key, args, landed, { changes: before && after ? diffWorld(before, after) : [] });
        if (!checked.ok) return { status: 'error', result: { ...checked, errorKind: 'verification-failed' } };
        const unasked = before ? await withUnasked(tool.key, args, checked, before) : checked;
        const clicked = noClick ? { ...unasked, message: unasked.message + noClick } : unasked;
        // S3-6/S3-8: a paid run's receipt carries what Usage BILLED for it (model only — `say` keeps the director's words).
        const paid = tool.classification === 'costly' && !NO_SPEND_ASK_FIRST.has(tool.key);
        const result = paid ? { ...clicked, say: shownText(clicked), message: `${clicked.message} ${billedLine(billedSince(ranAt))}` } : clicked;
        // If a cap pre-approved this call, carry the money line back so the step UI
        // can say it was covered by the project budget (never a silent green).
        return opts.withinBudget
            ? { status: 'done', result, withinBudget: opts.withinBudget }
            : { status: 'done', result };
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        // Loud error — surfaced, never swallowed behind a success state.
        return await failedButLanded(tool.key, args, { ok: false, message: `Tool "${tool.key}" failed: ${message}`, errorKind: classifyFailure(message) }, before);
    }
}

/** S3-8: the Usage rows written since `t` (this browser's ledger — where the run's `_usage` lands), minus brain/text
 *  calls: what THIS run billed. Server-only (no window) = none recorded. */
export function billedSince(t: number, events: ReadonlyArray<{ timestamp: number; channel?: string; estimatedCost?: number }> = getUsageEvents()): number[] {
    return events.filter((e) => e.timestamp >= t && e.channel !== 'text').map((e) => Number(e.estimatedCost) || 0);
}

/** The app by id now — or null (loud in the console) when it can't be read; the step itself never blocks on it. */
async function worldNow(): Promise<World | null> {
    try { return await snapshotWorld(); } catch (e) {
        console.error('[ad-executor] the before/after look failed — this step runs without the unasked-change check', e);
        return null;
    }
}

/** Step 3b (owner 2026-11-16): the chat and the model get plain words only (kinds + counts — no ids, no field names);
 *  the by-id detail goes to the record (console → Observatory). */
const listOf = (cs: readonly WorldChange[], toolKey = '') => {
    console.info(`[ad-executor] ${toolKey} changes (detail):`, cs.slice(0, 50).map(changeWords).join('; ') + (cs.length > 50 ? `; and ${cs.length - 50} more` : ''));
    // take-shape-fit-2: the dev line (warn = it reaches the dev server log) — each unasked thing by id + the fields that moved.
    console.warn(`[ad-executor] ${toolKey} NOT ASKED FOR (dev): ${cs.slice(0, 30).map(changeDetailLine).join(' | ')}${cs.length > 30 ? ` | and ${cs.length - 30} more` : ''}`);
    return changeSummary(cs);
};

/** Truth checks: anything the step changed that the call never named → said on the receipt (lie check enforces it). */
export async function withUnasked(toolKey: string, args: Record<string, unknown>, result: ADToolResult, before: World): Promise<ADToolResult> {
    const after = await worldNow();
    if (!after) return result;
    const named = idsIn(args, result.data);
    const extra = unasked(diffWorld(before, after), named, wideScope(toolKey, named), NAMED_ONLY[toolKey]);
    if (!extra.length) return result;
    const said = listOf(extra, toolKey);
    const flaw = `while this step ran, ${extra.length === 1 ? 'one thing' : `${extra.length} things`} the director did not ask for also changed: ${said}`;
    return { ...result, message: result.message + flawLine(flaw), unasked: said,
        ...(result.say ? { say: `${result.say} Heads-up: it also changed ${extra.length === 1 ? 'one other thing' : `${extra.length} other things`} you didn't ask for.` } : {}) };
}

/**
 * Truth checks, the other direction: a tool that says it FAILED is read back too. Its read-back passes and the
 * app changed what the call names → the receipt says it LANDED (a false failure must not reach the director).
 * Changed things but the read-back doesn't pass → the failure stays, naming what DID change.
 */
export async function failedButLanded(toolKey: string, args: Record<string, unknown>, failed: ADToolResult,
    before: World | null): Promise<ADExecuteOutcome> {
    const asError: ADExecuteOutcome = { status: 'error', result: failed };
    if (!before || failed.errorKind === 'stopped' || failed.errorKind === 'test-switch') return asError;
    const after = await worldNow();
    if (!after) return asError;
    const changes = diffWorld(before, after);
    if (!changes.length) return asError;
    const named = idsIn(args, failed.data);
    const extra = new Set(unasked(changes, named, wideScope(toolKey, named), NAMED_ONLY[toolKey]));
    const asked = changes.filter((c) => !extra.has(c));
    const c = CONFIRMS[toolKey];
    if (c && asked.length) {
        const v = await runConfirm(c, args, { ok: true, message: failed.message, data: failed.data }, { changes });
        if (v.ok) {
            return { status: 'done', result: {
                ok: true, data: failed.data,
                message: `The tool reported a problem ("${failed.message.slice(0, 160)}"), but the app shows it LANDED. Checked: ${v.checked}. ` +
                    'It IS done — tell the director it worked; do not say it failed.' + (v.flaw ? flawLine(v.flaw) : ''),
            } };
        }
    }
    return { status: 'error', result: { ...failed,
        message: `${failed.message} Note: the app shows this step DID change ${listOf(changes, toolKey)}. Do not say nothing changed — tell the director exactly what changed (Ctrl+Z undoes the whole step).` } };
}

