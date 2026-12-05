'use client';

/* ═══════════════════════════════════════════════════════════════
   Assistant Director — the floating window
   ───────────────────────────────────────────────────────────────
   ONE window, ONE size (the owner, 2026-10-15 — the old medium/large
   "expand" step felt in-between and got lost):
     • the top-bar icon (AssistantDirectorBar) opens / folds it away;
     • the window drags by its header and resizes from any edge, and
       remembers where and how big the director left it.
   It greets ONCE per person (first empty workspace), never again on its own.

   It emerges DOWN from the top-bar pill and tucks back UP into it on close
   (framer-motion, transform-origin top-right) so the user feels it is one
   thing growing from its source.

   Same brain, one thread: reads/writes ad-conversation-store, shared with
   the bar. Neutral GRAY accents for the unified look (no blue/purple).

   Context-aware open: 'doors' = the AD-W1 welcome entrance on an empty project (ADWelcome.tsx +
   ad-welcome.ts); 'converse' otherwise. Draggable so the director can read/annotate the screenplay
   underneath; "clean thinking" blurs everything behind it.
   ═══════════════════════════════════════════════════════════════ */

import { askConfirm } from '@/components/ui/confirm-host';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Rnd } from 'react-rnd';
import { useToastStore } from '@/stores/toast-store';
import { handleADUndoKey } from '@/lib/undo/ad-step-undo';
import { onUndoReport } from '@/lib/undo/undo-order';
import { requestADStop } from '@/lib/assistant-director/ad-stop';
import { recordUndoInADThread } from '@/lib/undo/ad-undo-note';
import {
    Clapperboard, Mic, Square, Send, KeyRound, Check, Minus,
    Sparkles, FileText, PenLine, Eye, EyeOff, ListTree,
    Plus, Image as ImageIcon, Film, Music, Volume2, Wand2, Trash2,
    PanelRight, PanelRightClose,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAssistantDirector } from '@/lib/assistant-director/use-assistant-director';
import { takeFileDoor, AD_FILE_ACCEPT } from '@/lib/assistant-director/ad-file-door';
import { getADMenuGroups } from '@/lib/assistant-director/ad-tools';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { ADStepLine, ADThinkingNow } from './ADThinking';
import { useWhisperMic } from './useWhisperMic';
import { speak } from './ad-speak';
import { adHasBrain } from '@/lib/assistant-director/ad-brain-check';
import { getLLMKeyBag } from '@/lib/llm/llm-keys-client';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import BrainPicker from '@/components/settings/BrainPicker';
import { BrainAlarmBell } from '@/components/settings/BrainAlarm';
import ApprovalPicker from './ApprovalPicker';
import { GenerateSheet } from '@/components/assistant-director/GenerateSheet';
import '@/styles/brain-picker.css';
import '@/styles/st-menu.css';
import '@/styles/ad-window.css';
import MakeBox, { MakeResultCard } from './MakeBox';
import ADTakesDrawer, { ToDrawer } from './ADTakesDrawer';
import { binIdOfKey, placeBinBesideAD } from '@/stores/ad-drawer-store';
import { useBinAssets } from '@/lib/bin-store';
import { drawerGroups, type DrawerEntry, type DrawerGroup } from '@/lib/make-box/make-modes';
import { useMakeBox, resultsOfProject } from '@/stores/make-box-store';
import { ADText } from './ADText';
import { ADEarlierChat } from './ADEarlierChat';
import { ADNotebookLines, ADNotebookError, notebookMemosFor } from './ADNotebookLines';
import { ADPersonaHeaderButton } from './ADPersonaMenu';
import { usePersonaAccountSync } from '@/lib/assistant-director/use-persona-account';
import { ADBibleCards, ADProgressLine } from './ADBibleCards';
import { ADVerdict } from './ADVerdict';
import { isADRecording } from '@/lib/assistant-director/ad-recorder';
import { isRefusalCard } from '@/lib/assistant-director/ad-honesty';
import { extractPictureBlock } from '@/lib/shot-brief';
import { useProjectStore } from '@/stores/project-store';
import { ADWelcome } from './ADWelcome';
import {
    adWelcomeShows, isProjectEmptyForWelcome, welcomeFadeSeconds, startWriting, startGenerating,
    welcomeSpot, chatBlocksWelcome, welcomeReplyLine,
} from './ad-welcome';
import { takePaste } from './ad-paste';
import { ADComposerText } from './ADComposerText';
import { useReducedMotion } from 'framer-motion';
import { appToast } from '@/hooks/use-app-toast';
import type { ADOverlayMode, ADTurn, ADShotFocus, ADPendingApproval } from '@/stores/ad-conversation-store';
import { LoadingLine } from '@/components/ui/loading-line';
import { useProjectStillLoading } from '@/hooks/use-project-hydration';

/** Props for the ADPanelBody component */
interface ADPanelBodyProps {
    adName: string;
    adDocked: boolean;
    adDockWidth: number;
    cleanThinking: boolean;
    showThinking: boolean;
    hasBrain: boolean;
    overlayMode: ADOverlayMode;
    turns: ADTurn[];
    streaming: string;
    busy: boolean;
    /** A message typed while the AD was busy — held, sent the moment it is free. */
    queued: string | null;
    pending: ADPendingApproval | null;
    shotFocus: ADShotFocus | null;
    cardsAt: number;
    sentTurns: Set<number>;
    genSheetPrompt: string | null;
    setGenSheetPrompt: (p: string | null) => void;
    capMenuOpen: boolean;
    setCapMenuOpen: (v: boolean | ((v: boolean) => boolean)) => void;
    drawerHint: string;
    setDrawerHint: (s: string) => void;
    recording: boolean;
    transcribing: boolean;
    dictSecs: number;
    input: string;
    setInput: (s: string) => void;
    submit: () => void;
    toggle: () => void;
    fileInputRef: React.RefObject<HTMLInputElement | null>;
    composerInputRef: React.RefObject<HTMLTextAreaElement | null>;
    handleFile: (f: File | undefined | null) => Promise<void> | void;
    capGroups: DrawerGroup[];
    onPickCapability: (it: DrawerEntry) => void;
    approvePending: (choice?: string) => void;
    rejectPending: () => void;
    runToolApproved: (tool: string, args: Record<string, unknown>, label: string) => void;
    runCardAction: (cardId: string, mode: 'generate' | 'redo' | 'change' | 'surprise', note?: string) => Promise<void>;
    sendToShot: (turnIndex: number, shotId: string, shotLabel: string, text: string) => void;
    openSettings: (show: boolean) => void;
    setCleanThinking: (v: boolean) => void;
    setShowThinking: (v: boolean) => void;
    setAdDocked: (v: boolean) => void;
    setAdDockWidth: (v: number) => void;
    closeOverlay: () => void;
    setOverlayMode: (m: ADOverlayMode) => void;
    /** AD-W1: the welcome entrance shows (empty project + a key + doors posture). */
    welcome: boolean;
    /** The welcome's fade-out in seconds (0 with reduced motion). */
    welcomeFadeS: number;
    /** AD-F13: the AD's last reply, shown as one plain line inside the welcome (null = none). */
    welcomeLine: string | null;
    doorWrite: () => void;
    doorGenerate: () => void;
    /** A pasted script or notes (any screen, AD-F7) → the paste door; `said` = what was typed in the box with it. */
    pasteDocument: (text: string, said: string) => void;
}

/** The docked AD panel body — everything inside the <Rnd> wrapper */
/** How many chat entries the AD draws at a time (older ones behind "Show earlier messages"). */
const AD_SHOW_STEP = 80;

function ADPanelBody({
    adName, adDocked, adDockWidth, cleanThinking, showThinking, hasBrain,
    overlayMode, turns, streaming, busy, queued, pending, shotFocus, cardsAt, sentTurns,
    genSheetPrompt, setGenSheetPrompt, capMenuOpen, setCapMenuOpen, drawerHint,
    setDrawerHint, recording, transcribing, dictSecs, input, setInput, submit,
    toggle, fileInputRef, composerInputRef, handleFile, capGroups, onPickCapability,
    approvePending, rejectPending, runToolApproved, runCardAction, sendToShot, openSettings,
    setCleanThinking, setShowThinking, setAdDocked, closeOverlay,
    setOverlayMode, welcome, welcomeFadeS, welcomeLine, doorWrite, doorGenerate, pasteDocument,
}: ADPanelBodyProps) {
    // The transcript FOLLOWS the newest text (the owner, 2026-10-25: it didn't go down by itself).
    // Sticky bottom: while the reader is at (or near) the bottom, any growth — a new turn, streamed
    // words, a work step, an image finishing loading — scrolls down. Scrolled up to read? Left alone
    // until they scroll back down. Callback ref, because the transcript mounts after the start doors.
    const [transcriptEl, setTranscriptEl] = useState<HTMLDivElement | null>(null);
    const projectLoading = useProjectStillLoading(); // still reading the project: a loading line, not "Think out loud"
    // Chat (null, the default) | Make · <mode> — the Make box state + its result cards (stores/make-box-store).
    const makeMode = useMakeBox((st) => st.mode);
    // AD-FIX H3 (KR4-9): only THIS project's take cards (one chat panel, its content per project)
    const allMakeResults = useMakeBox((st) => st.results);
    const chatProject = useADConversationStore((st) => st.activeProjectId);
    const makeResults = useMemo(() => resultsOfProject(allMakeResults, chatProject), [allMakeResults, chatProject]);
    const binAssets = useBinAssets();
    // Long chats: draw only the latest AD_SHOW_STEP entries; "Show earlier" adds more. Nothing is
    // deleted — drawing ~500 messages at once made opening the AD slow (the owner, 2026-10-26).
    const [showCount, setShowCount] = useState(AD_SHOW_STEP);
    const [undoUsed, setUndoUsed] = useState<Set<number>>(() => new Set());
    const lastUndoOffer = turns.findLastIndex((t) => !!t.undoOffer);
    const shownFrom = Math.max(0, turns.length - showCount);
    // ONE Ctrl+Z = ONE whole AD step: capture phase, so it runs before the timeline/canvas keys.
    // It only takes the key when an AD project step is the newest step in the app (undo-order).
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => handleADUndoKey(e, (r) =>
            useToastStore.getState().showToast(r.message, r.ok ? 'success' : 'error'));
        window.addEventListener('keydown', onKey, true);
        // HONESTY: the AD learns about EVERY Ctrl+Z (its own steps, timeline, canvas).
        const off = onUndoReport(recordUndoInADThread);
        return () => { window.removeEventListener('keydown', onKey, true); off(); };
    }, []);
    useEffect(() => {
        const el = transcriptEl;
        if (!el) return;
        let atBottom = true;
        const toBottom = () => { if (atBottom) el.scrollTop = el.scrollHeight; };
        const onScroll = () => { atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48; };
        el.addEventListener('scroll', onScroll, { passive: true });
        const mo = new MutationObserver(toBottom);
        mo.observe(el, { childList: true, subtree: true, characterData: true });
        const onLoad = () => toBottom();
        el.addEventListener('load', onLoad, true); // images/video posters finishing grow the list
        toBottom();
        return () => { el.removeEventListener('scroll', onScroll); el.removeEventListener('load', onLoad, true); mo.disconnect(); };
    }, [transcriptEl]);

    return (
        <>
                        {/* Header = the drag handle (class ad-drag-handle). Rnd handles the
                            drag; text is unselectable so grabbing never selects the title. */}
                        <div className="ad-drag-handle ad-head">
                            <span className="ad-head-dot" aria-hidden="true" />
                            <ADPersonaHeaderButton name={adName?.trim() || 'AD'} />
                            <div className="ad-head-tools" onMouseDown={(e) => e.stopPropagation()}>
                                {/* Four icons: focus · show steps · clear · fold away (the owner, 2026-10-15/2026-10-23) */}
                                <button
                                    className={`ad-icon-btn${cleanThinking ? ' is-on' : ''}`}
                                    onClick={() => { const on = !cleanThinking; setCleanThinking(on); useADSettingsStore.getState().setFocusMode(on); }}
                                    title={cleanThinking ? 'Stop focus mode' : 'Focus mode — dim everything else'}
                                    aria-label={cleanThinking ? 'Stop focus mode' : 'Focus mode'}
                                    aria-pressed={cleanThinking}
                                >
                                    {cleanThinking ? <EyeOff size={15} /> : <Eye size={15} />}
                                </button>
                                {/* Work steps toggle — the owner, 2026-10-23: hide the AD's thinking lines by default */}
                                <button
                                    className={`ad-icon-btn${showThinking ? ' is-on' : ''}`}
                                    onClick={() => setShowThinking(!showThinking)}
                                    title={showThinking ? 'Hide work steps' : 'Show work steps'}
                                    aria-label={showThinking ? 'Hide work steps' : 'Show work steps'}
                                    aria-pressed={showThinking}
                                >
                                    <ListTree size={15} />
                                </button>
                                {/* Dock/Float toggle — the owner, 2026-10-23: dock the AD as a side drawer */}
                                <button
                                    className={`ad-icon-btn${adDocked ? ' is-on' : ''}`}
                                    onClick={() => {
                                        const docked = !adDocked;
                                        setAdDocked(docked);
                                        // When docking, set the CSS variable; when undocking, clear it
                                        if (docked) {
                                            document.documentElement.style.setProperty('--ad-dock-w', `${adDockWidth}px`);
                                        } else {
                                            document.documentElement.style.setProperty('--ad-dock-w', '0px');
                                        }
                                        // Fire resize event so timelines/canvases re-measure
                                        window.dispatchEvent(new Event('resize'));
                                    }}
                                    title={adDocked ? 'Float the AD window' : 'Dock to the side'}
                                    aria-label={adDocked ? 'Float the AD window' : 'Dock to the side'}
                                    aria-pressed={adDocked}
                                >
                                    {adDocked ? <PanelRightClose size={15} /> : <PanelRight size={15} />}
                                </button>
                                <button
                                    className="ad-icon-btn"
                                    onClick={async () => {
                                        // AD-M1: a chat saved to the account is ARCHIVED (still under "Show earlier
                                        // messages"); a browser-only chat (signed out) is emptied as before.
                                        const st = useADConversationStore.getState();
                                        const inCloud = !!st.activeProjectId && st.cloudSaved[st.activeProjectId] !== undefined;
                                        if (turns.length === 0 || await askConfirm(inCloud
                                            ? { message: 'Moves this chat to the archive. Nothing is deleted.', okLabel: 'Archive' }
                                            : { message: 'Clear this conversation? This cannot be undone.', okLabel: 'Clear', danger: true })) st.clearThread();
                                    }}
                                    title="Clear conversation"
                                    aria-label="Clear conversation"
                                >
                                    <Trash2 size={15} />
                                </button>
                                {/* Minimize = fold back into the 🎬 icon in the top bar */}
                                <button className="ad-icon-btn" onClick={closeOverlay} title="Fold away (Ctrl+J)" aria-label="Fold away">
                                    <Minus size={16} />
                                </button>
                            </div>
                        </div>

                        <ADProgressLine />
                        {shotFocus && (
                            <div style={S.focusStrip}>
                                <span style={S.focusDot} />
                                <span>Working on storyboard shot <b>{shotFocus.label}</b> — I can read its scene, the shots around it and the Bible.</span>
                                <button style={S.focusX} onClick={() => useADConversationStore.getState().clearShotFocus()} title="Stop focusing on this shot">✕</button>
                            </div>
                        )}
                        {/* AD-UNIFY #1: no separate onboarding popup — the AD itself tells a
                            first-run / no-key user what they need, inline. */}
                        {!hasBrain && (
                            <div style={S.keyNudge} role="alert">
                                <KeyRound size={18} style={{ color: 'var(--st-gold)', flexShrink: 0 }} />
                                <span><b style={{ color: 'var(--st-gold)' }}>I need an AI key to work.</b> Add one in Settings — or turn on local AI.</span>
                                <button style={S.keyNudgeBtn} onClick={() => openSettings(true)}>Add a key</button>
                            </div>
                        )}

                        {/* Body */}
                        {/* AD-W1 (owner-approved 2026-11-05): the welcome entrance on an empty project. The key
                            message above wins (no key → no welcome). Typing, attaching or a door leaves it, and it
                            fades out (~0.6 s; instant with reduced motion). */}
                        <AnimatePresence mode="wait" initial={false}>
                        {welcome ? (
                            <motion.div
                                key="ad-welcome"
                                className="ad-welcome-wrap"
                                initial={{ opacity: 1 }}
                                exit={{ opacity: 0, transition: { duration: welcomeFadeS } }}
                            >
                                <ADWelcome onWrite={doorWrite} onGenerate={doorGenerate} replyLine={welcomeLine} />
                            </motion.div>
                        ) : (
                            <div key="ad-transcript" className="ad-mid">
                            {/* ad-takes-drawer (owner 2026-11-14, corrected 2026-11-15): the Bin docked to the AD's RIGHT edge — a thin tab by default, an overlay when open (never narrows the chat). */}
                            <ADTakesDrawer />
                            <div ref={setTranscriptEl} className="ad-transcript">
                                {turns.length === 0 && !streaming && projectLoading && (
                                    <div className="ad-empty"><LoadingLine text="Opening your project…" /></div>
                                )}
                                {turns.length === 0 && !streaming && !projectLoading && (
                                    <div className="ad-empty">
                                        Think out loud — beats, scenes, characters, mood. I&apos;ll listen, and act when you want me to.
                                    </div>
                                )}
                                {/* AD-M1: "Show earlier messages · N more" (browser first, then the cloud), the
                                    archived chats, and the save-error line. */}
                                <ADEarlierChat
                                    hiddenLocal={shownFrom}
                                    onShowLocal={() => setShowCount((n) => n + AD_SHOW_STEP)}
                                    transcriptEl={transcriptEl}
                                    rowUser={S.rowUser}
                                    rowAI={S.rowAI}
                                />
                                <ADNotebookError />
                                {turns.map((t, i) => (i < shownFrom || t.hidden) ? null : (t.step && t.appLine) ? (
                                    // AD-P2: the APP's own line (a personality switch) — always shown, never the AI's words.
                                    <div key={i} className="ad-app-line" data-testid="ad-app-line">
                                        {t.step}
                                        {/* Owner rule 2026-11-11: ONE Undo for a change the director didn't ask for — the
                                            newest offer only, once; it presses the app-wide Ctrl+Z (undo-order picks the system). */}
                                        {t.undoOffer && i === lastUndoOffer && !undoUsed.has(i) && (
                                            <button type="button" data-testid="ad-unasked-undo" style={{ marginLeft: 8 }}
                                                onClick={() => { setUndoUsed((s) => new Set(s).add(i)); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })); }}>
                                                Undo
                                            </button>
                                        )}
                                    </div>
                                ) : t.step ? (
                                    // Work steps hidden (Show thinking off) → render NOTHING, not an empty
                                    // box: every box takes the list gap, so ten hidden steps were ~100px of
                                    // blank space between messages (the owner, 2026-10-26).
                                    (!showThinking && i !== cardsAt) ? null :
                                    <div key={i}>
                                        {showThinking ? <ADStepLine text={t.step} detail={t.stepDetail} /> : null}
                                        {i === cardsAt && <ADBibleCards busy={busy} onAction={(id, mode, note) => void runCardAction(id, mode, note)} />}
                                    </div>
                                ) : (
                                    <div key={i} style={t.role === 'user' ? S.rowUser : S.rowAI}>
                                        <div className={t.role === 'user' ? 'ad-you' : 'ad-say'}>
                                            {t.role === 'assistant' && /```picture/i.test(t.content)
                                                ? t.content.split(/(```picture[\s\S]*?```)/i).map((part, k) => {
                                                    const m = /^```picture\s*\n?([\s\S]*?)```$/i.exec(part);
                                                    return m
                                                        ? <div key={k} style={S.pictureBox}><div style={S.pictureLabel}>In frame{t.shot ? ` · ${t.shot.label}` : ''}</div>{m[1].trim()}</div>
                                                        : <ADText key={k} text={part.replace(/^\n+|\n+$/g, '')} />;
                                                })
                                                : t.role === 'assistant' ? <ADText text={t.content} /> : t.content}
                                            {/* The AD's own pictures / video / sound move into the drawer like a result card (by vault key → Bin id). */}
                                            {t.image && (
                                                <ToDrawer chatId={`turn:${t.image.mediaKey}`} label="Picture" binId={binIdOfKey(binAssets, t.image.mediaKey)}>
                                                <div style={S.imageWrap}>
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img src={t.image.url} alt={t.image.prompt} style={S.image} />
                                                </div>
                                                </ToDrawer>
                                            )}
                                            {t.video && (
                                                <ToDrawer chatId={`turn:${t.video.mediaKey}`} label="Video" binId={binIdOfKey(binAssets, t.video.mediaKey)}>
                                                <div style={S.imageWrap}>
                                                    <video src={t.video.url} style={S.image} controls loop playsInline />
                                                </div>
                                                </ToDrawer>
                                            )}
                                            {t.audio && (
                                                <ToDrawer chatId={`turn:${t.audio.mediaKey}`} label="Sound" binId={binIdOfKey(binAssets, t.audio.mediaKey)}>
                                                <audio src={t.audio.url} style={S.audio} controls />
                                                </ToDrawer>
                                            )}
                                            {t.action && (
                                                <div style={{ ...S.actionChip, ...(t.action.ok ? {} : S.actionChipErr) }}>
                                                    {t.action.ok ? '✓ ' : '✕ '}{t.action.message}
                                                </div>
                                            )}
                                            {/* AD-M2a: "Saved to … · Undo" / "Add to your director sheet? · Yes · No" —
                                                from the notebook tools' results in this reply's steps, never the AI's words. */}
                                            {t.role === 'assistant' && <ADNotebookLines memos={notebookMemosFor(turns, i)} />}
                                            {t.role === 'assistant' && t.shot && (() => {
                                                const pic = extractPictureBlock(t.content);
                                                if (!pic) return null;
                                                const sent = sentTurns.has(i);
                                                return (
                                                    <div style={S.sendRow}>
                                                        <button style={sent ? S.sendBtnDone : S.sendBtn} disabled={sent}
                                                            onClick={() => sendToShot(i, t.shot!.id, t.shot!.label, pic)}
                                                            title="Put this In frame text on the card. The screenplay is not changed.">
                                                            {sent ? `✓ Sent to ${t.shot.label}` : `Send to ${t.shot.label} ↗`}
                                                        </button>
                                                    </div>
                                                );
                                            })()}
                                            {t.role === 'assistant' && t.recId && isADRecording() && (
                                                <ADVerdict index={i} recId={t.recId} replyText={t.content} verdict={t.verdict} />
                                            )}
                                        </div>
                                        {/* NOTE: the "Generate image" button is NOT shown under every prose
                                            reply — that made it appear on plain greetings ("hi"). It appears
                                            ONLY when the model actually decides you want an image (it fires the
                                            generateImage tool → the `pending` block below shows the button), or
                                            via the "+" menu. Intent-driven, not always-on. */}
                                    </div>
                                ))}
                                {/* Make box result cards (measured from the saved file; failures loud, never green). */}
                                {makeResults.map((r) => <MakeResultCard key={r.id} r={r} />)}
                                {streaming && (
                                    <div style={S.rowAI}>
                                        <div className="ad-say"><ADText text={streaming} /></div>
                                    </div>
                                )}
                                {/* Live "thinking" indicator so the AD never feels dead while it works.
                                    Show-thinking ON → "Thinking… Ns"; OFF → the quiet three dots. */}
                                {busy && !streaming && !pending && (
                                    showThinking ? <ADThinkingNow /> : (
                                        <div style={S.rowAI}>
                                            <div style={{ ...S.aiMsg, ...S.thinking }}>
                                                <span style={S.dot} />
                                                <span style={{ ...S.dot, animationDelay: '0.2s' }} />
                                                <span style={{ ...S.dot, animationDelay: '0.4s' }} />
                                            </div>
                                        </div>
                                    )
                                )}
                                {busy && !pending && <ADStopButton />}
                                {pending && (
                                    pending.choices?.length ? (
                                        /* connector-director-cards: a choice only the director makes (Start from) — the click IS the answer. */
                                        <div className="ad-ask" data-choice-card>
                                            <div>{pending.prompt}</div>
                                            <div className="ad-ask-btns">
                                                {pending.choices.map((c) => (
                                                    <button key={c.value} className="ad-btn-primary" onClick={() => void approvePending(c.value)} disabled={busy}>{c.label}</button>
                                                ))}
                                                <button className="ad-btn-secondary" onClick={rejectPending} disabled={busy}>Not now</button>
                                            </div>
                                        </div>
                                    ) : pending.call.tool === 'generateImage' ? (
                                        /* Image spend: ONE control. The Generate sheet (model/aspect/
                                           quality + editable prompt) IS the approval — clicking it spends,
                                           its own Cancel/X dismisses. No separate Approve/Cancel. */
                                        <div style={S.approve} data-picture-card>
                                            {/* connector-director-cards: the card's own words (engine · size · price — the same
                                                line as the video Go-ahead) on the card itself, before any click. */}
                                            <div>{pending.prompt}</div>
                                            <button
                                                style={S.genBtn}
                                                // The call's description only — never the card text (it names engine + price, H-RUN-73).
                                                onClick={() => setGenSheetPrompt(String(pending.call.args?.prompt ?? ''))}
                                                disabled={busy}
                                                title="Review and generate the image"
                                            >
                                                <Sparkles size={13} /> Generate image
                                            </button>
                                        </div>
                                    ) : (
                                        isRefusalCard(pending.prompt) ? (
                                            /* S3-25: a refusal ("can't run … Nothing was spent") shows only its reason and Close — no approve button. */
                                            <div className="ad-ask" data-refusal-card>
                                                <div>{pending.prompt}</div>
                                                <div className="ad-ask-btns">
                                                    <button className="ad-btn-secondary" onClick={rejectPending} disabled={busy}>Close</button>
                                                </div>
                                            </div>
                                        ) : (
                                        <div className="ad-ask">
                                            <div>{pending.prompt}</div>
                                            <div className="ad-ask-btns">
                                                <button className="ad-btn-primary" onClick={() => void approvePending()} disabled={busy}
                                                    style={isDeleteTool(pending.call.tool) ? { background: 'var(--accent-red)', borderColor: 'var(--accent-red)', color: '#fff' } : undefined}>
                                                    {isDeleteTool(pending.call.tool) ? <Trash2 size={13} /> : <Check size={13} />} {approveLabel(pending.call.tool)}
                                                </button>
                                                <button className="ad-btn-secondary" onClick={rejectPending} disabled={busy}>
                                                    Not now
                                                </button>
                                            </div>
                                        </div>
                                        )
                                    )
                                )}
                            </div>
                            </div>
                        )}
                        </AnimatePresence>

                        {/* Composer — ALWAYS visible (even on the welcome) so the
                            user can talk/type/tap + immediately, never facing a dead box. */}
                        <div className="ad-composer">
                            {/* ONE box: what you type on top; everything you touch along the bottom. */}
                            <div className={`ad-box${makeMode ? ' is-make' : ''}`}>
                                    {capMenuOpen && (
                                        <>
                                            {/* click-away scrim */}
                                            <div className="st-menu-scrim" style={{ zIndex: 360 }} onClick={() => setCapMenuOpen(false)} />
                                            {/* The tool DRAWER (the owner, 2026-10-15): every tool visible at once as
                                                an icon, one short row per group — no long list to scroll, nothing hidden
                                                at the bottom. Hover shows the name; the name also shows under the row. */}
                                            <div className="ad-drawer" role="menu" aria-label="What the AD can do">
                                                {capGroups.map((g) => (
                                                    <div key={g.heading} className="ad-drawer-row">
                                                        <div className="ad-drawer-heading">{g.heading}</div>
                                                        <div className="ad-drawer-icons">
                                                            {g.items.map((it) => (
                                                                <button
                                                                    key={it.toolKey}
                                                                    className="ad-drawer-btn"
                                                                    onClick={() => onPickCapability(it)}
                                                                    onMouseEnter={() => setDrawerHint(it.label)}
                                                                    onFocus={() => setDrawerHint(it.label)}
                                                                    onMouseLeave={() => setDrawerHint('')}
                                                                    role="menuitem"
                                                                    title={it.label}
                                                                    aria-label={it.label}
                                                                >
                                                                    <CapIcon name={it.icon} />
                                                                </button>
                                                            ))}
                                                        </div>
                                                    </div>
                                                ))}
                                                <div className="ad-drawer-hint" aria-live="polite">{drawerHint || 'Point at a tool to see what it does'}</div>
                                            </div>
                                        </>
                                    )}
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept={AD_FILE_ACCEPT}
                                    multiple
                                    style={{ display: 'none' }}
                                    onChange={(e) => {
                                        // Several picked files = one at a time, in order (AD-T5).
                                        const picked = Array.from(e.target.files ?? []);
                                        e.target.value = '';
                                        void (async () => { for (const f of picked) await handleFile(f); })();
                                    }}
                                />
                                {/* Make box (owner 2026-11-12): the SAME box, Make state — blue outline + mode chip.
                                    H-RT-21 (owner 2026-11-13): the box sits ABOVE the chat input — the director can always type to the AD
                                    while it is open (it used to REPLACE the input). */}
                                {makeMode && (
                                    <MakeBox mode={makeMode} onBack={() => useMakeBox.getState().setMode(null)} onModes={() => setCapMenuOpen((v) => !v)} />
                                )}
                                <>
                                {/* Grows with its words from ANY source (owner 2026-11-14) — ADComposerText. */}
                                <ADComposerText
                                    ref={composerInputRef}
                                    className="ad-box-input"
                                    onSend={submit}
                                    value={input}
                                    placeholder={recording ? 'Speak — your words appear here…' : queued ? `Next: “${queued.slice(0, 60)}${queued.length > 60 ? '…' : ''}” — sends when I'm done` : makeMode ? 'Talk to the AD about this Make box…' : 'Talk, type, or tap + for what I can do…'}
                                    onChange={(e) => {
                                        // The moment the user types, leave the doors welcome.
                                        if (overlayMode !== 'converse') setOverlayMode('converse');
                                        setInput(e.target.value);
                                    }}
                                    onPaste={(e) => {
                                        // AD-T5: a pasted FILE (a screenshot, a picture copied from the desktop) is an
                                        // import on any screen — the same road as "+" and a drop, never read as text.
                                        // AD-F7: a pasted script or notes goes down the paste door on ANY screen (the
                                        // welcome's own road) — a script belongs to the paste door, not the chat box —
                                        // and what is already typed in the box goes along as the director's message.
                                        // Short text → 'box': pasted into the box as before.
                                        const took = takePaste({
                                            files: Array.from(e.clipboardData.files ?? []),
                                            text: e.clipboardData.getData('text/plain'),
                                        }, input, {
                                            files: (fs) => { void (async () => { for (const f of fs) await handleFile(f); })(); },
                                            document: (text, said) => { setInput(''); pasteDocument(text, said); },
                                        });
                                        if (took !== 'box') e.preventDefault();
                                    }}
                                />
                                <div className="ad-box-bar">
                                    {/* The "+" — reveals EVERYTHING the AD can do (discoverability). */}
                                    <button
                                        className={`ad-icon-btn${capMenuOpen ? ' is-on' : ''}`}
                                        onClick={() => setCapMenuOpen((v) => !v)}
                                        title="What can the AD do?"
                                        aria-label="Show what the AD can do"
                                        aria-expanded={capMenuOpen}
                                        disabled={busy}
                                    >
                                        <Plus size={16} />
                                    </button>
                                    {/* Model picker — Auto = best available, or pick a brain. */}
                                    <BrainPicker compact className="ad-opt-brain" />
                                    {/* Approval mode — Manual / Smart / Off, per project (owner 2026-10-30). */}
                                    <ApprovalPicker />
                                    <span className="ad-grow" />
                                    {/* ONE mic button, same place: idle = mic icon; while dictating it widens to
                                        "■ 0:13" — the live clock says it's listening, the square says click to stop. */}
                                    <button
                                        className={`ad-icon-btn${recording ? ' is-dictating' : ''}`}
                                        onClick={toggle}
                                        disabled={transcribing}
                                        title={recording ? (transcribing ? 'Writing it down…' : 'Stop dictation') : 'Dictate'}
                                        aria-label={recording ? (transcribing ? 'Writing it down' : 'Stop dictation') : 'Dictate'}
                                    >
                                        {recording ? (
                                            transcribing ? <span className="ad-dict-clock">…</span> : (
                                                <>
                                                    <Square size={9} fill="currentColor" />
                                                    <span className="ad-dict-clock">{Math.floor(dictSecs / 60)}:{String(dictSecs % 60).padStart(2, '0')}</span>
                                                </>
                                            )
                                        ) : <Mic size={15} />}
                                    </button>
                                    <button className="ad-send" onClick={submit} disabled={!input.trim()} title="Send" aria-label="Send">
                                        <Send size={14} />
                                    </button>
                                </div>
                                </>
                            </div>
                        </div>

                            {/* Generate sheet — deterministic, click-to-spend generation. */}
                            {genSheetPrompt !== null && (
                                <GenerateSheet
                                    initialPrompt={genSheetPrompt}
                                    // H-RUN-72: open on the cell the AD quoted (same args its pay card priced).
                                    {...(pending?.call.tool === 'generateImage' ? {
                                        want: String(pending.call.args?.engine ?? pending.call.args?.providerId ?? '').trim() || undefined,
                                        aspectRatio: pending.call.args?.aspectRatio ? String(pending.call.args.aspectRatio) : undefined,
                                        quality: pending.call.args?.quality === '4k' ? '4k' as const : undefined,
                                    } : {})}
                                    conversation={turns.filter((t) => !t.hidden && !t.step).map((t) => ({ role: t.role, content: t.content }))}
                                    onClose={() => { setGenSheetPrompt(null); if (pending?.call.tool === 'generateImage') rejectPending(); }}
                                    onGenerate={({ prompt, providerId, aspectRatio, quality, changedFrom }) => {
                                        setGenSheetPrompt(null);
                                        // model-names-1 B: the director changed the window → the receipt says so (windowChangedFrom).
                                        void runToolApproved(
                                            'generateImage',
                                            { prompt, providerId, aspectRatio, quality, ...(changedFrom ? { windowChangedFrom: changedFrom } : {}) },
                                            '🎨 Generate image',
                                        );
                                    }}
                                />
                            )}
        </>
    );
}

/** True when the Bridge can run a chat model with the user's keys (or local AI on). KEEP-3. */
function useHasAnyBrain(): boolean {
    const [has, setHas] = useState(true);
    useEffect(() => {
        const check = () => {
            // KEEP-3: ask the Bridge (canRun 'llm-chat') with the user's LLM key bag — never a hand list
            // of key boxes. getLLMKeyBag maps local AI (a boolean) → ollamaBaseUrl, so Ollama-only counts.
            setHas(adHasBrain(getLLMKeyBag()));
        };
        check();
        window.addEventListener('provider-keys-changed', check);
        return () => window.removeEventListener('provider-keys-changed', check);
    }, []);
    return has;
}

/* ── Voice input (browser Web Speech; local STT swap is a later slice) ── */
/** Dictation ADDS to what is already typed (GPU test 2026-11-14: the mic wiped the box). `base` = the box at mic start. */
export function joinDictation(base: string, spoken: string): string {
    const b = base.trim(), t = spoken.trim();
    return !t ? base : !b ? t : `${b} ${t}`;
}

function useMic(onText: (t: string) => void, onError?: (msg: string) => void, onStart?: () => void) {
    const [recording, setRecording] = useState(false);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ref = useRef<any>(null);
    const toggle = useCallback(() => {
        if (recording) {
            ref.current?.stop();
            ref.current = null;
            setRecording(false);
            return;
        }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (!Ctor) {
            // LOUD: Web Speech is Chrome/Edge only. Never fail silently.
            const msg = 'Voice input needs Chrome or Edge (browser dictation isn\u2019t available here).';
            console.warn('[AD]', msg);
            onError?.(msg);
            return;
        }
        let rec: any;
        try {
            rec = new Ctor();
            rec.lang = navigator.language || 'en-US';
            rec.continuous = true;
            rec.interimResults = true;
        } catch (e) {
            const msg = 'Could not start voice input.';
            console.error('[AD] mic init failed', e);
            onError?.(msg);
            return;
        }
        let finalT = '';
        onStart?.(); // a new dictation: the box's current text is kept as its base
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        rec.onresult = (e: any) => {
            let interim = '';
            for (let i = e.resultIndex; i < e.results.length; i++) {
                const r = e.results[i];
                if (r.isFinal) finalT += r[0].transcript + ' ';
                else interim += r[0].transcript;
            }
            onText((finalT + interim).trim());
        };
        rec.onend = () => setRecording(false);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        rec.onerror = (e: any) => {
            setRecording(false);
            // LOUD: tell the user WHY (esp. mic-permission denial, the usual cause).
            const err = e?.error as string | undefined;
            const msg =
                err === 'not-allowed' || err === 'service-not-allowed'
                    ? 'The browser blocked the microphone for this site. Click the icon at the left of the address bar → Microphone → Allow, then try again.'
                    : err === 'audio-capture'
                        ? "No microphone found, or it's busy in another app — check your sound settings, then try again."
                    : err === 'network'
                        ? "The browser's dictation needs the internet (it's Google's service) — check your connection, or switch Listening to Whisper in Settings → Assistant Director."
                    : err === 'no-speech'
                        ? 'Didn\u2019t catch any speech — try again.'
                        : `Voice input error${err ? ` (${err})` : ''}.`;
            // These are EXPECTED, handled conditions (user hasn't granted mic, or said
            // nothing) — surface them via the toast (the real signal), but use warn so the
            // Next.js dev overlay doesn't pop a big red "Console Error" box for a non-crash.
            console.warn('[AD] mic error', err);
            onError?.(msg);
        };
        ref.current = rec;
        try {
            rec.start();
            setRecording(true);
        } catch (e) {
            console.error('[AD] mic start failed', e);
            onError?.('Could not start the microphone.');
        }
    }, [recording, onText, onError]);
    return { recording, toggle };
}

/** Map a tool's menu `icon` name to a lucide icon (keeps the lib layer JSX-free). */
function CapIcon({ name }: { name?: string }) {
    const size = 15;
    switch (name) {
        case 'image': return <ImageIcon size={size} />;
        case 'film': return <Film size={size} />;
        case 'mic': return <Mic size={size} />;
        case 'music': return <Music size={size} />;
        case 'volume': return <Volume2 size={size} />;
        case 'wand': return <Wand2 size={size} />;
        case 'file': return <FileText size={size} />;
        case 'sparkles': return <Sparkles size={size} />;
        case 'pen': return <PenLine size={size} />;
        case 'eye': return <Eye size={size} />;
        case 'clapperboard': return <Clapperboard size={size} />;
        default: return <Sparkles size={size} />;
    }
}

export function AssistantDirectorOverlay() {
    const router = useRouter();
    const { turns, streaming, busy, pending, send, readDocument, runToolDirect, runToolApproved, approvePending, rejectPending, runCardAction, noteAddedToBin, noteFileProblem } = useAssistantDirector();
    // Where the live Bible cards sit: right after the AD's latest Story Bible step.
    // H-RUN-51: the Bible card block shows only under a reply that MADE Bible cards / pictures for the director's
    // latest message — never after a look (bibleStatus) and never re-pasted into later, unrelated replies.
    const cardsAt = (() => {
        for (let k = turns.length - 1; k >= 0; k--) {
            const t = turns[k];
            if (t.role === 'user' && !t.hidden && !t.step) return -1;
            if (/^(Add Story Bible cards|Make a Bible card's picture)/.test(t.step ?? '')) return k;
        }
        return -1;
    })();

    const overlayOpen = useADConversationStore((s) => s.overlayOpen);
    const showThinking = useADSettingsStore((s) => s.showThinking);
    const setShowThinking = useADSettingsStore((s) => s.setShowThinking);
    const adName = useADSettingsStore((s) => s.name);
    const adDocked = useADSettingsStore((s) => s.adDocked);
    const setAdDocked = useADSettingsStore((s) => s.setAdDocked);
    const adDockWidth = useADSettingsStore((s) => s.adDockWidth);
    const setAdDockWidth = useADSettingsStore((s) => s.setAdDockWidth);
    const overlayMode = useADConversationStore((s) => s.overlayMode);
    const cleanThinking = useADConversationStore((s) => s.cleanThinking);
    // Focus mode is ON by default and remembered: whenever the AD opens, dim the page behind it
    // unless the director switched focus off (the owner, 2026-10-15: "it gets really muddy").
    const focusMode = useADSettingsStore((s) => s.focusMode);
    const overlayIsOpen = useADConversationStore((s) => s.overlayOpen);
    useEffect(() => {
        if (overlayIsOpen) useADConversationStore.getState().setCleanThinking(focusMode);
    }, [overlayIsOpen, focusMode]);
    const closeOverlay = useADConversationStore((s) => s.closeOverlay);
    const setOverlayMode = useADConversationStore((s) => s.setOverlayMode);
    const setCleanThinking = useADConversationStore((s) => s.setCleanThinking);

    const [input, setInput] = useState('');
    // v1.18 "Ask the AD" on a storyboard card: the shot in focus + its prefilled draft
    const shotFocus = useADConversationStore((s) => s.shotFocus);
    const composerDraft = useADConversationStore((s) => s.composerDraft);
    useEffect(() => {
        if (composerDraft == null) return;
        const d = useADConversationStore.getState().takeComposerDraft();
        if (d) { setInput(d); setTimeout(() => composerInputRef.current?.focus(), 50); }
    }, [composerDraft]);
    const [sentTurns, setSentTurns] = useState<Set<number>>(new Set());
    /** Put the AD's ```picture``` text into that shot's description box (by id). The screenplay is untouched. */
    const sendToShot = useCallback(async (turnIdx: number, shotId: string, label: string, text: string) => {
        const store = useProjectStore.getState();
        const row = store.project?.shotRows.find((r) => r.id === shotId);
        if (!row) { appToast.error(`Shot ${label} is no longer in the storyboard`, 'It may have been deleted or re-derived.', 'assistant-director'); return; }
        try {
            // remember which script text this description was written against (the card's "Script changed" tab)
            const { shotScriptText } = await import('@/lib/shot-bible-context');
            const { useScreenplayStore } = await import('@/stores/screenplay-store');
            const descKeptFor = shotScriptText(row, useScreenplayStore.getState().document?.lines ?? []);
            store.updateShotRow(shotId, { subjectDescription: text, descKeptFor });
            setSentTurns((s) => new Set(s).add(turnIdx));
            appToast.success(`Sent to shot ${label}`, 'The card\'s In frame text is updated. The screenplay is unchanged.');
        } catch (err) {
            appToast.error(`Couldn't send to shot ${label}`, err instanceof Error ? err.message : String(err), 'assistant-director');
        }
    }, []);
    const [capMenuOpen, setCapMenuOpen] = useState(false); // the "+" tool drawer
    const [drawerHint, setDrawerHint] = useState('');       // name of the tool under the pointer
    // The Generate sheet: null = closed; otherwise holds the prompt to prefill.
    const [genSheetPrompt, setGenSheetPrompt] = useState<string | null>(null);
    const composerInputRef = useRef<HTMLTextAreaElement>(null);
    // Listening (Settings → Assistant Director): browser dictation (free, Chrome/Edge)
    // or Whisper (any browser, the user's OpenAI key). Both hooks are always mounted
    // (rules of hooks); the setting picks which one the mic button drives.
    const listening = useADSettingsStore((s) => s.listening);
    const micError = useCallback((msg: string) => useToastStore.getState().showToast(msg, 'error'), []);
    const micBaseRef = useRef<string | null>(null);
    const onDictate = useCallback((spoken: string) => setInput((cur) => {
        if (micBaseRef.current === null) micBaseRef.current = cur;
        return joinDictation(micBaseRef.current, spoken);
    }), []);
    const browserMic = useMic(onDictate, micError, () => { micBaseRef.current = null; });
    const appendWhisper = useCallback((t: string) => setInput((cur) => (cur.trim() ? `${cur.trim()} ${t}` : t)), []);
    const whisperMic = useWhisperMic(appendWhisper, micError);
    const { recording, toggle } = listening === 'whisper'
        ? { recording: whisperMic.recording || whisperMic.transcribing, toggle: () => void whisperMic.toggle() }
        : browserMic;
    const transcribing = listening === 'whisper' && whisperMic.transcribing && !whisperMic.recording;
    // Dictation clock — so the director SEES it's listening (the owner, 2026-10-15).
    const [dictSecs, setDictSecs] = useState(0);
    useEffect(() => {
        if (!recording || transcribing) { setDictSecs(0); return; }
        const t0 = Date.now();
        const id = window.setInterval(() => setDictSecs(Math.floor((Date.now() - t0) / 1000)), 500);
        return () => window.clearInterval(id);
    }, [recording, transcribing]);
    const hasBrain = useHasAnyBrain();
    // AD-P2: the account's plan + personality pick, for every personality switch door (header, Settings, the AD's tool).
    usePersonaAccountSync();
    const openSettings = usePipelineUIStore((s) => s.setShowSettings);

    // ── Draggable placement (medium only) via framer-motion NATIVE drag ──
    // Native drag moves the panel on the GPU (transform) with ZERO React re-renders
    // per pointer move — the old setPos-on-every-move re-rendered the whole overlay
    // each frame AND fought the `layout` animation, which is the "fighting me" lag.
    // We drag the panel BY ITS HEADER only (dragControls.start in the header handler).

    // ── Speaking (Settings → Assistant Director): read each NEW AD reply aloud, once ──
    // Starts from the current thread length so opening the AD never reads old history.
    const speaking = useADSettingsStore((s) => s.speaking);
    const voiceId = useADSettingsStore((s) => s.voiceId);
    const spokenUpTo = useRef(turns.length);
    useEffect(() => {
        const from = spokenUpTo.current;
        spokenUpTo.current = turns.length;
        if (speaking !== 'on' || turns.length <= from) return;
        const fresh = turns.slice(from).filter((t) => t.role === 'assistant' && !t.hidden && !t.step && t.content.trim());
        const last = fresh[fresh.length - 1];
        if (!last) return;
        speak(last.content, voiceId).catch((e) => {
            useToastStore.getState().showToast(e instanceof Error ? e.message : "Couldn't read that aloud.", 'error');
        });
    }, [turns, speaking, voiceId]);
    const rndRef = useRef<Rnd>(null);
    // Un-docking: the window stays mounted (no rebuild), but Rnd measured its anchor while it
    // was pinned to the right edge, so the floating spot came back ~870px off-screen. Re-anchor
    // and put it back on its saved spot before the frame paints.
    useLayoutEffect(() => {
        if (adDocked || !overlayOpen) return;
        const r = rndRef.current;
        if (!r) return;
        r.updateOffsetFromParent();
        const sp = savedSpot() ?? dropdownSpot();
        r.updateSize({ width: sp.width, height: sp.height });
        r.updatePosition({ x: sp.x, y: sp.y });
    }, [adDocked, overlayOpen]);


    // Typing + Enter while the AD is still working used to do nothing (the box was locked and
    // send() drops input while busy) — the message just sat there. Now it is HELD and sent the
    // moment the AD is free (the owner, 2026-10-23). Several held messages join into one.
    const [queued, setQueued] = useState<string | null>(null);
    // AD-F7: a script pasted while the AD is working waits here (with the words typed with it) and goes
    // down the paste door the moment the AD is free — never dropped, never squashed into the box.
    const [queuedPastes, setQueuedPastes] = useState<{ text: string; said: string }[]>([]);
    const submit = useCallback(() => {
        const t = input.trim();
        if (!t) return;
        setInput('');
        if (overlayMode !== 'converse') setOverlayMode('converse');
        if (busy) { setQueued((q) => (q ? `${q}\n${t}` : t)); return; }
        void send(t);
    }, [input, send, busy, overlayMode, setOverlayMode]);
    useEffect(() => {
        if (busy || !queued || queuedPastes.length) return; // a held paste goes first (it came first)
        const q = queued;
        setQueued(null);
        void send(q);
    }, [busy, queued, queuedPastes.length, send]);

    // ── Drop / attach a document → import it into the pipeline ──
    // Reads the file to text (PDF via extractPdfPlainText; txt/md read directly),
    // classifies it, and runs the matching ingest lever through the ask-first gate.
    const fileInputRef = useRef<HTMLInputElement>(null);
    // A document's text → the right lander. Shared by a dropped file AND (AD-W1) a script or notes pasted
    // on the welcome, so both take the SAME road. Beat sheets and look books keep their exact, no-AI
    // landers. Everything else (scripts, treatments, prose) goes to the AD to READ FIRST and talk about
    // it — no blind approval card (the owner, 2026-10-14).
    const routeDocumentText = useCallback(async (name: string, text: string, pages?: number, file?: File, said?: string) => {
        // AD-F7: words typed with a pasted document are the director's message about it → the AD reads the
        // document AND gets the message (it decides; a beat sheet / look book lander would run without it).
        if (said?.trim()) { await readDocument(name, text, pages, file, said); return; }
        const { classifyDocumentShape } = await import('@/lib/ai-chat/shape-classifier');
        const shape = classifyDocumentShape(text);
        const announce = `📄 ${name}`;
        if (shape.shape === 'beatsheet') {
            await runToolDirect('ingestBeatsheet', { text }, announce);
        } else if (shape.shape === 'visual-bible') {
            await runToolDirect('ingestVisualBible', { text }, announce);
        } else {
            await readDocument(name, text, pages, file);
        }
    }, [runToolDirect, readDocument]);
    /** AD-F7: a pasted script or notes, on any screen → the paste door (the welcome's own road). */
    const pasteDocument = useCallback((text: string, said: string) => {
        if (overlayMode !== 'converse') setOverlayMode('converse');
        if (busy) {
            // A message already held for "when I'm done" belongs with this paste (it was typed before it).
            const words = [queued, said].filter((w) => w && w.trim()).join('\n');
            setQueued(null);
            setQueuedPastes((p) => [...p, { text, said: words }]);
            return;
        }
        void routeDocumentText('Pasted text', text, undefined, undefined, said).catch((err) => appToast.error(
            "Couldn't read what you pasted", err instanceof Error ? err.message : String(err), 'assistant-director'));
    }, [overlayMode, setOverlayMode, busy, queued, routeDocumentText]);
    useEffect(() => {
        if (busy || !queuedPastes.length) return;
        const [first, ...rest] = queuedPastes;
        setQueuedPastes(rest);
        pasteDocument(first.text, first.said);
    }, [busy, queuedPastes, pasteDocument]);
    const handleFile = useCallback(async (file: File | undefined | null) => {
        if (!file) return;
        if (overlayMode !== 'converse') setOverlayMode('converse');
        // AD-T5: the KIND comes from the file's first bytes + MIME (ad-file-door → sniffFileKind), never
        // from reading it as text. Pictures/clips/sounds go to the Bin through the Bin button's own
        // importFileToBin; documents keep the reader road below; anything else is a loud "can't read".
        try {
            await takeFileDoor(file, {
                addedToBin: noteAddedToBin,
                problem: (f, line) => noteFileProblem(f.name, line),
                // An edit (Premiere/Resolve/FCP XML) → the editor's own Import Timeline (AD/MCP step 2).
                importTimeline: async (f) => {
                    const xml = f.name.toLowerCase().endsWith('.aaf') ? '' : await f.text();
                    await runToolDirect('importTimeline', { xml, fileName: f.name }, `🎞 ${f.name}`);
                },
                readDocument: async (f, kind) => {
                    let text: string | null = null;
                    let pages: number | undefined;
                    if (kind === 'pdf') {
                        const { extractPdfPlainTextWithPages } = await import('@/lib/ai-chat/ingest');
                        const got = await extractPdfPlainTextWithPages(f);
                        text = got?.text ?? null;
                        pages = got?.pages;
                    } else {
                        text = await f.text();
                    }
                    if (!text || text.trim().length < 20) {
                        await runToolDirect('classifyDocument', { text: text || '', fileName: f.name },
                            `📄 Dropped “${f.name}” — but I couldn't read enough text from it.`);
                        return;
                    }
                    await routeDocumentText(f.name, text, pages, f);
                },
            });
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Unknown error';
            await runToolDirect('classifyDocument', { text: '', fileName: file.name, why: msg }, `📄 Couldn't read “${file.name}”`);
        }
    }, [overlayMode, setOverlayMode, runToolDirect, routeDocumentText, noteAddedToBin, noteFileProblem]);
    /** Several files (a drop, a paste): one at a time, in order. */
    const handleFiles = useCallback(async (files: FileList | File[] | null | undefined) => {
        for (const f of Array.from(files ?? [])) await handleFile(f);
    }, [handleFile]);

    // ── The "+" capabilities menu — makes every AD power DISCOVERABLE ──
    // Built AUTOMATICALLY from the tool registry (getADMenuGroups), so it can
    // never drift: any capability with a `menu` block appears here on its own.
    // Tapping an item primes the input with a starter (or opens the file picker).
    const primeInput = useCallback((starter: string) => {
        if (overlayMode !== 'converse') setOverlayMode('converse');
        setInput(starter);
        setCapMenuOpen(false);
        setTimeout(() => composerInputRef.current?.focus(), 0);
    }, [overlayMode, setOverlayMode]);

    const onPickCapability = useCallback((entry: DrawerEntry) => {
        // Make box (owner 2026-11-12): a Make mode turns the SAME box into the Make box — nothing spent, no AI call.
        if (entry.action === 'make' && entry.mode) {
            setCapMenuOpen(false);
            useMakeBox.getState().setMode(entry.mode);
            return;
        }
        if (entry.action === 'file') {
            setCapMenuOpen(false);
            fileInputRef.current?.click();
            return;
        }
        primeInput(entry.starter || '');
    }, [primeInput]);

    // ONE "+" drawer: the Make modes first (lib/make-box), then the auto-built AD tool groups.
    const capGroups = useMemo(() => drawerGroups(getADMenuGroups()), []);

    // ── AD-W1: the welcome entrance (empty project) ──
    // Shows on an empty project in the doors posture, only with a key (the key message wins). It opens
    // LARGE and floating (the docked side panel is too small for it); the director's dock setting is
    // not changed — the window goes back to it as soon as the welcome is left.
    // a project still being read is not "empty" (owner 2026-11-29): no welcome over a project that is loading
    const projectLoading = useProjectStillLoading();
    const projectEmpty = useProjectStore((s) => isProjectEmptyForWelcome(s.project)) && !projectLoading;
    // AD-F5: never over a chat — what the director must read or answer, a card waiting for the OK, or work under
    // way show the chat instead. AD-F13: the AD's own "made / opened it" reply does not; it shows IN the welcome.
    const hasChat = chatBlocksWelcome(turns, { pending: !!pending, busy, streaming: !!streaming });
    const welcome = adWelcomeShows({ hasBrain, overlayMode, projectEmpty, hasChat });
    const welcomeLine = welcome ? welcomeReplyLine(turns) : null;
    const reducedMotion = useReducedMotion();
    const welcomeFadeS = welcomeFadeSeconds(reducedMotion);
    const dockedView = adDocked && !welcome;
    useLayoutEffect(() => {
        if (!welcome || !overlayOpen) return;
        const r = rndRef.current;
        if (!r) return;
        r.updateOffsetFromParent();
        const sp = welcomeSpot(window.innerWidth, window.innerHeight);
        r.updateSize({ width: sp.width, height: sp.height });
        r.updatePosition({ x: sp.x, y: sp.y });
    }, [welcome, overlayOpen]);
    // Start writing / Start generating: the header tabs' OWN navigation (goToStage), AD to the side.
    const doorWrite = useCallback(() => startWriting(router), [router]);
    const doorGenerate = useCallback(() => startGenerating(router), [router]);

    // Reset size when the overlay closes.
    const handleClose = useCallback(() => {
        // When closing while docked, clear the CSS variable to give the space back
        closeOverlay();
    }, [closeOverlay]);

    // The dock's room follows the drawer's REAL state (open + docked), whichever door opened or
    // closed it — the top-bar AD icon, Ctrl+J, or the panel's own close. It used to be set only
    // on mount/close-button, so the icon left a black gap on close and an overlay on reopen.
    useEffect(() => {
        document.documentElement.style.setProperty('--ad-dock-w', overlayOpen && dockedView ? `${adDockWidth}px` : '0px');
        // The dock starts exactly under the top bar (measured, not guessed — no gap).
        const bar = document.querySelector('.app-header-bar');
        if (bar) document.documentElement.style.setProperty('--app-header-h', `${Math.round(bar.getBoundingClientRect().bottom)}px`);
    }, [overlayOpen, dockedView, adDockWidth]);
    // The Bin never covers the AD's text (ad-drawer-2): floating → the Bin moves / narrows beside the window (docked =
    // --ad-dock-w above). Re-placed when the Bin opens, the window moves / resizes, or the screen changes size.
    const showBin = usePipelineUIStore((s) => s.showBin);
    const placeBin = useCallback(() => {
        placeBinBesideAD(overlayOpen && !dockedView ? rndRef.current?.getSelfElement() ?? null : null);
    }, [overlayOpen, dockedView]);
    useEffect(() => {
        placeBin();
        window.addEventListener('resize', placeBin);
        return () => window.removeEventListener('resize', placeBin);
    }, [placeBin, showBin]);

    return (
        <>
        {/* AD-FIX L1 (owner 2026-11-17): the AD brain daily alarm rings the Bell once per crossing — no bar in the panel. */}
        <BrainAlarmBell />
        <AnimatePresence>
            {overlayOpen && (
                <>
                    {cleanThinking && (
                        <motion.div
                            key="ad-blur"
                            style={S.blur}
                            // A click outside lifts the dim for now; the saved Focus preference stays as it is.
                            onClick={() => setCleanThinking(false)}
                            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        />
                    )}
                    {/* ONE window for docked AND floating (the owner, 2026-10-26: "two seconds before
                        it reacts"). Docked used to be a different element, so every dock/float click threw
                        the whole AD away and rebuilt the conversation (0.7-0.9 s per click with ~500
                        messages). Now the same window stays mounted: docked only turns off drag/resize and
                        the CSS `.ad-panel.ad-docked` pins it to the right edge. */}
                        <Rnd
                            ref={rndRef}
                            className={dockedView ? 'ad-panel ad-docked' : 'ad-panel'}
                            role="dialog"
                            aria-label="Assistant Director"
                            style={{
                                position: 'fixed',
                                zIndex: 'var(--z-ad-window)', // globals.css z-scale; dialogs (--z-modal) sit above
                                // Rnd forces display:inline-block, which breaks the flex column:
                                // the transcript then grows past the window and pushes the composer
                                // off-screen. Keep it a flex column so only the transcript scrolls.
                                display: 'flex',
                                flexDirection: 'column',
                                // Docked width (read by `.ad-panel.ad-docked` in ad-window.css).
                                ['--ad-dock-px' as string]: `${adDockWidth}px`,
                            }}
                            bounds="window"
                            lockAspectRatio={false}
                            disableDragging={dockedView}
                            enableResizing={dockedView ? false : {
                                top: false, left: false, right: true, bottom: true,
                                topRight: false, bottomLeft: false, topLeft: false, bottomRight: true,
                            }}
                            onDragStop={(_e, d) => { if (!dockedView) { saveSpot({ x: d.x, y: d.y }); placeBin(); } }}
                            onResizeStop={(_e, _dir, ref, _delta, position) => {
                                if (dockedView) return;
                                saveSpot({ width: ref.offsetWidth, height: ref.offsetHeight, x: position.x, y: position.y });
                                placeBin();
                            }}
                            default={savedSpot() ?? dropdownSpot()}
                        >
                            {/* AD-T5: a file dropped anywhere on the AD window takes the same road as "+". */}
                            <div
                                style={{ display: 'contents' }}
                                onDragOver={(e) => {
                                    if (!e.dataTransfer.types.includes('Files')) return;
                                    e.preventDefault();
                                    e.dataTransfer.dropEffect = 'copy';
                                }}
                                onDrop={(e) => {
                                    const files = Array.from(e.dataTransfer.files ?? []);
                                    if (!files.length) return;
                                    e.preventDefault();
                                    e.stopPropagation();
                                    void handleFiles(files);
                                }}
                            >
                            <ADPanelBody
                                adName={adName}
                                adDocked={dockedView}
                                adDockWidth={adDockWidth}
                                cleanThinking={cleanThinking}
                                showThinking={showThinking}
                                hasBrain={hasBrain}
                                overlayMode={overlayMode}
                                turns={turns}
                                streaming={streaming}
                                busy={busy}
                                queued={queued ?? (queuedPastes.length ? '📄 Pasted text' : null)}
                                pending={pending}
                                shotFocus={shotFocus}
                                cardsAt={cardsAt}
                                sentTurns={sentTurns}
                                genSheetPrompt={genSheetPrompt}
                                setGenSheetPrompt={setGenSheetPrompt}
                                capMenuOpen={capMenuOpen}
                                setCapMenuOpen={setCapMenuOpen}
                                drawerHint={drawerHint}
                                setDrawerHint={setDrawerHint}
                                recording={recording}
                                transcribing={transcribing}
                                dictSecs={dictSecs}
                                input={input}
                                setInput={setInput}
                                submit={submit}
                                toggle={toggle}
                                fileInputRef={fileInputRef}
                                composerInputRef={composerInputRef}
                                handleFile={handleFile}
                                capGroups={capGroups}
                                onPickCapability={onPickCapability}
                                approvePending={approvePending}
                                rejectPending={rejectPending}
                                runToolApproved={runToolApproved}
                                runCardAction={runCardAction}
                                sendToShot={sendToShot}
                                openSettings={openSettings}
                                setCleanThinking={setCleanThinking}
                                setShowThinking={setShowThinking}
                                setAdDocked={setAdDocked}
                                setAdDockWidth={setAdDockWidth}
                                closeOverlay={handleClose}
                                setOverlayMode={setOverlayMode}
                                welcome={welcome}
                                welcomeFadeS={welcomeFadeS}
                                welcomeLine={welcomeLine}
                                doorWrite={doorWrite}
                                doorGenerate={doorGenerate}
                                pasteDocument={pasteDocument}
                            />
                            </div>
                        </Rnd>
                    {dockedView && (
                        // Resize handle for docked mode: drag the left edge to resize width
                        <div
                            className="ad-dock-resizer"
                            style={{
                                position: 'fixed',
                                top: 'var(--app-header-h, 38px)',
                                left: `calc(100vw - ${adDockWidth}px)`,
                                width: 8,
                                bottom: 0,
                                cursor: 'col-resize',
                                zIndex: 360,
                            }}
                            onMouseDown={(e) => {
                                e.preventDefault();
                                const startX = e.clientX;
                                const startWidth = adDockWidth;
                                const handleMouseMove = (moveEvent: MouseEvent) => {
                                    const delta = startX - moveEvent.clientX;
                                    const newWidth = Math.min(Math.max(320, startWidth + delta), window.innerWidth * 0.5);
                                    setAdDockWidth(newWidth);
                                    document.documentElement.style.setProperty('--ad-dock-w', `${newWidth}px`);
                                };
                                const handleMouseUp = () => {
                                    document.removeEventListener('mousemove', handleMouseMove);
                                    document.removeEventListener('mouseup', handleMouseUp);
                                    // Fire resize so timelines/canvases re-measure
                                    window.dispatchEvent(new Event('resize'));
                                };
                                document.addEventListener('mousemove', handleMouseMove);
                                document.addEventListener('mouseup', handleMouseUp);
                            }}
                        />
                    )}
                </>
            )}
        </AnimatePresence>
        </>
    );
}

/* ── Inline styles: SOLID surface + a clean AD orange ──
   Research (AI-chat UI best practice): serious assistants use SOLID, high-contrast
   surfaces — frosted glass over moving app content reads "cheap" AND re-composites
   every frame (the lag). So the AD is now an opaque panel, no backdrop-filter. */
const GRAY_STRONG = 'color-mix(in srgb, var(--foreground) 18%, transparent)';
// A clean, vivid orange for the AD (NOT var(--accent-orange), which is a burnt/brown
// #d96a2b). Scoped to the AD so it can't drift the app's other orange usages.
/** The main button on an approval card says what it does, in crew words. */
/** The AD's deletes (ad-delete-tools) get a RED "Delete" — the director sees at a glance it takes something away. */
const isDeleteTool = (tool: string) => /^delete[A-Z]/.test(tool);
function approveLabel(tool: string): string {
    if (isDeleteTool(tool)) return 'Delete';
    if (tool === 'importScreenplay') return 'Bring it in';
    if (tool === 'runFilmCheck') return 'Run Film Check';
    if (tool === 'renameProject') return 'Rename it';
    if (tool === 'markCoverageRuleOnPurpose') return 'Mark';
    if (tool === 'storyboardQuickPiece') return 'Lay it out';
    if (tool === 'ingestDocument') return 'Build it';
    if (tool === 'generateVideo') return 'Make the shot';
    if (/^generate(Voice|Sfx|Music)$/.test(tool)) return 'Make it';
    return 'Go ahead';
}

/** The size + place the director left the AD at (one size, remembered). */
const SPOT_KEY = 'storytown-ad-window';
type Spot = { x: number; y: number; width: number; height: number };
function savedSpot(): Spot | null {
    try {
        const v = JSON.parse(localStorage.getItem(SPOT_KEY) || 'null') as Spot | null;
        if (!v || typeof v.width !== 'number') return null;
        // Keep it on screen if the window got smaller since.
        const width = Math.min(v.width, window.innerWidth - 16);
        const height = Math.min(v.height, window.innerHeight - 16);
        const x = Math.max(8, Math.min(v.x, window.innerWidth - width - 8));
        const y = Math.max(8, Math.min(v.y, window.innerHeight - height - 8));
        return { x, y, width, height };
    } catch { return null; }
}
function saveSpot(p: Partial<Spot>) {
    try {
        const cur = savedSpot() ?? dropdownSpot();
        localStorage.setItem(SPOT_KEY, JSON.stringify({ ...cur, ...p }));
    } catch { /* storage full — the AD still works, it just won't remember */ }
}

/** Where the panel opens the first time: right under the AD icon in the top bar. */
function dropdownSpot(): { x: number; y: number; width: number; height: number } {
    const W = 460;
    const H = Math.min(640, Math.max(360, window.innerHeight - 90));
    const btn = typeof document !== 'undefined' ? document.getElementById('ad-header-btn') : null;
    const r = btn?.getBoundingClientRect();
    const right = r ? r.right + 8 : window.innerWidth - 12;
    const x = Math.max(8, Math.min(Math.round(right - W), window.innerWidth - W - 8));
    const y = r ? Math.round(r.bottom + 8) : 52;
    return { x, y, width: W, height: H };
}

const AD_ORANGE = '#f97316';
const S: Record<string, React.CSSProperties> = {
    blur: {
        position: 'fixed', inset: 0, zIndex: 300,
        backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)',
        background: 'color-mix(in srgb, var(--background) 45%, transparent)',
    },
    header: {
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '8px 8px 8px 12px', borderBottom: '1px solid var(--border)', touchAction: 'none',
        // The whole bar is a drag handle: never select text, show a grab cursor, and
        // give it a subtly raised tint so it reads as "grab here" vs the chat body.
        userSelect: 'none', WebkitUserSelect: 'none', MozUserSelect: 'none',
        background: 'color-mix(in srgb, var(--foreground) 5%, transparent)',
    } as React.CSSProperties,
    title: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, opacity: 0.9, pointerEvents: 'none' } as React.CSSProperties,
    iconBtn: {
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 28, height: 28,
        borderRadius: 4, border: 'none', background: 'transparent', color: 'var(--foreground)', cursor: 'pointer', flexShrink: 0,
    },
    iconOn: { background: GRAY_STRONG },
    micOn: { background: GRAY_STRONG, color: 'var(--foreground)' },
    transcript: { flex: 1, minHeight: 120, padding: 12, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 },
    transcriptLarge: { flex: 1, minHeight: 0, padding: '18px 22px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 },
    empty: { fontSize: 13, opacity: 0.6, padding: '8px 4px', fontStyle: 'italic' },
    rowUser: { display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 3, maxWidth: '100%' },
    rowAI: { display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 3, maxWidth: '100%' },
    msgLabel: { fontSize: 10.5, fontWeight: 600, opacity: 0.5, letterSpacing: 0.2, padding: '0 4px' },
    // Flat, full-width messages (Claude/ChatGPT pattern) — no SMS bubbles. User turns
    // get a subtle shaded block to separate them; the assistant is plain full-width text.
    userMsg: { width: '100%', boxSizing: 'border-box', padding: '10px 14px', borderRadius: 10, background: `color-mix(in srgb, ${AD_ORANGE} 10%, var(--background))`, borderLeft: `2px solid ${AD_ORANGE}`, color: 'var(--foreground)', fontSize: 13.5, lineHeight: 1.55, wordBreak: 'break-word' },
    aiMsg: { width: '100%', boxSizing: 'border-box', padding: '10px 14px', borderRadius: 10, background: 'transparent', color: 'var(--foreground)', fontSize: 13.5, lineHeight: 1.6, whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
    thinking: { display: 'inline-flex', alignItems: 'center', gap: 4, padding: '11px 14px' },
    dot: { width: 6, height: 6, borderRadius: '50%', background: AD_ORANGE, opacity: 0.85, display: 'inline-block', animation: 'adPulse 1s ease-in-out infinite' },
    focusStrip: { display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px', fontSize: 12, color: 'var(--foreground)', background: 'rgba(249,115,22,0.08)', borderBottom: '1px solid rgba(255,255,255,0.08)' },
    focusDot: { width: 7, height: 7, borderRadius: '50%', background: '#f97316', flex: '0 0 auto' },
    focusX: { marginLeft: 'auto', background: 'none', border: 'none', color: 'inherit', opacity: 0.6, cursor: 'pointer', fontSize: 12 },
    sendRow: { marginTop: 8, display: 'flex' },
    pictureBox: { margin: '10px 0 2px', padding: '8px 10px', borderLeft: '2px solid #f97316', background: 'rgba(255,255,255,0.04)', borderRadius: 4, whiteSpace: 'pre-wrap' },
    pictureLabel: { fontSize: 10, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#f97316', marginBottom: 4, fontWeight: 600 },
    sendBtn: { height: 28, padding: '0 12px', borderRadius: 4, border: '1px solid #ea580c', background: '#c2410c', color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer' },
    sendBtnDone: { height: 28, padding: '0 12px', borderRadius: 4, border: '1px solid rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.04)', color: 'var(--foreground)', fontSize: 12, fontWeight: 600, opacity: 0.7 },
    actionChip: { marginTop: 6, padding: '3px 7px', borderRadius: 6, fontSize: 11, background: GRAY_STRONG, color: 'var(--foreground)' },
    genBtn: { alignSelf: 'flex-start', marginTop: 6, display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 12px', borderRadius: 8, border: 'none', background: AD_ORANGE, color: '#fff', cursor: 'pointer', fontSize: 12, fontWeight: 600 },
    actionChipErr: { background: 'color-mix(in srgb, #e5484d 22%, transparent)' },
    imageWrap: { marginTop: 8, borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)' },
    image: { display: 'block', width: '100%', height: 'auto', maxHeight: 360, objectFit: 'contain', background: 'color-mix(in srgb, var(--foreground) 4%, transparent)' },
    audio: { display: 'block', width: '100%', marginTop: 8 },
    approve: { alignSelf: 'stretch', padding: 10, borderRadius: 10, border: '1px dashed var(--border)', fontSize: 13 },
    approveYes: { display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 7, border: 'none', background: GRAY_STRONG, color: 'var(--foreground)', cursor: 'pointer', fontSize: 12 },
    approveNo: { display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 7, border: '1px solid var(--border)', background: 'transparent', color: 'var(--foreground)', cursor: 'pointer', fontSize: 12 },
    composer: { display: 'flex', flexDirection: 'column', gap: 8, padding: 12, borderTop: '1px solid var(--border)' },
    // The composer row IS the chat box — a contained, rounded, bordered field so
    // the user sees a real input to type into (not text floating on air).
    composerRow: {
        display: 'flex', alignItems: 'center', gap: 4,
        padding: '4px 6px', borderRadius: 4,
        border: '1px solid var(--border)',
        background: 'color-mix(in srgb, var(--foreground) 6%, transparent)',
    },
    // "+" capabilities menu (discoverability): grouped list popping up from the composer.
    // Look comes from the shared .st-menu classes (styles/st-menu.css); this is POSITION only.
    capMenuPos: {
        position: 'absolute', bottom: 'calc(100% + 6px)', left: 0, zIndex: 370, minWidth: 230, maxHeight: 340,
    },
    input: { flex: 1, border: 'none', borderRadius: 8, padding: '8px 8px', outline: 'none', background: 'transparent', color: 'var(--foreground)', fontSize: 13 },
    // Must stand out (the owner, 2026-10-15): without a key nothing works, so it's the one thing
    // that wears the AD's gold — outline + soft glow — with the panel's one primary (blue) button.
    keyNudge: {
        display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'space-between',
        margin: '10px 12px 0', padding: '11px 12px', borderRadius: 6,
        border: '1px solid color-mix(in srgb, var(--st-gold) 70%, transparent)',
        background: 'color-mix(in srgb, var(--st-gold) 10%, #12161f)',
        boxShadow: '0 0 18px color-mix(in srgb, var(--st-gold) 18%, transparent)',
        color: '#e8ecf4', fontSize: 13, lineHeight: 1.45,
    },
    keyNudgeBtn: {
        flexShrink: 0, padding: '7px 14px', borderRadius: 4, border: 'none',
        background: 'linear-gradient(180deg, #7d97ff, #5b7cfa)', color: '#fff',
        cursor: 'pointer', fontSize: 13, fontWeight: 600,
    },
};

/** STOP (honesty list #11): halts the work loop in code; the loop then says what was already done. */
function ADStopButton() {
    return (
        <div style={{ display: 'flex', justifyContent: 'flex-start', padding: '2px 0 6px' }}>
            <button type="button" aria-label="Stop the AD" title="Stop — halts the AD after the step it is on"
                onClick={() => { requestADStop(); }}
                style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--muted-foreground, #999)', font: 'inherit', fontSize: 12, textDecoration: 'underline' }}>
                Stop
            </button>
        </div>
    );
}
