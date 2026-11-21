'use client';

import { useState, useEffect, useCallback } from 'react';
import { getProviderConfig, saveProviderConfig } from '@/lib/providerStore';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { buildKeyBag } from '@/lib/ai/key-bag';
import { heldKeyKinds } from '@/lib/studio-bridge/key-access';
import '@/styles/key-gate.css';

/**
 * KeyGate — forced first-run onboarding shown when the user has NO API key.
 *
 * Hard gate: blocks the app until a key is saved. Walks the user through
 * getting a Google AI Studio key via a screenshot slideshow, opens
 * Google in a new tab (provider sites block iframe embedding), then lets
 * them paste the key back to unlock. Recommends billing-enabled keys.
 *
 * Dismisses itself when any provider key exists (re-checks on the
 * 'provider-keys-changed' event, so adding a key in Settings also unlocks).
 */

const GOOGLE_KEY_URL = 'https://aistudio.google.com/api-keys';
const DISMISS_KEY = 'storytown-keygate-dismissed';

/** Slides illustrating the Google AI Studio key flow.
 *  Images live in /public/onboarding. */
const SLIDES = [
    {
        img: '/onboarding/google-key-1.png',
        title: 'Click "Create API key"',
        body: 'Open Google AI Studio (button below) and sign in with any Google account. Then click "Create API key" in the top right.',
    },
    {
        img: '/onboarding/google-key-2.png',
        title: 'Name it and create',
        body: 'Give the key any name, leave the default project selected, and press "Create key".',
    },
    {
        img: '/onboarding/google-key-3.png',
        title: 'Copy your key',
        body: 'Your new key appears — click "Copy key".',
    },
    {
        img: '/onboarding/google-key-4.png',
        title: 'Enable billing (recommended)',
        body: 'Open Google Cloud billing and add a payment method. This unlocks the full experience — without it, models are slow and rate-limited. You pay Google directly, pennies per request.',
    },
    {
        img: '/onboarding/google-key-4.png',
        title: 'Paste it into Story Town',
        body: 'Come back here, paste the key below, and you\'re in. It\'s stored only in your browser — never on our servers.',
    },
];

/** Exported for unit tests (BRIDGE-S1d) — same check the gate uses at mount/on key change. */
export function hasAnyKey(): boolean {
    const bag = buildKeyBag(getProviderConfig() as unknown as Record<string, string | undefined>);
    return heldKeyKinds(bag).length > 0;
}

export default function KeyGate() {
    const [show, setShow] = useState(false);
    const [slide, setSlide] = useState(0);
    const [keyInput, setKeyInput] = useState('');
    const [error, setError] = useState('');

    // Decide visibility on mount + whenever keys change anywhere in the app.
    // Shows only when there's no key AND the user hasn't dismissed it (so people
    // who already have a key / know the app can close it and never get nagged).
    useEffect(() => {
        const check = () => {
            const dismissed = localStorage.getItem(DISMISS_KEY) === '1';
            setShow(!hasAnyKey() && !dismissed);
        };
        check();
        window.addEventListener('provider-keys-changed', check);
        return () => window.removeEventListener('provider-keys-changed', check);
    }, []);

    const dismiss = useCallback(() => {
        localStorage.setItem(DISMISS_KEY, '1');
        setShow(false);
    }, []);

    const saveKey = useCallback(() => {
        const k = keyInput.trim();
        if (k.length < 20) {
            setError('That doesn\'t look like a full key yet. Paste the whole thing.');
            return;
        }
        const cfg = getProviderConfig();
        saveProviderConfig({ ...cfg, googleKey: k }); // fires 'provider-keys-changed' → gate hides
    }, [keyInput]);

    if (!show) return null;

    const s = SLIDES[slide];
    const isLast = slide === SLIDES.length - 1;

    return (
        <div className="keygate-overlay">
            <div className="keygate-card">
                <button
                    type="button"
                    className="keygate-close"
                    aria-label="Close — I already have a key"
                    title="I already have a key"
                    onClick={dismiss}
                >
                    ×
                </button>
                <header className="keygate-head">
                    <h1 className="keygate-title">One key to begin</h1>
                    <p className="keygate-sub">
                        Story Town runs on your own API key — your keys, your costs, never ours.
                        Here&apos;s how to set up a Google key in a few minutes. We recommend enabling billing — it costs pennies per request.
                    </p>
                </header>

                {/* Slideshow */}
                <div className="keygate-slideshow">
                    <img className="keygate-shot" src={s.img} alt={s.title} draggable={false} />
                    <div className="keygate-step">
                        <span className="keygate-step__num">Step {slide + 1} of {SLIDES.length}</span>
                        <h2 className="keygate-step__title">{s.title}</h2>
                        <p className="keygate-step__body">{s.body}</p>
                    </div>

                    <div className="keygate-dots">
                        {SLIDES.map((_, i) => (
                            <button
                                key={i}
                                type="button"
                                className={`keygate-dot ${i === slide ? 'is-active' : ''}`}
                                aria-label={`Go to step ${i + 1}`}
                                onClick={() => setSlide(i)}
                            />
                        ))}
                    </div>

                    <div className="keygate-nav">
                        <button
                            type="button"
                            className="keygate-btn keygate-btn--ghost"
                            onClick={() => setSlide((i) => Math.max(0, i - 1))}
                            disabled={slide === 0}
                        >
                            Back
                        </button>
                        {!isLast ? (
                            <button
                                type="button"
                                className="keygate-btn keygate-btn--primary"
                                onClick={() => setSlide((i) => Math.min(SLIDES.length - 1, i + 1))}
                            >
                                Next
                            </button>
                        ) : (
                            <a
                                className="keygate-btn keygate-btn--primary"
                                href={GOOGLE_KEY_URL}
                                target="_blank"
                                rel="noopener noreferrer"
                            >
                                Open Google AI Studio ↗
                            </a>
                        )}
                    </div>
                </div>

                {/* Open-Google shortcut (always available) + paste box */}
                <div className="keygate-paste">
                    <a
                        className="keygate-open-link"
                        href={GOOGLE_KEY_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        Get my key on Google AI Studio ↗
                    </a>
                    <div className="keygate-paste__row">
                        <input
                            className="keygate-input"
                            type="password"
                            placeholder="Paste your key here"
                            value={keyInput}
                            onChange={(e) => { setKeyInput(e.target.value); setError(''); }}
                            onKeyDown={(e) => { if (e.key === 'Enter') saveKey(); }}
                            autoComplete="off"
                            spellCheck={false}
                        />
                        <button
                            type="button"
                            className="keygate-btn keygate-btn--primary"
                            onClick={saveKey}
                            disabled={!keyInput.trim()}
                        >
                            Save &amp; enter
                        </button>
                    </div>
                    {error && <p className="keygate-error">{error}</p>}
                </div>

                <button
                    type="button"
                    className="keygate-advanced"
                    onClick={() => usePipelineUIStore.getState().setShowSettings(true)}
                >
                    Prefer another provider? Add a key in Settings →
                </button>
            </div>
        </div>
    );
}
