/* Billing — what the Stripe webhook DOES with an event (Job 54). SDK-free and DB-free:
 * the route passes in small functions (deps), so this is tested without Stripe or Supabase.
 *
 * Order-safe + idempotent: we never trust the event's copy of the subscription — we re-read the
 * subscription NOW from Stripe and write the absolute state (tier, pro_storage_gb, ids). Running the
 * same event twice, or two events out of order, ends in the same row.
 * Nothing is ever deleted: going back to Free only changes `tier`. */

import {
    tierUpdateFromSubscription, shouldApply, parseLookupKey,
    type SubscriptionLike, type TierUpdate,
} from '@/lib/billing/stripe-map';

export const HANDLED_EVENTS = [
    'checkout.session.completed',
    'customer.subscription.created',
    'customer.subscription.updated',
    'customer.subscription.deleted',
] as const;

export interface WebhookSubscription extends SubscriptionLike {
    customer: string;
    metadata?: Record<string, string> | null;
}

/** The minimum of a Stripe event we read. */
export interface WebhookEventLike {
    id: string;
    type: string;
    data: { object: Record<string, unknown> };
}

export interface WebhookDeps {
    /** Fresh copy from Stripe (expand nothing; items.data[].price.lookup_key must be present). */
    retrieveSubscription(id: string): Promise<WebhookSubscription>;
    /** user_tiers.id for a stripe_customer_id, or null. */
    userIdForCustomer(customerId: string): Promise<string | null>;
    /** `pro_gift_until` (GIVE PRO, migration 029): the gift's end, null/absent = no gift. */
    readRow(userId: string): Promise<{ stripe_subscription_id: string | null; pro_gift_until?: string | null }>;
    writeRow(userId: string, cols: Record<string, unknown>): Promise<void>;
}

export type WebhookOutcome =
    | { status: 200; result: 'ignored' | 'skipped' | 'unchanged' | 'applied'; note: string; update?: TierUpdate }
    | { status: 500; result: 'failed'; note: string };

const idOf = (v: unknown): string | null =>
    typeof v === 'string' ? v : (v && typeof v === 'object' && typeof (v as { id?: unknown }).id === 'string' ? (v as { id: string }).id : null);

/** Is any item one of OUR lookup keys? (Other products on the same Stripe account are ignored.) */
const isOurs = (sub: SubscriptionLike) => sub.items.data.some(i => parseLookupKey(i.price?.lookup_key) !== null);

export async function applyBillingEvent(event: WebhookEventLike, deps: WebhookDeps): Promise<WebhookOutcome> {
    if (!(HANDLED_EVENTS as ReadonlyArray<string>).includes(event.type)) {
        return { status: 200, result: 'ignored', note: `${event.type} is not a billing event we act on` };
    }
    const obj = event.data.object;
    let subId: string | null;
    let hintUserId: string | null = null;

    if (event.type === 'checkout.session.completed') {
        if (obj.mode !== 'subscription') return { status: 200, result: 'ignored', note: `checkout ${String(obj.id)} is not a subscription` };
        subId = idOf(obj.subscription);
        const meta = (obj.metadata ?? {}) as Record<string, string>;
        hintUserId = (typeof obj.client_reference_id === 'string' && obj.client_reference_id) || meta.user_id || null;
        if (!subId) return { status: 500, result: 'failed', note: `checkout ${String(obj.id)} completed without a subscription id` };
    } else {
        subId = idOf(obj);
        if (!subId) return { status: 500, result: 'failed', note: `${event.type} has no subscription id` };
    }

    const sub = await deps.retrieveSubscription(subId);
    if (!isOurs(sub)) return { status: 200, result: 'ignored', note: `subscription ${sub.id} is not StoryTown Pro` };

    const userId = sub.metadata?.user_id || hintUserId || await deps.userIdForCustomer(sub.customer);
    if (!userId) {
        // Our product but we can't tell whose — fail so Stripe retries (and a human sees it in the log).
        return { status: 500, result: 'failed', note: `subscription ${sub.id} (customer ${sub.customer}) has no StoryTown user` };
    }

    const update = tierUpdateFromSubscription(sub);
    if ('skip' in update) return { status: 200, result: 'skipped', note: update.skip, update };

    const row = await deps.readRow(userId);
    if (!shouldApply(update, row.stripe_subscription_id)) {
        return { status: 200, result: 'unchanged', note: `older subscription ${sub.id} ended; user ${userId} is on ${row.stripe_subscription_id}`, update };
    }
    // GIVE PRO (owner 2026-11-18): a payment takes over a gift — cleared in the SAME write; from then on Stripe
    // alone decides (a later cancel → Free like anyone). A gift whose date already passed ends as 'date'.
    const giftEnd = update.tier === 'pro' && row.pro_gift_until
        ? {
            pro_gift_until: null, pro_gift_ended_at: new Date().toISOString(),
            pro_gift_end_reason: new Date(row.pro_gift_until).getTime() > Date.now() ? 'paid' : 'date',
        }
        : {};
    await deps.writeRow(userId, { ...update, stripe_customer_id: sub.customer, ...giftEnd });
    return {
        status: 200, result: 'applied', update,
        note: update.tier === 'pro' ? `user ${userId} → Pro ${update.pro_storage_gb} GB (${sub.id}, ${sub.status})` : `user ${userId} → Free (${sub.id}, ${sub.status})`,
    };
}
