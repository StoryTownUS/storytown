# components/oauth-consent — "Sign in with Story Town" consent (live site)

COPIED VERBATIM from the Supabase UI Library block `oauth-consent-nextjs` (https://supabase.com/ui/docs/nextjs/oauth-consent,
registry https://supabase.com/library/r/oauth-consent-nextjs.json, Apache-2.0). Import paths changed; `oauth-consent.tsx` is
restyled + reworded (owner 2026-11-27: Story Town logo, "Sign in to your Story Town app?", App / Goes back to / Your account /
Shares, Cancel / "Yes, sign me in", "Not you? Use another account" = the app's `signOut` + reload). The hook is untouched. Re-copy, never rewrite.
- `oauth-consent.tsx` — `OAuthConsent` / `OAuthConsentCard` (Deny / Allow access).
- `use-oauth-consent.ts` — signed out → `signInPath?next=…`; `getAuthorizationDetails` / `approveAuthorization` / `denyAuthorization`.
- `safe-next-path.ts` — same-origin path check (block dependency).
- `supabase-client.ts` (ours) — the block's `createClient` = our `getSupabase`.
- `remember-return.tsx` (ours) — `rememberReturnTo` so Google sign-in comes back to the consent page.
Page: `app/oauth/consent/page.tsx` (signInPath "/", productName "Story Town"; personal copy → one plain line).
