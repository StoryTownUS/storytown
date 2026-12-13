# src/__tests__ — Test Suite

## Files
- `record-never-silent-lock.test.ts` (rec-never-silent, 2026-12-01, jsdom, LOCK, free) — a Supabase that throws / returns `fetch failed` → status 503 recording:null (an expired token stays recording:false); the host's fetch wired to the REAL route: holds steps, ONE loud line, sends them + one green Bell line when back; non-owner held queue dropped on a real no, owner's kept; owner route 503 only for an admin claim; directing-signals 503 offline + authorship sender reads it as offline; static scan of the record files' catch / .catch( / if (error) (shrink-only allow-list, pinned 17).
- `ai-switch-offer-lock.test.ts` (ai-switch-offer, 2026-11-29, LOCK, free) — on the REAL routes (only executeManifest + route() faked): each LLM door × a named brain out of credits → 402 + plain line + offers (one call); × Auto → the next brain answers; continuity-check (picked provider never switches) + read-set-room; grep: every LLM route is in `docs/ai/credit-switch-doors.md` + answers with the switch's words, no route has its own `isOutOfCredits` loop; BYOK availability (`getAvailableProviders` / `getCapabilityStatus` ignore process.env).
- `slips-lock.test.ts` (slips, 2026-11-26, jsdom, LOCK, free) — the AD slip holes per class with their live r3 strings + TRUE same-shape sentences that must pass: A internal words (G-17 `plainStepTalk`, G-19 `dropSelfTalk`), B false ⚠ / mixed counts (G-16, G-30 `unprovenClaim`), C give-up (G-29 `countFromRead`, G-35 `notDoneFor`, runADLoop replays), D raw `<|…|>` tokens (G-36 `readADAction`), E page text (G-14).
- `muybridge-playhead-lock.test.ts` (muybridge-playhead, 2026-11-26, jsdom, LOCK, free) — `setPlayhead` = the ruler's Move playhead here (atSec / after "Shot 1C", NaN / negative / ambiguous refused, read back ±1 frame); `addCardToTimeline`'s ask card names the card, the real playhead time and what it covers (no ids), its result the landed start.
- `personal-account-lock.test.tsx` (2026-11-24, jsdom, LOCK) + `personal-account-live-token.test.ts` (node) — personal copy: first-launch sign-in screen, never locked out after, log/witness forwarded to the live URL with the token, token route = public-client PKCE form; SaaS unchanged (no gate, 404, no forward, fail-closed on Vercel); an OAuth token passes requireUser + the middleware JWT check.
- `ad-mcp-live-bridge-honesty.test.tsx` (MCP-HONESTY 2026-11-20, jsdom, LOCK) — the dev MCP bridge: a caller's `approved:true` never runs a costly tool (the AD chat's own card goes up); Not now / Go ahead clicked through the REAL `useAssistantDirector` `rejectPending` / `approvePending` (mounted with createRoot) → nothing / one approved run; 10-min timeout; card closed elsewhere; every answer's `stateReport` starts with `HAPPENING_RULE`.
- `ad-mcp-reply-check.test.ts` (MCP-HONESTY 2026-11-20, LOCK) — the Claude Code Stop hook (scripts/ad-mcp-reply-check.ts): 10 honest replies pass `checkReply`; a false "added" / "made" / "it failed" is held with the reason + the tools' results; silent on `stop_hook_active` or a turn without liveCallTool.
- `whole-path-lock.test.tsx` (GUARD Q2, 2026-11-18, jsdom, LOCK, free) — THE WHOLE PATH through the real AD loop on a made-up 2-scene script: importScreenplay → makeBiblePicture ×2 → makeShotPicture (the test answers as the storyboard) → sendShotsToTimeline (a stand-in open Muybridge + canvas wire) → setStartFrom → makeSegment on Kling 4.0 / MiniMax H3 Max Reference up to the pay card (Not now): card words, `pastRunsWait`, no price, the built request (First frame = only the storyboard picture; Ingredients = only the Bible pictures). Fakes: route() (fake fal), /api/bible-auto-roll, the media vault (in memory), the picture decoder.
- `finish-holes-3-lock.test.ts` (G-1..G-7, 2026-11-24, jsdom, LOCK, free) — tool cards named in plain words (never id / canvas spot), setToolCard checked by engine id, Finish the film card lines + one period join, counts by id, 2.39:1 on makeSegment/addShot, Text to Video with no picture made from its words. G-5 is in `finish-holes-2-lock.test.ts`.
  FIX S1 adds: a read's row is one plain line, an unasked price is held / a "how much" turn keeps the read's real price, the makeSegment step record's `jobUsed`, the engine read's `made at` take size (records via a capturing `recordAD` mock).
- `fix-s1.test.tsx` (FIX S1, Klotho check 14, jsdom, LOCK) — walks AD_TOOLS: every read has a `READ_LINES` line; each row rendered (ADStepLine) with the record's real B7 read text shows no tool name / id / "$" / AD-only words; `costAsked`; the record's B7 reply held as `unasked-price`; `startFromJobPrecheck` → `jobUsed`; Escape closes CardPicker inside a key-stopping panel, focus back on its button.
- `guard-q2.test.tsx` (GUARD Q2, jsdom, LOCK) — KC12-1 AD list == panel list (1A/1C-like, 2.39:1); KC12-2 takeMadeSize over takes; KC12-4 MiniMax H3 sizes = fal enum; KC12-5 no id talk / engine named; KC12-6 light card job word; check-one-truth passes + fails a fake file per rule.
- `video-j2-two-tools.test.tsx` (VIDEO-J2, 2026-11-17, jsdom, lock, scripted brain, no paid call) — every video engine in the menu is on START_MODES; × each mode it offers the BUILT request (router door rule + manifest transformer) has only that tool's pictures and posts to that tool's endpoint; a mode not offered = a plain stop; card greying / Uses line / engine tags; the AD's unasked pick refused, "ingredients" from the director → set. Replaces ad-fix-i1's KR5-1 per-engine block.
- `ad-fix-h2-lock.test.ts` / `ad-fix-h2-voice.test.ts` (AD-FIX H2, 2026-11-17, jsdom, locks, scripted brain, no paid call) — KR4-1 the record's invented script lines held + re-asked with "Line N really says", a true quote passes; KR4-2 "Brian is not a voice" / engines as voices held, voice tools on every page, /develop "calm warm male voice" → "Brian." sets the card (real executor); KR3-1 unknown card / shot / engine; KR-6 list vs the tool's list; KR4-8 unasked paid step held + count claims; KR-7/KR3-14 H5 + "best engine" never an empty turn.
- `ad-fix-f2-doors.test.ts` (AD-FIX F2, 2026-11-17, jsdom, lock) — H3 take by number + listLineReads (no ids); H9 Storyboard shot "1A" / scene → linked Muybridge shot via placeNewShot, true refusal for an unknown name; H1 setApproval stricter runs / looser asks; KR-5 lookAtAll only boolean true + "dropped" decision row; KR-6 no face asked of voice/mentioned people, Bible tier in the read-back; KR-8 hanging ComfyUI probe never waited on (fal speech: no probe; price path ≤ 2 s, one shared probe).
- `ad-fix-m1.test.tsx` (AD-FIX M1, 2026-11-18, jsdom, lock, scripted brain) — KC8-3 free past-run wait (pastRunsWait, listVideoEngines `wait:`), invented wait / "your own GPU" / "no X makes" held; KC8-4 full engine names; KC8-1 re-ask names the free read; KC8-2 "Which should I make — …, or none?"; KC8-5 plain brain names; KC7-2 current-engine line never held.
- `line-reads.test.ts` (S24, 2026-11-16) — a character is a face AND a voice: card voice by id survives a reload; no voice = plain stop, no call; a read = route() (mocked) via the REAL /api/route-voice with the card voice + the spoken words, saved by putMediaToBin as a take; a 2nd read never replaces the selected one; brackets never spoken; stale read kept; the shot package's `lineReads`; a voice-only speaker read, never cast; the AD tools + read-backs; every voice confirm (button + AD ask card) = engine · provider · characters, no currency; lookUpPrice says the price.
- `line-reads-polish.test.tsx` (S24 polish, jsdom) — the line's control says "Reading…" while the AD's read runs and "Read" the moment it lands or fails (no reload); every voice tool's ask card / button confirm / result text names the line (`Amanda's line "Josh left me." (scene 1, line 9) in Rachel's voice`), never an id; `plainNamesNow` swaps a line id in the chat. Line-read guard: Teresa's words + Amanda's line id → refusal, no card, no call; words + no id → Teresa's line; pickLineRead checks too; honesty `wrong-line`.
  Shelf R11 (script-coherence.test.ts): every read sits on a dialogue tech line, its speaker, the card voice.
- `script-coherence/` — THE SCRIPT SHELF (LOCKS.md 2026-11-16). `shelf.ts` = runner: the real `importScreenplayFile` +
  `mergeScriptIntoBible` into a fresh in-memory project → lines, scenes, shotRows, bibleEntities. `script-coherence.test.ts`
  = rules R1–R6 + T4 per fixture (`standin-quarter.fountain`, `same-heading.fountain`; the real user script only with
  SCRIPT_SHELF_PRIVATE=1, never committed); R7/R8 green with a recorded AI answer (`standin-quarter.techscript.json`
  → the real /api/technical-script with `route()` mocked; no answer = the rules path, R7/R8 `it.fails`). `one-entry.test.ts`
  = the ONE NAME RULE + every create door + old ids (T1/T2/T3/T6). `technical-script.test.ts` = Step 2's lock
  (checkTechScript rejections, only-empty Bible fill, no twins, user-work shot kept, loud failure, route via route(),
  the strongest-model pick). `tech-repair.test.ts` = Step 2b: each `repairTechScript` kind + the 3 live failures +
  the bracket-wrap rejoin; R7 = no shot piece is ONLY a character description. `klotho-import.test.ts` (KLOTHO-B) = page
  marks never lines, ON SCREEN = one title (divider), 'voice' per line, narration names no card; shelf R14–R16 on
  `standin-narrator.fountain` (made-up; its recorded answer is shaped like the live bad one). Step 4b: `shot-package.test.ts` also locks
  photo-only never in shotCast / faces sent, AD shot code → that id or refusal + `wrong-shot`; `bible-card-wins.test.ts` =
  the card wins over contradicting picture words (no call). R9 (Step 3) = every tech line has a shot,
  every shot covers whole tech lines. `coverage-tech-script.test.tsx` (jsdom) = Step 3: Coverage shows the numbered tech
  lines (no description, divider unnumbered), an unread scene + "Read the script", shots over lines / inserts / merge /
  split, whole-line selection, line edit/split/join/who/remove keep shot ids, the AD doors + read-backs, the
  changed-screenplay banner + a ONE-scene re-read with the recorded answer relabelled to that scene (ids kept).
- `clip-length-lock.test.ts` — LENGTH = FILE lock (2026-11-13): max = shown take's file / speed (never Infinity for media), start edge stops at the file's first frame, group/AD trim + slip + Speed, once-on-load repair (`fitClipsToFiles`, Bell words), take paths record `duration`, source scans of every trim door.
- `timeline-shot-box-lock.test.ts` — a shot box over a placed clip never takes the mouse; planning-box edges stay in the free stretch and on the engine's lengths (2026-11-13).
- `seamless-cut-lock.test.ts` — `clipsToPreload` (any track, by id, within the pre-roll window) + ProgramMonitor holds the outgoing frame until the incoming has one (2026-11-13).
- `job-progress-lock.test.ts` — HONEST JOB PROGRESS lock (2026-11-13): no invented % anywhere, phase words, ledger median estimates, one list, top bar mount, AD lines, no Stop, reload, GPU queue/steps, fal place.
- `make-box-lock.test.tsx` — Make box locks a–f (LOCKS.md 2026-11-12): same run / same picture send (spied, stubbed), no prices, pin passed, target by id + stale refused, Muybridge Preview default with doors mounted, every engine visible; takes serial; jsdom render of the box.
- `script-import-one-door.test.ts` — LOCK (2026-11-11, jsdom, real importer): every door → `importScreenplayFile`
  (source scan + paste vs file give the same lines/shots); replace keeps the project id + one AD undo; "new" named after
  the script; one shot count (shot list re-run keeps it); readers return a long action block whole; scriptMap shows +
  pages; one-line / "Beat N:" / numbered beat sheets, treatments, outlines classified.
- `money-grid-guards.test.ts` — MONEY-GRID (2026-11-11, jsdom; only the network + Bin are faked): (a) every costly AD
  picture tool with a NAMED non-default engine → card engine == `preferredProvider`+model sent == provider logged, and
  card price == the door's own costEstimator on the request as sent; (b) a named engine the keys can't run is refused
  before any fetch; AD tool files never pick engines outside `pictureCell`; `refuseModelNotOnDoor` runs in BOTH
  executeManifest and submitAsyncJob; (c) every wired non-GPU grid cell has a price — `KNOWN_UNPRICED` may only shrink.
- `ad-thinking-leak.test.ts` — live leak 2026-11-10: the exact leaked thinking → Thought row only, sent back, heads-up; "Three canvas moves: …" with no tool → heads-up.
- `ad-size-names.test.ts` — MiniMax H3 Max 768p stays 768p in tool results (never 720p); every 768P-floor engine.
- `ad-export-picker.test.ts` — exportProject save window: "pick where to save", cancel = "Export cancelled — nothing saved", bounded wait.
- `report-bug-dialog.test.tsx` — REPORTS-B2 (jsdom, reports lib + sonner mocked): Send off when empty; success →
  "Thanks, we got it."; failure keeps words + error + toast.error; Remove/attach/capture-fail/60 s wait; the
  Settings Profile line toggles `sendErrorReports`.
- `segment-keyframes-from-wires.test.ts` — KF-3a: 3+ picture wires on a shot → `keyframes` job +
  `Segment.keyframes` spread evenly in wire order; ≤2 wires → `first-last-frame`, list cleared
  (vitest, node env)
- `segment-job-follows-inputs.test.ts` — KF-1/KF-3a: `jobFromInputs` derives the shot's TYPE from
  sound/1/2/3+ pictures, and `DERIVED_VIDEO_JOBS` holds exactly the five derived jobs
- `card-heal.test.ts` — t_90f5aaec: `cardsMissingForClips` re-creates the card of a made video
  (`assetId` starts `seg-asset-`) that has none — by clip id, never position; idempotent; audio
  and imported clips untouched
- `muybridge-card-heal-wiring.test.ts` — t_90f5aaec: bridge pass against the REAL editor store +
  segment store — heal on load, idempotent, and a card delete still deletes its clip
- `error-log-bell.test.ts` — ErrorLogStore persistence tests (vitest, jsdom env)
- `tier-fallback.test.ts` — LLM tier fallback behavior tests
- `no-dead-model-fallbacks.test.ts` — guard: no fallback/default (manifests, chat-route
  `PROVIDER_FALLBACKS`, model-registry defaults/aliases) names a shut-down model. `DEAD_MODELS`
  carries the maker's shutdown date; update it when the deprecations pages move.
- `card-model-menu.test.ts` — pins the shot card's model menu against the REAL capability map for
  text-to-video (T2V) and audio-to-video (A2V): the card door (`buildModelOptions`) and the panel door
  (`buildModelOptionsWithGpu(ranked, [])`) are the same list; no model hidden behind a missing key;
  GPU manifests (`comfyui`) appear in the panel door only; `row.why === modelWhy(model)`.
- `greyed-models.test.ts` — Card KF-5: models that cannot make the shot are GREYED with a map-derived
  reason, never hidden. Pins the two things the card asks for: an audio-to-video shot lists MiniMax
  H3 Max greyed with "no sound input"; every same-kind model the map knows is listed exactly once
  (no model dropped when jobs don't match, no model dropped when keys are missing). `planModels`
  splits the map into usable + cant; the usable list and its order stay exactly what `rankModels`
  gave; both doors grey the same rows (the card door omits only GPU manifests).
- `ad-budget.test.ts` — the project spending cap's five behaviours: no cap → ASK; a cap that fits →
  runs with the 'Within your $X project budget — $Y left' line; would-cross → ASK with the money prompt
  naming the overage; unknown price → ASK (never auto-spend); caps are indexed by projectId so two projects
  keep separate budgets. Also pins the store holds ONLY `capUsd`/`capSince` and the estimator's pricing.
- `capabilities-match-manifests.test.ts` — t_4b0747da drift guard: every provider in
  `VIDEO_PROVIDER_CATALOG` (capabilities route) whose manifest exists (same id / `PROVIDER_ALIASES`
  / `CATALOG_TO_MANIFEST_ID`) must advertise EXACTLY the manifest's video capabilities. Divergences
  must be named in `KNOWN_GAPS` (video-conditioning rows, runway/wan-replicate v2v, ltx-video legacy
  extend, comfyui-ltx async discovery) or `CATALOG_ONLY`; the observed drift set is asserted EQUAL to
  those keys, so new drift AND silently-stale exemptions both fail. Also pins AD-11 (FLUX 3
  keyframed-multi) and the fal-kling t2v fix, plus the send-path resolve under a FAL_KEY.
- `capabilities-keyframed-veo.test.ts` — guard tying `KEYFRAMED_BRIDGE_PROVIDERS` to the catalog's
  `keyframed-start-end`. NOTE: currently FAILS on baseline (`comfyui-ltx` is listed in
  `KEYFRAMED_BRIDGE_PROVIDERS` but its catalog row advertises no `keyframed-start-end`) — pre-existing,
  not from the t_4b0747da work.
- `studio-bridge-sprint4.test.ts` — Studio-Bridge sprint 4: Runway manifest (models + pricing, t2v/i2v/v2v
  request transforms, aspect-ratio map, asyncLifecycle, responseType) and other bridge surface.
  Runway v2v body field is `videoUri` (NOT `video`); models = 3 (gen4_turbo 0.05, gen4.5 0.12, aleph2 0.28).
- `prompt-rewrite-default-off.test.ts` — Card K (t_3a9793ae), OWNER RULE 2026-10-22 (feed the model exactly
  what we write; any model-side rewrite is a VISIBLE choice, default OFF). Wan 3.0 → `enable_prompt_expansion`
  always sent, false unless 'on'/'balanced'/'quality'. Seedream V4 Edit → `enhance_prompt_mode` always sent,
  default `'fast'` (fal enum is `standard|fast` ONLY, no off); only a literal `'standard'` yields `'standard'`.
- `ad-screenplay-import-note.test.ts` — t_24e818c7: `importScreenplayFile` (txt lane) writes its note to the AD
  thread (`useADConversationStore`), NOT the dead `develop` chat channel. Asserts the turn is VISIBLE — role
  `assistant`, no `hidden`, no `step` (the overlay draws null for hidden turns, step lines for step turns) — and
  that `ai-chat-store.channels.develop` is never created. jsdom env (persist middleware needs localStorage).
- `no-take-length.test.ts` — owner v1.98: there is NO take length. For a 5 s audio-to-video shot the
  runner slices 5 s of music AND asks the model for 5 s (`runSeconds = canonicalLength(job, duration)`);
  a stale saved `takeLengthSec` on a segment is ignored. Pure (no live call, no browser).
- `gpu-check.test.ts` — GPU acceleration detection: tests `checkGraphicsAcceleration()` WebGL context
  checks (null context, SwiftShader/llvmpipe/Software detection), localStorage dismissal persistence
  (7-day recheck), clipboard copy with fallback, and `?gpucheck=off`/`?gpucheck=on` query param override
  for dev testing. Pure (no live call, no browser).
- `muybridge-card-zones.test.ts` — t_b69416f6: the picture zones (MOVE centre / CABLE side strips).
  Per card (SegmentCard, MuybridgeCard poster, MuybridgeImportNode, MuybridgeSoundNode) + the shared
  `muybridge-card-zones.tsx`: zones are CHILDREN of the picture box and NOT of the header/foot; the two
  strip handles are `type="source"` (centre has NONE); the overlay word is EXACTLY "Move"/"Cable" and the
  retired sentences are gone; the strips read as the same neutral hub source (`isHubSourceHandle`); CSS
  pins `pointer-events:none` on the centre, `auto` + `flex:0 0 20%` + `min-width:24px` on the strips, and a
  positioning context on each picture box. Also guards: a zone is never a child of a `<button>`.
- `muybridge-card-cursors.test.ts` — t_1750490c: the POINTER rules. Reads the real CSS + card sources and
  pins ONE shared block in `muybridge-nodes.css` keyed on `.react-flow__node` (body = `grab`),
  `.react-flow__node.dragging` = `grabbing !important` (held for the whole drag), real buttons /
  `[role=button|menuitem|option|tab]` = `pointer`, `:disabled` = `not-allowed`, `.mb-zone--cable` +
  `hub--out` + `.react-flow__handle` = `crosshair`, text fields = `text`. Every card root must be in the
  grab list. Guards the trap: NO full-card element (`.mv2-poster`, `.muybridge-sound-node__wave`,
  `.muybridge-import-card__body`, card roots, picture boxes) may carry `cursor: pointer`; the full-card
  "Drag from here…"/"Drop a cable anywhere…" `title` bubbles are gone.
- `muybridge-gold-side-drop.test.ts` — t_5605f2b2: the gold timeline edge must be makeable by a
  RELEASE on a card's hub strip, even though STRICT React Flow rejects source→source before
  `onConnect` runs. Covers the pure `resolveSideDrop` (double-run guard, hub-source-only, side → gold
  vs blue vs cancel) and pins the canvas wiring: `handleConnectEnd` falls back to the SCREEN point
  `state.pointer` (never `state.to` — flow px when valid, screen px when invalid) and calls the SAME
  `onConnect` for a blue drop; a negative assertion keeps `state.to`/`pointFromFlowish` out.
- `muybridge-autosave.setup.ts` — Test setup for jsdom (localStorage, ResizeObserver, rAF mocks)
- `coverage-geometry.test.ts` / `coverage-checks.test.ts` — Coverage C1 (t_d94e90d3): pure floor-plan math
  (`src/lib/coverage/`) vs the proof's answer key `render-tests/coverage-proof/plan.py` (1A/1B/1C walls,
  thirds, facing, describePlacement) + the 180° / 30° / uncovered-script checks. Node env.
  `coverage-fixture.ts` = the shared hall + setups (not a test file).
- `coverage-blocking.test.ts` / `coverage-plan-render.test.tsx` — Coverage C4 (t_83b7c3a8): default room, lens wedge,
  autoPlaceCameras one side (180° passes), panelsThatFit; actions round-trip, AD floor-plan tools, mode, plan render.
- `coverage-model.test.ts` — Coverage C2 (t_407d4ceb): saved SceneCoverage ops, seedFromShots
  (old shots → lines), scriptChanged flags, store round-trip through a fake repository.
- `worldlabs-generate.test.ts` — World Labs (Marble) route + manifest wire helpers (pure). Also t_0bab6b4b:
  `textPrompt` reaches `world_prompt.text_prompt` beside the image prompt; absent → no `text_prompt`; >2,000
  chars → loud 400 before any paid call; a RESUME-finish uses the operation's `cost.total_credits` for
  `creditsUsed` (creditsBefore absent).
- `provider-keys-never-silently-dropped.test.ts` — t_11469acb: for every LIVE keyed manifest (not
  `comingSoon`, not `local`, non-empty `auth.clientField` AND `auth.envVar`) the key must reach the bag
  (`buildKeyBag` banks it under the manifest's envVar) — no provider can be silently dropped. Also:
  a masked display value is never stored as a live key. Excludes the 11 `comingSoon` manifests
  (spread `noopAuth`, `envVar: ''`) and `ollama-llm` (`local`, URL not key).
- `shot-current-take.test.ts` — t_56b39484 (2026-11-01): tests for `setShotCurrentTake` letter matching on edited takes
  ("C" → refC, "Take D" → refD, "take c" → refC with labels ['Take A','Take B','Take C (edited)','Take D (edited)']);
  `findTakeRefByUrl` pure helper (returns ref whose looked-up URL equals clicked URL even when indices mismatch,
  undefined when no match); `setShotTake` AD tool real test (mocked store, verifies `ok:true`, message contains
  "Take B is now the current take", `updateShotRow` called with correct ref).
- `keep-shot-take.test.ts` — KEEP-5 TAKES RULE: Keep selected hides (never deletes), Older-take click / AD `setShotTake` brings one back, survives a JSON reload, no vault/Bin delete.
- `canvas-update-depth-lock.test.tsx` — LOCK: 300 cards through the real <ReactFlow> cross the light-card zoom both ways;
  bounded setNodes, no "Maximum update depth". Uses a browser-faithful rAF (microtask checkpoint per callback) — jsdom's hides the bug.
- `open-speed-lock.test.tsx` — LOCK (open-speed 2026-11-13): A windowed timeline (1000 clips → ≤ visible + overscan; only the
  drag previews look clips up in the DOM), B thumbs by key + time from the durable cache (no <video>), C 200 tool cards mount
  with 0 layout reads then measure in one batch, D PostHog recorder after interactive, E hidden canvas = light, no pictures.
- `cost-records-never-vanish.test.ts` / `cloud-self-heal.test.ts` — COST RECORDS NEVER VANISH (2026-12-01): a usage row the cloud can't take is retried on a fresh connection, noted loud, kept (server + browser outbox), re-sent once, never doubled (row id = PK), RLS not retried; a simulated destroyed HTTP/2 session in Node's shared fetch pool heals without a restart.
- `cloud-open-no-row.test.ts` — a dev-local film never asks the cloud on open; a real project with no cloud row opens locally, no error.

## Running Tests
```bash
npm test                 # Run all tests
npm test -- error-log    # Run specific test file
```

## Test Environment
- Uses `vitest` as test runner
- `jsdom` environment for tests needing DOM/localStorage (add `@vitest-environment jsdom` pragma)
- Node environment for pure unit tests

- `muybridge-bin-holes.test.ts` — LOCK guard (2026-11-11) for fix-plan §8+§9: frame shape, unlink cable, one naming rule, a copy owns its sound, Bin name/delete/viewer, engine list, film words, light colour, scene heading place, script staging, Composer facts, open Settings.

- `gpu-app-fixes.test.ts` — LOCK (2026-11-11): your GPU — picked recipe runs, token on every call (status, old tools,
  reattach, Look training, proxy-media /view only from the configured GPU), available only when it answers, archived ids grayed.

- `ship-fal-d-lock.test.ts` / `ship-fal-d-cards-lock.test.ts` — SHIP R-11/R-8/R-2/R-14 (2026-11-13): HDR preview + EXR zip, paid-but-unusable job billed, fal 422 terminal, card always says the shape, A2V card = bill.
- `gpu-test-holes-lock.test.ts` / `gpu-failed-usage-lock.test.ts` / `ad-look-lock.test.ts` — GPU TEST HOLES (2026-11-15, owner GPU test 2026-11-14 §3): asked length + size reach the GPU run and the read-back says a mismatch; engine lines say lengths + sizes; Two-Stage i2v; live read beats a note; no GPU → paid flip; answer the question asked · a failed GPU run's Usage row (Bridge poll + /api/generate-video, rental share in the browser row) · any frame by time + `lookAtPicture`.

- `new-provider-door-lock.test.ts` — LOCK (2026-11-24): every manifest file registered, no `process.env`/hard-coded key, key pair in
  `CLIENT_KEY_TO_ENV`, every door in `GRID` (`KNOWN_NOT_IN_GRID` shrink-only), and `scanText` proof that an unknown host fails check:bridge.

- `leftovers-ad-lock.test.ts` (2026-11-26, LOCKS row "AD leftovers"): items 1–13 of autopilot step 7 part A (check before ask, real pixels, plain names, Coverage undo, keepShotTake, THE shape list); item 5 lives in `muybridge-playhead-lock`, item 14 in `take-settings` + `ad-step-line-names` (reasons in their comments).

- `loading-everywhere.test.tsx` (busy door, PageWaiting, LoadingLine), `page-door-lock.test.ts` (every page door → goToPage / beginPageSwitch; no plain `<a href="/page">`), `plan-known-lock.test.tsx` (plan not known = waiting). Timings use `PAGE_LOADER_DELAY_MS`.
- `menus-one-action-lock.test.tsx` (Muybridge top menu item = its key: source pairs + spies on undoTimelineEdit / deleteTimelineItems / rippleDeleteTimelineItems / clipsToCut / clipAtSpeed; one Add to timeline; no native boxes), `loading-leftovers-lock.test.tsx` (shadcn tokens at :root both themes + @theme; Usage read error line; Training plan error line).

- `finish-upscale-rows-lock.test.ts` — FINISH vs UPSCALE (2026-12-08): Finishing tools = 8 rows, one row per job (shrink-only
  `KNOWN_DUPLICATES`), old GPU ids → real engines, finishMenu per model, upscaleMenu = toolEngines, take tag.

## Traps
- `old-upscaler-migration.test.ts` (ONE-DOOR 2026-12-08): the old Upscale Video modifier (tool-manifest 'upscale-video') is gone — saved nodes migrate to the Upscale card on load; your-GPU upscalers run from the card (x4 grayed with its reason). Its GPU half calls `syncComfyUICapabilities()` after importing `comfyui-server-wiring` (real /workflows read).
- `finish-holes-lock.test.ts` = the paid live run's F-1..F-8, F-10 with the live strings; it mocks only `runFinishingTool` (finishing-tool) so the REAL `runFinishingCard` records ranWith / resultSize.
- `finish-film-lock.test.ts` runs the REAL editor actions (duplicateTimeline / switchActiveTimeline / updateClip) on a real editor state with fake canvas cards — the cut-unchanged check is a JSON compare of the cut's timeline before/after.
- A jsdom test that mounts `<ReactFlow>` / MuybridgeNodeGraph leaves a camera animation running (onInit → 120 ms →
  400 ms d3 zoom); unmount does NOT stop it, so onMoveEnd → setState fires after jsdom is gone ("window is not
  defined", an unhandled error that turns the full run red). In afterEach: wait 130 ms, `interrupt()` (d3-transition)
  every element, one tick, THEN unmount — see `finishing-cards-in-graph.test.tsx` (GUARD Q1).
- The full suite also runs on GitHub (`.github/workflows/tests.yml`, check `tests`): a test needing a key/network must stub it.
- Whole-path test: jsdom's Blob can't go through fake IndexedDB ("reading '_buffer'") and jsdom has no `URL.createObjectURL` — mock `@/lib/media-store` with an in-memory vault and set createObjectURL, as `whole-path-lock.test.tsx` does. Keys need `initUserScope(…)` before `saveProviderConfig` (signed-out saves are refused).
- `fix-o1.test.tsx` (FIX O1, Klotho check 10): the shot's job follows its Start from; one wait source; Resolution "… made" + list = door sizes; the Bible read before the re-ask (scripted brain; needs a project in `useProjectStore` for `gatherAppFacts`).
- `fix-p1.test.tsx` (FIX P1, Klotho check 11): one usable-engine list (`shotEngines`) through videoCell / switchShotPickTo; card job word via `display`; Resolution "made at" + take pixels + pay card size; started wait = list wait; "is making" held; engine-fit catch; bibleStatus step row = fact. Mocks browser-truth + the price door (no paid call).
- A model list test that counts every map row must skip CLOSED doors (`menuRowTruth(...).status === 'closed'`, date-driven: fal Veo 3.1 closed 2026-11-17 UTC) — `rankModels` drops them on purpose (greyed-models).
- `ad-storyboard-row-ids.test.ts` — storyboard row ids (`sr-…`) never shown to the director (plainRowNames / plainNamesNow); the approved card reaches makeSegment's run.
- `st-select-helpers.ts` — drive THE drop-down (`StSelect`) in jsdom: `stPick(root, ariaLabel)`, `stOptions(trigger)` (open, read rows {value,text,disabled,why,attrs}, close), `stChoose(trigger, value)`, `stValue`, `mountForMenus(el)`, `stShownIn(html, value, label)` for static markup. A closed StSelect has NO options in the DOM (static markup only shows the chosen label + `data-value`); Radix adds a hidden empty `<select aria-hidden>` in SSR — never count `<select` to count menus. `one-menu-look-lock.test.ts` = the ONE MENU LOOK lock. The helpers WAIT for the list to open/close (Radix is a beat late on a busy box); re-query a trigger after anything that re-renders its card — a detached trigger can't open (the helper says so).
- `server-no-client-import.test.ts` walks every src/app/api route's import graph and fails when a module touches a `'use client'` export at load (S3-24); `ship-fal-a-lock.test.ts` = the fal ship-blocker group A guards (prompt on finishing, maker reason, named engine on a new shot, aspect/length snap, can't-do refusals, Soul 2, Topaz H.264).
- The describe-tools pin (`fixtures/ad-describe-tools.main-2026-11-04.txt`) must be regenerated in the SAME commit when a tool's description changes on purpose (write `describeADTools()` to it from a throwaway vitest file; review the diff).
- `h-run-103-project-unload.test.ts` needs a localStorage stub in `vi.hoisted` — the persisted AD store's setState writes through it (node has none).
- Guard/lock tests listed in repo-root `LOCKS.md` run in CI via `npm run check:locks`. Renaming or deleting one breaks
  CI until LOCKS.md is updated (removing a row needs a "REMOVED by owner <date>" line). `ad-brain-alarm.test.tsx` = the AD brain daily alarm.
- `usage-ledger-guard.test.ts` (USAGE-BRAIN): every paid API route writes the Usage ledger; its `UNRECORDED` list (with reasons) may only shrink.
- Adding an AD tool at the END of AD_TOOLS shifts every position pin (~15 files: `AD_TOOLS.at(-n)` / `slice(-a,-b)`), the per-page COUNTS + total in `ad-tools-by-page`, and the describe fixture `fixtures/ad-describe-tools.main-2026-11-04.txt` (append the new line). A danger word in the description needs `ad-delete-asks-guard` ALLOWED_NO_DESTROYS or a destroys().
- `money-grid-guards` "failed to load" + only `gpu-v2v-engine-reachable` "segmentId + job video-to-video lists Union Control" red = a leftover conflict marker in `ad-tools.ts` (the first imports it at load, the second only inside that test). Resolve the markers, not the tests.
- `properties-no-card-dupes.test.ts` reads `SegmentSettings.tsx` + `SegmentCard.tsx` as TEXT and pins the
  absence of the five redundant panel rows (prompt, model, length, aspect ratio, resolution). It is the guard
  against a dropped row silently coming back — when the panel legitimately needs one of those, the test moves
  with it, deliberately.
- The PUBLIC copy (`scripts/release/make-public-copy.sh`) leaves out `scripts/release/`, most `docs/` and paid assets. A test
  that reads a left-out file guards ONLY that part: `it.skipIf(!existsSync(file))` (see `bible-page-lock`, `start-from-rule-lock`,
  `free-icon-picks-lock`); the rest keeps running. Check: build the copy with `OUT=<scratch>`, run vitest there.
- A mounted React Flow canvas keeps camera timers after unmount (`@xyflow/system` panzoom `destroy()` clears none) →
  "window is not defined" after the file ends on CI. Unmount in `act()` AND let the moves finish in `afterAll` (`arrange-no-duplicate-nodes`).
- Some suites fail on a CLEAN checkout (pre-existing, not yours): `capabilities-keyframed-veo.test.ts`,
  `error-log-bell.test.ts` ('keeps only last 100 entries' — gets 101), `picture-settings-rows.test.tsx`
  (missing `@testing-library/react` dep). Confirm with `git stash` before blaming your diff.
- A red test is not automatically a code bug. Triage by reading the code it covers: a stale assertion
  (renamed field / grown model list / a value the spec never accepted) gets fixed in the TEST with a
  dated reason; only a real drop of user data or a wrong paid request gets fixed in the manifest.
- Assertions must use the values the SPEC actually accepts, not invented ones. Seedream's picture spec has
  only `promptRewrite: 'fast' | 'standard'` — 'balanced'/'quality' are Wan's vocabulary, not Seedream's.
- localStorage mocks must be set up BEFORE importing zustand stores with persist middleware
- A test that reads spend must go through the ONE usage door (`loadUsageEvents`/`sumProjectSpend`) — never a
  private tally in a store; the cap test sets the project via `useProjectStore.setProject()` before `evaluateBudget`.
- Use `@vitest-environment jsdom` for tests that need localStorage persistence
- The setup file only runs for jsdom tests — node tests need their own mocks
- **FINGER = BUTTONS ONLY (t_1750490c).** A `cursor: pointer` belongs on a real control
  (`<button>`, `[role=button|menuitem|option|tab]`), NEVER on a whole-card element — a full-size
  picture box with `cursor: pointer` (`.mv2-poster`, an `onClick` wrapper) told the user the whole
  card was a button, so the MOVE open-hand never showed. The pointer rules are ONE shared block in
  `muybridge-nodes.css` keyed on `.react-flow__node`; do not set the cursor on a card body/picture/
  frame — add the arm to that block instead. Pinned by `muybridge-card-cursors.test.ts`.
- **A side-strip drop is finished in `onConnectEnd`, NOT `onConnect` (t_5605f2b2).** Both card
  side strips are `type="source"` hubs, and React Flow's default STRICT mode rejects source→source
  BEFORE `isValidConnection`/`onConnect`, so the gold timeline edge could never be made by dropping
  a cable on a card. Do NOT "fix" this by switching the canvas to `connectionMode="loose"`. The drop
  is resolved by the pure `resolveSideDrop` in the release handler, with `connectMadeEdgeRef`
  guarding against re-running a connection `onConnect` already made. The drop point is the SCREEN
  point (`state.pointer` / `lastPointerRef`) — `state.to` is unusable because xyflow fills it with
  the target's FLOW point when the release is valid and a raw SCREEN point when it is not.
- `takeLengthSec` is GONE as a setting (owner v1.98): do not assert it on the AD tool or `VideoRequest`;
  the runner slices the shot's own length. `Segment.takeLengthSec` survives on the type only so old
  saved segments still parse (ignored everywhere). Removal is pinned by `no-take-length.test.ts`.
- Speed card pins: `review-page-one-slide.test.tsx` (prerender with `react-dom/static`, `vi.hoisted` for mock data), `coverage-time-order-speed.test.ts` (golden from old code; never re-record), `no-idle-render-storm.test.ts` (source checks).
- `bridge-s5d-vpb-gen.test.ts` — BRIDGE-S5d pins: shot/orbit/sub-shot/video/extract-characters send the whole key bag (no `userApiKey`, no hand key fields, no key-box engine pick).
- `bible-mentions.test.tsx` — @mentions in Muybridge prompts: one resolver (rename by id, removed → warning, AD bare name), one @ list (↑/↓/Enter, Esc list-only, Storyboard name unchanged), runs (segmentWords, Edit card refs with stubbed fetch).
- `video-refs.test.ts` — video reference pictures: stubbed route() per supporting manifest (Kling `elements`, Omni image parts, H3 Max via its GRID Reference door `reference_image_urls`, Higgsfield `image_urls`), unsupported engines' plain line + nothing sent, caps refuse loudly.
- `mention-ids-edit-perf-output.test.tsx` — Edit / Perf Reimagine / Output node keep @ picks by id (rename follows; runModifier passes `params.mentions`), New picture window has no price, RoomDrawing renders with no React key warning.
- `maker-official-match.test.ts` — every LTX recipe vs its official Lightricks/ComfyUI file (pairing `lib/maker-official-map.ts`), input by input; kept differences only via `workflows/<recipe>/maker-diff.json`; settings defaults = LTX's; manifest.source + makerDifferences in step; bite tests (one sigma / strength / default). Full list: `node scripts/ltx-recipes/official-compare.ts`.
- `maker-dev-stg-lock.test.ts` / `ltx-recipe-size-lock.test.ts` / `maker-diff-reasons-lock.test.ts` — GPU smoke 2026-11-15 items 15 / 20 / 21: Dev STG 0 reaches video AND audio GuiderParameters; LTX's own size first (from the vendored files) + "fit to project"; maker differences explained and true.
- `s25-video-shape-truth.test.ts` — S25 size truth: Kling v2.6 Pro i2v + 21:9 first frame → card "Shape follows the first frame: 21:9 (… 3168×1344)", no aspect_ratio sent, the after-check passes 2208×936; Wan 3.0 (aspect input) still sends it; the per-model grid flags; clip ids → the shot's name.
- `ad-fix-f4-lock.test.ts` — AD-FIX F4 (Klotho rerun 2): KR-15 "Off frame: <voice>" only on shots whose lines carry him; KR-18 a file with no words → one line + one question, no unasked summary. The other F4 locks live beside their code (ad-shot-picture-klotho (h), klotho-import, technical-script, script-import-one-door).

- `history-editorial-lock.test.tsx` — guards catalog navigation, credited imagery, inline figures in every article, shipped asset dimensions and the no-placeholder editorial contract.

- `history-seo-lock.test.tsx` — unique search metadata, actual image assets, Article/Breadcrumb markup, visible citations, sitemap parity and script-safe JSON.

- `training-choices.test.ts` also runs every case in `gpu-pod/train/choice-cases.json` (the pod lock runs the same file) + `autoLengths`; `training-readiness.test.ts` covers music needing sound and the per-length line. Training clip fixtures are 6 s (5.0 s at 24 fps = 120 frames, too short for 121).
- `train-safe-lock.test.ts` (owner 2026-11-19) — long trainings: the hours check (`fitCheck`, Add N hours, start/continue refuse before `/gate/train`), the newest resume set uploaded + read back + the older deleted, paused said once, Continue = same settings + clips + resume set (refuses changed settings), ONE `trainingLine` (top bar + AD), credits. Fake pod via `fetch` stub; storage mocked.
- `project-loras-lock.test.ts` (owner 2026-11-19) — project LoRAs: the ONE resolver `shotLora` (default / None / hand pick / old file names / no slot / install / train), `LORA_SLOT_RECIPES` = the manifests with style_lora, the run installs or stops, the card slot by id, trap 1 (merge keeps it, finders skip it), durable kept versions + cloud round trip, Pro read-only, Training in Settings not Visualize, AD doors + read-backs.
- Leo follow-ups (2026-11-23): `gemini-thinking-room` (L-1), `typed-script-read` heading-only (L-2), `ad-heading-only-honesty` (L-3), `ad-read-job-done` (L-4), `ad-ask-card-engine` readScriptAgain (L-5), `ai-routes-never-502` + `ad-chat-summary` (shared switch), `speed-limiter-alarm`. A route test that mocks `@/lib/studio-bridge/registry` must also give `getProviderById` (credit-switch reads it) and `AllProvidersFailedError` from `@/lib/studio-bridge`.
- `topaz-trio-wire.test.ts` (TOPAZ-TRIO 2026-11-23, LOCKS row): the three fal Topaz doors — exact body for a pick, exact price vs the page lines (10 s / 1 min, 1080p / 4K, 60 fps), grid placement, size → factor note, the AD's engine-own settings. Page copies in `fixtures/output-options/topaz-*.txt` (also read by `grid-output-options.test.ts`).
- `marey-lock.test.ts` (owner GO 2026-11-29) — Marey Realism V1.5: each door's body (t2v / i2v / motion / pose) built from a shot vs fal's openapi field names + size enums, plain refusals for shapes / sizes / lengths it doesn't make, fal-page prices, grid + Recast listing, unproven, Avoid / Seed / Prompt strength on. No paid call (route stubbed). **OFF 2026-11-29 (owner): fal sunsets Marey Nov 30, 2026; Moonvalley API = waitlist. Unregistered; file moved to `studio-bridge/off-models/fal-marey.ts`; menu/route checks skipped, 'Marey is OFF' check added.**
- `fixtures/previs-before-2c.ts` = a FROZEN copy of lib/set3d/previs.ts before previs-2c-steps; `previs-steps-lock` compares old shots against it frame by frame. Never edit it.
- `previs-print-lock.test.ts` (previs-3-print) — Print: frames = length × fps, pixels, print figures carry no overlay, take numbers,
- `previs-card-lock.test.ts` (previs-4-card) — Previs card auto-placed + cabled once, cable = ids, the PICKED take rides (mock vault; Seedance 2.5 request builder, no call), greyed by manifest flag (cable kept), length fit, "Print for 9:16", birth name kept, no blob:, AD cablePrevisToShot.
  blockingKey, putMediaToBin, one at a time, AD = the same function, and a REAL 8-frame 64×36 encode through `encodeFramesToMp4` on the
  @ffmpeg/core wasm in node (self/location shim + wasmBinary; exec → ret → reset like @ffmpeg/ffmpeg's worker), read back with mediabunny.

- `upres-ladder-lock.test.ts` (UPRES 2026-12-08) — every video GRID model has ladder facts; page + Muybridge read
  `videoLadder`; one finish door (`upscale4k`); maker-draft rows round-trip and expire. Fixtures:
  `fixtures/output-options/bytedance-seedance-2.5-*.txt` (fal llms.txt, fetched 2026-12-08).

- `card-rows-no-size-lock.test.ts` (menu-rows-kling 2026-12-08) — a clip-menu row that only adds a Canvas card shows
  no W×H (Relight / Day to Night / Clean Plate / Water used to); a row that runs (Restore) still does.
