'use client';

/* ═══════════════════════════════════════════════════════════════
   Assistant Director — top-bar face (v1.11)
   ───────────────────────────────────────────────────────────────
   ONE quiet icon in the header's icon row, the same size and grey as the
   bell and gear (the owner 2026-10-10: the old input bar + big orange
   button called too much attention).
   • Click (or Ctrl/⌘+J) opens the AD panel, which drops down under it;
     click again, or minimize in the panel, folds it back into the icon.
   • A small gold dot = the AD said something you haven't seen.
   • A gentle pulse = it's listening/working.
   • An approval it needs while closed opens the panel (never hidden).
   Mic, send and expand live INSIDE the panel.
   ═══════════════════════════════════════════════════════════════ */

import { useEffect, useRef, useState } from 'react';
import { useADConversationStore, shownPending } from '@/stores/ad-conversation-store';
import { AssistantDirectorIcon } from '@/components/icons/AssistantDirectorIcon';

export function AssistantDirectorBar() {
    const overlayOpen = useADConversationStore((s) => s.overlayOpen);
    const openOverlay = useADConversationStore((s) => s.openOverlay);
    const closeOverlay = useADConversationStore((s) => s.closeOverlay);
    const turns = useADConversationStore((s) => s.turns);
    const busy = useADConversationStore((s) => s.busy);
    const streaming = useADConversationStore((s) => s.streaming);
    const pending = useADConversationStore(shownPending); // H3 KR4-9

    // Unread = the AD added a turn while the panel was closed.
    const seenRef = useRef(turns.length);
    const [unread, setUnread] = useState(false);
    useEffect(() => {
        if (overlayOpen) { seenRef.current = turns.length; setUnread(false); return; }
        if (turns.length > seenRef.current && turns[turns.length - 1]?.role !== 'user') setUnread(true);
        if (turns.length < seenRef.current) seenRef.current = turns.length; // thread cleared
    }, [turns, overlayOpen]);

    // An approval must never wait unseen behind a closed panel.
    useEffect(() => {
        if (pending && !overlayOpen) openOverlay('converse');
    }, [pending, overlayOpen, openOverlay]);

    // Ctrl/⌘+J toggles the AD from anywhere.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'j') {
                e.preventDefault();
                const s = useADConversationStore.getState();
                if (s.overlayOpen) s.closeOverlay(); else s.openOverlay('converse');
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    const working = busy || !!streaming;
    const label = overlayOpen ? 'Minimize the Assistant Director (Ctrl+J)' : 'Assistant Director (Ctrl+J)';

    // Static at rest; plays once per hover (the owner 2026-10-17: "static, then animate
    // once you move your mouse over, not moving the whole time").
    const [playing, setPlaying] = useState(false);
    const playTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const handleEnter = () => {
        setPlaying(true);
        if (playTimerRef.current) clearTimeout(playTimerRef.current);
        playTimerRef.current = setTimeout(() => setPlaying(false), 1500);
    };
    useEffect(() => () => { if (playTimerRef.current) clearTimeout(playTimerRef.current); }, []);

    return (
        <button
            id="ad-header-btn"
            className={`app-header-icon-btn ad-header-btn${overlayOpen ? ' app-header-icon-btn--on' : ''}${working ? ' is-working' : ''}`}
            onClick={() => (overlayOpen ? closeOverlay() : openOverlay('converse'))}
            onMouseEnter={handleEnter}
            title={label}
            aria-label={label}
            aria-pressed={overlayOpen}
        >
            <AssistantDirectorIcon size={15} playing={playing} />
            {unread && !overlayOpen && <span className="ad-header-dot" aria-label="New from the Assistant Director" />}
        </button>
    );
}
