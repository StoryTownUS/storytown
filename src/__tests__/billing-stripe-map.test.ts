/* Job 54 — Stripe billing: the PURE mapping + the webhook logic (no Stripe, no Supabase, no network). */

import { describe, it, expect, vi } from 'vitest';
import {
    lookupKeyFor, parseLookupKey, PRO_LOOKUP_KEYS, tierForStatus, tierUpdateFromSubscription, shouldApply,
    parseCheckoutBody, safeReturnPath, billingReturnUrl, readBillingReturn, withoutBillingReturn, billingReturnNote,
    type SubscriptionLike,
} from '@/lib/billing/stripe-map';
import { applyBillingEvent, type WebhookDeps, type WebhookSubscription } from '@/lib/billing/webhook-apply';
import { PRO_STORAGE_STOPS } from '@/lib/plans';

const sub = (status: string, keys: Array<string | null>, id = 'sub_1'): SubscriptionLike => ({
    id, status, items: { data: keys.map(k => ({ price: { lookup_key: k } })) },
});

describe('lookup keys (Axon’s Stripe sandbox: pro_<gb>gb_<interval>)', () => {
    it('are exactly the six keys set up in Stripe, built from plans.ts', () => {
        expect([...PRO_LOOKUP_KEYS].sort()).toEqual([
            'pro_100gb_monthly', 'pro_100gb_yearly', 'pro_10gb_monthly', 'pro_10gb_yearly', 'pro_50gb_monthly', 'pro_50gb_yearly',
        ]);
        expect(PRO_LOOKUP_KEYS).toHaveLength(PRO_STORAGE_STOPS.length * 2);
    });
    it('round-trip key → gb/interval', () => {
        for (const s of PRO_STORAGE_STOPS) for (const i of ['yearly', 'monthly'] as const) {
            expect(parseLookupKey(lookupKeyFor(s.gb, i))).toEqual({ gb: s.gb, interval: i });
        }
    });
    it('refuse anything that is not one of ours', () => {
        for (const k of ['pro_20gb_yearly', 'pro_10gb_weekly', 'PRO_10GB_YEARLY', 'pro_10gb_yearly ', 'x_pro_10gb_yearly', 'pro_010gb_yearly', '', null, undefined]) {
            expect(parseLookupKey(k as string | null | undefined)).toBeNull();
        }
    });
});

describe('status → tier', () => {
    it.each([
        ['active', 'pro'], ['trialing', 'pro'], ['past_due', 'pro'],
        ['canceled', 'free'], ['unpaid', 'free'], ['incomplete_expired', 'free'], ['paused', 'free'],
        ['incomplete', null], ['something_new', null], [null, null],
    ])('%s → %s', (s, t) => expect(tierForStatus(s as string | null)).toBe(t));
});

describe('subscription → user_tiers update', () => {
    it('active 50 GB yearly → Pro 50', () => {
        expect(tierUpdateFromSubscription(sub('active', ['pro_50gb_yearly']))).toEqual({ tier: 'pro', pro_storage_gb: 50, stripe_subscription_id: 'sub_1' });
    });
    it('trialing 100 GB monthly → Pro 100', () => {
        expect(tierUpdateFromSubscription(sub('trialing', ['pro_100gb_monthly']))).toMatchObject({ tier: 'pro', pro_storage_gb: 100 });
    });
    it('canceled → Free, and NOTHING else changes (no storage size written, nothing deleted)', () => {
        const u = tierUpdateFromSubscription(sub('canceled', ['pro_100gb_monthly']));
        expect(u).toEqual({ tier: 'free', stripe_subscription_id: 'sub_1' });
        expect(u).not.toHaveProperty('pro_storage_gb');
    });
    it('Pro status with an unknown / missing / double price → skipped, never a guessed size', () => {
        expect(tierUpdateFromSubscription(sub('active', ['pro_20gb_yearly']))).toHaveProperty('skip');
        expect(tierUpdateFromSubscription(sub('active', [null]))).toHaveProperty('skip');
        expect(tierUpdateFromSubscription(sub('active', ['pro_10gb_yearly', 'pro_50gb_yearly']))).toHaveProperty('skip');
    });
    it('incomplete → skipped (first payment not done)', () => {
        expect(tierUpdateFromSubscription(sub('incomplete', ['pro_10gb_yearly']))).toHaveProperty('skip');
    });
    it('an OLD subscription ending never knocks a user off a newer one', () => {
        const ended = tierUpdateFromSubscription(sub('canceled', ['pro_10gb_yearly'], 'sub_old'));
        expect(shouldApply(ended, 'sub_new')).toBe(false);
        expect(shouldApply(ended, 'sub_old')).toBe(true);
        expect(shouldApply(ended, null)).toBe(false); // nothing on file (Pro set by hand) → never dropped
        expect(shouldApply(tierUpdateFromSubscription(sub('active', ['pro_10gb_yearly'], 'sub_new')), 'sub_old')).toBe(true);
        expect(shouldApply(tierUpdateFromSubscription(sub('active', ['pro_10gb_yearly'], 'sub_new')), null)).toBe(true);
    });
});

describe('checkout body + return URLs', () => {
    it('accepts only 10/50/100 and yearly/monthly', () => {
        expect(parseCheckoutBody({ gb: 50, interval: 'monthly' })).toEqual({ gb: 50, interval: 'monthly', returnPath: '/' });
        expect(parseCheckoutBody({ gb: 20, interval: 'monthly' })).toHaveProperty('error');
        expect(parseCheckoutBody({ gb: '50', interval: 'monthly' })).toHaveProperty('error');
        expect(parseCheckoutBody({ gb: 50, interval: 'weekly' })).toHaveProperty('error');
        expect(parseCheckoutBody(null)).toHaveProperty('error');
    });
    it('return path stays on our site', () => {
        expect(safeReturnPath('/muybridge/abc?x=1#y')).toBe('/muybridge/abc');
        for (const bad of ['//evil.com', 'https://evil.com', '/\\evil.com', 'studio', '', 5, null]) expect(safeReturnPath(bad)).toBe('/');
        expect(billingReturnUrl('https://storytown.us/', '/write', 'done')).toBe('https://storytown.us/write?billing=done');
        expect(billingReturnUrl('https://storytown.us', '//evil.com', 'cancel')).toBe('https://storytown.us/?billing=cancel');
    });
    it('reads and strips ?billing=', () => {
        expect(readBillingReturn('?billing=done&x=1')).toBe('done');
        expect(readBillingReturn('?billing=portal')).toBe('portal');
        expect(readBillingReturn('?billing=nope')).toBeNull();
        expect(withoutBillingReturn('?billing=done&x=1')).toBe('?x=1');
        expect(withoutBillingReturn('?billing=done')).toBe('');
    });
    it('return notes are plain; only the timeout is shown as a problem', () => {
        expect(billingReturnNote('done', 'confirmed')).toEqual({ text: 'Payment confirmed — you’re on Pro.', bad: false });
        expect(billingReturnNote('done', 'timeout').bad).toBe(true);
        expect(billingReturnNote('cancel', 'waiting').text).toMatch(/nothing was charged/);
    });
});

// ── webhook logic ─────────────────────────────────────────────────────────
const USER = '11111111-2222-3333-4444-555555555555';
function harness(s: WebhookSubscription, stored: string | null = null, customerOwner: string | null = USER) {
    const rows: Record<string, Record<string, unknown>> = {};
    const deps: WebhookDeps = {
        retrieveSubscription: vi.fn(async () => s),
        userIdForCustomer: vi.fn(async () => customerOwner),
        readRow: vi.fn(async () => ({ stripe_subscription_id: stored })),
        writeRow: vi.fn(async (id, cols) => { rows[id] = { ...(rows[id] ?? {}), ...cols }; }),
    };
    return { deps, rows };
}
const wsub = (status: string, key: string | null, extra: Partial<WebhookSubscription> = {}): WebhookSubscription =>
    ({ ...sub(status, [key]), customer: 'cus_1', metadata: { user_id: USER }, ...extra });
const ev = (type: string, object: Record<string, unknown>) => ({ id: 'evt_1', type, data: { object } });

describe('webhook: applyBillingEvent', () => {
    it('checkout.session.completed → re-reads the subscription and sets Pro + size + ids', async () => {
        const { deps, rows } = harness(wsub('active', 'pro_50gb_yearly', { metadata: {} }));
        const out = await applyBillingEvent(ev('checkout.session.completed', { id: 'cs_1', mode: 'subscription', subscription: 'sub_1', client_reference_id: USER }), deps);
        expect(out).toMatchObject({ status: 200, result: 'applied' });
        expect(deps.retrieveSubscription).toHaveBeenCalledWith('sub_1');
        expect(rows[USER]).toEqual({ tier: 'pro', pro_storage_gb: 50, stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1' });
    });
    it('is idempotent: the same event twice ends in the same row', async () => {
        const { deps, rows } = harness(wsub('active', 'pro_100gb_monthly'));
        const e = ev('customer.subscription.updated', { id: 'sub_1' });
        await applyBillingEvent(e, deps);
        const first = { ...rows[USER] };
        await applyBillingEvent(e, deps);
        expect(rows[USER]).toEqual(first);
    });
    it('out of order: a stale "created" after "deleted" still writes the CURRENT state (re-read from Stripe)', async () => {
        const { deps, rows } = harness(wsub('canceled', 'pro_10gb_yearly'), 'sub_1');
        await applyBillingEvent(ev('customer.subscription.created', { id: 'sub_1', status: 'active' }), deps);
        expect(rows[USER]).toMatchObject({ tier: 'free' });
    });
    it('deleted → Free; nothing deleted, size left as it was', async () => {
        const { deps, rows } = harness(wsub('canceled', 'pro_50gb_yearly'), 'sub_1');
        await applyBillingEvent(ev('customer.subscription.deleted', { id: 'sub_1' }), deps);
        expect(rows[USER]).toEqual({ tier: 'free', stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1' });
    });
    it('falls back to the customer → user lookup when metadata is missing', async () => {
        const { deps, rows } = harness(wsub('active', 'pro_10gb_monthly', { metadata: null }));
        await applyBillingEvent(ev('customer.subscription.updated', { id: 'sub_1' }), deps);
        expect(deps.userIdForCustomer).toHaveBeenCalledWith('cus_1');
        expect(rows[USER]).toMatchObject({ tier: 'pro', pro_storage_gb: 10 });
    });
    it('our subscription but no user anywhere → 500 so Stripe retries', async () => {
        const { deps } = harness(wsub('active', 'pro_10gb_monthly', { metadata: null }), null, null);
        expect(await applyBillingEvent(ev('customer.subscription.updated', { id: 'sub_1' }), deps)).toMatchObject({ status: 500 });
        expect(deps.writeRow).not.toHaveBeenCalled();
    });
    it('a write failure propagates (route logs it and answers 500)', async () => {
        const { deps } = harness(wsub('active', 'pro_10gb_monthly'));
        deps.writeRow = vi.fn(async () => { throw new Error('db down'); });
        await expect(applyBillingEvent(ev('customer.subscription.updated', { id: 'sub_1' }), deps)).rejects.toThrow('db down');
    });
    it('ignores other event types, one-time checkouts, and other products', async () => {
        const { deps } = harness(wsub('active', 'some_other_product'));
        expect(await applyBillingEvent(ev('invoice.paid', {}), deps)).toMatchObject({ status: 200, result: 'ignored' });
        expect(await applyBillingEvent(ev('checkout.session.completed', { id: 'cs', mode: 'payment' }), deps)).toMatchObject({ result: 'ignored' });
        expect(await applyBillingEvent(ev('customer.subscription.updated', { id: 'sub_1' }), deps)).toMatchObject({ result: 'ignored' });
        expect(deps.writeRow).not.toHaveBeenCalled();
    });
    it('an older subscription ending does not downgrade a user on a newer one', async () => {
        const { deps } = harness(wsub('canceled', 'pro_10gb_yearly'), 'sub_new');
        expect(await applyBillingEvent(ev('customer.subscription.deleted', { id: 'sub_1' }), deps)).toMatchObject({ result: 'unchanged' });
        expect(deps.writeRow).not.toHaveBeenCalled();
    });
    it('"Pro, given free": a subscription.deleted never overwrites a hand-set Pro with no subscription on file', async () => {
        const { deps } = harness(wsub('canceled', 'pro_50gb_yearly'), null);
        expect(await applyBillingEvent(ev('customer.subscription.deleted', { id: 'sub_1' }), deps)).toMatchObject({ status: 200, result: 'unchanged' });
        expect(deps.writeRow).not.toHaveBeenCalled();
    });
    it('a hand-set Pro who then buys: the new subscription is written (Pro always wins)', async () => {
        const { deps, rows } = harness(wsub('active', 'pro_100gb_monthly'), null);
        await applyBillingEvent(ev('checkout.session.completed', { id: 'cs_2', mode: 'subscription', subscription: 'sub_1', client_reference_id: USER }), deps);
        expect(rows[USER]).toMatchObject({ tier: 'pro', pro_storage_gb: 100, stripe_subscription_id: 'sub_1' });
    });
});
