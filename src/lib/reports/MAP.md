# src/lib/reports — in-app bug reports + automatic error reports → Discord

Owner ask (2026-11-08, via ops chat): "Report a bug" in the app menu + automatic error reports, posted to the team's
Discord (#bug-reports, #app-errors). The AD has the same "Report a bug" action (one action, two doors).

## Files
- `contract.ts` (Axon) — THE wire shape `ReportBody` / `ReportResponse` + `REPORT_LIMITS`. Both the route and the
  browser import it; never redefine these types elsewhere.
- `scrub.ts` (REPORTS-A, server card — PURE, no server imports, the browser imports it too) — `scrubText(s, maxChars)`
  strips key-shaped strings (sk-/sk-ant-/AIza/fal uuid:hex/r8_/xai-/hf_/Bearer/JWT), `key=`/`token=`/`api_key=`/
  `apikey=`/`secret=` URL params, any hex/base64 run ≥32 chars, `data:` URLs, e-mails, and long quoted runs (>40
  chars) → `"[text removed]"`, then cuts to maxChars. `stackTop(stack, lines)` = first N lines, each scrubbed.
  `errorFingerprint(message, stackTop, screen)` = normalised message + first stack frame (file:function, no
  line/col) + screen — stable de-dupe key, no hashing.
- `discord-server.ts` (REPORTS-A, server only — never import from client code) — `sendBugReport()` posts to
  DISCORD_BUG_WEBHOOK_URL (#bug-reports; multipart + `attachment://` image when a screenshot is present).
  `sendErrorReport()` posts to DISCORD_ERROR_WEBHOOK_URL (#app-errors), de-duped by `errorFingerprint` for
  `REPORT_LIMITS.dedupeWindowMs`: repeat fingerprint → `PATCH .../messages/{id}` title becomes "App error ×N"
  (result `'counted'`); PATCH 404 (message deleted) → falls through and posts fresh (result `'posted'`, count
  reset to 1). Dedupe store: Upstash Redis via `getRedisOrNull()` (from `rate-limit.ts`) when configured, else a
  module-level `Map` with a `setTimeout` self-cleanup. Always `allowed_mentions: { parse: [] }`. Discord
  non-2xx/network failure → `throw new Error('plain words')`, NEVER the webhook URL.
- `client.ts` (REPORTS-B1, browser) — `screenOf(pathname)` (/develop→write; /bible,/coverage,/storyboard→visualize;
  /muybridge→muybridge; /write,/visualize accepted), `reportContext()`, `postReport(body)` (plain fetch — auth token
  added by installApiAuthFetch; any failure THROWS the server's `error` words), `sendBugReport({text,screenshot?,via})`
  = THE one function the menu dialog AND the AD call.
- `capture.ts` (browser) — `captureScreen()` (modern-screenshot 4.7.0 via dynamic import, `domToCanvas` ONCE, then
  JPEG quality 0.7→0.2, then 0.7× pixels, until ≤ screenshotBytes); `fileToScreenshot(file)` JPEG/PNG → same limit.
- `auto-errors.ts` (browser) — `installErrorReporter()` (idempotent, Providers.tsx) subscribes to useErrorLogStore;
  sends new 'error' entries + count rises (id-diff `changedErrorEntries`); gates: editor-prefs `sendErrorReports`,
  `REPORTER_TAG` loop guard, 20/min tab cap. Its send failures = console.warn once (the ONE allowed quiet path).

## Capture speed (Axon: 25–47 s on heavy Muybridge, domToJpeg(body, scale 1))
Tried/kept, by expected win: render only the viewport (`width/height` = innerWidth/innerHeight, not scroll height);
`scale` so the longest side ≤ 1600; `font:false` (font embed = fetch+base64 every webfont); `filter` drops
`[data-report-skip]`, iframes, and absolute/fixed/`.react-flow__node` elements fully off-screen (out of flow, so the
visible layout can't shift); `timeout` 4 s per remote image (default 30 s; slow ones become empty boxes);
`drawImageInterval: 0` (default sleeps 100 ms per image, a Safari decode workaround); copyScrollbar off; ONE render,
quality shrink re-encodes the same canvas. Not timed on-screen here (no browser for vpbdev) — Axon to time it.

## Rules
- Webhook URLs (`DISCORD_BUG_WEBHOOK_URL`, `DISCORD_ERROR_WEBHOOK_URL`) are app secrets, NOT user provider keys:
  read only server-side (route / `*-server.ts`), never sent to the browser, never logged. At ship they go into
  Vercel env (Production) — ask the owner.
- Error reports: message + stack top, screen, version, browser, time. NEVER script text, pictures, prompts or keys.
- Loud errors: a failed send shows the real reason; never a green "Thanks" on failure.
- `src/app/api/report/route.ts` validates shape + screenshot magic bytes, re-scrubs error reports server-side
  (never trusts the browser), rate-limits (`rate-limit.ts` 'report-bug' 5/10m, 'report-error' 30/1m) AND enforces
  the same caps via an in-memory floor in the route itself (`rateLimit()` fails OPEN with no Redis — true in local
  dev — so the floor is the only cap that actually holds without Upstash configured).
- `src/middleware.ts` AUTH_EXEMPT_PREFIXES includes `/api/report` — signed-out users may report too (keyed by IP);
  the route does its own per-user/IP rate limiting instead of relying on the auth gate.

## Traps
- In-memory dedupe `Map` (discord-server.ts) and rate-limit floor `Map` (route.ts) are per-instance only; multi-
  instance Vercel needs Upstash Redis (`getRedisOrNull()`) for correct de-dupe/rate limits.
- Test pitfall: re-stubbing `fetch` mid-test drops calls on the PREVIOUS mock — assert per mock instance.
- Browser: `useErrorLogStore.persist` is ABSENT without storage (node tests) — guard `persist?.hasHydrated`; the
  check stops the persisted log being re-sent on load. Never toast/`bell()` an auto-report failure (loops).
- modern-screenshot `filter` runs per node: inline style/class checks only — no getComputedStyle there.
- `getDedupeRecord`/`setDedupeRecord` fall back to the instance `Map` when Upstash THROWS (unreachable) — the speed-limiter alarm (rate-limit.ts `speedLimiterAlarm` → `sendErrorReport`) reports exactly that outage, so it must not need Redis.
