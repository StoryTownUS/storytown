# src/lib — Utility Libraries

> Studio deleted 2026-11-08 (owner OK); in git history. (`/studio`, `(studio)/`, `components/studio/`, the Studio-only `lib/finish/*` + playback/live-bridge hooks.)

## Files
- IMPORTED CLIPS ARE SHOTS (owner 2026-12-15): `segments.ts` `cardsMissingForClips(clips, segs, {…, ownOnly?})` = THE card heal — a made video (`seg-asset-`) AND the director's own footage (`isOwnFootageClip`: a video clip whose asset is not `seg-asset-` / `version-` / `send-` — XML import, dropped file, Bin video) gets its shot, by clip id, idempotent; own footage's shot is named from the clip (`importedName`, else the dropped file's `Imported: <name>`) in `shotLetter` ("name (2)" for a second cut of one file). `media-store.getMedia('local:<id>')` reads the director's linked drive file (`local-footage.readLocalForSend`; unreadable → a LOUD `localUnreadableWords` reason); `media-url-cache.resolveMediaUrl(s)` → `urlForLocal` (never negative-cached). Lock `imported-clips-are-shots-lock`.
- `project-data-store.ts` — BIG SAVE (2026-11-13): a film's growing data (`st:ltx-project:`, `st:ltx-history:`, `st:segments:`,
  `st:segments-saved-at:` + id) in IndexedDB `storytown-project-data`/`kv` (not user-scoped, like the old keys). Sync face:
  `getProjectData` (memory, else old localStorage copy) / `setProjectData` (memory now, ONE debounced IndexedDB write,
  a function value is stringified once per flush) / `flushProjectData`. `openProjectData(id)` = load + one-time verified
  move off localStorage (newer saved-at wins); false = unreadable → don't open the editor. Failures: Bell + `useSaveProblem`.
- `dev-local-project.ts` — `DEV_LOCAL_ID_PREFIX` / `isDevLocalProject(id)`: a dev throwaway project (the canvas speed test film)
  is never cloud-synced — `supabase-repository` skips the row/flush/restore point AND every cloud read (open, restore-point list/load), `media-store.cloudUpload` skips its media.
- `dev-speed-test.ts` — DEV ONLY pure builder of the speed test film (`buildSpeedTestFilm`, `SPEED_TEST_SIZES` 78 / 1000):
  scenes + segments + saved LTX cut (clips, takes) + canvas wiring, a few media keys reused. Written by `/dev/speed-test`.
- `media-shape.ts` (MEDIA SHAPE IS DATA, owner 2026-11-13) — every picture/video's real W×H by MediaKey on the project
- `aspect-options.ts` — THE shape list `ASPECTS` (Auto, 16:9, 9:16, 1:1, 4:3, 3:4, 4:5, 2.39:1; shapes-menu 2026-11-25), `SHOT_ASPECTS` (no Auto),
  `aspectLabel(v)` ("Custom (x:y)" for a saved shape not on it), `aspectsWith(v)` (the list + that Custom row). Read by the Film menu,
  RenderSettings, the shot card, the image editor, the AD's setFrameShape (FRAME_SHAPES) and Safe lines' SAFE_ALSO_FOR.
- `take-fit.ts` (TAKE SHAPE FIT 2026-12-10) — `fitLandedTake` (the landing: fitted take + "<take> · maker original W × H" kept in the Bin, or the maker's file + a loud "couldn't fit" note), `fitTakeToSource` (ffmpeg.wasm crop→scale→H.264), `takeFitArgs` (pure), `landChangeTake` (reads the made size itself — an untyped CDN file is typed video/mp4 — then fitLandedTake; THE call every Change it door makes).
- `shape-fit.ts` (shapes-menu, owner GO 2026-11-25) — THE EXACT SHAPE REACHES THE PICTURE. `fitShape(model, target)` /
  `fitShapeFrom(list, target)` → `{request, target, trim}` (the model's own shape untouched; else its nearest by ratio, then trimmed)
  or `{error}` when the trim would keep < `MIN_KEEP` (2/3) — refused before money. `pickRequestShape` = the request shape (throws the
  refusal). `trimBox` (pure, ±1 px, centred, only cuts) / `fitPictureToSize(url, w, h)` (trim + draw at EXACTLY w×h, JPEG data: — guide-frame looks at the clip's pixels) / `trimToShape(blob)` / `trimUrlToShape(url, made, target)` (canvas → data: URL
  + the "made at 21:9 (…), trimmed to 2.39:1 (…)" note). Shapes = Studio Bridge `pixelOffers` (read only; a model declaring none is sent
  the shape as-is). Callers: picture-cell `engineShape`/`shapeOnEngine`, image-make `makePicture`, picture-actions `recreatePicture`,
  use-vpb-generation (shot + orbit takes; `imageVersionMeta.shapeNote`). Videos never. Lock `shapes-menu-lock.test.ts`.
  (`project.mediaShapes`, store action `setMediaShapes`, one write for many). `media-store.putMedia` awaits
  `rememberMediaShape` BEFORE returning (shape on the record before any card draws it; a failed read = console warning,
  the card measures + `saveMediaShape`s later). `shapeOfKey` / `useShapeOfKey` read it; `backfillMediaShapes(keys)` (the
  canvas, 3 s after open, serial, once per key per session) reads older media from the vault once. `thumb:` keys never
  recorded. Lock: `light-size-lock.test.tsx` (D).
- `media-url-cache.ts` `resolveThumbUrl` — one in-flight job per ref (many cards asking for one still = one decode).
- `media-url-cache.ts` `resolveFrameThumbUrl(ref, atSec)` (open-speed 2026-11-13) — the timeline's trimmed-in still: ≤320px,
  durable local `thumb:{ref}@{t}` (0.1 s steps; ≤ 0.1 s = the poster), one job per key; video thumb decodes ≤ 2 at once.
- `posthog.tsx` `startRecorderWhenIdle` (open-speed 2026-11-13) — session recording is OFF at init and starts after the app
  is interactive (load → 2 s with no long task → idle callback; 30 s cap); `RECORDER_BLOCK` (canvas + timeline) is never
  snapshotted. Errors / pageviews / autocapture unchanged. Lock: `open-speed-lock.test.tsx` (D).
- `job-status/` — HONEST JOB PROGRESS (2026-11-13): the pure words + estimates, shot reporting helpers, the GPU watcher. See its MAP.md.
- `film-check-run.ts` (AD-F1) — THE Film Check run, two doors (`useFilmSpellCheck` button + AD runFilmCheck/readFilmCheck): `runFilmCheck(projectKey, text, {force})` → POST /api/film-spell-check (BYOK key bag) → `{findings, truncated}` or throws the real error / `FilmCheckBusyError`; saves `storytown-filmcheck-<key>` {findings, checkedText, at, left, truncated}; `subscribeFilmCheck` tells mounted hooks; `filmCheckProjectKey(projectId, conceptId)` = the shared key.
- `bible-actions.ts` — THE Story Bible's actions (its buttons, Characters & Places, the AD, imports). One Story Bible
  G3 KR3-10: `parkVoiceOnlyMarks({ onLoad })` skips `parkUndone(projectId)`; the Bell/toast Undo calls `rememberParkUndo` first; `setOnScreen(id, false)` (the director's own Voice only) forgets it.
- `character-kind.ts` — name predicates (`isUnseenVoice`, `isEnsembleName`) + KLOTHO-A THE off-screen rule: `offScreenKinds(entities, scenes)` / `offScreenKind(e, scenes)` → 'voice' | 'photo' | 'mentioned' | null (KLOTHO-A2: photo keeps the face; no 'present' tech line, or a V.O. / narrator name; the card's `onScreen` hand switch wins), `voiceOnlyIds` / `isVoiceOnly` = off screen of ANY kind (never a body), `OFF_SCREEN_WORDS`, `screenLineCounts(scenes)` (on-screen lines per person — cast tiers read it), `voiceOnlyWords(name, kind)` (the one refusal). Every door asks it: Bible card, cast tiers, `sceneCharactersOf`, `placeCharacter`, `shotCast`, the AD. `bible-actions` `setOnScreen(id, on)` (read back) + `parkVoiceOnlyMarks()` (old floor-plan marks → `SceneCoverage.voiceMarks`, kept; ONE Bell line + Undo; runs on project load (project-store), Coverage open and after the switch).
  (owner 2026-11-10): `entryWords(e)` = an entry's words as BOTH views show them (character look = `currentProfile().text`,
  the paragraph the picture maker sends; wardrobe; inner life = `psychologicalProfile`; place/prop look = `description`);
  `writeEntry(id, words, 'replace'|'append')` writes them and reads back (throws on a miss); `createEntry(type, name,
  words, extra)` = THE create door; `setEntryFacts` (age/gender/homeLocationId); plus the older add*/update*/remove*,
  `setCastTier`. `readBibleEntry(idOrName)` (H-RUN-108) = the entry read back IN FULL ("Sal (character) now reads:
  look "…"; wardrobe "…"; …") — every Story Bible write tool's read-back and `bibleStatus entry=` say it. **Script import (being rebuilt in parallel): any entry it creates must go through `createEntry`.**
- `one-bible-migrate.ts` — once per project (`_oneBibleAt`, wired in project-store's three load paths): the old Writer's
  Room "Physical" text (kept in a character's `description`) joins `profile.text` when that paragraph is set but lacks it
  (source → 'user'); a featured extra still carrying the group's stand-in text gets a clean description (H-RUN-66). Pure.
- `ensure-story-concept.ts` — `storyBibleConcept(active, projectName)`: the Story Bible page always opens (a stand-in, never saved).
- `i18n.tsx` — locale provider and English/Spanish dictionaries; marketing app-entry keys `land.nav.join` and `land.cta.btn` both read `Open Story Town` in every locale.
- `background-cast.ts` (Coverage C10, PURE) — Story Bible background groups: `castKindOf` (missing = principal; old `isGroup`
  = background), `backgroundGroups`, `seatId`/`seatLabel`/`makeSeats` (stable "violins-r2-s3"), `createBackgroundGroup`, `addSeats`
  (known ids kept as they are), `promoteFromGroup` (principal + `groupLink`, seat keeps a `featuredId`), `demoteToGroup` (unlink only).
  C12 casting step: seat `card?: {look?, pictureKey?}`; `groupSections`/`sectionOfSeat` (section id = seat id minus "-s<n>"),
  `seatCardLook`, `breakApartSection` (ONE section, keeps existing cards), `setSeatLook`, `setSeatPicture` (MediaKey only, refuses
  blob:/data:/http). Promote from a card copies its look → `physicalDescription` and picture → `media.imageRef`; demote keeps them.
- `sonner-logger.ts` — Wraps sonner toast.error/warning to auto-log to ErrorLogStore (the Bell)
- `capability-map.ts` — pure logic for "which models can do this job, for this user's
  `takesNegativeAndSeed(manifestId)` = the engines whose Avoid / Seed rows are on (comfyui, fal-marey) — panel + AD read it; `promptStrengthFor` has Marey 0–20 / 10.
  `chosenModel`: a pinned `comfyui|…` pick NOT on this job's list returns undefined (never the best available — GPU TEST H6:
  an i2v-only GPU pick on a t2v shot read "MiniMax H3 Max"); a legacy bare pick ('fal-ltx') keeps the fallback.
  keys, at this length" (`modelsForJob`, `rankModels`, `jobsFor`, `fitLength`,
  `extraSupportFor`, `promptStrengthFor`). Does NOT route — the Studio Bridge does.
  `chosenModel(ranked, modelPick)` (AD-6, 2026-10-23) is THE default-pick rule — pinned `modelPick`
  wins (by `manifestId|modelId`, `gpu:` prefix stripped), else the first `unlocked` row `rankModels`
  ranked to the top. Both the card's `useSegmentPlan.chosen` AND the AD's `shotModelName`
  (`components/vpb/ltx/muybridge-handle.ts`) call it, so the card foot and the AD never disagree.
  `plainModelName` / `gpuModelName` / `isGpuModel` / `LTX_GPU_BASE` (the model-name spelling, incl.
  `· your GPU`) live here too — ONE formatter the card face, the model menu and the AD all speak.
  `modelsForJob` returns `{model, spec}` wrappers — read `x.model.manifestId`, never `x.manifestId`.
  Job vocabulary includes `keyframes` (3+ pictures pinned to moments) → `JOB_LABEL` "Keyframes"
  (the film word); `TOOL_NAME['keyframes'] = 'Keyframes to Video'` is the card-foot/Properties-head
  wording (`TOOL_NAME[job] ?? JOB_LABEL[job]`), owner-set 2026-10-22 (KF-3b).
  Also `mediumOf` / `makesMedium` / `cantMakeReason` / `cantMakeReasonAt` — WHY a model the
  map knows cannot take a shot (Card KF-5). Read from its own declared `jobs[].inputs`,
  `output` and length shapes; never a model-name check. One-job models say what that one
  job is ("sharpens a clip"); the rest say what the shot needs that they don't take
  ("no sound input", "needs a picture", "can't end on a last picture", "up to 10 s").
  Pick lookup (one-menu-list): `barePick` strips the card's `gpu:<machine>|`; `findPickModel(list, pick)` = exact id or old alias, never a nearest name; `wired: false` rows (maker offers, no wire) rank last and are never `chosenModel`'s default.
- `menu-models.ts` — THE menu list `MENU_MODELS` (= `CAPABILITY_MAP`). BRIDGE GRID 4b: `MENU_MODELS = menuModelsFromGrid(GRID)` — the grid (`studio-bridge/grid.ts`) is now the one list; this file is a window onto it, kept in the grid's `sourceIndex` order. `findMenuModel(pick)` = `findPickModel` over it (run stop, job picker, AD); `NOT_WIRED_NOTE` rows kept greyed. Re-exports `CAPABILITY_TO_JOB`/`keyNameForField`/`isPictureOrVideoJob`/`buildMenuModels`/`NOT_WIRED_NOTE`/`MANIFEST_SOURCE_NOTE` from `menu-models-builder.ts` (import path unchanged for callers). Tests: `__tests__/one-menu-list*.test.ts`, `__tests__/grid-*.test.ts`.
- `menu-models-builder.ts` — the manifest+research merge logic (`buildMenuModels` and its helpers), split out of `menu-models.ts` in BRIDGE GRID 4b so `grid.ts` can import `buildMenuModels` with NO import cycle back through `menu-models.ts` (which imports `GRID` from `grid.ts`). Has zero dependency on `grid.ts` or `menu-models.ts`. `makesPictures(p, m)` (2026-12-11) = `modelJobs` has a picture job — the picture editor's video-model filter.
- `engine-names.ts` (owner GO 2026-11-14) — THE engine name resolver every door calls: `resolveEngine(rows, want, view)` (id/alias via `pickNames` → door id → full name → any spelling ± door → door alone), `engineLabel` (the one name: card `plainModelName`, cloud "<name> · <door>"), `closestEngines` (refusal: ≤ 8 "- name — id" + "N more"), `OLD_ENGINE_NAMES`. Callers: video-cell `matchVideoRows`, AD `engineRowFor`. AD-FIX H1: an `a|b` that is no id → door `a`'s one engine (or the one `b` names; a door not in the list → none, SHIP R-1); last step = `looseWords` (every said word in the name/door, 3 = 3.0, v4 = 4: "kling 3 pro", "MiniMax Turbo") AND the last word said ends the name (the tier word: "Kling 4.0" never lands on Kling 4.0 Flash); several → the caller asks. Doc `docs/ad/engine-names.md`; locks `engine-names-lock.test.ts`, `ad-fix-h1.test.ts`.
  GUARD Q2 (KC12-5): `engineFromIdWords(rows, want, view)` — a made-up id ("fal-minimax-h3-max-reference|…") → the ONE engine its words name (each `|` half, "fal-" dropped); noToolWords + segments `pickModelName` (ad-plain-names) say that name, never "that engine".
- `capability-map.data.ts` — GENERATED data (`CAPABILITY_MAP`) from
  `scripts/build-capability-map.mjs` + `~/StoryTown/research/capability-map/*.json`.
  Do not hand-edit numbers; fix the research file and regenerate.
- `studio-bridge/` — the capability-based provider-routing spine (own MAP.md).
- `sign-in-check.ts` (rec-never-silent, 2026-12-01) — SERVER. `checkSignIn(token, sb?)` → `{user}` / `{no}` (Supabase said no) /
  `{unreachable}` (returned or thrown connection error, after one `withCloudRetry`); `cloudUnreachableResponse(detail)` = 503
  `{error, detail, offline:true}`; `unverifiedEmailClaim(token)` (error WORDING only). Used by ad-record, owner.ts,
  authorship log/witness/claim-sign, directing-signals (+query).
- `cloud-retry.ts` (2026-12-01, silent-recording-loss contract) — `isCloudConnectionError(e)` ("couldn't reach Supabase" vs "Supabase said no") + `withCloudRetry(label, run)` (one more try, then rethrow) + record health (`noteCloudRecordFailure/Ok`, `cloudRecordHealth()` on globalThis) that /api/ad-record?status=1 hands the browser for the Bell. Every server record path (AD record, usage, owner check) classifies with it: can't-check is never answered as no.
  SELF-HEAL (cost-never-silent, H5): Node's fetch sends every call through ONE shared pool (undici global dispatcher, `Symbol.for('undici.globalDispatcher.2')`), so a new `createClient` rode the same destroyed HTTP/2 session. `cloudFetch(attempt)` (≥1 = a one-off fresh pool → createClient `global.fetch`), `resetCloudConnection` (replaces the shared pool, after `RESET_AFTER`=3 failures in a row, ≤ 1 per 10 s), `cloudReachable()` {ok, since, lastError}. Test `cloud-self-heal.test.ts`.
- `usage-recorder.ts` — THE `usage_events` insert (server). Row has its own `id` + `created_at` (a re-send can't bill twice: PK `23505` = saved). `withCloudRetry` → fail = `noteCloudRecordFailure('usage')` + server outbox (globalThis, 500 newest, backoff 5 s→5 min, lives only with the process); `waitingUsageRows(userId)` / `waitingUsageCountFor(req)` (→ `x-usage-waiting` header in respondWithUsage). Full map: `docs/usage-recording.md`.
- `usage-outbox.ts` (browser) — pulls the server's waiting rows (`GET /api/usage/record`) into localStorage `storytown-usage-outbox`, inserts them on the browser's own connection (pattern copied from ad-record-host). Pulled by useUsageData + fetchAI (`x-usage-waiting`). LTX-RUN-FIX-2: a "JWT expired" insert → `supabase.auth.refreshSession()` once, then re-sent; saved ids → `DELETE /api/usage/record` (server `confirmSavedUsage` drops them, health fine); an emptied outbox sets `usageOutboxClearedAt` (bell-recheck clears "Not being saved: the cost records").
- `app-events/` — what the app does, recorded for the AD record's people (own MAP.md). `api-auth-fetch.ts` adds its `x-app-event` header.
- `cloud-gpu/` — rented cloud GPU (RunPod first, provider-neutral list `CLOUD_GPU_PROVIDERS`); stage 1 = the key + read-only key check (own MAP.md).
- `admin-accounts.ts` — `ADMIN_EMAILS` + `isAdminEmail()`: the ONE list of admin accounts (owner + named admins) that see /observability and the Lab. The emails come from env `NEXT_PUBLIC_ADMIN_EMAILS` (+ `XRAY_VIEWER_EMAILS` for X-Ray-only viewers), comma-separated — never written in code. Unset = nobody is admin (everyone gets the 404).
- `assistant-director/` — the in-app Assistant Director (own MAP.md): the tool registry, the work
  loop, and the Muybridge/script/Bible/media tools.
- `shot-choices.ts` — ONE list of a shot's choices (sound, Prompt rewrite, Prompt strength, sizes) read by BOTH the shot panel
  and the AD (`setShotSettings`/`setShotFormat`). `MAKER_RES_NAMES` + `resolutionLabel`/`resolutionFromWord(manifestId, r, modelId?)` speak the maker's
  size names (every MiniMax 768P floor: fal h3 / h3-max / h3-max-recast, openrouter `minimax/hailuo-3-max`; our 720p tier = their 768P). Test: `__tests__/shot-choices.test.ts`.
- `picture-settings/` — THE shared per-model picture-settings shape (own MAP.md): one spec file per model
  (`fal-flux-kontext.ts` first), `PICTURE_SPECS` + `pictureSpec`/`pictureValuesToSend`/`pictureApiFields`/
  `pictureRefusal` in `index.ts`. Every setting that changes what a model is fed is visible, AD-settable and
  always SENT explicitly (no hidden maker default); info fields are never sent. To add a model: new spec file
  + one import line in `index.ts`. Test: `__tests__/picture-settings-shape.test.ts`.
- `picture-prompt-settings.ts` — thin ADAPTER over `picture-settings/` kept for the old two-field view
  (`PICTURE_PROMPT_SPECS`, `picturePromptToSend`, `picturePromptRefusal`); reads the same store values
  (keys 1:1). Card B (2026-10-22) swapped `ImageEditLightbox` to `picture-settings/` directly —
  only its legacy test still imports this. Test: `__tests__/picture-prompt-settings.test.ts`.
- `image-recipe.ts` — the ImageRecipe ("how this image was made") carried by every image the
  `ltxEditorMaker(sent)` / `LTX_EDITOR_UNREPORTED` = the LTX editor Regenerate's maker words (its backend reports no model — never an invented name).
  editor creates: PNG tEXt embed/read, thumbnails, `recipeLine`. Records the TRUE output size
  (`size`, e.g. "832×1248") via `readImageSize` + `recipeSizeText`; the asked target only
  appears as "(asked)" when the real pixels couldn't be read. Never contains keys. `recipeLine` special-cases
  tool "Compose" (+ `options.layerCount`) → `Compose · N layers · W×H`. `sanitizeRecipe` strips TOP-LEVEL key-ish
  names only — `options.composeDocKey` survives (nested).
- `shot-picture-edit.ts` (t_22804eba, Part A; t_538f16f5, Part D) — fix ONE part of a storyboard shot picture (AD rule 2026-10-30): `editShotPictureArea({shotId,fix,box?,after?})` → box→mask at exact pixels→Inpaint→`makePicture`→download→`saveShotPictureTake`→recheck; `saveShotPictureTake(shotId,blob,how)` appends a versioned take (`MediaKey.shotImageVersion`, old kept); `maskRect(box,w,h)` pure helper; `drawResultInBox(ctx,result,rect,w,h)` draws full-size result clipped to box. Throws plain sentences on missing fix/picture/box. `after` param (t_0d4c8869): describe what the area should SHOW afterwards (end-state prompt); fill model gets `after` when given, else `fix` — never name the thing being removed, fill models draw what they're told. Returns `{pictureKey,box,continuity,fixDone,fixNote}`; `fixDone` from `checkPictureFix(shotId,fix,beforeRef)` (original imageRef kept before the edit) tells if the change took and nothing else changed. **t_8897179e**: not found → throws `I don't see <fix> in the shot — where should I look? I see: <seen>` before any spend; found elsewhere → uses the eye's box and puts its note in `fixNote`. **Part D (t_538f16f5)**: `featherRect(rect,w,h)` helper creates soft-edge mask (blur ≈ 2% of shorter side, min 12 px); ALWAYS composite (no `rw===w && rh===h` shortcut) — draw original full size, scale result to w×h, draw through feathered mask with `destination-in`; box padded 4% each side (clamped 0–1). Test: `__tests__/shot-picture-edit.test.ts`. **t_56b39484 (2026-11-01)**: `setShotCurrentTake` now matches take letters from edited labels (`/^(?:take\s*)?([a-z])$/i` input, `/^take\s+([a-z])\b/i` label) — "C" or "Take C" matches "Take C (edited)"; `findTakeRefByUrl(versions,url,lookup)` pure helper finds ref by URL identity (not array position), used by `VpbShotCard` version picker. **Part F (t_489e743b)**: `chooseFixEngine()` → default = the Image tool's "Change" engine `pickedImageEngine('instruct-edit')` (Nano Banana Pro default), sent the ORIGINAL picture + `fixInstruction(fix,after)` ("Remove X; show Y there; keep everything else in the picture identical."), no mask; mask/fill path (`inpaint`, end-state words only) ONLY when the user STORED a mask model for Inpaint (`useImageEngine.byCapability.inpaint`), or no edit engine exists (note says so). Paste-back stays box-only either way. Result `engine:{path,providerId,modelId,modelName,modelAnswered,note}` — AD tool appends `note`. `saveShotPictureTake(...,recipe?)` saves `provider`(answered), `prompt`(exact sent), `modelAsked/Answered/Warning` (via `takeModelFromResponse`), `box`, `editPath` on `imageVersionMeta`.
- `shot-ingredients.ts` (Job 15) — a shot's switchable ingredients by id (`cast:<entityId>`, `background`, `set`, `lens`, `lights`, `script`), saved as `ShotRow.ingredientsOff`. `setShotIngredient` = the one action (card + AD). `partsWithoutOff`/`factsWithoutOff` feed the Composer facts (shot-description/write `currentShotFacts`); `setLineFor` gates the render's KEEP_SET_LINE; `isIngredientOn` gates shotSentRefs + use-vpb-generation cast. A switch changes the facts hash → paragraph stale → picture stops loudly (c8). TRAP: use-vpb-generation builds its own castIds/inFrameNames — a new ingredient must be read there too.
- `shot-package.ts` (Step 4, 2026-11-16) — PURE. `buildShotPackage(row, project, lines)`: the shot's tech-line words, the PRESENT people with their Bible card (photo / mentioned / memory / voice never cast; a camera narrows), the location (+ 3D set), props (a photo-only person = the photo prop; `showIds` = their ids), the shot card; every field has `from`. `packageStop` = one plain message (+ fix) or null; `packageSheet` = what the Prompt Composer reads. Gate: shot-description/write `composeForPicture`. Lock: `__tests__/script-coherence/shot-package.test.ts`, shelf R10. Step 4b: `present` = `shotCast().inFrame` (ONE source with the card chips + the faces sent) + present people with no card (for the stop).
- `shot-video-plan.ts` (S25, 2026-11-16, option A) — PURE. `videoPlanOf(pkg, ctx)` / `videoPlanForRow(row, project, lines, ctx)`: for a shot's package + the picked model + `startFrom` ('first-frame' | 'ingredients') → `uses` / `skips` (plain labels, each skip a `why`) + `job` + `stop` (no picture in First frame mode → "Make the picture for Shot 1A", no call) + `signature`. Capability from the grid only: mode + first frame + sound = `shot-mode.specTakes` over MENU_MODELS; reference pictures (how many, which door) = `videoReferencePlan`. `videoRequestOfPlan(plan)` = what is sent, read ONLY from uses. `acceptPlan(plan, accepted, ask)` = THE skip-ask (every approval mode, once per signature). `planLine` = the AD's / receipt's words. `packageItemIds` = shelf R12. KLOTHO-A2: a photo prop with no picture of its own sends each `showIds` person's card picture as the prop (item id = the prop's id). Store reader: `components/vpb/ltx/shot-video-plan-now.ts`. Lock: `__tests__/s25-shot-video-plan-lock.test.ts`, shelf R12. start-from-rule (2026-11-27): `plan.has` = {picture, pieces (Bible entries with a picture)}; `pickStartFrom(stored, has)` = THE Start from rule (director-set kept / picture → First frame / pieces → Ingredients / both → ask / neither → stop), `startFromRuleLine` / `startFromNoneLine` its words. Lock: `start-from-rule-lock.test.tsx`.
  FIX O1 (KC10-5): THE shot's job — `startFromJob(seg)` (First frame → image-to-video "Image to Video", Ingredients → text-to-video "Reference to Video"; null = no Start from / a hand-wired shot / sound), `shotJobOf`, `rankShotModels(map, seg, keys, s)` = the engines with that tool, each re-filed under the shot's job with its OWN `pickJob` mode, original model objects back. Every `rankModels(…, seg.job …)` door (SegmentSettings, effectivePick, lockedLength, shotModelName, shot-choices) calls it. Display + engine choice only — the send stays `pickJob`.
- `shot-engine-fit.ts` (FIX N1, 2026-11-18) — PURE, display only. `shotEngineCantWhy(model, facts)` = THE reason a model list's "Can't make this shot" row gives for a Storyboard shot: no <tool> mode → needs a sound clip (all the tool's modes require audio, no line read) → needs a picture / a Story Bible picture (only when the shot has none) → length → shape (the door's nearest shape > 8% off: "makes 16:9 · 9:16 · 1:1 — this shot is 21:9") → else "no <kind> mode". `fitFactsOfPlan(plan, {aspect, job, aspectsOf})` reads the live plan. Caller: SegmentSettings `ModelMenu fit` (shapes = video-cell `modelDoorAspects`). Lock `fix-n1-screen.test.tsx`.
  FIX O1 (KC10-5): with a Start from the last reason names the TOOL's job (`START_FROM_JOB` label: "no Image to Video mode"), never the card's kind.
  FIX P1 (KC11-7): `shotEngines(map, seg, keys, s)` (shot-video-plan) = THE engines usable for a shot — with a Start from ONLY the tool's engines, each row's `spec` = its own `pickJob` mode (`spec.job` = the job sent); `rankShotModels` = those (re-filed under the shot's job) + the card kind's others after. videoCell / engineContext / the honesty check read `shotEngines`.
  GUARD Q2 (2026-11-18, ONE TRUTH): `shotJobLabel(seg)` = THE shot's job word (canvas + light card, timeline, AD); `shotEngines(…, shape)` + `splitByShape` + `shotShapeWhy` = THE shape check (moved here from shot-engine-fit, re-exported there) — the panel's `modelMenuGroups` and the AD's lists (videoCell, listVideoEngines, `shotUsableNow`) read it. `scripts/check-one-truth.mjs` fails a re-implementation. Lock `guard-q2.test.tsx`.
  AD-FIX K2: `planInputLines(plan, engine?)` = Properties' Frames / References words for the picked tool (Ingredients: first frame not used + the Bible pictures → the Ingredients engine; First frame: References not used).
  AD-FIX I1 (KR5-1, 2026-11-17), now under VIDEO-J2: an engine whose "first frame" is a reference (studio-bridge `firstFrameIsReference`) has no First frame tool.
  G2 (KR3-8): the first-frame item is named by the shot's code ("first frame (1A's picture)") and `planLine` says it on the start line ("Starts from first frame (1A's picture)").
  S24: `lineReads` = per dialogue tech line the shot covers → its selected line read (media key, speaker id, length, stale) or 'missing' (`lineReadsOfLines`).
  VIDEO-J2 (owner 2026-11-17, lock `video-j2-two-tools.test.tsx`): Start from = TWO LOCKED TOOLS. `ctx.startFrom` may be undefined; `startToolsOf` (the card's two tools, greyed with why), `resolvedStartFrom` (stored pick, else the engine's ONLY tool, else none → stop "Pick First frame or Ingredients"), `startTagsOf`, `toolUsesWords` ("First frame: 1B's picture + …" / "Ingredients: CONDUCTOR, Hall, ORCHESTRA + …"). First frame = ONLY the picture (Bible pictures are not listed at all); Ingredients = ONLY the Bible pictures (no picture usable → stop). A tool the engine can't do → stop "<engine> can't use X — pick Y or another engine" (never switched). `plan.endpoint` / `request.endpoint` = the tool's START_MODES endpoint; `assertOneTool` throws on a first frame + refs (videoRequestOfPlan + the runner). `packageItemIds(pkg, tool)` = that tool's items only.
- `line-reads.ts` (S24, 2026-11-16) — PURE. A character is a face AND a voice: `spokenWords` (every "(…)" cut), `lineReadPlan` (the plain stop — "Pick a voice for Amanda" + `fixEntityId` — or what to send), `previewWords` (the character's first own line), `readsOfLine` / `selectedRead` (`Project.lineReadPick`) / `isStale` (`STALE_WORDS`), `lineName` (a line as the director knows it — speaker, words, scene + line number; never its id), `lineReadsOfLines` (the package's list), `lineReadProblems` (shelf R11). G1 (2026-11-17): `lineNumberOf` ("line 24" = the technical-script number Coverage shows, never the screenplay's) + `notDialogueWords` (a number that is no dialogue line, with the nearest dialogue lines in words). Line-read guard (2026-11-16): `foldLineWords` / `sameLineWords` (same words or a ≥ 3-word piece), `lineMismatch` (the plain "That line is Amanda's … — you asked for Teresa's …. Which one?"), `linesMatching` (words + speaker via `entityNameKey`), `speakerNameOf`, `askedWords`.
- `line-reads-run.ts` (S24) — the ACTIONS, both doors (Bible Voice line, Coverage Read, AD ad-voice-tools): `pickCharacterVoice`, `previewVoice`, `makeLineRead`, `makeSceneReads` (returns at once with `done`), `pickLineRead`, `quoteSpeech` / `sceneReadsPlan` (the grid cell, `soundCell` on `HOUSE_VOICE_CELL`: price for Usage/lookUpPrice + the card line for the confirm, no price), `readsInFlight` (REACTIVE: has/add/delete/subscribe), `lineWords` / `sceneWords` (names with the Coverage scene number), `LineReadStop`. Send = /api/route-voice (route(), key bag, Usage row) → `putMediaToBin` + `MediaKey.lineRead` / `voicePreview`. Tests swap the transport: `_setVoicePostForTests`, `_setTruthForTests`.
- `house-voices.ts` (S24) — THE house voice list (`ELEVEN_VOICES`, `OPENAI_VOICES`, `VOICE_ACCENT`; moved unchanged from vpb/SegmentSettings), `HOUSE_VOICE_CELL` (Eleven v3 via fal), `houseVoice(name)`.
- leo-script-read: `bible-actions.noLookYet(entry)` = "<Name> has no age or look yet — read the script, or write it on the
  card." for a character with no age and no look; `makeBibleCardPicture` rings it (Bell) + puts it first in its result,
  BibleStudio's Generate rings it, makeBiblePicture's ask card says it. Never blocks.
- `entity-extractor.ts` Pass 2.5: a CAPS word EXCLAIMED at every mention ("POOF!", normal case "Poof!" too) with no cue and no
  NAME (age) intro is a sound, never a character.
- `bible-picture.ts` `makeBibleCardPicture(…, engine, target?)` (AD-FIX H3, KR4-11): `target` = the size the director asked (makeBiblePicture `size`) → `resolution` on the bible-auto-roll body.
- `bible-look.ts` (bible-page 2026-11-26) — the Story Bible's film look rows (Mood Board → Visual Signature): `FILM_STOCKS` / `COLOR_GRADES` / `GRAINS` / `ERAS` (moved verbatim from BibleStudio), `LOOK_ROWS` (the six rows + chips, Camera Body / Lens Type from camera-vocabulary), `LOOK_CLEAR`, `setLookStyle(partial)` = THE write (merges into `project.visualStyle`, reads back, throws). Called by the chips / Start From / Clear and the AD's setLookPreset / setLookRows.
- `bible-versions.ts` (BIBLE CARD VERSIONS, owner 2026-11-26, pure) — a Story Bible card's main-picture versions + what used them: `versionsOf` (saved `media.pictureVersions`, else an old entry read as imageVersions + imageRef — never written back on open), `currentVersionOf` (= the version `imageRef` points at; no second active field), `addVersion` (a NEWLY MADE picture = next number; a known key only re-points), `setActiveVersion` (go back), `madeWithVersions` (the take's record at MAKE time), `usedIn` / `usedInLine` / `versionsReport` (shots by board code via storyboardCodeOf), `olderPictureNote`. Written only through bible-media `persistBibleImage` / `setBibleCardVersion`. Doors: docs/ad/bible-versions.md.
- `bible-card-check.ts` (Step 4b) — PURE. `contradictsCard(card, words)`: words added to a character picture that contradict a FILLED card field (age range, gender, hair / eye colour) → one plain refusal, else null (adding to empty fields is fine). Called by `bible-picture.ts` (AD + canvas card) AND `/api/bible-auto-roll` (every button) before any picture. Lock: `__tests__/script-coherence/bible-card-wins.test.ts`.
- `shot-kept.ts` (storyboard-cleanup 2026-11-25) — `isShotKept(row)`: Keep selected = the approval (media.hiddenImageTakes set) or an OLD `status:'approved'`. The one reader (card ✓, readStoryboard "kept", authorship direct.kept); never test `status === 'approved'` for a shot.
- `delete-image.ts` (storyboard-cleanup 2026-11-25) — `takePictureOff(url)`: the image editor's Delete. Finds the picture by fingerprint (`fingerprintOf`) on shots + Bible cards and takes that take off (previous take becomes current); a Bin item filed under the shot is un-filed. NEVER removes a Bin item or a stored file — the Bin keeps it.
- `shot-take-prompt.ts` (t_87b4c767, Prompt Composer 4a) — pure helper `takePrompt(media, ref): string | undefined` finds the `imageVersionMeta` entry by `ref` and returns its `prompt` (the exact text sent to the picture model). Used by `VpbShotCard.tsx` to show what prompt produced the current take. Test: `__tests__/shot-take-prompt.test.ts`. Also `takeModel(media, ref)` → `{answered, asked, warning}` for the card.
- `image-engine.ts` (Job 36) — read-only "is there ANY image engine?": `hasImageEngine(config)` (a text-to-image BYOK key or ComfyUI on, same rule as use-vpb-generation), live `useHasImageEngine()` (provider-keys-changed + storage), `notifyNoImageEngine(onToast?)` = the one loud "No image engine — add a key in Settings → Access" toast. Never changes what is sent.
- `shot-take-model.ts` (t_88288b47) — pure `takeModelFromResponse(bridgeResponse, asked)`: the take's recipe model = the RESPONSE's `metadata.model` (Gemini `modelVersion`), never the asked id; asked ≠ answered (or no answer) → plain `modelWarning`. Saved by `use-vpb-generation.ts` into `imageVersionMeta` (`modelAsked`/`modelAnswered`/`modelWarning`). Test: `__tests__/nano-banana-pro-proof.test.ts`.
- `segments.ts` — shot-box geometry (2026-11-13): `boxOverClip` (a box lying on a placed clip on its track), `boxFreeSpan` (free stretch between clips), `boxEdgeDrag` (one edge drag inside it, length through the engine's LENGTH LOCK).
- `segments.ts` — `inheritedModelPick(segs, timelineId, job, usable)`: a new shot with no model takes the latest same-job shot's pick on that timeline, if `usable` (else the ranked default). Owner hole #51.
- `shot-letters.ts` (shot-box-tie Part 3) — PURE: `sceneShotLetters` / `shotLetterOf` / `stampShotLetters`: a storyboard shot's letter is STORED (`ShotRow.shotLetter`, stamped by project-store `_mutate` + on load); new = next after the scene's highest. Readers: `storyboardShotName`, `shot-label` (`formatShotLabel` takes a letter string), shot list, shot-brief, coverage `shotListNames`, VisualPromptBuilder.
- `segments.ts` `nameShots(segs, code, top)` — storyboard code wins, else the shot's stored `shotLetter`, else the next letter after `top`/the highest stored (`shotLetterTop`). Letters never by position (stable-shot-names lock).
- `segments.ts` `pinKindOnCut(seg)` (H-RT-28) — kept exported, NO caller since owner GO 2026-11-14 (removing an input goes back; see `shot-mode.ts`).
- `shot-mode.ts` (owner GO 2026-11-14, THE SHOT'S MODE FOLLOWS WHAT YOU GIVE IT) — `shotModeFor(model, inputs, models)` = THE decider (called inside `segments.jobFromInputs`, so every door shares it): nothing → t2v, start → i2v, start+end → FLF, 3+ → keyframes, sound → audio mode, source video / refs (or sound+refs) → reference/video mode (`video-to-video`, named "Reference to Video" by `modeName`), ONLY among the shot's model's own modes; `unused` / `cantTake` ("<Model> can't take sound" + `modelsThatTake`); `slotLine` ("Not in this mode — adding one switches to <mode>"); `shotInputsOf` (facts: firstKey/lastKey/wires, `refKeys`, linked sound or `inputAudioKey`, `inputVideoKey`); `REFERENCE_LIMITS` + `modeLimitProblems` (fal docs, cited); `shotSendPlan` (what rides on the mode — the runner + request test). Pure, headless-safe (imports capability-map only).
- `segments.ts` — the `Segment` shape; **`jobFromInputs(seg, facts)` is THE rule for a shot's
  TYPE (Card KF-1, extended KF-3a 2026-10-22)**: sound linked → `audio-to-video`; else 3+
  pictures → `keyframes`; else 2 pictures (first AND last) → `first-last-frame`; else 1 picture →
  `image-to-video`; else `text-to-video` (no chain — t_2f9dcdbe). A `source.assetId` counts as a picture ONLY when `source.kind === 'picture'` (review fix). `inputFactsOf(seg, wired)` merges the
  panel slots with the canvas wires; `keepModelPick` keeps a pick the new job still allows;
  `DERIVED_VIDEO_JOBS` limits re-derivation to those FIVE (t2v, i2v, flf, a2v, keyframes) —
  `extend`/`v2v`/`retake`/sound jobs are never touched.
  `keyframesFromWires(wireKeys, existing, duration)` fills `Segment.keyframes` from a shot's
  picture wires: no picture wire → the wire list (even spread, wire order, `spreadKeyframes`);
  3+ wires → one key per picture, evenly spread over the shot's seconds (`at`, sorted, ≤
  `MAX_KEYFRAMES`); keeping any hand-placed key wins (gap-fill search honours it); back to ≤2
  wires clears the list and the shot returns to First & Last. Proof:
  `__tests__/segment-keyframes-from-wires.test.ts`. `unlinkShots(segs, now, facts?)` re-derives the job, `linkShotToSound`
  sets `audio-to-video`. Doors: the canvas wiring pass (`MuybridgeNodeGraph.tsx`) and
  `FramesRow` in `SegmentSettings.tsx`. The card keys off `seg.job`, so unlink drops the ♪ and
  the tail for free. Proof: `__tests__/segment-job-follows-inputs.test.ts`.
  **CARD-HEAL (t_90f5aaec)**: `cardsMissingForClips(clips, segments, {timelineId, tracks, makeId?, now?})`
  re-creates the card for every VIDEO clip on the timeline made by a shot (`assetId` starts with
  `MADE_ASSET_PREFIX = 'seg-asset-'`) that has no card — linked **by id only** (`seg.clipId === clip.id`),
  never by array position, and idempotent (a clip with a card is left alone). Audio is never healed (a
  user's own music is not a made shot). Run from `MuybridgeCanvasBridge.tsx` on project load and after
  deletes; logged LOUD (a heal is a bug that already happened). Proof: `__tests__/card-heal.test.ts`
  (unit) + `__tests__/muybridge-card-heal-wiring.test.ts` (bridge pass, real stores).
  clip-move: `reconcileWithClips` stamps `takeAssetId` (the clip's asset) while linked and keeps `lostClipId` when the clip
  leaves; `relinkLostCards(clips, segs, timelineId, {byTake})` re-points a lost card (own id first, else the ONE take clip
  with no card, one lost card per take); `cardsMissingForClips` skips a clip whose take is already carded (copy / duplicate
  of a made shot = second use of the same take → never a second card). Proof: `__tests__/clip-move.test.ts`.
  clip-relink: `planShotRelink(segs, clips, {shotId, clipId, timelineId, nameOf})` = THE plan for "give this shot its clip
  back" (pure): VIDEO clip only; the card holding it is dropped only if `ownWorkOf` is null (no prompt, no modelPick, no
  versions) — else a loud refusal naming its work; the shot gets clipId, done, takeAssetId, the clip's track/time.
  `restoreSegmentSnapshots(segs, snaps)` = the shot-undo restore (missing → added, live → replaced, by id). Applied by
  `relinkShotClip` (vpb/ltx/muybridge-handle). Proof: `__tests__/clip-relink.test.ts`.
  `canvasFieldsFromWires(seg, wired)` (AD-10, 2026-10-23) is THE reconciliation of a card's PORTS:
  given the canvas wires (`first`/`last`/`more`/`keys`/`count`) it returns the
  `firstKey`/`lastKey`/`keyframes`/`job` the card should carry — a port the wires do not feed is
  EMPTY (an ORPHAN direct write is dropped, so it can't keep a wrong foot line). Reuses
  `keyframesFromWires` + `jobFromInputs`/`inputFactsOf`, so the wiring pass, the AD's
  `setSegmentPicture` and the tests can never disagree. Call it ONLY for a shot that HAS a card
  (no card = no wire to read; the panel's own slots are the truth then). No `chained` fact any more
  (t_2f9dcdbe): a shot with no picture port is text-to-video. Proof: `__tests__/ad-kind-not-unchanged.test.ts`.
  `resolveJob(seg, facts)` (t_3c7f5513) is THE rule for a card's FINAL job: `seg.jobPicked` → keep
  `seg.job` untouched (a hand-picked job wins over wiring); else the five `DERIVED_VIDEO_JOBS` derive
  from inputs; any other job passes through. `pickShotJob(seg, job, allows, reason?)` (t_4213c193) is
  the PURE core of "pick a shot's KIND" — ONE action, THREE doors (card job menu, Properties job menu,
  AD `setShotFormat`): returns `{ ok:true, patch:{job, jobPicked:true} }` or `{ ok:false, reason }` when
  `seg.modelPick` can't make `job` (the caller injects `allows` + the `reason` sentence, so it stays pure).
  `pickAllowsJob(pick, job)` reads `CAPABILITY_MAP` for that pick → does it make this job. The store-
  writing door is `pickShotJobFor` in `components/vpb/ltx/muybridge-handle.ts`.
  `canonicalLength(job, seconds)` (KF-3b) is the ONE place a JOB's own length rule is enforced
  (keyframes = 5–20 s via `clampKeyframesDuration`; every other job unchanged) — applied at
  `segmentFromRange` creation, the canvas wiring pass, `splitForModel` and the runner, NOT per-component.
  `keyframePx(at, pps)` / `keyframeAtFromPx(px, pps, duration)` (KF-4) are the marker's geometry:
  a picture's time ↔ px inside the shot box, the px path snapped to the models' frame (1/24 s) and
  clamped to the shot. The timeline marker drag and the picture-drop both go through them, so what
  is DRAWN and what is READ agree. Bounds/cap stay in `setKeyframe` (KF-3) — never re-implement.
  Proof: `__tests__/segment-keyframe-markers.test.ts`.
- `settings-ui.ts` — the Settings window's pure rules (Job 48): plain capability words, overview items,
  honest key status (`keyStatus`: Working only if THIS key's last 4 passed; network failure ≠ bad key),
  the key-check record (ok + last 4, never the key), added-first order, remembered window size,
  `LOCAL_AD_MODELS` + `bestFitModel`. Test: `__tests__/settings-ui.test.ts`.
- `return-to.ts` — Job 55: `bounceUrl`/`readReturnTo`/`rememberReturnTo`/`takeReturnTo` (same-site paths only). The pipeline
  auth guard bounces to `/?next=<page>`; "/" sends the signed-in user back THERE before any studio-return key.
- `pro-gift.ts` (GIVE PRO, owner 2026-11-18) — PURE: gift = Pro `PRO_GIFT_STORAGE_GB` (plans.ts) until 23:59:59 New York
  (`giftEndOfDay`, `giftDateWords` "12 Feb 2027"), `isGiftActive`, row shapes `ProAccount` / `ProGiftRow` (`toProAccount`
  plan words, `toProGiftRow`, `giftStatusWords`), the notice words `PRO_GIFT_NOTICE`, the study-off ask. `auth.tsx` reads
  `pro_gift_*` in a SEPARATE read: `giftUntil`, `giftNoticeDue`, `giftError`; a passed date = Free at once.
- `plans.ts` — Free/Pro, the ONE source (Job 50): quotas (Free 3 cloud projects · 500 MB · 30 days;
  Pro unlimited projects · unlimited history · storage by stop). ONE paid plan, Pro; storage is picked on a
  slider (Job 53): `PRO_STORAGE_STOPS` 10/50/100 GB with yearly-per-month/yearly-total/monthly prices,
  `PRO_DEFAULT_STOP` (10 GB, the minimum), `proStorageStop(gb)` (unknown/missing → 10 GB),
  `proOffer(gb)` (yearly "$7/mo, billed $84 a year" FIRST, then "$9 month-to-month"), `proStopLabel`,
  `ALL_PLANS` (Free + Pro at every stop). `planFor(tier, storageGb?)` (free→Free; pro/legacy solo/studio→Pro
  at the stop; unknown tier→Free). `PRO`/`PRO_OFFER`/`PRO_PRICES` = the 10 GB stop. `storageLine`,
  `NO_FEES_LINE`. React-free. Test: `__tests__/plans.test.ts` (every stop).
  Job 55: `yearlySavingPercent(gb)` (computed, never typed; today 33/40/50%), `bestValueGb()` (most saving),
  `proShortPrice(gb, interval)` ("$84/yr").
  AD-P2: `Plan.personalitySwitch` (Free false = one AD personality, picked once; Pro true) + includes lines
  "1 AD personality, picked once" / "Switch AD personalities anytime". Read ONLY by assistant-director/ad-persona-switch.
- `plan-limits.ts` (Job 51) — client half of the SERVER-side Free limits (`supabase/migrations/009_plan_limits.sql`):
  `planLimitsSeedSql()` GENERATES 009's `plan_limits` seed from `planFor` (test pins it verbatim);
  `proStorageSeedSql()` GENERATES 011's `pro_storage` seed (gb → bytes) from `PRO_STORAGE_STOPS` (Job 53);
  `parseCloudProjectRefusal`/`cloudProjectRefusalWords` (trigger refusal → bell, limit from the server);
  `OverQuotaError`/`wouldExceed`/`overQuotaWords` (upload pre-check). Test: `__tests__/plan-limits.test.ts`.
  Per-file limit: `CLOUD_FILE_LIMIT_BYTES` (50 MB = the Supabase project-wide limit, Dashboard → Storage → Settings;
  the `media` bucket has no file_size_limit) + `TooBigForCloudError`/`isTooBigServerError`/`tooBigWords`/`cloudFileName`.
- `research-consent.ts` (Job 52) — `useResearchConsent(userId)` / `readResearchConsent` / `writeResearchConsent`
  (RPC `set_research_consent`, migration 010) + the toggle wording `RESEARCH_CONSENT_LABEL`/`_OFF_NOTE`. Read/write
  errors shown on the line AND `toast.error` (bell). Separate from auth's tier read so a missing column never breaks the tier.
- `directing-signals.ts` — Directing Signals (keep/reject/override/compare/defer + timing). Today it still writes to
  `directing_signals` on our server; Authorship Phase 1 moves it into the project record (`authorship/`) and sends only
  fingerprints unless the user opted into research (research-consent.ts).
- `authorship/` — Proof of authorship core (`authorship/v1`, FROZEN format): entries, salted fingerprints, seals,
  device key, verifier. Pure TS, no React/stores/network; the open CLI `tools/authorship-verify/` runs the same code.
  Own map: `authorship/MAP.md`. Spec: `docs/design/authorship-ledger-v1.md`.
- `gpu-check.ts` — GPU acceleration detection: pure function `checkGraphicsAcceleration()` returns
  `{isOff, reason}` via WebGL context checks (failIfMajorPerformanceCaveat, renderer string checks for
  SwiftShader/llvmpipe/Software). Includes localStorage persistence for dismissal (7-day recheck),
  clipboard copy for `chrome://settings/system` with fallback URL. Test: `__tests__/gpu-check.test.ts`.
  `promptRewrite?: 'off'|'on'|'low'|'high'|'balanced'|'quality'` is the
  per-shot maker-side rewrite knob (Card K 2026-10-22), and `promptStrength?: number` (Card Q 2026-10-22)
  is the model's own adherence value (Kling 3 cfg_scale / LTX 2.5 a2v guidance_scale); both read by the panel + runner.
- `ai/video-router.ts` — legacy VIDEO_PROVIDERS path (being retired); `VideoRequest.promptRewrite` /
  `promptStrength` + exported `shotProviderOptions()` forward the shot panel's choices to bridge manifests
  (`promptStrength` → BOTH `o.cfgScale` and `o.guidanceScale`; each manifest reads only its own key).
- `story-spark.ts` — the "Surprise me" fetch (Hole 16, 2026-10-23): `fetchSpark(source)` calls
  `/api/spark-random` and returns `{ title, vision, source }`; `sparkToPrompt`. The ONE door the AD's
  `surpriseMe` tool (`assistant-director/ad-spark-tool.ts`) and the retired chat both call — the fetch+parse
  that used to be inline in `StoryChat.handleSurpriseMe`. Read-only/free (public APIs). Throws loudly
  (empty spark, bad response). Proof: `__tests__/ad-surprise-me.test.ts`.
- `story-steps.ts` (t_e2b1bdad) — the Story tab's write actions, ONE copy (fields + "Convert to Scene"); the AD's
  story tools call the same functions. `insertSceneIntoScript` only APPENDS to the script, then materializes scenes.
- `write-format.ts` (t_dbc45ffd) — Script/Freeform = ONE switch: `setWriteFormat` (Write's mode menu AND the Story
  tab's buttons) → `project.sequenceMode`; `useWriteFormat` / `getWriteFormat` read it. 'beats'/'treatment' are ignored.
- `story-treatment.ts` — the treatment spine's build+land (Hole 16, 2026-10-23):
  `buildTreatmentProposal(preview, text, fileName)` → matched-vs-new entities + the document's words
  unchanged; `proposeTreatmentFromText(text)` runs the ingest router (refuses non-prose with `{kind:'not-prose'}`);
  `applyTreatmentExtraction(proposal)` sets the `develop` extraction, runs `developCommitHandler`
  (`@/lib/ai-chat/handlers/develop-commit`, kind `'treatment'`) and ALWAYS clears the extraction in `finally`.
  React-free — the ONE door the AD's `landTreatment` tool and the old chat's handleLandTreatment share.
  NOTE: its `'develop'` hits are `setExtraction('develop', …)`, the extraction SLOT the commit handler
  consumes — NOT a chat write. Do not "fix" them; only chat writes go dead.
  Proof: `__tests__/ad-land-treatment.test.ts`.
- `technical-script/` — Step 2 (2026-11-16): ONE AI read on import → Story Bible descriptions + the TECHNICAL SCRIPT
  (`Scene.techLines`) + presence per line; shots rebuilt from the lines. See `technical-script/MAP.md`.
- `materialize-scenes.ts` — `materializeScenesFromScreenplay(lines, opts)` (no `directingStyleId` → the preferred one, same as every shot list): screenplay lines → scenes (by `headingKey`) +
  auto shots tied to lines. THE shot list's script read (ShotListPanel calls it), also called by the importer and by Coverage
  on open (`repairScenesIfEmpty`). A scene WITH `techLines` is never rebuilt here (the technical script owns its shots). Idempotent via `scene.compiledContentHash`; 'user' (Writer's Room) shots claim their
  words + `reconnectShots` re-ties a re-import → no second set. Throws; callers report. The "Establish …" wide has no lines.
  Script shelf (2026-11-16): a heading takes the FIRST UNUSED scene with that heading (same heading twice = two scenes;
  hash cache keyed heading#n); every auto shot is BORN with `scriptSpans` (its words in its own lines, else the lines
  whole), `locationId` (`locationIdFor`, the one name rule) and `setting` (the place). An AUTO shot's spans are not
  user work in `sceneHoldsUserWork`. `use-concept-pipeline` generateShotsForConcept (wizard "Generate Shot List") runs
  THIS when the script's real lines exist — one shot-building path. Lock: `__tests__/script-coherence/`.
  `sceneHoldsUserWork` is true for a `storyboardOnly` OR `loose` scene (never a script leftover — e.g. a location's floor-plan
  scene, vpb/location-steps.ts), so the leftover cleanup never deletes one; the heading-rename pass never claims a loose scene.
- `Scene.loose` (schema, Job 3 2026-11-09) — a Muybridge canvas scene (Coverage & Blocking card / a location's floor plan) HIDDEN
  until "Attach to scene". Hidden at: `script-scene-order.ts` (neither ordered nor orphan → Storyboard, shot list, shot names,
  shot-brief, reconnect, fold), `coverage/lining.ts sceneScripts` (never matched to a heading), `coverage/reconnect.ts
  assignHeadings`, `hooks/use-shot-sync.ts projectDerivedShots` (the Storyboard / Muybridge shot feed), `VisualPromptBuilder`
  adaptedScenes, `ScreenplayEditor` revision bump, AD `readProject`. Absent = a normal scene.
  Also fills `Scene.characterIds` (Story Bible, owner 2026-10-30): every scene-boundary loop iteration computes
  `sceneCharacterNames(sceneLines, knownCharNames)` (entity-extractor.ts) → ids via `charIdFor` (match an existing
  `BibleEntity` by name, else mint the SAME `auto-<name>` id `use-entity-extraction.ts`'s `charEntityToBible` uses) →
  `characterIds = [...computedIds, ...priorIds not in computedIds]` (union, so a hand-added id always survives a
  re-read) → written via `store().updateScene` only when the merged array actually differs. Runs even for a LOCKED
  scene — cast is metadata, never a shot, so it is never gated by the A7 lock.
- `entity-name-key.ts` (ONE NAME RULE, owner 2026-11-16) — `foldNameChars` (’‘`´ → ', unicode dashes → -, spaces),
- `bell-recheck.ts` (F3 KR-3, 2026-11-17) — `fixedNow(entry, live)` (pure): "Pick a voice for X" / "X has no Bible picture" / "… can't find their words" / "N files are offline" / "Not being saved: the cost records" (usage-outbox emptied after the line) fixed now? `recheckBell()` marks the open project's fixed lines `resolved` (run by ad-state-report `gatherHappeningNow`, ad-loop `nowFacts`, the Bell opening). Lost words / offline count only from a check NEWER than the line (shot-link-store `linkedAt`, ltx-persist `offlineCheck`).
  `entityNameKey(kind, name)` (THE match key: + case, (V.O.)/(O.S.)/(CONT'D) for people, INT./EXT. + time of day + "the"
  for places, "the" for props), `entityAutoId` ('auto-<key>'), `findEntryByName` (old ids kept: matched by name key),
  `isPlaceholderEntryName`, `findBibleCard(entities, ref, {kinds})` (G1 2026-11-17: THE AD's card finder — id, any spelling,
  "the conductor", "X's card", "card auto-x", a unique piece of the name; ambiguous/unknown → a refusal with NAMES, never ids). Used by: project-store `addBibleEntity` (a second spelling returns the entry already there —
  every create door lands there), `bible-actions.createEntry` (a twin's words JOIN via 'append'), the script merge
  (`hooks/use-entity-extraction.ts` `mergeScriptIntoBible`), entity-extractor, materialize-scenes (`charIdFor` /
  `locationIdFor`), script-scene-order `headingKey`, shot-script-link `normHeading`, coverage `plainPlaceName`,
  bible-store, cast-manifest-merge, AD addBibleCards / quick piece / change check, vpb bible-canvas. Lock:
  `__tests__/script-coherence/one-entry.test.ts`.
- `screenplay-model.ts` `cleanImportedLines` (+ `DIVIDER_LINE_RE`) — CLEAN TEXT IN, run ONCE by `screenplay-import`
  AD-FIX F4 (KR-17): a title cue paired with a voice (`PAIRED_VOICE_RE`, "ON SCREEN: and VOICE OVER.") takes the voice's next speech as its on-screen words; the voice line stays. `settleTechAnswer` fills an old import's paired divider the same way. `screenplay-import` (KR-16): a placeholder title page ("SCRIPT TITLE") is no title — no rename offer quoting the heading's place; the import line says "screenplay lines" / "first-pass shots from the script rules".
  readLines (every format): a PDF wrap (action/dialogue with no sentence end + next line starting lower case) is
  rejoined, and so is a line that stops INSIDE a bracket ("…Bill.(she notices" / "Amanda) …", any first letter, never
  across a heading/cue); a CAPS "EPISODE 2:" / "ACT TWO" title becomes a 'transition' (non-filmable divider). Lock: script shelf.
  KLOTHO-B (2026-11-17): `isPageMark` lines ("2.", "2.2.", "Page 3", "(CONTINUED)") are dropped (also by the PDF route, which
  returns `pageMarks`, and before the text parser; the import Bell counts them); an ON SCREEN / SUPER / TITLE CARD… cue
  (`TITLE_CUE_RE`) becomes ONE 'transition' title line (`isTitleLine`) — a bare cue takes the next line, a fake cue +
  its "dialogue" join whole. Lock: `__tests__/script-coherence/klotho-import.test.ts`, shelf R14–R16.
- `entity-extractor.ts` — rule-based (no LLM) character/location/prop extraction from screenplay lines.
  `extractEntities` finds characters by CAPS-intro (two occurrences + a "strong" intro verb/comma, OR ONE occurrence
  when followed by an age-paren like "DEKE (40s)" — `AGE_PAREN_RE`/`ageIntro`, since that pattern is unambiguous on its
  own) or a speaking cue. `scriptCharacterNames` = the vetted UPPERCASE name set for a whole script.
  `sceneCharacterNames(sceneLines, knownCharacters)` (owner 2026-10-30, Story Bible cast/extras) is the PURE per-scene
  cast: for each of this scene's lines, a `character` cue OR any already-known name mentioned in an `action` line
  (word-boundary match, longest names first so a two-word name's parts don't match piecemeal) joins the cast, in
  first-appearance / reading order (same-line hits sorted by match index). It never invents a name — it only decides
  WHICH scene an already-vetted name (from `scriptCharacterNames`) belongs to, so a silent extra named only in the
  action ("DEKE (40s), a trucker, reads a newspaper") still lands in the scene's cast even though they never speak.
- `screenplay-import.ts` — `titlePageLineIds` / `withoutTitlePage` (script-read-locks lock 6: `TITLE_KEY` lines before the first heading never go to the script read). (step 6, 2026-11-16: starts the background AI script read, `techRead: 'running'`) `importScreenplayFile(file, {mode})`, THE one script import (top menu, Write tab, AD drop /
  paste / ingestDocument — docs/ad/script-import.md): read first (PDF via `/api/extract-pdf-text`, FDX by ext or
  content, else Fountain/text) → `mode` 'replace' (open project, id kept) | 'new' → name = `scriptTitle` (title page →
  first heading's place → file name; never "Pasted text", `isUnchosenName`) → lines + read-back → materialize → counts
  (`scriptCounts`) → VISIBLE AD-thread line `importLine` (the AD's result repeats it). Returns `{ok, mode, projectId,
  projectName, title, lineCount, sceneCount, shotCount, error?}`. `splitTitlePage(text)` reads a Fountain title page
  (Title:/Credit:/Author:/Draft date:… up to the first blank line) OFF the text first — it becomes the title page
  (project name + writtenBy, also on replace), never action lines. The new-project wizard is a door too (hooks/use-import-actions).
- `resolution-floor.ts` — picture size, shape-not-resolution (2026-11-25): no film target. `topPictureTier(manifest, model)`
  = the model's TOP size from its own list (studio-bridge `pixelOffers`), `NO_SIZE_SETTING_WIRE` for one-size models;
  `BIBLE_PICTURE_ASPECT` / `biblePictureSend(kind, size)` (H-RUN-106): THE shape+size of a Story
  Bible picture (person 3:4, place 16:9, prop 4:3; seat = person). bible-auto-roll sends it AND ad-budget's pay card
  sizes/prices it — card W×H = made W×H (`bible-picture-card-size.test.ts`).
- `bin-naming.ts` — `binSlateName` (unique slate file name), `isCropRecipe` (any crop recipe shape → Recook opens the
  Image editor's Crop), `editResultName` ("Crop of X" / "Edit of X" for an editor result, card AND Bin).
- `bin-store.ts` — the Bin's data module + migration helpers (`indexExistingMedia`, `reindexOrphanMedia`).
- bin-labels (2026-12-08): `bin-file-facts.ts` — `fileKindOf(head, mime)` (putMediaToBin stores `BinAsset.fileKind`), `readFileFacts(blob)` (W×H, length, fps, sound, "MP4 · H.264" / "ProRes 422 HQ" / "WebM with alpha", bytes — moov via box headers + dfr-engine `mp4Facts`, WebM header, `<video>` metadata), `fillBinFacts(asset)` (once, serial, saved as `facts`). `binAssetKind` reads `fileKind` first. `real-pixels.ts` `realPixelZoom` = the 100% view's 1:1 zoom (ProgramMonitor + BinQuickLook). listBin rows carry `plainName` + `line`.
- `bin-set3d.ts` (bin-3d-sets 2026-11-29) — pure: a location's 3D set = Bin kind `'set3d'`; `setPartOf` (pano / splat-500k / collider from `bible-world:` keys), `isHiddenSetPart` (splat + collider hidden — the pano IS the card), `set3dPartsOf` (same build), `set3dFilesOfLocation`, `set3dLabel` / `set3dDownloadName` / `set3dCardLine`, `migrateSet3dAssets` (project-store on open: once, idempotent, same object when nothing changes). No Studio Bridge import (project-store imports it); the engine word lives in vpb/BinAssetCard `set3dEngineWord`. `bin-grouping` ownerKey: `set3d:<entityId>` = ONE card per location set.
  bin-3d-sets-followups: `set3dBytes(keys)` (moved here from BinAssetCard) = THE set size (all files of the build) for the card line AND `listBinAssets` (one row per set, `set3dLine`; hidden parts skipped via `isHiddenSetPart`). `bin-set3d-thumb.ts` (browser) `panoSliceThumb(pano)` = the card picture: the set viewer's sphere (`set3d/set-scene makePanoramaSphere`) + `lookDir(0, 0)` + `verticalFov(18 mm)` = 90° wide, North, 320×180, blank-checked; `bin-set3d thumbKeyOf` (used by media-url-cache + BinDrawer) gives a set pano its own `thumb:<key>@slice` key (made once, local-only).
  The Bin panel's grid and the AD's `listBin` read the SAME array here — two doors, one inventory.
  `renameBinAsset(id, name)` (11-06) is THE rename: trims, throws on empty name / unknown id, writes via
  `updateBinAsset(id,{label})`, records a 'bin' undo step (none inside an AD step). Bin context menu, card-name
  double-click and the AD's renameBinItem all call it.
  `readBinAssets()` (AD-7, 2026-10-23) is the plain (non-React) accessor over `project.binAssets`, the
  identical slice `useBinAssets()` returns. `binAssetKind(asset, mimeOf?)` is the ONE still/video/audio
  rule (key prefix via `mediaRole`; a resolved blob MIME wins when `mimeOf` is passed): `BinDrawer`'s
  Stills/Videos chips pass `getCachedMimeType`, `listBinAssets({kind?, bin?})` passes none. `listBinAssets`
  returns `BinListRow[]` (name via `binSlateName`, kind, mediaKey, id, size from the blob, duration from a
  media-element probe — null when it can't be read, never guessed). `bin` resolves a folder by id OR label
  (loud throw on no match / ambiguous label). Proof: `__tests__/ad-list-bin.test.ts`.
- `bin-previs.ts` (previs-3-print 2026-11-30) — pure: a printed previs take = Bin kind `'previs'` (schema BinAssetType), keys
  `MediaKey.shotPrevis` = `shot-previs-video:<pid>:<shotId>:<previs|guide>:<take>`; `previsPartOf`, `previsSiblingKey`, `isHiddenPrevisPart`
  (the guide — skipped by BinDrawer + `listBinAssets`), `isPrevisCard`, `previsCardLine`. `bin-grouping` ownerKey `previs:<shotRowId>` =
  a shot's takes stack on ONE card, never among its picture takes. `bin-store` classifies a stray `shot-previs-video:` key as 'previs'.
  Takes live on `ShotRow.previsTakes` / `previsPicked` / `previsNextTake` (rules: set3d/previs-print.ts).
- `usageStore.ts` — the client-side usage LEDGER (localStorage `storytown-usage-log`,
  FIX N1 (KC9-7): `recordUsageEvent` returns the row id; `stampFinishedWait(id, startedAt)` writes `waitMs` (make start → take saved) + `waitKind: 'finished'` on a video row (use-segment-runner, direct + resumed runs). A video row's `latencyMs` is the server call only.
  `setGpuShareWords(fn)` (GPU TEST H3): cloud-gpu hands in the rental-share words; `recordUsageEvent` adds them to a `comfyui` row's model.
  `recordGpuCancel(promptId, sentAt, row|null)` (GPU activity): ONE cancel = ONE row — replaces the run's own failed `comfyui` row if it landed first, else drops the next one (2-min window).
  newest-first, MAX_EVENTS=500, scoped via `scopedKey`). **`recordUsageEvent` is the ONE
  project-attribution door**: when the caller passes no `projectId` it stamps
  `currentProjectIdForUsage()` — the open project from `useProjectStore`, falling back to
  the remembered `storytown-active-project-id` — so `sumProjectSpend`
  (`src/hooks/usage-events.ts`, read by the AD budget) never reads $0 while real spend
  happened. Explicit caller projectId always wins; forward-only, legacy events are never
  backfilled. Proof: `__tests__/usage-project-tag.test.ts`.
- `muybridge-sound.ts` — the PURE sound core (owner spec: sound-cards.md), no React/editor imports. `timecode(sec)`
  → `m:ss`; `SoundCardData` (label, durable `mediaKey`, session-only `audioUrl`, `duration`, `sourceIn`/`sourceOut`,
  `sourceClipId`, `sourceTrackId`, `sourceStart`); `TimelineAudioClipLike` (structural clip shape); `soundCardFromClip`
  (timeline clip → card payload: SAME media key + in/out, NO bytes copied, LOUD throw when the clip has no durable key);
  `soundMenuActions` ("Add on new track" always FIRST + default, "Replace" deliberate-only — never auto);
  `placeNewSound(args)` → `{ start, end, duration, warning, collidesWith }`, the warning naming the clips it runs into
  by ID. Both doors (canvas card menu, timeline clip menu, AD tools) read the same core so they never disagree.
  Proof: `src/__tests__/muybridge-sound-cards.test.ts`.
- `bin-grouping.ts` — pure takes-grouping (`groupBinAssets`, `groupSiblingIds`, `mediaRole`, `formatBinCount`,
  `activeTakeIndexOf`). `mediaRole(mediaKey)` (prefix-based) is the app's ONE role signal — a shot's image
  and video takes are both `type:'shot'`, so only the key prefix tells them apart. Reused by `bin-store`'s
  `binAssetKind` — do not re-derive the role from `type`. `isComposePart(asset)` (Compose step 6) = THE test for
  Flatten's pieces (`compose-doc:`/`compose-pic:`/`compose-mask:` keys or `compose-layer`/`compose-mask`/`compose-doc`
  tags); `BinDrawer` filters them out of `allAssets` once (grid, counts, pick mode) — hidden, never deleted.
- `personal-mode.ts` (owner 2026-11-21) — THE switch `isPersonalMode()` (NEXT_PUBLIC_STORYTOWN_MODE=personal OR Supabase
  URL/key missing; server + browser), `PERSONAL_USER_ID` 'personal' (the OLD shared scope — the browser scope is now per account: `user-storage.ts`
  `personalScopeId()` = `personal-<sub>`, first account here claims 'personal' once; lock `personal-per-account-lock.test.ts`), the Settings line + the plain "not in personal mode yet"
  lines (GPU, training, host-frame). Readers: `auth.tsx` (one local Pro user, no Supabase), `user-storage.ts` bootstrap,
  `repository.ts` (IDB, never cloud), `media-cloud.ts` (every door a no-op), `auth-guard.ts` + `middleware.ts` (no token
  needed), `supabase.ts` (throws "Personal mode: …" if a door forgot to check). Lock: `personal-mode-lock.test.tsx`.
- Personal copy, shared computer (2026-11-27, same lock): never-scoped browser DBs (`storytown-scene-library`,
  `storytown-local-footage`) open via `user-storage.ts` `personalIdbName()` — per account in personal mode, the old
  unscoped DB for the claimer of 'personal', UNCHANGED on the live site. Disk projects (`projectDisk.ts`
  `projectDirsFor(req)`): personal → `projects/<sub>/` (+ the old top level for the claimer), no account → 401;
  the browser sends `PROJECT_ACCOUNT_HEADER`/`PROJECT_OLD_HEADER` (personal-mode.ts) from `api-auth-fetch.ts` on
  `/api/project/*` only; a 401 there → Bell. Media URLs carry `<sub>/` (`mediaUrl`); the media route is not scoped.
- `personal-account/` (owner 2026-11-24) — the personal copy's ONE free Story Town sign-in (OAuth 2.1 + PKCE), `accountToken()` seam; own MAP.md.
- `repository.ts` `durableJSON(value)` (durable media, 2026-11-13) — the ONE serializer of every local save (idb `saveProject` + restore point, localStorage): a `blob:` string → '' (a list drops it). Trap: never `JSON.stringify(project)` into storage.
- `repository.ts` — the abstract `ProjectRepository` interface + `RestorePoint` type
  (`id`, `projectId`, `projectData`, `createdAt`) + `getRepository()` selector (IDB when
  signed-out, Supabase when signed-in). Restore point methods: `saveRestorePoint`,
  `listRestorePoints` (newest-first), `loadRestorePoint`, `deleteRestorePoint`.
- `idb-repository.ts` — IndexedDB implementation; `restorePoints` store (DB v2+) with
  `projectId` + `projectId_createdAt` indexes. Retention (keep last 3 per project) applied
  in `project-store.ts` after save.
- `project-cloud-save.ts` — SAVE TO THE CLOUD (item 12, 2026-11-15): `saveProjectToCloud` = project-store `saveNow` (the Save Project button's own save) + the cloud copy read back by its edit clock (`cloudEditedAt`, `cloudVerdict`); `SAVE_MENU_PATH` = the real menu words. The AD's `saveProjectToCloud` tool calls it.
- `supabase-repository.ts` — Supabase implementation; `restore_point` table (migration
  `supabase/migrations/007_restore_points.sql`). RLS: user can only see their own points.
  **Error messages are TRUE**: cloud save failure says "saved locally only" (no retry
  promise — it doesn't retry). Every `projects` upsert sends `is_real: isRealProject(project)` (Job 51);
  a `plan_limit_cloud_projects` refusal → `cloudProjectRefusalWords` in the bell (local copy kept).
- `project-has-work.ts` — `isRealProject(project)` is the ONE definition of "real" (vs. an unsaved
  blank): scenes/shots/bible/concepts/etc., AND (MUYB-CLOUD, 2026-11-07) `project.muybridge?.clipCount
  > 0` — a project worked ONLY in Muybridge (never touched elsewhere) still counts. That field is
  owned by `markProjectHasWork` (stores/project-store.ts); don't add a second real-ness check.
- `media-cloud.ts` — `uploadToCloud` pre-checks `media_quota()` (cached 15 s) and throws `OverQuotaError`
  (nothing uploaded/deleted); over-quota files STAY queued (no retry burn) + one bell line/min, sync state `error`.
  A file over `CLOUD_FILE_LIMIT_BYTES` (or refused by the server's 413 "exceeded the maximum allowed size") throws
  `TooBigForCloudError` → `keepLocalTooBig`: out of the queue, never retried, ONE bell line per key, console.warn.
  Lock: `__tests__/cloud-file-size-lock.test.ts`.
- `local-repository.ts` — localStorage fallback; keys `storytown:project:{id}:restore:{pointId}`.
- `script-line-match.ts` (pure) — THE shot-words → script-line matcher (`matchShotToLines`, `matchShotsToLines`,
  `alignShots`, `contentWords`). Rare words weigh more, camera words (focus, close, wide…) don't count,
  cellist/cello share a root; < 2 shared real words → untied. Used by the Writer's Room commit and the Coverage fold.
- `openrouter-connect.ts` (t_2dabb7c8, KEY-OR1) — the "Connect OpenRouter" OAuth PKCE flow, React-free.
  `startConnect(origin)` makes a verifier+state, stashes both in sessionStorage, returns the openrouter.ai
  auth URL (`buildAuthUrl`). `finishConnect(code, state)` validates state against the stash, then
  `exchangeCode` POSTs `{code, code_verifier, code_challenge_method:'S256'}` to
  `openrouter.ai/api/v1/auth/keys` — straight from the browser, the key never touches our server (BYOK).
  `computeCodeChallenge` = S256 (base64url(sha256(verifier)), no padding). Return-trip helpers
  (`appendOrConnectReturn`/`readOrConnectReturn`/`withoutOrConnectReturn`) carry the result back to the
  pipeline layout via `?orConnect=ok|err` (mirrors `billing/stripe-map.ts`'s `?billing=` pattern).
  Callback page: `src/app/connect/openrouter/page.tsx`. Test: `__tests__/openrouter-connect.test.ts`.

- `compose-doc.ts` — Compose layer document (job 7, step 2; pure, no React): `ComposeDoc`/`ComposeLayer` types; ops by
  layer id returning a NEW doc (`addLayer`/`removeLayer`/`renameLayer`/`setVisible`/`setOpacity`/`setBlur`/`setMask`/
  `setTransform`/`moveLayer`); `flattenComposeDoc(doc, loadImage, createCanvas?)` draws at FULL width×height;
  `saveComposeDoc` → JSON via `putMediaToBin` (`compose-doc:{id}:{stamp}`), `loadComposeDoc` validates loudly.
  Test: `__tests__/compose-doc.test.ts`. Step 4 ops (by id): `moveLayerTo`/`scaleLayer`/`rotateLayer`/`flipLayer`,
  `setCornerPin`/`startCornerPin`/`clearCornerPin`, helpers `transformCorners`, `quadCentre`, `pinAbout`, `docToLayerPoint`.
- `compose-wand.ts` — Job 41 smart selection (pure): `magicWandSel` (per-channel+alpha Tolerance, Contiguous 4-flood) and
  `quickSelectDab` (brush footprint + local colour flood that stops at edges) → doc-px 0–255 `SelMask`; `nextWand`, clamps.
  Test: `__tests__/compose-wand.test.ts`. `WandKind` also has 'object' (Job 43).
- `object-select.ts` — Job 43 Object selection (pure): `OBJECT_MODEL` (SAM 2.1 Hiera Base+ ONNX, pinned rev, every hosted
  file's bytes + SHA-256 — `scripts/local-ai/fetch-browser-models.mjs` reads this list), `objectModelBase` (our origin
  `/local-ai/models/` or NEXT_PUBLIC_LOCAL_AI_MODELS_URL; huggingface refused), `ortWasmBase`, `objectModelDtype`
  (WebGPU fp16 / CPU q8 encoder, fp32 decoder), `loadPercent`/`readyLine`, `toModelPoint`/`toModelBox` (1024² squash),
  `pickObjectMask` (click = mask 0, box = best score), `upsampleMask` (= post_process_masks), `pictureKey`.
  Engine: `src/services/object-select/{client,worker}.ts`. Test: `__tests__/object-select.test.ts`.
- `remove-fill.ts` — Job 44 Remove (pure): `REMOVE_MODEL` (LaMa big-lama ONNX `Carve/LaMa-ONNX`, Apache-2.0, pinned rev,
  one 208 MB file + SHA-256 — the fetch script reads it), `removeFill(rgba, w, h, hole, hardness, inpaint)` = grow hole
  (`dilate`) → `removeCrop` (512 square for small holes = 1:1, else ~2.2× the hole, inside the picture) → `lamaInputs`
  (area-average `resample` to 512², planar 0..1 + 0/1 mask) → model → `fillPatch` (answer scaled back to the crop's REAL
  size, alpha = grown hole + `soften` edge; never shrinks the whole picture) → `patchToLayer`. `strokeMask` (brush dabs,
  hardness = soft edge), `removeEdges` (softer brush = wider blend), `removeReadyLine`. Test: `__tests__/remove-fill.test.ts`.
- `cut-out-free.ts` — Job 45 FREE Cut out (pure): `CUTOUT_MODEL` (BiRefNet lite fp16 ONNX `onnx-community/BiRefNet_lite-ONNX`,
  MIT, pinned rev, one 115 MB file + SHA-256 — the fetch script reads it), `cutOutInput` (1024² ImageNet planar),
  `maskFromLogits` (logits scaled to the FULL picture size, THEN sigmoid = sharp smooth edge), `applyCutOutMask`,
  `freeCutOutMask`, `maskCoverage`, `cutOutReadyLine`; the engine pick `getCutOutEngine/setCutOutEngine` ('free' default,
  localStorage, shared by Layers → Cut out and AI Rem BG). Engine: `src/services/cut-out-free`. Test: `__tests__/cut-out-free.test.ts`.
- `depth.ts` — Job 46 Depth (pure): `DEPTH_MODEL` (Depth Anything V2 **Small** `onnx-community/depth-anything-v2-small`,
  Apache-2.0, pinned rev, `model_quantized.onnx` 27 MB + SHA-256 — the fetch script reads it), `depthInput` (short side
  518, ×14, ImageNet norm), `depthToMap` (relative → 0–255, 255 = near, FULL size), `focusDepth`, `blurAmountAt`
  (near / far falloff), `depthBlur` (6 weighted blur levels, no glow from sharp pixels), `depthSplit` (Otsu, middle of
  a tie), `depthSelection`, `depthMapKey`. Test: `__tests__/depth.test.ts`.
- `depth-vault.ts` — the depth map in the media vault: key `depth-map:sha256:<picture file fingerprint>` (no project id →
  the Bin never adopts it), `saveDepthMap` (PNG, putMedia, loud), `loadDepthMap`, `findDepthMapFor(pictureMediaKey)`.
- `credits.ts` — `CREDITS` (free models + libraries, licence, link) → /credits page (`app/landing/credits`). Each
  in-browser AI tool adds its model here.
- `compose-free-transform.ts` — Job 42 Free transform (pure): frame (`freeFrame` quad / `boxFrame` selection bounds) +
  state {dx,dy,sx,sy,rot} = one affine map `freeMap`; `dragScale` (8 handles, Shift keep shape, Alt from centre, ≥1 px),
  `dragRotate` (Shift 15°), `dragMove`, `freeHitTest` (handle → inside = move → outside = turn), `setFreeNumbers`/
  `freeNumbers` (W %, H %, angle), `applyFreeTransform` (uniform + unpinned → x/y/scale/rotate, else exact corner pin
  of the LAYER's corners), `isFreeTransformKey`. `compose-selection.ts` `growSel` = Expand / Contract (exact distance
  transform, hard edges, border not eaten). Tests: `__tests__/compose-free-transform(-ui).test.ts`.
- `compose-homography.ts` — EXACT corner pin (step 4, pure): `solveHomography(src4, dst4)` (8 unknowns, Gaussian elim,
  refuses flat/folded loudly), `applyHomography`, `invertHomography`, `sourceQuad(w,h,flipX,flipY)`; painters
  `warpWebGL` (per-pixel inverse map, null if no WebGL/too big) and `drawWarpedMesh` (2D fallback, grid refined by
  `meshDivisions` to ≤0.5 px error). Test: `__tests__/compose-homography.test.ts`.
- `compose-add-layer.ts` — step 5 maths (pure): `BASE_LAYER_ID`, `fitLayerTransform` (centred, scale ≤ 1, aspect kept),
  `addImageLayerDoc`, `alphaToMask` (small RGBA alpha → layer-size white mask, bilinear/nearest, `keep` multiplies the
  old mask), `cutOutLayerDoc` ("<name> cut out" above the source, source hidden, base throws). Test:
  `__tests__/compose-add-layer.test.ts`. Trap: Cut out = alpha as mask over full-res pixels; the model's picture is smaller.
- `compose-reopen.ts` — step 6 (pure): `composeRecipePatch({docKey,layers,width,height})` (tool "Compose", no model,
  `options.composeDocKey/layerCount`), `savedComposeDocKey(recipe)`, `reopenComposeDoc(doc, load)` = THE "saved doc +
  key→pixels → ONE starting history step" (Layers "Saved layers: Open" + the AD door, step 7). All-or-nothing: any
  missing / wrong-size piece throws one error naming the layer(s). Test: `__tests__/compose-reopen.test.ts`.
- `compose-actions.ts` — **one action, two doors** (Job 12): `addPictureLayerAction`, `cutOutSendSize`/`cutOutAction`,
  `saveAndFlattenCompose` (Bin pieces → doc saved → full-size flatten), `resolveLayerRef` (name/id, never position),
  `applyComposeSteps` (AD steps, all-or-nothing, "Step N (op): why"). Called by ComposeLayers.tsx AND ad-compose.ts.
  `shot-picture-edit.resolveShotTakeRef` = THE take look-up (setShotTake + compose); `saveShotPictureTake` with
  `recipe.compose` writes the Compose ImageRecipe on the take's Bin lineage. Test: `__tests__/ad-compose-tool.test.ts`.
  Job 20: `brush` step (`resolveAdArea` box px/0–1 or `{find}` → "I don't see …"; `areaStrokePath` → `pathDabs` →
  `io.paintStroke`, which returns NEW pixels) + `planPictureSteps`/`runPictureSteps` (crop/adjust = image-local-ops
  `cropImage`/`adjustImage`, the Local tab's own). Test: `__tests__/ad-hand-tools.test.ts`.
- `compose-brush.ts` — THE one brush engine (step 3; pure maths + thin canvas painters): presets Hard/Soft/Airbrush
  (softness/strength/flow/spacing) → `strokeParams`; `strokeDabs` (spacing + carry); `dabAlpha` falloff;
  `maskCompositeOp` (eraser=destination-out, restore=source-over — Inpaint brush uses it too); `applyMaskDab` (pure
  pixel reference); `paintMaskDab`/`paintBlurDab` (Blur THROWS if `ctx.filter` unsupported); `clientToPicture`.
  Clone (Job 13): `cloneOffset(source, start)`, `applyCloneDab` (pure reference: dst += (src@offset − dst)·dabAlpha),
  `paintCloneDab` (canvas; source = picture at stroke start, shifted, cut to the dab gradient on a scratch canvas).
  Job 20: `paintBrushDab` = THE per-dab dispatch (ComposeLayers hand brush AND the AD brush step); `applyBrushDab` its
  pure twin (no blur); `areaStrokePath` (serpentine, dab centres a radius inside → nothing outside the box);
  `pathDabs`; `MAX_AREA_DABS`. Trap: never add a per-tool dab switch elsewhere — extend `paintBrushDab`.
- `compose-color-match.ts` — "Match colour to the picture" (Job 13, pure): `channelStats` (RGB mean + spread, only
  pixels alpha×mask ≥ 8 show), `colorMatchPixels(data, layer, base, 0–100)` (0 = exact copy, flat channel = shift only),
  `colorMatchToBase`. Layer setting `ComposeLayer.colorMatch` (`setColorMatch`), applied in `flattenComposeDoc` before
  the mask. Test: `__tests__/compose-clone-colormatch.test.ts`.
- `compose-history.ts` — Layers undo/redo (pure): steps = doc + per-layer mask/picture snapshots (shared by reference),
  `pushStep`/`undoStep`/`redoStep`, cap 15. Test for both: `__tests__/compose-layers.test.ts`.
- `guest-pass-client.ts` (KEY-G1c B1) — browser-side CACHED mirror of `GET /api/guest-pass` (the server's
  `getGuestPassStatus`, studio-bridge/guest-pass.ts): `refreshGuestPassStatus()` fetches + caches under
  `scopedKey('storytown-guest-pass')`, fires `provider-keys-changed`; `getCachedGuestPassStatus()` reads it
  synchronously (what `providerStore.getProviderConfig()` overlays from); `clearCachedGuestPassStatus()`.
  `GUEST_PASS_PLACEHOLDER` is the fake "key" string `getProviderConfig()` overlays onto a guest's key fields
  so none of the app's ~63 "do I have a key?" checks says no — never persisted (`saveProviderConfig` strips
  it). Refreshed after sign-in (`auth.tsx`, alongside `fetchTier`) and on any `/api/*` 402 (`api-auth-fetch.ts`).
  Cleared on sign-out by `user-storage.ts`'s `initUserScope` (same real→anon transition the key-bag sweep uses).
- `file-kind.ts` — AD-T5: `sniffFileKind(head, mime, name)` → image/video/audio/pdf/text/timeline/unknown from magic
  bytes (`readFileHead`, 16 bytes), then MIME; `cantReadLine(name, mime)` = "I can't read DOCX files yet."
- `bin-import.ts` — AD-T5: `importFileToBin(file, {folderId?, role?})` (MediaKey `import-<role>:<pid>:<ts>-<rand>-<safe>`,
  PNG recipe via `readRecipeFromPng`, `putMediaToBin`) — Bin Import button AND AD chat; `importFilesToBin` keeps
  going past a failure; `importFailureLine(batch)` = one warning (count + first reason).

- `bible-mentions.ts` (2026-11-09) — Job 4: `withWiredEntries(text, links, ids, entities)` = a WIRED Bible card → the same
  "@Name" + MentionLink (only when the words don't already name it; gone id → `WIRED_GONE_WARNING`). "@Sal" in any prompt → Story Bible entry. `mentionsIn(text, links, entities)`: saved
  `MentionLink {id,text}` picks first (by id — rename-safe), then bare "@Name"s by name through shot-ref-resolver's
  `mentionNames` / `mentionMatchesName` (the Storyboard's own scanner, shared with `parseAndBindMentions`); unresolved → `missing`.
  `mentionWords` = the words as sent (current name + look + a character's card wardrobe "wearing …" — `entryWords`;
  `withLook:false` for spoken words). `mentionReferenceImages(text, links)` = THE one picture function for pictures AND video:
  each entry's saved picture via bible-canvas `bibleReferenceOf`, then (character) its card's wardrobe picture
  `media.wardrobeRef` (`role:'wardrobe'`, label "Sal — wardrobe") as data URIs + words + warnings — read by run-modifier
  `runModifier`, the AD's `adGenerateImage` AND the shot runner (`use-segment-runner` — video refs). Wardrobe is never its
  own @ entry.
  REFERENCE PICTURES (2026-11-13): `referencePictureOf(e)` = THE picture rule ({mediaKey} | {none: line}; bibleReferenceOf
  reads it); `refsWithoutPictureLine(ids, entities)` = the refusal for picked/wired refs with no picture (Make box hold,
  canvas-cables `applyCables.refused` → runner stop, Edit card); `mentionWarnings` = typed @mention warnings before Generate. `refsWithoutPicture` = those entries (for the links).
  `make-its-picture.ts` — THE "Make its picture" door: entry by id → bible-view-store `openPictureTool` + the app's page
  door (`getADNavigator().go('/bible')`). Own file, not bible-actions (ad-page-wait pulls in the canvas handles).

## Connections
- `capability-map.data.ts` is built from `~/StoryTown/research/capability-map/*.json`
  by `scripts/build-capability-map.mjs` (run from repo root).
- The shot model picker (`src/components/vpb/SegmentSettings.tsx`) lists models from
  `CAPABILITY_MAP` — a model with no research entry can never be picked.
- Imported by `src/components/ui/sonner.tsx` (side-effect activation)
- Uses `src/stores/error-log-store.ts` for logging
- Patches global `toast` object at import time

- `stage-view.ts` — image-tool stage zoom/pan math, pure (Job 35): `stepZoom`, `zoomAround`, `wheelZoom`,
  `panFrom`, `fromCentre`; used by `ImageEditLightbox` buttons, wheel and Space+drag (test `stage-view.test.ts`).

- `project-open.ts` (AD-T6) — the header's Project menu: `listProjectsForMenu` (disk + browser + legacy, the record
  with shots wins), `openProjectFromMenu` (throws; puts the previous project back), `startNewProject` (saves first).
  AppHeader AND the AD's project tools call these (one action, two doors). After a successful New / Load of an
  EMPTY project they open the AD with the welcome (AD-F3, `welcomeEmptyProject` in ad-conversation-store).

- `settings-tabs.ts` (H-RUN-60) — `SETTINGS_TABS` (id + label; + `training` = Training, owner 2026-11-19), `settingsTabFromWord` ("keys" → Access, "spending" → Usage, "loras" → Training). Read by SettingsPanel and the AD's `openTraining` (no lora → Settings → Training).
- `shot-choices.ts` also: `aspects` (the model's frame shapes, H-RUN-38) and `shapeFromWord` ("vertical" → 9:16, "film" → '').
## DFR — "LTX 2.5 · Fidelity (DFR) · your GPU" (owner 2026-11-12, Stage A)
- `dfr-engine.ts` — the pod's DFR door (lab/ltx `gpu-pod/gate/dfr_api.py` = the truth): `dfrCheck` (its `check`, copied),
  `dfrSize` (64 grid / 128 save-memory, 4K = 3840×2176), `dfrFrames`/`dfrSeconds`/`dfrOutFrames`, `dfrDoorBlocked`
  (POST `{}` = starts nothing: 400 ready · 404 old pod · 503 profile render · 409 busy) + `dfrDoorCached`/`dfrDoorNow`,
  `runDfr` (picture → ComfyUI /upload/image via the gate → `/view?…&access_token` link; start → poll 15 s → file; typed
  `DfrError`), `mp4Facts` + `dfrResultProblems` (W×H, frames, fps, sound from the SAVED bytes). Grid row = capability-map.data
  `comfyui|ltx-2.5-dfr`; run = `use-segment-runner runDfrShot`. Lock: `__tests__/dfr-engine-lock.test.ts`.
## Maker transparency (owner rule 2026-11-14)
- `maker-settings.ts` = the contract. maker-length-builds: keys for Length / Dev / Extend / Long shot, `onlyWhen` (a row shown only while another setting has a value), manifest `lengthNodes` + `source` (`MakerSource` {file, revision, doc, basis official|node-docs|assembled, note}; the ONE plain line = `sourceLine`), `lengthOf` (the length that ran), `ltxFramesFor` (templates' 1+floor(fps·s/8)·8), `actualLengthWords`, `extendFrames` (old + window − overlap). `maker-readback.ts` = what RAN, from ComfyUI's /history: `settingsRanFromGraph` (the graph that ran), `madeWithFromHistory` / `readMadeWith` (+ effective words via `effectivePromptOf`), `checkChoices` (loud refusal before submit), `madeWithRows` (the take's record: Words sent to the model / Words you typed / StoryTown rewrite / Setting · X / Enhancer instructions), `takeWordsOf` (THE reader: take panel + AD readTakeWords), `appWordsOf` (the app's own rewrites — "Beat sync line added" read from the words SENT), `withBeatLine` / `BEAT_LINE` (the beat line ONLY on a shot linked to its music by clip id, `isSoundLinked` — rehearsal2 G2), `madeWithLine` (AD run read-back), `makerChoicesOf` (request trust boundary). `MadeWith.length` + row `Length made` (`lengthWords`: "Auto — LTX picked 6.31 s · actual: 6.38 s (153 frames)").
- `maker-choices.ts` = THE write (`setMakerChoice`): shot choices on `seg.makerChoices[recipeId]` (saved), clip-tool choices per clip+recipe and run-door choices `{ runId }` (a canvas tool card's id, the Make box picture `PICTURE_RUN`, GPU lip-sync `lipsync:<shotRowId>`) SAVED WITH THE FILM: `st:maker-choices:<projectId>` (project-data-store, merge-write per entry; no project = memory only). `settingRowsFor` / `settingRowLine` / `recipeManifest` (/api/comfyui-workflows) / `shotRecipeId` / `cardRecipeId` / `pictureRecipeId`; `subscribeMakerChoices` = every door redraws on a write.
- `ltx-enhancer-prompts.ts` = ComfyUI core's LTX2 enhancer system prompts, verbatim (source URL inside). Lock: maker-transparency-lock.
- Trap: never show the typed words as "Words sent to the model" for a recipe without `effectivePromptNode` — it says NOT_REPORTED.
- `maker-official-map.ts` = recipe -> the OFFICIAL file the docs name (vendor/ltx-official/<file>) + doc + explicit `nodeMap` (official id -> ours) + `OFFICIAL_SOURCES` revisions; `MAKER_NODE_DOCS` = recipes with NO official file (Extend, Long shot: each setting's default = the node's documented default, `nodeDocsSource`). Pure data. Lock: `__tests__/maker-official-match.test.ts` (compare code: `scripts/ltx-recipes/official-compare.ts`).

- `project-open.ts` (`openProjectFromMenu`, `startNewProject`) and `project-lora.ts` (`createProjectLora`) run inside `runWithLoader` (page-loader.tsx), so the menu AND the AD's tools show the horse on a slow wait. `auth.tsx`: `planKnown` (tier read answered / no user / personal) + `tierError`; `plans.ts` `PLAN_READ_ERROR_LINE`.

- ai-switch-offer (2026-11-29): `bible-extraction-v2.ts` (one pop-up per batch: `aiDown` stops the rest), `storyboard-doors.ts` extractCharactersFromPicture (now sends `brain`) — an AI that can't answer shows the shared pop-up via `lib/llm/brain-offer.ts` `offerFromBody` / `offerFromError` ([Use X] = setSelectedBrain + the same action again), a good answer's `switched` line via `saySwitched`. Inventory: `docs/ai/credit-switch-doors.md`.
- `shot-lengths.ts` (2026-12-01) — PURE. Two lengths, linked not locked: `previsLengthOfRow(row)` (`previsLengthS` → `durationSeconds` → 5 s), `clipFollowS(row)` (picked previs take wins), `clipFollows(seg)` (`durationAuto !== false` and no clip yet), `lengthsNote(previsS, clipS)` ("Previs is 8 s · clip is 10 s — the model makes up the last 2 s."), `stepsPastLength`. Doors: `components/coverage/shot-length-actions.ts`. Next job's seam: cutting a long take = an in/out per use on the Movement cable; a take keeps its own `lengthS`.
- `shot-agreement.ts` — THE comparison words ↔ first frame (`shotAgreement`, its lines, `splitCast`); an adapter over `shot-read.ts` (someone who comes in during the shot and is seen later is not missing); `sizeWarning` = the director's size vs the measured one; `shot-agreement-news.ts` (`watchAgreement`) says changes as they happen and puts them in the app record (`agreementRecords`; A5 / A6 only on the pay card; an undo, a redo and a new picture are not watched): camera, technical lines (also a script read), shot cast, size, lens. A door that writes those outside `coverageStep` wraps its write in `watchAgreement` (cinematographer picks, `technical-script/run.ts`).
- `shot-on-purpose.ts` (Step 7, decision 10) — PURE. A shot warning marked "on purpose": keyed on what it says (missing + extra ids, or the two sizes), so another content warns again. `shot-agreement.ts shotFindings` = a shot's markable warnings; `shotFixes` = which offers its line shows (Reframe / Split / Aim at / Split at the move).
- `shot-picture-agreement.ts` (Step 9) — PURE. A4–A6: `madeFromOf` (people left to right, camera rounded, room words), `pictureAgreement` / `pictureState`, `previsFinding`, `lengthsFinding` (0.5 s), `notPlacedWords`, `lookWords`. Joined into the one list by `shot-agreement.ts shotFindings` / `openFindingWords`.
- `shot-picture-check.ts` (Step 9) — `checkShotPicture` (Check button = AD `lookAtPicture { shot }`) and `lookBeforeVideo` (one step of a paid video; never throws, never blocks). The look = `ad-continuity lookWithEye`.
- `shot-read.ts` (shot plan Step 2, 2026-12-02) — PURE. THE one reader of who is in a shot: `readShot(project, shotId, lines)` → words {text, from, present, named, speakers}, meant, byCamera, start / end (inRoom, seen, edge, unseen, away, camera), during, cast, ingredients, picture (the start picture's people), measuredSize, agreement. `meant` = the director's hand pick (`CameraSetup.subjectsByHand`), else words.named. `readShotRow` = the same for a row in hand (the two adapters only). Writes nothing. `shotLineWords` = the row's description words.
- `shot-ingredient-ids.ts` — `castIngredientId` / `isIngredientOn` with no store (shot-ingredients re-exports them).
- **Who is in a shot — the doors** (all via `readShot`; guard = `shot-agrees-words.test.ts`):
  - shot row "First frame / In the shot" (ShotListPanel, `coverage-actions shotFrameWords` for the AD) ← `shotCast` + `shotFrameNames`
  - card chips (VpbShotCard) and Ingredients Cast (ShotIngredients) ← `shotCast` + `cardCastIds`
  - faces sent: the render (use-vpb-generation) and `shotSentRefs` (coverage/shot-references) ← `shotCast.all` − switched off
  - names said: `buildShotPackage` ← `shotCast`; `shot-description/write.ts` drops anyone in the lens who is not in `readShot.picture`
  - AD: `shot-brief.ts` ← `shotCast`. `shotCardsWithoutPictures` ← `readShot.picture`; readFloorPlan's cameras ← `peopleOnCamera`; its voices ← `sceneVoiceIds`; the AD's reply ← `ad-shot-frames`. NOT moved yet: `madeWithVersions` (bible-versions) reads `characterIds`
  - orange line, news, AD read-backs, Split ← `shotAgreement`
  - people ADDED by hand: only Split writes `castAddIds` (`splitCast`, button = AD); `duplicateShot` copies it. The card has no add control.

## clip-tools — Change it = Canvas cards (2026-12-08)
- Change it rows carry `modifier` (a tool-manifest card key, `ChangeCardKey`) + optional `preset` words; runs 'card'.
  `(your GPU)` rows there are `engineOf` + `modifier` (engines inside the card, off the menu). `cardGpuEngines(card)` /
  `gpuToolOfEngine(engine)` = the card's GPU engines ↔ the GPU tool id. Lock: `change-it-cards-lock.test.ts`.
- A `runs: 'card'` row prints NO size in the menu (`gpuRowWords` → name only); the card + pay card show it. `gpuToolRows`
  (the AD's listGpuTools / runGpuTool, which RUN the recipe) keep `makes`. Lock: `card-rows-no-size-lock.test.ts`.

## clip-tools — Finishing tools (2026-12-08)
- `clip-tools.ts`: group "Finishing tools" (was "Finish") = Finish…, Upscale…, Refine Details, SDR to HDR, Reframe, Matte,
  Merge, Grade. `CLIP_MENU_TOOLS` = rows the menus show (no `engineOf`); `clipToolEngine(id)` = an old GPU row id → its tool +
  `comfyui|<recipe>` engine. `maker-draft.ts` `draftAge` = the draft's age / days left. `capability-map.data.ts` + GPU
  rows `comfyui|ltx-alpha-gen` (video-matte) and `comfyui|ltx-refine-details` (refine). Lock: finish-upscale-rows-lock.

## Traps
- imported-clips-are-shots: the heal's paste-dedupe (`cardedTakes`: a clip whose ASSET already has a carded clip) is for MADE shots only — several clips cut from ONE camera file is normal in an XML; each imported clip gets its OWN shot.
- imported-clips-are-shots: the heal on a clip-id change is `ownOnly` — a just-made shot's `seg-asset-` clip lands a moment before its card's clipId, so made clips are healed on mount only (else a second card).
- TAKE SHAPE FIT (owner GO 2026-12-10): a Change it clip that becomes a take goes through `take-fit.ts` `fitLandedTake` BEFORE putMediaToBin (plan = shape-fit `takeFit`; ffmpeg = compose-grade `loadBrowserFFmpeg`). The promise words are `takeFitWords` — the card's Size row (`changeSizeLabel`) and the Go-ahead read the SAME plan; never a second size rule. Never upscale beyond `MAX_STEP_UP` (a smaller tier keeps its size). Lock `take-shape-fit-lock.test.ts`.
- bin-facts-fix (2026-12-08): `fillBinFacts` is a SERIAL queue — every item's read must end (`BIN_FACTS_TIMEOUT_MS`, then `facts.unread` + a loud warn). A cloud `getMedia` with no answer held the queue: every tile stayed "size unknown", nothing said. Lock `bin-facts-fill.test.tsx`.
- bin-facts-fix: `updateBinAsset` REPLACES the asset object (never `Object.assign` in place) — memoised tiles / `find(id)` selectors compare by reference.
- bin-labels (2026-12-08): never decide a Bin file's kind by its key prefix (`mediaRole`) — a `finishing:upscale-video:…` MP4 became a broken still. Use `binAssetKind` (the file's own `fileKind`).
- A GPU recipe that does a card's job is an ENGINE (`engineOf`), never a "(your GPU)" menu row beside the card.
- capability-map.data.ts ONE-DOOR (2026-12-08): the `post-processing-router:topaz-fal` / `:topaz-replicate` rows are gone (the old Upscale Video modifier's router); 3 GPU upscale-video rows appended by hand (`ltx-upscale-x2`, `ltx-upscale-x4`, `ltx-tiled-fusion-4k`, modelId = workflow manifest id) with `maxShortEdge`. The old modifier (tool-manifest 'upscale-video') is gone — saved nodes migrate to the Upscale card on load.
- Step 7: `disagrees(a)` / `a.missing` stay the FACT when a warning is marked on purpose; only the words go quiet (`agreementWarning`, `sizeWarning`, the news). Never hide a fact behind a mark. Only who is in the first frame and the size can be marked; `walkedOff` and the film-rules cast lines cannot.
- shot-read: `characterIds` is also the script read's copy; a hand add goes in `castAddIds`. ✕ (`castExcludeIds`) wins on technical lines and over `castAddIds`; an OLD shot with no technical lines keeps its saved hand links. A hand add counts in the picture even when the camera misses them (the row's "First frame" does not name them; the orange line does).
- Step 9: the "made from" key lives on `media.imageVersionMeta[].madeFrom` (nothing in the app writes `imageHistory[].recipe`). An orbit take and a typed prompt have none = never a warning. Edits carry the base take's key.
- A brand-new `createClient` does NOT mean a new connection: Node's fetch pool is shared — use `cloudFetch(attempt)` / `withCloudRetry` (cloud-retry.ts). Never `console.warn` a dropped cost row: `usage-recorder.ts` notes it loud and keeps it.
- shot-lengths: a clip length different from the previs is ALLOWED (a note, never a block); a previs change must never overwrite a clip whose `durationAuto === false`.
- bin-3d-sets-followups: a set pano's card thumb lives under `thumb:<key>@slice` (`thumbKeyOf`) — never read `thumb:${key}` by hand for display (an old squashed thumb is still saved there on the owner's device). The real set size is ~21 MB (12 MB pano + 500k splat + 2 MB collider); "42 MB" was only a test example.
- `auth.tsx`: `loading` goes false BEFORE `fetchTier` answers — read `planKnown`, never `loading`, before trusting `tier`.
- SECURITY HARDENING (2026-11-27, lock `security-hardening-lock.test.ts`): `net-guard.ts` assertFetchableUrl / guardedFetch
  is THE SSRF check (private targets allowed only off Vercel) — its errors never name the address (logged server-side only).
  It imports node:dns: a file the browser bundles (manifests → registry) must get it through an install hook
  (`provider-utils installServerUrlFetch` set by routing.ts; comfyui.ts server hooks), never an import.
  `auth-guard.ts authBypassAllowed()` = AUTH_GUARD_BYPASS only off Vercel and outside a production build (middleware mirrors it);
  Supabase missing on Vercel = 503. `rate-limit.ts requestUserKey(req)` = per-user bucket from the Bearer `sub` (decoded —
  middleware verified it). `page-session-cookie.ts` = the access token copied to a cookie by auth.tsx, read ONLY by
  middleware's /dev + /observability page gate (signature checked, 30-day expiry grace) — never an API login.
- (bible-durable-fix 2026-11-26) Scene picture notes: `storyboard-doors.setSceneNotes` saves `{ id, text, imageRef? }` only — a note's `imageUrl` is DISPLAY (an old project's data: note, kept in its old concept) and is never saved; a new picture goes through `addPictureNote` (putMediaToBin first). Lock `bible-durable-save-lock.test.ts`.
- BIBLE CARD VERSIONS: a version's number comes from `media.pictureVersions` once written — never from `imageVersions` order (bible-media reorders it on every pick). A take's `entityVersions` is written at MAKE time and never recomputed; a take with no `entityVersions` is "made before versions were recorded", never guessed as current; a recorded take that does not name the entry did not use it.
- storyboard-doors-3: the "+" called `addShotRow`, which ALWAYS appends — the asked place (and, after a scene's last card, the scene) was lost. Insert through `storyboard-doors insertStoryboardShot` (insertShotRowAt). `/api/bible/extract-individuals` still calls Gemini directly (not Studio Bridge `route()`, baseline-listed; usage = a flat guess) — a bridgedev card.
- LTX-RUN-FIX-2: a server cost row refused with the request's token ("JWT expired" after a 5-min job) stays failing in the server's health until the browser saves it AND tells the server (DELETE /api/usage/record) — saving alone left the Bell line red forever.
- shapes-menu: a NEW picture's shape goes through `lib/shape-fit` (never a raw `aspectRatio` straight to the Bridge from a new door) — the trim runs BEFORE putMediaToBin, so the saved picture is the exact shape. An area edit (inpaint) is never fitted (it keeps its source's pixels).
- `project-data-store` PROJECT_DATA_PREFIXES has `st:finish-film:` (Finish the film's record per cut) — a new film-sized key family goes there, never localStorage.
- `rate-limit.ts` fails OPEN when Upstash can't be reached, and LOUD: `speedLimiterAlarm` sends ONE `SPEED_LIMITER_ALARM` line to #app-errors (reports/discord-server `sendErrorReport`) per server instance per `ALARM_EVERY_MS` 6 h; the URL/token never in a log (addresses scrubbed). Lock `speed-limiter-alarm.test.ts`.
- Personal mode keeps scope id 'personal' (not 'anon'): any NEW "is this a cloud account?" check must test
  `isPersonalMode()` too — `userId !== 'anon'` alone sends a personal user to Supabase (which throws there).
- Tests run with NO Supabase vars, so personal mode is ON in vitest unless a test stubs the env (see the lock).
- A `'lora'` Bible entry is never a story entity: any code that walks `bibleEntities` for characters / places / props / names must
  skip it (`findBibleCard` does unless `kinds: ['lora']`). A project LoRA shares names with story cards (the "Orchestra" group).
- ONE TRUTH (GUARD Q2): the job word, the engines a shot can use (incl. the shape check), the wait words, the made size and the video price each have ONE function (`shotJobLabel`, `shotEngines`/`splitByShape`, `waitRuns`→`pastRunsWait`, `takeMadeSize`, `videoCostUsd` via the price door). Never rebuild one — `npm run check:one-truth` (in check:bridge) fails it.
- FIX O1: never rank a shot's engines with `rankModels(…, seg.job …)` — a Storyboard shot's job is its Start from's (`rankShotModels`); there is no 'reference-to-video' Job, Ingredients is filed as text-to-video.
- FIX P1: an engine check for a Start from shot goes through `shotEngines` + the row's OWN `spec.job` (MiniMax H3 Max Reference's Ingredients mode is image-to-video) — never the card's `seg.job` (KC11-7 refused it as "not text to video").
- A fal `reference-to-video` endpoint's optional `start_image_url` / `image_url` is NOT a first frame (Kling 4.0, rerun 5: frame 0 ≠ the picture). A first-frame plan goes to image-to-video only — never mark a reference endpoint's jobs as image-to-video (AD-FIX I1).
- engine-names loose words: a word-subset match alone let "Kling 4.0" pick Kling 4.0 Flash when the full one was missing (one-menu-list-inherit-engines (e)) — the said last word must END the maker's name.
- `bible-actions readBibleEntry` tier = the Story Bible page's own (`castTierOf` + script speakers + on-screen lines; an off-screen person = "no tier (Voice only)") — never "unset" while the Bible shows Principal (KR-6). `line-reads takeNumber` / `takesWords`: takes are said by number (oldest first), never by id.
- KLOTHO-A2: `voiceOnlyIds` / `isVoiceOnly` mean OFF SCREEN (voice, photo or mentioned) — never use them to hide a face; the face asks `offScreenKind` (only 'voice' / 'mentioned' have none).
- KLOTHO-A: never test "is this person a body?" with `isUnseenVoice(name)` alone or a hand list — call `voiceOnlyIds` / `isVoiceOnly` (script presence + the hand switch). `castTierOf` needs `screenLineCounts(...).present` as its 3rd arg, or a silent on-screen lead (the conductor) reads Background.
- `shot-video-plan`: a fal model taking reference pictures AND sound on a card job doesn't exist today (Seedance's reference mode is v2v, which the runner refuses) — never "fix" a test by inventing one in the grid; the lock uses stand-in models.
- **A plain module `Set` is not state.** `readsInFlight` was a Set: the store re-rendered before its entry left and nothing re-rendered after, so "Reading…" stuck until a reload. Anything a component shows must notify (subscribe / a store).
- No TypeScript constructor parameter properties (`constructor(readonly x)`) in files the AD tools reach: the offline MCP server loads them with Node's type stripping and dies (ad-mcp-offline-server test).
- S24 line reads: the first read of a line becomes its selected read; a later read NEVER writes `lineReadPick` (SELECTED rule). Never delete a read when its line changes — `isStale` marks it. fal eleven-v3 has NO style input: never send a tone note. A paid confirm says the card line (engine · provider · characters) — NEVER a price (NO-PRICES lock; S24 once pinned a `voiceUsd` exception by mistake, removed 2026-11-16).
- (2026-11-16) A door that cleans a Bible/heading name its own way lets a twin in (`AMANDA’S` vs `AMANDA'S` = two
  location cards). Use `entity-name-key.ts`; never build `auto-${name.toLowerCase()…}`. A lock test that checks a rule
  with the rule itself can't bite — the shelf's R3 counts places with its own plain fold.
- GPU smoke 2026-11-15: capability-map `LTX_GPU_VARIANT` — the 't2v/i2v' + 'i2v' rows run the TWO-STAGE template ("Two-Stage Template"; research name 'LTX-2.5 local i2v (single stage)' renamed, still accepted as an old name); the real single stage = the ONE `ltx-2.5-text-image-to-video-v2-draft` row ("LTX 2.5 Draft", text or picture, appended surgically to capability-map.data; a 2nd i2v-draft row broke the AD shelf fold limits). Never put parentheses in a GPU card name: engine-names `short` drops them and two rows collide. engine-names: GPU words ("our cloud GPU", "the GPU I rented") narrow `resolveEngine` to your-GPU rows only. ltx-gpu-tools: `gpu-upscale-x2` (ready), `gpu-upscale-x4`, `gpu-refine` (grayed with reasons), size 'x4'.
- A recipe's maker setting (manifest `settings`) runs AFTER the role inputs: a tool/shot value on the same field must go as
  `setting:<key>` (outputSize, workingShortSide, fps, negativePrompt), or the maker default silently wins (maker-recipes).
- Engine words → engine goes through `engine-names.ts` `resolveEngine` ONLY (2026-11-14: two resolvers + three spellings made makeShot refuse the AD's own pick). GPU names live in `capability-map.ts` `LTX_GPU_VARIANT` — one name per row; a rename keeps the old one in `OLD_ENGINE_NAMES`. `rankModels` puts an unlocked GPU row first for video jobs (not DFR) — don't re-sort by price above it.
- `thumb:{ref}@{t}` frames are NOT dropped when `ref` is rewritten (only `thumb:{ref}` is) — vault keys are per take, so a
  key is never rewritten with other pictures; if that ever changes, evict the `@t` frames too.
- Film data (cut, earlier saves, shots) NEVER goes to localStorage (~5 MB for the whole site; a 1000-clip film is ~1.4 MB) —
  use `project-data-store`; await `openProjectData(id)` before reading/comparing it (big-save-lock).
- **A cloud open uses `.maybeSingle()`, never `.single()`** (2026-11-13): no `projects` row yet (first cloud save pending)
  is not an error — `.single()` turned it into "Cannot coerce the result to a single JSON object" in the bell.
- **An upload error retrying can't fix must leave the retry queue** (2026-11-13): a file over the cloud's per-file limit (`TooBigForCloudError`) is dropped from the queue and said once — queued, it looped 5× as a red console error. The local copy stays. Lock: `cloud-file-size-lock.test.ts`.
- `respondWithUsage(result, usage, req, status?)` — the optional status lets an ERROR response still carry its `_usage` +
  ledger row (SHIP R-11: a paid fal job the app couldn't use = 422 + its Usage row).
- **`shot-length-rule.ts` holds the LENGTH LOCK rule** (S3-24, 2026-11-13): video-cell registers `lockedLength` there, segment-store reads it. Never put a function a server route can reach at module load inside a `'use client'` file — the route 500s ("Attempted to call X() from the server"). Lock: `server-no-client-import.test.ts`.
- **An automatic continuity check passes `{ auto: true }`** (H-RT-16, 2026-11-13): `bible-picture.ts checkPictureAgainstCard` and `shot-picture-edit.ts` call it that way; off in Settings = no call. A new automatic call without it is a paid call nobody asked for (`__tests__/ad-no-unasked-paid-calls.test.ts`).
- DFR: the pod's GET /gate/dfr/<id> is 404 on BOTH an old gate ("no such gate call") and a new one ("no such DFR job") —
  only POST /gate/dfr tells profile (503) and busy (409) apart. Ask with POST `{}`.
- DFR's wire `fps` stays 8–60 (stage 1 = 24); 48/96 fps come from `temporal` rounds, never `fps: 96`.
- `providerStore.comfyMachineFor(cfg, url)` = the saved machine (render box / cloud GPU) a link belongs to (by origin) —
  how a token comes back after reload. Never save a GPU token in project data.
- **Settings tabs live in ONE list (`settings-tabs.ts`, H-RUN-60).** SettingsPanel's strip, its one-shot `storytown-settings-tab` (any tab id now) and the AD's `openSettings` read it — never a second label list in the panel.
- **A converted scene's heading is `story-steps.sceneHeadingFor` (H-RUN-16)** — the place said, else a known place the words name (an existing scene's exact heading first, then a Story Bible location), else null: the AD asks; only the hand button keeps `CONVERTED_SCENE_HEADING` for the writer to fill.
- A script import never parses on its own: every door calls `importScreenplayFile` (the Write tab once had its own
  road — no scenes, no title). A materialize with no directing style built 5 shots that the shot list rebuilt into 6
  (H-RUN-53): the style now defaults to `preferredDirectingStyle`. Lock: `script-import-one-door.test.ts`.
- Never write a Story Bible entry's words straight into the store from a feature/AD path: `bible-actions writeEntry` /
  `createEntry` only (two homes for one look = H-BIBLE-TWO-HOMES). A character's look is `profile.text`, not
  `physicalDescription` / `description` (the Writer's Room box used to save "Physical" into `description`).
- H-RUN-103: `startNewProject` posts carried turns with the new project's id (`addTurn(t, p.id)`) — mid-job, a bare addTurn goes to the job's pinned project.
- A text call through `route()` must write Settings → Usage via `usage-recorder.ts` `recordTextUsage(req, …)` (USAGE-BRAIN 2026-11-11): signed-in Usage reads `usage_events`, NOT the `_usage`/header the client sees — the AD brain billed ~$57 invisibly. Guard: `usage-ledger-guard.test.ts`.
- clip-move: never make a card for a copy/duplicate of a made shot (same `assetId` as a carded clip), and run
  `relinkLostCards` BEFORE `cardsMissingForClips` — a lost card is re-pointed, never replaced by a new one.
- A prompt "@mention" never resolves by array position or a second regex: go through `lib/bible-mentions` (mentionsIn /
  mentionWords / mentionReferenceImages). Its last step strips "@Word" only when Word starts with a letter — "@1"/"@2"
  (Image tool reference handles) must survive.
- TAKES RULE (KEEP-5): `keepShotTake(shotId,take)` (shot-picture-edit) = Keep selected — sets `imageRef`, puts every other take in `media.hiddenImageTakes` (schema `ShotMedia`), deletes nothing; `setShotCurrentTake` removes the picked ref from that list (so AD `setShotTake` brings a hidden take back). Never drop refs from `imageVersions` to "keep" one.
- X-Ray marker (owner-approved 2026-11-07): `bin-media.ts` `putMediaToBin` "Media saved to the Bin" (type + size only). Dev-only no-op in production (`@/lib/xray/track`); keep it on a merge.
- API-key and GPU ways of one model are separate rows — never fold them; a maker tool not wired yet is kept as wired:false, never dropped.
- AD-F3: never gate the welcome on `suppressAutoOpen` (it is saved and trips the first time the director ever closes the AD, so no later project got a welcome). The welcome is decided by the project being empty: `welcomeEmptyProject`.
- AD-F1: after deleting script lines, `materializeScenesFromScreenplay` → `reconnectShots` → `foldStrandedShots` must leave the deleted scene's shots alone (they are tied to the gone lines); the fold is only for shots never tied to a line. See coverage/MAP.md.
- `menu-models.ts` ↔ `studio-bridge/grid.ts` is a real circular dependency (menu-models.ts imports `GRID`, grid.ts needs the menu-models builder) — never let BOTH sides import a VALUE from each other at module top level: one top-level `const` calling into the other module while it's still mid-evaluation throws "Cannot access 'X' before initialization" (TDZ), not a normal import error. Fix used: the merge logic (`buildMenuModels` + helpers) lives in its own cycle-free file, `menu-models-builder.ts`, that neither side needs to import back.
- `file-kind.ts` / `bin-import.ts` (AD-T5): `sniffFileKind` decides a file's kind by its first 16 bytes, then MIME,
  name only for text formats; `importFileToBin` is the ONE Bin import (Bin button + AD chat). Never re-inline it in a
  component, and never send an unknown file to `file.text()` (storyi-logo.png was once read as a script).
- Plan numbers: never type a quota/project count in SQL, UI or tests — read `planFor`; 009's seed is generated
  (`planLimitsSeedSql`). Changing plans.ts = paste the new block into 009 (or a new migration) — the test fails until you do.
- Pro storage stops: change `PRO_STORAGE_STOPS` → paste `proStorageSeedSql()` into a new migration AND widen the
  `user_tiers.pro_storage_gb` CHECK (011). Pro is ONE plan — never add another paid plan name for a bigger stop.
- Apply 009 BEFORE shipping the client that sends `is_real`, or every cloud save fails (unknown column).
- Compose docs hold MediaKeys only — `assertDurableKey` refuses blob:/data:/http(s) URLs on every write and on load. Corner pin (`transform.corners`) REPLACES x/y/scale/rotate while set (flips still mirror inside it); flatten draws it via `compose-homography` on a DOC-size scratch. `compose-doc:` keys classify as 'image' in `mediaRole` — the Bin hides them via `isComposePart` (never delete them: a Compose version's recipe → doc → pieces).
- Brushes on a moved/turned/pinned layer must map pointer → layer pixels with `docToLayerPoint` (exact inverse of flatten), never paint in doc pixels.
- Area edits (`shot-picture-edit.ts`): when the model returns a different size, draw the result at FULL w×h clipped to the box — never squeeze the whole result into the box (Part A review, fix in t_6c7e3664).
- Fix-one-part engine: FLUX Fill can't erase — it repaints the whole box from words (run 6: counter → black tables). Default to the instruction editor (`instruct-edit`); `pickedImageEngine('inpaint')` resolves a default even when the user picked nothing, so check the STORED pick before choosing the mask path (t_489e743b).
- Dead chat thread: `story-treatment.ts` and `screenplay-import.ts` both matched grep for `'develop'`, but only a chat
  WRITE (`useAIChatStore…addMessage('develop', …)`) goes nowhere (StoryChat removed). `setExtraction('develop', …)` /
  `developCommitHandler({surface:'develop'})` are the LIVE commit channel — leave them. Grep for the write, not the word.
- Picture prompt settings: never leave a prompt-changing field to the maker's hidden default — send it explicitly and show it.
- checkPictureFix needs the BEFORE picture to catch collateral changes; an after-only check can't know what was lost (t_8897179e).
- Module has side-effects on import — only import once (in sonner.tsx)
- Don't call `toast.error` directly without this wrapper if you want it logged
- `sceneCharacterNames`/`materialize-scenes.ts`'s cast fill is NAME-matched against `BibleEntity.name`
  (case-insensitive). There is NO `background`/`extra` boolean field on `BibleEntity` today — the closest existing
  flag is `castTier` (`src/lib/background-cast.ts`'s `CastTier`, e.g. `'background'`), already set by other Bible
  flows; the scene-cast fill does not touch it, it only decides scene MEMBERSHIP. If the owner wants an
  extra/background badge on the scene's cast chips, read `castTier` from the Bible entity at render time — don't add
  a second flag here. Also: a user who renames a Bible entity away from the script's spelling breaks the
  name-match link on the NEXT re-read (the id itself is never dropped — see `materialize-scenes.ts`'s union merge —
  but a brand-new `auto-<name>` id can be minted alongside it if the rename changes which name the script still says).
- `capability-map.data.ts` is GENERATED: entries added by hand there are silently
- (2026-11-15) Two-Stage Hi-Res's image-to-video job was added in `capability-map.data.ts` by hand: the research JSON in
  ~/StoryTown/research/capability-map is OLDER than the data file (2026-10-16 vs 10-18) — regenerating would drop it AND
  the 1–10 s limits. Fix the research file first (owner/research card).
  LOST on the next `node scripts/build-capability-map.mjs` (the generator reproduces
  only what the research JSON holds). Back any entry you need into a research
  `<group>.json` — e.g. the MAX video models live in `video-max.json` (FLUX 3 Max +
  the MiniMax H3 Max family). The research JSON lives only in ~/StoryTown/research (not in the repo).
- Film Rule −1 (card film-rule-minus-one, 2026-10-30), `beat-extractor.ts`: the establishing
  WIDE must never be `Establish ${sceneHeading}` with `sourceLineIds: []` — a heading is
  prose, never a camera-visible moment. `buildEstablishingShot()` builds it from the
  scene's own opening description lines (fallback: the scene's first action line anywhere;
  no action at all → no establishing shot). `isFilmableShot()` then drops ANY shot (not
  just the establishing one) whose sourceLineIds are empty or cover ONLY non-filmable
  types (scene-heading/transition/character/parenthetical) — don't special-case
  `sourceLineIds: []` as "sorts first" again (removed from `extractShotClusters`' Layer-4
  sort); every surviving shot now has a real line to sort by. A beat tagged `beatType:
  'hook'` still gets `shotFunction: 'establishing'` / `shotType: 'ESTABLISHING'` from
  unrelated logic (`resolveFunction`) — that's fine and can coexist with the real WIDE;
  it is not the bug this rule guards against.
- Card t_8dd0f370 (2026-10-30), `beat-extractor.ts` ~L1652: `dramaticQuestion` must never
  template `beat.subject` blindly — `finalizeBeat()` (~L804) falls back to the literal
  string `'SCENE'` when no real actor drives the beat (`actorCounts` empty), and that
  string is NOT a heading check, it's a sentinel. TRAP: never write `@${beat.subject}`
  into a question without first checking `beat.subject !== 'SCENE' && knownChars.has(...)`
  — else you get "What does @SCENE want?" again. No-subject beats fall back to the
  generic `'What changes here?'`. `findOpposingCharacter()` already excludes `'SCENE'`,
  so the reaction-shot question (`How does @${opponent} respond?`) was already safe.
  Also added `'classical-comedy'` (STYLE_VECTORS/STYLE_LOOK/STYLE_ALIAS_MAP): same
  vector as `'classical'` except higher `reactionBias` + a little more `cutAggression`
  (comedy timing — the reaction IS the punchline) — derived, never a new style grammar.
  `DIRECTING_STYLE_IDS` now exported (`Object.keys(STYLE_VECTORS)`) so other code can
  validate a style id instead of re-listing them.

- `undo/` — one app-wide Ctrl+Z order + AD-step undo (see undo/MAP.md).
- `compose-merge/` — Merge engine (TOOLS-B0): `mergeClips` fg + bg + matte, 8 modes, via ffmpeg.wasm → `merge-video:`/`merge-img:` MediaKey through putMediaToBin (see compose-merge/MAP.md). Separate from `compose-doc` (still-picture layers).
- `compose-grade/` — Grade card's Exact engine (TOOLS-B7): `grade-graph.ts` (pure: settings → 16-bit lutrgb curve + colorchannelmixer + lut3d blend + dither, CRF 10) and `grade-clip.ts` (`gradeClip` via ffmpeg.wasm → `grade-video:` MediaKey through putMediaToBin; `addLutToBin` files a .cube as `lut:`). See compose-grade/MAP.md.
- `storyboard-doors.ts` (storyboard-doors-3, 2026-11-25) — the Storyboard's KEPT hand actions, ONE function each, called by the button AND its AD tool (assistant-director/ad-storyboard-doors): `SCENE_COLORS` + `sceneColorNamed` + `setSceneColor` (scene header dot; None clears the saved colour), `sceneNotesOf` / `setSceneNotes` (header notes → `Scene.notes`; a picture note is saved by `imageRef`, a MediaKey — `addPictureNote` = putMediaToBin + `MediaKey.sceneNote`; a data:/blob: is never saved), `insertStoryboardShot({afterShotId}|{sceneId})` (the "+": `insertShotRowAt` right after the shot), `setShotShape` (card shape menu, ASPECTS, auto/undefined clears), `extractCharactersFromPicture({dataUrl, groupName})` (image editor Extras + top-bar Extract: /api/bible/extract-individuals → `addCharacterBible` per person, name by `findEntryByName` (one name rule, " 2" on a clash) → `persistBibleImage`; throws on a failed call / no people). Lock `storyboard-doors-3-lock.test.ts`.
- `extract-shot-characters.ts` — Job 27: `extractShotCharacters({imageUrl, shotNumber, worldContext})` → (storyboard-doors-3) `extractCharactersFromPicture` → Bible characters, loud toast on failure. Sends `llmKeys: getLLMKeyBag()` (BRIDGE-S5d; the route reads it with `llmKeysFromBody`) — never `googleKey` alone. Called from the image editor top bar (was the VpbShotCard 👤 icon).
- `shotCast` (Step 4b, live Josh-in-the-photo): a shot on TECH LINES takes its people from the lines' presence (present + speaker unless voice); photo / mentioned / memory / voice are never cast — not even as a hand link or by the camera. Names in the words only for shots with no tech lines. `scenes` passed in `project` must carry `techLines`.
- `shotCast(shot, lines, entities, project)` (shot-bible-context.ts; an adapter over `shot-read.ts`): pass `project` (coverage/scenes/shotRows) wherever faces are picked, or the camera is ignored and names in the lines decide (t_f7da2c22, Maya #44). `shotFrameNames` = the row's words: on technical lines with a camera "First frame: … / In the shot: Leo, Witch (comes in)", else "In frame: …"; + "Off frame: …". `cast.inFrame` / `all` = the still (faces sent); `cast.inShot` = the whole shot (row, `cardCastIds` = the card's Cast, the video: `buildShotPackage(…, 'whole-shot')`). `ShotRow.characterIds` is also written by the script read: only `handAddedIds` (tech-lines) are hand links. owner #16: defaults to ONE picture per character (worn look ★ else face else first Cast photo); filenames slugged from character name (`sal.jpg`), collision → `-2` suffix. `shotPeopleLine` / `rowName` / `rowWords` = the shot row's people line and names; `shotFrameNames` is now only the AD's words.
  AD-FIX F4 (KR-15): `offFrame` lists an off-screen person (voiceOnlyIds) only on shots whose tech lines carry them.

- `i18n.tsx` — English/Spanish UI copy; the landing hero describes Story Town as a generative system and the closing CTA addresses creatives.
- `screenplay-export.ts` (AD-E1) — `exportScreenplay(format: 'pdf'|'fdx'|'fountain')`: the ONE screenplay export. File menu (hooks/use-fountain-io) and the AD's `exportScreenplay` both call it. fdx/fountain download a file (returns name + size); pdf opens the print window (`generateScreenplayHtml`, lifted unchanged from the hook). Throws the real reason (no screenplay, bad format).
- `storytown-project.ts` `exportProjectFile()` (AD-E1) — the ONE .storytown export (= `saveStorytownProject({})`); File → Export .storytown and the AD's `exportProject` both call it. `saveStorytownProject` now returns `{fileName, sizeBytes, via: 'save-window'|'download'|'cancelled'}`; a closed save window is `cancelled`, never "Exported". Optional `{onPicker(open|closed)}` hook (AD's "pick where to save it" line).
- A guest's ~63 "do I have a key?" checks all read through `providerStore.getProviderConfig()` — the ONE
  overlay point (KEY-G1c B2). Never special-case `guest-pass-client.ts`'s cached status at a call site;
  change `GUEST_PROVIDER_TO_CONFIG_FIELD` in providerStore.ts instead if a new guest-covered provider needs it.

## LTX GPU tools (2026-11-11)
- `ltx-gpu-tools.ts` — ONE table: clip tool id → recipe (`workflows/<recipe>`), `ready` (smoke PASSED) or grayed `reason`;
  `gpuToolInputs` (the exact size sent: clip /32, x2, Tiled Fusion FullHD/4K/8K), `tiledOutputSize`, `MASTER_KEY`.
  `clip-tools.ts` rows read `gpuToolReady`; the runner is `use-segment-runner.ts runGpuTool`; the AD tool is
  `ad-muybridge-tools.ts runGpuTool`. Lock: `__tests__/ltx-gpu-tools.test.ts`. `gpuSourceTake` = the take a run uses
  (the named one, else the clip's `takeIndex`; never `asset.path`) + its vault key (LTX-11).
  `LTX_RECIPE_SIZE` (GPU smoke 2026-11-15) = each T2V/I2V recipe's OWN final W×H read from its vendored official file
  (two-stage 1920×1088, templates 1280×704, drafts 960×544) — the size list's first row + videoCell's send for a shot
  with no size. Lock: `__tests__/ltx-recipe-size-lock.test.ts`.
  Alpha read-back also looks at the saved matte (`MATTE_EMPTY` / `MATTE_FULL` on its `litShare`): all clear / all solid = fail (LTX-10).
  maker-recipes 2026-11-14: `shortSideCanvas` (ComfyUI's scale-shorter + scale-to-multiple-cover, python rounding) is THE
  resize math (Union `unionStage1` by control type ×2, Motion Track canvas); `workingShort` / `maxFrames` / `fps` = the
  card's size / frame limit (refused, never cut); `restoreOutputSize`; two-stage = final size on the wire (graph halves).
  `motion-track-points.ts` — the editor's paths (smoothPath, ≥ 2 points) → pixel splines for `points_store`.
  Each tool has a `readBack` kind (size · exact-size · alpha · exr16 · sound); `gpuToolMakes` = the W×H + length a run
  makes (said on the menu row, the ask card and the run toast); `gpuReadBackProblems` checks the SAVED file (byte checks
  `proresHasAlpha` / `hasSoundStream` (MP4 sound track or a plain MP3/WAV/OGG/FLAC) / `exrHeader` → `exrZipFacts` +
  `exrZipProblems` for SDR to HDR's EXR zip: ≥1 EXR, all half, W×H, frames = `ltxFrames` (8k+1); key `EXR_KEY`); `takeSeed` = a
  new random seed per take unless pinned (LTX-7). 2.3 tools: `size: 'frame'` (Relight ball / Dub-It two stages,
  `frameInputs`), `'reframe'` (`reframeInputs`, new 16:9 / 2.39:1 shape), `output: 'sound'` (Foley: an MP3 under the
  clip on `freeSoundTrack`; `gpuToolMakes` gives width 0 = no picture, only seconds), `needsWords` (New Lines).
  `clip-tools.ts gpuToolRows / gpuToolsLine / gpuToolsCount` = the AD's GPU listing from the same table.
  `at4k` = the SAME row's 4K size choice (SDR to HDR · 4K → `ltx-sdr-to-hdr-4k`, size 'tiled', exact W×H); `gpuToolSized`
  picks it on outputSize '4K' and REFUSES any other size on such a row (never a silent swap). Slow Motion is grayed: the
  Lightricks LoRA is image-to-video only — it can't slow the director's clip (owner 2026-11-12).
- `draft-finish.ts` (owner GO 2026-11-15) — DRAFT, THEN FINISH: `takeGrade(settings)` = "Draft · 960×544 · 5.0 s" / "Final · …"
  from the take's `Recipe` row (maker-readback `RECIPE_RAN`, written by `madeWithRows` from the GPU's history) + its probed
  `Resolution` (no row / "(asked)" = null); `finishButton` / `finishRefusal` / `finishCarry` (the draft's words + seed + fps) /
  `draftLine` (the AD read-back). The finish = clip tool `finish-hq` (row `fromDraft`) → recipe `ltx-2.5-upscale-2x`, run by
  `runGpuTool` (which refuses a non-draft / no GPU). UI: `components/vpb/DraftFinish.tsx`. Lock: `draft-finish-lock.test.tsx`.
  `takeSize(settings)` = the take's probed W×H + length from its own record (takeGrade + ltx-next-steps read it).
- `ltx-next-steps.ts` (owner GO 2026-11-15, item 18) — `ltxNextSteps(take)` → the "LTX tools ▾" rows: Finish in high quality (Draft only) ·
  4K · HDR · Extend · Long shot (`NEXT_STEPS`, `next: true`), then the other READY GPU tools in CLIP_TOOLS order. `result` =
  `gpuToolMakes` (the runner's own size fn, LTX defaults) from `takeSize`, else the clip's size; none known = no result;
  `gpuToolInputs` throwing (a card's frame limit) = row grayed with that reason. UI: `components/vpb/ltx/LtxToolsButton.tsx`.
- GPU HOLES (2026-11-13, lock `__tests__/gpu-holes-lock.test.ts`): `gpuOutputFiles(spec, outs)` = the ONE rule for which
  GPU output is the take and which the ProRes master (a .mov required ONLY for `prores-alpha`; SDR to HDR = HLG mp4 take +
  EXR zip fetched by name). `takeIdForNumber` / `takeNumberForId` (LTX-11): a take's ID = its saved vault key
  (`durableTakeKeys`); the director's number is resolved once (AD precheck), the runner finds the take by id.
  Trap: `master` is a union — never test `spec.master` alone for "needs a .mov" (that broke every HDR run, LTX-13).
- `style-lora.ts` (LTX-15) — the shot card's Style LoRA slot write, ONE function for the card (SegmentSettings) and the AD
  (setShotSettings / makeSegment / generateVideo): `setShotStyleLora(segId, {lora, strength}, {onGpu, engineName})` →
  `styleLoraPatch` (pure) → `useSegments.update` → read back. `styleLoraEngineOk` = LTX on your GPU (comfyui, never DFR).
  `isStyleLoraFile` = the GPU's style folders (`storytown/`, `LTX/`). 2026-11-19: `'none'` is stored (None beats the project
  default), `null`/'' clears (= the default), `'bible:<id>'` = a project LoRA; the read-back goes through `shotLora`.
- `project-lora.ts` (PROJECT LoRAs, owner 2026-11-19, docs/ad/project-loras.md) — a trained LoRA = a Story Bible entry `type:'lora'`
  (`BibleEntity.lora`: kind, learns = the preset, realPerson, voice, versions, inUse, trigger, useOn; `loraKind`, `loraKindWords`,
  `trainTargetOf` = the studio's target from an entry — the saved kind, so Train more never re-asks). `shotLora(shot, project, pick, onGpu?)` = THE resolver (card, run
  `shotSettings`/`readyShotLora`, job line `takeSettings`, AD read + read-back); `loraSlotOk` (`LORA_SLOT_RECIPES`, pinned to the
  workflows' manifests); `STYLE_LORA_DEFAULT_STRENGTH` 1.0 (Lightricks); actions `createProjectLora` / `setLoraVersion` / `setLoraUse` /
  `keepLoraVersion` / `installLoraVersion` (Pro-gated, read back by id; `createProjectLora(name, kind, answers)` = the training menu's
  and the AD's door, lib/training/lora-kinds.ts); `loraAskFromWords` (AD words → slot value); `loraLines`.
  Lock `project-loras-lock.test.ts`.
- TRAP (shot-mode 2026-11-14): never re-derive a shot's job then `keepModelPick` — that dropped the engine (a silent swap). Derive ON the model (`jobFromInputs` with the pick; client doors via `modeFollowsInputs`, which pins Best available).

- `maker-draft.ts` (UPRES 2026-12-08) — a maker draft's facts as take rows: `makerDraftRows(answer, pick, now)` ('Maker draft',
  'Draft id' / 'Draft cache', 'Draft made', 'Draft engine', 'Draft deployment', 'Draft video input'), `makerDraftOf(settings)`,
  `draftExpiredWords(fact, validDays, engine, now)`. Not `isDraft` (that is the old LTX draft-finish flag).
