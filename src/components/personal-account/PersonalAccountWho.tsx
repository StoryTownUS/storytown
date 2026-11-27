'use client';

/* The Settings personal line's tail: " · Story Town account: you@x (connected)" or the plain not-connected reason. */

import { useAccountStatus } from './use-account-status';

export default function PersonalAccountWho() {
    const [st] = useAccountStatus();
    if (!st) return null;
    const text = !st.signedIn ? 'Story Town account: not signed in'
        : `Story Town account: ${st.email ?? 'signed in'}${st.connected ? '' : ' · not connected (Authorship tab says why)'}`;
    return <span data-testid="personal-account-who"> · {text}</span>;
}
