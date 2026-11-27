'use client';

/**
 * SafariSoftStop — owner-approved "use Chrome" note on the sign-in page, desktop Safari only.
 * Sits where the sign-in buttons go, in the page's own style (same classes as Continue with Google /
 * Use email instead — owner wants it to match, not a separate card). Informative, never a lock:
 * "Continue anyway" brings the sign-in buttons back and is remembered (localStorage).
 * Not on iPhone/iPad (every browser there is Safari underneath; the phone is a supported companion view).
 */

import React, { useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { isSafari } from '@/components/StoryiEntranceArt';

const KEY = 'storytown.safariSoftStop.dismissed';

function isDesktopSafari(): boolean {
    // iPadOS pretends to be a Mac: touch points give it away.
    return isSafari() && !/iP(hone|ad|od)/.test(navigator.userAgent) && navigator.maxTouchPoints <= 1;
}

/** [show the soft stop?, continue anyway] */
export function useSafariSoftStop(): [boolean, () => void] {
    const [show, setShow] = useState(false);
    useEffect(() => {
        let dismissed = false;
        try { dismissed = localStorage.getItem(KEY) === '1'; } catch { /* storage blocked: just show it */ }
        setShow(!dismissed && isDesktopSafari());
    }, []);
    const dismiss = () => {
        setShow(false);
        try { localStorage.setItem(KEY, '1'); } catch { /* storage blocked: closes for this visit only */ }
    };
    return [show, dismiss];
}

export default function SafariSoftStop({ onContinue }: { onContinue: () => void }) {
    const { t } = useI18n();
    return (
        <div className="welcome-auth-gate">
            <p className="welcome-safari-note">{t('welcome.safari.note')}</p>
            <button className="welcome-google-btn" onClick={onContinue}>{t('welcome.safari.continue')}</button>
            <div className="welcome-auth-divider"><span>{t('auth.or')}</span></div>
            <a className="welcome-email-toggle welcome-safari-chrome" href="https://www.google.com/chrome/" target="_blank" rel="noopener noreferrer">
                {t('welcome.safari.getChrome')}
            </a>
        </div>
    );
}
