'use client';

/* The personal copy's first launch (owner 2026-11-24): ONE free Story Town sign-in, once, with the licence tick
   (owner 2026-11-26: "I agree to the Story Town Community License" — Sign in / Create account stay off until ticked).
   The welcome page's own look (welcome.css). After the first sign-in the sign-in never shows again — not after Sign
   out, not offline, not when our server is down (lib/personal-account: never locks anyone out of their own work).
   A new LICENCE_VERSION asks for the tick only (no sign-in, no network). The live site never renders it. */

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import StoryiEntranceArt from '@/components/StoryiEntranceArt';
import { isPersonalMode } from '@/lib/personal-mode';
import { everSignedIn, startSignIn } from '@/lib/personal-account/account';
import { accountUrl, CALLBACK_PATH, LICENCE_NAME } from '@/lib/personal-account/config';
import { agreeLicence, LICENCE_ROUTE, needsLicenceTick, recordLicence } from '@/lib/personal-account/licence';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useErrorLogStore } from '@/stores/error-log-store';
import UpdateNotice from './UpdateNotice';
import '@/styles/welcome.css';

export const FIRST_LAUNCH_LINE = 'Your work stays on this computer. The account is used for your proof of authorship and for updates — it records which version you run and the last day you opened Story Town.';

/** Sends this window to the Story Town sign-in. Returns the plain reason when it can't (shown + Bell). */
export async function goSignIn(): Promise<string | null> {
    try {
        window.location.assign(await startSignIn());
        return null;
    } catch (err) {
        const msg = (err as Error).message;
        useErrorLogStore.getState().log("Story Town sign-in couldn't start", msg, 'Account', 'error');
        return msg;
    }
}

/** The licence, read-only, in a dialog (the copy's own LICENSE through LICENCE_ROUTE). */
function LicenceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
    const [text, setText] = useState<string | null>(null);
    useEffect(() => {
        if (!open || text) return;
        fetch(LICENCE_ROUTE).then(async r => setText(r.ok ? await r.text() : `The licence couldn't be shown (${(await r.json().catch(() => ({})) as { error?: string }).error ?? r.status}). It is the LICENSE file in this copy's folder.`))
            .catch(err => setText(`The licence couldn't be shown (${(err as Error).message}). It is the LICENSE file in this copy's folder.`));
    }, [open, text]);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            {/* above the welcome screen (welcome.css z 99998); the overlay stays under it — the screen behind is inert anyway */}
            <DialogContent className="max-w-3xl z-[99999]" data-testid="personal-licence-dialog">
                <DialogHeader><DialogTitle>{LICENCE_NAME}</DialogTitle></DialogHeader>
                <DialogBody>
                    <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap text-[12px] leading-relaxed" data-testid="personal-licence-text">{text ?? 'Loading…'}</pre>
                </DialogBody>
            </DialogContent>
        </Dialog>
    );
}

/** "I agree to the Story Town Community License" — the name opens the licence. */
function LicenceTick({ agreed, setAgreed }: { agreed: boolean; setAgreed: (v: boolean) => void }) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--tc-tx-e2e8f0-70)' }}>
                <Checkbox checked={agreed} onCheckedChange={v => setAgreed(v === true)} data-testid="personal-licence-tick" />
                <span style={{ whiteSpace: 'nowrap' }}>I agree to the{' '}
                    <button type="button" className="welcome-email-toggle" style={{ padding: 0, fontSize: 'inherit' }} data-testid="personal-licence-open"
                        onClick={e => { e.preventDefault(); setOpen(true); }}>{LICENCE_NAME}</button>
                </span>
            </label>
            <LicenceDialog open={open} onOpenChange={setOpen} />
        </>
    );
}

export function FirstLaunchScreen() {
    const [error, setError] = useState<string | null>(null);
    const [agreed, setAgreed] = useState(false);
    return (
        <div className="welcome-environment welcome--visible" data-testid="personal-first-launch">
            <div className="welcome-grid" />
            <div className="welcome-content">
                <h1 className="storyi-visually-hidden">Story Town</h1>
                <StoryiEntranceArt label="Story Town" />
                <div className="welcome-auth-gate">
                    <LicenceTick agreed={agreed} setAgreed={setAgreed} />
                    {/* The tick is kept the moment they go to sign in; the callback puts it on the account. */}
                    <button className="welcome-google-btn" data-testid="personal-sign-in" disabled={!agreed} style={agreed ? undefined : { opacity: 0.4, cursor: 'not-allowed' }}
                        onClick={async () => { agreeLicence(); setError(await goSignIn()); }}>
                        Sign in with Story Town (free)
                    </button>
                    <button type="button" className="welcome-email-toggle" data-testid="personal-create-account" disabled={!agreed} style={agreed ? undefined : { opacity: 0.4, cursor: 'not-allowed' }}
                        onClick={() => { agreeLicence(); window.open(accountUrl(), '_blank', 'noreferrer'); }}>
                        Create a free account
                    </button>
                    {error && <p className="welcome-auth-error" role="alert">{error}</p>}
                    <p style={{ fontSize: 12, lineHeight: 1.5, textAlign: 'center', color: 'var(--tc-tx-94a3b8-50)' }}>{FIRST_LAUNCH_LINE}</p>
                </div>
            </div>
        </div>
    );
}

/** Signed in before, but the licence changed (or was never ticked here): just the tick, no sign-in, no network. */
export function LicenceAgainScreen({ onDone }: { onDone: () => void }) {
    const [agreed, setAgreed] = useState(false);
    return (
        <div className="welcome-environment welcome--visible" data-testid="personal-licence-again">
            <div className="welcome-grid" />
            <div className="welcome-content">
                <StoryiEntranceArt label="Story Town" />
                <div className="welcome-auth-gate">
                    <p style={{ fontSize: 13, textAlign: 'center', color: 'var(--tc-tx-e2e8f0-70)' }}>The {LICENCE_NAME} has a new version.</p>
                    <LicenceTick agreed={agreed} setAgreed={setAgreed} />
                    <button className="welcome-google-btn" data-testid="personal-licence-continue" disabled={!agreed} style={agreed ? undefined : { opacity: 0.4, cursor: 'not-allowed' }}
                        onClick={() => { agreeLicence(); void recordLicence(); onDone(); }}>
                        Continue
                    </button>
                </div>
            </div>
        </div>
    );
}

export default function PersonalAccountGate({ children }: { children: React.ReactNode }) {
    const path = usePathname();
    // Decided after mount (localStorage); the live site and a copy signed in once never wait on it.
    const [needs, setNeeds] = useState<'sign-in' | 'licence' | false | null>(isPersonalMode() ? null : false);
    useEffect(() => {
        if (!isPersonalMode()) return;
        const n = !everSignedIn() ? 'sign-in' : needsLicenceTick() ? 'licence' : false;
        setNeeds(n);
        // Every launch: an agreement not on the account yet is retried (offline → stays local, app opens anyway).
        if (!n) void recordLicence();
    }, []);
    // The update line sits next to the app (personal copy only; it checks once per launch and never blocks).
    if (needs === false || path === CALLBACK_PATH) return <>{children}{isPersonalMode() && <UpdateNotice />}</>;
    if (needs === null) return null;
    return needs === 'sign-in' ? <FirstLaunchScreen /> : <LicenceAgainScreen onDone={() => setNeeds(false)} />;
}
