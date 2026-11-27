'use client';

/* GIVE PRO (owner 2026-11-18): the one-time notice on the next app open after the owner gifts Pro.
 * Shows while the gift is live, given, and not yet OK'd (auth.tsx giftNoticeDue). OK → rpc mark_pro_gift_seen
 * (migration 029). A failed mark is loud (toast.error → the Bell) and the notice shows again next time.
 * Mounted ONCE inside AuthProvider (app/Providers.tsx). The app's own dialog, never window.alert. */

import { useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth';
import { PRO_GIFT_NOTICE } from '@/lib/pro-gift';
import {
    AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
    AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

export async function markProGiftSeen(): Promise<void> {
    const { getSupabase } = await import('@/lib/supabase');
    const { error } = await getSupabase().rpc('mark_pro_gift_seen');
    if (error) throw new Error(error.message);
}

export default function ProGiftNotice() {
    const { user, giftNoticeDue } = useAuth();
    const [closedFor, setClosedFor] = useState<string | null>(null);
    const open = !!user && giftNoticeDue && closedFor !== user.id;

    const ok = async () => {
        if (user) setClosedFor(user.id);
        try {
            await markProGiftSeen();
        } catch (err) {
            toast.error(`Couldn't save that you saw the Pro notice — it will show again next time: ${err instanceof Error ? err.message : String(err)}`);
        }
    };

    return (
        <AlertDialog open={open}>
            {open && (
                <AlertDialogContent data-testid="pro-gift-notice" className="z-[2000000]" overlayClassName="z-[1999999]">
                    <AlertDialogHeader>
                        <AlertDialogTitle className="sr-only">Pro</AlertDialogTitle>
                        <AlertDialogDescription>{PRO_GIFT_NOTICE}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogAction className="st-alert-ok" data-testid="pro-gift-notice-ok" onClick={() => void ok()}>OK</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            )}
        </AlertDialog>
    );
}
