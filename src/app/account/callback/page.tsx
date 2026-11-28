'use client';

/* The personal copy's sign-in return (lib/personal-account): Story Town sends this window back here with ?code=&state=.
   Exchanged, kept on this computer, then the app opens. A failure says why and offers to try again. */

import { useEffect, useRef, useState } from 'react';
import { finishSignIn } from '@/lib/personal-account/account';
import { recordLicence } from '@/lib/personal-account/licence';
import { isPersonalMode } from '@/lib/personal-mode';
import { goSignIn } from '@/components/personal-account/PersonalAccountGate';
import { useErrorLogStore } from '@/stores/error-log-store';
import { PageLoader } from '@/components/ui/page-loader';
import '@/styles/welcome.css';

export default function AccountCallbackPage() {
    const [error, setError] = useState<string | null>(null);
    const ran = useRef(false);
    useEffect(() => {
        if (ran.current || !isPersonalMode()) return;
        ran.current = true;
        finishSignIn(window.location.search)
            // The licence tick goes on the account now; a failure stays local (Settings says so) and never blocks.
            .then(() => recordLicence())
            .then(() => window.location.replace('/'))
            .catch(err => {
                const msg = (err as Error).message;
                setError(msg);
                useErrorLogStore.getState().log("Story Town sign-in wasn't finished", msg, 'Account', 'error');
            });
    }, []);
    // Waiting = the horse (owner 2026-11-27: "that little loading screen of the orange horse").
    if (isPersonalMode() && !error) return <PageLoader full label="Story Town" line="Signing you in…" />;
    return (
        <div className="welcome-environment welcome--visible">
            <div className="welcome-content">
                <div className="welcome-auth-gate">
                    {!isPersonalMode() ? <p className="welcome-tagline">This page is for the personal copy of Story Town.</p>
                        : error ? (
                            <>
                                <p className="welcome-auth-error" role="alert" data-testid="personal-callback-error">{error}</p>
                                <button className="welcome-google-btn" onClick={async () => setError(await goSignIn())}>Try again</button>
                            </>
                        ) : null}
                </div>
            </div>
        </div>
    );
}
