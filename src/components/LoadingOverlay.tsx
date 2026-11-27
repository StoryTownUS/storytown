'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { RippleCircles } from '@/components/ripple-circles';
import { getLoadingJokes } from '@/lib/loading-jokes';
import { useI18n } from '@/lib/i18n';

interface LoadingOverlayProps {
    /** Whether the overlay is visible */
    visible: boolean;
    /** Short message — keep under 6 words */
    message?: string;
    /** Optional sub-message — overrides joke rotation when provided */
    subMessage?: string;
    /** overlay = full-screen backdrop (portal to body), inline = inside parent */
    mode?: 'overlay' | 'inline';
}

const MIN_DISPLAY_MS = 2500;

/**
 * Reusable loading overlay with Ripple Circles animation
 * and rotating film jokes as sub-messages.
 *
 * - Overlay mode: portals to document.body with full-screen glassmorphism.
 *   Minimum 2.5s display time so the transition feels intentional.
 * - Inline mode: renders in place, no portal, for use inside panels/cards.
 * - Jokes rotate every 6s with crossfade.
 * - If subMessage is provided, jokes are suppressed.
 */
export default function LoadingOverlay({
    visible,
    message = 'Loading...',
    subMessage,
    mode = 'overlay',
}: LoadingOverlayProps) {
    const [showOverlay, setShowOverlay] = useState(false);
    const [isExiting, setIsExiting] = useState(false);
    const showTimeRef = useRef<number>(0);

    // Locale-aware joke selection
    const { locale } = useI18n();
    const jokes = useMemo(() => getLoadingJokes(locale), [locale]);

    // Joke rotation state
    const [jokeIndex, setJokeIndex] = useState(
        () => Math.floor(Math.random() * jokes.length)
    );
    const [fade, setFade] = useState(true);

    // ── Show / hide with minimum display time ──
    useEffect(() => {
        if (visible) {
            setShowOverlay(true);
            setIsExiting(false);
            showTimeRef.current = Date.now();
        } else if (showOverlay) {
            const elapsed = Date.now() - showTimeRef.current;
            const remaining = Math.max(0, MIN_DISPLAY_MS - elapsed);

            const exitTimer = setTimeout(() => {
                setIsExiting(true);
                // After fade-out animation completes, remove from DOM
                const removeTimer = setTimeout(() => {
                    setShowOverlay(false);
                    setIsExiting(false);
                }, 300); // matches fade-out animation duration
                return () => clearTimeout(removeTimer);
            }, remaining);

            return () => clearTimeout(exitTimer);
        }
    }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── Scroll lock while overlay is active ──
    useEffect(() => {
        if (showOverlay && mode === 'overlay') {
            document.body.style.overflow = 'hidden';
            return () => { document.body.style.overflow = ''; };
        }
    }, [showOverlay, mode]);

    // ── Joke rotation ──
    useEffect(() => {
        if (!showOverlay || subMessage) return;
        const interval = setInterval(() => {
            setFade(false);
            setTimeout(() => {
                setJokeIndex((prev) => (prev + 1) % jokes.length);
                setFade(true);
            }, 300);
        }, 12000);
        return () => clearInterval(interval);
    }, [showOverlay, subMessage, jokes]);

    if (!showOverlay) return null;

    const content = (
        <div className="lo-content">
            <RippleCircles />
            {message && <p className="lo-message">{message}</p>}
            <p className={`lo-joke ${fade ? 'lo-joke-in' : 'lo-joke-out'}`}>
                {subMessage ?? jokes[jokeIndex % jokes.length]}
            </p>
        </div>
    );

    // Inline mode — no portal, no backdrop
    if (mode === 'inline') {
        return <div className="lo-inline">{content}</div>;
    }

    // Overlay mode — portal to document.body, escapes any stacking context
    const overlayEl = (
        <div className={`lo-backdrop ${isExiting ? 'lo-exiting' : ''}`}>
            {content}
        </div>
    );

    return createPortal(overlayEl, document.body);
}
