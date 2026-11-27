/* Billing — change / cancel Pro INSIDE our Plan tab (Job 55). PURE: no SDK, no React, no network.
 * Owner: "people must not wander around inside Stripe". The Plan tab picks the new plan (slider +
 * yearly/monthly); the server opens a Billing Portal session with `flow_data` so Stripe shows ONLY the
 * confirm page (subscription_update_confirm) or the cancel page (subscription_cancel), then redirects
 * straight back to us. Prices are still found by LOOKUP KEY (the route resolves the price id). */

import { parseLookupKey, safeReturnPath, type BillingInterval } from '@/lib/billing/stripe-map';
import { FREE, formatBytes, proShortPrice, proStorageStop, proStopLabel, type ProStorageGb } from '@/lib/plans';

/* ── flow_data builders (shape = Stripe.BillingPortal.SessionCreateParams.FlowData) ── */

export interface UpdateFlowInput { subscriptionId: string; itemId: string; priceId: string; returnUrl: string }
export interface CancelFlowInput { subscriptionId: string; returnUrl: string }

/** Stripe shows ONLY "confirm this change" for one item → new price, then redirects to returnUrl. */
export function buildUpdateFlow(i: UpdateFlowInput) {
    return {
        type: 'subscription_update_confirm' as const,
        subscription_update_confirm: {
            subscription: i.subscriptionId,
            items: [{ id: i.itemId, price: i.priceId, quantity: 1 }],
        },
        after_completion: { type: 'redirect' as const, redirect: { return_url: i.returnUrl } },
    };
}

/** Stripe shows ONLY the cancel page for this subscription, then redirects to returnUrl. */
export function buildCancelFlow(i: CancelFlowInput) {
    return {
        type: 'subscription_cancel' as const,
        subscription_cancel: { subscription: i.subscriptionId },
        after_completion: { type: 'redirect' as const, redirect: { return_url: i.returnUrl } },
    };
}

/* ── request body ── */

export type ChangeRequest =
    | { to: 'pro'; gb: ProStorageGb; interval: BillingInterval; returnPath: string }
    | { to: 'free'; returnPath: string };

/** POST /api/billing/change body: {to:'pro', gb, interval} | {to:'free'} (+ returnPath). */
export function parseChangeBody(body: unknown): ChangeRequest | { error: string } {
    const b = (body ?? {}) as Record<string, unknown>;
    const returnPath = safeReturnPath(b.returnPath);
    if (b.to === 'free') return { to: 'free', returnPath };
    if (b.to !== 'pro') return { error: 'Say what to change to (a Pro size, or Free).' };
    const key = typeof b.gb === 'number' && (b.interval === 'yearly' || b.interval === 'monthly')
        ? parseLookupKey(`pro_${b.gb}gb_${b.interval}`) : null;
    if (!key) return { error: 'Pick a storage size and yearly or monthly.' };
    return { to: 'pro', gb: key.gb, interval: key.interval, returnPath };
}

/* ── the live subscription, as the Plan tab needs it ── */

/** What a Stripe subscription looks like to us (a Stripe.Subscription fits). */
export interface LiveSubscriptionLike {
    id: string;
    status: string;
    cancel_at_period_end?: boolean | null;
    cancel_at?: number | null;
    items: { data: ReadonlyArray<{ id: string; current_period_end?: number | null; price?: { lookup_key?: string | null } | null }> };
}

export interface CurrentSubscription {
    gb: ProStorageGb;
    interval: BillingInterval;
    /** Unix seconds when it ends (set to cancel), else null = renews. */
    endsAt: number | null;
}

/** The ONE item that is ours (a StoryTown Pro lookup key), or null. */
export function ourItem(sub: LiveSubscriptionLike) {
    const mine = sub.items.data.filter(i => parseLookupKey(i.price?.lookup_key) !== null);
    return mine.length === 1 ? mine[0] : null;
}

/** Subscription → {gb, interval, endsAt}. null if it is not exactly one of our prices. */
export function summarizeSubscription(sub: LiveSubscriptionLike): CurrentSubscription | null {
    const item = ourItem(sub);
    const key = parseLookupKey(item?.price?.lookup_key);
    if (!item || !key) return null;
    const endsAt = sub.cancel_at ?? (sub.cancel_at_period_end ? (item.current_period_end ?? null) : null);
    return { gb: key.gb, interval: key.interval, endsAt };
}

/* ── the action button ── */

export type PlanAction =
    | { kind: 'upgrade'; label: string; disabled: boolean }
    | { kind: 'change'; label: string; disabled: boolean }
    | { kind: 'current'; label: string; disabled: true }
    | { kind: 'checking'; label: string; disabled: true };

/** The one button on the right of the Pro block.
 *  Free → "Upgrade · $48/yr". Pro on the SAME stop + interval → disabled "Your current plan".
 *  Pro on anything else → "Change to 100 GB · $84/yr". Pro whose interval we don't know yet on
 *  the same stop → disabled "Checking your plan…" (never offer a change that may be a no-op). */
export function planActionFor(a: {
    isFree: boolean;
    signedIn: boolean;
    picked: { gb: number; interval: BillingInterval };
    current: { gb: number; interval: BillingInterval | null } | null;
}): PlanAction {
    const price = proShortPrice(a.picked.gb, a.picked.interval);
    const size = proStopLabel(proStorageStop(a.picked.gb));
    if (a.isFree || !a.current) return { kind: 'upgrade', label: `Upgrade · ${size} · ${price}`, disabled: !a.signedIn };
    if (a.current.gb === a.picked.gb) {
        if (a.current.interval === null) return { kind: 'checking', label: 'Checking your plan…', disabled: true };
        if (a.current.interval === a.picked.interval) return { kind: 'current', label: 'Your current plan', disabled: true };
    }
    return { kind: 'change', label: `Change to ${size} · ${price}`, disabled: !a.signedIn };
}

/** Said next to "Switch to Free" (owner's words). */
export const SWITCH_TO_FREE_NOTE = `Your work stays; cloud uploads above ${formatBytes(FREE.bytes)} pause.`;

/** The small plain line for a Pro account with no Stripe subscription (Pro set by hand). */
export const PRO_GIVEN_FREE_LINE = 'Pro, given free';
/** GIVE PRO (owner 2026-11-18): the line for a gifted account (instead of PRO_GIVEN_FREE_LINE). */
export const proGiftLine = (dateWords: string) => `Pro, given by Storytown until ${dateWords}`;

/** "Pro, given free": tier is Pro but Stripe answered (no error) that there is NO live subscription.
 *  Its size buttons then go to Checkout (a NEW subscription) — /api/billing/change has nothing to change.
 *  `sub` undefined = still asking; any read error = unknown → NOT given-free (never guess). */
export function isProGivenFree(a: { isFree: boolean; paymentsOpen: boolean; sub: CurrentSubscription | null | undefined; subError: string | null }): boolean {
    return !a.isFree && a.paymentsOpen && a.sub === null && !a.subError;
}

const dateWords = (unixSeconds: number) =>
    new Date(unixSeconds * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** The ONE plain line after coming back from Stripe: "You're on Pro 100 GB." (+ end date if set to end). */
export function planLine(tier: 'free' | 'pro', gb: number | null, endsAt: number | null = null): string {
    if (tier === 'free') return 'You’re on Free.';
    const size = proStopLabel(proStorageStop(gb));
    return endsAt
        ? `You’re on Pro ${size} until ${dateWords(endsAt)} — then Free. Your work stays.`
        : `You’re on Pro ${size}.`;
}
