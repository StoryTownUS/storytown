# `src/app/(pipeline)` — the workspace routes (Write, Visualize, Muybridge)

> Studio deleted 2026-11-08 (owner OK); in git history. (`/studio`, `(studio)/`, `components/studio/`, the Studio-only `lib/finish/*` + playback/live-bridge hooks.)

`layout.tsx` wraps every pipeline page (/develop, /bible, /coverage, /storyboard, /muybridge):
top bar (`AppHeader`), zoom wrapper, the page-level `ErrorBoundary`, toasts, settings, Bin drawer.
Each `*/page.tsx` is a thin route page; /bible, /storyboard, /muybridge and /develop?tab=story all
render `ReviewPage` (its slide = the route), /coverage renders `CoveragePage`, /develop?tab=write the
Writer's Room.

- Page-switch loader (t_0ef88423): top-nav doors go through `goPage(href)` (= `beginPageSwitch` +
  `router.push`). `<PageReadySignal pageKey source="route">` sits right after `{children}` so it commits with
  the new page's first render (Storyboard/Muybridge wait for their own content signal in ReviewPage, t_bc409ffd);
  `<PageLoaderHost />` shows the horse only if that took over 2 s. The
  `ErrorBoundary`'s `onError={pageSwitchFailed}` drops it on a crash. See `components/ui/MAP.md`.
- Return-trip effects on mount: `?billing=…` (Stripe) and `?orConnect=…` (OpenRouter Connect, t_2dabb7c8
  KEY-OR1 — `readOrConnectReturn`/`withoutOrConnectReturn` in `@/lib/openrouter-connect`) both open Settings
  (`setShowSettings(true)`), toast the plain result line, then `router.replace` the URL with the param
  stripped so a refresh never replays it.

- `/training` (2026-11-12) — Training Studio (Pro): `training/page.tsx` → `components/training/TrainingStudio.tsx`. NOT in the Visualize menu any more (owner 2026-11-19): opened from Settings → Training, a project LoRA's Train / Train more, a character's "Train this actor", or the AD's `openTraining`; `deriveActiveSection('/training')` = no film stage lit. The AD knows it as page/area `training`.

- `layout.tsx`: page doors call `goToPage(router, href)` (page-loader.tsx); while the project hydrates it draws `PageWaiting` ("Opening your project…"), never a grey text. `develop/page.tsx` onClose → `goToPage`. `/training` is a CONTENT_READY page (TrainingStudio signals itself).

## Traps
- A page door that calls `router.push` bare (or a `<Link>` without `beginPageSwitch` in onClick) never shows the horse: lock `page-door-lock.test.ts`.
- The ready signal is not rendered while the project is hydrating ("Loading project..."): the page
  hasn't drawn yet, so a pending switch keeps waiting (and may show the horse) until it has.
- `pageKey` must use `pageKeyOf()` (the same function `beginPageSwitch` uses), or a switch never
  matches and "same page" pushes start a clock.
