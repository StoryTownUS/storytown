# src/app/observability — the owner's admin page `/observability` (client side)

- `page.tsx` — the route; renders `ObservabilityClient`.
- `ObservabilityClient.tsx` — the page: range picker + `Tabs` (AD report · People · Guests · Models · X-Ray). Owns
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
- `PeopleView.tsx` (OBS-2) — PURE: `PeopleList`, `PersonProjects`, `ProjectConversations` (marked spot for the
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

## How it connects
Models tab: `ModelsView` → `src/lib/observability/model-grades-actions.ts` (`loadModels`, `setScore`, `setNote`,
`setRecommended`; the AD gets the same ones later) → `GET/POST /api/observability/models` (owner-only, 404 for
anyone else) → `matrix` from `model-matrix.ts` (GRID + Bridge prices + proofs) + rows of `model_grades`
(migration 023). Tests: `observability-models-tab.test.tsx`, `observability-model-matrix.test.ts`.
Every Guests button calls `src/lib/observability/guests-actions.ts` — the SAME functions the AD's guest tools call
(`assistant-director/ad-guest-tools.ts`). Those POST `/api/observability/guests` (owner-only; 404 for anyone
else), then re-load the list and check the change before saying it is done. One result line per action, then the
re-loaded list. A guest's name → `onOpenGuest` → Conversations with `?user=<id>` (route validates a UUID).
Tests: `src/__tests__/observability-guests-tab.test.tsx` (jsdom + fake server), `ad-observability-*.test.ts`.

## Traps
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

## GRID-HONEST (t_3d319bb2, 2026-11-07)
- ModelsView words every cell with `matrixCellTruth(cell, ctx)`; ctx = this browser's key bag + `probeComfyReachableNow` (GPU "connected" only when it answers now).
- Door headers: "key in this browser" / "no key in this browser", tooltip "Keys stay in each browser — Settings → Keys". Groups by MAKER (`groupByMaker`), "Your GPU (ComfyUI)" last. Cells carry `data-usable="yes|no"`, group rows `tr.mx-grp`.
- Trap: no status / price / key logic in the page — tests in observability-models-tab + grid-honest-lock.
