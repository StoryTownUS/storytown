/* POST /api/billing/checkout {gb: 10|50|100, interval: 'yearly'|'monthly', returnPath?} → {url}
 * Job 54. Signed-in user only (Supabase JWT checked here). Price by LOOKUP KEY; reuses or creates the
 * user's Stripe customer (stored on user_tiers.stripe_customer_id); subscription Checkout with Stripe Tax.
 * Already on Pro WITH a live subscription → 409 (no second subscription). Pro set by hand (no subscription)
 * may buy. A saved customer Stripe doesn't know ("No such customer") is replaced, loudly. */

import { NextRequest, NextResponse } from 'next/server';
import { parseCheckoutBody, billingReturnUrl } from '@/lib/billing/stripe-map';
import { checkoutCustomer } from '@/lib/billing/checkout-customer';
import {
    getStripe, getServiceSupabase, requireBillingUser, readBillingRow, writeBillingRow,
    priceFor, liveProSubscription, appOrigin, billingError, errText, BillingConfigError,
} from '@/lib/billing/stripe-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
    const auth = await requireBillingUser(req);
    if ('error' in auth) return auth.error;

    let body: unknown;
    try { body = await req.json(); } catch { return billingError(400, 'Pick a storage size and yearly or monthly.'); }
    const pick = parseCheckoutBody(body);
    if ('error' in pick) return billingError(400, pick.error);

    try {
        const stripe = getStripe();
        const sb = getServiceSupabase();
        const row = await readBillingRow(sb, auth.userId);

        // 409 only for a REAL live subscription (tier=pro set by hand may buy); a stale saved customer
        // ("No such customer") is replaced and saved, loudly (checkout-customer.ts).
        const picked = await checkoutCustomer({
            userId: auth.userId,
            storedCustomerId: row.stripe_customer_id,
            hasLiveSubscription: async id => !!(await liveProSubscription(stripe, id)),
            createCustomer: async idempotencyKey => (await stripe.customers.create(
                { email: auth.email ?? undefined, metadata: { user_id: auth.userId } },
                { idempotencyKey },
            )).id,
            saveCustomer: id => writeBillingRow(sb, auth.userId, { stripe_customer_id: id }),
            warn: msg => console.warn(msg),
        });
        if ('conflict' in picked) return billingError(409, picked.conflict);
        const customerId = picked.customerId;

        const price = await priceFor(stripe, pick.gb, pick.interval);
        const origin = appOrigin(req);
        const session = await stripe.checkout.sessions.create({
            mode: 'subscription',
            customer: customerId,
            line_items: [{ price: price.id, quantity: 1 }],
            automatic_tax: { enabled: true },
            customer_update: { address: 'auto', name: 'auto' },
            client_reference_id: auth.userId,
            metadata: { user_id: auth.userId },
            subscription_data: { metadata: { user_id: auth.userId } },
            success_url: billingReturnUrl(origin, pick.returnPath, 'done'),
            cancel_url: billingReturnUrl(origin, pick.returnPath, 'cancel'),
        });
        if (!session.url) throw new Error(`Stripe made checkout session ${session.id} without a URL`);
        return NextResponse.json({ url: session.url });
    } catch (err) {
        console.error(`[billing/checkout] FAILED for user ${auth.userId} (${pick.gb} GB ${pick.interval}):`, errText(err));
        if (err instanceof BillingConfigError) return billingError(503, err.message);
        return billingError(502, `Couldn't start checkout: ${errText(err)}`);
    }
}
