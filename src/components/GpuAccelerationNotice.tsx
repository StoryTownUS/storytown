'use client';

/**
 * GPU Acceleration Warning Notice
 * Shows when browser hardware graphics acceleration is detected as OFF
 * Dismissible with 7-day localStorage persistence
 */

import { useEffect, useState, useCallback } from 'react';
import './gpu-acceleration-notice.css';
import { 
    checkGraphicsAcceleration, 
    isGpuWarningDismissed, 
    dismissGpuWarning,
    copySettingsUrlToClipboard,
    CHROME_SETTINGS_URL 
} from '@/lib/gpu-check';

// Honest wording (owner 2026-11-13): the app can only see that the browser is NOT drawing with a graphics chip right now.
// That is either the setting being off OR the browser's graphics having crashed and fallen back to software — say both.
const NOTICE_TEXT = 'Your browser is drawing without its graphics chip right now — video will play choppy. Restart the browser; if this comes back, check its graphics setting.';
const ACTION_TEXT = 'Check the setting';
/** How often the banner checks again (it also checks when the window gets focus) — it hides itself when graphics are back. */
const RECHECK_MS = 60_000;
// Browsers never let a website open their own settings page, so we copy the address instead — and say so.
const COPIED_TEXT = 'Settings address copied. Open a new tab, paste it, switch on "Use graphics acceleration when available", then Relaunch.';

export function GpuAccelerationNotice() {
    const [showNotice, setShowNotice] = useState(false);
    const [copied, setCopied] = useState(false);
    const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);

    useEffect(() => {
        // Check on mount (client-side only)
        if (typeof window === 'undefined') {
            return;
        }

        // Don't show on mobile (detection unreliable + different settings path)
        const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
            navigator.userAgent
        );
        if (isMobile) {
            return;
        }

        // Check if already dismissed
        if (isGpuWarningDismissed()) {
            return;
        }

        // Check now, then again every minute and on focus: a crash can turn graphics off mid-session, and a restart
        // brings them back — the banner follows what is true NOW, never a one-time reading.
        const check = () => { if (!isGpuWarningDismissed()) setShowNotice(checkGraphicsAcceleration().isOff); };
        check();
        const timer = window.setInterval(check, RECHECK_MS);
        window.addEventListener('focus', check);
        return () => { window.clearInterval(timer); window.removeEventListener('focus', check); };
    }, []);

    const handleDismiss = useCallback(() => {
        dismissGpuWarning();
        setShowNotice(false);
    }, []);

    const handleTurnOn = useCallback(async () => {
        const result = await copySettingsUrlToClipboard();
        if (result.success) {
            setCopied(true);
            // Reset copied state after 5 seconds
            setTimeout(() => setCopied(false), 5000);
        } else {
            // Show fallback URL
            setFallbackUrl(result.fallbackUrl || CHROME_SETTINGS_URL);
        }
    }, []);

    if (!showNotice) {
        return null;
    }

    return (
        <div className="gpu-acceleration-notice" role="status">
            <span className="gpu-acceleration-notice__dot" aria-hidden="true" />
            <span className="gpu-acceleration-notice__text">
                {NOTICE_TEXT}
            </span>
            
            {!copied && !fallbackUrl && (
                <button 
                    className="gpu-acceleration-notice__action"
                    onClick={handleTurnOn}
                    type="button"
                >
                    {ACTION_TEXT}
                </button>
            )}

            {copied && !fallbackUrl && (
                <span className="gpu-acceleration-notice__feedback gpu-acceleration-notice__feedback--success">
                    {COPIED_TEXT}
                </span>
            )}

            {fallbackUrl && (
                <span className="gpu-acceleration-notice__feedback">
                    Open a new tab, paste <code className="gpu-acceleration-notice__url">{fallbackUrl}</code>, switch on &quot;Use graphics acceleration when available&quot;, then Relaunch.
                </span>
            )}

            <button
                className="gpu-acceleration-notice__dismiss"
                onClick={handleDismiss}
                type="button"
                aria-label="Dismiss warning"
                title="Dismiss for 7 days"
            >
                ×
            </button>
        </div>
    );
}

export default GpuAccelerationNotice;
