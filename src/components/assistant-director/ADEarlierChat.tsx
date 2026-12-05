'use client';
/* ADEarlierChat — AD-M1: the top of the AD transcript.
   • "Show earlier messages · N more" (plain link): first draws the older entries this browser already
     holds, then loads 50 more at a time from the cloud, above, keeping the reader's place.
   • Entries loaded from the cloud are read-only (never resent to the AD); archived ones (a cleared chat)
     sit under an "Archived" divider.
   • The save-error line: the chat could not be saved to the account (the reason); the app keeps trying. */

import { useState } from 'react';
import { useADConversationStore, type ADTurn } from '@/stores/ad-conversation-store';
import { ADText } from './ADText';
import { LoadingLine } from '@/components/ui/loading-line';

/** The link text (the owner's minimal style). */
export function earlierLabel(more: number): string {
    return more > 0 ? `Show earlier messages · ${more} more` : 'Show earlier messages';
}

/** Earlier entries in order, with a divider before the archived block and after it (when the current chat follows). */
export function earlierRows(earlier: ADTurn[]): ({ kind: 'turn'; turn: ADTurn } | { kind: 'divider'; label: string })[] {
    const out: ({ kind: 'turn'; turn: ADTurn } | { kind: 'divider'; label: string })[] = [];
    let inArchive = false;
    for (const t of earlier) {
        if (t.hidden || t.step) continue;
        const archived = !!t.archivedAt;
        if (archived && !inArchive) out.push({ kind: 'divider', label: 'Archived' });
        if (!archived && inArchive) out.push({ kind: 'divider', label: 'Current chat' });
        inArchive = archived;
        out.push({ kind: 'turn', turn: t });
    }
    if (inArchive) out.push({ kind: 'divider', label: 'Current chat' });
    return out;
}

const divider: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--text-tertiary)',
    textTransform: 'uppercase', letterSpacing: '0.06em', margin: '6px 0',
};
const rule: React.CSSProperties = { flex: 1, height: 1, background: 'var(--border-subtle)' };

export function ADEarlierChat({ hiddenLocal, onShowLocal, transcriptEl, rowUser, rowAI }: {
    /** Older entries this browser holds but doesn't draw yet. */
    hiddenLocal: number;
    onShowLocal: () => void;
    transcriptEl: HTMLDivElement | null;
    rowUser: React.CSSProperties;
    rowAI: React.CSSProperties;
}) {
    const earlier = useADConversationStore((s) => s.earlier);
    const earlierMore = useADConversationStore((s) => s.earlierMore);
    const saveError = useADConversationStore((s) => s.chatSaveError);
    const projectId = useADConversationStore((s) => s.activeProjectId);
    const [loading, setLoading] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const more = hiddenLocal + earlierMore;

    const showMore = async () => {
        if (hiddenLocal > 0) { onShowLocal(); return; }
        if (!projectId || loading) return;
        const el = transcriptEl;
        const prevHeight = el?.scrollHeight ?? 0;
        const prevTop = el?.scrollTop ?? 0;
        setLoading(true); setLoadError(null);
        try {
            const { adChatCloud } = await import('@/lib/assistant-director/ad-chat-cloud');
            const cloud = adChatCloud();
            if (!cloud) throw new Error('the chat is not connected to your account');
            await cloud.loadEarlier(projectId);
            // Keep the reader's place: the new entries go above what they were reading.
            requestAnimationFrame(() => { if (el) el.scrollTop = prevTop + (el.scrollHeight - prevHeight); });
        } catch (e) {
            setLoadError(`Earlier messages could not be loaded (${e instanceof Error ? e.message : String(e)}).`);
        } finally {
            setLoading(false);
        }
    };

    return (
        <>
            {saveError && (
                <div className="ad-save-error" role="alert" style={{ fontSize: 12, color: 'var(--accent-red)', padding: '4px 0' }}>
                    Not saved to your account yet ({saveError}). It stays in this browser and the app keeps trying.
                </div>
            )}
            {more > 0 && (
                <button type="button" className="ad-earlier" onClick={() => void showMore()} disabled={loading}>
                    {loading ? <LoadingLine text="Loading earlier messages…" /> : earlierLabel(more)}
                </button>
            )}
            {loadError && <div role="alert" style={{ fontSize: 12, color: 'var(--accent-red)' }}>{loadError}</div>}
            {earlierRows(earlier).map((r) => r.kind === 'divider' ? (
                <div key={`d-${r.label}`} style={divider}><span style={rule} />{r.label}<span style={rule} /></div>
            ) : (
                <div key={`e-${r.turn.seq}`} style={r.turn.role === 'user' ? rowUser : rowAI}>
                    <div className={r.turn.role === 'user' ? 'ad-you' : 'ad-say'}>
                        {r.turn.role === 'assistant' ? <ADText text={r.turn.content} /> : r.turn.content}
                        {r.turn.action && <div style={{ fontSize: 12, opacity: 0.8 }}>{r.turn.action.ok ? '✓ ' : '✕ '}{r.turn.action.message}</div>}
                    </div>
                </div>
            ))}
        </>
    );
}
