/* Billing — server-only helpers (Job 54). NEVER import from client code.
 * STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET / SUPABASE_SERVICE_ROLE_KEY are StoryTown's OWN
 * server secrets: read here, never NEXT_PUBLIC, never logged, never sent to the client.
 * (They are NOT user BYOK provider keys.) */

import Stripe from 'stripe';
import { NextRequest, NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { lookupKeyFor, PRO_LOOKUP_KEYS, type BillingInterval } from '@/lib/billing/stripe-map';
import type { ProStorageGb } from '@/lib/plans';

/** A plain, loud JSON error. `detail` is for the log only (never secrets). */
export function billingError(status: number, error: string): NextResponse {
    return NextResponse.json({ error }, { status });
}

let _stripe: Stripe | null = null;
/** The Stripe client, made lazily (so a build without the key still compiles). Throws a plain sentence if unset. */
export function getStripe(): Stripe {
    if (_stripe) return _stripe;
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new BillingConfigError('Payments are not set up on this server (STRIPE_SECRET_KEY is missing).');
    _stripe = new Stripe(key, { appInfo: { name: 'StoryTown' } });
    return _stripe;
}

export class BillingConfigError extends Error {}

/** Service-role Supabase client (bypasses RLS) — the ONLY writer of user_tiers billing columns. */
export function getServiceSupabase(): SupabaseClient {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new BillingConfigError('Payments are not set up on this server (Supabase service role is missing).');
    return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Signed-in user only: verify the Supabase JWT (Authorization: Bearer) on the server.
 *  Unlike requireUser there is NO dev bypass — billing always needs a real account. */
export async function requireBillingUser(req: NextRequest): Promise<{ userId: string; email: string | null } | { error: NextResponse }> {
    const h = req.headers.get('authorization');
    if (!h?.startsWith('Bearer ')) return { error: billingError(401, 'Sign in to manage your plan.') };
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anon) return { error: billingError(503, 'Sign-in is not set up on this server.') };
    try {
        const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
        const { data: { user }, error } = await sb.auth.getUser(h.slice(7));
        if (error || !user?.id || !UUID.test(user.id)) return { error: billingError(401, 'Your session has expired. Sign in again.') };
        return { userId: user.id, email: user.email ?? null };
    } catch (err) {
        console.error('[billing] Could not verify the session:', err instanceof Error ? err.message : String(err));
        return { error: billingError(401, 'Could not check your sign-in. Try again.') };
    }
}

/** The billing columns of one user's row (service role). Missing row → nulls. */
export async function readBillingRow(sb: SupabaseClient, userId: string): Promise<{ tier: string | null; stripe_customer_id: string | null; stripe_subscription_id: string | null }> {
    const { data, error } = await sb
        .from('user_tiers')
        .select('tier, stripe_customer_id, stripe_subscription_id')
        .eq('id', userId)
        .maybeSingle();
    if (error) throw new Error(`Could not read user_tiers for ${userId}: ${error.message}`);
    return {
        tier: (data?.tier as string | undefined) ?? null,
        stripe_customer_id: (data?.stripe_customer_id as string | undefined) ?? null,
        stripe_subscription_id: (data?.stripe_subscription_id as string | undefined) ?? null,
    };
}

/** GIVE PRO: the user's `pro_gift_until` (migration 029). Before 029 is pasted the column is missing → no gift
 *  (warned loudly in the log, the payment still applies); any other read error throws. */
export async function readGiftUntil(sb: SupabaseClient, userId: string): Promise<string | null> {
    const { data, error } = await sb.from('user_tiers').select('pro_gift_until').eq('id', userId).maybeSingle();
    if (error) {
        if (error.code === '42703') {
            console.warn(`[billing] user_tiers.pro_gift_until is missing (migration 029 not run) — treating ${userId} as having no Pro gift.`);
            return null;
        }
        throw new Error(`Could not read the Pro gift for ${userId}: ${error.message}`);
    }
    return (data?.pro_gift_until as string | null | undefined) ?? null;
}

/** Upsert billing columns on user_tiers (service role). Throws on failure (callers log + 5xx). */
export async function writeBillingRow(sb: SupabaseClient, userId: string, cols: Record<string, unknown>): Promise<void> {
    const { error } = await sb.from('user_tiers').upsert({ id: userId, ...cols }, { onConflict: 'id' });
    if (error) throw new Error(`Could not write user_tiers for ${userId}: ${error.message}`);
}

/** The ACTIVE price for a stop + interval, by lookup key (never a hard-coded price id). */
export async function priceFor(stripe: Stripe, gb: ProStorageGb, interval: BillingInterval): Promise<Stripe.Price> {
    const key = lookupKeyFor(gb, interval);
    const { data } = await stripe.prices.list({ lookup_keys: [key], active: true, limit: 1 });
    if (!data[0]) throw new BillingConfigError(`The ${gb} GB ${interval} price is not set up in Stripe (lookup key ${key}).`);
    return data[0];
}

/** Does this customer already have a live StoryTown Pro subscription? (no double-charging) */
export async function liveProSubscription(stripe: Stripe, customerId: string): Promise<Stripe.Subscription | null> {
    const { data } = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 20 });
    return data.find(s =>
        (s.status === 'active' || s.status === 'trialing' || s.status === 'past_due')
        && s.items.data.some(i => PRO_LOOKUP_KEYS.includes(i.price?.lookup_key ?? '')),
    ) ?? null;
}

/** Where Stripe sends people back to: APP_ORIGIN if set (server env), else the request's own origin. */
export function appOrigin(req: NextRequest): string {
    return (process.env.APP_ORIGIN || req.nextUrl.origin).replace(/\/$/, '');
}

/** A short, secret-free description of any thrown error, for logs and plain messages. */
export function errText(err: unknown): string {
    if (err instanceof Stripe.errors.StripeError) return `${err.type}${err.code ? ` (${err.code})` : ''}: ${err.message}`;
    return err instanceof Error ? err.message : String(err);
}
