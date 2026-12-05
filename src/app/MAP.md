# App routes

> Studio deleted 2026-11-08 (owner OK); in git history. (`/studio`, `(studio)/`, `components/studio/`, the Studio-only `lib/finish/*` + playback/live-bridge hooks.)

- `sitemap.ts` — public page/story URLs with representative History image URLs.
- `landing/` — public website pages; see its map.
- `api/` — application request handlers.
- `layout.tsx` — shared root layout and providers.
- `Providers.tsx` — client providers + global effects: uncaught/rejection → error log, `installErrorReporter()`
  (lib/reports/auto-errors.ts — automatic error reports, REPORTS-B1), AD style sync, media right-click block.
  Renders `<ProGiftNotice />` once inside AuthProvider (GIVE PRO one-time notice).
- `connect/openrouter/page.tsx` (t_2dabb7c8, KEY-OR1) — the OpenRouter OAuth PKCE callback. Checks sign-in
  (signed out → loud "Sign in first, then connect", nothing saved), calls `finishConnect` (`@/lib/openrouter-connect`),
  saves through the SAME `saveProviderConfig` the manual key paste uses, runs the one honest `validateKey` check
  and records it, then `router.replace`s back to where the user started with `?orConnect=ok|err` for the
  `(pipeline)` layout to pick up. NOT in PUBLIC_PAGES (middleware.ts) — auth-gated like other app pages.
- `account/callback/page.tsx` (personal copy, 2026-11-24) — the Story Town sign-in return (horse "Signing you in…"): `finishSignIn` → `recordLicence` → "/", or the
  reason + Try again. `account/new/page.tsx` (LIVE site) — the "Create a free account" checkpoint: signed in → "You're
  signed in as <email>" + That's me / Not you? (sign out); signed out → "/" sign-up (?next= back); never opens the app.
  `oauth/consent/page.tsx` (LIVE site) — the OAuth 2.1 Server's Authorization Path: Supabase's
  consent block (`components/oauth-consent`) in the welcome room, signed-out → "/" sign-in → back here. `api/personal-account/route.ts` —
  personal only (else 404): token exchange / refresh + userinfo; `api/personal-account/licence/route.ts` — the licence
  tick (personal: GET text, POST forwarded; LIVE: POST → the account's user_metadata); `api/personal-account/check-in/route.ts`
  — the update check (personal: POST forwarded; LIVE: POST → `user_metadata.personal_copy` + answers `latest`; GET 404). `api/authorship/{log,witness}`: personal → forwarded to
  the live server (lib/personal-account/forward.ts).
- `observability/` (AD-O1b) — owner-only page, not linked anywhere. `page.tsx` (shell, noindex) →
  `ObservabilityClient.tsx` (tabs: AD; range 24h/7d/30d + page filter; any 404 from the API, or a failed first
  request → `notFound()`) → `ADReportView.tsx` (pure: plain text + number columns). Owner check + math:
  `src/lib/observability/` (see its map). API: `api/observability/ad/route.ts`.

- `lab/page.tsx`: its loading screens are `PageWaiting` (the horse) — no text of its own.

## Traps
- Sign-in in a route: use `checkSignIn` (`lib/sign-in-check.ts`) — "can't reach the cloud" answers 503 (`cloudUnreachableResponse`),
  never 401 / 404 / recording:false. Owner routes: `notFoundResponse(req)` (with req). Lock: record-never-silent-lock.test.ts.
- `/mobile` in personal mode shows one plain line (the companion syncs through the online account) — the real page is
  `MobileCompanion` in the same file (a page file may export only Next's names).
- `page`/`layout`/`route` files export ONLY Next's own names; helpers go in a sibling file (`api/capabilities/video-catalog.ts`,
  `api/chat/fallbacks.ts`, `api/chat/open-thought/chat-error-kind.ts`). tsc passes, `next build` fails. Lock: build-route-exports-lock.test.ts.
- `api/proxy-media`: a GPU result is fetched ONLY as a `/view` link on the machine named in the `x-storytown-comfy`
  header, token as a header (the `access_token` copy dropped), no redirects, `private` cache — never widen it to any host.
- `api/providers`, `api/look/train`, `api/look/workflows`: the user's GPU + token come from that header (env = dev box only).
- Keep app and public-site scope separate. Host rewrites live in `src/middleware.ts`.
- `/observability` shows NOTHING until its API answered for the owner; the 404 decision is the server's.
- An AI route never answers 502 (Cloudflare swaps a 502 body for its own HTML page): plain words + `aiErrorKind(err)` (lib/llm/bridge-text) + 500 (402 out of credits). Lock: `ai-routes-never-502.test.ts` (billing / authorship / observability / ad-metrics / cloud-gpu / GPU proxies are not AI and are left alone).
- `globals.css` shadcn tokens (2026-11-29): `--popover`, `--card`, `--muted(-foreground)`, `--border`, `--background`, `--foreground`, `--input`, `--ring`, `--destructive` at `:root[data-theme=dark|light]` from the surface tokens + `@theme inline` `--color-popover` / `--color-card` (Tailwind v4 draws `bg-popover` ONLY with a --color-* entry). Trap: `--accent` is the app's ORANGE (shot-cards, VisualBible, settings-window) — never set it to the shadcn grey; `muted`/`accent`/`primary` are not mapped (they'd switch on ~150 class uses). Lock `loading-leftovers-lock`.
