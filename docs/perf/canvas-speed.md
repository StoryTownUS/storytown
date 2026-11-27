# Muybridge canvas speed (owner GO 2026-11-13)

## How to measure (repeatable, free, no AI)
1. Dev server for the branch (any port, here :3100). Build a test film on that origin:
   `http://localhost:3100/dev/speed-test?size=1000` ("Speed Test 1000": 60 scenes, 1000 shots with 1–3 takes,
   1350 cards = 1000 shots + 150 wired pictures + 150 auto picture cards + 50 finishing cards, 200 cables) or
   `?size=78` (the live "AD Full Run" shape: 52 shots + 10 + 10 pictures + 6 finishing = 78 cards).
   Media = 4 clips + 4 pictures (ffmpeg testsrc, ~5 KB each) stored once via `putMediaToBin`, reused by key.
   The project id starts with `DEV_LOCAL_ID_PREFIX` → never cloud-synced, never counted. 404 in production.
   A production build (`next build` + `next start` on the same origin) opens the same film from local storage.
2. `node scripts/perf-canvas.mjs --url http://localhost:3100 [--runs 2] [--settle 2500]` (CDP test browser :9400).
   It opens /muybridge in a new tab, presses Tab (canvas), and prints: open-to-interactive (navigation → cards drawn
   and 3 frames < 50 ms), main-thread busy % at rest, and at FIT-ALL and at 100 %: fps / p95 / worst frame while
   zooming (Axon's perf.js wheel pattern), DOM, `<video>`, `<img>`, JS heap. `--settle` = wait after Fit/100 %.

Machine: RTX 3060, Chromium 155. "dev" = `next dev --webpack` (React dev mode); "prod" = `next build --webpack` + `next start`.

## Before / after

### The 78-card shape (dev, settle 2.5 s; one line per run)
| | open → interactive | fit-all fps | p95 | worst frame | DOM | `<video>` | `<img>` | heap MB | 100 % fps / worst |
|---|---|---|---|---|---|---|---|---|---|
| BEFORE | 7.2 s | 45 · 24 | 125 · 216 ms | 174 · 528 ms | 9 143 | **58** | 183 | 143–260 | 142 / 14 ms |
| AFTER  | 9.7–10.9 s | 108 · 96 · 128 · 89 · 88 | 7–28 ms | 257 · 264 · 28 · 313 · 42 ms | 4 254 | **0** | 149 | 205–298 | 128–144 / 7–49 ms |

(Live owner board, Axon 2026-11-13, before: 12 fps, worst 396 ms, 10 881 DOM, 28 videos. The DOM floor is ~3 800:
the timeline + app chrome around the canvas.)

### Speed Test 1000 (1350 cards)
| | open → interactive | fit-all fps | p95 | worst frame | DOM | `<video>` | heap | 100 % fps / worst |
|---|---|---|---|---|---|---|---|---|
| BEFORE dev (settle 2.5 s) | 76.6 s | **2** | 2 349 ms | 3 524 ms | 153 850 | **1 050** | 2 010 MB | probe got 0 frames (frozen) |
| BEFORE prod (settle 15 s) | 86.9 s, then frozen | every step timed out (> 120 s) | – | – | – | – | 721 MB | 0 frames (frozen; 5 videos on 5 cards) |
| AFTER prod (settle 15 s) | 90.1 s | **50 · 52** | 77 · 76 ms | 195 · 160 ms | 67 244 | **0** | 178 MB | 125 · 122 / 160 · 90 ms |
| AFTER prod (settle 2.5 s) | 117 s | 1 · 1 | 1 883 ms | 2 231 ms | 67 163 | 0 | 143–193 MB | 131 / 21–28 ms |

AFTER dev on the 1000 film did not finish a run (page busy > 15 min with the dev-mode timeline); numbers above are prod.
Of the 67 k DOM elements AFTER, ~59 k are the LTX timeline (1000 clips + ~1000 thumbnails), not the canvas.

### After the crash fix (2026-11-13, `useBatchedNodeInternals`; dev, settle 2.5 s)
| | open → interactive | fit-all fps | p95 | worst frame | DOM | `<video>` | `<img>` | heap MB | 100 % fps / worst |
|---|---|---|---|---|---|---|---|---|---|
| 78 shape | 4.6 · 4.7 s | 89 · 89 · 130 · 132 | 7–28 ms | 28–35 ms | 4 189–4 271 | **0** | 153 | 134–172 | 134–138 / 28–49 ms |
| Speed Test 1000 | 39.2 s | 24 · 28 | 160 ms | 243 · 299 ms | 67 200 | **0** | 2 373 | 417–808 | 121 / 42 ms |

No regression: the 78 shape opens in half the time and lost its 257–313 ms spikes (they were the per-card store writes);
the 1000 film now finishes a DEV run (it didn't before). Prod numbers above not re-measured.

## The crash (fixed 2026-11-13)
"Maximum update depth exceeded" on /muybridge (stack `forceStoreRerender` ← React Flow's zustand store). Cause: every
card flipping light↔full, and every ToolCardShell mounting, called React Flow's `useUpdateNodeInternals` on its own →
one rAF + one store write PER CARD in the same frame; each write forced a sync commit while the canvas's setNodes (the
dimension changes) was pending, and React counted them as nested → past 50 it threw. ToolCardShell did this on `main`
too (older, worse with many tool cards). Fix: `useBatchedNodeInternals` — all ids of one frame in ONE call.
`node scripts/repro-canvas-loop.mjs --size 78|1000` (Fit, zoom across 0.4 ×6 both ways, Arrange, hover/click, pan):
BEFORE 2 errors (78) / 24 errors at open (1000); AFTER 0 / 0 (signed in, ResizeObserver notices excepted).
Also: a dev-local test film never asks the cloud on open (was "Cannot coerce the result to a single JSON object");
a real project with no cloud row yet opens its local copy without an error (`.maybeSingle()`).

## Targets
| Target | Result |
|---|---|
| whole-board zoom ≥ 50 fps on the 78-card shape | **met** (88–128 fps, dev) |
| ≥ 40 fps on the 1000 film | **met once settled** (50–52 fps prod); **missed** in the first seconds after Fit (1 fps while 1350 posters decode) |
| worst frame < 100 ms | **missed**: 78-shape spikes of 257–313 ms in 3 of 5 runs (others 28–42 ms); 1000 film 160–195 ms |
| Speed Test 1000 opens to interactive < 3 s | **missed**: 90 s (prod). Not the cards: see below |
| `<video>` count at fit-all = 0–1 | **met** (0 on both) |

## What changed
1. Light cards when zoomed out (`canvas-speed.tsx`, below zoom 0.4): poster, name, kind colour, cable handles; no `<video>`.
2. One video player at a time (hovered / selected / playing); ▶ on a still mounts and plays.
3. `onlyRenderVisibleElements` was already on; Arrange/Fit read a card's last FULL size by id when zoomed out.
4. Opening: `savedClipMedia` parsed the whole 1 MB saved cut once per shot card (6.3 s of a 1000-shot open) — now
   cached per project (dropped on every write and on another tab's write); media URLs and thumbs de-duplicated per key.

## What's left (measured, not fixed here)
- **Opening the 1000 film (90 s)** is the LTX timeline drawing 1000 clips (~59 k elements, a thumbnail grab per clip),
  PostHog's session recorder walking that DOM, and the 1000-shot wiring pass — none of it is the canvas cards.
  Next job: virtualise the timeline clip list / thumbnails; switch the recorder off on /muybridge or for big boards.
- **First seconds after Fit on a huge board**: 1350 poster `<img>` decode at once. Next: light cards use the small
  `thumb:` still (≤ 320 px) instead of the full poster, or `decoding="async"` + a plain box until decoded.
- **Worst-frame spikes (160–313 ms)**: not yet traced to a cause (JS is idle during zoom; style recalc + hit-testing of
  the whole page dominate the zoom trace). Needs a Performance trace on the live board.
- Full cards (zoomed in) still run a few per-store-tick selectors (`MuybridgeModifierNode` cable JSON,
  finishing cards' `wiredInputSignature`) — cheap at ≤ 24 visible cards, measured 122–144 fps at 100 %.

## BIG SAVE (2026-11-13): film data off localStorage → IndexedDB
The 1000-clip film's cut (1 086 649 chars) + shots (345 739 chars) now live in IndexedDB (`lib/project-data-store.ts`);
localStorage holds 0 project keys after a build or an open (it held 3, ~2.9 MB in UTF-16, before).
Same machine, dev, A/B against an unchanged checkout of f90e3743, alternated runs, after warm-up — navigation → the Bell's
"Timeline opened (1000 clips)" (cut + shots read, clips resolved; `/tmp`-style probe on the Bell's `timestamp`):
| | run 1 | run 2 | run 3 | run 4 |
|---|---|---|---|---|
| BEFORE (localStorage) | 2.92 s | 2.31 s | 2.47 s | 2.39 s |
| AFTER (IndexedDB) | 3.87 s | 2.36 s | 2.46 s | 2.81 s |
Open-to-interactive of the whole canvas (perf-canvas.mjs) is dominated by rendering, not storage: BEFORE 32.8 s, AFTER
41.8 · 48.1 s (single dev runs, noisy; with two dev servers both hit the script's 60 s cap). CPU profile of the open: React dev
render ~5 s, timeline frame grabs (`timeline-thumb.tsx` toBlob + grabFrame) ~2 s, `ToolCardShell.offsetTopWithin` 1.5 s,
PostHog recorder ~1.5 s, `realSize` 0.5 s, the shots save 0.2 s (now stringified once per flush). < 3 s for the whole canvas
needs those fixed — a separate speed job.

## OPEN SPEED (owner GO 2026-11-13): big film opens fast
Same machine, same test films, `scripts/perf-canvas.mjs` (open-speed version: interactive = clips/cards drawn + 1 s of
frames < 50 ms, reported at that second's start — the old "3 frames" fired between long tasks) + `scripts/profile-open.mjs`.
BEFORE = fc1cac35, AFTER = this branch; both as `next build --webpack` + `next start` on :3100 ("prod", built from
`git archive` copies with `typescript.ignoreBuildErrors` — the base commit's own build fails Next's route type-check on
`/api/capabilities` & co., unrelated) and as `next dev --webpack` ("dev", warm second run). "film" = navigation → the
timeline interactive (Muybridge opens on Preview); "canvas" = navigation → canvas interactive after the Tab key.

### Speed Test 1000 (1000 clips, 1350 cards)
| | film open → interactive | canvas (Tab → canvas) | timeline scroll fps / worst | timeline zoom fps / worst | DOM at film open | fit-all fps | 100 % fps |
|---|---|---|---|---|---|---|---|
| BEFORE prod | 27.1 · 27.4 · 77.0 s (fresh film) | 31.1–80.8 s (2.8 s) | 63–65 / 63–188 ms | **5** / 500–633 ms | 67 247 | 1 | 107–110 |
| AFTER prod | **2.1 · 2.3 · 2.3 · 2.6 · 3.0 s** (3.0 = first open of a fresh film) | 10.0 s (**6.0 s**) | 111–129 / 21–104 ms | **48** (Preview) · **66** (canvas shown) / 49–118 ms | 8 650 | 1 | 137–142 |
| BEFORE dev | 48.9 s (181 s with the profiler on) | 53.2 s (3.2 s) | 48 / 862 ms | 2 / 1 362 ms | 67 126 | 1 | 104 |
| AFTER dev | 6.7 · 8.5 s | 12.3–20.3 s (4.6 s) | 72–80 / 160 ms | 17–24 / 355 ms | 8 603 | 1 | 133–137 |

### The 78-card shape
| | film open → interactive | canvas (Tab → canvas) | timeline zoom fps | fit-all fps / worst | 100 % fps | DOM at fit-all |
|---|---|---|---|---|---|---|
| BEFORE prod | 1.43 s | 2.47 s (35 ms) | 64 | 81 · 84 / 28 ms | 144 | 4 206 |
| AFTER prod | **0.81 s** | **1.89 s** (66 ms) | 96 | **99 · 99** / 28–42 ms | 143–144 | 2 210 |
| BEFORE dev (warm) | 7.0 s | 9.3 s (1.2 s) | 14 | 88 · 46 / 35–146 ms | 109–131 | 4 158 |
| AFTER dev | 4.5 s | 5.7 s (0.19 s) | 32 | 85 · 92 / 35 ms | 141 | 2 164 |

Crash repro (`repro-canvas-loop.mjs`, dev, AFTER): 78 → 0 errors, 1000 → 0 errors.

### Targets
| Target | Result |
|---|---|
| prod: 1000 film open → interactive < 3 s | **met** — 2.1–2.6 s warm, 3.0 s on the very first open of a freshly built film (thumbs not cached yet) |
| prod: 78 board < 1.5 s | **met** — 0.81 s (film), 1.89 s to the canvas |
| timeline scroll/zoom ≥ 50 fps on 1000 clips | scroll **met** (111–129); zoom **met with the canvas shown (66)**, **just missed on Preview (48)** |
| canvas not worse than before | 78 fit-all 99 fps prod (was 81–84), 100 % 143 fps; 1000 fit-all still 1 fps (as before — see What's left) |

### What changed (profile-led, in order of what the profile showed)
1. **Timeline thumbnails** (76 s self of a dev open): every clip grabbed a FULL-size frame and JPEG-encoded it on the main
   thread, 1000 at once, no de-dup. Now: only drawn clips ask; by MediaKey + time through the durable local cache
   (`resolveFrameThumbUrl` → `thumb:{key}@{t}`, ≤320 px, ≤ 2 decodes at once; trim 0 = the canvas poster) — never re-grabbed.
2. **Timeline windowing** (`timeline-window.ts`): clips, cut points, gaps, shot boxes and ruler ticks only for the visible
   time range ± overscan (half-screen steps). 59 k → ~2 k timeline elements. `assets.find` per clip → one Map.
3. **Hidden canvas**: Muybridge opens on Preview with the canvas mounted behind it; it rendered 1350 FULL cards first (one
   Layout of 164 k objects) then light ones with 1350 posters. Hidden → light shells with no picture.
4. **Store fan-out**: the shot-wiring pass called `useSegmentWired.set` once per shot (copy of `byId` + every card woken,
   1000×) → one `setMany`; per-card `segments.find` selectors (1350 × 1000 per write) → `segmentById` (O(1)).
5. **Card measuring**: ToolCardShell measured after EVERY render (forced layout per card) → one per-frame batch on mount /
   row change + one shared ResizeObserver. `realSize`'s per-card `querySelector` → one scan per task.
6. **Layout read in render**: the playhead line read `scrollLeft` in JSX (forced layout per panel render, ~2.5 s dev).
7. **PostHog recorder**: off at init, started after the app is interactive (load → 2 s with no long task → idle), canvas
   and timeline never snapshotted. Errors/pageviews/autocapture unchanged.

### What's left (measured, not fixed here)
- **Tab → canvas on the 1000 film got slower: 2.8 s → 6.0 s** (prod). Before, the light cards' pictures loaded during the
  (27–77 s) open; now they load when the canvas is first shown, and every arriving picture re-runs Chrome's **Layerize**
  over 1350 positioned cards (trace: 7 s of `Layerize` self time). Navigation → canvas is still 80.8 s → 10.0 s.
- **Fit-all on 1000 cards is 1 fps in both** — the same per-frame Layerize of 1350 transformed nodes (not image decode, as
  guessed above). Next: fewer compositor paint chunks for light cards (e.g. draw the zoomed-out board as one layer /
  canvas), or `onlyRenderVisibleElements` with a smaller light set.
- Timeline ctrl-wheel zoom on Preview: 48 fps (each tick re-renders the 3 700-line panel). Next: memo the per-clip body.
- The board tidy on open (owner rule "a spread board is tidied once, on load") re-runs Arrange on the 1000 test film each
  open (~0.3 s dev) because 1350 cards stay a "spread" — kept, it's an owner rule.
