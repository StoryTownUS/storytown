/** Job 55 — change / cancel Pro inside our app: flow_data builders, request parsing, the action button,
 *  the return line, the return-to bounce, and the yearly-saving math. */
import { describe, it, expect } from 'vitest';
import {
    buildUpdateFlow, buildCancelFlow, parseChangeBody, summarizeSubscription, ourItem, planActionFor, planLine,
} from '@/lib/billing/plan-change';
import { billingReturnUrl, readBillingReturn, readReturnGb, withoutBillingReturn, billingReturnNote } from '@/lib/billing/stripe-map';
import { returnConfirmed } from '@/lib/billing/use-billing-return';
import { safeReturnTo, bounceUrl, readReturnTo } from '@/lib/return-to';
import { PRO_STORAGE_STOPS, yearlySavingPercent, proShortPrice, bestValueGb } from '@/lib/plans';

describe('flow_data builders', () => {
    it('update confirm = ONE item → new price, quantity 1, redirect back', () => {
        expect(buildUpdateFlow({ subscriptionId: 'sub_1', itemId: 'si_1', priceId: 'price_100y', returnUrl: 'http://localhost:3000/bible?billing=changed&gb=100' })).toEqual({
            type: 'subscription_update_confirm',
            subscription_update_confirm: { subscription: 'sub_1', items: [{ id: 'si_1', price: 'price_100y', quantity: 1 }] },
            after_completion: { type: 'redirect', redirect: { return_url: 'http://localhost:3000/bible?billing=changed&gb=100' } },
        });
    });
    it('cancel = only the cancel page, no retention, redirect back', () => {
        const f = buildCancelFlow({ subscriptionId: 'sub_1', returnUrl: 'http://x/storyboard?billing=ending' });
        expect(f).toEqual({
            type: 'subscription_cancel',
            subscription_cancel: { subscription: 'sub_1' },
            after_completion: { type: 'redirect', redirect: { return_url: 'http://x/storyboard?billing=ending' } },
        });
        expect(JSON.stringify(f)).not.toContain('retention');
    });
});

describe('parseChangeBody', () => {
    it('accepts a real stop + interval, or Free', () => {
        expect(parseChangeBody({ to: 'pro', gb: 100, interval: 'yearly', returnPath: '/bible' })).toEqual({ to: 'pro', gb: 100, interval: 'yearly', returnPath: '/bible' });
        expect(parseChangeBody({ to: 'free', returnPath: 'https://evil' })).toEqual({ to: 'free', returnPath: '/' });
    });
    it('refuses anything else, in plain words', () => {
        expect(parseChangeBody({ to: 'pro', gb: 20, interval: 'yearly' })).toHaveProperty('error');
        expect(parseChangeBody({ to: 'pro', gb: 10, interval: 'weekly' })).toHaveProperty('error');
        expect(parseChangeBody({})).toHaveProperty('error');
        expect(parseChangeBody(null)).toHaveProperty('error');
    });
});

describe('summarizeSubscription', () => {
    const sub = (key: string | null, extra: object = {}) => ({
        id: 'sub_1', status: 'active',
        items: { data: [{ id: 'si_1', current_period_end: 1800000000, price: { lookup_key: key } }] }, ...extra,
    });
    it('reads gb + interval from the lookup key; renews → endsAt null', () => {
        expect(summarizeSubscription(sub('pro_50gb_monthly'))).toEqual({ gb: 50, interval: 'monthly', endsAt: null });
        expect(ourItem(sub('pro_50gb_monthly'))?.id).toBe('si_1');
    });
    it('set to cancel → endsAt = period end (or cancel_at)', () => {
        expect(summarizeSubscription(sub('pro_10gb_yearly', { cancel_at_period_end: true }))?.endsAt).toBe(1800000000);
        expect(summarizeSubscription(sub('pro_10gb_yearly', { cancel_at: 1700000000 }))?.endsAt).toBe(1700000000);
    });
    it('not one of ours → null (never guess)', () => {
        expect(summarizeSubscription(sub('other'))).toBeNull();
        expect(summarizeSubscription(sub(null))).toBeNull();
    });
});

describe('planActionFor (the one button)', () => {
    const base = { isFree: false, signedIn: true };
    it('Free → Upgrade with size + short price', () => {
        expect(planActionFor({ ...base, isFree: true, picked: { gb: 10, interval: 'yearly' }, current: null }))
            .toEqual({ kind: 'upgrade', label: 'Upgrade · 10 GB · $48/yr', disabled: false });
    });
    it('Pro, same stop + interval → disabled "Your current plan"', () => {
        expect(planActionFor({ ...base, picked: { gb: 50, interval: 'yearly' }, current: { gb: 50, interval: 'yearly' } }))
            .toEqual({ kind: 'current', label: 'Your current plan', disabled: true });
    });
    it('Pro, other stop or interval → "Change to 100 GB · $84/yr"', () => {
        expect(planActionFor({ ...base, picked: { gb: 100, interval: 'yearly' }, current: { gb: 10, interval: 'yearly' } }).label).toBe('Change to 100 GB · $84/yr');
        expect(planActionFor({ ...base, picked: { gb: 10, interval: 'monthly' }, current: { gb: 10, interval: 'yearly' } }))
            .toEqual({ kind: 'change', label: 'Change to 10 GB · $6/mo', disabled: false });
    });
    it('Pro, same stop, interval unknown yet → waits (never a maybe-no-op)', () => {
        expect(planActionFor({ ...base, picked: { gb: 10, interval: 'yearly' }, current: { gb: 10, interval: null } }).kind).toBe('checking');
    });
    it('signed out → disabled', () => {
        expect(planActionFor({ ...base, signedIn: false, picked: { gb: 100, interval: 'yearly' }, current: { gb: 10, interval: 'yearly' } }).disabled).toBe(true);
    });
});

describe('return from Stripe', () => {
    it('?billing=changed&gb=100 is read, then stripped (other params kept)', () => {
        const url = billingReturnUrl('http://localhost:3000/', '/storyboard', 'changed', 100);
        expect(url).toBe('http://localhost:3000/storyboard?billing=changed&gb=100');
        const search = '?x=1&billing=changed&gb=100';
        expect(readBillingReturn(search)).toBe('changed');
        expect(readReturnGb(search)).toBe(100);
        expect(withoutBillingReturn(search)).toBe('?x=1');
        expect(readBillingReturn('?billing=ending')).toBe('ending');
        expect(readReturnGb('?gb=7')).toBeNull();
    });
    it('confirmed only when the plan matches what was bought', () => {
        expect(returnConfirmed('changed', 100, 'pro', 10)).toBe(false);
        expect(returnConfirmed('changed', 100, 'pro', 100)).toBe(true);
        expect(returnConfirmed('done', null, 'pro', 10)).toBe(true);
        expect(returnConfirmed('done', null, 'free', null)).toBe(false);
    });
    it('ONE plain line', () => {
        expect(planLine('pro', 100)).toBe('You’re on Pro 100 GB.');
        expect(planLine('free', null)).toBe('You’re on Free.');
        expect(planLine('pro', 10, Date.UTC(2027, 0, 15, 12) / 1000)).toBe('You’re on Pro 10 GB until Jan 15, 2027 — then Free. Your work stays.');
        expect(billingReturnNote('changed', 'confirmed', 'You’re on Pro 100 GB.')).toEqual({ text: 'You’re on Pro 100 GB.', bad: false });
        expect(billingReturnNote('changed', 'timeout', 'You’re on Pro 10 GB.').bad).toBe(true);
    });
});

describe('return-to (the guard never loses the page)', () => {
    it('bounces to /?next=<exact page>', () => {
        expect(bounceUrl('/storyboard?billing=done')).toBe('/?next=%2Fstoryboard%3Fbilling%3Ddone');
        expect(readReturnTo('?next=%2Fstoryboard%3Fbilling%3Ddone')).toBe('/storyboard?billing=done');
        expect(bounceUrl('/')).toBe('/');
    });
    it('same-site paths only', () => {
        expect(safeReturnTo('//evil.com')).toBeNull();
        expect(safeReturnTo('https://app.storytown.us/bible')).toBeNull();
        expect(safeReturnTo('/bible#x')).toBe('/bible');
        expect(safeReturnTo('/\\evil')).toBeNull();
    });
});

describe('yearly saving math (computed from PRO_STORAGE_STOPS, never typed)', () => {
    it('round((monthly*12 - yearlyTotal) / (monthly*12) * 100)', () => {
        for (const s of PRO_STORAGE_STOPS) {
            expect(yearlySavingPercent(s.gb)).toBe(Math.round(((s.monthly * 12 - s.yearlyTotal) / (s.monthly * 12)) * 100));
        }
    });
    it('final prices (owner): 10 GB 33%, 50 GB 40%, 100 GB 50% — and 100 GB is Best value', () => {
        expect(PRO_STORAGE_STOPS.map(s => yearlySavingPercent(s.gb))).toEqual([33, 40, 50]);
        expect(bestValueGb()).toBe(100);
    });
    it('short prices', () => {
        expect(proShortPrice(100, 'yearly')).toBe('$84/yr');
        expect(proShortPrice(50, 'monthly')).toBe('$10/mo');
    });
});
