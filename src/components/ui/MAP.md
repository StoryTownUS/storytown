# src/components/ui — shared primitives

Reusable building blocks (mostly shadcn/Radix wrappers). Panels reuse these instead of new widgets.

- `button`, `input`, `textarea`, `select`, `dropdown-menu`, `dialog`, `tabs`, `tooltip`, … — shadcn wrappers.
- `autosize-textarea.tsx` — `<AutosizeTextarea value=…>`: a plain textarea that always fits its text
  (mount, value change, width change via `useAutosizeTextarea` in `src/hooks/use-autosize-textarea.ts`).
  Used by Story tab Beats + Treatment. Test: `story-tab-autosize.test.ts`.
- `select.tsx` — the Radix select parts + **`StSelect`**, THE drop-down of the app (owner GO 2026-11-14): native-like
  props (`value`/`defaultValue`, `onChange(e => e.target.value)`, `disabled`, `<option>`/`<optgroup>` children read by
  `readStOptions`); `''` rides as a sentinel; a disabled option's `title` = its reason line; `variant="text"` for
  card-header picks; `style` is layout-only by type (`StSelectLayout`). Trigger stops pointer/mouse down (never drags a
  card) and wears `nodrag nopan nowheel`; the list portals to body, `position="popper"`, collision-padded.
- `dropdown-menu` / `context-menu` / `menubar` / `select` contents + rows wear `.st-ctx` / `.st-ctx-item`: their look is
  the "ONE MENU LOOK" block in `src/styles/st-design.css` — nowhere else. Lock: `one-menu-look-lock.test.ts`.
- `confirm-host.tsx` — the app's confirm dialog host: `askConfirm` (yes/no) and `askText` (same box + one text field → words or null; replaces window.prompt).
- `popover.tsx` — Radix popover (`portal={false}` = in place). `dialog`/`sheet`/`alert-dialog` sit on `--z-modal` (globals.css).
- `page-loader.tsx` (+ `page-loader.css`) — THE page-switch loader: orange Muybridge horse
  (`public/loader/horse-film.jpg`: Muybridge 1878 original with its numbers, tinted orange, 11 cells, made by `scripts/make-horse-film-sprite.py`),
  `steps(11)` 1.1 s loop + muted "Loading <Page>…". `beginPageSwitch(href)` arms a 150 ms clock (owner: right away);
  `<PageReadySignal pageKey source="route">` (layout effect, rendered by the pipeline layout after `{children}`)
  ends it for pages that draw at once; Storyboard + Muybridge (`CONTENT_READY_PAGES`) end it themselves with
  `<PageReadySignal pageKey>` once `useFirstScreenReady(ref, dataGate, selector?)` says the first ≤8 pictures
  in view are loaded (pure check: `firstScreenDrawn`). 15 s cap (`PAGE_READY_CAP_MS`) drops it + console.warn.
  `pageSwitchFailed()` (ErrorBoundary `onError`) drops it. `<PageLoaderHost />` = the one mount.
  `<PageLoader full line="Signing you in…" />` = the same horse over the whole window (personal sign-in / first load, /account/new).
  Test: `page-loader.test.tsx`.
  `goToPage(router, href)` = THE page-go door; `runWithLoader(line, work)` = THE busy door (horse + line after the delay,
  drops on resolve/reject; nested = one horse; a switch begun inside = no gap); `<PageWaiting>` = the horse IN a
  page/window's content while it reads. State + doors = `page-loader-store.ts` (no React/CSS: plain Node imports it),
  re-exported by page-loader.tsx. Tests: `loading-everywhere.test.tsx`.
- `loading-line.tsx` (+css) — THE small-spot loader (orange running line + optional words), copied from `director-tab.css .dbb-progress-fill.indeterminate`. Picture slot / menu list / Settings number; pages use the horse.
  `HorseLoading.tsx` (+css) = the OTHER horse, `/muybridge-horse.gif` (`MuybridgeHorse`: Muybridge's empty canvas; `HorseLoading`: the 3D set viewer's room load / failure + Try again).
- `sonner.tsx` — THE `<Toaster />` (mounted once in app/layout.tsx); `closeButton` on = a ✕ "Close" top-right on EVERY pop-up
  (useful-error-popups 2026-11-27). It imports `lib/sonner-logger` (toast.error/warning/info → Bell only; bare `toast()` = a pop-up).

- `command.tsx` (previs-2b, 2026-11-30) — THE type-to-search box: shadcn/ui's Command copied VERBATIM (cmdk, MIT; only the `cn`
  path changed, `CommandDialog` left out). Used by the directing box (`coverage/ActionPick DirectBox`, wears `.st-ctx`);
  its selected row look = the ONE MENU LOOK block (`.st-ctx [cmdk-item][data-selected]`).

## Traps
- Never a magic z number on a dialog primitive (z-250 hid the GPU tool window under the AD window): use the named
  `--z-*` layers in globals.css. Lock: `gpu-fixes-3-lock.test.tsx`.
- Never give a menu a look at the call site (bg/rounded/font class or style) or in a page stylesheet: the lock fails.
  Change the "ONE MENU LOOK" block instead. A StSelect className is layout only (w-/min-w-/max-w-/flex-1/m-).
- StSelect's `onChange` event is a plain `{ target: { value } }`: assigning `e.target.value = ''` does NOT reset it —
  keep the select controlled (`value=""` for a pick-to-act menu).
- `ui/command` is shadcn's verbatim — never "adapt" it; a search box of our own = a new search, not one. Rank rows with cmdk's
  `defaultFilter` (lib/set3d/direct-rows) and render with `shouldFilter={false}` so the test and the screen are one list.
- Tests: the list only exists while open — use `src/__tests__/st-select-helpers.ts` (Enter opens, click `[data-st-value]`).
- A new nav door must use `goToPage(router, href)` (or a `<Link>` with `onClick={() => beginPageSwitch(href)}`),
  or that switch never shows the horse. `page-door-lock.test.ts` fails a bare `router.push` / `<Link>`.
- `runWithLoader` belongs INSIDE the shared action (lib/project-open, lib/project-lora), not in one button: the AD's door
  must show the same horse. A page switch must start INSIDE the wait or the horse gaps for the page delay.
- The ready signal is a LAYOUT effect on purpose: a passive effect can run after an overdue timer and
  flash the horse for one frame on a slow-but-finished render.
- Don't make the loader catch clicks (`pointer-events: none`): if a switch never lands (aborted push),
  the old page must stay usable under it.
- The gallop moves with `transform: translateX` on `.st-page-loader-strip` (compositor). Never animate
  `background-position`: it runs on the main thread and freezes exactly when the page is busy.
- A page that loads its content late must be in `CONTENT_READY_PAGES` AND render its own signal, or it waits
  for the 15 s cap. Route commit ≠ content drawn.
- Never hand-roll a textarea `ref={autoResize}` that only measures on input: use `AutosizeTextarea`.
- The autosize ResizeObserver reacts to WIDTH only (height would loop).
- lib code imports the loader from `page-loader-store.ts`, never page-loader.tsx: the AD's MCP server runs on plain
  Node and dies on a .tsx/.css import (`ad-mcp-offline-server.test.ts`).
