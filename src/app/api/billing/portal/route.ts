/* POST /api/billing/portal {returnPath?} → {url} — Stripe Customer Portal (Job 54):
 * cancel, change card, change size. Signed-in user only; needs a Stripe customer on file. */

import { NextRequest, NextResponse } from 'next/server';
import { billingReturnUrl, safeReturnPath } from '@/lib/billing/stripe-map';
import {
    getStripe, getServiceSupabase, requireBillingUser, readBillingRow,
    appOrigin, billingError, errText, BillingConfigError,
} from '@/lib/billing/stripe-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
    const auth = await requireBillingUser(req);
    if ('error' in auth) return auth.error;

    let returnPath = '/';
    try { returnPath = safeReturnPath(((await req.json()) as { returnPath?: unknown })?.returnPath); } catch { /* no body → "/" */ }

    try {
        const row = await readBillingRow(getServiceSupabase(), auth.userId);
        if (!row.stripe_customer_id) return billingError(404, 'No subscription found for this account. Upgrade first.');
        const session = await getStripe().billingPortal.sessions.create({
            customer: row.stripe_customer_id,
            return_url: billingReturnUrl(appOrigin(req), returnPath, 'portal'),
        });
        return NextResponse.json({ url: session.url });
    } catch (err) {
        console.error(`[billing/portal] FAILED for user ${auth.userId}:`, errText(err));
        if (err instanceof BillingConfigError) return billingError(503, err.message);
        return billingError(502, `Couldn't open subscription settings: ${errText(err)}`);
    }
}
