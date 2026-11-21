'use client';

/* After Stripe sends the user back (?billing=done|cancel|portal|changed|ending) — Jobs 54/55.
 * Reads the param ONCE, strips it (and its &gb=) from the address bar — the user stays on the SAME
 * page — then re-reads the tier + Pro size from user_tiers. The webhook may land a few seconds after
 * the redirect, so for done/changed we keep re-reading (every POLL_MS, up to POLL_TRIES) until the
 * plan matches what was bought, then show ONE plain line ("You’re on Pro 100 GB."); otherwise say
 * plainly that Stripe hasn't confirmed yet (loud). */

import { useEffect, useRef, useState } from 'react';
import { readBillingReturn, readReturnGb, withoutBillingReturn, billingReturnNote, type BillingReturn } from '@/lib/billing/stripe-map';
import { planLine } from '@/lib/billing/plan-change';
import type { UserTier } from '@/lib/auth';

export const POLL_MS = 2000;
export const POLL_TRIES = 15;

/** Has the plan caught up with what the user just did in Stripe? */
export function returnConfirmed(kind: BillingReturn, expectGb: number | null, tier: UserTier, gb: number | null): boolean {
    if (kind === 'done') return tier !== 'free' && (expectGb === null || gb === expectGb);
    if (kind === 'changed') return tier !== 'free' && expectGb !== null && gb === expectGb;
    return false; // cancel / portal / ending: nothing to wait for — just re-read and say where they are
}

export function useBillingReturn(
    refreshTier: () => Promise<UserTier>,
    now: { tier: UserTier; gb: number | null; endsAt?: number | null },
): { kind: BillingReturn; text: string; bad: boolean } | null {
    const [ret, setRet] = useState<{ kind: BillingReturn; expectGb: number | null } | null>(null);
    const [state, setState] = useState<'waiting' | 'confirmed' | 'timeout'>('waiting');
    const nowRef = useRef(now);
    nowRef.current = now;

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const kind = readBillingReturn(window.location.search);
        if (!kind) return;
        const expectGb = readReturnGb(window.location.search);
        const { pathname, search, hash } = window.location;
        window.history.replaceState(window.history.state, '', `${pathname}${withoutBillingReturn(search)}${hash}`);
        setRet({ kind, expectGb });

        let alive = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const waits = kind === 'done' || kind === 'changed';
        const tries = waits ? POLL_TRIES : 3;
        const tick = async (n: number) => {
            let tier: UserTier = 'free';
            try {
                tier = await refreshTier();
            } catch (err) {
                console.error('[billing] Could not re-read your plan after Stripe:', err instanceof Error ? err.message : String(err));
            }
            if (!alive) return;
            // gb comes from auth state, which lands with the same refresh; give React one paint to pass it in.
            await new Promise(r => setTimeout(r, 0));
            if (!alive) return;
            if (returnConfirmed(kind, expectGb, tier, nowRef.current.gb)) return setState('confirmed');
            if (n + 1 >= tries) return setState(waits ? 'timeout' : 'confirmed');
            timer = setTimeout(() => void tick(n + 1), POLL_MS);
        };
        void tick(0);
        return () => { alive = false; if (timer) clearTimeout(timer); };
    }, [refreshTier]);

    if (!ret) return null;
    const line = state === 'waiting' ? null : planLine(now.tier === 'free' ? 'free' : 'pro', now.gb, now.endsAt ?? null);
    const note = billingReturnNote(ret.kind, state, line && ret.kind === 'done' && state === 'confirmed' ? `Payment confirmed — ${line.charAt(0).toLowerCase()}${line.slice(1)}` : line);
    return { kind: ret.kind, ...note };
}
