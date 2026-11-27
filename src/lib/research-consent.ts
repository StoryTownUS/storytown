'use client';

/* Research consent (Job 52, spec §6). Directing signals are always captured as the creator's own
 * authorship record (lib/directing-signals.ts). Sharing them with research is a separate choice,
 * OFF by default, stored in user_tiers.research_consent (supabase/migrations/010_research_consent.sql).
 * Turning it off deletes every contributed row server-side (trigger + set_research_consent RPC).
 * Errors are loud: shown on the line AND in the bell (toast.error → ErrorLogStore). */

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

/** The toggle's words — one source, the Plan tab and its test read these.
 *  AD-O1c (owner 2026-11-05): the same switch also contributes the user's Assistant Director conversations
 *  (the exact words sent and received, scrubbed of keys), and turning it off deletes those too (migration 018). */
export const RESEARCH_CONSENT_LABEL = 'Contribute my directing decisions and Assistant Director interactions to research (anonymized). Off by default.';
export const RESEARCH_CONSENT_OFF_NOTE = 'Turning this off deletes what you already contributed. Your own record stays yours.';

export interface ResearchConsentState {
    /** null = not known yet (loading, signed out, or the read failed — see error). */
    on: boolean | null;
    busy: boolean;
    error: string | null;
    set: (on: boolean) => Promise<void>;
}

/** Read your own row. A missing row = never chose = off (the column defaults to false). */
export async function readResearchConsent(userId: string): Promise<boolean> {
    const { getSupabase } = await import('@/lib/supabase');
    const { data, error } = await getSupabase()
        .from('user_tiers')
        .select('research_consent')
        .eq('id', userId)
        .maybeSingle();
    if (error) throw new Error(error.message);
    return !!(data as { research_consent?: boolean } | null)?.research_consent;
}

/** Set it. Off deletes contributed rows on the server; returns how many were deleted. */
export async function writeResearchConsent(on: boolean): Promise<number> {
    const { getSupabase } = await import('@/lib/supabase');
    const { data, error } = await getSupabase().rpc('set_research_consent', { p_on: on });
    if (error) throw new Error(error.message);
    return typeof data === 'number' ? data : 0;
}

export function useResearchConsent(userId: string | null | undefined): ResearchConsentState {
    const [on, setOn] = useState<boolean | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!userId) { setOn(null); setError(null); return; }
        let live = true;
        readResearchConsent(userId)
            .then(v => { if (live) { setOn(v); setError(null); } })
            .catch((err: unknown) => {
                if (!live) return;
                const msg = err instanceof Error ? err.message : String(err);
                setOn(null);
                setError(`Couldn't read your research choice: ${msg}`);
            });
        return () => { live = false; };
    }, [userId]);

    const set = useCallback(async (next: boolean) => {
        setBusy(true);
        try {
            const removed = await writeResearchConsent(next);
            setOn(next);
            setError(null);
            // AD-O1c: switched on → the AD conversation record starts now (the server decides; this just asks it).
            if (next) {
                void import('@/lib/assistant-director/ad-record-host')
                    .then((m) => m.installADRecordHost())
                    .catch((e: unknown) => console.error(`[research] could not start the AD conversation record: ${e instanceof Error ? e.message : String(e)}`));
            }
            if (!next) {
                toast.success(removed > 0
                    ? `Research contribution off — ${removed} contributed item${removed === 1 ? '' : 's'} deleted.`
                    : 'Research contribution off — nothing was contributed, nothing to delete.');
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            const line = `Couldn't ${next ? 'turn on' : 'turn off'} research contribution — your choice did not change: ${msg}`;
            setError(line);
            toast.error(line);
        } finally {
            setBusy(false);
        }
    }, []);

    return { on, busy, error, set };
}
