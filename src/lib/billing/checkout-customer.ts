/* Billing — which Stripe customer a Checkout uses (SDK-free, DB-free; the route passes in deps, so this
 * is tested without Stripe or Supabase).
 *  - Saved customer with a LIVE Pro subscription → conflict (409, no second subscription).
 *  - Saved customer, no live subscription (e.g. Pro set by hand = "Pro, given free") → reuse it, go on.
 *  - Saved customer Stripe has never heard of ("No such customer" — e.g. a sandbox id under the live key)
 *    → make a NEW customer, save it over the stale one, go on. Logged loudly, never silent.
 *  - No saved customer → make one, save it. */

export interface CheckoutCustomerDeps {
    userId: string;
    storedCustomerId: string | null;
    /** Does this customer have a live StoryTown Pro subscription? Throws Stripe's error on a missing customer. */
    hasLiveSubscription(customerId: string): Promise<boolean>;
    /** Create a customer; `idempotencyKey` stops two quick clicks making two customers. Returns its id. */
    createCustomer(idempotencyKey: string): Promise<string>;
    saveCustomer(customerId: string): Promise<void>;
    warn(message: string): void;
}

export type CheckoutCustomer =
    | { customerId: string; replaced: string | null }
    | { conflict: string };

export const ALREADY_PRO_MESSAGE = 'You already have Pro. Use “Manage subscription” to change size or cancel.';

/** True for Stripe's "No such customer" (resource_missing on a customer). Reads any thrown shape. */
export function isMissingCustomerError(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const e = err as { code?: unknown; param?: unknown; message?: unknown; raw?: { code?: unknown; param?: unknown; message?: unknown } };
    const code = e.code ?? e.raw?.code;
    const param = e.param ?? e.raw?.param;
    const message = String(e.message ?? e.raw?.message ?? '');
    if (/no such customer/i.test(message)) return true;
    return code === 'resource_missing' && param === 'customer';
}

export async function checkoutCustomer(d: CheckoutCustomerDeps): Promise<CheckoutCustomer> {
    const make = async (key: string, replaced: string | null) => {
        const id = await d.createCustomer(key);
        await d.saveCustomer(id);
        return { customerId: id, replaced };
    };

    if (!d.storedCustomerId) return make(`storytown-customer-${d.userId}`, null);

    try {
        // Only a REAL live subscription blocks a new one — a hand-set Pro has none, so it may buy.
        if (await d.hasLiveSubscription(d.storedCustomerId)) return { conflict: ALREADY_PRO_MESSAGE };
        return { customerId: d.storedCustomerId, replaced: null };
    } catch (err) {
        if (!isMissingCustomerError(err)) throw err;
        const stale = d.storedCustomerId;
        d.warn(`[billing/checkout] STALE STRIPE CUSTOMER for user ${d.userId}: ${stale} does not exist under this Stripe key (sandbox id under the live key?). Making a new customer and saving it over the old one.`);
        // A different key from the first-time one: that key may already belong to the stale customer.
        return make(`storytown-customer-${d.userId}-replaces-${stale}`, stale);
    }
}
