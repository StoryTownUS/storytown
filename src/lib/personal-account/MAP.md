# src/lib/personal-account — the personal copy's free Story Town account

Owner 2026-11-24: the personal copy asks for ONE sign-in at first launch, then never again. Lock:
`__tests__/personal-account-lock.test.tsx` + `personal-account-live-token.test.ts` (LOCKS.md "PERSONAL COPY = ONE FREE SIGN-IN").

## Files
- `config.ts` — `accountUrl()` (live server, env `NEXT_PUBLIC_STORYTOWN_ACCOUNT_URL`, default https://app.storytown.us),
  `accountAuthUrl()` (our Supabase Auth = the OAuth 2.1 Server, env `NEXT_PUBLIC_STORYTOWN_ACCOUNT_AUTH_URL`, default
  https://ktqicdvykudmnaamtpez.supabase.co, the project's own address = token issuer), `oauthClientId()` (env `NEXT_PUBLIC_STORYTOWN_OAUTH_CLIENT_ID` else the
  `STORYTOWN_OAUTH_CLIENT_ID` constant — TODO owner; empty = loud `NO_CLIENT_ID`), `redirectUriFor(origin)`
  (`http://localhost|127.0.0.1:3000–3004/account/callback (Supabase max 10 redirect URIs)`, else a plain reason), `CALLBACK_PATH`, `LICENCE_VERSION` +
  `LICENCE_NAME` (change the version → the tick is asked again).
- `licence.ts` (browser) — the licence tick (owner 2026-11-26): localStorage `storytown-licence` {version, at, recorded,
  problem}; `agreeLicence()`, `needsLicenceTick()`, `recordLicence()` (POST `/api/personal-account/licence` with the
  account token; failure → `problem`, retried every launch by the gate + after the callback), `licenceLine()` (Settings).
- `licence-server.ts` (server) — `licenceText()` (scripts/release/LICENSE-public.txt here, /LICENSE in the public copy),
  `recordOnAccount(userId, body)` (LIVE site: service role `auth.admin.updateUserById` → `user_metadata.licence_accepted`
  {version, at, recorded_at}; Supabase merges metadata keys).
- `update-check.ts` (browser, React-free, 2026-11-26) — `checkForUpdate()` once per launch (module memo; a good answer
  reused 12 h, a failure retried next launch) → POST `/api/personal-account/check-in` {version: APP_VERSION} with
  `accountToken()`; localStorage `storytown-update-check` {checked_at, latest, problem}; `isNewer` (vX.Y[.Z] numeric,
  else false), `noticeVersion` / `dismissUpdate` (`storytown-update-dismissed` = that version), `updateLine` (Settings).
- `check-in-server.ts` (server, LIVE site) — `recordCheckIn(userId, body)` → `user_metadata.personal_copy` {version,
  last_opened}; answers `latest` = the live site's own APP_VERSION (the public copy is cut from the same main).
- `account.ts` (browser, React-free) — `startSignIn` (PKCE S256 via openrouter-connect's helpers, verifier+state in
  sessionStorage) → `finishSignIn(search)` (state check, code exchange) → localStorage `storytown-account`
  {access/refresh token, expires_at, email, name from the token's claims}; `accountToken()` = THE SEAM (authorship now,
  the update check later): live token, refreshed ≤60 s before expiry, null + reason otherwise, never throws;
  `accountStatus()` (asks userinfo → connected or the plain reason) + `accountLine()`; `signOutAccount()`;
  `everSignedIn()` (`storytown-account-seen` stays after sign out → the first-launch screen shows once, ever).
- `forward.ts` (server, THIS computer's Next) — `forwardToAccount(req, path)` (POST to the live server, Authorization
  passed through), `tokenExchange(body)` (form POST /auth/v1/oauth/token as a public client), `userInfo(req)`.
  Can't reach → 503 + "can't reach …".

## How it connects
- `app/api/personal-account/route.ts` (personal only, else 404): POST = token / refresh, GET = userinfo.
- `app/api/personal-account/licence/route.ts`: personal → GET licence text, POST forwarded to the live site; live →
  POST records on the signed-in account (requireUser, dev-bypass refused), GET 404.
- `app/api/personal-account/check-in/route.ts`: personal → POST forwarded; live → requireUser (dev-bypass refused) →
  recordCheckIn; GET 404 everywhere. Owner's People rows read it back (lib/observability people-reads).
- `app/api/authorship/{log,witness}/route.ts`: personal mode → `forwardToAccount` (all checks run on the live server).
- `hooks/use-authorship-capture.ts`: `serverReachable()` / `serverToken` — personal copy uses `accountToken()`;
  `cloudSync` stays off in personal mode.
- UI: `components/personal-account/` (gate in `app/Providers.tsx`, Settings → Authorship `AccountSection`, the
  Settings personal line `PersonalAccountWho`), `app/account/callback/page.tsx`. AD: `authorshipStatus` adds `accountLine`.
- Live site: `app/oauth/consent/page.tsx` + `components/oauth-consent/` (Supabase's block, copied).

## Traps
- NEVER lock the user out: only `everSignedIn()` gates; a dead token / offline never clears the stored account.
- Local data is scoped to the ACCOUNT (owner 2026-11-27, `lib/user-storage.ts` `personalScopeId()`): `personal-<sub>`; the
  first account on a browser keeps the old shared `personal` scope (claim in `storytown-personal-scope-owner`, never
  cleared). No account = scope `anon`. Lock: `__tests__/personal-per-account-lock.test.ts`. Same for the scene
  library / footage DBs (`personalIdbName`) and the disk folder `projects/<sub>/` (`projectDisk.ts` `projectDirsFor`).
- Redirect URIs match EXACTLY in Supabase (port included) — a new port = a new registered URI.
- The licence tick is LOCAL first; nothing about recording it may block the app (offline = `recorded: false`).
- People (observability) shows licence + personal copy only for people WITH recorded AD conversations (its rows).
- Write ONLY your own user_metadata key (Supabase merges keys; sending the whole object would wipe the others).
- The version is APP_VERSION (lib/version.ts) — never package.json "version" (stale 0.1.0).
- Never log a token; it is not a provider key and never goes in the key bag.
