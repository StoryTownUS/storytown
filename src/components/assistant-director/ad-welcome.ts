/* ═══════════════════════════════════════════════════════════════
   AD-W1 · The welcome entrance (empty project) — the logic, no JSX.
   When it shows, how long it fades, and what the two doors do. The view is ADWelcome.tsx.
   The doors call the header tabs' OWN function (goToStage) — never a copy of a route.
   ═══════════════════════════════════════════════════════════════ */

import { goToStage } from '@/components/AppHeader';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { useADConversationStore, type ADOverlayMode } from '@/stores/ad-conversation-store';

/** The Storyi artwork. ONE file, so the coming transparent / shimmer version is a drop-in swap. */
export const WELCOME_ART_SRC = '/brand/storyi-welcome.png';

/** The welcome fade (owner mockup: ~0.6 s). Reduced motion → instant. */
export function welcomeFadeSeconds(reducedMotion: boolean | null | undefined): number {
    return reducedMotion ? 0 : 0.6;
}

/** "Empty" = no concepts and no scenes. ONE copy, in the AD store (AD-F3: the store opens the welcome
 *  on an empty project — welcomeEmptyProject — for lib/project-open and the provider). */
export { isProjectEmptyForWelcome } from '@/stores/ad-conversation-store';

/** The welcome shows only on an empty project, in the doors posture, and only with an AI key:
 *  without a key the "I need an AI key" message wins (it stays exactly as it was).
 *  AD-F3: the doors posture comes from the PROJECT being empty (welcomeEmptyProject), never from the
 *  auto-open history (`suppressAutoOpen`), so every new empty project gets it.
 *  AD-F5: never over a chat — when this project's chat has messages, a card waits for the director's OK, or the
 *  AD is working (`hasChat`), the chat shows (★3: the doors hid an ask card and a 14-message chat after reload). */
export function adWelcomeShows(s: { hasBrain: boolean; overlayMode: ADOverlayMode; projectEmpty: boolean; hasChat?: boolean }): boolean {
    return s.hasBrain && s.overlayMode === 'doors' && s.projectEmpty && !s.hasChat;
}

/** AD-F5: the chat has something the director said or the AD said (hidden notes and step lines don't count). */
export { chatHasMessages } from '@/stores/ad-conversation-store';

/** AD-F13: the ONE rule the welcome uses (the AD's own "made / opened it" reply never keeps it off), and the
 *  AD's last reply as one plain line shown INSIDE the welcome. Both live in the store, next to the chat. */
export { chatBlocksWelcome, welcomeReplyLine } from '@/stores/ad-conversation-store';

/** The welcome opens LARGE (it needs room for the artwork and two doors): centred, about the owner's big
 *  floating view, never past the screen. The director's own saved size/place is not touched. */
export function welcomeSpot(vw: number, vh: number): { x: number; y: number; width: number; height: number } {
    const width = Math.max(320, Math.min(1000, vw - 48));
    const height = Math.max(360, Math.min(820, vh - 72));
    return { x: Math.max(8, Math.round((vw - width) / 2)), y: Math.max(8, Math.round((vh - height) / 2)), width, height };
}

/** A paste that is a script or notes (several lines, some length), not a sentence: it goes down the same
 *  read-the-document road as a dropped file instead of being squashed into the one-line box. */
export function looksLikePastedDocument(text: string): boolean {
    const t = text.trim();
    if (t.length >= 1500) return true;
    return t.length >= 200 && t.split(/\r?\n/).filter((l) => l.trim()).length >= 4;
}

/** After a door: the AD stays open, moves to the side (docked), chat posture, and the page is not left dimmed. */
function moveADToSide(): void {
    useADSettingsStore.getState().setAdDocked(true);
    const c = useADConversationStore.getState();
    c.setOverlayMode('converse');
    c.setCleanThinking(false);
}

type Router = { push: (href: string) => void };

/** Start writing → the Writer's room (the Write tab's own way there); the AD moves to the side. */
export function startWriting(router: Router): void {
    moveADToSide();
    goToStage(router, 'write');
}

/** Start generating → Muybridge (the Muybridge tab's own way there); the AD moves to the side. */
export function startGenerating(router: Router): void {
    moveADToSide();
    goToStage(router, 'muybridge');
}
