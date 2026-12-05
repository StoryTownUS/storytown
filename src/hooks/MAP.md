# `src/hooks` — React hooks + the usage-ledger door

React hooks live here. One file in this folder is deliberately **not** a hook, because it is
also loaded by the headless AD MCP server (plain Node ESM).

## Files (the ones that matter here)
- `use-entity-extraction.ts` — `mergeScriptIntoBible(lines, marks, props)` = THE script → Story Bible merge (add new, prune
  ONLY `rulesMadeAndEmpty` cards nothing points at (`usedEntryIds`) — undoable + a Bell line; then `restoreReadCards`), every name matched / id made by the ONE NAME RULE (lib/entity-name-key). The hook
  runs it 1 s after an edit; the script shelf (`__tests__/script-coherence/shelf.ts`) calls it directly.
- `use-concept-pipeline.ts` `generateShotsForConcept` (wizard "Generate Shot List") — with the script's real lines it runs
  `materializeScenesFromScreenplay` (the ONE shot-building path; script shelf R4); its own per-heading writer is only the
  freeform / no-lines fallback.
- `use-generation-state.ts` — only the start time now (the fake `genProgress` ramp and invented phase words were removed, honest job progress lock). `use-vpb-generation.ts` / `vpb-video-generation.ts` report storyboard pictures/clips to the job list (`sb:` / `sbv:` + row id).
- `screenplay/use-film-spell-check.ts` — Film Check panel state only; the run + save live in `lib/film-check-run.ts` (shared with the AD) and the hook subscribes, so a run the AD started shows here too.
- `use-shot-picture-states.ts` — Standalone hook for deriving shot picture states from
  `project.shotRows` + `media-url-cache`. Returns `ShotImageState[]` with durable media URLs.
  Identity by `shotRowId` (stable UUID), never array index. Read-only: reads project store +
  media-url-cache, writes nothing. Two doors: (1) `use-vpb-generation.ts` uses this for its
  initial hydration (same function, no copy), (2) Muybridge (or any consumer) uses this directly
  — no hidden Storyboard mount needed. Exports `useShotPictureStates(projectId, shotRowIds?)`.
  **Hydration has TWO phases:** Phase 1 reads `imageRef` pointers (or latest `imageVersions`);
  Phase 2 (fallback) scans IDB by key pattern `shot-img:${projectId}:${row.id}` when Phase 1
  finds nothing — restores pictures even when pointers are missing (no behaviour change).
- `usage-events.ts` — **the ONE usage-ledger door, plain `.ts` (NO React, NO `@/lib/auth`).**
  `brainAlarm` names the brain with `plainBrainName` (AD-FIX M1, KC8-5: MODEL_LABELS without "(via …)", else the id made readable — never a raw id in the Bell).
  `loadUsageEvents({userId?,channel?,throwOnError?})` reads events from Supabase else the local
  `usageStore`; `sumProjectSpend(events, projectId, sinceISO?)` sums a project's cost. This is what
  Settings→Usage and the AD project cap BOTH read — one implementation, so the two never drift.
  `brainAlarm(events, alarmUsd, now?)` = today's `AD_BRAIN_TASK` ('assistant-director') rows past the daily alarm →
  the banner line ("The AD has used $X today (alarm $Y) — mostly <model>."), else null. Never blocks work.
- `useUsageData.ts` — on load also fires (background) `usage-outbox` pull + send of cost rows the server couldn't save, re-reading once if any landed. The React hook the Usage panel uses. It **re-exports**
  A failed read sets `error` = `USAGE_READ_ERROR_LINE` (stats null, detail → console.error); Settings → Usage shows it (`usage-read-error`), never "no calls".
  `loadUsageEvents` / `sumProjectSpend` from `usage-events.ts`; it does not define them. External
  callers may import from either name and get the same function.
- `vpb-scene-clear-door.ts` — **the scene image clearer door** (task t_40d0f0dc). Plain `.ts`
  (React-free) so the AD MCP server can import it. `registerSceneImageClearer(clearer)` is called
  by the mounted VPB storyboard; `getSceneImageClearer()` returns it for the AD tool. Signature:
  `(sceneShotIds: string[]) => Promise<{ok:true, cleared:number, shotIds:string[]} | {ok:false, message}>`.
  The same function the SceneHeader Clear button calls — ONE action, TWO doors. Also exports
  `snapshotShotsForUndo(shotStates, shotIds)` (snapshots image/history/activeVersion/status before
  clearing) and `ClearedShotSnapshot` (the undo payload). Ctrl+Z restores from this snapshot.

- `use-vpb-generation.ts` AD-FIX F1: the send's resolution = the size the AD pinned on THIS shot (`shotPictureSizePin`), else the film target.
- `use-vpb-generation.ts` (Step 4c) — the cloud (Studio Bridge) send's `aspectRatio` + `resolution` = `filmPictureSize(chosenEngine,
  outputResolution, shotAspectRatio).send` (image-tools/picture-cell): the engine's closest shape, the same size the card shows.
- `use-vpb-generation.ts` (C15) — a shot's saved size → prompt: `FRAMING_ENUM_TO_OVERRIDE` is built from `lib/coverage/lining.ts`
  (`promptSizeOf`); C18: sizes the compiler has no words for pass `framingWords` = `fillSizeWords(framing, sizeFillOf(shotRow, bibleEntities))`
  (proven sentence, blanks filled) + `framingObjectOnly` (Macro). No object on an Insert/Macro → a warning toast (loud), never invented.
  Coverage staging = `coverageForShot(...).promptText`; its `missingText` → `appToast.info("Shot N: …")` (render goes ahead).
  t_06153ebc: `shotSentRefs(shotId)` (lib/coverage/shot-references) → its refs (background crop FIRST, then each
  in-frame character's Bible picture) go FIRST in `combinedRefs`; `promptLead` is prepended to the prompt ONLY when
  every planned picture resolved; a stale crop is dropped + toasted loudly. MediaKeys resolved via the media vault.
  Same function the card (`ShotBlockingWords`) and the AD's `makeShotPicture` (→ this hook via
  `storytown:make-shot-picture`) read.
  **Hydration now delegates to `useShotPictureStates()` — one function, two doors.**

- `use-shot-sync.ts` — `projectDerivedShots` = THE Storyboard / Muybridge shot feed from project shotRows; Job 3: shots of a
  `Scene.loose` scene (Muybridge Coverage & Blocking) are left out until "Attach to scene".

- `use-auto-script-read.ts` — script-read-on-need: `readScriptNow(trigger)` (`AutoReadTrigger` = save · leave-write ·
  ad-job-end) → `readIfScriptChanged` (lib/technical-script/run, really-changed scenes only, middle tier, asks first).
  The hook (pipeline layout) fires leave-write; ScreenplayEditor's save + use-assistant-director's loop end fire the
  others. script-read-locks (2026-11-30): opening Storyboard / Bible / Coverage is NEVER a trigger (lock 3). NO timer, no store subscription (lock script-read-on-need.test.ts). No UI.
- `use-authorship-capture.ts` — mounted once in the pipeline layout: project / screenplay / AD-message / Muybridge changes →
  KR-1: `setLastAsk(seq, pid)` + `cause: (pid) => … lastAskSeq(pid)` — an ask is a cause only in its own project.
  `Capture` (src/lib/authorship/app/capture.ts) → the record keeper; seals on session end; cloud sync, witness, Bitcoin.
  `runDiff` calls `projectChanged`, `muybridgeChanged(pid, project.muybridgeCut, isOwnMuybridgeWrite(...))` and
  `scriptChanged`; window event `st:muybridge-opened` (LtxEditorMount) → `muybridgeOpened` = baseline.

- `use-pipeline-nav.ts` / `use-navigation.ts` push through `goToPage(router, href)` (page-loader.tsx), the ONE page-go door.

- ai-switch-offer (2026-11-29): `use-generation-actions`, `use-concept-pipeline`, `use-campaign-actions`, `screenplay/use-condense`, `screenplay/use-story-identity` — an AI that can't answer shows the shared pop-up via `lib/llm/brain-offer.ts` `offerFromBody` / `offerFromError` ([Use X] = setSelectedBrain + the same action again), a good answer's `switched` line via `saySwitched`. Inventory: `docs/ai/credit-switch-doors.md`.
## Traps
- Step 9 trap: every paid picture / video door (`generateShotImage`, `generateAllShots`, `generateShotVideo`, `generateAllVideos`) asks `goAheadAnyway` before any send; "all" asks once (`findingsAsked`). `madeFrom` is read at make time, saved by `landShotPicture` only.
- use-authorship-capture: personal mode skips cloudSync always; sendNow (server log) + witnessSeals run only with the
  Story Town account (`serverReachable`, token = `accountToken()`, lib/personal-account) — the local record and the Bitcoin stamp always run. usage-events: personal mode reads the local usageStore, never `usage_events`.
- (Step 3b) The rules' extractor only sees speakers / cued names: never prune by "the rules can't see it" alone — a card
  the AI read made (`fromScriptRead`) or that anything points at must stay. That silent prune ate auto-bill/paige/kay.
- GPU status checks (`/api/providers`) and result downloads send `comfyKeyHeaders()` / `fetchResult` (comfyui-client) —
  without the header a gated GPU reads "unreachable" and its /view result is refused (GPU-APP-FIXES).
- Truth checks 2026-11-11: the storyboard card draws its OWN state (`imageHistory[activeVersion]`, hydrated once) — writing `shotRows.media.imageRef` alone never reaches the screen. The AD's setShotTake also calls `getVpbTakeShower()` (use-auto-save, registered by use-vpb-generation), the same field the card's take buttons set; its read-back reads `getVpbStates().shotStates` by shotRowId.
- Authorship: `syncMuybridgeCut` does NOT bump `project.updatedAt`, and `Capture.projectChanged` skips any change with
  the same updatedAt ("housekeeping") — so Muybridge has its OWN diff (`muybridgeChanged`) with its own load rule (only
  a write by this tab's editor/shot list counts; first sight, project switch, cloud pull, editor open = baseline).
- `use-import-actions.ts` — the new-project wizard's Import Screenplay (StoryDevelopment paste/Upload, ReviewPage's
  pending-text auto-import): `importScreenplay(text)` = `importScreenplayFile(new File([text],'Pasted text'),
  {mode:'replace'})` (lib/screenplay-import, THE one door); `stats` = the importer's own scene/shot count + names read
  from the landed lines (the review screen is only a view of that). No server AI step: `/api/import-screenplay` has no
  caller left (kept — deleting needs the owner's OK). Lock: `script-import-one-door.test.ts`.
- `use-navigation.ts` / `use-pipeline-nav.ts` call `beginPageSwitch(url)` before `router.push` (page-switch
  loader, `components/ui/page-loader.tsx`). Keep it on any new push to a pipeline page.
- **`usage-events.ts` must stay React-free and import-no-`.tsx`.** It is in the import graph of
  `scripts/ad-mcp-server.ts` (via `ad-executor` → `ad-budget`). Node ESM has no load hook for `.tsx`,
  so the moment this file (transitively) imports a React module such as `@/lib/auth`, the server dies
  with `ERR_UNKNOWN_FILE_EXTENSION: ".tsx"` and `ad-mcp-offline-server.test.ts` fails as
  `MCP error -32000: Connection closed`. `useUsageData.ts` (`'use client'`-ish hook importing
  `@/lib/auth`) is exactly the AD must NOT import — reach it only through `usage-events.ts`.
- **Do not duplicate the loader.** If a second copy of `loadUsageEvents`/`sumProjectSpend` is added
  (e.g. inside the hook file), the AD cap and the Usage panel can disagree about spend. Keep the
  single definition in `usage-events.ts` and re-export.
- **`vpb-scene-clear-door.ts` must also stay React-free.** It is imported by the AD MCP server
  (`ad-mcp-server.ts` via `ad-executor` → scene tools). No React, no `.tsx`, no `@/lib/auth`.
  The door is registered by the VPB component (`createSceneImageClearerDoor` in `use-vpb-generation.ts`
  → `registerSceneImageClearer`), and the AD tool calls `getSceneImageClearer()` and refuses loudly
  if null (storyboard not mounted).
- **`vpb-shot-delete-door.ts` — the shot deletion undo door** (task t_33ce648c). Plain `.ts`
  (React-free) so the AD MCP server can import it. Exports `snapshotDeletedShot(shotRow, imageState)`
  which captures a `DeletedShotSnapshot` (full ShotRow + ShotImageState), and `restoreDeletedShot(snapshot, store, shotStatesRef, setShotStateFn)`
  which restores the shot via `store.restoreShotRow()` and updates vpb state by shotRowId. The snapshot is pushed
  to `storyboardUndoStack` in `use-vpb-generation.ts` before the delete fires; Ctrl+Z pops and restores.
  **TRAP (2026-10-26):** snapshot MUST happen before `deleteShotRow` — after the ShotRow is gone from
  the store you can't capture it. Identity by ID (store `shotRow.id`, not `pendingDeleteIndex`).
- **Identity by ID, never array position.** `clearSceneImages` takes `shotRowId[]` (stable UUIDs),
  not indices. A reorder changes `shotIndex` but not `shotRowId` — clearing by ID always hits the
  right shots. The snapshot (`snapshotShotsForUndo`) keys by `shotRowId` too, so Ctrl+Z restores
  the correct state even after a reordering.
- **True after-check uses `shotStatesRef` + `readShotImageUrl`.** `use-vpb-generation.ts` keeps a
  `shotStatesRef` synced to `shotStates` via `useEffect`. After `clearSceneImages()` fires, wait
  one tick (`await new Promise(r => setTimeout(r, 0))`) for React to commit, then call
  `readShotImageUrl(shotRowId)` to read the committed state (not the closure). If `cleared === 0`
  after a yes, return `{ ok:false, message:'Clear did not take — the pictures are still there.' }`.
- `use-autosize-textarea.ts`: textarea fits its text on mount/value/WIDTH change (RO ignores height → no loop).
- use-vpb-generation: faces sent = `shotCast(...,project).inFrame` only; cached @mention face refs (resolvedRefs) of anyone not in frame are dropped (t_f7da2c22, Maya #44).
- use-vpb-generation (durable media, 2026-11-13): a saved `resolvedRefs` entry has no blob: URL (stripped on save by `repository durableJSON`) — the tower read resolves each ref through `shot-ref-resolver refImageUrl` (URL, else its mediaKey from the media store).
- use-vpb-generation: a scene cast member with no spot on the Coverage floor plan refuses the picture (`pictureCastStop`, toast + `storytown:shot-picture-result` ok:false + throw), before the shot-description check (t_15ae9f00).
- **use-vpb-generation: stale background crop BLOCKS the picture** (owner rule 2026-10-30, t_7584dc9e).
  `sent.staleWords === STALE_CROP_WORDS` → `appToast.error` + `storytown:shot-picture-result` {ok:false} + throw (was warning).
  Missing refs (crop/character picture fails to load) → collect ALL missing labels, then BLOCK with one error listing them all
  ("Shot 1D: the picture for JUNE couldn't be loaded — nothing was made."); same shape as castStop/descState stops.
  UI rename: "shot description" → "Prompt Composer" (button label, status text, error messages).
- **use-vpb-generation Step 4 (2026-11-16): `composeForPicture(shotRow.id)` is THE gate** (shot-description/write; the AD's
  makeShotPicture calls it too): package stop → Bell + toast with its fix button + `storytown:shot-picture-result` ok:false + throw,
  NO model call; the Composer runs itself when missing / stale; the paragraph replaces the compiler text. No 'none' path.
- **use-vpb-generation: the take records the model that ANSWERED** (t_88288b47) — `takeModelFromResponse(bridgeData,
  pickedOptions.model)` → spread into `imageVersionMeta`; mismatch = toast + warning on the take. Never write
  `model: bridgeData.model || model?.id` (the asked id posing as proof). Nano Banana Pro = GA `gemini-3-pro-image`;
  the bridge maps any unknown id (incl. retired `-preview`) to Nano Banana 2.
- **BRIDGE-S5d: no hand key list, ever** (t_7b9d3f40). Shot + orbit pictures: the picker (`resolveImageEngine`)
  decides local vs cloud; cloud → `/api/studio-bridge` with `providerKeys: getProviderConfig()`; the ComfyUI road
  (`/api/generate-image`) sends the same whole bag. Never map provider id → ONE `userApiKey`, never post
  `falKey/openaiKey/...` fields. `vpb-video-generation.ts` (VIDEO-GRID 2026-11-11) asks `videoCell` (local → best GPU row, else best
  available), toasts `videoCellLine` before the run, sends `cell.bridgeId`/`modelId`/`send`, toasts `ranAnotherCell`
  — never picks from which key boxes are filled. Pinned by `bridge-s5d-vpb-gen.test.ts`.
- `use-directing-capture.ts` — NOT mounted anywhere (its only host, the Studio, was deleted 2026-11-08; kept for a live room to mount); records the creator's decisions into their own authorship record (`lib/directing-signals.ts`, author-only RLS). Research sharing is opt-in, off by default (Plan tab, migration 010). Never call it silent or training capture.
- `use-fountain-io.ts` — screenplay import + the File menu's PDF/FDX/Fountain buttons; the exports call `lib/screenplay-export` `exportScreenplay(format)` (the AD's door too) and toast the REAL error on failure (AD-E1).
- **use-vpb-generation `landShotPicture(rowId, made)`** (2026-12-02) is the ONE door that lands a made Storyboard picture (new, orbit, Try again):
  `downloadResult` → trim to the exact shape → `putMediaToBin` → the take, all by shot id. `vpb-video-generation` downloads clips the same way.
  A failure is loud (card, red Bell, job list, `storytown:shot-picture-result` ok:false) and the made result waits in
  `components/vpb/made-pending.ts`. `generateShotImage` lands a waiting picture first (no second paid call) unless the director typed a prompt.
- Trap: a late hydration must not wipe `status: 'error'` or `'generating'`. Lock for all of this: `picture-persist-loud.test.tsx`.
