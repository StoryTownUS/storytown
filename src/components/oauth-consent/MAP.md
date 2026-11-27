# components/oauth-consent — "Sign in with Story Town" consent (live site)

COPIED VERBATIM from the Supabase UI Library block `oauth-consent-nextjs` (https://supabase.com/ui/docs/nextjs/oauth-consent,
registry https://supabase.com/library/r/oauth-consent-nextjs.json, Apache-2.0). Only import paths changed. Re-copy, never rewrite.
- `oauth-consent.tsx` — `OAuthConsent` / `OAuthConsentCard` (Deny / Allow access).
- `use-oauth-consent.ts` — signed out → `signInPath?next=…`; `getAuthorizationDetails` / `approveAuthorization` / `denyAuthorization`.
- `safe-next-path.ts` — same-origin path check (block dependency).
- `supabase-client.ts` (ours) — the block's `createClient` = our `getSupabase`.
- `remember-return.tsx` (ours) — `rememberReturnTo` so Google sign-in comes back to the consent page.
Page: `app/oauth/consent/page.tsx` (signInPath "/", productName "Story Town"; personal copy → one plain line).
