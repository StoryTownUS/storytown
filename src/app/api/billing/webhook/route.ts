/* POST /api/billing/webhook — Stripe → user_tiers (Job 54).
 * Signature checked with STRIPE_WEBHOOK_SECRET over the RAW body. The logic lives in
 * src/lib/billing/webhook-apply.ts (tested); this file only wires Stripe + Supabase (service role) in.
 * Failure → loud log (no secrets) + 4xx/5xx, so Stripe retries. */

import { NextRequest, NextResponse } from 'next/server';
import type Stripe from 'stripe';
import { applyBillingEvent, type WebhookSubscription } from '@/lib/billing/webhook-apply';
import { getStripe, getServiceSupabase, readBillingRow, readGiftUntil, writeBillingRow, errText } from '@/lib/billing/stripe-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) {
        console.error('[billing/webhook] STRIPE_WEBHOOK_SECRET is not set — refusing every event until it is.');
        return NextResponse.json({ error: 'Webhook not configured' }, { status: 500 });
    }
    const signature = req.headers.get('stripe-signature');
    if (!signature) return NextResponse.json({ error: 'Missing Stripe signature' }, { status: 400 });

    let stripe: Stripe;
    let event: Stripe.Event;
    try {
        stripe = getStripe();
        const raw = await req.text(); // RAW body — parsing it first would break the signature
        event = stripe.webhooks.constructEvent(raw, signature, secret);
    } catch (err) {
        console.error('[billing/webhook] Rejected event (bad signature or no Stripe key):', errText(err));
        return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
    }

    try {
        const sb = getServiceSupabase();
        const out = await applyBillingEvent(event as unknown as Parameters<typeof applyBillingEvent>[0], {
            retrieveSubscription: async (id) => (await stripe.subscriptions.retrieve(id)) as unknown as WebhookSubscription,
            userIdForCustomer: async (customerId) => {
                const { data, error } = await sb.from('user_tiers').select('id').eq('stripe_customer_id', customerId).maybeSingle();
                if (error) throw new Error(`Could not look up customer ${customerId}: ${error.message}`);
                return (data?.id as string | undefined) ?? null;
            },
            readRow: async (userId) => ({ ...(await readBillingRow(sb, userId)), pro_gift_until: await readGiftUntil(sb, userId) }),
            writeRow: (userId, cols) => writeBillingRow(sb, userId, cols),
        });
        if (out.status !== 200) {
            console.error(`[billing/webhook] FAILED ${event.type} ${event.id}: ${out.note}`);
            return NextResponse.json({ error: out.note }, { status: out.status });
        }
        (out.result === 'skipped' ? console.warn : console.info)(`[billing/webhook] ${event.type} ${event.id}: ${out.result} — ${out.note}`);
        return NextResponse.json({ received: true, result: out.result });
    } catch (err) {
        console.error(`[billing/webhook] FAILED ${event.type} ${event.id}:`, errText(err));
        return NextResponse.json({ error: 'Webhook handler failed' }, { status: 500 });
    }
}
