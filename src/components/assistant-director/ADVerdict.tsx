'use client';

/* ═══════════════════════════════════════════════════════════════
   ADVerdict — "Good / Not right + why" on one AD reply
   ───────────────────────────────────────────────────────────────
   Research zone (docs/research/environment-spec.md §5): the director's
   teaching moment. Two quiet icon buttons under an AD reply; picking
   one opens ONE inline line ("Why? — one sentence, optional") right
   there, never a pop-up. Enter saves, Esc keeps the verdict without a
   reason. Shown only while the AD record is on (the research account).
   The verdict is linked to the recorded reply by id (recId).
   ═══════════════════════════════════════════════════════════════ */

import { useState } from 'react';
import { ThumbsUp, ThumbsDown } from 'lucide-react';
import { recordAD } from '@/lib/assistant-director/ad-recorder';
import { noteADMetric, flushADMetrics } from '@/lib/assistant-director/ad-metrics';
import { useADConversationStore } from '@/stores/ad-conversation-store';

type Value = 'good' | 'wrong';

export function ADVerdict({ index, recId, replyText, verdict }: {
    index: number;
    recId: string;
    replyText: string;
    verdict?: { value: Value; why?: string };
}) {
    const setVerdict = useADConversationStore((s) => s.setVerdict);
    const [asking, setAsking] = useState<Value | null>(null);
    const [why, setWhy] = useState('');

    const save = (value: Value, reason: string) => {
        const text = reason.trim().slice(0, 1000);
        recordAD('verdict', {
            reply: recId,
            value,
            why: text || null,
            replyHead: replyText.slice(0, 200),
            ...(verdict ? { replaces: verdict } : {}),
        });
        setVerdict(index, { value, ...(text ? { why: text } : {}) });
        // AD-O1a: the verdict as a number (good yes/no) — never the why, never the reply.
        if (noteADMetric('verdict', { good: value === 'good' }, null)) void flushADMetrics();
        setAsking(null);
        setWhy('');
    };

    const pick = (value: Value) => {
        setAsking(value);
        setWhy(verdict?.value === value ? verdict.why ?? '' : '');
    };

    return (
        <div className="ad-verdict">
            <div className="ad-verdict-row">
                <button
                    type="button"
                    className={`ad-icon-btn ad-verdict-btn${verdict?.value === 'good' ? ' is-good' : ''}`}
                    aria-label="Good"
                    aria-pressed={verdict?.value === 'good'}
                    title="Good"
                    onClick={() => pick('good')}
                >
                    <ThumbsUp size={14} />
                </button>
                <button
                    type="button"
                    className={`ad-icon-btn ad-verdict-btn${verdict?.value === 'wrong' ? ' is-wrong' : ''}`}
                    aria-label="Not right"
                    aria-pressed={verdict?.value === 'wrong'}
                    title="Not right"
                    onClick={() => pick('wrong')}
                >
                    <ThumbsDown size={14} />
                </button>
                {verdict?.why && !asking && <span className="ad-verdict-why">“{verdict.why}”</span>}
            </div>
            {asking && (
                <input
                    className="ad-verdict-input"
                    autoFocus
                    value={why}
                    maxLength={1000}
                    placeholder={asking === 'good' ? 'Why? What made it right — one sentence (optional)' : 'Why? What was off — one sentence (optional)'}
                    aria-label="Why"
                    onChange={(e) => setWhy(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') { e.preventDefault(); save(asking, why); }
                        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); save(asking, ''); }
                    }}
                    onBlur={() => save(asking, why)}
                />
            )}
        </div>
    );
}
