'use client';

/* ═══════════════════════════════════════════════════════════════
   AD Conversation Store — the ONE shared thread
   ───────────────────────────────────────────────────────────────
   The Assistant Director has one brain and one memory, shown through
   two viewports: the persistent top-bar face and the arrangeable
   overlay. Both mount `useAssistantDirector`, which reads and writes
   THIS store — so whatever you say in the bar is the same conversation
   you see when you open the overlay, and vice-versa. Never a split
   thread (that duplication was the whole bug we set out to kill).

   This store owns:
     • the transcript (turns), live streaming text, busy + pending gate
     • overlay open/placement state (the "sit down together" viewport)
     • the "clean thinking" distraction-free blur flag
   The network/tool loop itself lives in use-assistant-director.ts.
   ═══════════════════════════════════════════════════════════════ */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { ADToolCall } from '@/lib/assistant-director/ad-types';

export interface ADTurn {
    role: 'user' | 'assistant';
    content: string;
    /** A note FROM THE STUDIO to the model (a step's result, a dropped document).
     *  Sent to the model as a user message, never shown as a chat bubble. */
    hidden?: boolean;
    /** A short "working" line shown while the AD works ("Read the script · 3 pages"). */
    step?: string;
    /** Optional detail behind a step line (click to open) — what was read / built. */
    stepDetail?: string;
    /** AD-P2: this step line is written by the APP for the director ("Walt is on the picture. Briefed …")
     *  and is shown even with work steps hidden. Like every step, it is never sent to the model. */
    appLine?: boolean;
    /** On an appLine: the step changed something the director did not ask for → the line carries ONE Undo
     *  (the app-wide Ctrl+Z door). Set from the tool result (`ADToolResult.unasked`), never the AI's words. */
    undoOffer?: boolean;
    /** AD-M2a: on a work step — a notebook save / director-sheet proposal the APP shows under the reply
     *  ("Saved to … · Undo", "Add to your director sheet? · Yes · No"). Built from the tool result, never the AI's words. */
    notebookMemo?: import('@/lib/assistant-director/ad-types').ADNotebookMemo;
    /** On a work step: the canvas card id(s) THIS step's tool made (addToolCard, addCanvasCard…) — read from the tool result,
     *  never the AI's words. "The card I just made" resolves to these (ad-target-check directorTalk `madeHere`). */
    madeCards?: string[];
    /** ad-card-target-3: on the hidden note a choice-card pick leaves — the id the director picked. Grounded like
     *  `madeCards` for every later call in this job (the brain's repeat of the same step never asks again). */
    picked?: string[];
    /** Set when this assistant turn resulted in (or proposed) an action. */
    action?: { message: string; ok: boolean };
    /** Set when the action produced an image to show inline in the thread.
     *  `url` is a DISPLAY object URL; `mediaKey` is the durable value. */
    image?: { url: string; mediaKey: string; prompt: string };
    /** Set when the action produced a video clip to show inline.
     *  `url` is a DISPLAY object URL; `mediaKey` is the durable value. */
    video?: { url: string; mediaKey: string; prompt: string };
    /** Set when the action produced audio (voice/SFX) to play inline.
     *  `url` is a DISPLAY object URL; `mediaKey` is the durable value. */
    audio?: { url: string; mediaKey: string; prompt: string };
    /** v1.18 the storyboard shot this turn was about ("Ask the AD" on a card) — the reply's
     *  ```picture``` block can be sent back to THIS shot (by id). */
    shot?: { id: string; label: string };
    /** Research record: the id of the recorded AD reply this turn shows (links a verdict to it). */
    recId?: string;
    /** The director's verdict on this reply (Good / Not right + why), once given. */
    verdict?: { value: 'good' | 'wrong'; why?: string };
    /** AD-M1: this entry's place in the project's chat (0, 1, 2…), set by addTurn. The cloud keys on it. */
    seq?: number;
    /** AD-M1: only on entries loaded by "Show earlier messages": when "Clear conversation" archived it. */
    archivedAt?: string;
}

/** AD-M1: how many chat entries the panel loads from the cloud at a time (and the browser keeps). */
export const AD_CHAT_WINDOW = 50;

/** AD-M1: the app-written summary of the older part of a project's chat (ad_chat_summaries). */
export interface ADChatSummary {
    text: string;
    /** The last chat entry (seq) the summary covers. */
    coversThroughSeq: number;
    words: number;
}

/**
 * AD-M1: where every new turn / Clear / project open goes besides the store — the cloud saver
 * (ad-chat-cloud.ts) installs itself here. A hook, so this store never imports the cloud and keeps working
 * signed out, in tests and headless (no sink = today's browser-only behaviour).
 */
export interface ADChatSink {
    /** A turn was added to a project's chat (already numbered). */
    saveTurn: (projectId: string, turn: ADTurn) => void;
    /** "Clear conversation": archive every entry up to and including this number. */
    archive: (projectId: string, throughSeq: number) => void;
    /** The live thread switched to this project. */
    openProject: (projectId: string) => void;
    /** AD-M2b: an already-numbered turn changed (only a proposal's answer ever does). */
    updateTurn?: (projectId: string, turn: ADTurn) => void;
}
let chatSink: ADChatSink | null = null;
export function setADChatSink(sink: ADChatSink | null): void { chatSink = sink; }

/** v1.18 the shot the AD is working on right now (set by "Ask the AD" on a storyboard card). */
export interface ADShotFocus {
    shotId: string;
    /** "1B" */
    label: string;
}

export interface ADPendingApproval {
    call: ADToolCall;
    prompt: string;
    /**
     * When a project cap was evaluated, the plain money line for the approval card
     * (e.g. 'Within your $X project budget — $Y left' or the over-cap wording).
     * Absent when no cap is set — the card then shows just the prompt, as before.
     */
    budget?: string;
    /** ad-approval-loop: the card only confirms a target the brain picked — its yes re-runs through every gate. */
    confirmsTarget?: true;
    /** AD-FIX H3 (KR4-9): the project whose chat asks — stamped by setPending; another project's chat never shows it. */
    projectId?: string;
    /** MCP-HONESTY (2026-11-20): the card was put up by the owner's dev bridge (ad-mcp-live-bridge-hook). The click on
     *  THIS same card reports here (yes/no) and the bridge runs the tool itself, once — the chat's loop never runs.
     *  rehearsal2 G10: the picture card's Generate review box is the SAME job — its Generate = decide(true, _, the box's
     *  args), so the bridge runs those and returns what was made (engine, cost). */
    decide?: (yes: boolean, choice?: string, args?: Record<string, unknown>) => void;
    /** connector-director-cards (owner 2026-11-27): a choice ONLY the director makes (Start from) — one button per
     *  choice + Not now; the click calls `decide(true, value)`. Absent = the plain Go ahead / Not now card. */
    choices?: ReadonlyArray<{ label: string; value: string }>;
    /** ad-approval-loop-2: on a target choice card — the param (and list word) the picked candidate id replaces. */
    choiceFor?: { param: string; word: string };
}

/** Which posture the overlay opens in (context-aware, decided at open time). */
export type ADOverlayMode = 'doors' | 'converse';

/** What the welcome looks at in a project (the project store's project fits it). */
export type WelcomeProject = { id?: string; concepts?: unknown[]; scenes?: unknown[] };

/** "Empty" for the welcome: no concepts and no scenes (the same test the auto-open uses). ONE copy:
 *  ad-welcome.ts re-exports it, lib/project-open and the provider go through welcomeEmptyProject. */
export function isProjectEmptyForWelcome(project: WelcomeProject | null | undefined): boolean {
    return (project?.concepts?.length ?? 0) === 0 && (project?.scenes?.length ?? 0) === 0;
}

/** AD-F5: a chat with something said in it (the director's or the AD's words; hidden notes and step lines
 *  don't count). The welcome never covers such a chat (★3: after a reload the doors hid 14 messages). */
export function chatHasMessages(turns: readonly ADTurn[] | null | undefined): boolean {
    return !!turns?.some((t) => !t.hidden && !t.step && !!t.content?.trim());
}

/** How the hidden note that hands the AD a dropped / pasted document starts (ad-loop `documentNote`; a test
 *  pins the two together). A carried document is a chat in progress. */
export const DOCUMENT_NOTE_LEAD = '[studio] The director dropped a document';

/** What is happening right now besides the saved turns (the overlay reads these from the store). */
export interface WelcomeLive { pending?: boolean; busy?: boolean; streaming?: boolean }

/**
 * AD-F13 · the ONE rule for "this chat keeps the welcome off" (the overlay and welcomeEmptyProject use it).
 * Only what the director must read or answer counts: his own words in this project (a carried request or a
 * "📄" line included), a carried document's note, a waiting OK card, the AD at work, a picture / clip / sound,
 * an unanswered director-sheet question, or a failed action. The AD's plain reply that reports making or
 * opening this project does NOT count (★3: "Made and opened Star3 Empty." kept the doors off for good): it is
 * shown INSIDE the welcome instead (`welcomeReplyLine`), never hidden behind it.
 */
export function chatBlocksWelcome(turns: readonly ADTurn[] | null | undefined, live?: WelcomeLive): boolean {
    if (live?.pending || live?.busy || live?.streaming) return true;
    return !!turns?.some((t) => {
        if (t.role === 'user') {
            if (t.hidden) return t.content.startsWith(DOCUMENT_NOTE_LEAD);
            return !t.step && !!t.content?.trim();
        }
        if (t.image || t.video || t.audio) return true;
        if (t.action && !t.action.ok) return true;
        return t.notebookMemo?.kind === 'propose' && !t.notebookMemo.answer;
    });
}

/** AD-F13: the AD's last reply (its words, or the action line it carries) as ONE plain line for the welcome —
 *  markdown stars dropped, line breaks folded. Null when the AD has said nothing in this chat. */
export function welcomeReplyLine(turns: readonly ADTurn[] | null | undefined): string | null {
    for (let i = (turns?.length ?? 0) - 1; i >= 0; i--) {
        const t = turns![i];
        if (t.role !== 'assistant' || t.hidden || t.step) continue;
        const text = (t.content?.trim() || t.action?.message?.trim() || '').replace(/\*\*|__/g, '').replace(/\s+/g, ' ').trim();
        if (text) return text;
    }
    return null;
}

interface ADConversationState {
    // ── The single shared thread ──
    turns: ADTurn[];
    streaming: string;
    busy: boolean;
    pending: ADPendingApproval | null;

    // ── Overlay viewport ──
    /** Whether the arrangeable overlay is open. The top-bar face is always mounted. */
    overlayOpen: boolean;
    /** 'doors' = the 3-door welcome (empty project); 'converse' = the working AD. */
    overlayMode: ADOverlayMode;
    /** Distraction-free: blur everything behind the overlay. */
    cleanThinking: boolean;
    /**
     * Once true, the provider must NOT auto-open the overlay again this session.
     * Trips when the auto-welcome fires once, AND whenever the user manually
     * closes the overlay — so a closed AD STAYS closed across page navigation
     * (it only ever reopens when the user opens it themselves).
     */
    suppressAutoOpen: boolean;
    /**
     * AD-F3: the empty project the welcome was last opened for THIS session (never saved). A new empty
     * project (or a reload) gets the welcome even when `suppressAutoOpen` is true; moving between pages
     * on the same project does not force it back after the director typed or used a door.
     */
    welcomedProjectId: string | null;

    // ── Per-project conversation persistence ──
    /** Saved conversations keyed by project id. ONE AD per project. */
    byProject: Record<string, ADTurn[]>;
    /** The project whose conversation `turns` currently reflects. */
    activeProjectId: string | null;
    /** H-RUN-103: the project the AD's running job belongs to (pinned while busy; never saved). Its lines go to
     *  THAT project's chat even if the director opened another project (or the project unloaded) meanwhile. */
    jobProjectId: string | null;

    /** v1.18 the storyboard shot the AD is focused on (null = general conversation). */
    shotFocus: ADShotFocus | null;
    /** v1.18 text to place in the composer when the overlay next renders (consumed once). */
    composerDraft: string | null;

    // ── AD-M1: chat in the cloud ──
    /** The next number a turn gets, per project (never reused, survives Clear). */
    seqNext: Record<string, number>;
    /** The first number of the CURRENT chat per project (entries before it were archived by Clear). */
    panelStart: Record<string, number>;
    /** Projects whose chat lives in the cloud → the highest number confirmed saved there (-1 = none yet).
     *  The browser then keeps only the last AD_CHAT_WINDOW entries + anything not saved yet.
     *  Absent = a browser-only chat (signed out, or not moved yet). */
    cloudSaved: Record<string, number>;
    /** The app-written summary of each project's older chat (AD-M1 §5). */
    chatSummary: Record<string, ADChatSummary>;
    /** Entries loaded by "Show earlier messages" (older than `turns`; shown only, never sent to the AD). */
    earlier: ADTurn[];
    /** How many more entries the cloud holds before the oldest one shown (archived ones included). */
    earlierMore: number;
    /** How many entries of the CURRENT chat (not archived) are older than `turns` — only in the cloud. */
    panelOlder: number;
    /** A save to the cloud failed (the reason) — a line in the panel until a save works. */
    chatSaveError: string | null;
}

interface ADConversationActions {
    /** `projectId` = post into that project's chat (a job's own project); default = the running job's, else the open one. */
    addTurn: (turn: ADTurn, projectId?: string | null) => void;
    /** H-RUN-103: the AD's OWN createProject/openProject — the running job goes on in that project's chat. */
    followJobProject: (projectId: string) => void;
    setStreaming: (text: string) => void;
    setBusy: (busy: boolean) => void;
    setPending: (pending: ADPendingApproval | null) => void;
    clearThread: () => void;

    openOverlay: (mode?: ADOverlayMode) => void;
    closeOverlay: () => void;
    setOverlayMode: (mode: ADOverlayMode) => void;
    setCleanThinking: (on: boolean) => void;
    /** Trip the auto-open guard without changing overlay visibility. */
    markAutoOpenDone: () => void;
    /** AD-F3: an EMPTY project opens the AD in the welcome posture (once per project per session).
     *  The one decision, used by lib/project-open (both project doors) and the provider (reload).
     *  Returns true when it opened the welcome. A non-empty project → nothing. */
    welcomeEmptyProject: (project: WelcomeProject | null | undefined) => boolean;
    /** Switch the live thread to a project's saved conversation (one AD per project). */
    syncProject: (projectId: string | null) => void;
    /** v1.18 focus the AD on one shot and prefill the composer (the user still presses send). */
    focusShot: (focus: ADShotFocus, draft: string) => void;
    clearShotFocus: () => void;
    takeComposerDraft: () => string | null;
    /** Mark the director's verdict on one reply (by its turn index in the live thread). */
    setVerdict: (index: number, verdict: { value: 'good' | 'wrong'; why?: string }) => void;
    /** AD-M2b F1: keep the director's answer to a director-sheet proposal WITH its turn (browser + cloud). */
    setProposalAnswer: (proposalId: string, answer: 'added' | 'not-added') => void;

    // ── AD-M1 (called by ad-chat-cloud.ts / ad-chat-summary.ts) ──
    /** The cloud window for a project was loaded: it becomes the live thread (+ turns added since). */
    loadCloudWindow: (projectId: string, a: CloudWindow) => void;
    /** "Show earlier messages" got older entries from the cloud. */
    prependEarlier: (projectId: string, older: ADTurn[], earlierMore: number) => void;
    /** The saver confirmed entries up to `seq` are in the cloud. */
    markSaved: (projectId: string, seq: number) => void;
    /** Another device numbered the same entries: give this project's unsaved turns new numbers (old → new). */
    renumberTurns: (projectId: string, map: Record<number, number>) => void;
    setChatSaveError: (reason: string | null) => void;
    setChatSummary: (projectId: string, summary: ADChatSummary | null) => void;
}

/** What ad-chat-cloud hands the store when a project opens. */
export interface CloudWindow {
    /** The last AD_CHAT_WINDOW entries of the current chat, oldest first. */
    turns: ADTurn[];
    /** The highest number in the cloud (archived included); -1 = empty. */
    cloudMax: number;
    /** The first number of the current chat. */
    panelStart: number;
    /** Entries before the window (archived included). */
    earlierMore: number;
    /** Entries of the current chat before the window. */
    panelOlder: number;
}

export type ADConversationStore = ADConversationState & ADConversationActions;

/** The persisted slice of the AD store (see `partialize`). */
export type SavedADConversation = Partial<Pick<ADConversationState, 'activeProjectId' | 'overlayOpen' | 'suppressAutoOpen' | 'seqNext' | 'panelStart' | 'cloudSaved' | 'chatSummary'>> & {
    byProject: Record<string, ADTurn[]>;
};

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const numMap = (v: unknown): Record<string, number> => {
    const out: Record<string, number> = {};
    if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const [k, n] of Object.entries(v as Record<string, unknown>)) if (isNum(n)) out[k] = n;
    }
    return out;
};
const summaryMap = (v: unknown): Record<string, ADChatSummary> => {
    const out: Record<string, ADChatSummary> = {};
    if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const [k, s] of Object.entries(v as Record<string, unknown>)) {
            const x = s as Partial<ADChatSummary> | null;
            if (x && typeof x.text === 'string' && isNum(x.coversThroughSeq)) out[k] = { text: x.text, coversThroughSeq: x.coversThroughSeq, words: isNum(x.words) ? x.words : 0 };
        }
    }
    return out;
};

/** AD-M1: give every saved turn its number. Saves from before numbers existed are numbered by position from
 *  the project's chat start — they ARE that whole chat (the browser kept everything), so position = place. */
export function numberTurns(turns: ADTurn[], start: number): ADTurn[] {
    let next = start;
    return turns.map((t) => {
        if (isNum(t.seq)) { next = t.seq + 1; return t; }
        const n = { ...t, seq: next };
        next += 1;
        return n;
    });
}

/** The number the next turn in this project gets. */
function nextSeqOf(s: Pick<ADConversationState, 'seqNext' | 'panelStart'>, projectId: string, turns: ADTurn[]): number {
    const last = turns[turns.length - 1]?.seq;
    return Math.max(s.seqNext[projectId] ?? 0, isNum(last) ? last + 1 : (s.panelStart[projectId] ?? 0) + turns.length);
}

/** AD-M1: what the browser keeps of one project's chat. Browser-only chat (savedThrough undefined): all of it
 *  (today's behaviour). Cloud chat: the last AD_CHAT_WINDOW entries + EVERY entry not confirmed saved yet
 *  (the offline buffer — an unsaved turn is never dropped). */
export function localWindowOf(turns: ADTurn[], savedThrough: number | undefined): ADTurn[] {
    if (savedThrough === undefined) return turns;
    const from = Math.max(0, turns.length - AD_CHAT_WINDOW);
    return turns.filter((t, i) => i >= from || !isNum(t.seq) || t.seq > savedThrough);
}

const typeName = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

/** Normalise whatever localStorage handed back, ONCE, at rehydrate. Any project whose
 *  saved turns are not an array becomes [] with a console.warn naming the bad type, so
 *  the live `turns` is always an array and nobody downstream re-checks. */
export function normaliseSavedADConversation(persisted: unknown): SavedADConversation {
    const raw = (persisted && typeof persisted === 'object' ? persisted : {}) as Record<string, unknown>;
    const rawBy = raw.byProject;
    const byProject: Record<string, ADTurn[]> = {};
    if (rawBy !== undefined && typeName(rawBy) !== 'object') {
        console.warn(`[AD] saved byProject was ${typeName(rawBy)}, not an object — reset to {}`);
    } else if (rawBy) {
        for (const [pid, turns] of Object.entries(rawBy as Record<string, unknown>)) {
            if (Array.isArray(turns)) {
                byProject[pid] = turns as ADTurn[];
            } else {
                console.warn(`[AD] saved turns for project ${pid} were ${typeName(turns)}, not an array — reset to []`);
                byProject[pid] = [];
            }
        }
    }
    const panelStart = numMap(raw.panelStart);
    for (const pid of Object.keys(byProject)) byProject[pid] = numberTurns(byProject[pid], panelStart[pid] ?? 0);
    const out: SavedADConversation = { byProject, seqNext: numMap(raw.seqNext), panelStart, cloudSaved: numMap(raw.cloudSaved), chatSummary: summaryMap(raw.chatSummary) };
    if (typeof raw.activeProjectId === 'string' || raw.activeProjectId === null) out.activeProjectId = raw.activeProjectId as string | null;
    if (typeof raw.overlayOpen === 'boolean') out.overlayOpen = raw.overlayOpen;
    if (typeof raw.suppressAutoOpen === 'boolean') out.suppressAutoOpen = raw.suppressAutoOpen;
    return out;
}

/** What the AD store saves (the persist `partialize`). Exported so tests check the REAL save. */
export const partializeADConversation = (s: ADConversationStore): SavedADConversation => ({
  activeProjectId: s.activeProjectId,
  // Remember the AD's posture across reloads/navigation: if the user tucked
  // it away it STAYS away; if they had it open it reopens. (Was unpersisted,
  // which reset suppressAutoOpen=false every refresh → doors popped every reload.)
  overlayOpen: s.overlayOpen,
  suppressAutoOpen: s.suppressAutoOpen,
  seqNext: s.seqNext,
  panelStart: s.panelStart,
  cloudSaved: s.cloudSaved,
  chatSummary: s.chatSummary,
  // AD-M1: a cloud chat keeps only its last window here (+ unsaved turns); a browser-only chat keeps all.
  byProject: Object.fromEntries(
    Object.entries(s.byProject).map(([pid, turns]) => [
      pid,
      localWindowOf(turns, s.cloudSaved[pid]).map((t) => ({
        role: t.role,
        content: t.content,
        ...(t.hidden ? { hidden: true } : {}),
        ...(t.step ? { step: t.step } : {}),
        ...(t.stepDetail ? { stepDetail: t.stepDetail } : {}),
        // AD-P2: the app's own switch line stays shown after a reload, even with work steps hidden.
        ...(t.appLine ? { appLine: true } : {}),
        ...(t.undoOffer ? { undoOffer: true } : {}),
        ...(t.action ? { action: t.action } : {}),
        ...(t.shot ? { shot: t.shot } : {}),
        ...(t.recId ? { recId: t.recId } : {}),
        ...(t.verdict ? { verdict: t.verdict } : {}),
        // AD-M2b F1: the notebook line under a reply (and a proposal's answer) survives a reload.
        ...(t.notebookMemo ? { notebookMemo: t.notebookMemo } : {}),
        ...(isNum(t.seq) ? { seq: t.seq } : {}),
      })),
    ]),
  ),
});

/** The persist `merge`: the ONE door where saved data enters the store. Normalises, then seeds
 *  the live `turns` from the saved active project (no active project → keep the default). */
export const mergeSavedADConversation = (persisted: unknown, current: ADConversationStore): ADConversationStore => {
  const saved = normaliseSavedADConversation(persisted);
  const turns = saved.activeProjectId ? (saved.byProject[saved.activeProjectId] ?? []) : current.turns;
  return { ...current, ...saved, turns };
};

/** AD-FIX H3 (KR4-9): the ask card the OPEN project's chat shows — never one stamped with another project. */
export const shownPending = (s: Pick<ADConversationState, 'pending' | 'activeProjectId'>): ADPendingApproval | null =>
    s.pending && s.pending.projectId && s.pending.projectId !== s.activeProjectId ? null : s.pending;

/** H-RUN-103: the chat the running job reads — its own project's, even when another project is open. */
export function jobTurns(): ADTurn[] {
    const s = useADConversationStore.getState();
    const pid = s.jobProjectId;
    return pid && pid !== s.activeProjectId ? (s.byProject[pid] ?? []) : s.turns;
}

/** The chat's last line on screen is the same app line (system notice: same words, same kind) as `next` — hidden studio
 *  notes in between do not count. An Undo offer is never folded: each undoes its own change. (ad-drawer-4) */
export function sameAppLine(list: readonly ADTurn[], next: ADTurn): boolean {
    const prev = list.findLast((t) => !t.hidden);
    return !!prev?.appLine && !!next.appLine && !prev.undoOffer && !next.undoOffer && prev.step === next.step;
}

export const useADConversationStore = create<ADConversationStore>()(
  persist(
    (set) => ({
    // state
    turns: [],
    streaming: '',
    busy: false,
    pending: null,
    overlayOpen: false,
    overlayMode: 'converse',
    cleanThinking: false,
    suppressAutoOpen: false,
    welcomedProjectId: null,
    byProject: {},
    activeProjectId: null,
    jobProjectId: null,
    shotFocus: null,
    composerDraft: null,
    seqNext: {},
    panelStart: {},
    cloudSaved: {},
    chatSummary: {},
    earlier: [],
    earlierMore: 0,
    panelOlder: 0,
    chatSaveError: null,

    // thread actions — writes mirror into byProject[activeProjectId] so the
    // conversation is saved per project (one AD per project).
    addTurn: (turn, projectId) => {
        let saved: { pid: string; turn: ADTurn } | null = null;
        set((s) => {
            // H-RUN-103: a job's line belongs to the job's project, never to whatever is open when it lands.
            const pid = projectId || s.jobProjectId || s.activeProjectId;
            const here = pid === s.activeProjectId;
            const tagged = here && s.shotFocus && !turn.shot ? { ...turn, shot: { id: s.shotFocus.shotId, label: s.shotFocus.label } } : turn;
            const list = !pid || here ? s.turns : (s.byProject[pid] ?? []);
            // ad-drawer-4: the same app line twice in a row (same words, same kind) is said once.
            if (sameAppLine(list, turn)) return {};
            if (!pid) return { turns: [...s.turns, tagged] };
            // AD-M1: every turn gets its place in the project's chat (the cloud's key; never reused).
            const seq = nextSeqOf(s, pid, list);
            const numbered: ADTurn = { ...tagged, seq };
            const turns = [...list, numbered];
            saved = { pid, turn: numbered };
            return { ...(here ? { turns } : {}), byProject: { ...s.byProject, [pid]: turns }, seqNext: { ...s.seqNext, [pid]: seq + 1 } };
        });
        // After the store has it: the cloud saver queues it (debounced, in order). Signed out → it does nothing.
        const w = saved as { pid: string; turn: ADTurn } | null;
        if (w && chatSink) chatSink.saveTurn(w.pid, w.turn);
    },
    setStreaming: (text) => set({ streaming: text }),
    // H-RUN-103: busy = an AD job is running → pin its project (every AD entry point sets busy around its run).
    setBusy: (busy) => set((s) => ({ busy, jobProjectId: busy ? (s.jobProjectId ?? s.activeProjectId) : null })),
    followJobProject: (projectId) => set((s) => (s.jobProjectId ? { jobProjectId: projectId } : s)),
    setPending: (pending) => set((s) => {
        const projectId = pending?.projectId ?? (s.jobProjectId || s.activeProjectId || undefined);
        return { pending: pending && projectId ? { ...pending, projectId } : pending };
    }),
    // AD-M1: Clear starts a fresh chat. A cloud chat is ARCHIVED (archived_at set, nothing deleted — still
    // under "Show earlier messages"); a browser-only chat is emptied as before.
    clearThread: () => {
        let archive: { pid: string; through: number } | null = null;
        set((s) => {
            const pid = s.activeProjectId;
            if (!pid) return { turns: [], streaming: '', pending: null, earlier: [], earlierMore: 0, panelOlder: 0 };
            const next = nextSeqOf(s, pid, s.turns);
            const inCloud = s.cloudSaved[pid] !== undefined;
            if (inCloud && next > 0) archive = { pid, through: next - 1 };
            return {
                turns: [], streaming: '', pending: null,
                byProject: { ...s.byProject, [pid]: [] },
                seqNext: { ...s.seqNext, [pid]: next },
                panelStart: { ...s.panelStart, [pid]: next },
                earlier: [],
                // Everything before the new chat stays in the cloud (archived), one click away.
                earlierMore: inCloud ? s.earlierMore + s.earlier.length + s.turns.length : 0,
                panelOlder: 0,
            };
        });
        const a = archive as { pid: string; through: number } | null;
        if (a && chatSink) chatSink.archive(a.pid, a.through);
    },

    // overlay actions
    openOverlay: (mode) => set((s) => ({ overlayOpen: true, overlayMode: mode ?? s.overlayMode })),
    // Closing is a deliberate user choice: remember it, so navigating pages does
    // NOT pop the AD back open. It reopens only when the user opens it again.
    closeOverlay: () => set({ overlayOpen: false, cleanThinking: false, suppressAutoOpen: true }),
    setOverlayMode: (mode) => set({ overlayMode: mode }),
    setCleanThinking: (on) => set({ cleanThinking: on }),
    markAutoOpenDone: () => set({ suppressAutoOpen: true }),
    welcomeEmptyProject: (project) => {
        let opened = false;
        set((s) => {
            const id = project?.id;
            if (!id || !isProjectEmptyForWelcome(project) || s.welcomedProjectId === id) return s;
            // AD-F5: this project's chat holds something the director must read or answer (a reload mid-conversation)
            // → the chat, not the doors. AD-F13: the AD's own "made / opened it" reply alone does not (chatBlocksWelcome).
            const here = s.activeProjectId === id;
            if (chatBlocksWelcome(s.byProject[id]) || (here && chatBlocksWelcome(s.turns, { pending: !!s.pending }))) return s;
            opened = true;
            return { welcomedProjectId: id, overlayOpen: true, overlayMode: 'doors' };
        });
        return opened;
    },
    focusShot: (focus, draft) => set({ shotFocus: focus, composerDraft: draft, overlayOpen: true, overlayMode: 'converse' }),
    clearShotFocus: () => set({ shotFocus: null }),
    setVerdict: (index, verdict) => set((s) => {
        if (!s.turns[index]) return s;
        const turns = s.turns.map((t, i) => (i === index ? { ...t, verdict } : t));
        const byProject = s.activeProjectId ? { ...s.byProject, [s.activeProjectId]: turns } : s.byProject;
        return { turns, byProject };
    }),
    setProposalAnswer: (proposalId, answer) => {
        const changed: { pid: string; turn: ADTurn }[] = [];
        set((s) => {
            const isIt = (t: ADTurn) => t.notebookMemo?.kind === 'propose' && t.notebookMemo.id === proposalId;
            const fix = (t: ADTurn): ADTurn => (isIt(t) && t.notebookMemo?.kind === 'propose'
                ? { ...t, notebookMemo: { ...t.notebookMemo, answer } } : t);
            const byProject = { ...s.byProject };
            for (const [pid, list] of Object.entries(s.byProject)) {
                if (!list.some(isIt)) continue;
                byProject[pid] = list.map(fix);
                for (const t of byProject[pid]) if (isIt(t) && isNum(t.seq)) changed.push({ pid, turn: t });
            }
            const turns = s.activeProjectId ? (byProject[s.activeProjectId] ?? s.turns.map(fix)) : s.turns.map(fix);
            const earlier = s.earlier.map(fix);
            const pid = s.activeProjectId;
            if (pid) for (const t of earlier) if (isIt(t) && isNum(t.seq) && !changed.some((c) => c.pid === pid && c.turn.seq === t.seq)) changed.push({ pid, turn: t });
            return { byProject, turns, earlier };
        });
        // A turn already in the cloud: its row gets the answer too (019 + 022 allow only that change).
        if (chatSink?.updateTurn) for (const c of changed) chatSink.updateTurn(c.pid, c.turn);
    },
    takeComposerDraft: () => { let d: string | null = null; set((s) => { d = s.composerDraft; return { composerDraft: null }; }); return d; },
    // Load a project's saved conversation into the live thread. Called when the
    // active project changes; no-op if it's already the active one.
    syncProject: (projectId) => {
        let opened = false;
        set((s) => {
            if (projectId === s.activeProjectId) return s;
            opened = !!projectId;
            return {
                activeProjectId: projectId,
                turns: projectId ? (s.byProject[projectId] ?? []) : [],
                streaming: '', pending: null,
                earlier: [], earlierMore: 0, panelOlder: 0,
                // NOTE: suppressAutoOpen is NOT reset here (the owner, 2026-10-15): the AD
                // greets ONCE per person, ever — not once per project. Resetting it made the
                // AD pop open on every empty project / page change ("the paper clip").
            };
        });
        // AD-M1: signed in → the cloud loads this project's latest window (moving an old browser chat once).
        if (opened && projectId && chatSink) chatSink.openProject(projectId);
    },

    loadCloudWindow: (projectId, a) => set((s) => {
        // Turns added while the cloud was loading (numbered past what the cloud holds) stay, after the window.
        const live = s.byProject[projectId] ?? [];
        const newer = live.filter((t) => isNum(t.seq) && t.seq > a.cloudMax);
        const turns = [...a.turns, ...newer];
        const lastNew = newer[newer.length - 1]?.seq;
        const seqNext = Math.max(a.cloudMax + 1, s.seqNext[projectId] ?? 0, isNum(lastNew) ? lastNew + 1 : 0);
        const live2 = s.activeProjectId === projectId;
        return {
            byProject: { ...s.byProject, [projectId]: turns },
            cloudSaved: { ...s.cloudSaved, [projectId]: Math.max(a.cloudMax, s.cloudSaved[projectId] ?? -1) },
            seqNext: { ...s.seqNext, [projectId]: seqNext },
            panelStart: { ...s.panelStart, [projectId]: a.panelStart },
            ...(live2 ? { turns, earlier: [], earlierMore: a.earlierMore, panelOlder: a.panelOlder } : {}),
        };
    }),
    prependEarlier: (projectId, older, earlierMore) => set((s) => {
        if (s.activeProjectId !== projectId) return s;
        const have = new Set([...s.earlier, ...s.turns].map((t) => t.seq));
        const fresh = older.filter((t) => !have.has(t.seq));
        return { earlier: [...fresh, ...s.earlier], earlierMore };
    }),
    markSaved: (projectId, seq) => set((s) => (
        (s.cloudSaved[projectId] ?? -1) >= seq ? s : { cloudSaved: { ...s.cloudSaved, [projectId]: seq } }
    )),
    renumberTurns: (projectId, map) => set((s) => {
        const fix = (list: ADTurn[]) => list.map((t) => (isNum(t.seq) && isNum(map[t.seq]) ? { ...t, seq: map[t.seq] } : t));
        const fixed = fix(s.byProject[projectId] ?? []).sort((x, y) => (x.seq ?? 0) - (y.seq ?? 0));
        const top = Math.max(-1, ...Object.values(map));
        const seqNext = { ...s.seqNext, [projectId]: Math.max(s.seqNext[projectId] ?? 0, top + 1) };
        const byProject = { ...s.byProject, [projectId]: fixed };
        return s.activeProjectId === projectId ? { byProject, seqNext, turns: fixed } : { byProject, seqNext };
    }),
    setChatSaveError: (reason) => set({ chatSaveError: reason }),
    setChatSummary: (projectId, summary) => set((s) => {
        const chatSummary = { ...s.chatSummary };
        if (summary) chatSummary[projectId] = summary; else delete chatSummary[projectId];
        return { chatSummary };
    }),
  }),
  {
    // ONE AD per PROJECT (the owner's call). Persist every project's history map;
    // the live `turns` is just the active project's slice. Survives refresh.
    name: 'storytown-ad-conversation',
    storage: createJSONStorage(() => localStorage),
    // Persist ONLY durable text/actions per project — NOT transient runtime state
    // (busy/streaming/pending), NOT overlay posture, and NOT inline media URLs
    // (blob: object URLs die on refresh; the real image lives in the Bin via mediaKey).
    partialize: partializeADConversation,
    // On rehydrate: normalise the saved data ONCE (normaliseSavedADConversation), then
    // seed the live `turns` from the saved active project. An old save / bad migration
    // once held a non-array for a project and crashed `turns.map` in the overlay and in
    // partialize — fixed here, at the one door, never with Array.isArray at call sites.
    merge: mergeSavedADConversation,
  },
  ),
);
