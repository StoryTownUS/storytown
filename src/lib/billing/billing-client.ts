/* Billing — browser side (Job 54). Calls our own /api/billing/* routes with the user's Supabase
 * session token; NEVER sees a Stripe secret (the server holds it). On success the browser goes to
 * the Stripe page; on failure a plain sentence is thrown (the Plan tab shows it, loud). */

import { supabase } from '@/lib/supabase';
import type { ProStorageGb } from '@/lib/plans';
import type { BillingInterval } from '@/lib/billing/stripe-map';
import type { CurrentSubscription } from '@/lib/billing/plan-change';

async function postBilling(path: '/api/billing/checkout' | '/api/billing/portal' | '/api/billing/change', body: Record<string, unknown>): Promise<string> {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error('Sign in to manage your plan.');
    let res: Response;
    try {
        res = await fetch(path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify(body),
        });
    } catch {
        throw new Error('Could not reach StoryTown. Check your connection and try again.');
    }
    const json = (await res.json().catch(() => ({}))) as { url?: unknown; error?: unknown };
    if (!res.ok || typeof json.url !== 'string') {
        throw new Error(typeof json.error === 'string' && json.error ? json.error : `Payments answered ${res.status}. Try again.`);
    }
    return json.url;
}

const here = () => (typeof window === 'undefined' ? '/' : window.location.pathname);

/** Upgrade: Stripe Checkout for this stop + interval. Resolves only if the redirect is under way. */
export async function startCheckout(gb: ProStorageGb, interval: BillingInterval): Promise<void> {
    const url = await postBilling('/api/billing/checkout', { gb, interval, returnPath: here() });
    window.location.assign(url);
}

/** Manage subscription: Stripe Customer Portal (cancel / change card / change size). */
export async function openBillingPortal(): Promise<void> {
    const url = await postBilling('/api/billing/portal', { returnPath: here() });
    window.location.assign(url);
}

/** Change size / interval (Job 55): Stripe shows ONLY its confirm page, then comes back here. */
export async function changeProPlan(gb: ProStorageGb, interval: BillingInterval): Promise<void> {
    const url = await postBilling('/api/billing/change', { to: 'pro', gb, interval, returnPath: here() });
    window.location.assign(url);
}

/** Switch to Free (Job 55): Stripe shows ONLY its cancel page, then comes back here. */
export async function switchToFree(): Promise<void> {
    const url = await postBilling('/api/billing/change', { to: 'free', returnPath: here() });
    window.location.assign(url);
}

/** The live subscription's size / interval / end date (null = none). Throws a plain sentence on failure. */
export async function fetchCurrentSubscription(): Promise<CurrentSubscription | null> {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error('Sign in to see your plan.');
    let res: Response;
    try {
        res = await fetch('/api/billing/change', { headers: { Authorization: 'Bearer ' + token } });
    } catch {
        throw new Error('Could not reach StoryTown to read your subscription.');
    }
    const json = (await res.json().catch(() => ({}))) as { current?: CurrentSubscription | null; error?: unknown };
    if (!res.ok) throw new Error(typeof json.error === 'string' && json.error ? json.error : `Payments answered ${res.status}.`);
    return json.current ?? null;
}
