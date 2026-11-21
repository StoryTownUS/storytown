'use client';

/* AD-P2 · Push the signed-in account (who, tier, the saved personality pick) into the personality
   switch (ad-persona-switch.ts), so every door — Settings, the chat header, the AD's own tool — checks
   the SAME plan (planFor(tier, proStorageGb), the tier from auth like the Plan tab). Mounted by the AD
   chat (always there when the AD can act) and by Settings → AD. */

import { useEffect } from 'react';
import { useAuth } from '@/lib/auth';
import { pickOfUser, setPersonaAccount } from './ad-persona-switch';

export function usePersonaAccountSync(): void {
    const { user, tier, proStorageGb } = useAuth();
    useEffect(() => {
        setPersonaAccount({ userId: user?.id ?? null, tier: tier ?? null, proStorageGb: proStorageGb ?? null, savedPick: pickOfUser(user) });
    }, [user, tier, proStorageGb]);
}
