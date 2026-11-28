'use client';

/* Live site: the "Create a free account" checkpoint the personal copy opens (owner 2026-11-27, school example: a
   shared computer already signed in must NOT drop the next person into someone's app). Signed out → the app's own
   sign-in / sign-up on "/" (?next= brings them back here). Signed in → "You're signed in as <email>" + That's me /
   Not you? (signs out → the sign-up). This page NEVER opens the app; it ends with "go back to your Story Town app".
   Lock: src/__tests__/personal-polish-lock.test.tsx. */

import { useEffect, useState } from 'react';
import StoryiEntranceArt from '@/components/StoryiEntranceArt';
import { PageLoader } from '@/components/ui/page-loader';
import { useAuth } from '@/lib/auth';
import { isPersonalMode } from '@/lib/personal-mode';
import { NEW_ACCOUNT_DONE, NEW_ACCOUNT_PATH } from '@/lib/personal-account/config';
import { bounceUrl, rememberReturnTo } from '@/lib/return-to';
import '@/styles/welcome.css';

export default function NewAccountPage() {
    const { user, loading, signOut } = useAuth();
    const [done, setDone] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const signedOut = !isPersonalMode() && !loading && !user;
    useEffect(() => {
        if (!signedOut) return;
        rememberReturnTo(NEW_ACCOUNT_PATH);   // Google's round trip drops ?next=; "/" reads this too
        window.location.replace(bounceUrl(NEW_ACCOUNT_PATH));
    }, [signedOut]);

    if (isPersonalMode()) return <main className="flex min-h-svh items-center justify-center p-6">This page belongs to the online Story Town.</main>;
    if (!user) return <PageLoader full label="Story Town" line="One moment…" />;
    const email = user.email ?? 'this account';
    return (
        <div className="welcome-environment welcome--visible" data-testid="new-account-checkpoint">
            <div className="welcome-grid" />
            <div className="welcome-content">
                <h1 className="storyi-visually-hidden">Story Town</h1>
                <StoryiEntranceArt label="Story Town" />
                <div className="welcome-auth-gate" style={{ maxWidth: 340 }}>
                    {done ? (
                        <p data-testid="new-account-done" style={{ fontSize: 15, lineHeight: 1.5, textAlign: 'center', color: 'var(--tc-tx-e2e8f0-70)' }}>{NEW_ACCOUNT_DONE}</p>
                    ) : (
                        <>
                            <p style={{ fontSize: 14, textAlign: 'center', color: 'var(--tc-tx-e2e8f0-70)' }}>
                                You&apos;re signed in as <strong data-testid="new-account-email">{email}</strong>.
                            </p>
                            <button className="welcome-google-btn" data-testid="new-account-me" onClick={() => setDone(true)}>
                                That&apos;s me — continue as {email}
                            </button>
                            <button type="button" className="welcome-email-toggle" data-testid="new-account-not-me"
                                onClick={async () => {
                                    setError(null);
                                    // Signed out → the effect above sends them to the sign-up.
                                    try { await signOut(); } catch (e) { setError(`Couldn't sign you out: ${(e as Error).message}`); }
                                }}>
                                Not you? Sign out and create a new account
                            </button>
                            {error && <p className="welcome-auth-error" role="alert">{error}</p>}
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
