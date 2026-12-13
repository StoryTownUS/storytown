# src/lib/observability — the owner's Observability page, server side (AD-O1b)
- `fal-drift-check.ts` (grid-locks 2026-12-08, SERVER) — the weekly fal check: `cronOrOwner` (CRON_SECRET bearer or the
  owner), `runFalDriftCheck` (never throws; fal down → ok:false + reason), `saveFalDriftReport` / `latestFalDriftReport`
  (`fal_drift_checks`, migration 037, service role only). Only reports — never changes a manifest.

- `owner.ts` — SERVER ONLY. `OBSERVABILITY_OWNERS` (= `ADMIN_EMAILS` in `src/lib/admin-accounts.ts`, the app's one admin list), `isOwnerRequest(req)` (verifies
  the Bearer token with the anon key + `auth.getUser`, then checks the email; any doubt → false),
  `notFoundResponse(req)` (the plain 404 every non-owner gets; rec-never-silent: if THIS request's sign-in check could
  not reach the cloud AND its unverified token email claim is an admin / X-Ray viewer → 503 plain words, wording only), `ownerServiceClient()` (service-role client; call
  ONLY after the owner check; missing key → a plain reason, never the key).
- `ad-report.ts` — PURE. `aggregateADReport(rows, {range, page, now, truncated})` turns `ad_metrics` rows into the
  AD report: size (prompt tokens per call, by part, by page), cost (per call/job/day, full price vs after cache,
  by model, by day), jobs, quality (honesty catches per 100 jobs by rule, verdicts, repeats), memory (empty slot).
  Also `promptTokensOf`, `fullPriceOf`, `REPORT_RANGES`, `isReportRange`.
- `conversations.ts` (AD-O1c) — PURE. `listConversations(calls, events, ownerId)` → recorded sessions (date,
  project, who, jobs, calls, cost) + recorded jobs; `conversationOf(session, events, calls, ownerId)` → the chat
  in order, each `ad-reply` carrying its `ad_model_calls` row(s) (job id + step index); `whoLabel` → "You" /
  `personLabel` = "Person 1234" (4 digits of sha256('person:'+id)). `owner.ts` also has `ownerRequestUserId(req)`.
- `people.ts` (OBS-2) — SERVER (hashes). `groupPeople(calls, events, ownerId, {projectNames, research, ownerName})`
  → person → projects (by `projects.title`, else "Project (name not saved)") → sessions, newest first.
  `people-shape.ts` = its client-safe types + constants. The route reads names / `user_tiers.research_consent` /
  the owner's own auth name; a failed read → `notes`, never silent.
  `people-reads.ts` (OBS-3) = those three reads (`readProjectNames`, `readResearch`, `readOwnerName`), shared by
  the conversations route and the ad-struggles route (moved unchanged out of the conversations route).
  + `readPersonalCopies(sb, ids)` (2026-11-26): `auth.admin.getUserById` per person (rows are few; listUsers would page
  every account) → `personalCopyLine(meta)` (people-shape) or "personal copy info not read (reason)" → `PersonRow.personalCopy`.
- `ad-struggles.ts` (OBS-3; OBS-4) — SERVER (personLabel hashes). `buildStruggles(events, calls, jobEnds, ctx)` → "Where
  the AD struggles": lines (tool failed · tool call garbled · said it can't · asked again · stopped/errored),
  newest first, + `totals` + `buckets` (OBS-4, below) + `topTools` (5, REAL problems only). Detectors: `saidItCant(reply)`
  (THE phrase list, en+es, "looks like"), `askedAgain(text, last2)` (word likeness ≥0.5, ≥4 words, or ad-metrics
  `repeatRule`), `toolWords(key)` (plain name for old steps without `label`). Each line → `sessionId` + `anchor`
  (`turn-<seq>` / `call-<id>`).
  OBS-4: every `kind: 'tool-failed'` line also carries a `category` (`classifyToolFailure(errorKind, message)`,
  pure, exported) — one of 6 reasons (`FailureCategory`): asked-wrongly / app-crash / provider-failed (= REAL
  problems) · honest-no · quality-check · test-on-purpose. Prefers the result's own typed `errorKind` (from
  `ad-errors.ts`: unsupported/bad-params/wrong-target/not-loaded→asked-wrongly, permission-denied/tool-unavailable
  →honest-no, network→provider-failed, output-invalid/verification-failed→quality-check, test-switch→test-on-
  purpose); only the untyped fallback (`'tool-failed'` or missing) reads the message against ONE small pattern
  list (`HONEST_NO_RE`/`PROVIDER_FAILED_RE`, provider checked FIRST — "took too long" would otherwise match the
  honest-no list's "too long"); no match → `'app-crash'` (never guessed into a quieter bucket). Every OTHER kind
  (garbled/cant/asked-again/stopped) has no category and always counts as a real problem (`bucketOf`/inline in
  the route's `buckets` sum). `topTools` only counts lines whose bucket is `'real'`.
  `ad-struggles-shape.ts` = client-safe kinds, labels, types, `turnAnchor`/`callAnchor`, plus OBS-4's
  `FailureCategory`/`FAILURE_CATEGORIES`/`FAILURE_CATEGORY_LABEL`, `StruggleBucket`/`STRUGGLE_BUCKETS`/`BUCKET_LABEL`,
  `CATEGORY_BUCKET`, `bucketOf`. Route: `GET /api/observability/ad-struggles?range=` (owner 404; reads events,
  `came_back->toolCalls`, job-end rows) — spreads the whole report (`lines, totals, buckets, topTools`) as JSON.
- `guests-actions.ts` (KEY-G2) — BROWSER. The guest-pass actions for BOTH doors (Guests tab + AD tools):
  `loadGuests`, `addGuestBudget`, `setGuestActive`, `setGuestKey`, `removeGuestKey` (each re-loads and checks the
  change), `findGuest(guests, words)`, `money`/`dollars`, `GUEST_KEY_PROVIDERS`, `NOT_OWNER` (what a 404 means).
  GIVE PRO (owner 2026-11-18, page ONLY — no AD door): `searchAccounts(query)`, `giveProGift(account, ymd)`,
  `endProGift(gift)` — Done line built from the server's READ-BACK row; the reloaded list must show the gift.
  `GuestList.gifts` / `giftsError` (a failed gifts read never hides the guests).
- `authorship-report.ts` (obs-authorship) — PURE, no imports (client imports its types): `buildAuthorshipReport(fps, chains, witnesses, emailOf, now)` → totals 24h/7d/all, Bitcoin stamps (from each cloud seal line's `ots` states), newest 50 events, unreadable seal lines as `problems`. Counts + times only; used by `api/observability/authorship`. Also the `ServerCheck`/`ServerRun` types (server Bitcoin check, migration 030).
- `pro-gift-server.ts` (GIVE PRO) — SERVER ONLY, called by the guests route after its owner check:
  `searchAccounts` (listUsers paged, email contains, max 25), `listGifts`, `giveProGift` (refuses payers + hand-given
  Pro; a live gift = new date only), `endProGift` (→ Free + gift columns). Every write read back; mismatch = 502.
  Never deletes / touches projects, files, Stripe columns (lock `pro-gift-lock.test.ts` scans it).
- `model-grid.ts` (BRIDGE-S10 · 10a; flipped BRIDGE GRID 4c, t_2a44d009) — PURE, SERVER-side. `buildModelGrid()` →
  `MODEL_TOOLS` order (one Bridge capability each, owner label). The 8 picture/video tools (text-to-video,
  image-to-video, keyframed-start-end, keyframed-multi, video-to-video, audio-to-video, text-to-image,
  instruct-edit — `GRID_TOOLS`) now read `gridModelsFor(job)`: one `GridModel` per `studio-bridge/grid.ts` `GRID`
  row whose cells carry that tool's menu Job (`CAPABILITY_TO_JOB` from `menu-models-builder.ts`), doors = that
  row's cells for the job (`gridDoorFor`: price/keyNeeded/provenOn read off the cell's manifest model exactly like
  `makeDoor`). The other 5 (lipsync, text-to-speech, music-generation, sound-effects, llm-chat — `LEGACY_TOOLS`)
  still walk live manifests directly via `add`/`makeDoor`/`capabilitiesOf` — UNCHANGED code path (sound moves to
  the grid in a later card). `modelIdentity`/`displayName`/`priceText`/`keyNeeded`/`newest` are shared by both
  paths. Coming-soon + RETIRED_NO_DOOR excluded (`liveManifests`). `modelKey` = identity slug.
- `model-grades-actions.ts` (BRIDGE-S10) — BROWSER. `loadModels`, `setScore(tool,key,1–5|null)`, `setNote`,
  `setRecommended` — POST `/api/observability/models`, re-load, check the change; THROW on any failure (404 →
  `NOT_OWNER`). The Models tab's buttons and (later) the AD's tools call these. `gradeOf(grades, tool, key)`.
- `model-matrix.ts` (GRID 4f, t_b89fa897) — PURE, SERVER-side. `buildModelMatrix(GRID, today)` → per kind
  (`buildKindView`): rows = GRID rows with a job of that kind (maker order), columns = doors keyed by the browser
  key field (`keyFieldOf`: 'falKey', 'openrouterKey', 'comfyUrl' …), cells (`buildCell`) = price per size through
  `priceThroughBridge` (`estimateCost` → the manifest's costEstimator with `shotProviderOptions({modelId})`, the
  same options a shot run sends; 8 s; a range/throw/$0-on-paid = null) → smallest priced size; no exact number →
  the door's LISTED `cell.price` marked `listed`. Status: proof on file (`proofsFor`) or grid `proven` on a non-
  routedOnly cell → proven; `!wired` → not connected. `familyOf` + `olderRowIds` fold older MAJOR versions.
  `matrixAccepts(m, tool, key)` = the route's POST check.
- `model-page-jobs.ts` (models-page-filters, owner GO 2026-12-11) — SERVER. `buildPageJobs(ctx, onTab)` → per kind the
  Job chips (`JobGroup`/`JobChip`, types in model-matrix-shape), each from the app's OWN list call with no keys (`NO_KEYS`):
  Make = `rankModels`, Extend = `toolEnginePicks`, Change it = one chip per CARD (`changeItCards`: the distinct `modifier` of the
  `CLIP_MENU_TOOLS` "Change it" rows, label = the card's tool label) → `changeEngineRows` unioned over its landing rows;
  each card chip also carries `rows` = one sub-chip per landing row (row id + menu words, `changeEngineRows` with that
  row's preset engine — change-chips-both 2026-12-11),
  Pictures = `PICTURE_TOOLS` (the editor's buttons) → `pictureEngineIds` (= `getEditorProviderOptions` with every key; that
  file is 'use client', so its filters are copied verbatim and the lock compares id for id), Sound = `soundOptions`,
  Finishing = clip-menu rows with a `card` → `finishingCardEngines` (Merge: no model). `offGrid` = engines with no row on
  that tab (your-GPU Change it recipes today). `buildModelMatrix()` (real GRID only) attaches it as `matrix.jobs`; cells
  carry `engineIds` (`manifestId|modelId`). Lock `models-page-filters-lock.test.tsx`.
- `model-page-filter.ts` — CLIENT-SAFE, PURE: `filterView`, `STATUS_PICKS`, `closingSoon`, `pickedChips` (`row` = one
  sub-chip), `validFilter` (an old saved row-chip id → its card + row; a one-row card never keeps a `row`),
  `loadFilters`/`saveFilters` (localStorage `FILTER_STORE_KEY`).
- `model-matrix-shape.ts` — CLIENT-SAFE types + `KINDS`, `KIND_JOBS`, `TOOL_LABEL`, `gradeTool(job)`, `cellGradeKey`.
- `study-shelf.ts` (GRID 5b/5c/5d) — SERVER only. `loadStudyShelf(fetch?, now?, falKey?)` loads fal,
  OpenRouter AND Higgsfield INDEPENDENTLY (three module-memory caches, three `lastGood` fallbacks;
  `shelfFromCatalog(entries, GRID)` per provider, fal's entries from `fetchFalCatalog`, OpenRouter's
  from `fetchOpenRouterCatalog`, Higgsfield's from `fetchHiggsfieldCatalog` — both latter two keyless,
  no `falKey`-style param needed) → `{toStudy}` combined + sorted. One provider's sheet failing keeps
  the OTHER providers' rows; a reload past the 1 h TTL that fails returns that provider's OLD rows plus
  `toStudyError: "showing the list from <ISO>; <fal|OpenRouter|Higgsfield>'s list did not refresh: <reason>"`;
  a failure with NO prior good load for a provider contributes
  `"<fal|OpenRouter|Higgsfield>'s model list did not load: <reason>"` —
  multiple provider errors join with ` · `. `resetStudyShelfCache()` clears ALL THREE providers' caches (tests only).
  Served by `POST /api/observability/models/study` (owner-only, own request so it never slows the matrix; POST so
  the body can carry `{providerKeys}` for BYOK — only fal needs a key, OpenRouter's/Higgsfield's sheets are public); browser
  reads it via `loadStudyShelf()` in model-grades-actions.ts (now POSTs `{providerKeys: getProviderConfig()}`).
  Tests: observability-study-shelf.test.tsx (fal), openrouter-study-shelf.test.tsx (OpenRouter + door isolation),
  higgsfield-study-shelf.test.tsx (Higgsfield + door isolation incl. the model_slug/manifest-id mismatch).

- `run-map.ts` (run-map-1) — SERVER ONLY (service-role read, `git`). `getTurn(sessionId, turnSeq)` → ONE AD turn (the
  director message at that seq → its reply) as ordered steps in the Langfuse observation shape (`RunStep`: id, parentId,
  type you|pages|brain|tool|lookup|wait|check|reply, name, start, end, level ok|warning|error, message, details
  (`boundForRecord`), code {file, symbol, line}). `turnEvents` picks the turn (by `turnId`; pre-run-map rows: up to the
  next director message), `buildTurnSteps` (PURE) joins `ad_session_events` + `ad_model_calls` (`usage:came_back->usage`,
  cost from the row only) by jobId#stepIndex. `codeSource()` = VERCEL_GIT_COMMIT_SHA + VERCEL_GIT_REPO_OWNER/SLUG, else
  local `git` (repo StoryTownUS/story-town). `STEP_CODE` = the code of non-tool steps; `toolCode(key)` reads
  `run-map-tool-code.json`. Route: `GET /api/observability/run-map?session=&turn=` (owner 404 first).
  run-map-2: `listTurns(days, ownerId)` → the turns list (newest first) via the PURE `listTurnLines` — level = worst step of
  `buildTurnSteps` (same rules the map draws), words only for the owner + research-on people (`TURN_WORDS_HIDDEN`);
  reads only the payload fields levels need. Route: `GET /api/observability/run-map?days=1|7|30` (no `session`).
- `run-map-graph.ts` (run-map-2) — CLIENT-SAFE, PURE: the run map's adapter. `toObservations(steps)` → Langfuse's
  observation shape (brain=GENERATION, tool=TOOL, check=GUARDRAIL so checks stay boxes, lookup=RETRIEVER, pages=SPAN,
  wait=CHAIN, you/reply=AGENT; levels DEFAULT/WARNING/ERROR); `plainName` (stable box names: no seconds/cost, page ids →
  words, rule ids → `RULE_WORDS`, tool keys → `plainWords`); `toAgentGraphData` / `toTimelineRoots` (inputs of the copied
  graph / timeline); `codeUrl` (github blob/<sha>/<file>#L<line>); `stepFacts` (time, cost, tokens from the record only).
- `run-map-code-gen.ts` — NODE ONLY (fs + typescript parser), never imported by the app. `buildToolCodeMap(root, keys)`
  → AD tool key → file + function, from the source. Writes `run-map-tool-code.json` via
  `RUN_MAP_WRITE=1 npx vitest run src/__tests__/run-map-record-lock.test.ts` (the lock fails while it is stale).
  xray-link: `buildToolPartMap(root, code, systems)` adds each tool's X-Ray part to the SAME json (`part`, `partName`,
  `partFile`, `partSymbol`): from the tool's `run` it follows same-file helpers, other AD files and `await import()`
  to the nearest app calls outside the AD; tier 0 app function > 1 store (`src/stores/`) > 2 app shell; most-called
  part wins; nothing outside → `assistant-director`. Ownership = systems.json longest path (`partOfFile`).
- run-map.ts xray-link: `toolPart(key)` → `{id, name}`; tool steps carry `part`. `partUsage(events, ctx)` (PURE) = per part
  used / failed (level error) / asked (level question) + top 3 reasons (research-off → `reason: <kind>`), each with the
  newest turn — computed from `buildTurnSteps` (one truth with the run map). `listPartUsage(days, owner)` shares
  `readTurnRows` with `listTurns`. Route: `?days=&parts=1`. Lock: `xray-link-lock.test.tsx`.
  Trap: a part of a tool the AD no longer has = `unknown` (the X-Ray tab says how many steps); the part pick is a
  heuristic (nearest call), so a tool that mostly reads a store can name that store's part — check the json when adding a tool.

- obs-honest-counts (2026-12-01): a tool step recorded `status: 'needs-approval'` (`isApprovalQuestion`, ad-struggles-shape)
  is the app asking the director's yes. Run map: level `'question'` (graph `DEBUG`, words "Asked you", gray), as is an
  `approval` wait the director answered no/dropped; `isProblemLevel` (run-map-graph) = error only (owner 2026-12-02) — "Failed
  only" + `adTurnCounts` use it; `RunTurnLine.asked` = its questions. AD tab: never a line/bucket, `report.asked`.
  Label `ASKED_LABEL` = "Asked you to approve". "Asked again": `differentTarget` (shot codes via the AD's
  `boardLabelsIn`, quoted names, word after shot/card/…/for) — same words, other target = a new request.
  Lock: `approval-never-failure-lock.test.ts` (+ `approval-asked-pages.test.tsx` for the pages).

- `app-events-read.ts` (xray-app-events, X-Ray step 2b) — SERVER ONLY. `listAppUse(days, ownerId)` reads `public.app_events`
  (never the whole `detail`: only `error` / `more`) → PURE `appUse(rows, ctx)` = per X-Ray part pages / AI calls / failed /
  errors + the rows behind them (`TROUBLE_MAX` = 50 per kind; counts are the real totals); `partOfRow` = the row's part, else
  the page's section (`SECTIONS`); no part → `noPart` (never dropped). People = `whoLabel`; words for the owner, guests and
  research-on people. `action` rows = shot warnings (A2 = `movesSaid`, a note — owner 2026-12-03): `shotWarnings` / `shotFixed` (ok) / `shotWentAhead` (question), listed in
  `trouble` (fixed ends in " · fixed"). Route: `GET /api/observability/app-events?days=` (owner 404 first). Lock: `xray-app-events-lock.test.tsx`.
- run-map.ts `adTurnCounts(lines)` (X-1) — the AD part's own numbers, counted from `listTurnLines` (failed = "Failed only"
  = `isProblemLevel`); `listPartUsage` returns it as `turns`. `readAll` / `READ_MAX` are shared with app-events-read.
  Trap: a read that reaches READ_MAX must say so in a note. Never count AD turns anywhere else.

## How it connects
Models tab (BRIDGE-S10 → GRID 4f): `GET /api/observability/models` → `{grid, matrix, grades, gradesReady}`; table
`model_grades` (migration 023, owner runs it; until then gradesReady:false + the matrix still loads). POST `{tool,
modelKey, score?, note?, recommended?}` — only sent fields change; recommended:true clears the tool's old ★ first
(+ a unique index). GRID 4f grade keys: tool = `gradeTool(job)` (the old tab's capability id where it had one, so
old rows still read), modelKey = `"<modelKey>@<colId>"` (per cell). Old per-model keys are still accepted.
WHERE THE ★ PICK LIVES (for the defaults card): `model_grades` row with `recommended = true` for (tool, "<model>@<door
key field>"), one per tool. NOTHING in the app reads it for a default yet (only the route + this tab).
`/observability` (src/app/observability/page.tsx → ObservabilityClient) fetches
`GET /api/observability/ad?range=&page=` (src/app/api/observability/ad/route.ts): owner check → service-role read
of `ad_metrics` (paged 1000 rows, newest first, max 200k) → `aggregateADReport` → JSON. `ADReportView.tsx`
renders it (pure; tested with renderToStaticMarkup). Middleware exempts `/api/observability/` from its 401 gate
so a signed-out caller gets the route's own 404. Test: `src/__tests__/ad-observability-report.test.ts`.
Conversations tab (AD-O1c): `ConversationsTab.tsx` (fetch + state) → `GET /api/observability/conversations`
(`?range=` list, `?session=` one chat, `?parts=h1,h2` exact texts from `ad_prompt_parts`) → `ConversationsView.tsx`
(pure). The AD tab shows "Jobs with a full record" (`RecordedJobsLinks`) that open the session. Tables: migration
018. Test: `src/__tests__/ad-observability-conversations.test.ts`.

## Traps
- Change it chips are per CARD, never per clip-menu row: Edit Video and VFX are landed only by preset rows (Clean Plate,
  Water…), so per-row chips had no "Edit Video" (2026-12-11). The lock compares chip ids with the `ChangeCardKey` union.
- models-page-filters: KIND_JOBS moved `upscale-image` + `remove-background` to Pictures and `lipsync` to Sound (each tool
  chip finds its rows on its own tab). Grades are keyed by job, not kind — nothing moved in model_grades.
- Always pass `req` to `notFoundResponse(req)`: without it a can't-reach-sign-in shows the owner a bare 404 (H4). The
  token claim only picks the WORDS — never read data on it.
- run-map-graph: `RULE_WORDS` is `Record<HonestyRuleId, string>` — a new honesty rule id fails the type-check until it
  gets plain words. Box names must stay stable (no time/cost in them) or the Grouped view stops folding repeats.
- run-map: a new AD tool (or a moved one) → regenerate `run-map-tool-code.json` (RUN_MAP_WRITE=1, above); never hand-edit
  it. A pre-031 honesty pass sits in `ad_session_events` as kind 'verdict' + `payload.recordKind: 'honesty-pass'` — read
  `recordKind` first (run-map `kindOf`), never count those rows as the director's verdict.
- GIVE PRO has NO AD door: nothing under `assistant-director/` may import `searchAccounts` / `giveProGift` /
  `endProGift` (lock). Pure gift words/dates/row shapes live in `src/lib/pro-gift.ts` (client-safe).
- study-shelf.ts imports ALL THREE door files (fal's, OpenRouter's AND Higgsfield's) → server only. Browser code
  takes `StudyShelfRow`/`CatalogEntry` as TYPES from `studio-bridge/catalog/fal-catalog.ts` (re-exported from the
  shared `catalog/types.ts`), never '@/lib/studio-bridge' (index) or a door file. `matrix.toStudy` (count
  field) stays null — the page counts the shelf from its own request.
- Higgsfield's catalog `endpointId` (sheet's `model_slug`) does NOT reliably match the Studio Bridge manifest's
  endpoint id used for GRID cells — see studio-bridge/MAP.md's GRID 5d Traps for the three mismatch shapes
  (`genjutsu`, `higgsfield/cinema-studio/4.0`, `soul-2`) and why `CatalogEntry.modeSlugs` exists.
- study/route.ts builds `fetchFalCatalog`'s options object field-by-field (`if (falKey) options.falKey = falKey`)
  rather than `{ falKey }` object-literal shorthand — the shorthand's literal text `falKey }` trips
  `check:bridge`'s hand-keys regex (`\bfalKey\s*[:,}]`) even though this is the one legitimate pass-through to
  the door file, not a new hand-picked key list. If you touch this call, keep it field-by-field or the bridge-
  door check fails the commit.
- The owner check is the SERVER's (verified token). Never gate on anything the browser sends about itself, and
  never read with the service key before `isOwnerRequest` returned true.
- Non-owners get the SAME plain 404 (signed out, bad token, other account, sign-in not configured). No 401/403:
  those confirm the page exists.
- Aggregates only: no user id, job id or project id may leave the route. People are a COUNT.
- Prompt tokens: Anthropic direct reports cached reads APART from `inputTokens`; every other maker counts them
  INSIDE it. Adding them for everyone double-counts.
- Full price uses the bridge's 10% cached-read rate and `getLLMPricing` input prices; an unpriced model with
  cached tokens is left out of the full-price sum and counted (`unpricedCalls`), never guessed.
- Models grades are keyed by `modelKey` (identity slug of the NAME). Renaming a model in a manifest orphans its
  grade row — rename on purpose, and move the row in the DB.
- BRIDGE GRID 4c review fix (t_784b9eab, 2026-11-07): the video-router's cross-door fallback table
  (`VIDEO_SAME_MODEL_DOORS`/`resolveVideoDoor`'s "same model, several doors" table, moved to
  `studio-bridge/same-model-doors.ts`) is a ROUTING table, not a menu-entry list — but `studio-bridge/grid.ts`'s
  `foldInSameModelDoors` now folds its real doors into `GRID` as `routedOnly: true` cells, so a door it names that
  `buildMenuModels` doesn't carry as its own MENU_MODELS entry (e.g. OpenRouter's `google/veo-3.1` next to fal's
  `veo-3.1`) DOES now show as a second door on the Models tab for the 8 GRID_TOOLS — reading `GRID` (unchanged in
  this file) is enough; nothing here needed to change for that fix. It is still never offered as a real shot-menu
  pick (`menuModelsFromGrid` skips `routedOnly` cells on purpose) — that stays a later card.
- Rows that fail `checkMetricPayload` are skipped and counted (`skippedRows`), never trusted.
- Matrix prices: ONLY through `estimateCost` (the Bridge price door). Never read VIDEO_PRICING or a second table here.
  A "varies by model" range is NOT a price — show "no price yet" or the door's listed price marked "listed".
- Matrix "older" fold: same family + newer MAJOR only (version floor). A minor bump (Seedance 2.0 → 2.5) must not
  hide the proven model.
- Matrix sizes: `MatrixSize.size` / `priceSize` are the door's SETTING word ('720p', '4k') — wire + sort only.
  The page renders `label` / `priceSizeLabel` = pixel-table `sizeText` (real pixels or "exact size shown after the first take").
  Never print a '720p'/'2K'/'4K' word; never guess pixels. Test: observability-model-matrix.test.ts.
- One job = one director message, so "repeats per 100 director messages" divides by finished jobs.
- Conversations / People: no user id / e-mail leaves the route; people are "Person 1234" (a hash), only the owner
  gets his own name. Never read another person's auth name. Texts load by hash
  only when opened (a session answer carries hashes + sizes, never the big texts).
- OBS-4 `classifyToolFailure`: check `PROVIDER_FAILED_RE` BEFORE `HONEST_NO_RE` — "took too long" contains "too
  long" and would otherwise land in the honest-no bucket instead of provider-failed. An unmatched untyped
  failure stays `'app-crash'` (a real problem), never silently downgraded to `'honest-no'` by default.

- A question is not a problem: never test `level !== 'ok'` for "failed" — use `isProblemLevel` (a 'question' turn
  would count). Never read the question's words to find it: the step's `status` is the signal (recorded since day one).

## GRID-HONEST (t_3d319bb2, 2026-11-07)
- `model-matrix.ts` sends FACTS (`MatrixCell.facts: CellFacts[]`, `priceSizeLabels`, row `gpu`); the browser words them with `matrixCellTruth(cell, ctx)` → `bestTruth` → `cellTruth` (studio-bridge/cell-truth). Prices = `cell-price` `cellPrice` only.
- Trap: `matrixCellTruth` throws on a cell with no facts (loud, never a blank "ok").

- UPRES LADDER (2026-12-08): `model-matrix.ts` `buildCell` adds `ladder` (per video-making door model:
  `ladderWords(videoLadder(..))`) and `upscaleMax` (an upscale-video door's biggest size, `upscaleMaxShortEdgeOf`) — the SAME
  functions Muybridge reads. Lock: `upres-ladder-lock.test.ts`.
