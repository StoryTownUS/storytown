/* ─── FreeTierNotice — Banner + Badge for free Google key users ─── */
/* Shows when tier === 'free'. Free keys work but are slow and limited.
 * Banner: dismissible nudge toward billing. Shown once per session.
 * Badge: persistent small indicator near brain/provider UI.
 * "I enabled billing — recheck" button forces re-probe.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { getGoogleKeyTier, resetGoogleTier } from '@/lib/providerStore';

// ═══════════════════════════════════════════════
// ▸ FreeTierBanner — Dismissible notice
// ═══════════════════════════════════════════════

export function FreeTierBanner() {
    const [tier, setTier] = useState<'free' | 'paid' | 'unknown'>('unknown');
    const [dismissed, setDismissed] = useState(false);
    const [rechecking, setRechecking] = useState(false);

    useEffect(() => {
        setTier(getGoogleKeyTier());

        const handler = (e: Event) => {
            const detail = (e as CustomEvent).detail;
            setTier(detail?.tier || 'unknown');
            if (detail?.tier === 'paid') setDismissed(false); // re-show if upgraded
        };
        window.addEventListener('google-tier-changed', handler);
        return () => window.removeEventListener('google-tier-changed', handler);
    }, []);

    const handleRecheck = useCallback(() => {
        setRechecking(true);
        resetGoogleTier();
        setDismissed(true);
        // The next API call will re-probe automatically
        setTimeout(() => setRechecking(false), 1000);
    }, []);

    if (tier !== 'free' || dismissed) return null;

    return (
        <div
            id="free-tier-banner"
            style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
                padding: '12px 16px',
                margin: '0 0 12px 0',
                borderRadius: '10px',
                background: 'linear-gradient(135deg, hsla(45, 90%, 55%, 0.12), hsla(35, 80%, 50%, 0.08))',
                border: '1px solid hsla(45, 70%, 50%, 0.25)',
                fontSize: '13px',
                lineHeight: '1.5',
                color: 'var(--color-text-secondary, #b0b0b0)',
            }}
        >
            <span style={{ fontSize: '18px', flexShrink: 0 }}>⚡</span>
            <div style={{ flex: 1 }}>
                <strong style={{ color: 'var(--color-text-primary, #e0e0e0)' }}>
                    Free Google keys are slow and limited.
                </strong>{' '}
                Your key works, but models are rate-limited, quality is turned down,
                and video (Veo) isn&apos;t available. Set up billing for the full experience —
                it costs pennies per request. You pay Google directly; Story Town never takes a cut.{' '}
                <a
                    href="https://console.cloud.google.com/billing"
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                        color: 'hsla(45, 80%, 60%, 1)',
                        textDecoration: 'underline',
                        textUnderlineOffset: '2px',
                    }}
                >
                    Set up billing →
                </a>
            </div>
            <div style={{ display: 'flex', gap: '6px', flexShrink: 0, alignItems: 'center' }}>
                <button
                    onClick={handleRecheck}
                    disabled={rechecking}
                    style={{
                        padding: '4px 10px',
                        borderRadius: '6px',
                        border: '1px solid hsla(45, 60%, 50%, 0.3)',
                        background: 'hsla(45, 60%, 50%, 0.1)',
                        color: 'hsla(45, 80%, 65%, 1)',
                        fontSize: '12px',
                        cursor: rechecking ? 'wait' : 'pointer',
                        whiteSpace: 'nowrap',
                    }}
                >
                    {rechecking ? 'Rechecking…' : 'I enabled billing — recheck'}
                </button>
                <button
                    onClick={() => setDismissed(true)}
                    aria-label="Dismiss"
                    style={{
                        padding: '2px 6px',
                        borderRadius: '4px',
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--color-text-tertiary, #888)',
                        fontSize: '16px',
                        cursor: 'pointer',
                        lineHeight: 1,
                    }}
                >
                    ×
                </button>
            </div>
        </div>
    );
}

// ═══════════════════════════════════════════════
// ▸ FreeTierBadge — Persistent small indicator
// ═══════════════════════════════════════════════

export function FreeTierBadge() {
    const [tier, setTier] = useState<'free' | 'paid' | 'unknown'>('unknown');

    useEffect(() => {
        setTier(getGoogleKeyTier());

        const handler = (e: Event) => {
            const detail = (e as CustomEvent).detail;
            setTier(detail?.tier || 'unknown');
        };
        window.addEventListener('google-tier-changed', handler);
        return () => window.removeEventListener('google-tier-changed', handler);
    }, []);

    if (tier !== 'free') return null;

    return (
        <span
            id="free-tier-badge"
            title="Free Google key — slow and rate-limited. Enable billing for the full experience."
            style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '2px 8px',
                borderRadius: '10px',
                background: 'hsla(45, 80%, 55%, 0.15)',
                border: '1px solid hsla(45, 70%, 50%, 0.25)',
                fontSize: '11px',
                fontWeight: 500,
                color: 'hsla(45, 80%, 65%, 1)',
                lineHeight: '18px',
                whiteSpace: 'nowrap',
                cursor: 'help',
            }}
        >
            ⚡ Free models
        </span>
    );
}
