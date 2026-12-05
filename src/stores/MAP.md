# src/stores — Zustand State Management

## Files
- `job-status-store.ts` — THE one job list (honest job progress, 2026-11-13): `startJob` (estimate from the Usage ledger) → `reportJob` → `finishJob` | `failJob(id, why, billed)`; `useJobFor(targetId)`. Runners write, surfaces read. Never persisted (segment-jobs rehydrates). `gpuDone` = the last 10 GPU runs that ended (a job with `comfyUrl`: finishJob = landed, failJob = failed + reason) → the GPU line's "Done recently" (job-status/gpu-line.ts); `dismissJob` is NOT a landing.
- `make-box-store.ts` AD-FIX H3 (KR4-9): `addResult` stamps `projectId` (the chat's project: jobProjectId || activeProjectId); `resultsOfProject(results, pid)` = what one project's chat shows. `ad-conversation-store` `setPending` stamps `pending.projectId`; `shownPending(s)` hides another project's ask.
- `make-box-store.ts` — Make box (owner 2026-11-12): `mode` (null = Chat, the default; 'picture' | 'video' = the AD box in its Make state) + `results` (the Make box's result cards in the chat). Not saved; holds NO copy of a shot's settings. Phase 2 (2026-11-13): the box's OWN fields — `target` (undefined = follow the selection), a new card's `draft`, `takes`, `picture` {prompt, refs, ratio, quality, providerId} — so the box and the AD's fillMakeBox write one place; `setMode` to another mode starts fresh; `setMode(null)` ("back to chat") KEEPS the fields (`keptMode`) and reopening that mode brings them back (H-RT-15, 2026-11-13).
- `muybridge-view-store.ts` — what Muybridge's top area shows: `view` 'preview' (DEFAULT) | 'canvas'. ONE state for VideoEditor's bottom-left icons/Tab (no top-bar switch, owner 2026-11-13). `arrivalView()` = always 'preview'; `useMuybridgeArrival()` (mounted by AppHeader) applies it on each arrival.
- `error-log-store.ts` — THE Bell: every notice (error/warning/info/success, `kind`). Owner rule: no pop-ups, everything lands here. `bell(msg, kind, detail?, source?, jobId?, opens?)` from plain code (`opens` = a Settings tab the line's button opens, AD-FIX L1); repeats within 10 min fold into one line ×N (and turn unread again). Last 200. `bellLook(entries, flash)` = what the ICON shows (owner 2026-11-14): red + unread-error count > amber (stays) > green/blue `flash` for `BELL_FLASH_MS` > none; opening = markAllRead clears it. Lock `bell-signal-lock.test.tsx`. ONE FEED, TWO READERS (2026-11-14): a module-level subscriber posts every NEW red (`newReds`: new id, error, rung this session) ONCE in the AD chat (`sayInADChat`, app line); the AD's report reads this same list (ad-state-report `happeningNowLines`). Lock `ad-happening-now-lock.test.ts`.
  PER PROJECT (F3, 2026-11-17): each line carries `projectId` (the open project via `setBellProjectSource`, set by project-store; `APP_WIDE` when none). `bellFor(entries, pid)` = `{ mine, earlier }` (earlier = old lines with no id); `bellForAD` = mine minus `resolved` — the ONLY list the AD may read. `markResolved(ids)` ← `lib/bell-recheck.ts`. Same words in another project never fold. Lock `ad-fix-f3-lock.test.ts`.
- `toast-store.ts` — Legacy toast system; `showToast` now writes ONLY to the Bell (pop-up only if the Bell is missing). sonner calls are rerouted by `lib/sonner-logger.ts`.
- `project-store.ts` `addBibleEntity` — ONE ENTRY PER NAME (2026-11-16): the same name in another spelling (lib/entity-name-key)
  or the same id returns the entry already there (placeholder "New Character" excepted); `bulkReplaceAutoShots` carries
  `scriptSpans` / `locationId` / `setting` (re-derive refreshes spans; a place only fills an empty one).
- `project-store.ts` — Active project, project list, project switching. Restore points:
  `_lastRestorePointTime` Map tracks last point per project; `persistProject()` creates a
  restore point every 60 min (RETENTION: last 3 per project, oldest dropped). Actions
  `listRestorePoints(projectId)` (toasts + screenplayAlarm on error, never silent []),
  `loadRestorePoint(projectId, pointId)` — FIRST saves current state as a new point,
  then loads the old one; toasts on "not found" and on exception (loud, never silent).
  Muybridge segments NOT in restore points — they live in `segment-store.ts` (IndexedDB via lib/project-data-store since 2026-11-13).
  - MUYB-CLOUD (2026-11-07): `markProjectHasWork(projectId, clipCount)` — the ONE writer of
    `project.muybridge.clipCount`, called from `saveLtxProject` (ltx-persist.ts) and segment-store's
    `save`; `isRealProject` (lib/project-has-work.ts) reads it, so a project worked ONLY in Muybridge
    still leaves the unsaved-blank list and gets a cloud row. `syncMuybridgeCut(projectId, {cut?,
    segments?})` — the ONE writer of `project.muybridgeCut` (the cut + shots travel in project_data);
    the two choke points supply one half each and neither clobbers the other's half. Both are no-ops
    for a project id that isn't the one currently open, through the normal `scheduleSave`/`persistProject`
    path (never a second save path).
    `isOwnMuybridgeWrite(mc)` = mc is the last cut THIS tab's `syncMuybridgeCut` wrote (authorship: only these are
    the creator's Muybridge edits; a cloud pull / load that replaces the cut is not).
    REVIEW FIX (2026-11-07): `syncMuybridgeCut`'s `savedAt` is the cut blob's OWN `savedAt`
    (`(nextCut as Saved).savedAt`, Date.now() only as a fallback when the blob carries none) —
    never a fresh `Date.now()` taken at sync time. A segments-only patch passes the SAME `nextCut`
    reference as `prev.cut`, so its savedAt carries over untouched.
  Coverage (C2): `seedSceneCoverage` + `*Coverage*` actions are thin wrappers over
  `lib/coverage/model.ts`, saved via `_mutate` on `project.coverage[sceneId]`; they throw on bad ids.
  C4 `blockSceneCoverage(sceneId, characters)` = `autoBlockScene` (room + spots where missing) in ONE change; Step 6 `_keepNewLenses`: a lens picked while placing goes on shot rows that have none.
  t_a57584dd: `syncCoverageLineLinks(sceneId, sceneLines)` = shot-truth `withLineLinks` (line ends by Film Rule −1 + each row's
  sourceLineIds/scriptSpans = its margin line) in ONE change, none when in step; `addCoverageProposal(..., sceneLines)` does it in its change.
  C10: `set/clearCoverageGroupArea`, `add/removeCoverageWalkPath` (lib/coverage/background.ts) and the Story Bible ops
  `createBackgroundGroup`, `addBackgroundSeats`, `promoteFromGroup`, `demoteToGroup` (`_bible` → lib/background-cast.ts; throw on bad ids).
- `screenplay-store.ts` — Screenplay text, scenes, project-linked screenplay state
- `story-store.ts` — Story structure, scenes, beats
- `segment-store.ts` `letterTop` — highest shot letter ever given (`st:shot-letters:<id>`, this browser only), raised in `commit`; `commit` also strips a copied `shotLetter` so only one shot holds a letter.
- `segment-store.ts` / `segment-wired-store.ts` — Video segment state and wiring (Job 4: `cables` = Bible / camera cable ids, vpb/canvas-cables)
  G2 (KR3-7, 2026-11-17): `holdLengthNotices()` → `release()` holds the length-lock toasts during a batch and posts ONE info line (`lengthBatchLine`: "3 shots set to 6 s — MiniMax H3 Max makes 6 s, not 5"); `takeLengthNotice` per shot unchanged.
  `lockedDurationOf(seg, duration)` (2026-11-13) = the length the LENGTH LOCK would give, no write / no notice (shot box edge drags).
  LENGTH LOCK (2026-11-13): `setShotLengthRule` (registered by vpb/ltx/video-cell), applied in `update` (patch touching
  modelPick/job/duration, no clipId) and `add`; notice → Bell toast + `takeLengthNotice(id)` (the AD appends it once);
  `lockShotLength(id)` = apply it now (the runner, before a make).
  open-speed (2026-11-13): `segmentById(list, id)` — O(1) via one id Map per `segments` array (WeakMap); `useSegmentWired
  .setMany([[id, info]…])` — the canvas wiring pass in ONE write, unchanged entries skipped (no wake-up).
- `shot-link-store.ts` — Shot linking between scenes
  `linkedAt` = when `unlinked` was last worked out (bell-recheck trusts only a count newer than its Bell line).
- `timeline-store.ts` — Timeline state, playback
- `preview-store.ts` — Video preview state
- `pipeline-ui-store.ts` — Render pipeline UI state
- `production-graph-store.ts` — Production graph for scheduling; `getFullWakeUpContext()` = `[Production State]` + graph summary only (no cloud memory since AD-M0)
- `image-engine-store.ts` — Image tool: picked model per tool (`byCapability`) + the person's per-model setting
  choices (`promptByModel`, keyed by each model's spec field keys, localStorage `storytown-image-prompt-settings`;
  specs in `lib/picture-settings/`)
- `open-thought-store.ts` — the AD's "eyes" ONLY: `pageContext` (which page/surface the director is on +
  focused shot/scene/entity) and `setPageContext`. The old OT sessions/messages/isOpen/commits state was
  deleted (2026-10-24) — the AD's one shared thread lives in `ad-conversation-store`. Importers of the
  store are page-context only: `use-ad-page-context`, `use-assistant-director`,
  `OpenThoughtProvider`.
- `ai-chat-store.ts` — AI chat conversations (partitioned by surface). The legacy `chat-store.ts` was
  deleted 2026-10-24 (its sessions/messages moved to `ai-chat-store`; migration skips if already migrated).
- `bible-store.ts` — Bible Studio state
- `set-viewer-store.ts` (set-viewer, 2026-11-29) — `useSetViewer` {locationId, door, error}: which location's 3D set is open in
  bible/SetViewer + the open viewer's door (pose / goTo / renderPicture). A view, never saved. Opened only via set-viewer-actions.
  blocking-3d: + `shot` {sceneId, lineId} (Shot mode) and `openShot(locationId, shot)`; `open()` clears it.
  previs-2-play: + `play` (the latest Play request {sceneId, lineIds, n}), `playing` (the line the viewer IS playing — the AD
  waits for it), `playError`; `requestPlay` / `setPlaying`. `close()` clears them.
- `bible-view-store.ts` — how the Story Bible is VIEWED, never the story: `hiddenTiers` (arrange menu Show = AD showCastTiers,
  saved) and `openCardId` (the open card's page, by entity id; double-click = AD openBibleCard, both call `openCard(id)`;
  NOT saved — `partialize: savedBibleView` keeps hiddenTiers only). `openCardOf(id, lists)` = the card's type by id.
  `pictureToolId` / `openPictureTool(id)` (2026-11-13): open that card WITH its picture tool (BibleStudio's editorRequest —
  the card menu's "Image editor" and lib/make-its-picture both set it; null = handled). Not saved.
- `editor-store.ts` / `editor-prefs-store.ts` — Editor state and preferences (prefs persist v2: + `sendErrorReports`, default on, read by lib/reports/auto-errors.ts)
- `look-store.ts` — Visual look/style settings
- `ad-conversation-store.ts` / `ad-settings-store.ts` — Ad conversation and settings. `ADPendingApproval.decide` (MCP-HONESTY 2026-11-20) = a card the dev MCP bridge put up; the click reports there, never persisted. AD persist: `partializeADConversation`
  (what is saved) + `mergeSavedADConversation` → `normaliseSavedADConversation` (the ONE rehydrate door; every
  project's non-array turns → `[]` + console.warn with the bad type). Test: `__tests__/ad-conversation-rehydrate.test.ts`.
  AD-F3: `isProjectEmptyForWelcome` + `welcomeEmptyProject(project)` (empty → open, 'doors'; remembered in the
  UNSAVED `welcomedProjectId`) — the ONE welcome decision for lib/project-open and OpenThoughtProvider.
- `ad-budget-store.ts` — per-project AD spending CAP only: `{ capUsd: number|null, capSince: ISO|null }` keyed by
  `projectId`. Actions `setCap(projectId, usd|null)`, `budgetFor(projectId)`, `currentProjectId()` (reads the SAME
  `useProjectStore.getState().project?.id` that `x-project-id` uses) + `formatUsd`. localStorage `storytown-ad-budget`.
  It holds NO spend/tally — "spent so far" is read from the ONE usage ledger (`useUsageData`), never a second sum.
  Also `dailyAlarmUsd` (default `DEFAULT_DAILY_ALARM_USD` = 5, 0 = off) + `setDailyAlarm` — the AD brain daily alarm (a limit, not a tally).
- `decision-store.ts` — Decision tracking (IDB only; no longer mined to the cloud since AD-M0)
- `keybindings-store.ts` — Keyboard bindings
- `output-aspect-store.ts` — the project's ONE main shape, PER PROJECT (shape-not-resolution 2026-11-25): follows
  `project.outputAspect`; `setAspect` writes the open project; an older project (field undefined) takes the current value
  once. There is NO film resolution store (output-target-store deleted; its old localStorage key is removed once here).
  Lock `shape-not-resolution-lock.test.ts`.
- `scene-library.ts` — Scene library management (DB name via `personalIdbName`: per account in the personal copy, unscoped on the live site)
- `sounds-store.ts` / `stickers-store.ts` — Audio and sticker assets

## Connections
- All stores use `zustand` with `create()`
- `error-log-store.ts` uses `persist` middleware → localStorage key `st:error-log`
- Stores are imported by components/hooks that need state

- `project-store.ts` `_mutate` + the three load paths stamp every storyboard shot's letter (`stampShotLetters`, shot-box-tie Part 3): before the change (an old project keeps what it shows) and after (new shots get the next letter).

## Traps
- shot-box-tie: never name a storyboard shot by its place (`order` index) — read the stored letter (lib/shot-letters).
- A shot's letter is `Segment.shotLetter`, given once — never recompute names by timeline position (stable-shot-names lock).
- The Bell is per project: never read `useErrorLogStore.getState().entries` raw for the AD or the icon — use `bellForAD` / `bellFor` (F3, Klotho H10: another project's reds leaked into the AD).
- segment-store reads/writes `st:segments:<id>` through `lib/project-data-store` (never localStorage); its `useProject` must
  run AFTER `openProjectData(id)` resolved (LtxEditorMount does it), or it reads an empty list.
- **segment-store is `'use client'`** (S3-24, 2026-11-13): server code (route-perf-transfer → video-cell) must never CALL its exports; the length-lock holder moved to `src/lib/shot-length-rule.ts` (re-exported here as `setShotLengthRule`).
- **A coverage write makes a shot row only for the margin line IT added or changed** (H-RT-6, 2026-11-13): `_coverage` passes `prev` to `_settleCoverage`; an untouched shot-less line stays shot-less and keeps its copies (STEP 1b's open rule, via `_addRows` + the addRows:false branch). Re-block / a walk once made "1D" nobody asked for. Lock: `__tests__/ad-holes-b-lock.test.ts`.
- **Muybridge view = ONE store** (`muybridge-view-store`). Never give VideoEditor its own `useState` for Canvas|Preview again — the top-bar switch and the icons would disagree. Preview never unmounts the canvas (CanvasHost hides it). Lock: `make-box-lock.test.tsx`.
- `settleSceneCoverage`'s stale-row drop only touches rows made before STEP 1b (`STEP_1B_AT`, 2026-10-28): without the
  date it deleted coverScene's fresh Close-Up on the next Coverage open (H-RUN-23, "a camera change lost a shot").
- project-store's three load paths run `migrateOneBible(migrateFormToFlat(…))` (lib/one-bible-migrate.ts, once per
  project via `_oneBibleAt`). A new load path must run it too.
- KLOTHO-A2: the same three load paths run `parkOffScreenMarksOnLoad()` (bible-actions `parkVoiceOnlyMarks`: off-screen people's old floor-plan marks → `voiceMarks`, Bell + Undo). A new load path must run it too.
  G3 KR3-10: the load path calls `parkVoiceOnlyMarks({ onLoad: true })` — a person whose parking the director undid in this project (bible-actions `parkUndone`, localStorage `storytown-park-undone`) is never parked again by an open. Lock `ad-fix-g3-park.test.ts`.
- H-RUN-103: `addTurn` posts to the RUNNING JOB's project (`jobProjectId`, pinned by `setBusy(true)`, never saved), not whatever is open — a 15-min job's result went to the wrong/unloaded project. A job's reader uses `jobTurns()`; pass an explicit `projectId` when the line belongs to a known project.
- X-Ray markers (owner-approved 2026-11-07): `project-store.ts` `persistProject` "Project saved"; `decision-store.ts` `emitEvent` "Decision recorded". Dev-only no-ops in production (`@/lib/xray/track`); keep them on a merge.
- Don't create blob-only URLs for durable media — use the vault
- **`open-thought-store` owns ONLY `pageContext`.** Do NOT add OT sessions/messages/isOpen back — the AD
  overlay is opened via `useADConversationStore.openOverlay('converse')` (that is the ONE thread). A button
  that flips `open-thought-store` state does nothing because nothing renders that state any more.
- `error-log-store` limits to 200 entries to prevent localStorage bloat
- Routine save/open notices ("Timeline saved/opened", "Project saved", "Opened <project>") are NOT Bell notices (owner 2026-11-14) — don't add them back; a FAILED save always rings red.
- **`ad-budget-store` must hold ONLY limits** (capUsd + capSince per project, global `dailyAlarmUsd`). A private spend tally would drift from the
  usage ledger Settings→Usage shows — the AD reads spend from that one door, and only sums events after `capSince`.
- **`screenplay-store` always edits the screenplay** (`screenplayDoc`), whatever `project.sequenceMode` says
  (`activeMode()` = 'narrative'). Freeform's page is the A/V editor, which owns `concept.visualScript` (JSON rows);
  following the mode used to reload/"rebuild" that JSON as screenplay lines and move the hidden shot list off the script.
- **A persisted store made before a test's `localStorage` stub has no `.persist` API** (imports are hoisted). Test what is
  saved through the exported partialize (`savedBibleView`), not `store.persist`.
- **AD `turns` is an array because rehydrate says so — never add `Array.isArray` at call sites** (t_88288b47). An old
  save held a non-array for a project → "turns.map is not a function" in the overlay AND in partialize (which maps
  EVERY project, so fixing only the active one in `onRehydrateStorage` was not enough). Normalise in the persist `merge`.
- The old cloud memory is retired (AD-M0; its routes + client were deleted). Don't re-add a cloud "mine"/"wakeUp"
  call in these stores; the new AD memory is a separate design.
- Cloud vs local compare uses the cut's own savedAt — never Date.now() at sync time (reopen restored every time).
- **MUYB-CLOUD fix 3: the shots have their OWN clock, `segmentsSavedAt` — distinct from the cut's `savedAt`.**
  `syncMuybridgeCut`'s `segmentsSavedAt` only moves when THIS call's `patch.segments` is defined (the segment-
  store's own stamp, from `localSegmentsSavedAt`/`segmentsSavedAtKey` in segment-store.ts); a cut-only sync
  carries the previous `segmentsSavedAt` over untouched, mirroring how `segments` itself carries over. Never
  derive the shots' freshness from the cut's clock or from a bare segment-count compare — see ltx/MAP.md's
  `reconcileCloudMuybridgeCut` trap.
- `training-store.ts` (Training Studio, 2026-11-12): clips, settings, consent, the run, kept versions (persisted `st-training-studio`; the picked files are this tab only). Actions = the page's buttons AND the AD's training tools. Paid-only (`hasTrainingStudio`); pod = Settings → Cloud GPU. See `lib/training/MAP.md`. 2026-11-19: `keepVersion` on a project LoRA entry also writes the version (+ jobId, + the GPU file if installed) to the Bible entry (`keepLoraVersion`); `tryVersion` (via `putVersionOnShotsGpu`: storage → the shots GPU, `shotsPod`) remembers `job.installed[step]`. 2026-11-19 (long trainings): the run record on `job` (choices, clips, podUrl, rented, newest `resume` set, `ended`, `announced`, `warned`, `continuedFrom`) + `measured`; `start` / `continueTraining` run the hours check first; `refresh` (one at a time — studio + top bar both poll) uploads the newest resume set, warns before the GPU's lifetime, marks a vanished rental `paused`, says each end ONCE (Bell + AD chat). `canContinue(job)`.
- `project.muybridge.clipCount` = the saved cut's real clip count (ltx-persist only); segment-store's save writes `shotCount` (`markProjectHasWork(id, n, 'shots')`) — it used to write 14 shots over 22 clips.
- segment-store `update` stamps `madeFromKey` (keepMadeFrom) when a patch clears the first frame of a shot whose clip is on the timeline (H-RT-25).
- `ad-conversation-store` `addTurn`: the same app line twice in a row (same step words, both `appLine`, no Undo; hidden notes between ignored) is dropped — `sameAppLine`. A Bell red that re-appears after a reload used to post again.
