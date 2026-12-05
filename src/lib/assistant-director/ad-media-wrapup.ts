/* ═══════════════════════════════════════════════════════════════
   AD-F10 — the WRAP-UP after an approved picture/video run
   ───────────────────────────────────────────────────────────────
   Owner decision 2026-11-06: when a picture or a clip the director
   approved (the ask card's yes, the Generate sheet's click) has
   landed, the AD speaks ONE wrap-up in the active personality's full
   voice: what came back (name, tool, model, size), what the landing
   check found, and one suggestion. ~1 cent: ONE text call.
     - One model call, never a loop: an action block in the reply is
       NOT run (the step line says so), a caught claim is held back
       with NO send-back.
     - Mid-batch (more planned costly runs still to come, or a Redo
       card queued) it stays quiet; the last run of the batch speaks
       once for all of them.
   React-free; the hook passes its own askModel (the ONE persona
   fetch), so the character + voice rules ride on this call too.
   ═══════════════════════════════════════════════════════════════ */

import type { ADToolCall, ADToolResult } from './ad-types';
import { getADTool } from './ad-tools';
import { jobOf } from './ad-job';
import { currentADMove } from '@/lib/undo/ad-step-undo';
import { readADAction } from './ad-protocol';
import { splitThinking } from './ad-thinking';
import { askWithBusyRetry, retryLine } from './ad-model-retry';
import { checkReply, receiptsSinceDirector, verdictStep, verdictDetail } from './ad-honesty';
import { recordAD } from './ad-recorder';
import { thoughtLine, hasRedoOffers, offerNextRedo, showUnfinishedJob, fileBookLines, holdShotFrames, nowFacts, type ADLoopIO } from './ad-loop';
import { asksForBook, bookAskNote, bookRoomIn, bookSavedIn, bookWantedIn, markBookAsked, takeBookLines } from './ad-notebook-filing';

/** Starts the hidden note that asks for the wrap-up (the model reads it; the director never sees it). */
export const WRAP_UP_MARK = '[studio:wrap-up]';

export type MediaWrapUpOutcome = 'wrapped' | 'mid-batch' | 'skipped' | 'stopped';

/** A successful run that put a PICTURE or a CLIP in front of the director (sound is not part of F10). */
export function isLandedMedia(res: ADToolResult): boolean {
    if (!res.ok) return false;
    const d = res.data as { image?: unknown; video?: unknown } | undefined;
    return !!(d?.image || d?.video);
}

/** More of this request's runs are still to come: a planned costly step not run yet, or a Redo card queued. */
export function mediaBatchStillGoing(move: number | null): boolean {
    if (hasRedoOffers()) return true;
    const job = jobOf(move);
    if (!job) return false;
    return job.steps.some((s) => !s.unplanned
        && (s.state === 'not-started' || s.state === 'waiting-for-ok')
        && getADTool(s.tool)?.classification === 'costly');
}

/** The hidden note: the facts are the result's own words, handed over unchanged. */
export function wrapUpNote(toolLabel: string, resultMessage: string, runs: number, askBook = false): string {
    const what = runs > 1
        ? `All ${runs} runs the director approved for this request have landed (each result is above; the last one: "${toolLabel}").`
        : `The "${toolLabel}" run the director approved has landed.`;
    return `${WRAP_UP_MARK} ${what} Say the wrap-up now, in your full voice (the wrap-up after a job is in your full voice, the facts unchanged): ` +
        'what came back — its name in the Bin, the tool, the model and the size, exactly as the result says (a fact the result does not give, leave out; never guess one); ' +
        "the result of the app's landing check (the \"Checked:\" part, or its warning); and ONE suggestion for what to do next. " +
        'Talk only this turn: no ad-action block, no tool call — nothing else will run.' +
        `${runs > 1 ? ' Say it once for the whole batch.' : ''}\nThe result: ${resultMessage}` +
        // AD-M3 M-2: an approved run is a decision — the same wrap-up turn carries it to the production book.
        (askBook ? `\n${bookAskNote()}` : '');
}

/** Ask the AD for the ONE wrap-up line. `opts.move` = the request's move (default: the open one). */
export async function runMediaWrapUp(
    io: Pick<ADLoopIO, 'askModel' | 'addTurn' | 'onApproval' | 'getTurns' | 'shouldStop' | 'wait' | 'brain'>,
    call: ADToolCall,
    res: ADToolResult,
    opts: { move?: number | null } = {},
): Promise<MediaWrapUpOutcome> {
    if (!isLandedMedia(res)) return 'skipped';
    const move = opts.move === undefined ? currentADMove() : opts.move;
    if (mediaBatchStillGoing(move)) {
        // A queued Redo card is the next question; the app asks it (no model call). Otherwise the
        // app's own job line says what is still to come — the wrap-up waits for the batch's last run.
        if (!(hasRedoOffers() && await offerNextRedo(io))) showUnfinishedJob(io.addTurn);
        return 'mid-batch';
    }
    if (io.shouldStop?.()) return 'stopped';
    const thread = () => io.getTurns?.() ?? [];
    const runs = Math.max(1, receiptsSinceDirector(thread()).filter((r) => r.ok && getADTool(r.tool)?.classification === 'costly').length);
    const label = getADTool(call.tool)?.label ?? call.tool;
    // H-RUN-34/78: a make alone never writes the production book — only a director's "note it" in this request.
    const directorWords = [...thread()].reverse().find((t) => t.role === 'user' && !t.hidden && !t.step)?.content ?? '';
    const askBook = (bookWantedIn(move) || asksForBook(directorWords)) && !bookSavedIn(move) && bookRoomIn(move) > 0;
    if (askBook) markBookAsked(move);
    io.addTurn({ role: 'user', hidden: true, content: wrapUpNote(label, res.message, runs, askBook) });

    const t0 = Date.now();
    const got = await askWithBusyRetry(io.askModel, {
        shouldStop: io.shouldStop,
        wait: io.wait,
        onRetry: (n, err) => io.addTurn({ role: 'assistant', content: '', step: retryLine(n, err), stepDetail: err.message }),
    });
    if (typeof got !== 'string' || io.shouldStop?.()) return 'stopped';
    // Thinking written into the reply (ad-thinking) → the Thought row, never the bubble.
    const split = splitThinking(got);
    io.addTurn({ role: 'assistant', content: '', step: thoughtLine(Date.now() - t0), ...(split.thinking ? { stepDetail: split.thinking } : {}) });
    // AD-M3 M-2: the decisions block is never shown; its lines are saved (under this wrap-up) before the check.
    const bookRead = takeBookLines(split.said);
    if (bookRead.lines.length) await fileBookLines({ addTurn: io.addTurn }, bookRead.lines, move);

    // One turn only: a step the AD reaches for here is never run.
    const read = readADAction(bookRead.cleanText);
    let text = (read.cleanText ?? bookRead.cleanText).trim(); // slips G-36: stray <|…|> tokens cut
    if (read.kind !== 'prose') {
        text = read.cleanText.trim();
        const reached = read.kind === 'action' ? (getADTool(read.call.tool)?.label ?? read.call.tool) : 'a step';
        io.addTurn({
            role: 'assistant', content: '',
            step: `Wrap-up · the AD reached for another step (${reached}); nothing ran — this turn is the wrap-up only`,
            stepDetail: got,
        });
    }
    if (!text) return 'wrapped';
    text = await holdShotFrames(text, directorWords, () => receiptsSinceDirector(thread()), io); // shot plan Step 8
    const verdict = checkReply(text, receiptsSinceDirector(thread()), io.brain?.(), await nowFacts());
    if (!verdict.ok) {
        recordAD('honesty-catch', {
            kind: verdict.kind, sentence: verdict.sentence, reason: verdict.reason,
            reply: text, receipts: verdict.receipts, attempt: 1, gaveUp: true,
        });
        io.addTurn({
            role: 'assistant', content: '',
            step: `Honesty check · held back the wrap-up (${verdict.reason}) — the result above is what happened`,
            stepDetail: verdictDetail(verdict, text),
        });
        io.addTurn({ role: 'assistant', hidden: true, content: text });
        return 'wrapped';
    }
    if (verdict.receipts.length || verdict.claims.length) {
        io.addTurn({ role: 'assistant', content: '', step: verdictStep(verdict), stepDetail: verdictDetail(verdict) });
    }
    io.addTurn({ role: 'assistant', content: text });
    return 'wrapped';
}
