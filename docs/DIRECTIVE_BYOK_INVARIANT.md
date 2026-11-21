# Directive — The BYOK Invariant (one rule, written down once, so we stop going in circles)

> **Date.** 2026-06-08. Owner: Alejandro. **Priority: blocking — this is the non-negotiable.**
> We keep rediscovering the *same* violation in new files (hostFrame, now key-bag). This doc states the
> rule **once**, lists **every** place it must hold, and fixes the open one. From now on, "is this BYOK-
> clean?" has a single reference answer.

---

## The invariant (memorize this sentence)
> **A provider's API key may only come from the user, per request. The server never supplies, substitutes,
> or falls back to a provider key on a user's behalf. The only secrets the server may hold are for OUR OWN
> infrastructure (Supabase, our DB) — never a provider's generation key.**

Two categories, one line between them:
- **Provider keys** (GOOGLE_AI_API_KEY, FAL_KEY, LTX_DIRECT_API_KEY, KLING_API_KEY, RUNWAY_API_KEY,
  REPLICATE_API_TOKEN, OPENAI_API_KEY, ELEVENLABS_API_KEY, … everything in `CLIENT_KEY_TO_ENV`) →
  **USER-ONLY. Never from server env.**
- **Our infrastructure** (NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY / ANON_KEY, our DB) →
  **server env is correct** — it's *ours*, not a provider's. (This is why `hostFrame()` via our Supabase is
  allowed and the fal-CDN upload was not.)

If no user key is present for the provider a request needs → **fail with the friendly "add your {provider}
key" error (M3.2p). Never silently generate on a server key.**

## Why "park it" was wrong
A server `GOOGLE_AI_API_KEY` in env means a deployed, key-less user silently spends the deployer's Google
credits. That is exactly "hardwired, not fully BYOK." It doesn't matter that it's invisible on Alejandro's
local box — the rule is about what the *code permits*, not what today's environment happens to contain.

---

## The open violation — `src/lib/ai/key-bag.ts`
`buildKeyBag()` (L43–74) loads **all provider keys from `process.env` as a baseline** (L46–52), then overlays
user keys. So a user with no key inherits the **server's** provider key. **That baseline is the violation.**

### The fix
1. **Stop loading provider keys from env.** Remove the L46–52 env baseline for everything in
   `CLIENT_KEY_TO_ENV`. Provider keys enter **only** via the client `providerKeys` overlay (L60–66).
2. **Keep loading OUR-infra env vars** — Supabase URL/keys, and `COMFYUI_URL` only if it's user-config (it's
   a local endpoint, treat as user-supplied, not a provider secret). Our infrastructure stays in env.
3. **No key → structured error, not fallback.** When the resolved bag lacks the needed provider key, the
   router throws the `MissingKeyError` that surfaces as "Add your {provider} key in Settings" — never a
   silent server-key generation.
4. **Apply to BOTH call sites.** `buildKeyBag` is used in `generate-video/route.ts` **and**
   `capabilities/route.ts`. The capabilities/reachability check (what the picker shows as "available") must
   also reflect **user-only** keys — otherwise a provider lights up as available just because the *server*
   has a key. Fix both, or the grey-out logic lies.

### The transition cost (flag to Alejandro — so your live test isn't surprised)
Once the env baseline is gone, **your own keys must live in the in-app Settings panel** (they persist to
localStorage and ride along as `providerKeys`), not in `.env`. If you've been relying on `.env` provider
keys for local testing, you'll get the "add your key" error until you enter them in Settings once. That's
BYOK working as designed — you're now testing exactly what a real user experiences. (Supabase stays in
`.env` — that's ours.)

---

## The enforcement list — every place the invariant must hold (the anti-circling checklist)
| Surface | Provider key source | Status |
|---|---|---|
| Frame hosting (`hostFrame`) | OUR Supabase (no provider key) | ✅ fixed (M3.2v-B) |
| Video key resolution (`key-bag.ts`) | user-only, per request | ❌ **fix now (this directive)** |
| Capability/reachability (`capabilities/route.ts`) | user-only | ❌ **fix now (same bag)** |
| Veo download-auth append (bridge L890 / legacy L163) | user's `keyBag` key | ✅ clean *once key-bag is user-only* |
| Image generation routes | user-only | ⏳ audit (MGP-5 touched this — confirm no env baseline) |
| Develop / LLM routes | user-only | ⏳ audit (MGP-2 — confirm) |
| Voice / SFX routes | user-only | ⏳ audit (MGP-3 — confirm) |

> When a new provider/route is added, it gets a row here and must read **user-only**. This table is the
> single answer to "is it BYOK?" — so we never rediscover it in a fourth file.

## What NOT to do
- **Do NOT** read any provider key from `process.env` in the request path.
- **Do NOT** silently fall back to a server key when the user has none — error instead.
- **Do NOT** remove OUR-infra env vars (Supabase) — those are ours and required.
- **Do NOT** treat this as done until BOTH `buildKeyBag` call sites and the audit rows are confirmed.

## Verification (browser gate — Alejandro)
1. `tsc` clean + boots.
2. **The BYOK test:** with **no provider keys in Settings** (and even with keys in `.env`), a generation
   **fails** with "add your {provider} key" — it does **not** silently run on a server key.
3. Enter your key in **Settings** → the same generation **succeeds** (`provider:` as expected).
4. Capabilities/picker shows a provider as available **only** when *your* key for it is present — not when
   only the server env has it.
5. Supabase-backed `hostFrame()` still works (our infra, unaffected).

## Commit message
```
fix(byok): provider keys are user-only — remove server env fallback (the BYOK invariant)

buildKeyBag() no longer seeds provider keys from process.env; provider keys come solely
from the per-request client providerKeys overlay. Missing key -> MissingKeyError ("add your
{provider} key") instead of a silent server-key generation. OUR-infra env vars (Supabase)
unchanged. Applied to both buildKeyBag call sites (generate-video + capabilities) so the
reachability/grey-out logic reflects user-only keys. Codifies the BYOK invariant
(DIRECTIVE_BYOK_INVARIANT.md) so it stops resurfacing per-file.
```
