/* Billing — the PURE Stripe mapping (Job 54). No Stripe SDK, no network, no secrets.
 * Prices are found by LOOKUP KEY (never a price id): `pro_<gb>gb_<interval>`, e.g. pro_50gb_yearly.
 * Every stop comes from `PRO_STORAGE_STOPS` (src/lib/plans.ts, the ONE source).
 * Used by the /api/billing/* routes (server) and the Plan tab (client) — so React-free and SDK-free. */

import { PRO_STORAGE_STOPS, type ProStorageGb } from '@/lib/plans';

export type BillingInterval = 'yearly' | 'monthly';
export const BILLING_INTERVALS: ReadonlyArray<BillingInterval> = ['yearly', 'monthly'];

export const PRO_GBS: ReadonlyArray<ProStorageGb> = PRO_STORAGE_STOPS.map(s => s.gb);

const isProGb = (n: unknown): n is ProStorageGb => typeof n === 'number' && (PRO_GBS as ReadonlyArray<number>).includes(n);
const isInterval = (v: unknown): v is BillingInterval => v === 'yearly' || v === 'monthly';

/** (10, 'yearly') → "pro_10gb_yearly". */
export function lookupKeyFor(gb: ProStorageGb, interval: BillingInterval): string {
    return `pro_${gb}gb_${interval}`;
}

/** Every lookup key we sell (6): one per stop × interval. */
export const PRO_LOOKUP_KEYS: ReadonlyArray<string> = PRO_GBS.flatMap(gb => BILLING_INTERVALS.map(i => lookupKeyFor(gb, i)));

/** "pro_50gb_monthly" → {gb:50, interval:'monthly'}. Anything else (other product, unknown size, typo) → null. */
export function parseLookupKey(key: string | null | undefined): { gb: ProStorageGb; interval: BillingInterval } | null {
    const m = /^pro_([1-9]\d*)gb_(yearly|monthly)$/.exec(key ?? '');
    if (!m) return null;
    const gb = Number(m[1]);
    return isProGb(gb) && isInterval(m[2]) ? { gb, interval: m[2] } : null;
}

/** Stripe subscription status → our tier.
 *  - active / trialing → 'pro'
 *  - canceled / unpaid / incomplete_expired / paused (the sub has ended or stopped) → 'free'
 *    (NOTHING is deleted; over-quota uploads are simply refused by the quota)
 *  - past_due → 'pro' (Stripe is still retrying the card; it ends as unpaid/canceled if that fails)
 *  - incomplete (first payment not done yet) / unknown → null = leave the row as it is. */
export function tierForStatus(status: string | null | undefined): 'pro' | 'free' | null {
    switch (status) {
        case 'active':
        case 'trialing':
        case 'past_due':
            return 'pro';
        case 'canceled':
        case 'unpaid':
        case 'incomplete_expired':
        case 'paused':
            return 'free';
        default:
            return null;
    }
}

/** The minimum a subscription needs to be mapped (a Stripe.Subscription fits). */
export interface SubscriptionLike {
    id: string;
    status: string;
    items: { data: ReadonlyArray<{ price?: { lookup_key?: string | null } | null }> };
}

/** What the webhook writes to user_tiers. `null` = write nothing (with a reason, for the log). */
export type TierUpdate =
    | { tier: 'pro'; pro_storage_gb: ProStorageGb; stripe_subscription_id: string }
    | { tier: 'free'; stripe_subscription_id: string }
    | { skip: string };

/** Subscription → the user_tiers update. Pro needs exactly one of OUR lookup keys on the items;
 *  a Pro status with no known key is refused loudly (never guess a size). */
export function tierUpdateFromSubscription(sub: SubscriptionLike): TierUpdate {
    const tier = tierForStatus(sub.status);
    if (tier === null) return { skip: `subscription ${sub.id} is "${sub.status}" — nothing to change yet` };
    if (tier === 'free') return { tier: 'free', stripe_subscription_id: sub.id };
    const keys = sub.items.data.map(i => i.price?.lookup_key ?? null);
    const ours = keys.map(parseLookupKey).filter((x): x is NonNullable<typeof x> => x !== null);
    if (ours.length !== 1) {
        return { skip: `subscription ${sub.id} has ${ours.length} StoryTown Pro prices (lookup keys: ${keys.map(k => k ?? 'none').join(', ')}) — expected exactly 1` };
    }
    return { tier: 'pro', pro_storage_gb: ours[0].gb, stripe_subscription_id: sub.id };
}

/** Should this update be written over what is stored?
 *  A downgrade only counts for the EXACT subscription we have on file — never when none is on file —
 *  so an OLD subscription ending never knocks a user off a NEWER one, nor off a Pro set by hand
 *  ("Pro, given free": no subscription on file). Pro always wins. */
export function shouldApply(update: TierUpdate, storedSubscriptionId: string | null | undefined): boolean {
    if ('skip' in update) return false;
    if (update.tier === 'pro') return true;
    return !!storedSubscriptionId && storedSubscriptionId === update.stripe_subscription_id;
}

/** POST /api/billing/checkout body → {gb, interval}, or a plain error. */
export function parseCheckoutBody(body: unknown): { gb: ProStorageGb; interval: BillingInterval; returnPath: string } | { error: string } {
    const b = (body ?? {}) as Record<string, unknown>;
    if (!isProGb(b.gb)) return { error: `Pick a storage size: ${PRO_GBS.join(', ')} GB.` };
    if (!isInterval(b.interval)) return { error: 'Pick yearly or monthly.' };
    return { gb: b.gb, interval: b.interval, returnPath: safeReturnPath(b.returnPath) };
}

/** Only a same-site path ("/muybridge/x") — never another host ("//evil", "https://…"). Default "/". */
export function safeReturnPath(p: unknown): string {
    if (typeof p !== 'string' || !p.startsWith('/') || p.startsWith('//') || p.includes('\\') || /[\r\n]/.test(p)) return '/';
    return p.split('#')[0].split('?')[0] || '/';
}

/** The query param Stripe sends people back with (opens Settings → Plan on the SAME page):
 *  done = checkout paid · cancel = checkout abandoned · portal = full portal ·
 *  changed = in-app size/interval change confirmed (Job 55; `&gb=` = the size picked) · ending = switched to Free. */
export const BILLING_RETURN_PARAM = 'billing';
export const BILLING_RETURN_GB_PARAM = 'gb';
export type BillingReturn = 'done' | 'cancel' | 'portal' | 'changed' | 'ending';
const RETURNS: ReadonlyArray<string> = ['done', 'cancel', 'portal', 'changed', 'ending'];

/** origin + path + ?billing=<what>[&gb=<size>] — the success / cancel / portal-return URL. */
export function billingReturnUrl(origin: string, path: string, what: BillingReturn, gb?: ProStorageGb): string {
    const extra = gb !== undefined ? `&${BILLING_RETURN_GB_PARAM}=${gb}` : '';
    return `${origin.replace(/\/$/, '')}${safeReturnPath(path)}?${BILLING_RETURN_PARAM}=${what}${extra}`;
}

/** Read ?billing= from a search string ("?billing=done&x=1"). Anything else → null. */
export function readBillingReturn(search: string | null | undefined): BillingReturn | null {
    const v = new URLSearchParams(search ?? '').get(BILLING_RETURN_PARAM);
    return v !== null && RETURNS.includes(v) ? (v as BillingReturn) : null;
}

/** The size carried on a 'changed' / 'done' return (?gb=100). Unknown → null. */
export function readReturnGb(search: string | null | undefined): ProStorageGb | null {
    const raw = new URLSearchParams(search ?? '').get(BILLING_RETURN_GB_PARAM);
    const n = raw === null ? NaN : Number(raw);
    return isProGb(n) ? n : null;
}

/** The search string with ?billing= (and its &gb=) removed ("?billing=done&x=1" → "?x=1", "?billing=done" → ""). */
export function withoutBillingReturn(search: string): string {
    const q = new URLSearchParams(search);
    if (q.has(BILLING_RETURN_PARAM)) q.delete(BILLING_RETURN_GB_PARAM);
    q.delete(BILLING_RETURN_PARAM);
    const s = q.toString();
    return s ? `?${s}` : '';
}

/** What the Plan tab says after Stripe sends someone back. `bad` = show it in the error color.
 *  'waiting' = the webhook hasn't landed yet (we keep re-reading the tier for a short while).
 *  `line` = the ONE plain plan line once known ("You’re on Pro 100 GB.") — used when confirmed. */
export function billingReturnNote(kind: BillingReturn, state: 'waiting' | 'confirmed' | 'timeout', line?: string | null): { text: string; bad: boolean } {
    if (kind === 'cancel') return { text: 'Checkout canceled — nothing was charged.', bad: false };
    if (state === 'confirmed') {
        if (line) return { text: line, bad: false };
        return { text: kind === 'done' ? 'Payment confirmed — you’re on Pro.' : 'Your plan is up to date.', bad: false };
    }
    if (state === 'waiting') {
        return { text: kind === 'done' ? 'Payment received — waiting for Stripe to confirm…' : 'Back from Stripe — checking your plan…', bad: false };
    }
    if (kind === 'done') return { text: 'Stripe hasn’t confirmed your payment yet. Reopen Settings in a minute; if it still says Free, contact support.', bad: true };
    if (kind === 'changed' || kind === 'ending') {
        return { text: `Stripe hasn’t confirmed the change yet.${line ? ` Right now: ${line}` : ''} Reopen Settings in a minute.`, bad: true };
    }
    return { text: line ?? 'Back from Stripe. Changes show here as soon as Stripe confirms them.', bad: false };
}
