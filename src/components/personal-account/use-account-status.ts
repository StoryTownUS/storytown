'use client';

import { useCallback, useEffect, useState } from 'react';
import { accountStatus, type AccountStatus } from '@/lib/personal-account/account';
import { isPersonalMode } from '@/lib/personal-mode';

/** The personal copy's account status (the same `accountStatus()` the AD reads). null = checking / not personal. */
export function useAccountStatus(): [AccountStatus | null, () => void] {
    const [st, setSt] = useState<AccountStatus | null>(null);
    const load = useCallback(() => { if (isPersonalMode()) void accountStatus().then(setSt); }, []);
    useEffect(load, [load]);
    return [st, load];
}
