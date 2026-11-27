# src/lib/billing — Stripe payments for Pro (Job 54, TEST mode)

One paid plan, Pro, 3 storage stops from `PRO_STORAGE_STOPS` (`@/lib/plans`, the ONE source).
Stripe prices are found by LOOKUP KEY `pro_<gb>gb_<yearly|monthly>` — never a hard-coded price id.

## Files
- `stripe-map.ts` — PURE (no SDK, no React): `lookupKeyFor`/`parseLookupKey`, `PRO_LOOKUP_KEYS`,
  `tierForStatus` (active/trialing/past_due → pro; canceled/unpaid/incomplete_expired/paused → free;
  incomplete/unknown → null = leave as is), `tierUpdateFromSubscription`, `shouldApply` (an old sub ending
  never downgrades a newer one), `parseCheckoutBody`, `safeReturnPath`, `billingReturnUrl`,
  `readBillingReturn`/`readReturnGb`/`withoutBillingReturn` (`?billing=done|cancel|portal|changed|ending`, `&gb=`),
  `billingReturnNote(kind, state, line)`.
- `plan-change.ts` — PURE (Job 55): `buildUpdateFlow` (flow_data `subscription_update_confirm`, one item → new
  price, qty 1) / `buildCancelFlow` (`subscription_cancel`), both `after_completion` redirect back; `parseChangeBody`,
  `ourItem`/`summarizeSubscription`, `planActionFor` (button), `planLine`, `SWITCH_TO_FREE_NOTE`, `isProGivenFree`.
- `checkout-customer.ts` — PURE: `checkoutCustomer(deps)` (409 ONLY on a live sub; hand-set Pro may buy; stale
  "No such customer" → new customer saved over it, loud warn) + `isMissingCustomerError`.
- `webhook-apply.ts` — `applyBillingEvent(event, deps)`: the webhook's logic with Stripe/DB passed in as
  functions. Re-reads the subscription from Stripe and writes the ABSOLUTE state → idempotent and
  order-safe. User = sub.metadata.user_id → checkout client_reference_id → customer lookup; none → 500.
- `stripe-server.ts` — SERVER ONLY: `getStripe()` (STRIPE_SECRET_KEY), `getServiceSupabase()`
  (SUPABASE_SERVICE_ROLE_KEY), `requireBillingUser` (Supabase JWT, NO dev bypass), `readBillingRow`/
  `writeBillingRow` (user_tiers upsert), `priceFor` (by lookup key), `liveProSubscription`, `appOrigin`
  (APP_ORIGIN env or request origin), `errText`, `BillingConfigError` (→ 503).
- `billing-client.ts` — browser: `startCheckout` / `openBillingPortal` / `changeProPlan(gb, interval)` / `switchToFree`
  / `fetchCurrentSubscription` → our routes with
  the session token, then `location.assign(url)`. Throws plain sentences.
- `use-billing-return.ts` — `useBillingReturn(refreshTier, now)`: reads + strips `?billing=` (same page), polls `refreshTier`
  (2 s × 15) until `returnConfirmed` (done → Pro; changed → Pro at `&gb=`), then ONE `planLine`; loud on timeout.

## Routes (src/app/api/billing/)
- `checkout/route.ts` POST {gb, interval, returnPath} → {url}. Reuses/creates the customer (idempotency key per
  user), stores `stripe_customer_id`, 409 only on a LIVE sub (`checkout-customer.ts`), automatic_tax, metadata.user_id.
- `portal/route.ts` POST {returnPath} → {url} (Customer Portal). 404 if no customer yet.
- `change/route.ts` (Job 55) GET → {current} (live sub summary); POST {to:pro,gb,interval} | {to:free} → portal session
  with flow_data so Stripe shows ONLY confirm / cancel, back to `?billing=changed&gb=` / `?billing=ending`. 409 = same plan.
- `webhook/route.ts` — raw body + `stripe-signature` + STRIPE_WEBHOOK_SECRET; public in middleware
  (`PUBLIC_API_PREFIXES`) because Stripe has no user — the signature IS the auth.
- Return lands on `<path>?billing=…`: `(pipeline)/layout.tsx` opens Settings, `SettingsPanel` starts on Plan.
- Return bug (Job 55): the `(pipeline)/layout.tsx` auth guard bounced a no-user page load to "/" and "/" then followed
  stale `storytown-studio-return-step` (→ /bible) or the Writer's Room. Now the guard re-checks `getSession()` and
  bounces to `/?next=<page>` (`@/lib/return-to`, + sessionStorage); "/" sends the signed-in user back there first.
- Webhook: `customer.subscription.updated` already maps the new lookup key → `pro_storage_gb` (size/interval change).

## Env (server only, never NEXT_PUBLIC, never logged)
STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, SUPABASE_SERVICE_ROLE_KEY, optional APP_ORIGIN.

- GIVE PRO: `webhook-apply` clears a gift (`pro_gift_until` null, ended_at, reason `paid` / `date` if already past) in the
  SAME write when Stripe applies Pro; the route's readRow adds `readGiftUntil` (stripe-server; missing column before
  migration 029 = no gift, warned). `plan-change.ts` `proGiftLine(date)` = "Pro, given by Storytown until <date>".
## Traps
- Never parse the webhook body before `constructEvent` — the signature is over the RAW text (`req.text()`).
- Never trust the event's copy of the subscription (events arrive out of order) — re-retrieve it.
- Going to Free changes ONLY `tier` (+ sub id). Never delete files or reset `pro_storage_gb`. A downgrade applies ONLY
  when the row's `stripe_subscription_id` IS that sub — none on file (Pro set by hand) → never dropped.
- Never 409 checkout on `tier=pro` — only on a live Stripe sub. A saved sandbox `cus_` under the live key = "No such
  customer": replace it (new idempotency key), never fail; change GET reports it as no subscription.
- A Pro status with no known lookup key is SKIPPED (logged), never guessed.
- Billing columns are written only by the service role (migration 012); the browser can't write them.
- Portal config (checked in the sandbox 2026-11-06): "Customers can switch plans" OFF, no products listed. All 6 prices sit on ONE product (StoryTown Pro), which the portal list cannot hold; plan changes go through the app's own subscription_update_confirm flow with the exact price. Cancel
  retention offers OFF (owner: cancelling as easy as buying). Supabase Redirect URLs must allow localhost:3000
  or OAuth falls back to the Site URL (app.storytown.us).
- Tests: `src/__tests__/billing-stripe-map.test.ts`, `billing-plan-change.test.ts`, `billing-checkout-customer.test.ts`, `plan-tab-render.test.ts`.
