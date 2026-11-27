/* ═══════════════════════════════════════════════════════════════
   STEP 7: the Storyboard card's "Blocking" line. What's shown is what's sent: it prints
   shotPictureWords(shotId).promptText, the SAME call the render makes (button and AD),
   word for word. Nothing for a shot with no coverage, so the card looks as before.
   A moving shot says its picture is the first frame. The last frame is kept for later
   (Muybridge) and is not shown as sent.

   t_06153ebc: + the "Sent:" line — exactly the pictures the request carries, in order
   ("background North (85mm crop) + Conductor"), read from shotSentRefs (the SAME call
   the render makes). A stale crop is named loudly. Nothing for a shot that sends no
   extra references beyond the words.

   Job 26: the card folds "Blocking" and "Sent / Not sent" separately. `useShotBlocking`
   is the one read (the card uses it for the folded rows' orange warnings and passes it
   back in as `read`, so it is computed once); `part` picks which lines to print.
   ═══════════════════════════════════════════════════════════════ */

import React from 'react';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { shotPictureWords } from './coverage-actions';
import { shotSentRefs } from '@/lib/coverage/shot-references';

export type ShotBlockingRead = { text: string; notSent: string; sent: string; stale: string } | { error: string } | null;
export type ShotBlockingPart = 'all' | 'blocking' | 'sent';

/** The one read: Blocking words + Sent / Not sent, from the SAME calls the render makes. */
export function useShotBlocking(shotId: string | null | undefined): ShotBlockingRead {
    // Re-read whenever the project or the script changes (shotPictureWords reads both stores).
    const project = useProjectStore((s) => s.project);
    const lines = useScreenplayStore((s) => s.document?.lines);
    return React.useMemo((): ShotBlockingRead => {
        try {
            const r = shotPictureWords(shotId);
            const s = shotSentRefs(shotId);
            const sent = s && s.refs.length > 0 ? `Sent: ${s.words}` : '';
            const stale = s?.staleWords ?? '';
            if (!r && !sent && !stale) return null;
            const out = { text: r?.promptText ?? '', notSent: r?.missingText ?? '', sent, stale };
            if (!out.text && !out.notSent && !out.sent && !out.stale) return null;
            return out;
        } catch (e) {
            // loud: the render warns too, and this card says it out loud instead of hiding the line
            return { error: e instanceof Error ? e.message : String(e) };
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [shotId, project, lines]);
}

function ShotBlockingLines({ read, hasDescription, part }: { read: ShotBlockingRead; hasDescription?: boolean; part: ShotBlockingPart }) {
    if (!read) return null;
    const box: React.CSSProperties = { marginTop: 4, fontSize: 11, lineHeight: 1.45, opacity: 0.85 };
    if ('error' in read) {
        if (part === 'sent') return null;
        return <div className="vpb-blocking-words" style={{ ...box, color: '#e8a84c' }}>Blocking can&apos;t be read: {read.error}</div>;
    }
    const showBlocking = part !== 'sent' && !!read.text;
    const showSent = part !== 'blocking' && !!(read.sent || read.stale || read.notSent);
    if (!showBlocking && !showSent) return null;
    return (
        <div className="vpb-blocking-words" style={box} title="The words and pictures from Coverage that go with this picture, exactly as sent">
            {showBlocking && (part === 'blocking'
                ? <div>{read.text}</div>
                : <div><span style={{ opacity: 0.7 }}>Blocking {hasDescription ? '(facts for the description): ' : '(sent to the image model): '}</span>{read.text}</div>)}
            {showSent && read.sent && <div><span style={{ opacity: 0.7 }}>{read.sent}</span></div>}
            {showSent && read.stale && <div style={{ color: '#e8a84c' }} data-bg-crop-stale="">Not sent: {read.stale}</div>}
            {showSent && read.notSent && <div style={{ color: '#e8a84c' }}>Not sent: {read.notSent.replace(/^Coverage:\s*/, '')}</div>}
        </div>
    );
}

/** Self-reading (no `read`) or fed by the card's `useShotBlocking` (Job 26 folds). */
export default function ShotBlockingWords({ shotId, hasDescription, part = 'all', read }: {
    shotId: string | null | undefined; hasDescription?: boolean; part?: ShotBlockingPart; read?: ShotBlockingRead;
}) {
    if (read !== undefined) return <ShotBlockingLines read={read} hasDescription={hasDescription} part={part} />;
    return <SelfRead shotId={shotId} hasDescription={hasDescription} part={part} />;
}

function SelfRead({ shotId, hasDescription, part }: { shotId: string | null | undefined; hasDescription?: boolean; part: ShotBlockingPart }) {
    const read = useShotBlocking(shotId);
    return <ShotBlockingLines read={read} hasDescription={hasDescription} part={part} />;
}
