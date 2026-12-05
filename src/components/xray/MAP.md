# src/components/xray — X-Ray UI (developer-only)

Rendered only by `src/app/dev/xray/page.tsx` (404 outside development). Never imported by the live app.

## Files
- `XRayMap.tsx` (job 6) — client. "The lightbox": React Flow (`@xyflow/react`, already installed) map in StoryTown's
  design system (navy surfaces, gold signature, Glow Cards `st-card-glow` from `src/styles/st-design.css`, DM Sans /
  Playfair Display / JetBrains Mono). One `SystemNode` per system from `XRayData` (`src/lib/xray/xray-data.ts`) in
  fixed `LANES` (front doors → making the film → engines → keeping things → outside StoryTown); each card has an
  evidence bar (ran / not seen / unreachable files). `FlowEdge` = beam coloured source→target status, data flows along
  it only while a connected system is hovered or picked (or lit, job 7). Header status buttons filter; search finds a
  system or any file; mini-map; Esc closes. Click / Enter on a card → `SystemPanel` (gauges, paths, ways in,
  called by / calls chips that jump, last events, latest input/output, unused-code suspects, filterable files).
  Prop `litIds` = systems to light (job 7). `STATUS_COLORS` (re-exported) = the five X-Ray colours and their meanings.
- `xray-colors.ts` (run-map-4) — `STATUS_COLORS`, the ONE copy; imported by XRayMap and the owner's Run map
  (RunMapView, vendored Langfuse GraphNode). `xray.module.css` `.tokens` = the --x-* vars (`.root` composes it) so the
  Run map wears the same tokens; its node/dot/stat/laneTitle/panel classes are used there too — a change here shows
  on both maps.
- `XRayTab.tsx` — the X-Ray tab of `/observability` (slot built by the owner 2026-11-07; the page, route and access
  check are HIS: `src/app/observability/**`, `src/app/api/observability/xray/route.ts`, `src/lib/admin-accounts.ts`).
  Fetches `GET /api/observability/xray` with the sign-in token → `<XRayMap embedded sourceNote>`. Viewers =
  `XRAY_VIEWERS` (admins + a guest); everyone else gets the page's plain 404.
- `XRayMap` prop `embedded`: fits the tab (`.embedded`), the panel slides over the map. Preview it without signing in
  at `/dev/xray?embedded=1` (`node xray/tools/page-check.mjs --embedded` checks it).
- xray-link: `XRayMap` props `ad` (`XRayADUsage`: per-part `PartUsage` + `onOpenTurn`) and `focusId` (opens that panel).
  With `ad`: each card gets an `.nodeAD` line ("AD used it N times · M failed · K asked you to approve" / "Not used by
  the AD in this range"), the panel a "What the AD did here" section; reasons (page red `text-[#f3a3a3]`) → Run map turn.
  `XRayTab` fetches `/api/observability/run-map?days=&parts=1` only when given `onOpenTurn` (owner page).
- `AppRecords.tsx` (xray-app-events) — `AppLine` ("Pages opened N · AI calls N (F failed) · Errors N", + shot warnings when any), `AppTrouble` (click →
  rows: time · person · project · text; a row with an AD turn opens it in the Run map), `AppNoPart` (errors no part is known
  for, latest 5 texts), `NO_APP_RECORDS`. `XRayMap` props `app` + `rangeNote`; the AD part shows `ad.turns` (AD turns).
  `XRayTab` `rangeLine` = the top line (a failed read is said, never 0). Both owner reads go through `useOwnerNumbers`.
- `xray.module.css` — all X-Ray styles (scoped). Motion only on load (one scan sweep), hover/pick (edge flow, glow)
  and the panel slide; `prefers-reduced-motion` turns them off.

## Test hooks (used by `xray/tools/page-check.mjs`)
- Each box: `data-xray-system=<id>`, `data-status=<colour>`, `data-lit="true|false"`.
- Panel: `data-xray-panel=<id>`, its paths list `data-xray-paths`, files list `data-xray-files`.

## Traps
- `LANES` lists system ids by hand: a new system in `xray/systems.json` still shows (extra column) but should be
  placed in a column here.
- Statuses come from `systems.json` as generated; never compute a colour in the UI.
- React Flow's MiniMap draws nothing for nodes it hasn't measured: every node sets `initialWidth`/`initialHeight`.
- Keep edges at `zIndex: 0`; raising a highlighted edge draws it across the cards.
- Brand rule "at rest nothing moves": no looping animation unless something is hovered, picked or recording.
