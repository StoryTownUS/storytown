# src/app/observability — the owner's admin page `/observability` (client side)
- ModelsView: weekly fal check (grid-locks 2026-12-08) — `FalCheckLine` (last check time / "couldn't check fal (…)" /
  "Check fal now" → `checkFalNow`, read back), "fal changes waiting" in the top numbers, an amber `data-fal-drift` line per
  cell (lines attach by `MatrixCell.manifestIds`), detail "fal says", off-tab lines listed. Test `observability-fal-check.test.tsx`.

- `page.tsx` — the route; renders `ObservabilityClient`.
- `ObservabilityClient.tsx` — the page: range picker + `Tabs` (AD report · People · Guests · Models · Authorship · X-Ray). Owns
  `tab`, `session` (`openSession` → People, one chat) and `person` (`openGuest` → People, one person). Tab id
  `conversations` is kept (OBS-2 renamed only the label).
  KEY-G2b: `ObsScroll` (the page's own scroll box) + `ObsTabsList` (renders `OBS_TABS`, open tab gets `obs-tab--on`).
  OBS-1 (2026-11-08): `<main>` is full width (`w-full px-8 py-6`, no `mx-auto max-w-[...]`). Text-heavy tabs (AD,
  Conversations, Guests) each wrap their content in `<div className="obs-text-col">` (1180px cap, readable
  paragraphs/lists); Models (and X-Ray) render edge to edge — only `ModelsView`'s own table scrolls sideways.
- `observability.css` (KEY-G2b) — this page only: `.obs-scroll` thin scrollbar, `.obs-tabs` row (1px line, 16px
  below), `.obs-tab` (13px, 8px 14px, ≤4px corners), `.obs-tab--on` = `var(--st-sel)`, hover `var(--st-sel-bg)`.
  OBS-1: `.obs-text-col` (max-width 1180px) — the text-tab wrapper described above.
  KEY-G2c: `.obs-row` (Guests table rows: subtle line colour) and `.obs-field` (1px underline, orange on focus).
  OBS-LIGHT: the page palette = vars on `.obs-scroll`, one block per theme (`:root:not([data-theme="light"])` =
  the exact old dark values, `:root[data-theme="light"]` = AA-passing shades); the light theme also recolours the
  tabs' Tailwind `text-[#f3a3a3]` error lines (incl. X-Ray) to `--obs-err`. Test: `observability-light-theme.test.ts`.
- OBS-READ (2026-12-01, owner "readable, not a blob of text") — ONE look for the text tabs, in observability.css, copied
  from the Models tab's vocabulary: `.obs-sum` (summary tiles; shares the `.mx-sum` rules, + `--bad`/`--dim`; a tile
  may be a `<button>`, `data-on="yes"` = orange underline), `.obs-st--ok/--nt/--nc/--bad` + `.mx-dot` (status word + dot),
  `.obs-card` / `.obs-card-title` / `.obs-card-sub` (a section = quiet card, 14px title + one plain line), `.obs-h3`,
  `.obs-kv` (label · value rows), `.obs-t` on the shared ui/table (row lines, muted head, `.obs-num`, `.obs-total`,
  `.obs-top` gold row, `.obs-col-key`/`-mute`, `.obs-t--wide` sticky first column), `.obs-bar` (share bar; `--top` gold,
  `--bad` red; `Bar` in ADReportView), `.obs-ev*` + `.obs-day` (failure rows: time · who/project · WHAT · reason line,
  "More" opens the full text), `.obs-btn` (`--quiet`, `--danger`), `.obs-acts`, `.obs-form`, `.obs-left--ok/nt/bad`
  (`leftTone` in GuestsView), `.obs-lines`, `.obs-turn-row`, `.obs-call`, `.obs-pre`. Theme vars only (both themes).
  Summary strips: `ad-report-sum`, `struggle-buckets` + `struggle-totals`, `people-sum`, `guests-sum`, `authorship-sum`,
  `conv-sum`. Test: `observability-*.test` "OBS-READ" cases.
- `ADReportView.tsx` — PURE render of the AD report (`GET /api/observability/ad`); exports `money`, `PART_LABEL`.
- `ADStruggles.tsx` (OBS-3; OBS-4) — "Where the AD struggles", the TOP of the AD tab (own fetch, so it shows even
  when the numbers below fail): `useStruggles(range)`, `StrugglesView` (OBS-4 top line: 4 clickable buckets — Real
  problems / Honest no's / Quality catches / Tests, real problems first, click toggles `focus` to show just that
  bucket; per-kind totals line below unchanged · the tools that fail most (REAL problems only) · lines by kind, 15
  then "Show all"), `strugglesUrl`. The "Tool failed" kind (`ToolFailedGroup`) splits into its 6 reasons
  (`FAILURE_CATEGORIES` order: asked-wrongly, app-crash, provider-failed, honest-no, quality-check, test-on-
  purpose) — test-on-purpose lines are OUT of the DOM by default (only render when `focus === 'test'`), never just
  visually hidden. A line → `openSession(id, anchor)` → People, that conversation; `ConversationsTab` prop `anchor`
  scrolls `#turn-<seq>` / `#call-<id>` into view (ids set in ConversationsView, the spot gets `data-here` +
  `.obs-turn--here`). A moment with no recorded conversation is plain text.
- `ConversationsTab.tsx` — fetch + state for the People tab (OBS-2). `useConversationList(range, userId?)` (+ `people`,
  `notes`), `conversationListUrl(range, userId?)` (adds `&user=`), `RecordedJobsLinks`. Holds the open person /
  project BY KEY → People › person › project › conversation; "←" goes back to the project. Props `userId` /
  `personLabel` / `onClearPerson` (KEY-G2) → "Showing Guest 2 · show everyone" (that person opens at once).
- `PeopleView.tsx` (OBS-2) — PURE except one read: `PeopleList` marks guests "Recorded (guest)" (`loadGuests` +
  `personKeyInBrowser` = the server `personKey`, pinned by `record-guests-people.test.tsx`; unreadable list = a red line); (+ the person's `personalCopy` line under the name: "Personal copy · v2.16 ·
  last opened … · licence agreed …" or the read failure), `PersonProjects`, `ProjectConversations` (marked spot for the
  one-record plan's Write/Visualize/Muybridge steps), `Crumbs`, `TimeZoneLine`, `yourTimeZone`.
- `ConversationsView.tsx` — PURE render of the list / one conversation (header = project NAME); exports `when`
  (date + time in the viewer's own time zone).
- `GuestsView.tsx` (KEY-G2) — the Guests tab: "Add guest [email] [name] Add" (KEY-G2d, `createGuest`), the
  once-only password line (`secret` state: password + Copy + ×), then one line per guest (Used "$12.40 of $20.00",
  Budget, Left, Last used, On/Off, + $5, + $20, "Add $" + Add, New password, Delete) and "Guest AI keys": one row
  per key that IS set (masked, paste + Save to replace, Remove) + ONE "Add a key [provider ▾] [paste] Save" line
  (house `Select`, popper; `guestKeyRows(keys)` → set / unset, both A→Z by the maker's name from GUEST_PROVIDERS).
  `toggleGuest` = ask-first OFF + setGuestActive. New password + Delete ask first (Delete is danger).
  GIVE PRO section (owner by hand only): search by email → rows (email · plan · study · date field + Give Pro, or the
  disabled button + reason for payers / hand-given Pro) → gifts list (email · until · study · status · Change date ·
  End Pro). `askGivePro` / `askEndPro` (End Pro = danger) wrap the guests-actions calls.
- models-page-filters (owner GO 2026-12-11): ModelsMatrix's filter area = 2 rows of `.mx-tool` chips. Row 1 "Job" =
  `data.matrix.jobs[kind]` (server, `lib/observability/model-page-jobs.ts`): All · groups (Make ▸ / Extend / Change it ▸;
  a picked group opens its chips inline in `.mx-sub`; one group or all-single-chip groups render flat). Row 2 "Show" =
  [a picked Change it card with 2+ rows: `[data-rows]` "All <card>" + its clip-menu rows, head of this row — 15" stays 2 rows] ·
  status chips (Proven / Not tested / Closing soon / Retired, any of) · "Only my keys" · search (`ui/input` + `obs-field`)
  · Clear. `filterView` (lib/observability/model-page-filter.ts, pure) drops cells → empty rows/columns hide; one chip =
  flat rows in that tool's menu order (usable first), no maker groups. Header numbers count the filtered rows. Saved per
  tab in localStorage (`FILTER_STORE_KEY`); `initialFilters` prop = tests. A one-job chip sets `tool` (★ / rating).
  `[data-off-grid]` line names the chip's engines with no row on this tab. Data without `jobs` = the old Tool row.
- `ModelsView.tsx` (GRID 4f, t_b89fa897; owner mockup v3) — the Models tab as ONE matrix. `ModelsMatrix` (PURE
  render + its own view state: kind, tool, open detail, open "Older") + `ModelsView` (loads once, reads the key bag
  via `getProviderConfig()` → `heldKeysFromConfig`, each click → `model-grades-actions`, errors word for word).
  Top: summary numbers (`.mx-sum`) · kind tabs Video/Pictures/Sound/Finishing/To study (`.mx-kind`, To study = the
  whole shelf, open) · tool row (`.mx-tool`, blue; picking one greys rows `.mx-row--dim` / cells `.mx-td--dim`, shows ★).
  GRID 5b: `StudyShelf` (PURE, `.mx-study`) below the matrix = "To study (N)", collapsed by default, plain rows
  (fal name · Picture/Video/Sound/3D · via fal.ai · not proven yet · "closing 1 Dec 2026"), filtered by kind
  (`studyRowsFor`; Finishing = none), `toStudyError` printed as one red line. NO add/promote buttons (later card).
  `ModelsView` loads it in its OWN request (`loadStudyShelf`) after the matrix.
  Table `.mx`: sticky header (door name + "your key"/"no key", ComfyUI "set up"/"not set up", hover = key needed),
  groups by maker, cell = `.mx-cell` button (price `usd()` + unit at the smallest size, "listed" when it's the
  door's listed price, proven/not tested/not connected, "no <tool>" limits, "closes 17 Nov" amber, ★ tools).
  OBS-1 (2026-11-08): the table sits inside `<div className="mx-wrap">` (its OWN `overflow-x:auto` — only the
  grid scrolls sideways, never the page); the MODEL column (`td:first-child`/`th:first-child`) is `position:
  sticky; left:0` so it (and the header) stay put while scrolling right. `.obs-mx` itself is full width (no
  max-width cap) — the page wrapper (`ObservabilityClient.tsx`) gives it the room.
  "—" = not sold there. Older majors fold into "Older (n) ▾" per maker. Detail row `.mx-det` (`Detail`): sizes +
  per-second + "8 s ≈ $", can't do here, last proof (`shortDay`), rating squares `.mx-sq` (gold), note `.mx-fld`
  (orange on focus, saves on Enter/blur), "☆ Recommend for <tool>" ↔ "★ Recommended for <tool>".
  `gradesReady:false` → "Scores switch on after migration 023 is run." and no controls.

- `AuthorshipView.tsx` (obs-authorship, 2026-11-21) — the Authorship tab, READ-ONLY: `AuthorshipReportView` (PURE:
  Totals 24 h / 7 d / all · Bitcoin stamps, waiting > 24 h amber + how long · newest 50 events · Failures + which
  source was checked · a missing table in red, its numbers "—") + `AuthorshipView` (one fetch). Uses ADReportView's
  exported `Section`/`Lines`/`Grid` (`text` = left-aligned word columns)/`Quiet`.

- `RunMapView.tsx` (run-map-2) — the **Run map** tab (6th, before X-Ray; edge to edge; range = the page's 24h/7d/30d →
  `?days=1|7|30`). Left: turns (dot = worst level), "Failed only", "Where it broke" (5 newest failed) — both level error only (`isProblemLevel`; a warning is not a failure, owner 2026-12-02); a turn whose only flag is the app asking your yes is gray "Asked you", counted in "Asked you to approve: N" over the list + a stat tile (obs-honest-counts). AD tab: `struggle-asked` tile next to the buckets, never inside one. Main: the copied
  Langfuse `TraceGraphView` (Grouped ↔ As it ran) in `.rm-map` (native CSS `resize: vertical` = the splitter) over
  `RunTimeline` (Langfuse `layout()` with compress on; rows/bars after their TimelineDense, no zoom/pan); a box click ↔
  its bar (one `selected` id). Right: `StepPanel` (plain name, level, message, time + cost, Code link → GitHub at the
  sha, "Show details" = pretty JSON; a brain call with no recorded `ms` (before run-map-1) says "time not recorded" here and on its
  bar — `brainTimeMissing`). run-map-4 = X-RAY'S LOOK: root wears `xr.tokens` (X-Ray's --x-* vars; light theme points them
  at the page's --mx-* vars in observability.css); header = words + X-Ray stat tiles (`turnStats`: steps · time · cost ·
  checks passed / caught); boxes get `boxFacts` (title + one fact line); bars/dots coloured by `glowFor` / `LEVEL_GLOW`
  (X-Ray's STATUS_COLORS, failure = --st-err), an instant step = a dot; side panel = X-Ray's panelTitle + statusChip +
  `.rm-facts` rows; "Failed only" + the page's range row = Models-tab chips (`.rm-chip`, range row via `:has()`). LIVE: the newest turn with no reply (≤30 min) or ended < 2 min → polls the turn +
  list every 2 s while the tab is visible; "Live" dot. Styles `.obs-runmap` / `.rm-*` in observability.css.
  xray-link (2026-12-01): a tool step's panel row "Ran in: <part>" (`step.part`, plain systems.json name) → `onOpenPart`
  → ObservabilityClient opens the X-Ray tab focused there; prop `openAt` (an X-Ray failure reason) opens that turn.
  The X-Ray tab now has the same range row; `XRayTab days focus onOpenTurn` (the X-Ray-only page passes none → no AD numbers).

  xray-app-events (2026-12-02): `openAt` = a turn outside the range → red line "not in this range" (`rm-not-in-range`),
  never another turn without a word. The X-Ray tab also reads `/api/observability/app-events?days=` (owner page only).
- obs-buttons (2026-12-01): every clickable + its test + verdict = `docs/observability-buttons.md`. Click tests
  `src/__tests__/observability-buttons.test.tsx`, Guests route `observability-buttons-routes.test.ts`. The struggles'
  small per-kind tiles are filter buttons too (`kindFocus`; one filter at a time with the bucket `focus`).

## How it connects
Authorship tab: `AuthorshipView` → `GET /api/observability/authorship` (owner-only, 404 else; service role after the
check) reads ONLY counting columns of authorship_fingerprints / _chains (+ seals text) / _witnesses →
`buildAuthorshipReport` (`src/lib/observability/authorship-report.ts`, pure, no imports). Test:
`observability-authorship.test.tsx`. The Bitcoin section's first line = `ServerCheckLine` (`serverCheck` from the route:
CRON_SECRET set? + newest `authorship_stamp_runs` row, migration 030): "Last server check: <time> · N confirmed", or
"never run" / "not set up" / "run log not set up" — never silent.
Models tab: `ModelsView` → `src/lib/observability/model-grades-actions.ts` (`loadModels`, `setScore`, `setNote`,
`setRecommended`; the AD gets the same ones later) → `GET/POST /api/observability/models` (owner-only, 404 for
anyone else) → `matrix` from `model-matrix.ts` (GRID + Bridge prices + proofs) + rows of `model_grades`
(migration 023). Tests: `observability-models-tab.test.tsx`, `observability-model-matrix.test.ts`.
Every Guests button calls `src/lib/observability/guests-actions.ts` — the SAME functions the AD's guest tools call
(`assistant-director/ad-guest-tools.ts`). Those POST `/api/observability/guests` (owner-only; 404 for anyone
else), then re-load the list and check the change before saying it is done. One result line per action, then the
re-loaded list. A guest's name → `onOpenGuest` → Conversations with `?user=<id>` (route validates a UUID).
Tests: `src/__tests__/observability-guests-tab.test.tsx` (jsdom + fake server), `ad-observability-*.test.ts`.

- Small "Loading…" spots here use the shared `LoadingLine` (`components/ui/loading-line.tsx`, owner 2026-11-29) — never a grey text or spinner of their own.

## Traps
- models-page-filters: never filter with a list written here — chips come ONLY from `matrix.jobs` (server). Tests that
  mount ModelsView must clear `localStorage[FILTER_STORE_KEY]` first (filters persist between mounts).
- rec-never-silent: the AD report fetch's 503 ("can't reach sign-in", said only to an admin's token) = state `offline` → one amber line + Try again (`tries` re-runs the load). Never treat it as owner (`owner.current` stays false).
- `.obs-t` / `.obs-kv` lines use `--tc-ln-94a3b8-08` (defined by theme-auto-tokens.css via layout.tsx): a page/preview
  without that file draws the shared table's WHITE currentColor lines. Never style lines with a bare `border-b`.
- Run map: this app's Tailwind has NO shadcn colour tokens (`bg-background`, `stroke-primary`, `ring-ring` make no CSS):
  the copied Langfuse components get their look from `.obs-runmap` rules that target those class names. The
  `.rm-bar--*` classes stay UNSCOPED (Langfuse's `resolveBarTones` probes them on a div in <body>).
- Authorship tab: the route must never SELECT hash / lines / key_records / ots / step* / project_id / witness, and the
  report never carries a full chain id or user id (short chain + email only). The server keeps NO failure log for
  authorship (routes only answer the browser) — the Failures section says so; don't fake a "no failures" green.
  "stamp confirmed" time = the chain's last cloud change (shown "by …"): the server has no exact confirm time.
- Models grid: `overflow-x:auto` on a wrapper makes it the sticky container, so the header stops pinning; `.mx-wrap`
  needs a capped height + `overflow:auto` so header and MODEL column pin inside it (OBS-1 review).
- A typed guest key is cleared from its field BEFORE the server answers (also when it refuses). Never render a
  key: only the server's `masked`. No AD tool may set or remove a key (a test enforces it).
- Asks go through `askConfirm` (confirm-host), never `window.confirm`. OFF, Remove, Delete are `danger: true`.
- A guest password lives ONLY in the `secret` state until × (never localStorage, URL, console, the result line).
  createGuest / resetGuestPassword / deleteGuest have NO AD door (owner's page only).
- The provider list comes from `GUEST_PROVIDERS` (guest-pass-providers.ts): never a hand-kept list here.
  Radix Select can't open in jsdom: the test mocks `@/components/ui/select` with the same props.
- Show the server's `error` word for word; a 404 means "not the owner" (`NOT_OWNER`), never a blank tab.
- Identity by `userId`, never by row position (two guests may share a label).
- `refresh` must copy EVERY GuestList field (`gifts`, `giftsError` too) — dropping one blanks that section (GIVE PRO review).
- Style: plain text + numbers, text buttons. No boxes, bars or switches.
- Models tab: NEVER import `model-grid.ts` / `model-matrix.ts` (or the registry) into a client file — it ships the
  whole registry. Client code imports `model-matrix-shape.ts` (types + tiny constants) only.
- Light theme: never write a raw light colour (#fff, #e8ecf4, rgba(232,236,244,…), rgba(255,255,255,…), #f3a3a3)
  or a dark panel hex outside the dark block — add a var to BOTH theme blocks (a test checks parity + 4.5:1).
  Washes/hairlines: `rgba(var(--tint-rgb), a)` (white in dark, slate in light). `text-foreground` /
  `text-muted-foreground` generate NO CSS here (no `--color-*` theme var): text inherits `.obs-scroll`'s ink.
- Models matrix styles are `.obs-mx`/`.mx-*` in observability.css (owner palette as `--mx-*` vars). Never put
  `overflow:hidden` on `.mx` — it breaks the sticky header inside `.obs-scroll`.
- OBS-1: the grid's own sideways scroll lives on `.mx-wrap` (the table's immediate parent), never on `.obs-mx`
  or `.obs-scroll` — a wrapper around the whole page scrolls the WHOLE page sideways, not just the grid.
  Row-spanning cells (maker group header, "Older", the detail row) use `colSpan={ncol}`: never let the generic
  `td:first-child` sticky-left rule apply to them (`.mx-grp td, .mx-older td, .mx-det td { position: static; }`)
  or the pin clips/duplicates their own full-width content.
- Shared `TableRow` has a bare `border-b` = currentColor (white) in Tailwind v4 + a grey hover: give every row here
  `obs-row hover:bg-transparent`. A typing field needs `obs-field` (never `border-0 bg-transparent`: invisible).
  Never edit `components/ui/table.tsx` / `input.tsx` (shared).
- globals.css locks `html, body` (overflow hidden): the page scrolls ONLY through `ObsScroll` (`h-screen
  overflow-y-auto`). Never unlock body. Tab styles live in `observability.css` (unlayered, so they beat the shared
  trigger's Tailwind utilities); never edit `components/ui/tabs.tsx` or append to globals.css.
  Test: `src/__tests__/observability-layout.test.tsx`.
- ModelsView prints sizes ONLY from `MatrixSize.label` / `cell.priceSizeLabel` (real pixels); never `s.size`
  (the door's '720p' word — owner honesty rule).
- People tab: never show a project id as a title (`NAME_NOT_SAVED`), never a time as UTC text (`when` only). Client
  files import `people-shape.ts`, never `people.ts` (node:crypto). Tests: observability-people(-tab).test.*.
- Where the AD struggles: client files import `ad-struggles-shape.ts`, never `ad-struggles.ts` (node:crypto). A
  failed load shows the server's reason in red, never the "Nothing went wrong" line. The `turn-`/`call-` ids on
  ConversationsView elements are what the lines link to — renaming them breaks every click. Tests:
  observability-struggles(-tab|-route).test.*.

- obs-buttons: after the owner check a route NEVER answers 404 — guests-actions / model-grades-actions read any 404
  as "not the owner". A missing row is 400 (+ its reason), a failed read 502.
- obs-buttons: a cut line needs its uncut twin for whatever opens it (`StruggleLine.full`, `FailingTool.lastFull`) — an
  "open" control on a server-cut string shows nothing more (the "More did nothing" bug).
- obs-buttons: `openSession` (AD tab → People) clears the Guests person filter, or "←" is named after the wrong person.
- obs-buttons: an Enter handler must check `busy` like its button (`disabled={busy}` doesn't stop Enter).
- obs-buttons: a clickable `<div>` needs role=button + tabIndex + Enter/Space (copy GraphNode's handlers).

## GRID-HONEST (t_3d319bb2, 2026-11-07)
- ModelsView words every cell with `matrixCellTruth(cell, ctx)`; ctx = this browser's key bag + `probeComfyReachableNow` (GPU "connected" only when it answers now).
- Door headers: "key in this browser" / "no key in this browser", tooltip "Keys stay in each browser — Settings → Keys". Groups by MAKER (`groupByMaker`), "Your GPU (ComfyUI)" last. Cells carry `data-usable="yes|no"`, group rows `tr.mx-grp`.
- Trap: no status / price / key logic in the page — tests in observability-models-tab + grid-honest-lock.

- UPRES LADDER (2026-12-08): `ModelsView` `Detail` shows "Draft → biggest" lines (`cell.ladder`, `data-ladder`) and
  "Upscales up to W × H" (`cell.upscaleMax`, `data-upscale-max`) — words built server-side by model-matrix, never here.
