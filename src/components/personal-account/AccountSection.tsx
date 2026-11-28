'use client';

/* Settings → Authorship, personal copy: the Story Town account (who, connected or why not, Sign in / Sign out).
   Sign in / out is the user's own action here — the AD only reads the status (authorshipStatus). */

import { useEffect, useState } from 'react';
import { accountLine, signOutAccount, type AccountStatus } from '@/lib/personal-account/account';
import { askConfirm } from '@/components/ui/confirm-host';
import { useAccountStatus } from './use-account-status';
import { licenceAgreement, licenceLine, type LicenceAgreement } from '@/lib/personal-account/licence';
import { checkForUpdate, lastUpdateCheck, updateLine, type UpdateCheck } from '@/lib/personal-account/update-check';
import { goSignIn } from './PersonalAccountGate';

export default function AccountSection({ st, reload }: { st: AccountStatus | null; reload: () => void }) {
    const [error, setError] = useState<string | null>(null);
    const [licence, setLicence] = useState<LicenceAgreement | null | undefined>(undefined);
    useEffect(() => setLicence(licenceAgreement()), [st]);
    // The same once-per-launch check the notice uses (no second request); before it answers, the last stored one.
    const [update, setUpdate] = useState<UpdateCheck | null>(null);
    useEffect(() => { setUpdate(lastUpdateCheck()); void checkForUpdate().then(c => { if (c) setUpdate(c); }); }, []);
    return (
        <div className="stw-line" data-testid="auth-account">
            <span className="stw-note" data-testid="auth-account-line">{st ? accountLine(st) : 'Story Town account: checking…'}</span>
            {/* Sign out lives in the Settings footer, bottom-left like the live site's (owner 2026-11-27). */}
            {st && !st.signedIn && <button type="button" className="stw-btn" onClick={async () => setError(await goSignIn())} data-testid="auth-account-sign-in">Sign in with Story Town</button>}
            {st?.signedIn && !st.connected && <button type="button" className="stw-btn" onClick={async () => setError(await goSignIn())}>Sign in again</button>}
            {error && <span className="stw-err" role="alert">{error}</span>}
            {licence !== undefined && <span className={licence && !licence.recorded ? 'stw-err' : 'stw-note'} data-testid="auth-licence-line">{licenceLine(licence)}</span>}
            <span className={update?.problem ? 'stw-err' : 'stw-note'} data-testid="auth-update-line">{updateLine(update)}</span>
        </div>
    );
}

/** Settings footer, bottom-left (owner 2026-11-27: where the live site's Sign out sits, next to Cancel / Save). */
export function PersonalSignOutButton() {
    const [st] = useAccountStatus();
    if (!st?.signedIn) return null;
    const signOut = async () => {
        const ok = await askConfirm({
            title: 'Sign out of your Story Town account?',
            message: 'Your work stays on this computer. Story Town goes back to the welcome screen, where you or someone else can sign in.',
            okLabel: 'Sign out',
        });
        if (!ok) return;
        signOutAccount();
        window.location.assign('/'); // back to the welcome screen (the gate), never left inside the app
    };
    return <button type="button" className="stw-btn" onClick={() => void signOut()} data-testid="auth-account-sign-out">Sign out</button>;
}
