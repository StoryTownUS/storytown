/* Checkout's Stripe customer pick: "Pro, given free" may buy; a stale saved customer self-heals (loudly). */

import { describe, it, expect, vi } from 'vitest';
import { checkoutCustomer, isMissingCustomerError, ALREADY_PRO_MESSAGE, type CheckoutCustomerDeps } from '@/lib/billing/checkout-customer';
import { isProGivenFree, PRO_GIVEN_FREE_LINE, planActionFor } from '@/lib/billing/plan-change';

const USER = 'u-1';
const noSuchCustomer = () => Object.assign(new Error("No such customer: 'cus_sandbox'"), { type: 'StripeInvalidRequestError', code: 'resource_missing', param: 'customer' });

function deps(stored: string | null, live: boolean | Error = false): CheckoutCustomerDeps & { saved: string[] } {
    const saved: string[] = [];
    return {
        saved,
        userId: USER,
        storedCustomerId: stored,
        hasLiveSubscription: vi.fn(async () => { if (live instanceof Error) throw live; return live; }),
        createCustomer: vi.fn(async () => 'cus_new'),
        saveCustomer: vi.fn(async (id: string) => { saved.push(id); }),
        warn: vi.fn(),
    };
}

describe('checkoutCustomer', () => {
    it('no saved customer → makes one with the first-time key and saves it', async () => {
        const d = deps(null);
        expect(await checkoutCustomer(d)).toEqual({ customerId: 'cus_new', replaced: null });
        expect(d.createCustomer).toHaveBeenCalledWith(`storytown-customer-${USER}`);
        expect(d.saved).toEqual(['cus_new']);
    });
    it('a REAL live subscription → conflict (409), nothing made', async () => {
        const d = deps('cus_1', true);
        expect(await checkoutCustomer(d)).toEqual({ conflict: ALREADY_PRO_MESSAGE });
        expect(d.createCustomer).not.toHaveBeenCalled();
    });
    it('"Pro, given free" (tier pro, no live subscription) → reuses the customer and may buy', async () => {
        const d = deps('cus_1', false);
        expect(await checkoutCustomer(d)).toEqual({ customerId: 'cus_1', replaced: null });
        expect(d.createCustomer).not.toHaveBeenCalled();
        expect(d.saved).toEqual([]);
    });
    it('stale saved customer ("No such customer") → new customer, saved over it, logged loudly', async () => {
        const d = deps('cus_sandbox', noSuchCustomer());
        expect(await checkoutCustomer(d)).toEqual({ customerId: 'cus_new', replaced: 'cus_sandbox' });
        expect(d.createCustomer).toHaveBeenCalledWith(`storytown-customer-${USER}-replaces-cus_sandbox`);
        expect(d.saved).toEqual(['cus_new']);
        expect(d.warn).toHaveBeenCalledWith(expect.stringMatching(/STALE STRIPE CUSTOMER.*cus_sandbox/));
    });
    it('any other Stripe error is thrown, never swallowed', async () => {
        const d = deps('cus_1', new Error('Stripe is down'));
        await expect(checkoutCustomer(d)).rejects.toThrow('Stripe is down');
        expect(d.createCustomer).not.toHaveBeenCalled();
    });
    it('isMissingCustomerError reads Stripe shapes only', () => {
        expect(isMissingCustomerError(noSuchCustomer())).toBe(true);
        expect(isMissingCustomerError({ raw: { code: 'resource_missing', param: 'customer', message: 'x' } })).toBe(true);
        expect(isMissingCustomerError({ code: 'resource_missing', param: 'price', message: 'No such price' })).toBe(false);
        expect(isMissingCustomerError(new Error('network'))).toBe(false);
        expect(isMissingCustomerError(null)).toBe(false);
    });
});

describe('"Pro, given free" in the Plan tab', () => {
    const base = { isFree: false, paymentsOpen: true, sub: null, subError: null } as const;
    it('only when Pro + Stripe answered "no subscription" (no error, not still asking)', () => {
        expect(isProGivenFree(base)).toBe(true);
        expect(isProGivenFree({ ...base, sub: undefined })).toBe(false);
        expect(isProGivenFree({ ...base, subError: 'boom' })).toBe(false);
        expect(isProGivenFree({ ...base, isFree: true })).toBe(false);
        expect(isProGivenFree({ ...base, paymentsOpen: false })).toBe(false);
        expect(isProGivenFree({ ...base, sub: { gb: 10, interval: 'yearly', endsAt: null } })).toBe(false);
        expect(PRO_GIVEN_FREE_LINE).toBe('Pro, given free');
    });
    it('its size buttons go to Checkout (upgrade), not change — current is passed as null', () => {
        const a = planActionFor({ isFree: false, signedIn: true, picked: { gb: 50, interval: 'yearly' }, current: null });
        expect(a.kind).toBe('upgrade');
    });
});
