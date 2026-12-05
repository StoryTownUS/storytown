'use client';

/* The personal copy's first launch (owner 2026-11-24): ONE free Story Town sign-in, once, with the licence tick
   (owner 2026-11-26: "I agree to the Story Town Community License" — Sign in / Create account stay off until ticked).
   The welcome page's own look (welcome.css). After the first sign-in the sign-in never shows again — not after Sign
   out, not offline, not when our server is down (lib/personal-account: never locks anyone out of their own work).
   A new LICENCE_VERSION asks for the tick only (no sign-in, no network). The live site never renders it. */

import { MUST_STAY_LINE } from '@/lib/credits';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import StoryiEntranceArt from '@/components/StoryiEntranceArt';
import { isPersonalMode } from '@/lib/personal-mode';
import { personalScopeProblem } from '@/lib/user-storage';
import { hasAccount, startSignIn } from '@/lib/personal-account/account';
import { accountUrl, CALLBACK_PATH, LICENCE_NAME, NEW_ACCOUNT_PATH } from '@/lib/personal-account/config';
import { agreeLicence, LICENCE_ROUTE, needsLicenceTick, recordLicence } from '@/lib/personal-account/licence';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useErrorLogStore } from '@/stores/error-log-store';
import { PageLoader } from '@/components/ui/page-loader';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import { HoverCard as HoverCardPrimitive } from 'radix-ui';
import '@/styles/welcome.css';
import { LoadingLine } from '@/components/ui/loading-line';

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
                    <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap text-[12px] leading-relaxed" data-testid="personal-licence-text">{text ?? <LoadingLine />}</pre>
                </DialogBody>
            </DialogContent>
        </Dialog>
    );
}

/** "I agree to the Story Town Community License" — the name opens the licence. */
/** The licence in short (owner 2026-11-27: shown on hover over "I agree", not as text under the buttons).
 *  The full text is one click away (the licence name). Wording mirrors the public README's licence summary. */
export const LICENCE_IN_SHORT: readonly string[] = [
    'Free for one person, on their own account. Schools too, one account per student.',
    'Hosting it for other people, or sharing one copy or one sign-in, needs a paid licence.',
    'No competing story tools built from Story Town. What you make is always yours.',
    'Companies earning one million dollars a year or more need a paid licence for work use.',
    MUST_STAY_LINE,
];

function LicenceTick({ agreed, setAgreed }: { agreed: boolean; setAgreed: (v: boolean) => void }) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <HoverCard openDelay={150} closeDelay={100}>
                <HoverCardTrigger asChild>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--tc-tx-e2e8f0-70)' }}>
                        <Checkbox checked={agreed} onCheckedChange={v => setAgreed(v === true)} data-testid="personal-licence-tick" />
                        <span style={{ whiteSpace: 'nowrap' }}>I agree to the{' '}
                            <button type="button" className="welcome-email-toggle" style={{ padding: 0, fontSize: 'inherit' }} data-testid="personal-licence-open"
                                onClick={e => { e.preventDefault(); setOpen(true); }}>{LICENCE_NAME}</button>
                        </span>
                    </label>
                </HoverCardTrigger>
                {/* On top of the page (portal), so the entrance art sits BEHIND the glass and blurs; inside the gate it painted over it. */}
                <HoverCardPrimitive.Portal>
                {/* Owner 2026-11-27: opens ABOVE (out of the way of the buttons below), frosted glass: the art shows through, blurred. */}
                    <HoverCardContent side="top" align="center" sideOffset={10} collisionPadding={12} data-testid="personal-licence-short"
                        style={{ zIndex: 99999 /* above the welcome screen (z 99998) */, width: 340, textAlign: 'left', background: 'rgba(30, 36, 52, 0.45)', backdropFilter: 'blur(18px) saturate(140%)', WebkitBackdropFilter: 'blur(18px) saturate(140%)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08), 0 8px 32px rgba(0,0,0,0.35)', borderColor: 'rgba(245, 158, 11, 0.35)', color: 'var(--tc-tx-e2e8f0-70)' }}>
                        <p style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--tc-tx-94a3b8-50)', marginBottom: 8 }}>In short</p>
                        <ul style={{ display: 'grid', gap: 6, fontSize: 12, lineHeight: 1.45, paddingLeft: 16, listStyle: 'disc' }}>
                            {LICENCE_IN_SHORT.map(t => <li key={t}>{t}</li>)}
                        </ul>
                        <p style={{ fontSize: 11, marginTop: 10, color: 'var(--tc-tx-94a3b8-50)' }}>Click the licence name to read all of it.</p>
                    </HoverCardContent>
                </HoverCardPrimitive.Portal>
            </HoverCard>
            <LicenceDialog open={open} onOpenChange={setOpen} />
        </>
    );
}

export function FirstLaunchScreen() {
    const [error, setError] = useState<string | null>(null);
    const [agreed, setAgreed] = useState(false);
    const [going, setGoing] = useState(false);
    // On the way to the Story Town sign-in: the horse (a failure brings the screen back with the reason).
    if (going) return <PageLoader full label="Story Town" line="Signing you in…" />;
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
                        onClick={async () => { agreeLicence(); setGoing(true); const e = await goSignIn(); if (e) { setGoing(false); setError(e); } }}>
                        Sign in with Story Town (free)
                    </button>
                    <button type="button" className="welcome-email-toggle" data-testid="personal-create-account" disabled={!agreed} style={agreed ? undefined : { opacity: 0.4, cursor: 'not-allowed' }}
                        onClick={() => { agreeLicence(); window.open(`${accountUrl()}${NEW_ACCOUNT_PATH}`, '_blank', 'noreferrer'); }}>
                        Create a free account
                    </button>
                    {error && <p className="welcome-auth-error" role="alert">{error}</p>}
                    {/* What the account records stays VISIBLE before sign-in (privacy disclosure, locked by personal-account-lock). */}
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
        // No account on this computer = welcome screen, always (owner 2026-11-27); offline keeps the account, so it opens.
        const n = !hasAccount() ? 'sign-in' : needsLicenceTick() ? 'licence' : false;
        setNeeds(n);
        // The old projects' claim (user-storage.ts) failed → loud, on the Bell (never a silent empty list).
        const problem = personalScopeProblem();
        if (problem) useErrorLogStore.getState().log("Your earlier projects weren't attached to your account", problem, 'Account', 'error');
        // Every launch: an agreement not on the account yet is retried (offline → stays local, app opens anyway).
        if (!n) void recordLicence();
    }, []);
    // (The "new version" dot lives on the header wordmark: UpdateNotice.tsx → UpdateBrand.)
    if (needs === false || path === CALLBACK_PATH) return <>{children}</>;
    // Personal copy, still deciding: the horse, never a blank page (owner 2026-11-27).
    if (needs === null) return <PageLoader full label="Story Town" />;
    return needs === 'sign-in' ? <FirstLaunchScreen /> : <LicenceAgainScreen onDone={() => setNeeds(false)} />;
}
