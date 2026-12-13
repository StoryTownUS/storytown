/* ═══════════════════════════════════════════════════════════════
   AD MCP live bridge hook (Track B — dev-only, NOT advertised)
   ───────────────────────────────────────────────────────────────
   Exposes the AD's tool executor on `window` so a headless Node
   relay (scripts/ad-mcp-live-bridge.ts) can call real AD tools
   against the user's OWN open, signed-in tab — real project, real
   BYOK keys — over CDP's Runtime.evaluate, WITHOUT clicking the
   composer or sending synthetic keystrokes through the DOM.

   Why this exists (the owner, 2026-10-17): driving the AD through
   the live GUI (even with full DOM access + screenshots) was slow
   and fragile — missed clicks, a composer that silently didn't
   receive typed text, a send click that occasionally closed the
   panel instead of firing. Calling the SAME executor function the
   live AD itself calls, directly, skips all of that — no pixels,
   no races, a straightforward JS call with a real return value.

   Same pattern as src/vendor/ltx-editor/.../project-storage-devtools.ts
   (installProjectStorageDevtools): a dev-only window hook, gated on
   NODE_ENV, never present in a production build.

   Gated THIS strictly, not just by NODE_ENV: also requires an
   explicit localStorage opt-in flag so it isn't live by default even
   in a dev session a tester forgot was listening. Mirrors the
   parked MCP relay plan (card t_ecb91477): off by default, one
   explicit switch, revocable (clear the flag + reload).
   ═══════════════════════════════════════════════════════════════ */

import * as bibleActions from '@/lib/bible-actions';
import { executeADTool, type ADExecuteOptions } from './ad-executor';
import { AD_TOOLS } from './ad-tools';
import { internalTools } from './ad-outside';
import type { ADToolCall } from './ad-types';
import { bridgeCallOf } from './ad-call-repair';
import { useProjectStore } from '@/stores/project-store';
import { ROUTES, type RouteName } from '@/lib/routes';
import { useADConversationStore, type ADPendingApproval } from '@/stores/ad-conversation-store';
import { gatherStateReport, HAPPENING_RULE } from './ad-state-report';
import { studioNote } from './ad-loop';
import { ASK_START, START_CHOICES, startFromCardWords, startFromOf, startPickedOnCard } from './ad-muybridge-tools';
import { toast } from '@/hooks/use-app-toast';
import { withChoice } from './ad-target-check';

const OPT_IN_FLAG = 'storytown-ad-mcp-live-bridge';

/** The bridge's own calls (not AD tools). Called as a tool → the plain way to call it (AD-CALL-1: whoAmI ×3). */
const BRIDGE_OWN = ['whoAmI', 'listTools', 'deleteBibleCard', 'navigate'] as const;
export function bridgeOwnCallLine(tool: string): string | null {
    const own = BRIDGE_OWN.find((k) => k.toLowerCase() === tool.toLowerCase());
    return own ? `${own} is the bridge's own call, not an AD tool — call window.__adMcpLiveBridge.${own}() directly. Nothing ran.` : null;
}

/* ── MCP-HONESTY (owner "all 3", 2026-11-20): the AD chat's three honesty steps for the bridge ──────────────────
   1 ASK FIRST: the caller's `approved` is never read. A needs-approval outcome puts up the AD chat's OWN Go-ahead card
     (store `pending` → AssistantDirectorOverlay → approvePending / rejectPending, which call `decide`) and waits for
     the director's click. Approval Off / the project cap are executeADTool's own gate (costlyGate) — not re-decided.
   2 RECEIPT: `note` = the AD's own studioNote of the result, so the Stop hook (scripts/ad-mcp-reply-check.ts) reads
     it with ad-honesty receiptsSinceDirector — the same receipt the AD's replies are checked against.
   3 LOOK: `stateReport` = HAPPENING_RULE + gatherStateReport() (the AD chat's builder, same Bell store). */
export const APPROVAL_WAIT_MS = 10 * 60_000;
export const NOT_APPROVED = 'Not approved by the director — nothing was spent.';
export const APPROVAL_GONE = 'The Go-ahead card was closed or replaced in the app without a Go ahead / Not now to this bridge. The bridge ran nothing — look at the app before saying what happened.';
export const CARD_BUSY = 'The AD chat already has a Go-ahead card waiting for the director — it must be answered first. Nothing ran.';
export const CALLER_APPROVAL_IGNORED = "approved:true was ignored — approval comes only from the director's click on the Go-ahead card in the app.";

type Outcome = Awaited<ReturnType<typeof executeADTool>>;
export type BridgeOutcome = Outcome & { note?: string; stateReport: string; approvalNote?: string };

/** The director's answer on the app's own Go-ahead card (yes / no / card gone / time ran out). */
export async function askDirectorOnCard(o: Extract<Outcome, { status: 'needs-approval' }>, waitMs = APPROVAL_WAIT_MS): Promise<'yes' | 'no' | 'gone' | 'timeout'> {
    return (await askOnCard(o, waitMs)).answer;
}
/** The answer + the args the director's own window sent (G10: the picture card's Generate review box). */
function askOnCard(o: Extract<Outcome, { status: 'needs-approval' }>, waitMs = APPROVAL_WAIT_MS) {
    return putCardUp({ call: { tool: o.tool, args: o.args }, prompt: o.prompt, ...(o.budget ? { budget: o.budget } : {}),
        ...(o.choices && o.choiceFor ? { choices: o.choices, choiceFor: o.choiceFor } : {}) }, waitMs);
}

export const WAITING_TITLE = 'The AD is waiting for you';
/** connector-director-cards B (owner 2026-11-27: a card in a CLOSED AD window waited 10 min unseen): every card that
 *  needs the director opens the AD window AND puts up a pop-up that stays until the card is answered, with a button
 *  that opens the AD again (closed meanwhile). The pop-up = the app's own toast (Sonner, as useful-error-popups). */
export function putCardUp(card: Omit<ADPendingApproval, 'decide'>, waitMs = APPROVAL_WAIT_MS): Promise<{ answer: 'yes' | 'no' | 'gone' | 'timeout'; choice?: string; args?: Record<string, unknown> }> {
    const store = useADConversationStore;
    return new Promise((resolve) => {
        let settled = false;
        let popup: string | number | undefined;
        const decide = (yes: boolean, choice?: string, args?: Record<string, unknown>) => finish(yes ? 'yes' : 'no', choice, args);
        const finish = (r: 'yes' | 'no' | 'gone' | 'timeout', choice?: string, args?: Record<string, unknown>) => {
            if (settled) return;
            settled = true; clearTimeout(timer); unsub(); if (popup !== undefined) toast.dismiss(popup);
            resolve({ answer: r, ...(choice ? { choice } : {}), ...(args ? { args } : {}) });
        };
        store.getState().setPending({ ...card, decide });
        store.getState().openOverlay('converse');
        popup = toast(WAITING_TITLE, {
            description: card.prompt.length > 160 ? `${card.prompt.slice(0, 157)}…` : card.prompt,
            // Closed by finish(); its own life = the card's wait as a backstop (live: one pop-up outlived a timed-out card —
            // Sonner's dismiss waits on requestAnimationFrame).
            duration: waitMs,
            action: { label: 'Open the AD', onClick: () => store.getState().openOverlay('converse') },
        });
        const unsub = store.subscribe((s) => { if (s.pending?.decide !== decide) finish('gone'); });
        const timer = setTimeout(() => {
            if (store.getState().pending?.decide === decide) { finish('timeout'); store.getState().setPending(null); }
        }, waitMs);
    });
}

export const NOT_CHOSEN = 'The director did not pick First frame or Ingredients — nothing was made or spent.';
/** connector-director-cards A: the app's "Ask the director: First frame or Ingredients?" stop on a call with no chat turn. */
export const isStartFromAsk = (o: Outcome): boolean =>
    o.status === 'error' && o.result.errorKind === 'ask-director' && o.result.message.startsWith(ASK_START);

/** What the app shows right now — the AD chat's own state report, read fresh. A failed read says so (never blank). */
export async function bridgeStateReport(): Promise<string> {
    try {
        return `${HAPPENING_RULE}\n${await gatherStateReport()}`;
    } catch (e) {
        console.error('[ad-mcp-live-bridge] state report failed', e);
        return `The app could not read its current state (${e instanceof Error ? e.message : String(e)}) — read it with a tool before acting, and say that it failed.`;
    }
}

/** One bridge call: the executor's own gate, the director's click when it asks, then one run. */
async function runWithClick(call: ADToolCall): Promise<Outcome> {
    const first = await executeADTool(call, { source: BRIDGE_SOURCE });
    if (!isStartFromAsk(first)) return goAhead(first);
    // connector-director-cards A: only the DIRECTOR picks Start from — the choice card; their click IS the answer
    // (what the caller passed, if anything, is replaced by it). No answer → nothing made or spent.
    if (useADConversationStore.getState().pending) return { status: 'error', result: { ok: false, message: CARD_BUSY } };
    const { answer, choice } = await putCardUp({ call, prompt: startFromCardWords(call.args ?? {}), choices: START_CHOICES });
    if (answer === 'gone') return { status: 'error', result: { ok: false, message: APPROVAL_GONE } };
    const tool = startFromOf(choice);
    if (answer !== 'yes' || !tool) return { status: 'error', result: { ok: false, message: answer === 'timeout' ? `${NOT_CHOSEN} (no click in ${APPROVAL_WAIT_MS / 60_000} min)` : NOT_CHOSEN } };
    startPickedOnCard.tool = tool;
    try {
        return await goAhead(await executeADTool({ tool: call.tool, args: { ...call.args, startFrom: tool } }, { source: BRIDGE_SOURCE }));
    } finally { startPickedOnCard.tool = null; }
}

/** The executor's answer → the Go-ahead card when it asks, then ONE approved re-run (what approvePending does). */
async function goAhead(first: Outcome): Promise<Outcome> {
    if (first.status !== 'needs-approval') return first;
    if (useADConversationStore.getState().pending) return { status: 'error', result: { ok: false, message: CARD_BUSY } };
    const { answer, args, choice } = await askOnCard(first);
    if (answer === 'gone') return { status: 'error', result: { ok: false, message: APPROVAL_GONE } };
    if (answer !== 'yes') return { status: 'error', result: { ok: false, message: answer === 'timeout' ? `${NOT_APPROVED} (no click in ${APPROVAL_WAIT_MS / 60_000} min)` : NOT_APPROVED } };
    // G10: Generate in the picture card's review box = the director's own args (as the chat's runToolApproved ran them —
    // no card words: the director may have changed the engine there, the receipt says so via windowChangedFrom).
    // ad-approval-loop: a target-only card's yes goes through every gate again (a paid make → its price card next).
    // ad-approval-loop-2: a choice card's pick (a candidate id) replaces the brain's word first.
    if (first.confirmsTarget) return goAhead(await executeADTool({ tool: first.tool, args: first.choiceFor && choice ? withChoice(first.args, first.choiceFor, choice) : first.args }, { mustAsk: true, source: BRIDGE_SOURCE }));
    if (args) return executeADTool({ tool: first.tool, args }, { approved: true, source: BRIDGE_SOURCE });
    return executeADTool({ tool: first.tool, args: first.args }, { approved: true, card: first.prompt, source: BRIDGE_SOURCE });
}
const BRIDGE_SOURCE = 'axon-mcp-live' as const; // the bridge's calls are Axon's tests — never count as teaching

export interface ADMcpLiveBridge {
    /**
     * Run one AD tool call against THIS tab's real project/store/keys.
     * When the tool's result carries `data.navigateTo` (e.g. openSection),
     * this ALSO performs a real browser navigation to that route — the same
     * thing the live AD chat's own effect does when it sees that field. The
     * live app's AD chat wiring is bypassed by calling the executor directly,
     * so without this the page never actually moved (the owner, 2026-10-17:
     * "this can be useful" once pointed out — real nav makes multi-page
     * verification and full-flow scripts possible without manual CDP hops).
     */
    callTool: (call: ADToolCall | { name: string; arguments?: Record<string, unknown> } | string, opts?: ADExecuteOptions) => Promise<BridgeOutcome>;
    /** Full tool catalog (name, description, params) — EVERY AD tool (internal MCP; ad-outside.ts internalTools). */
    listTools: () => ReturnType<typeof internalTools>;
    /** Which project is currently open (so the relay can tell the operator what it's acting on). */
    whoAmI: () => Promise<{ projectId: string | undefined; projectName: string | undefined; toolCount: number; currentPath: string; stateReport: string }>;
    /**
     * Remove ONE Story Bible card by id (character/location/prop). Not an
     * AD_TOOLS entry — addBibleCards has no removal counterpart yet — so this
     * calls the Story Bible's own remove action (src/lib/bible-actions.ts), the
     * same one the app's delete button calls. Kept here,
     * narrow and explicit, rather than exposing the whole store: cleans up
     * bridge-created test data without needing a manual click in the GUI.
     */
    deleteBibleCard: (entityId: string) => { ok: boolean; message: string };
    /** Navigate the real tab directly, without going through a tool call. */
    navigate: (section: RouteName) => { ok: boolean; message: string };
}

declare global {
    interface Window {
        __adMcpLiveBridge?: ADMcpLiveBridge;
    }
}

export function installADMcpLiveBridge(): void {
    if (process.env.NODE_ENV !== 'development') return;
    if (typeof window === 'undefined') return;
    if (window.localStorage.getItem(OPT_IN_FLAG) !== 'on') return;

    window.__adMcpLiveBridge = {
        callTool: async (raw, opts) => {
            // AD-CALL-1: the MCP SDK shape { name, arguments } and a bare name are read too — SDK-shaped calls were
            // the `Unknown tool "undefined"` ×12. A bridge method called as a tool gets the real way to call it.
            const call = bridgeCallOf(raw);
            const approvalNote = opts?.approved ? CALLER_APPROVAL_IGNORED : undefined; // MCP-HONESTY 1: never read
            const own = bridgeOwnCallLine(call.tool);
            if (own) return { status: 'error', result: { ok: false, message: own, errorKind: 'unsupported' }, stateReport: await bridgeStateReport(), ...(approvalNote ? { approvalNote } : {}) };
            const outcome = await runWithClick(call);
            const done: BridgeOutcome = {
                ...outcome,
                ...(outcome.status !== 'needs-approval' ? { note: studioNote(call.tool, outcome.result) } : {}),
                stateReport: await bridgeStateReport(),
                ...(approvalNote ? { approvalNote } : {}),
            };
            if (outcome.status === 'done' && outcome.result.data && typeof outcome.result.data === 'object') {
                const navigateTo = (outcome.result.data as { navigateTo?: unknown }).navigateTo;
                if (typeof navigateTo === 'string') {
                    // Real browser navigation = a full page reload (same as the Studio jump
                    // elsewhere in this file: `window.location.href = ...`), which tears down
                    // this JS context. Defer it so the CDP caller gets THIS call's return value
                    // back before the page unloads out from under it.
                    setTimeout(() => { window.location.href = navigateTo; }, 50);
                }
            }
            return done;
        },
        listTools: () => internalTools(),
        whoAmI: async () => {
            const project = useProjectStore.getState().project;
            return { projectId: project?.id, projectName: project?.name, toolCount: AD_TOOLS.length, currentPath: window.location.pathname, stateReport: await bridgeStateReport() };
        },
        deleteBibleCard: (entityId) => {
            const st = useProjectStore.getState();
            if (!st.project) return { ok: false, message: 'No project is open.' };
            const existed = st.project.bibleEntities?.some((e) => e.id === entityId);
            if (!existed) return { ok: false, message: `No Bible card with id "${entityId}".` };
            // One Story Bible: the Story Bible's own remove action (test clean-up: no Ctrl+Z step).
            const kind = st.project.bibleEntities.find((e) => e.id === entityId)?.type;
            if (kind !== 'character' && kind !== 'location' && kind !== 'object') return { ok: false, message: `Bible card ${entityId} is not a character, place or prop.` };
            if (kind === 'location') bibleActions.removeLocation(entityId, { undoable: false });
            else if (kind === 'object') bibleActions.removeObject(entityId, { undoable: false });
            else bibleActions.removeCharacter(entityId, { undoable: false });
            return { ok: true, message: `Deleted Bible card ${entityId}.` };
        },
        navigate: (section) => {
            const route = ROUTES[section];
            if (!route) return { ok: false, message: `Unknown section "${section}". Valid: ${Object.keys(ROUTES).join(', ')}.` };
            setTimeout(() => { window.location.href = route; }, 50);
            return { ok: true, message: `Navigating to ${route}.` };
        },
    };
    // eslint-disable-next-line no-console
    console.warn(
        '[ad-mcp-live-bridge] ARMED — this tab can be driven by a headless Node relay. ' +
        `Clear localStorage['${OPT_IN_FLAG}'] and reload to disarm.`,
    );
}
