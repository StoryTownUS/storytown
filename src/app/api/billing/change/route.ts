/* /api/billing/change — change or cancel Pro INSIDE our Plan tab (Job 55).
 *   GET  → {current: {gb, interval, endsAt} | null}   (so the tab knows "Your current plan")
 *   POST {to:'pro', gb, interval, returnPath} | {to:'free', returnPath} → {url}
 * POST opens a Stripe Billing Portal session with flow_data, so Stripe shows ONLY the confirm page
 * (subscription_update_confirm) or ONLY the cancel page (subscription_cancel), then redirects straight
 * back to the same page with ?billing=changed|ending. Prices by LOOKUP KEY. Signed-in users only.
 * Server secret: STRIPE_SECRET_KEY (stripe-server.ts) — never logged, never sent to the client. */

import { NextRequest, NextResponse } from 'next/server';
import { billingReturnUrl } from '@/lib/billing/stripe-map';
import { buildCancelFlow, buildUpdateFlow, ourItem, parseChangeBody, summarizeSubscription } from '@/lib/billing/plan-change';
import { isMissingCustomerError } from '@/lib/billing/checkout-customer';
import {
    getStripe, getServiceSupabase, requireBillingUser, readBillingRow, priceFor, liveProSubscription,
    appOrigin, billingError, errText, BillingConfigError,
} from '@/lib/billing/stripe-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
    const auth = await requireBillingUser(req);
    if ('error' in auth) return auth.error;
    try {
        const row = await readBillingRow(getServiceSupabase(), auth.userId);
        if (!row.stripe_customer_id) return NextResponse.json({ current: null });
        let sub: Awaited<ReturnType<typeof liveProSubscription>>;
        try {
            sub = await liveProSubscription(getStripe(), row.stripe_customer_id);
        } catch (err) {
            if (!isMissingCustomerError(err)) throw err;
            // Saved customer unknown to this Stripe key (sandbox id under live?) → no subscription here.
            // Checkout replaces the customer when they buy (checkout-customer.ts).
            console.warn(`[billing/change] STALE STRIPE CUSTOMER for user ${auth.userId}: ${row.stripe_customer_id} does not exist under this Stripe key — reporting no subscription.`);
            return NextResponse.json({ current: null });
        }
        return NextResponse.json({ current: sub ? summarizeSubscription(sub) : null });
    } catch (err) {
        console.error(`[billing/change] GET FAILED for user ${auth.userId}:`, errText(err));
        if (err instanceof BillingConfigError) return billingError(503, err.message);
        return billingError(502, `Couldn't read your subscription: ${errText(err)}`);
    }
}

export async function POST(req: NextRequest) {
    const auth = await requireBillingUser(req);
    if ('error' in auth) return auth.error;

    let body: unknown = null;
    try { body = await req.json(); } catch { /* empty → parse error below */ }
    const pick = parseChangeBody(body);
    if ('error' in pick) return billingError(400, pick.error);

    try {
        const stripe = getStripe();
        const row = await readBillingRow(getServiceSupabase(), auth.userId);
        if (!row.stripe_customer_id) return billingError(404, 'No subscription found for this account. Upgrade first.');
        const sub = await liveProSubscription(stripe, row.stripe_customer_id);
        if (!sub) return billingError(404, 'You have no active Pro subscription to change. Upgrade first.');
        const origin = appOrigin(req);

        if (pick.to === 'free') {
            const session = await stripe.billingPortal.sessions.create({
                customer: row.stripe_customer_id,
                return_url: billingReturnUrl(origin, pick.returnPath, 'portal'),
                flow_data: buildCancelFlow({ subscriptionId: sub.id, returnUrl: billingReturnUrl(origin, pick.returnPath, 'ending') }),
            });
            return NextResponse.json({ url: session.url });
        }

        const item = ourItem(sub);
        if (!item) return billingError(409, `Subscription ${sub.id} does not have exactly one StoryTown Pro price — change it in subscription settings.`);
        const now = summarizeSubscription(sub);
        if (now && now.gb === pick.gb && now.interval === pick.interval) return billingError(409, 'That is already your plan.');
        const price = await priceFor(stripe, pick.gb, pick.interval);
        const session = await stripe.billingPortal.sessions.create({
            customer: row.stripe_customer_id,
            return_url: billingReturnUrl(origin, pick.returnPath, 'portal'),
            flow_data: buildUpdateFlow({
                subscriptionId: sub.id, itemId: item.id, priceId: price.id,
                returnUrl: billingReturnUrl(origin, pick.returnPath, 'changed', pick.gb),
            }),
        });
        return NextResponse.json({ url: session.url });
    } catch (err) {
        console.error(`[billing/change] POST FAILED for user ${auth.userId} (to ${pick.to}):`, errText(err));
        if (err instanceof BillingConfigError) return billingError(503, err.message);
        // Most common in test mode: the portal configuration has "update subscription" off.
        return billingError(502, `Couldn't open the Stripe confirm page: ${errText(err)}`);
    }
}
