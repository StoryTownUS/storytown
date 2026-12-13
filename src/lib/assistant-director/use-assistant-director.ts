'use client';

/* ═══════════════════════════════════════════════════════════════
   Assistant Director (AD) — the conversation + action loop
   ───────────────────────────────────────────────────────────────
   One hook that powers BOTH the top-bar face and the arrangeable
   overlay. The conversation lives in the shared ad-conversation-store
   (one brain, one memory) — this hook just drives it:
     1. sends the director's message + PageContext + the AD directive
        to /api/chat/open-thought (provider-agnostic),
     2. streams the reply,
     3. parses any ad-action block,
     4. runs it through the executor (ask-first gate for costly levers),
     5. performs navigation intents (router.push) here in React.

   Because the turns/streaming/busy/pending all read from the store,
   mounting this hook in two places (bar + overlay) shows the SAME
   thread in both — never a split conversation.
   ═══════════════════════════════════════════════════════════════ */

import { useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useOpenThoughtStore } from '@/stores/open-thought-store';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { readScriptNow } from '@/hooks/use-auto-script-read';
import { useADConversationStore, jobTurns, shownPending } from '@/stores/ad-conversation-store';
import { projectLeftLine } from './ad-send-order';
import { useADSettingsStore, adPersonaPayload } from '@/stores/ad-settings-store';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { getStoredLanguage } from '@/lib/language-store';
import { buildADDirective } from '@/lib/assistant-director/ad-protocol';
import { activeCharacterId } from '@/lib/assistant-director/ad-persona-presets';
import { notebookBlockFor } from '@/lib/assistant-director/ad-notebooks';
import { DEFAULT_LOCAL_MODEL } from '@/lib/assistant-director/local-ai-config';
import { executeADTool, type ADExecuteOutcome } from '@/lib/assistant-director/ad-executor';
import type { ADToolResult } from '@/lib/assistant-director/ad-types';
import { streamSafeText, DIRECT_RUN_MARK, askLeadIn } from '@/lib/assistant-director/ad-honesty';
import { pictureModelNames } from '@/lib/image-tools/picture-cell';
import { splitThinking } from '@/lib/assistant-director/ad-thinking';
import { plainNamesNow, primeBinNames, shownText } from '@/lib/assistant-director/ad-plain-names';
import { beginADMove, currentADMove } from '@/lib/undo/ad-step-undo';
import { tickJob, loadedAreasOf } from '@/lib/assistant-director/ad-job';
import { noteMoveIntent } from '@/lib/assistant-director/ad-action-log';
import { beginADRun, endADRun, adStopRequested, currentADSignal } from '@/lib/assistant-director/ad-stop';
import { modelErrorFromResponse, ADModelError, droppedConnectionError } from '@/lib/assistant-director/ad-model-retry';
import { jobResultLines, switchLineToSay } from '@/lib/assistant-director/ad-brain-down';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { olderOnlyInCloud, sendWindow } from '@/lib/assistant-director/ad-send-order';
import { olderForSend } from '@/lib/assistant-director/ad-chat-summary';
import { runADLoop, recordStep, foldForModel, INLINE_DOC_CHARS, showUnfinishedJob, studioNote, clearRedoOffers, nextRedoOffer, plainToolWords, isGoAheadReply } from '@/lib/assistant-director/ad-loop';
import { namedChoice } from '@/lib/assistant-director/ad-lookup';
import { withChoice } from '@/lib/assistant-director/ad-target-check';
import { holdDroppedFile } from '@/lib/assistant-director/ad-script-tools';
import { documentTurns } from '@/lib/assistant-director/ad-paste-door';
import { addedToBinTurns, fileProblemTurns } from '@/lib/assistant-director/ad-file-door';
import type { BinImportResult } from '@/lib/bin-import';
import { recordAD, currentADSessionId, noteADBrainCall } from '@/lib/assistant-director/ad-recorder';
import { metricsStep, metricsJobFor, endMetricsJob, outcomeOfLoopStop, metricsApprovalAsked, metricsApprovalDeclined, noteADMetric, repeatRule } from '@/lib/assistant-director/ad-metrics';
import { goToPage, getPageLoaderState, pageKeyOf, pageLabelOf } from '@/components/ui/page-loader';
import { registerADNavigator, getADNavigator, type ADNavigator } from '@/lib/assistant-director/ad-page-wait';
import { runMediaWrapUp, isLandedMedia } from '@/lib/assistant-director/ad-media-wrapup';
import { attachSkills, skillsToAttach } from '@/lib/assistant-director/ad-skill-attach';
import { makerGuideHint } from '@/lib/assistant-director/ad-maker-guides';
import { xrayStep } from '@/lib/xray/track'; // X-Ray marker (dev-only, xray/reports/job5-tracker-spots.md)

// Re-exported for existing importers; the canonical definitions now live in
// the shared store so both viewports share one thread.
export type { ADTurn, ADPendingApproval } from '@/stores/ad-conversation-store';

/** KR-5 (Klotho 2026-11-17): an ask card still open when the director sends the next message is dropped — the AD
 *  record gets its decision row ("dropped"), like Go ahead ("yes") and Not now ("no"); never a silent vanish. */
export function dropPendingCard(): void {
    const p = useADConversationStore.getState().pending;
    if (p) recordAD('approval', { tool: p.call.tool, args: p.call.args, question: p.prompt, decision: 'dropped' });
    useADConversationStore.getState().setPending(null);
}

/** rehearsal2 G10: the bridge's picture card opened the Generate box — the box's Generate IS that card's Go ahead (same
 *  job): the bridge runs these args and reports what was made. Never a second, unreported run by the chat. */
function answerBridgeCard(tool: string, args: Record<string, unknown>): boolean {
    const st = useADConversationStore.getState();
    if (!st.pending?.decide || st.pending.call.tool !== tool) return false;
    st.pending.decide(true, undefined, args);
    st.setPending(null);
    return true;
}

export function useAssistantDirector() {
    const router = useRouter();

    // AD-F18 (hole #50): openSection moves the page itself and waits until it is really there, through
    // the SAME beginPageSwitch + router.push every nav door uses. `failed` reads the page loader: the move
    // ended (pageSwitchFailed from the page's error box, or the app went elsewhere) without reaching it.
    useEffect(() => {
        const nav: ADNavigator = {
            go: (href) => goToPage(router, href),
            path: () => window.location.pathname,
            failed: (href) => {
                const s = getPageLoaderState();
                const key = pageKeyOf(href);
                if (s.pendingKey !== null || s.currentKey === key) return null;
                return `it stopped loading before it was ready and you are on ${s.currentKey ? pageLabelOf(s.currentKey) : 'another page'} (if the screen shows an error, that is the reason)`;
            },
        };
        registerADNavigator(nav);
        return () => { if (getADNavigator() === nav) registerADNavigator(null); };
    }, [router]);

    // The single shared thread + drivers.
    const turns = useADConversationStore((s) => s.turns);
    const streaming = useADConversationStore((s) => s.streaming);
    const busy = useADConversationStore((s) => s.busy);
    const pending = useADConversationStore(shownPending); // H3 KR4-9: this project's ask only
    const addTurn = useADConversationStore((s) => s.addTurn);
    /** H-RUN-100: the brain could not answer. (a) Every paid job result the AD never got to say goes in as a plain
     *  app line (done/failed + its own words, cost included); (b) the brain error itself, loud — the route's plain
     *  sentence when it has one ("OpenAI says your credits ran out — …"), else `lead` + the real reason. */
    const sayBrainDown = useCallback((err: unknown, lead: string) => {
        const turns = useADConversationStore.getState().turns;
        for (const l of jobResultLines(turns, (t) => getADTool(t)?.classification === 'costly', (t) => getADTool(t)?.label || t)) {
            addTurn({ role: 'assistant', content: '', action: l });
        }
        if (err instanceof ADModelError && err.said) addTurn({ role: 'assistant', content: '', action: { message: err.said, ok: false } });
        else addTurn({ role: 'assistant', content: `${lead}${err instanceof Error ? err.message : String(err)}` });
    }, [addTurn]);
    const setStreaming = useADConversationStore((s) => s.setStreaming);
    const setBusy = useADConversationStore((s) => s.setBusy);
    const setPending = useADConversationStore((s) => s.setPending);

    const pageContext = useOpenThoughtStore((s) => s.pageContext);
    /** Id of the last recorded AD reply, so the reply's chat turn can carry it (verdicts link to it). */
    const lastReplyRec = useRef<string | null>(null);
    /** ad-approval-loop: `send` runs the card's Go ahead on a typed yes (approvePending is declared after send). */
    const approvePendingRef = useRef<((choice?: string) => Promise<void>) | null>(null);
    /** H-RUN-102: the brain that answered the last ask (route header X-AD-Brain) — read by the honesty check. */
    const lastBrain = useRef<string | undefined>(undefined);
    /** ai-fallback-honest C: per chat (project id), the switch line said last ('' = a turn ran without a switch). */
    const switchSaid = useRef<Record<string, string>>({});

    /** Apply a completed executor outcome to app + shared transcript. */
    const applyOutcome = useCallback(
        (outcome: ADExecuteOutcome, replyText: string, tool?: string) => {
            if (outcome.status === 'needs-approval') {
                setPending({
                    call: { tool: outcome.tool, args: outcome.args },
                    prompt: outcome.prompt,
                    // Money line for the card, when a cap was evaluated (over-cap ask).
                    ...(outcome.budget ? { budget: outcome.budget } : {}),
                    ...(outcome.confirmsTarget ? { confirmsTarget: true as const } : {}),
                    ...(outcome.choices && outcome.choiceFor ? { choices: outcome.choices, choiceFor: outcome.choiceFor } : {}),
                });
                // The approval card already shows the question — don't print it twice.
                // Only keep the AD's own words, if it said anything beyond the question.
                if (replyText && replyText.trim() !== outcome.prompt.trim()) {
                    // Honesty: NOTHING has run yet (it waits for the OK), so a line saying it is
                    // done — or (AD-F5) happening NOW ("Creating the project now.") — is false in any
                    // language: hold it back; the step line says so.
                    const lead = askLeadIn(replyText, outcome.prompt, pictureModelNames());
                    if (lead.kind) {
                        const said = lead.kind === 'claimed-before-run' ? 'said it was done' : lead.kind === 'price-not-card' ? 'said a price, size or model other than the card\'s' : 'said it was happening now';
                        recordAD('honesty-catch', { kind: lead.kind, sentence: lead.heldBack[0], reply: replyText, receipts: [], attempt: 0, gaveUp: false });
                        addTurn({ role: 'assistant', content: '', step: `Honesty check · held back a line that ${said} — it is waiting for your OK, nothing has run yet`, stepDetail: `Held back (never shown):\n${lead.heldBack.join('\n')}` });
                    }
                    if (lead.kept) addTurn({ role: 'assistant', content: plainToolWords(plainNamesNow(lead.kept)) });
                }
                return;
            }
            const res = outcome.result;
            // Perform a navigation intent, if the tool returned one.
            const nav = (res.data as { navigateTo?: string } | undefined)?.navigateTo;
            if (res.ok && nav) goToPage(router, nav);
            // Carry inline media, if the tool produced any (image/video).
            const data = res.data as {
                image?: { url: string; mediaKey: string; prompt: string };
                video?: { url: string; mediaKey: string; prompt: string };
                audio?: { url: string; mediaKey: string; prompt: string };
            } | undefined;
            // When a project cap pre-approved this call, the money line rides the
            // result message so the run is never a silent green (money law, part 2).
            const within = outcome.status === 'done' ? outcome.withinBudget : undefined;
            // AD-F9: what the director reads names Bin items by name, never by id (ad-plain-names).
            // AD-F15: the tool's director words (`say`) when it gave them — "Shot 1", a Bin item's name.
            const shownMsg = shownText(res);
            const message = plainNamesNow(within ? `${shownMsg} · ${within}` : shownMsg);
            addTurn({
                role: 'assistant',
                content: plainToolWords(plainNamesNow(replyText)),
                action: { message, ok: res.ok },
                ...(data?.image && { image: data.image }),
                ...(data?.video && { video: data.video }),
                ...(data?.audio && { audio: data.audio }),
            });
            // Honesty: a run that skipped the model loop (a click, a drop, an approved media
            // run) still leaves its RECEIPT in the thread, so the AD's next words about it are
            // checked against what really happened — never a claim with no record behind it.
            if (tool) addTurn({ role: 'user', hidden: true, content: studioNote(tool, res) + DIRECT_RUN_MARK });
        },
        [router, addTurn, setPending],
    );

    /**
     * Ask the model once with the whole thread + page context. Returns the raw reply.
     * Hidden studio notes go to the model as user messages; step lines are UI-only.
     */
    const askModel = useCallback(async (): Promise<string> => {
        const { getProviderConfig } = await import('@/lib/providerStore');
        const cfg = getProviderConfig();
        const { getLLMKeyBag, getSelectedBrain } = await import('@/lib/llm/llm-keys-client');
        const llmKeys = getLLMKeyBag();
        // When local AD is on and there's no cloud brain pick, steer to local model.
        const localBrain = cfg.localAiEnabled
            ? `ollama:${cfg.localAiModel || DEFAULT_LOCAL_MODEL}`
            : undefined;
        const brain = getSelectedBrain() || localBrain;
        const project = useProjectStore.getState().project;

        const contextParts: string[] = [];
        // AD TRUTH 1: the app's own "what is true right now", FIRST, rebuilt every call.
        try {
            const { gatherStateReport } = await import('./ad-state-report');
            const report = await gatherStateReport();
            contextParts.push(report);
            // DEV-ONLY: lets a live test read exactly what the AD was told.
            if (process.env.NODE_ENV !== 'production') (globalThis as { __adLastStateReport?: string }).__adLastStateReport = report;
        } catch (e) {
            console.error('[AD] state report failed', e);
            contextParts.push('(The app could not read its current state for this message — read it with a tool before acting, and tell the director if that fails.)');
            const { appToast } = await import('@/hooks/use-app-toast');
            appToast.warning(`The AD couldn't read the app's current state (${e instanceof Error ? e.message : String(e)}).`, 'assistant-director');
        }
        // AD-T2: the page is read FRESH from the store on every step (the hook's copy can be a step old
        // after an openSection) — the tool catalog below and the executor's check use this same page.
        const pc = useOpenThoughtStore.getState().pageContext ?? pageContext;
        if (pc.page) contextParts.push(`User is on: ${pc.page}`);
        if (pc.focusedShotId) contextParts.push(`Focused shot: ${pc.focusedShotId}`);
        if (pc.focusedSceneId) contextParts.push(`Focused scene: ${pc.focusedSceneId}`);
        // v1.18 "Ask the AD" on a storyboard card: the AD reads the shot, the scene around it
        // and the Bible — rebuilt on every message so it always sees the card as it is now.
        const focus = useADConversationStore.getState().shotFocus;
        if (focus && project) {
            try {
                const { buildShotBrief } = await import('@/lib/shot-brief');
                const { useScreenplayStore } = await import('@/stores/screenplay-store');
                const { usePipelineUIStore } = await import('@/stores/pipeline-ui-store');
                const brief = buildShotBrief({
                    shotId: focus.shotId, shotRows: project.shotRows, scenes: project.scenes,
                    lines: useScreenplayStore.getState().document?.lines ?? [],
                    bible: project.bibleEntities ?? [],
                    directingStyle: usePipelineUIStore.getState().preferredDirectingStyle,
                });
                if (brief) contextParts.push(brief.text);
                else contextParts.push(`(The shot the director asked about — ${focus.label} — is no longer in the project.)`);
            } catch (e) {
                console.warn('[AD] could not build the shot brief', e);
                const { appToast } = await import('@/hooks/use-app-toast');
                appToast.warning(`The AD couldn't read shot ${focus.label}'s details — it will answer from your message only.`, 'assistant-director');
            }
        }

        // History reads from the shared store so the model sees the whole
        // conversation regardless of which viewport the turn came from.
        // Step lines are UI-only; hidden studio notes are real context.
        // Folding: big studio notes (scene reads, a dropped document, large results) from
        // before the director's latest message go as one line — see foldForModel.
        // Recent window (owner 2026-11-03): only the recent part of THIS project's chat is sent;
        // older turns become one plain note (ad-send-order.ts). The saved chat on screen is untouched.
        // AD-M1: a cloud chat counts its older messages only in the cloud too, and — once written — the app's
        // summary of the older chat goes in place of the plain note (ad-chat-summary.ts; failure → the plain note).
        // AD-M1b: the older-in-the-cloud count comes from the numbers too (olderOnlyInCloud), never only from the
        // in-memory panelOlder a finished cloud load sets — after a reload it stayed 0 and the AD got nothing.
        const conv = useADConversationStore.getState();
        const pid = project?.id ?? conv.activeProjectId;
        const olderInCloud = olderOnlyInCloud({
            panelOlder: conv.panelOlder,
            panelStart: pid ? conv.panelStart[pid] : undefined,
            inCloud: !!pid && conv.cloudSaved[pid] !== undefined,
            firstHeldSeq: conv.turns.find((t) => typeof t.seq === 'number')?.seq,
        });
        // H-RT-17: the job's OWN chat (jobTurns) — never the chat of a project opened mid-job.
        const win = sendWindow(jobTurns().filter((t) => !t.step), olderInCloud);
        const folded = foldForModel(win.kept);
        const { note: older, summaryChars } = await olderForSend(project?.id, win);
        const messages = older && folded.length > 0
            ? [{ ...folded[0], content: `${older}\n\n${folded[0].content}` }, ...folded.slice(1)]
            : folded;
        // AD-O1a: this model call's place in the job (numbers only — the route writes the row).
        const step = metricsStep(currentADMove(), { projectId: project?.id ?? null, page: pc.page ?? null });
        noteADBrainCall(step.adJobId, step.adStepIndex); // run-map-1: tool steps + checks this call asks for name it
        // AD-M2a: the AD's notebooks (director sheet, this personality's notes, this project's book), loaded
        // with the project from the cloud; sent at the END of the instructions. Signed out / empty = nothing.
        // A failed load is shown in the panel (useADNotebookStore.error) and this message goes without them.
        const { block: adNotebooks } = await notebookBlockFor({
            projectId: project?.id ?? null,
            personaId: activeCharacterId(),
            personaName: useADSettingsStore.getState().name.trim() || 'AD',
        });

        // ad-skill-attach (owner 2026-11-24): the APP attaches the skill pages that fit THIS director message — whole,
        // LAST in the page context (it rides on the latest message, after every cache-stable part).
        const directorLine = [...conv.turns].reverse().find((t) => t.role === 'user' && !t.hidden && !t.step)?.content ?? '';
        const skills = attachSkills(skillsToAttach(pc.page, directorLine, loadedAreasOf(currentADMove())));
        if (skills.text) contextParts.push(skills.text);
        // maker-guides (owner 2026-12-10): models the director names → their maker's guide pages, NAMED only (the AD opens them).
        const makerGuides = makerGuideHint(directorLine);
        if (makerGuides) contextParts.push(makerGuides);
        if (process.env.NODE_ENV !== 'production') console.info(`AD skills attached: ${skills.attached.join(', ') || 'none'}${skills.left.length ? ` (left out: ${skills.left.join(', ')})` : ''}`);

        xrayStep('assistant-director', 'Context assembled', { parts: contextParts.length, page: pc.page ?? null });
        // ai-fallback-honest B: a dropped connection (fetch's TypeError) is a 'connection' error the loop retries once.
        // run-map-1: a brain call that FAILS is recorded too (same fields as its reply, + failed) — every brain call
        // has its pages + job step in the record, not only the ones that answered.
        const brainStarted = Date.now();
        const pagesOf = {
            // ad-skill-attach: which skill pages the app attached to this message (plain names).
            skillsAttached: skills.attached,
            skillsLeftOut: skills.left,
            // AD-O1c: links this reply to its full record (ad_model_calls: job id + step index).
            jobId: step.adJobId,
            stepIndex: step.adStepIndex,
        };
        let usage: Record<string, unknown> | null;
        let acc = '';
        try {
            const response = await fetch('/api/chat/open-thought', {
                method: 'POST',
                signal: currentADSignal(),
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    messages,
                    llmKeys, // the whole bag (it already holds openaiKey) — Bridge S2
                    brain,
                    pageContext: contextParts.join('\n'),
                    projectSummary: project?.name || '',
                    storyWorld: project?.storyWorld || '',
                    visualStyle: project?.visualStyle || '',
                    language: getStoredLanguage(),
                    adDirective: buildADDirective(pc.page, loadedAreasOf(currentADMove())),
                    // AD-S2: the character's stable id rides along (memory will key on it); page + opened
                    // departments pick which department procedures the house rules carry.
                    persona: { ...adPersonaPayload(useADSettingsStore.getState()), id: activeCharacterId() },
                    adPage: pc.page ?? null,
                    adLoadedAreas: loadedAreasOf(currentADMove()),
                    ...step,
                    // AD-O1c: the recorded session this call belongs to (the server decides whether to keep the words).
                    adSessionId: currentADSessionId(),
                    // AD-M1: the size of the summary note inside `messages` (the O1a numbers show its share).
                    adSummaryChars: summaryChars,
                    // AD-M2a: the notebooks block ('' = none; the route puts it last and counts it as chars.memory).
                    adNotebooks,
                    // AD brain by kind of work (ad-brain-tiers.ts): the director's own latest words — the route classifies them.
                    adDirectorLine: directorLine,
                }),
            }).catch((e: unknown) => { throw droppedConnectionError(e) ?? e; });

            if (!response.ok) {
                // The route answers {error, category, retryable, retryAfterMs?} (AD-R1). AD-S1: the loop
                // re-asks a BUSY model (retryable) with a visible step line; anything else is the loud real message.
                const errBody = await response.text().catch(() => '');
                throw modelErrorFromResponse(response.status, errBody);
            }
            // H-RUN-102: the brain that answered (same name the AD was told) — the honesty check reads it.
            try { lastBrain.current = decodeURIComponent(response.headers.get('X-AD-Brain') ?? '') || undefined; } catch { lastBrain.current = undefined; }
            // H-RUN-100 (c): Brain: Auto moved to another brain (the first one ran out of credits) — the chat says which.
            // ai-fallback-honest C: once per chat — again only when the brain changes or the credit came back.
            const switched = response.headers.get('X-AD-Switched');
            let line = switched ?? '';
            try { line = decodeURIComponent(line); } catch { /* shown as sent */ }
            const say = switchLineToSay(line, pid ? switchSaid.current[pid] : undefined, jobTurns());
            if (pid) switchSaid.current[pid] = line; // '' = this turn ran on the first brain (credit back)
            if (say) useADConversationStore.getState().addTurn({ role: 'assistant', content: '', action: { message: say, ok: true } });
            // What this answer used (exact model, tokens, cost) — kept for the experience record.
            try { usage = JSON.parse(response.headers.get('X-AD-Usage') || 'null'); } catch { usage = null; }
            await primeBinNames(); // AD-F9: names for any Bin id in the live words
            const reader = response.body?.getReader();
            if (!reader) throw new Error('No response body');

            const decoder = new TextDecoder();
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                acc += decoder.decode(value, { stream: true });
                // Show the words as they come, without the action block.
                setStreaming(plainToolWords(plainNamesNow(streamSafeText(splitThinking(acc).said)))); // claims wait for the honesty check; never an id (AD-F9)
            }
            setStreaming('');
        } catch (e) {
            recordAD('ad-reply', {
                text: acc, failed: e instanceof Error ? e.message : String(e), page: pc.page ?? null, ...pagesOf, ms: Date.now() - brainStarted,
            });
            throw e;
        }
        lastReplyRec.current = recordAD('ad-reply', {
            text: acc,
            usage,
            sentMessages: messages.length,
            sentChars: messages.reduce((a, m) => a + m.content.length, 0),
            focusedShot: focus?.shotId ?? null,
            page: pc.page ?? null,
            ...pagesOf,
            ms: Date.now() - brainStarted, // run-map-1: the brain box's length (start = at − ms)
        });
        return acc;
    }, [pageContext, setStreaming]);

    /**
     * AD-F10: an approved picture/video run has landed → ONE wrap-up turn in the personality's voice
     * (ad-media-wrapup: one model call through the same askModel = the same persona fetch, never a loop,
     * quiet mid-batch). A failure to reach the AI is said with its real reason; the picture stays in.
     */
    const wrapUpMedia = useCallback(async (call: { tool: string; args: Record<string, unknown> }, res: ADToolResult) => {
        if (!isLandedMedia(res)) return;
        beginADRun();
        try {
            const out = await runMediaWrapUp({
                askModel,
                addTurn: (turn) => addTurn(
                    turn.role === 'assistant' && !turn.step && !turn.hidden && turn.content.trim() && lastReplyRec.current
                        ? { ...turn, recId: lastReplyRec.current }
                        : turn,
                ),
                onApproval: (outcome, leadIn) => applyOutcome(outcome, leadIn),
                getTurns: jobTurns, // H-RUN-103: the job's own project's chat
                shouldStop: adStopRequested,
                brain: () => lastBrain.current,
            }, call, res);
            if (out === 'wrapped') endMetricsJob('done');
            else if (out === 'stopped') endMetricsJob('stopped');
        } catch (err) {
            if (adStopRequested()) { endMetricsJob('stopped'); return; }
            endMetricsJob('error');
            sayBrainDown(err, 'It\'s in — but I couldn\'t reach the AI to talk it over: ');
        } finally {
            endADRun(); setStreaming('');
        }
    }, [askModel, addTurn, applyOutcome, setStreaming, sayBrainDown]);

    /** Navigation from a step result (same as a one-shot outcome). */
    const applySideEffects = useCallback((res: ADToolResult) => {
        const nav = (res.data as { navigateTo?: string } | undefined)?.navigateTo;
        if (res.ok && nav) goToPage(router, nav);
    }, [router]);

    /** The work loop (shared with the live test — see ad-loop.ts). */
    const runLoop = useCallback(async () => {
        // Every loop run (a message, an approved card, a document, a Bible card) is stoppable.
        beginADRun();
        // AD-O1a: the loop's end is the job's end (an ask card keeps the job open until it's answered).
        let stop: ReturnType<typeof outcomeOfLoopStop> = 'error';
        const linesBefore = useScreenplayStore.getState().document?.lines; // script-read-on-need: once per job, not per line
        try { const s = await runADLoop({
            askModel,
            // The AD's spoken reply carries the record id of the answer it came from.
            addTurn: (turn) => addTurn(
                turn.role === 'assistant' && !turn.step && !turn.hidden && turn.content.trim() && lastReplyRec.current
                    ? { ...turn, recId: lastReplyRec.current }
                    : turn,
            ),
            onApproval: (outcome, leadIn) => applyOutcome(outcome, leadIn),
            onResult: applySideEffects,
            getTurns: jobTurns, // H-RUN-103: the job's own project's chat
            shouldStop: adStopRequested,
            currentPage: () => useOpenThoughtStore.getState().pageContext?.page,
            brain: () => lastBrain.current,
            projectLeft: () => projectLeftLine(useADConversationStore.getState().jobProjectId, useProjectStore.getState().project),
        }); stop = outcomeOfLoopStop(s); if (s === 'needs-approval') metricsApprovalAsked(); } finally {
            if (stop === 'error' && adStopRequested()) stop = 'stopped'; // Stop pressed mid-call → stopped, not an error
            if (stop) endMetricsJob(stop);
            endADRun(); setStreaming('');
            if (useScreenplayStore.getState().document?.lines !== linesBefore) readScriptNow('ad-job-end');
        }
    }, [askModel, addTurn, applyOutcome, applySideEffects, setStreaming]);

    /** Send a director message through the full loop. */
    const send = useCallback(
        async (text: string) => {
            const trimmed = text.trim();
            if (!trimmed || useADConversationStore.getState().busy) return;
            // ad-approval-loop (live 2026-12-09): a typed yes to the card on screen IS its Go ahead — the director's words
            // under the card, the same run as the click (never dropped and asked again).
            // ad-approval-loop-2: under a choice card, typed words naming ONE of its choices = that button (a bare yes names none).
            const open = useADConversationStore.getState().pending;
            const picked = open?.choices?.length ? namedChoice(trimmed, open.choices) : null;
            if (open && (picked || (!open.choices?.length && isGoAheadReply(trimmed)))) {
                addTurn({ role: 'user', content: trimmed });
                await approvePendingRef.current?.(picked ?? undefined);
                return;
            }
            xrayStep('assistant-director', 'Message reached the AD', { chars: trimmed.length });
            setBusy(true);
            dropPendingCard();
            clearRedoOffers(); // a new message from the director replaces any redo cards still queued
            addTurn({ role: 'user', content: trimmed });
            recordAD('director-message', { text: trimmed });
            // ONE MOVE = everything the AD does for this message, approvals included → ONE Ctrl+Z.
            const move = beginADMove();
            noteMoveIntent(move, trimmed);
            // AD-O1a: the job opens with the message; "I already told you"-style words → a flag only, never the words.
            metricsJobFor(move, {
                projectId: useProjectStore.getState().project?.id ?? null,
                page: useOpenThoughtStore.getState().pageContext?.page ?? null,
            });
            const repeated = repeatRule(trimmed);
            if (repeated) noteADMetric('repeat', { match: repeated });
            try {
                await runLoop();
            } catch (err) {
                // Loud error — surfaced in the transcript, never swallowed (H-RUN-100: job results first).
                setStreaming('');
                sayBrainDown(err, 'That didn\'t come through — ');
                // ai-out-of-credits: the named brain can't answer and other keys can → [Use <brain>] sets it (Settings'
                // own setter) and runs this message again (the transcript already has it); [Settings] opens Access.
                if (err instanceof ADModelError && (err.offers.length || (err.fix && err.fix.reason !== 'busy'))) {
                    const again = () => {
                        if (useADConversationStore.getState().busy) return;
                        setBusy(true);
                        runLoop().catch((e) => sayBrainDown(e, 'That didn\'t come through — ')).finally(() => { setStreaming(''); setBusy(false); });
                    };
                    void import('@/lib/llm/brain-offer').then((m) => m.offerBrains({ what: 'The Assistant Director could not answer', message: err.said ?? err.message, offers: err.offers, fix: err.fix, retry: again }))
                        .catch((e) => console.error('[AD] the brain offer could not be shown:', e));
                }
            } finally {
                setStreaming('');
                setBusy(false);
            }
        },
        [runLoop, addTurn, setBusy, setPending, setStreaming, sayBrainDown],
    );

    /**
     * A document was dropped: the studio hands the AD the text (hidden from the
     * chat), shows "Dropped …" as the director's turn, and the AD reads it and
     * talks about it FIRST — no blind approval card.
     */
    const readDocument = useCallback(
        async (fileName: string, text: string, pages?: number, file?: File, said?: string) => {
            if (file) holdDroppedFile(file);
            if (!text.trim() || useADConversationStore.getState().busy) return;
            recordAD('document-dropped', {
                fileName, chars: text.length, pages: pages ?? null,
                sentAs: text.length <= INLINE_DOC_CHARS ? 'whole' : 'map',
            });
            // Keep the words in the reader (documentTurns → holdDocument: reader + File) so the AD can open them scene by
            // scene (readScene) instead of carrying the whole document in the conversation.
            const turns = documentTurns(fileName, text, pages, file); // the real file stays the original (AD-F12)
            // AD-F7: words the director typed with a pasted document = his message about it, exactly like a drop
            // followed by a message: the document first, then the message through send (one move, one job).
            const request = said?.trim();
            if (request) {
                dropPendingCard();
                for (const t of turns) addTurn(t);
                await send(request);
                return;
            }
            setBusy(true);
            dropPendingCard();
            for (const t of turns) addTurn(t);
            try {
                await runLoop();
            } catch (err) {
                setStreaming('');
                sayBrainDown(err, 'I read the file but couldn\'t reach the AI to talk about it: ');
            } finally {
                setBusy(false);
            }
        },
        [runLoop, send, addTurn, setBusy, setPending, setStreaming, sayBrainDown],
    );

    /**
     * Run a single AD tool DIRECTLY (bypassing the model), for UI affordances
     * like drag-and-drop document import. Goes through the SAME executor + gate,
     * so a costly tool still shows the ask-first approval before spending/writing.
     * `announce` is a short user-visible line describing what was dropped.
     */
    const runToolDirect = useCallback(
        async (tool: string, args: Record<string, unknown>, announce?: string) => {
            if (useADConversationStore.getState().busy) return;
            setBusy(true);
            setPending(null);
            if (announce) addTurn({ role: 'user', content: announce });
            try {
                const outcome = await executeADTool({ tool, args });
                applyOutcome(outcome, '', tool);
            } catch (err) {
                const msg = err instanceof Error ? err.message : 'Unknown error';
                addTurn({ role: 'assistant', content: `Something went wrong: ${msg}` });
            } finally {
                setBusy(false);
            }
        },
        [applyOutcome, addTurn, setBusy, setPending],
    );

    /** Approve the pending costly action, run it, then let the AD wrap up (the loop continues). */
    const approvePending = useCallback(async (choice?: string) => {
        const open = useADConversationStore.getState().pending;
        if (!open) return;
        // ad-approval-loop-2: a choice card's pick (a candidate id) replaces the word the brain sent; then every gate again.
        const p = open.choiceFor && choice ? { ...open, call: { ...open.call, args: withChoice(open.call.args, open.choiceFor, choice) } } : open;
        recordAD('approval', { tool: p.call.tool, args: p.call.args, question: p.prompt, decision: 'yes', ...(choice ? { choice } : {}) });
        // ad-card-target-3 (live 2026-12-10: the pick ran, then the brain sent the same step by name and met the same card):
        // the director's pick is THE target for the rest of this job (directorTalk `madeHere`), and the brain hears its id.
        if (choice && open.choiceFor) {
            const label = open.choices?.find((c) => c.value === choice)?.label ?? choice;
            addTurn({ role: 'user', hidden: true, picked: [choice], content: `[studio] The director picked ${label} (id ${choice}) on the card — use that id; never ask which again.` });
        }
        if (p.decide) { p.decide(true, choice); setPending(null); return; } // MCP-HONESTY: the dev bridge's card — it runs the tool
        setBusy(true);
        setPending(null);
        try {
            // ad-approval-loop: a target-only card's yes never pre-approves money or an overwrite — the call goes through
            // every gate again (a paid make → its price card next).
            const outcome = p.confirmsTarget ? await executeADTool(p.call, { mustAsk: true }) : await executeADTool(p.call, { approved: true, card: p.prompt });
            if (outcome.status === 'needs-approval') { applyOutcome(outcome, ''); return; }
            const res = outcome.result;
            // Media results keep their inline card exactly as before.
            const d = res.data as { image?: unknown; video?: unknown; audio?: unknown } | undefined;
            if (d?.image || d?.video || d?.audio) {
                applyOutcome(outcome, '', p.call.tool);
                await wrapUpMedia(p.call, outcome.result); // AD-F10: one wrap-up line (picture/clip only)
                return;
            }
            recordStep({ addTurn, onResult: applySideEffects }, p.call, res);
            await runLoop();
        } catch (err) {
            setStreaming('');
            sayBrainDown(err, 'That didn\'t go through: ');
        } finally {
            setBusy(false);
        }
    }, [applyOutcome, applySideEffects, runLoop, wrapUpMedia, addTurn, setBusy, setPending, setStreaming, sayBrainDown]);

    useEffect(() => { approvePendingRef.current = approvePending; }, [approvePending]);

    const rejectPending = useCallback(() => {
        const p = useADConversationStore.getState().pending;
        if (p) recordAD('approval', { tool: p.call.tool, args: p.call.args, question: p.prompt, decision: 'no' });
        if (p?.decide) { p.decide(false); setPending(null); return; } // MCP-HONESTY: the dev bridge's card — nothing ran
        setPending(null);
        if (p) tickJob(currentADMove(), p.call.tool, 'declined'); // job state (#10): a "Not now" step stays NOT done
        if (p) metricsApprovalDeclined();
        addTurn({ role: 'assistant', content: 'Okay — I won\u2019t do that.' });
        addTurn({ role: 'user', hidden: true, content: '[studio] The director said not now. Don\'t repeat the offer unless they ask.' });
        // "Not now" on one wall moves to the next wrong picture's card, if any.
        const nx = nextRedoOffer();
        if (nx) { void executeADTool(nx.call, { mustAsk: true }).then((o) => { if (o.status === 'needs-approval') applyOutcome(o, nx.lead); }); return; }
        if (p) endMetricsJob('done'); // AD-O1a: "Not now" with nothing else to ask ends the job (the decline is counted)
        showUnfinishedJob(addTurn);
    }, [addTurn, setPending, applyOutcome]);

    /**
     * Run a costly tool DIRECTLY with approval already granted — used by the
     * Generate sheet, where the user's click IS the approval (deterministic,
     * no model tool-firing, no separate ask-card). Announces what's happening
     * so the transcript shows a live "thinking" bubble while it runs.
     */
    const runToolApproved = useCallback(
        async (tool: string, args: Record<string, unknown>, announce?: string) => {
            if (answerBridgeCard(tool, args)) return; // rehearsal2 G10
            if (useADConversationStore.getState().busy) return;
            setBusy(true);
            setPending(null);
            // NOTE: do NOT inject a `role:'user'` turn for `announce` — the click is a UI
            // action, not something the user "said". A fake user bubble (e.g. "Generate
            // image") looks glitchy. The busy 3-dot indicator covers the in-flight state,
            // and the returned media (with its "✓ Made an image…" caption) is the record.
            void announce;
            try {
                const outcome = await executeADTool({ tool, args }, { approved: true });
                applyOutcome(outcome, '', tool);
                if (outcome.status !== 'needs-approval') await wrapUpMedia({ tool, args }, outcome.result); // AD-F10
            } catch (err) {
                const msg = err instanceof Error ? err.message : 'Unknown error';
                addTurn({ role: 'assistant', content: `Something went wrong: ${msg}` });
            } finally {
                setBusy(false);
            }
        },
        [applyOutcome, addTurn, setBusy, setPending, wrapUpMedia],
    );

    /**
     * A click on a Bible card IN the chat (Generate · Redo · Change · Surprise me). The click IS
     * the director's approval. The result goes back to the AD so it checks the picture and moves on.
     */
    const runCardAction = useCallback(
        async (cardId: string, mode: 'generate' | 'redo' | 'change' | 'surprise', note?: string) => {
            if (useADConversationStore.getState().busy) return;
            setBusy(true);
            setPending(null);
            const call = { tool: 'makeBiblePicture', args: { cardId, mode, ...(note ? { note } : {}) } };
            // A click on a Bible card IS the director's answer: Redo/Change/Surprise = "not this one".
            recordAD('approval', { tool: call.tool, args: call.args, decision: mode === 'generate' ? 'yes' : mode, via: 'chat card' });
            try {
                const outcome = await executeADTool(call, { approved: true });
                if (outcome.status === 'needs-approval') { applyOutcome(outcome, ''); return; }
                recordStep({ addTurn, onResult: applySideEffects }, call, outcome.result);
                await runLoop();
            } catch (err) {
                sayBrainDown(err, 'That didn\'t go through: ');
            } finally {
                setBusy(false);
            }
        },
        [applyOutcome, applySideEffects, runLoop, addTurn, setBusy, setPending, sayBrainDown],
    );

    /** AD-T5: a file put in the Bin from the chat — the app's line + the AD's receipt (ad-file-door). */
    const noteAddedToBin = useCallback((r: BinImportResult) => {
        for (const t of addedToBinTurns(r)) addTurn(t);
    }, [addTurn]);
    /** AD-T5: a file the chat could not take — a red app line, the real reason. */
    const noteFileProblem = useCallback((name: string, line: string) => {
        for (const t of fileProblemTurns(name, line)) addTurn(t);
    }, [addTurn]);

    return { turns, streaming, busy, pending, send, readDocument, runToolDirect, runToolApproved, approvePending, rejectPending, runCardAction, noteAddedToBin, noteFileProblem };
}
