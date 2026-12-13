# src/components — not exhaustive; this file tracks the image-tool cluster

> **Studio deleted 2026-11-08 (owner OK); in git history.** Live app = Write → Visualize → Muybridge.

Big folder (40+ top-level files + subfolders) — keep to one line per file touched.

## Image tool cluster
- `BibleMentions.tsx` + `bible-mentions.css` (2026-11-09) — THE "@" list for every prompt box. `useMentionMenu` (type "@" →
  filter → ↑/↓ + Enter/Tab or click picks; Esc closes ONLY the list — `stopImmediatePropagation`, never reaches the canvas)
  is used by the Storyboard shot card (VpbShotCard name) and by `useBibleMentionBox` (Muybridge boxes: Bible characters /
  locations / props by id with their picture, a pick saves a `MentionLink`, `sends` strip = what goes out BEFORE spending +
  a plain warning for an "@Name" that names nothing). Wired: ImageEditLightbox prompt (New picture + every Image tool door;
  a mention adds the entry's picture to References as `bible-<entityId>`), SegmentCard back prompt (`seg.mentions`),
  Prompt card (`data.mentions`), Edit card, Perf Reimagine "Reimagine into", legacy Output node. Proof: `__tests__/bible-mentions.test.tsx`.
- `ImageEditLightbox.tsx` — the image workbench (portal editor): stage, tool rail,
  right panel, versions strip, recipes. **Download** = recipe embedded into the PNG FIRST, then
  `saveExport(png, name, { mediaKey })` (authorship door); every fallback also goes through saveExport. **AI | Local tabs** at top of tool rail (plain text,
  picked one bright): AI = all model tools (Generate, Recreate, Inpaint, Change, Expand,
  Angle, Coverage, Face, Relight, Upscale, Rem BG, Extras); Local = Crop + Adjust + Layers
  (Layers = `image-editor/ComposeLayers.tsx`; Ctrl+Z goes to Layers history while it's open).
  BRIDGE-S3 (2026-11-06): `handleEdit()`'s legacy masked-edit fallback (hand-picked
  nano-banana/gemini-3.1-flash-image-preview via `/api/generate-image`) is GONE — every
  Generate/Inpaint call, masked or not, now goes through `makePicture()` → `/api/studio-bridge`.
  `handleExpand()` still calls `expandPicture()` (`lib/image-tools/picture-actions.ts`), which
  still has its OWN legacy Google-only mask fallback for non-mask-capable Expand engines — not
  fixed by this card (out of scope; flagged for Axon in `studio-bridge/MAP.md`).
  Picking a tool switches the tab; opening in crop/adjust mode opens on Local.
  **Full-screen button** in top bar (expand icon) = TRUE full screen (Job 35): `.iel-backdrop.is-fullscreen`
  sets `top:0`, no padding, black. Normal mode (Job 47): backdrop also `top:0` (dims the app header too),
  window `min(2200px, 96vw)` centred, + the `.bin-open` push. Top bar is ONE row (`flex-wrap: nowrap`):
  `.iel-collapse-btn` labels (`.iel-lbl`) hide behind `TopIcon` icons via `@container iel-app` —
  ≤1500px: View full res / Extract / Pin; ≤1200px: Download / Delete too (test `iel-layout-job47.test.ts`).
  Esc exits full screen first, second Esc closes editor. `toolTab` state tracks active tab; `isFullScreen`
  state + `.is-fullscreen` CSS class control full-screen mode.
  **Stage zoom/pan (Job 35)**: ONE `view` state ({zoom, pan}) + pure math in `lib/stage-view.ts`
  (`stepZoom` stops incl. 175%/400%, `zoomAround`, `wheelZoom` around the cursor, `panFrom`; test
  `__tests__/stage-view.test.ts`). The transform sits on `.iel-zoomlayer`, which wraps the picture AND
  every tool overlay (mask canvas, layers canvas + handles, crop/expand frames) — so zoom is real in every
  tool; toasts/overlays stay outside it. Hold Space = hand tool (`spaceHeld`, capture-phase pointerdown
  wins over tools; skipped while typing via `isTypingTarget`). Wheel = native non-passive listener.
  **Top bar row**: Viewing vN · resolution badge (`iel-res-badge`, click when below target → Upscale) ·
  … · Download (`handleDownload`, or the shot's own `shotActions.onDownload`) · Delete
  (`handleDeleteCurrent`). The canvas no longer has Download/Delete (only Reuse prompt / Undo / Re-generate).
  Every tool mode runs a
  bridge request via its own handler; `withPickedModel` stamps `providerOptions` with the
  picked model id + the picked model's picture settings as SENT (`pictureValuesToSend`).
  `buildRecipe` snapshots the whole "how this was made" (incl. every picture setting under
  its field label and the TRUE output size read from the result image — `readImageSize`,
  else "(asked)"). Settings rows render via `PictureSettingsRows` for ANY model with a spec.
  **Keydown effect deps**: the Escape handler reads `isFullScreen` — it MUST be in the
  deps array or Esc closes the editor instead of exiting full screen (stale closure bug).
- `GpuAccelerationNotice.tsx` — GPU acceleration warning notice: detects when browser
  graphics acceleration is OFF (via WebGL context checks), shows a dismissible one-line
  notice with a "Turn it on" button that copies `chrome://settings/system` to clipboard.
  Dismissal persists 7 days in localStorage. Client-only, excludes mobile.
- `PictureSettingsRows.tsx` — the per-model picture-settings rows (slider centered on
  shapes-menu: `PictureSizeRow` = the picked model's own size choices (maker words 1K/2K/4K as the small note, the real W×H for the current shape as the label); the editor's Generate mode writes the pick via `setPromptSetting(provider, {pictureSize})`.
  the maker's default + dblclick reset / Off-On / choice buttons / text input whose
  empty = maker's default; info fields NEVER drawn, field `hint` drawn under its row; rows filtered
  by `showWhen(field, modelId)` — Thinking level hidden for Nano Banana Pro, Job 25). Pure + store-free; writes go up through
  `onChange` → `useImageEngine.setPromptSetting`. Spec source: `lib/picture-settings/`.
  **Choice rows** (`data-kind="choice"`) use `.iel-seg--plain` class for plain text look
  (no border/background, picked = bright text, others dim, dim · between options).
- `image-editor-providers.ts` — the capability → model options list + `resolveEnginePick`
  (stored pick is `providerId|modelId`; legacy provider-id-only picks still resolve). Lists EVERY keyed
  picture manifest (video manifests sharing a capability id filtered out by `videoControls`), proven first;
  untested ones carry `untested: true` (menu note "Not yet test-run on StoryTown"), are never `isDefault`, and
  `resolveEnginePick` never falls back to one — they run only when picked (picked = runs; auto = proven first).
  `EditorProviderOption.supportsMask` ('mask' tag) / `.expandsByFrame` ('frame-geometry' tag,
  t_af9cdb30: Bria Expand) are both set from the manifest's `supportedFeatures`, NEVER a
  provider-id string check — `picture-actions.ts`'s `expandPicture` branches on them.
  **Owner rule**: Nano Banana Pro (`gemini-3-pro-image`) is the default when no stored
  pick matches — preferred over `isDefault` flag.
- `ImageEditor.tsx` — host wrapper around the lightbox (recipes in/out via Bin lineage). Job 4: `initialMentions` = the prompt's @ picks at open (a wired Bible card / camera). `heldRefIds` (REFERENCE PICTURES 2026-11-13) = wired Bible cards: one with no picture still in the words holds the word-sending tools (describe/area/recreate/relight/change/expand) with `NoPictureHold`; other tools run.

## App header + File menu
- AppHeader: `useMuybridgeArrival()` (stores/muybridge-view-store) runs on every page — every arrival on Muybridge opens Preview + timeline. NO view switch in the header (owner 2026-11-13: the bottom-left icons are the one switch).
- AppHeader STAGE_NAV: Visualize = Story Bible · Coverage · Storyboard (Training Studio moved to Settings → Training, owner 2026-11-19); `ShotListPanel` @-suggestions skip project LoRAs.
- `SaveProblemIndicator.tsx` — top bar "Not saved" (BIG SAVE 2026-11-13): shown only while the film's last save to this computer
  failed (`useSaveProblem`, lib/project-data-store); title = the real cause; click opens the Bell. One line in AppHeader.
- `ErrorLogPanel.tsx` (+ `styles/error-log.css`) — the Bell panel + `ErrorLogTrigger` (the bell icon = `bellLook`: a mask of the same icon painted in `--st-ok/info/warn/err`; the red number only for unread errors). A multi-line / long detail (a GPU log) is a collapsed `<details>` "Details". A line with `opens` (L1: the AD spend alarm) has an "Open Settings → <tab>" button (`openSettingsOn`).
  Per project (F3): shows `bellFor(all, pid).mine`, then old unlabeled lines under "Earlier (other projects)"; a `resolved` line is struck through "· fixed now"; opening runs `recheckBell`. The icon counts only this project's unresolved lines.
- `TrainingClock.tsx` (owner 2026-11-19) — the top-bar TRAINING LINE right after the GPU clock (same quiet look, LEFT, never the fixed row), only while a training runs: `trainingLine()` (lib/training/training-time — the SAME words the AD reads). Its 30 s watcher calls `training-store refresh` (versions + the newest resume set leave the GPU, the "GPU stops soon" warning, ends said ONCE). Menu: progress, newest preview (`cloud-gpu-menu__preview`, contain), loss, Open the studio, Stop (askConfirm). Lock `train-safe-lock.test.ts`.
- `CloudGpuClock.tsx` (+ `cloud-gpu-clock.css`) — the top-bar GPU clock (LEFT with the page items, before FilmTopMenu — never the fixed row). QUIET at rest: "● GPU h:mm" on `.app-header-icon-btn` (no outline/fill); `clockDot` picks the dot (breathing blue/green = working, steady amber/red = look). Hover ~250 ms / click / right-click → the shared `ui/dropdown-menu` (`modal={false}` so hover-leave can close it): status rows (disabled items), Add 2 hours, Keep it, Cloud GPU settings…, Stop (askConfirm) last. "On your GPU" section (2026-11-14): `gpuLineRows` = Now · Waiting · Done (last 3) + Show all, read every 5 s while open from job-status/gpu-line `readGpuLine` (the SAME line the AD's cloudGpuStatus reads; no prices). The 20-min idle reminder is `appToast.info` (a notice, never the error log). Also the 30 s watcher + a 60 s re-render; every end goes through cloud-gpu `announceGpuEnd`. Lock `bell-signal-lock.test.tsx`. MENU DESIGN (item 14, 2026-11-15): three sections in order — `data-section` gpu (title + `gpuPill`, soft facts, "Billing since", pod id on hover only) · jobs (`gpuJobRows`: dot, text, right time, Now detail + Cancel link, Show all link) · actions (ui/button: Add 2 hours · Keep it · Settings · Stop the GPU red outline last). The aria label reads the gate's live `rental.detail`; a closed menu drops its read, opening asks the pod (item 19). Lock `gpu-clock-menu-lock.test.tsx`. GPU split (2026-11-20): mounted twice in AppHeader — `role="training"` is the training GPU's own clock + watcher (no "On your GPU" jobs section); both rented → "Shots GPU h:mm" · "Training GPU h:mm".
- `JobsIndicator.tsx` (+ `jobs-indicator.css`) — top bar "2 making · 1 waiting" (honest job progress): hidden when nothing runs; popover rows = what · engine · `phaseLine`; a row goes to its page (beginPageSwitch + router.push) and opens a shot card. Mounted by ONE line in AppHeader (another agent's fence). Also mounts `rehydrateShotJobs`.
- `shared/GenerationProgress.tsx` — THE card "being made" look: reads `useJobFor(targetId)`; no job = time only. The old `simulatedPercent` ramp is gone (lock).
- C13: `stageTabLabel(stageId, pathname)` — the Visualize tab reads the room you are in (Coverage / Story Bible / Storyboard).
- `ShotListPanel.tsx` = THE place shots are made: Write's side panel Shots tab (screenplay/NavigatorPanel.tsx, restored from
  Owner 2026-12-04: `ShotRowMark.attach` = a shot with no script lines in a screenplay scene → own words else dim "Not on the script" + "Attach to lines" link; the people line is always "In frame:" (hover = `peopleLineSource`); the "check this shot" tag wraps under the words (`.shot-tl-desc` flex-wrap).
  origin/main by owner correction, imp1). Coverage embeds the SAME component over the same shot rows as an add-on. Optional props
  `onlySceneId`, `rowMarks`, `selectedShotId`, `onShotHover` are Coverage-only and default off (snapshot `coverage-c13-move`).
  Its script read (scenes + auto shots) is `lib/materialize-scenes.ts` — the importer calls the same action.
  Embedded, the shot count sits on the Directing line (`DirectingStyleBar shotCount`, "Classical  24 shots"); Coverage
  (onlySceneId) has no header row at all; Write's header keeps only the Align buttons.
  `DIRECTING_PRESETS_UI`/`PRESET_VECTORS` (card t_8dd0f370) carry `'classical-comedy'`
  ("Classical (comedy timing)") alongside `'classical'` — keep both lists in the SAME
  order as `beat-extractor.ts`'s `STYLE_VECTORS`/`DIRECTING_STYLE_IDS`, the engine's SSoT.
- C15: a shot row says its camera in film words ("Medium · single"); clicking it opens `coverage/CameraCard.tsx` UNDER the row (the old
  scrolling type picker is gone). Sizes everywhere (row, card, ScreenplayEditor Create Shot) come from `lib/coverage/lining.ts` LINE_SIZES.
- `AppHeader.tsx` — the app header (File menu, navigation tabs, Save, AD, Settings). New / Load project call
  `lib/project-open.ts` (the same functions as the AD's createProject/openProject); only the header goes to /?mode=chat after New. Center zone: "No image engine" `goToStage(router, stageId)` = the tab click's page navigation, shared with the AD welcome doors (AD-W1).
  dash light (Job 36, `useHasImageEngine`) — plain text + amber triangle, opens Settings (Access) via the gear's
  `setShowSettings(true)`; hidden once a key / ComfyUI exists.
  File → Load Project shows disk/IDB projects with a search bar; hover a project for
  ~500ms opens a cascading submenu listing restore points (newest first) as plain text
  with relative times ("1 hour ago"); clicking calls `useProjectStore.getState().loadRestorePoint()`
  which saves current state first, then loads the old one. Toast on success ("Restored X from <date>")
  or error. State: `hoveredProject`, `restorePoints`, `showRestorePointSub`, timers for hover delay
  (500ms) and submenu close (300ms). Methods: `fetchRestorePoints` (toasts on error),
  `loadRestorePoint` (single store action, loud failures). CSS: `.app-header-restore-points-submenu`,
  `.app-header-restore-point-item`, `.app-header-restore-point-notice` (Muybridge disclaimer).
  **Muybridge segments NOT restored** — they live in `segment-store.ts` (localStorage per project),
  not in the Project record; the menu says "Restores script & storyboard; Muybridge edits not included."
  Last File-menu item "Report a bug…" (REPORTS-B2): its click calls `startScreenCapture()` FIRST, then opens
  `ReportBugDialog` with that promise — so the picture is the screen the user was on, not the dialog.
- `ReportBugDialog.tsx` — the menu door of "Report a bug" (ui/dialog + ui/button + ui/textarea; theme colours in
  `styles/report-bug.css`, dark + light). Calls `sendBugReport({text, screenshot, via:'menu'})` from `lib/reports/client`
  — the AD door (REPORTS-C) calls the SAME function. Pending picture → Send waits up to `SCREENSHOT_WAIT_MS` (60 s),
  then sends without it and says so. Failure = `toast.error(msg)` + the error under Send; the words stay.
  Test: `__tests__/report-bug-dialog.test.tsx`.

## Settings
- `KeyGate.tsx` — first-run key screen; `hasAnyKey()` (exported for unit tests, BRIDGE-S1d)
  = `heldKeyKinds(buildKeyBag(getProviderConfig())).length > 0` — never a hand field list
  (the old 8-field list ignored OpenRouter/ElevenLabs/LTX/ComfyUI etc). Slides/wording unchanged.
- `SettingsPanel.tsx` — the Settings WINDOW (Job 48, owner-approved mockup; own MAP in `settings/`).
  Usage tab: `usageError` (useUsageData) → one `stw-err` alert line + the same line in its empty lists (`usageEmpty`).
  Resizable (drag the corner, size remembered), dark grays + gold (`styles/settings-window.css`).
  Tabs in order: Access | Usage (`cost`) | Profile (`identity`) | Appearance | Assistant Director |
  Plan (empty placeholder, name TBD — never "Billing"). Access = overview line → ServerSection →
  LocalAdSection → Keys (`KeyLines`). Usage = `<ProjectBudgetSection />` cap line at the very top
  (**money lives ONLY in Settings → Usage**) → 4 small numbers + time span → Cloud storage / By
  provider / By project / Recent calls, all collapsed `Fold`s. Keys save via `saveGroupKey`.
- `settings/ProjectBudgetSection.tsx` — the one-line **Spending cap** at the TOP of Usage. SUBSCRIBES
  (`useProjectStore(s => s.project?.id)`, `useADBudgetStore(s => s.byProject[id])`) so a cap
  change / project switch re-renders; spend loads in a `useEffect` with a cancelled flag
  (`loadUsageEvents`+`sumProjectSpend` from `@/hooks/usage-events` — the ONE door, NOT
  `useUsageData`). A failed spend read shows "couldn't read Usage" + `bell(...)` (source
  `project-budget`), never "$0 spent"; an invalid cap shows a one-line error under the field.
  Writes via `useADBudgetStore.setCap` — the SAME setter the AD's `setProjectBudget` tool drives.
- `settings/ADSettingsTab.tsx` — the AD tab: overview line, then Folds: Name & personality, Show
  thinking (switch), Focus (switch), Listening, Speaking. **No budget here** — it lives in Usage.

## Retired (2026-10-24)
- `HeaderSubTabs.tsx` — deleted (zero importers). The pipeline folder keeps
  `GeneratePage.tsx` / `PhaseBar.tsx` / `ReviewPage.tsx`; a per-folder map lives at
  `pipeline/MAP.md` when you work there. The Open Thought host is covered by
  `open-thought/MAP.md`.

## Pipeline — Coverage C17 (t_7e2a38a0, fix 1 t_5def24fb)
- `StoryDevelopment.tsx` — the wizard's Story step; its Import Screenplay panel runs `useImportActions` → importScreenplayFile (the one door); the "✓ Screenplay Imported" review is a view of that result.
- `ReviewPage.tsx` — C17: ONE Storyboard (no "By shot / By moment" toggle, no moment view, no scene picker).
  Cards view ALWAYS renders `<VisualPromptBuilder>`, which shows each scene's shots straight from the shot list
  (no moment regrouping, no Coverage labels; the moment layout was deleted 2026-10-27, owner order).

## Sign-in page
- `WelcomePage.tsx` — sign-in page (Turnstile robot check on the email form when `turnstileSiteKey()` in lib/auth.tsx is set). `StoryiEntranceArt.tsx` — the living Storyi art (Chrome/Edge/Firefox: VP9
  `.webm`; Safari + every iPhone/iPad browser: premultiplied HEVC `*-hevc.mov`; reduced motion: still).
- `SafariSoftStop.tsx` — "use Chrome" note, desktop Safari only: takes the sign-in buttons' place, in the page's own
  classes (`.welcome-google-btn` = Continue anyway, `.welcome-email-toggle` = Download Chrome; owner: match the page,
  no separate card). Continue anyway → sign-in buttons, remembered in localStorage. `useSafariSoftStop()`.

- `ProGiftNotice.tsx` (GIVE PRO) — the one-time "Storytown gave you Pro…" AlertDialog (auth `giftNoticeDue`); OK →
  rpc `mark_pro_gift_seen` (fail = toast.error, shows again next time). Mounted once in `app/Providers.tsx`.

- `AppHeader.tsx`: import → Write and `goToStage` use `goToPage`; restore points load inside `runWithLoader` (horse after 150 ms); the File menu's list waits show `LoadingLine`. `ScreenplayEditor.tsx` → Bible and `TrainingClock.tsx` "Open the studio" use `goToPage`. `JobsIndicator.tsx` too. `SettingsPanel.tsx`: the Pro badge waits (`LoadingLine`) until `planKnown`.

- ai-switch-offer (2026-11-29): `ScreenplayEditor` vision-check enrich (was console-only) — an AI that can't answer shows the shared pop-up via `lib/llm/brain-offer.ts` `offerFromBody` / `offerFromError` ([Use X] = setSelectedBrain + the same action again), a good answer's `switched` line via `saySwitched`. Inventory: `docs/ai/credit-switch-doors.md`.
## Traps
- A child's mount effect runs BEFORE its parent's: `ScreenplayEditor`'s "no project" check must read `useProjectStore.getState()` live — the
  `develop/page.tsx` wrapper seeds 'Untitled' after it on a first launch (personal-first-launch, 2026-11-21).
- Drop-downs here are `StSelect` (`@/components/ui/select`, native-like props) — never a native `<select>`, and never a menu look (bg / corners / font) at the call site: the look is st-design.css "ONE MENU LOOK" (lock `one-menu-look-lock.test.ts`).
- A menu row's colour comes from `.st-ctx-item` (!important), which hid the `destructive` variant (live 2026-11-14: "Stop the GPU" white). Red rows = `.st-ctx-item--danger`, set by the variant in ui/dropdown-menu + ui/context-menu — never a text colour at the call site.
- `image-editor-providers.getEditorProviderOptions`: a manifest with `videoControls` is NOT dropped when it has per-image models (Higgsfield Soul 2, S3-1) — only those models are listed; a video-only manifest sharing a picture capability id (MiniMax Relight) still is. Every model also passes `makesPictures` (menu-models-builder, = the menus' `modelJobs`): a model whose jobs are all video never lists (Wan2.1 / Wan 2.2 Animate Replace under Generate, 2026-12-11). `pictureEngineIds` (observability/model-page-jobs) copies the same filter.
- `ScreenplayEditor.handleImportFile` (Write tab Import) = `importScreenplayFile(file, {mode:'replace'})`; never parse a
  script here (it once did: no scenes, no shots, no title). The editor follows the store via its sync effect.
- ShotListPanel's `useMentionSuggestions` is NOT an autocomplete (its result is discarded); the Storyboard's working @ list was
  VpbShotCard's — now `BibleMentions.useMentionMenu`. A new prompt box uses `useBibleMentionBox`, never a copy.
- Report a bug: never start `captureScreen()` inside the dialog (it would photograph the dialog) — the MENU CLICK
  starts it. A late picture after Remove / attach / the 60 s give-up is dropped by a token, never shown.
- Settings Profile "Send error reports automatically" uses the Plan tab's `.stw-line` + `.stw-tg` switch; bound to
  `useEditorPrefsStore.sendErrorReports` (saves at once, not via the window's Save button).
- Image tool top bar must stay ONE row (Job 47): never re-add `flex-wrap: wrap` to `.iel-top`; when it gets
  crowded, add the new button as `.iel-collapse-btn` (icon + `.iel-lbl` + aria-label) so it collapses instead.
- Never swap or re-layout the Storyboard to show Coverage: it reads the shot list only (`storyboard-one-board.test.ts`).
- No image engine must NEVER hide the Storyboard (Job 36): no early return on `!vpb.activeProvider`. Generate buttons
  stay enabled; the handler toasts `NO_IMAGE_ENGINE_MESSAGE` (lib/image-engine.ts) — never a silent `return`, and a
  Regenerate must check BEFORE wiping the old picture. No `.env.local` / env-var names in user text (BYOK = Settings → Access).
  Pinned by `__tests__/storyboard-no-engine.test.tsx`.
- A keydown effect that reads new state must list it in its deps (Esc full-screen bug).
- Image stage zoom: transform `.iel-zoomlayer`, NEVER the `<img>` alone — in Layers/Crop/Mask the img is hidden or
  overlaid, so an img-only transform looked like "zoom does nothing" (Job 35). Tool pointer math must read
  `getBoundingClientRect` and scale screen px → canvas px (`getCanvasPos`), never assume 1:1.
- `SettingsPanel.tsx` `activeKeyCount` (BRIDGE-S1d, t_e9a464a6): derived from the Bridge
  (`computeActiveKeyCount(cfg)` = `heldKeyKinds(buildKeyBag(cfg)).filter(k => !k.local).length`,
  exported for unit tests) — never a hand-built field list again (the old 19-field array silently
  omitted `openrouterKey`/`higgsfieldKey`). `ENV_TO_FIELD` is KEPT (not merged into key-access) because
  it is also the save-path lookup for `resolveGroupConfigField`/`resolveConfigKey`, not just the count.
- `SettingsPanel.tsx` save-a-pasted-key path (t_11469acb): `ENV_TO_FIELD[group.envVar]` must map a
  provider's envVar to a real `UserProviderConfig` field, else the paste was dropped SILENTLY. The
  handler now uses `resolveGroupConfigField` (map first, then the manifest's `auth.clientField` if
  it is a real config field) and, only when BOTH fail, fires `appToast.error` + `console.error`
  naming the provider — never a bare `return`. Keys are `trim()`ed here. Every live keyed manifest
  is covered by `src/__tests__/provider-keys-never-silently-dropped.test.ts`.
- `'use client'` files import bridge helpers from `@/lib/studio-bridge/registry`,
  never the `@/lib/studio-bridge` index.
- Text picture-setting field: an EMPTY input must unset the key (fall back to the
  maker's default), not send "" — `setPromptSetting` deletes `undefined` keys.
- Versions strip: NO "Original"/"Earlier" tag (owner 2026-11-01). The version in use = gold `Selected`; others = the
  tool that made it, or blank. The strip MERGES and never removes, so a host that swaps `imageUrl` between DIFFERENT
  subjects (prev/next shot) must give the editor a `key` per subject, or the pictures pile up (Job 31 leak).
- The recipe must record what was SENT (choice else maker's default), keyed by the
  field's LABEL, and the TRUE output size — never present the asked target as fact.

## Visual Prompt Builder (VPB)
- `VisualPromptBuilder.tsx` — the storyboard host: scene groups, shot cards, tool bodies,
  overlays. **Sub-shot picture** (`handleGenerateSubShotImage`, BRIDGE-S5d): the picker decides local vs cloud;
  cloud → `/api/studio-bridge`, both roads send `providerKeys: getProviderConfig()` — never a hand key list.
  **Scene clear** (`clearSceneWithAsk`): asks with scene number + slug line
  (e.g. "Clear 4 pictures in Scene 3 — INT. KITCHEN?"), waits one tick after clearing
  for React to commit, then re-reads via `vpb.readShotImageUrl` for a TRUE after-check.
  If `cleared === 0` after yes, toasts error "Clear did not take — the pictures are still there."
  and returns `{ ok:false }`. No pictures → info toast "Scene has no pictures to clear".
  User said no → silent `{ ok:false }`. Registered via `vpb-scene-clear-door.ts` for the AD.
- **Storyboard picture editor** (Job 31): the `<ImageEditLightbox>` at the bottom of `VisualPromptBuilder.tsx` is
  `key`ed by the shot's row id and gets `priorVersions`/`versionTags` from `vpb/shot-lightbox-versions.ts`
  (`shotLightboxVersions` = the card picker's list: `imageHistory` + live `image`; tags from `imageVersionMeta`
  matched by URL). A strip pick (`recipe.isSelection`) = set the shot's current take (`setShotCurrentTake`), never a
  new take; an edit keeps the old picture in `imageHistory` and saves `Take X (<tool>)`.
- ShotListPanel reads `project.scenes` + `project.shotRows` only (never the whole `project`): any project write used to redraw it (speed card t_9e393d67). No per-render `console.log` (pinned by `no-idle-render-storm.test.ts`).
- ShotListPanel row (owner 2026-12-03) = description (`shotLineWords`, lib/shot-read; a hand-written `action` wins; `isCoverageTitle`, coverage/reconnect, spots the old "<Size> on <names>") · `cameraLine` (coverage/camera-card) · `shotPeopleLine` (lib/shot-bible-context, from `shotCast`: never a second who-is-in-frame rule) · `ShotAgreementLine oneLine`. Names through `rowName` / `rowWords`, display only. TRAP: Coverage saves its own rows as `source: 'user'`, so `source` alone never means hand-edited. Lock `shot-row-shotlist.test.tsx`.
- Storyi HEVC clips must be PREMULTIPLIED (`ffmpeg -vf premultiply=inplace=1`): Safari reads HEVC alpha as
  premultiplied, straight alpha shows her and the film edges too bright.
