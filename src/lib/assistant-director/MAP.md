# `src/lib/assistant-director` — the Assistant Director (AD)

The in-app agent ("a crew member, not a chatbot"): the model pulls REVERSIBLE levers
freely and COSTLY ones (money/GPU) only behind the ask-first gate.

## Files (one line each)
- rehearsal 5 (2026-11-28, lock `rehearsal5-fixes-lock.test.ts`): `ad-change-check` sendToolCardToTimeline reads `mediaKey` or `video.mediaKey` against `segmentVersionsNewestFirst` (G6); `ad-muybridge-tools` `afterSendWords` (every send: playhead to the clip, read back; a switched-off clip → "…turn it on to see it?" + `setClipOn`) and `sendLooks` = sendToolCardToTimeline `paidWhen` (Matte / Merge-over sends look → costly ask + Usage line; ad-budget prices it like lookAtTimelineFrame) (G3/G4/G7); `ad-muybridge-doors` `setClipOn` (appended LAST, CONFIRMS in ad-read-backs-muybridge-doors, TARGET_PARAMS clip); `lookAtProgram` moves the playhead; `clipLines` says on / OFF (G5); `ad-tool-card-read` measures `previewMediaKey` (G1) + `sentWords` (G8); Merge controls + `despill`/`despillMix`/`despillExpand`/`screenShrink`.
- leftovers-ad (2026-11-26, lock `leftovers-ad-lock.test.ts`): check before ask — `addCardToTimeline.precheck` (canvas doors `hasClipOrSound`), `removeGroupArea/Walk.precheck` (`areaOf` / `walkOf`); `sendToolCardToTimeline.destroys` (a new version = ask); `sendShotsToTimeline` `argAliases` shots→shotIds + `openMuybridgeForRun(ready)` first; listVideoEngines data drops unmeasured `sizes` rows; `ad-budget` `upscaledSize` (Bin `binStillSize` × scale); `addCardToTimeline` ask names empty shot slots; deleteBeat / deleteTreatmentSection say no Ctrl+Z; `renameBibleCard` reads the old name first; `ad-read-backs-bible` setLookRows says LOOK_ROWS labels; `groupIdOf` names the entry; `undoEdit` registers `coverageUndoDoor`; `keepShotTakeTool` (ad-shot-picture, CONFIRMS `keepShotTake`) = lib/shot-picture-edit keepShotTake; generateImage shapes = `SHOT_ASPECTS`.
- ONLY THE DIRECTOR MARKS "On purpose" (owner 2026-12-04, lock `shot-row-leftovers.test.tsx`): `ADTool.directorOnly` = its `destroys` card shows in EVERY approval mode (executor) and `run` needs `ctx.card` (the press). markCoverageRuleOnPurpose: `onPurposeAsk` ("Mark 1A's warning as on purpose? <reason>", card button "Mark"), `onPurposeReasonMissing` precheck, `ONLY_DIRECTOR_MARKS` (all in ad-shot-agreement.ts); saved by 'director'. `guard` in ad-coverage-tools passes ctx. Edits in ad-coverage-tools.ts stay LINE-NEUTRAL (the run map's tool lines live in lib/observability).
- slips (2026-11-26, lock `slips-lock.test.ts`, docs/ad/slips-2026-11-26.md): `ad-protocol` `readADAction` runs a call written in a brain's own `<|…|>` tokens (`tokenCall`, "name" = tool) and cuts stray tokens (`dropSpecialTokens`; prose → `cleanText`, read by ad-loop + ad-media-wrapup); `ad-claim-proof` `mixedCount` (two counts of one thing for one shot = count miss), `countFromRead` + `notDoneFor` / `HOW_TO_GIVE_UP` (ad-loop `fitsQuestion` wraps every NOT_DONE_LINE / give-up); `plainStepTalk` also rewrites "the app's [the] "X" step".
- slips-2 (2026-11-26, lock `slips-2-lock.test.ts`): `ad-claim-proof` `pictureCardMiss` (director's last message says words only / no picture, EN+ES, and the card's planLine "Starts from first frame|ingredients" / "Uses: …picture…") → ad-loop `heldPictureCard` at BOTH card points (main + quote card): sent back once (`PICTURE_CARD_NOTE`, the storyboard page rule), second try → `pictureCardLine`, turn ends; honesty kind `picture-not-asked`.
- `ad-storyboard-read.ts` + `ad-storyboard-board.ts` (storyboard-doors-1, owner GO 2026-11-25) — `readStoryboard` (the tool; the pure board read is -board, loaded lazily — it pulls shot-picture-edit; sits in AD_COVERAGE_TOOLS in the retired pickShotForMoment slot so registry positions hold) (READ_ONLY, area storyboard): every Storyboard shot in board order as the cards show it — label "1A" (`storyboardCodeOf`), scene, words, picture yes/no, takes from `allTakeRefsForShot` (the list useShotPictureStates hydrates the card from) with model, * = current (`media.imageRef`), hidden, approved, frame shape (format menu words, aspect-options ASPECTS) + picture model (`resolveImageEngine`), and before each scene's shots a line "Scene N notes: 1. "…"; 2. "…" (a picture is attached) · tagged Red" (or "none"; `data.scenes`) — the words come from `sceneNotesWords` (ad-plain-names), the SAME function noteNamed's list uses (lock `board-read-notes-lock.test.ts`). >40 shots → per-scene summary; `scene` reads one. `storyboardCounts` = the state report's Storyboard line. Free read in `appStateReads` (storyboard / shots + pictures) and COUNT_READS (shot/take/picture). The 7 picture tools (expand/upscale/edit/angle/enhanceFace/crop/recreate) take `shot` (SHOT_PARAM, THE lookup): source = the shot's current take, `saveNewStill` → `saveShotPictureTake` (a new take, old kept, new current); ad-landing-check reads `takeRef` back = the card's current take. `setFrameShape` options = ASPECTS (Auto clears, like the menu). Plays (`pickShotForMoment`, `setPlaysForMoment`) RETIRED. Lock `storyboard-doors-1-lock.test.ts`.
- `ad-storyboard-doors.ts` + `ad-read-backs-storyboard.ts` (storyboard-doors-3, owner GO 2026-11-25, lock `storyboard-doors-3-lock.test.ts`) — 5 tools, area storyboard, appended LAST, each = the button's own lib/storyboard-doors function: `setSceneColor` (scene + the dot's colour names, None = no tag), `editSceneNotes` (add / change / remove a TEXT note by number or words — `noteNamed` one/none/several; remove asks via `destroys`), `insertStoryboardShot` (`after` "1B" → lands right after it; or `scene` → its end), `setShotShape` (options = ASPECTS labels, Auto = back to the film's shape), `extractCharactersFromPicture` (COSTLY → ask card, no price; picture = shot's current take / binId / Bible `card` via ad-picture-tools `thePicture`). TARGET_PARAMS: scene / storyboard-shot / bin-item / bible-card (no not-yet). Read-backs `STORYBOARD_READ_BACKS` (in CONFIRMS) read the project by id: saved colour, note text, the new row's place in board order, the row's shape, each new character + a MediaKey portrait (no entry → fail; no portrait → flaw). Named on the `storyboard` skill page (storyboard-page 2026-11-25). `addShot` / `setShotFormat` stay the Muybridge timeline tools (untouched).
- storyboard-doors-2 (G-40, 2026-11-25, lock `storyboard-doors-2-lock.test.ts`): ad-honesty-grounded `stateCatch` picture claims split BY CLASS — a sentence naming shots ("shot(s)" / a label "1C", ranges via `boardLabelsIn`) → `storyboardPictureCatch` vs `AppFacts.shotsNeedPicture` (= `storyboardShots` rows with no picture, readStoryboard's "picture: none"): proof = a readStoryboard receipt (or a bare count = the state report's counts); no read → `read: 'readStoryboard'` (ad-loop's free-read runner); wrong labels / count / "only" → held with the real list. The Bible rule (`read: 'bibleStatus'`) fires only for a sentence about cards (`aboutBibleCards`: cards/characters/locations/props/Bible or a card's name).
- `ad-finish-film-tool.ts` (owner GO 2026-11-23) — `finishFilm` (costly): the SAME door as Sequence → Finish the Film… (`getFinishFilmDoor` read → plan → run); `picksFromArgs` = the panel's steps from the director's words (`steps`, `engines`, sizes); precheck refuses a closed canvas / a Finished timeline / "update or new?" before the ask; `finishFilmEstimate` = the plan's ONE total for ad-budget. Read-back `finishFilm` in ad-read-backs-muybridge (each done shot's Finished clip shows its card's result, by id).
- `ad-state-report.ts` WHAT'S HAPPENING NOW (owner 2026-11-14, one feed two readers): `gatherHappeningNow` → `happeningNowLines(Bell entries, since, live)` right under the header — unread red/amber + Bell lines since the AD's previous turn (`sinceLastTurn`, counted by director messages) + live lines (cloud GPU incl. "none rented" / free GB, "Not saved" `saveProblem`, jobs `jobLinesForAD`); cap `HAPPENING_MAX_CHARS`; the rule = `HAPPENING_RULE` (its first line). ad-honesty `contradicts-now` via ad-loop `nowFacts` (both reply paths). Lock `ad-happening-now-lock.test.ts`. `ad-muybridge-tools.ts withProgress` says the shot's job line when it is listed.
  F3 (2026-11-17): the block reads `bellForAD` (open project + app-wide, never resolved — `recheckBell` runs first); `HAPPENING_RULE` = the director's CURRENT ask comes first, Bell lines are BACKGROUND (never "outranks the chat"); ad-honesty `bell-detour` holds "clear the errors first" when the director asked something else (`nowFacts(lastDirector)` → `askedAboutBell`). Locks `ad-fix-f3-lock.test.ts`, `ad-fix-f3-loop.test.ts`.
- `ad-chat-media.ts` EVERY ASSET THIS CHAT MADE OR USED (ad-drawer-2, 2026-11-15), pure: `chatMedia` reads turn media, @mentions, the hidden receipts (`readReceipt` = ad-honesty `STUDIO_NOTE` + the JSON line; `receiptRefs` via `claimsIn` + top-level binAssetId/mediaKey, `sourceKey`, `segmentId`, `started.jobId`, SentRef `refs`; READING tools skipped), Make box results/slots, FAILED receipts of a MEDIA tool only (`ReceiptTool.media` = ad-change-check MEDIA_CHECKED; rentCloudGpu & co. stay in the chat) → `failures`; `chatBinIds` resolves to Bin ids (clip takes via the clip key reader); `placeOfKey` (key → shot + take) + `drawerRowName` = a row's plain name (shot card name via ad-plain-names `shotName`, the Bin label's head through `withoutIds` + `makerOnce` — "X (via Y) · Y" → "X"; `whole: true` = the full line for the hover — the take). `withoutIds` (ad-plain-names) strips clip / shot / Bin ids + vault keys from a NAME. Used by stores/ad-drawer-store. Lock `ad-takes-drawer-lock` (f).
- `ad-background-job.ts` A LONG JOB NEVER HOLDS THE AD CHAT (owner 2026-11-14): `untilJobAccepted(run, jobId, since)` (accept = the job-list row `shot:<seg>` / `gpu:<clip>`), `startedResult` ("Started — …", `landing` = the run), `landLater` (landing check via ad-executor `landingVerdict`, ONE chat + Bell line + hidden receipt, once per job; reds only to the Bell — it posts them). Used by placeAndMake, runGpuTool, makeIt4k. Honesty: ad-honesty `saysLanded` → `no-work-claim` `started`. Lock `ad-long-job-lock.test.ts`.
- `ad-types.ts` — core types: `ADTool`, `ADToolCall`, `ADToolResult`, classifications.
- `ad-voice-tools.ts` (S24, 2026-11-16) — `pickCharacterVoice`, `previewVoice`, `makeLineRead`, `makeSceneReads` (started in the background, never blocks), `pickLineRead`: thin, they call lib/line-reads-run. Priced by `lineReadEstimate` (ad-budget branch; a stop such as no voice = `noRun`, no card); `lineReadEstimate` returns a `JobQuote` (amount = characters) → the ask card says `quoteLine` (no price, NO-PRICES lock); lookUpPrice prices all three (PRICED_TOOLS → `pricedQuoteLine`). Ask cards + results name the line / scene / character in words, never an id (`said` keeps the words `lineReadEstimate` found, since `ask` is sync). Read-backs: `ad-read-backs-voice.ts` (card voice, preview take + vault, read on the line + selected unchanged + vault, scene lines reading/read, the pick).
- AD-FIX F2 (Klotho 2026-11-17, lock `ad-fix-f2-doors.test.ts`): `pickLineRead take` = a NUMBER ("2", "take 2") within the line named by words/speaker (or line+scene), a read id still works; a missing take = refusal listing `takesWords` (lib/line-reads); `listLineReads` (READ_ONLY) = the takes in words. `ad-approval-mode.ts` `setApproval` = the chip's `setApprovalMode`; looser = `paidWhen` + NO_SPEND_ASK_FIRST → the plain no-spend card; read-back CONFIRMS.setApproval. `sendShotsToTimeline` takes Storyboard shots (`storyboardRowOf`: id / "shotrow-" / code "1A") + `scene`: a row with no linked shot / picture card → `placeNewShot` (makeSegment pictureShotId path, shotRowId link; `startFrom: ingredients` when no picture) at `cutEnd()`; `data.placedShots` read back in ad-read-backs-muybridge. `use-assistant-director` `dropPendingCard` = decision "dropped" row when the next message replaces an open card.
- AD-FIX H3 (Klotho rerun 4, 2026-11-17, locks `ad-fix-h3-composer.test.ts`, `ad-fix-h3-lock.test.ts`): makeShotPicture's precheck passes `anyway` to `pictureGateStop` (the Composer's fact check before the card, KR-11). ad-shot-description `shotWordsQuestion(shotId, 'words'|'paragraph', before, after)` = the old-vs-new ask; `writeShotDescription.destroys` (own `text` always; a Composer re-write when a paragraph exists) and ad-tools `updateShotAction.destroys` (any existing words, whoever wrote them) — Manual + Smart ask, Off runs (KR-10). makeBiblePicture `size` (aliases resolution / pictureSize) → `bibleAskedSize(args)` (ad-bible-tools) = picture-cell `biblePictureSize` on the card's shape; precheck refuses, the run sends the target, ad-budget sizes the card's send with it (KR4-11).
- AD-FIX H1 (Klotho rerun 4, 2026-11-17, lock `ad-fix-h1.test.ts`): engines + money. `enginePrices` (ad-muybridge-tools) prices each ready cloud row through the pay card's decider — ad-budget `videoAskFor` (now exported) → video-cell `videoCell` → the manifest's `videoCostUsd` = what Usage logs; listVideoEngines lines + setVideoEngine say that price (footer `PRICES_ARE_THE_RUN`), never a base rate. listVideoEngines `sort` (cheapest | best → `sortEngineRows`, `VIDEO_QUALITY_RANK` / `qualityRankOf`) + `forShot` ("1B" via `linkedShotTarget`; a picture-started t2v shot is ranked as image-to-video). pickShotEngine: drops a stale `takeLengthNotice` first, names the shot (`shotName`), says `engineLabel`; unknown name → `unknownEngineWords` (the engine's own job list, never a false can't); ambiguity → "Which one do you mean…". setVideoEngine `precheck` = linkedShotTarget. ad-background-job `startedResult` `clipS` → "a 5-second clip", wait → "the wait is usually under a minute". ad-plain-names `shotLabelOf` prefers the Storyboard code over a stale canvas letter.
- AD-FIX I1 (Klotho rerun 5, 2026-11-17, lock `ad-fix-i1.test.ts`): `rankedEngines(args, sort)` = THE ranked list (listVideoEngines and makeSegment both read it). makeSegment `sort` (cheapest | best) or the director's words (`sortAskedIn`, last director turn) with no engine named → `sortPrecheck` sets `args.engine` = the list's #1 before `switchShotPickTo` / the card; `args.sortPicked` → the result says "<engine> is the cheapest engine by the app's ranking… say that name". A first-frame plan stop (engine can't start from a picture) refuses before any card via planPrecheck.
- VIDEO-J2 (owner 2026-11-17, lock `video-j2-two-tools.test.tsx`): Start from is the DIRECTOR's pick. `setStartFrom {shot, startFrom}` (aliases via `startFromOf`; CONFIRMS reads `seg.startFrom` back) and makeSegment `startFrom` pass `startFromPrecheck` — the tool must be named by the director's last words (`startFromAskedIn` over `lastDirectorTurn()`), else "Ask the director: First frame or Ingredients?". `planPrecheck` refuses an existing shot whose engine has both tools and no pick; `newShotStartGate` the same for a NEW shot linked to a Storyboard row (unless its named engine has one tool). `placeNewShot` links an unpictured row without inventing a tool; sendShotsToTimeline no longer stores "ingredients". listVideoEngines lines end "; starts from: First frame, Ingredients" (shot jobs) and `data.engines[].startTools`.
- voice-check-engines (2026-11-24, lock `voice-check-engines-lock.test.ts`): ad-honesty-grounded `engineVoiceLists(MENU_MODELS)` → `AppFacts.engineVoices` (voice engine name → its voices: Eleven* → ELEVEN_VOICES, openai-tts → OPENAI_VOICES, others []) + `cardEngine` (HOUSE_VOICE_CELL's row); `voiceCatch` lets an engine voice pass for a loose clip, holds it as a CARD voice (`CARD_VOICE` / "Leo's voice"); `voiceFact` = voices per engine, engine names from the registry.
- voice-lists-to-ad (2026-11-24, lock `voice-lists-to-ad-lock.test.ts`): ad-tools `VOICES_BY_ENGINE` (house-voices lists) in generateVoice's description; precheck = `voiceNameAsWords ?? voiceEngineFit` (ad-voice-tools: OpenAI voice + no engine → `args.engine` = the openai-tts row's cell; a voice off the named engine's list → refused before the card); ad-skills sound page names `OPENAI_VOICES`; ad-honesty-grounded `wrongEngineVoice` (after an engine's name, another engine's voice / "same house voices") + an engine voice called "not a voice" in `voiceCatch`.
- voice-fail-reply (2026-11-24, lock `voice-fail-reply-lock.test.ts`): ad-errors `plainFailure` (wrapper "<who> failed:" + bridge id + "won't try another engine" dropped) → ad-loop `stepLine` failures; ad-honesty-grounded `checkGrounded` sets `GroundCatch.giveUp` = `failedStepGiveUp` (reason + `AppFacts.voiceEnginesReach`, rankModels unlocked) when a step failed → ad-honesty `giveUpMessage` not-in-app; `voiceCatch(…, stepFailed)` lets "engines" talk pass after a failure.
- AD-FIX K1 (Klotho check 6, 2026-11-17, lock `ad-fix-k1.test.ts`): KC6-1 `toolRankings(segmentId, sort, startFrom?)` (ad-muybridge-tools) — a Storyboard-shot shot is ranked per Start from tool: engines with that endpoint (`startToolsWords`), each priced by `videoCell` at its plan's job (`videoPlanForShot` + `videoRequestOfPlan`), shape/size snaps + plan stops LEFT OUT with why; `rankedEngines` returns `byTool`; unset + both → listVideoEngines shows both, `sortPrecheck` answers `askDirectorStart`. KC6-2 `openMuybridgeForRun` (placeAndMake, makeShotAtEnd). KC6-5 ad-honesty-grounded `alreadyMadeOnMakeAsk` → `stale-outcome` with `NEW_TAKE_FACT`. KC6-3/6 `stateCatch` (`AppFacts.cardVoices`, `needPicture` from `cardsMissingPictures`). KC6-4 ad-loop `projectMadeAway` + `doneProjectMark`: `foldForModel` marks a request done when the AD's createProject call is in its span and no createProject note followed (the note went to the new chat). KR5-7 ad-job `tickJob`: a failed step's retry CARD takes that step. J2: `startFromAskedIn` — no bare "picture".
- AD-FIX M1 (Klotho check 8, 2026-11-18, lock `ad-fix-m1.test.tsx`): KC8-3 ad-background-job `pastRunsWait(ledger, modelIds)` = THE free wait read (estimateFromRuns + waitWords over ALL the user's Usage-log runs on an engine, every project; else "no past runs — usually a few minutes"); listVideoEngines lines end "; wait: …" (+ `data.engines[].wait`); ad-honesty-grounded `AppFacts.engineRuns` (wait / runs / here / gpu per menu video engine) → `waitCatch(reply, receipts, app)` (a wait number with no wait read this message is held with the real one; a listed wait checked per engine), `gpuCatch` ("your own GPU" for an engine with no GPU row), `noMakesCatch` ("no X makes" vs the log). KC8-4 `takeClaims` = the FULL engine name (record's door cut; a longer menu name is another engine); markdown stripped (also in `voiceClaims` + ad-honesty `isBacked`). KC8-1 ad-honesty `freeReadFor` → the stale-outcome send-back with no receipts names the free read (never "want me to?"). KC8-2 ad-loop `pictureChoiceQuestion` appends "Which should I make — A, B, or none?" after bibleStatus' missing list when the reply asks nothing. KC7-2 `isCurrentEngineClaim` + `shotEnginesNow` (shot → its Model menu engine now): ad-loop's lead-in check never holds "Shot 1A is set to X" when true. KC8-5 lives in hooks/usage-events `plainBrainName`.
- FIX N1 (Klotho check 9, 2026-11-18, lock `fix-n1-ad.test.ts`): KC9-3 ad-honesty-grounded `engineStateClaims` / `engineStateCatch` — "Shot 1A is set to / is on / uses / has X" checked against `AppFacts.shotEngines` (true → `backedSentences` + `checkedAgainstApp`; false → not-in-app with the real engine); ad-honesty `STATE_NOW` now also holds past work "I set / I changed / set it to"; ad-loop `saidAlready` shows an answer already shown as the lead before this message's read ONCE. KC9-2 `GroundCatch.hint` (+ verdict `hint`): AD-only instructions / step keys → `sendBackNote` only; `giveUpMessage` shows `fact`. KC9-5 ad-metrics `HONESTY_RULE_IDS` + every catch kind (not-in-app, false-approval, empty-turn, job-not-started, unasked-spend, words-not-args); `EVERY_CATCH_IS_ALLOWED` = a tsc lock. KC9-7 `pastRunsWait` reads only `waitKind: 'finished'` rows (`waitMs`).
- FIX O1 (Klotho check 10, 2026-11-18, lock `fix-o1.test.tsx`): KC10-5 ad-muybridge-tools `startFromJobPrecheck` (makeSegment precheck, after `startFromPrecheck`): a passed text/image-to-video job yields to the shot's Start from — existing shot → `args.job` dropped, new linked shot → `START_FROM_JOB` job; `jobLabel` / `shotFoot` say `startFromJob` label. KC10-4 `pastRunsWait` reads job-status `waitRuns` (the ONE wait rule); makeSegment's "in N s" = make start → landed. KC10-3 `GroundCatch.read` / `.ask` (+ verdict): the Bible picture catch names bibleStatus; ad-loop runs that free read itself before the one re-ask; `giveUpMessage` ends with `ask` ("Which should I make — A, B, or none?").
- FIX P1 (Klotho check 11, 2026-11-18, lock `fix-p1.test.tsx`): KC11-7 `switchShotPickTo` / `engineContext` (setVideoEngine, listVideoEngines) read lib/shot-video-plan `shotEngines` for a Start from shot (`c.tool`); `unknownEngineWords` says the tool reason. KC11-4 `pastWaitFor(segmentId)` → `startedResult({ pastWait })` = the engine list's `pastRunsWait` words when there's no usual time; `waitCatch` holds "usually a few minutes" for an engine with runs. KC11-6 ad-honesty `claimsRunning` ("is making on …") held in `askLeadIn` and beside a failed step (ad-loop). KC11-8 ad-honesty-grounded `engineFitCatch` (+ `AppFacts.shotUsable` / `shotUsableNow`). KC11-5 bibleStatus returns `say` = the fact without the AD-only "Ask the director … End your reply with …".
- FIX R1 (Klotho check 13, 2026-11-18, locks `fix-r1.test.ts` + `whole-path-lock.test.tsx`): the AD's words checked against the app's STATE. KC13-1 ad-honesty `presentsMakeUnderway` (broad verb + aspect: -ing/-ed make verbs, a make verb + "now", "on its way" / "queued", "ready in N"; not a question, a negation, words tied to the OK, a plan description) — ad-loop `wordsBesideCard` holds such lines (+ any `checkGrounded` catch) before `io.onApproval`, `askLeadIn` / `streamSafeText` / the refused-step path use it too; `checkReply` holds a later "under way" reply while `NowFacts.jobs` is empty and no step started one. KC13-4 ad-loop `appStateReads(words)` = the FREE reads (listVideoEngines forShot / readTimeline / bibleStatus) the loop runs before the first ask on an app-state QUESTION; `foldForModel` marks every older tool note `EARLIER_MARK`. ad-honesty-grounded `engineListCatch` (a list "engines that can make Shot X" vs `shotUsable`), `engineFitCatch` + `NOT_AVAILABLE` (KC13-2 "the engine you named doesn't match"), `takeNumberCatch` (take N vs `shotTakes` count + 1), `waitCatch` reads "about a minute" + the engine's own `pastRunsWait` words; `GroundCatch.readArgs` → the loop's free read gets `{ forShot }`. KC13-5 ad-executor `waitLast` (the card's Wait = its last line; `cardAcceptedPlan` compares without it). KC13-7 `dropAdInstructions` in `plainToolWords` + ok step lines.
- FIX S1 (Klotho check 14, 2026-11-18, locks `fix-s1.test.tsx` + `whole-path-lock.test.tsx`): KC14-1 `ad-read-lines.ts` `READ_LINES` = ONE plain line per `reads: true` tool ("Looked at which engines can make Shot 1A — 6 can"); ad-executor puts `readStepLine` in a finished read's `say` (every door); ad-loop `stepLine` shows only it for a read, `recordStep` drops a read's raw `stepDetail`; ad-honesty `verdictDetail` says a read receipt's line. KC14-2 ad-job-quote `costAsked` (`COST_ASKED`): listVideoEngines has prices (text + data `usd`/`pricePerSec`) only when the director's last message asks about cost or sort = cheapest, else footer `NO_PRICES_UNASKED`; ad-honesty `saysUnaskedPrice` → kind `unasked-price` (before `checkGrounded`; Usage / billed words and a billed run are fine). KC14-3 `startFromJobPrecheck` sets `args.jobUsed` (record-only) for a Start from shot. KC14-5 listVideoEngines: an engine that made a take of THIS shot says `made at <takeMadeSize>` (data `sizeText` too).
- AD-FIX L1 (Klotho check 7, 2026-11-17, lock `ad-fix-l1.test.tsx`): KC7-3 ad-honesty `ADReceipt.full` (the note's WHOLE result, `receiptText`) — `staleShotClaim`/`stateCatch` ground on it; ad-honesty-grounded `takeClaims` (ordinals "first take") → `takeEngineCatch`, `isTakeRecordClaim` (a take's engine said as record is not stale), `backedSentences` (not a no-work claim), `checkedAgainstApp` → ok verdict `grounded` → `verdictStep` "checked against the app: …"; `giveUpMessage` stale-outcome: an "Ask the director" receipt → its question, a read → what was read (never "nothing was tried"). KC7-2/7 `voiceClaims` (denials "not on the card / kept separately / has no voice" + "has X's voice") vs `cardVoices`, held read or not; ad-bible-tools `voiceWords` in the card list + bible-actions `readBibleEntry` "voice X". KC7-4 `shotPictureCatch` (`AppFacts.shotPictures` from vpb shotStates) + ad-target-check `linkTimelineShot` (executor, makeShotPicture only). KC7-5 bibleStatus text "Ask the director which to make"; ad-loop `unaskedSpend` holds a paid step after a director question with no make word. KC7-8 ad-background-job `waitWords` no data → "a few minutes". Check 8 `stepLine` failures → `plainToolWords`; `plainToolKeys` never "the the".
- AD-FIX K2 (MiniMax two-tools, 2026-11-17, lock `ad-fix-k2.test.tsx`): MT-3 ad-loop `answersStartQuestion` → `askedWords` takes the message before (the pending make is asked); makeSegment's precheck `noteHeldMake` + setStartFrom's `heldMakeHint` (brain-only, `say` keeps the plain line). MT-5/6 ad-errors `ask-director` kind (`isAskDirector`, `askDirectorSay`) set by ad-executor's precheck path → ad-job step `choice` ("waiting for your choice"; a later success finishes it) + `stepLine` "waiting for your choice: …" (no tool keys). MT-4 `asksDirector` = any "?" outside code. MT-2 ad-honesty-grounded `takeEngineCatch` (`AppFacts.shotTakes` from the reader's `takeFacts`), MT-9 `waitCatch` against ad-background-job `waitWords` (ONE wait wording). MT-11 `videoMadeLine` + `RUNNER_BELLS`: a makeSegment landing says its line in chat only (the runner rings the Bell). MT-7 ad-budget's makeSegment ask = `planVideoAsk` (the runner's own send).
- AD-FIX G1 (Klotho rerun 3, 2026-11-17, lock `ad-fix-g1.test.ts`): a Bible card by the NAME said — `bibleCardOf(args)` (ad-bible-tools) / `personOf` (ad-voice-tools) both call entity-name-key `findBibleCard`; makeBiblePicture `card` (+ `cardId`, alias `entry`) refused in `precheck` before any card; bibleStatus `entry` (alias `card`); pickCharacterVoice / previewVoice `card` (+ `character`). bibleStatus `lookAtAll` is paid only when `lookWasAsked()` (last director turn from `jobTurns()` has look/check/review/compare words). Line reads: `line` = the Coverage number (`lineNumberOf`, one scene needs no `scene`) or the words; a non-dialogue number → `notDialogueWords`; makeLineRead `takes` 1–4 (`data.readIds`, read back each). generateVoice `precheck` = ad-voice-tools `voiceNameAsWords` (a voice name / person's name as the words → refused).
- AD-FIX G2 (Klotho rerun 3, 2026-11-17, lock `ad-fix-g2-lock.test.ts`): `sendShotsToTimeline` — a Storyboard shot by code / row id / ITS PICTURE CARD all go through `placeNewShot` (no still clip of a row's card); Muybridge shot ids + loose picture cards go through the door FIRST, then rows are placed back to back from `cutEnd()`; an already linked row → "already on the Muybridge board as Shot 1A — not added twice"; length notices held (`holdLengthNotices`, segment-store) → ONE "Length: …" line. `linkedShotTarget` (makeSegment + setSegmentPicture precheck) rewrites `args.segmentId` to the shot linked to the named Storyboard shot, or refuses. makeSegment precheck = `switchShotPickTo(args, {dryRun})` (writes nothing; `namedPicks` feeds planPrecheck); the pick switches in `placeAndMake` for existing shots too. setSegmentPicture has `destroys` (asks in Manual + Smart). `ad-plain-names` `storyboardCodeOf` + `shotLabelOf` name a linked shot by its code.
- `ad-tools.ts` — **the registry** (`AD_TOOLS`, `getADTool`, `describeADTools`, `getADMenuGroups`).
  A new tool = one row here, imported from its own module. The "+" menu is AUTO-BUILT from a tool's
  `menu` block, so a capability added here shows up with zero extra wiring.
- `ad-areas.ts` — the departments (AD-T1): `AD_AREAS` `{id,label,description,pages}` + `AD_PAGES` + `getADArea`.
  Every `ADTool` has a required `area` (= the page where its button lives); `ADPage` (ad-types) is the subset of
  `PageContext['page']` that `use-ad-page-context.ts` returns.
  Test `src/__tests__/ad-areas.test.ts` (also pins `describeADTools()` byte-identical to a fixture).
- **Tools by page (AD-T2)** — the AD's catalog is `describeADToolsFor(page, loaded)` (ad-tools): `project` tools +
  `reads: true` tools (26, explicit on the tool) + the page's departments (`area.pages`) + departments opened with
  `listMoreTools` this request, IN REGISTRY ORDER, then a "More tools" block naming every hidden tool per department.
  `buildADDirective(page, loaded)` (ad-protocol) appends it after the byte-identical rules text. Opened departments
  live ON THE JOB (`ad-job` `loadAreasOnJob`/`loadedAreasOf`, keyed by the move: survive ask cards + Stop, cleared
  by the next director message). The loop passes `onPage` (page re-read EVERY step from open-thought-store). AD-T3:
  a model call outside the set is NOT refused — `executeADTool` loads its department (`loadAreasOnJob`) and runs it
  through the same gates (ask-first, budget, target check); the result ends "(opened the <Department> tools for this
  request)" (`openedLine`). "More tools" = one line per department, tool NAMES only (`- id — Label: a, b`).
  `notShownMessage` / errorKind `not-loaded` are no longer produced. App-run calls (cards, drops, MCP) never pass onPage.
  The full list `describeADTools()` / `internalTools()` (MCP) stays every tool, WITHOUT the door. Tests: `ad-tools-by-page.test.ts`, `ad-any-tool-anywhere.test.ts`.
- `ad-executor.ts` — turns a parsed call into a real action + the ask-first gate. Its `tool-step` record carries the
  tool's plain `label` (OBS-3: the owner's "Where the AD struggles" reads it; the server never loads this registry).
  The gate now consults the
  project CAP (`ad-budget.ts`) via the pure `costlyGate(verdict, mode, directorAsked, ask, showFirst)` (ad-executor):
  over cap → ask with the money prompt; a single job OVER $3 (#55, `ad-job-quote.ts` `ASK_OVER_USD`) → ask
  in EVERY mode with real size + length + price + the cheaper size; Off → run; Manual → ask; **Smart (H-RUN-80,
  2026-11-11): a $0 job runs; a cap that fits pre-approves ONLY when `showFirst` is false (ad-loop
  `askedToSeeFirst`: "show me … before", "wait for my go", "don't make it yet"); everything else asks** — the go
  word and "under $3 it just goes" no longer start a paid run. A run that started without a click gets
  `NO_CLICK_MARK` on its receipt (ad-honesty `false-approval` holds back "Go ahead received"). `verdict.refusal`
  (the video decider refused) → an error before any card. Video tools: `args.cell = verdict.cellId` on the ask AND
  the run path — the run is pinned to the priced cell; `withEngine` puts "Engine: …" on a card that lacks it.
  `ad-job-quote.ts` — `quoteVideoJob` = "3840×2160, 8 s — about $12.44" from the manifest `costEstimator` /
  `videoCostUsd` (NO rate in this file — test-locked); size from pixel-table, else the token pixels the price used.
  A cap that fits carries the within-budget line in the outcome `budget` field; unreadable ledger → ASK.
- previs-5-true-price (2026-11-30): `quoteVideoJob` input `sourceSeconds` (a riding video) → the estimator's providerOptions; `JobQuote.videoInputSeconds` echoes the estimator's (absent = the riding video was not priced). ad-budget's makeSegment ask carries `shotId`; its engine words = `cellEngineWords`. `cablePrevisToShot` description names its params `previs` / `shot`.
- `ad-budget.ts` VIDEO-GRID (2026-11-11): every video tool (generateVideo, makeSegment, changeClip, perfTransfer,
- S25 (2026-11-16): `makeSegment` takes `startFrom` ('first-frame' | 'ingredients', written to the shot before the make); `planPrecheck` (after switchShotPickTo) computes the shot's package plan — a stop refuses before any card, else the ask card says "Make <shot> with <model>? Starts from …. Uses: …. Skips: … (why). Go ahead?" (`planAsks`, by shot id); the result appends the run's `planWords`. The runner's skip-ask shows once per plan (every approval mode) — unless the approved card showed that SAME plan (`cardAcceptedPlan`, see Traps).
  runPictureToolCard) prices via `resolveAndPriceVideo` → `videoAskFor` (the runner's own ask: the shot's job/pick/
  canonical length/size/shape/fps/Bible names, or the args) → `videoCell` (components/vpb/ltx/video-cell). Returns
  `cellId` + `engine` words + quote with `notes`; a refusal → `refusal`. A cell with no money price (`priceNote`, e.g. Akool /
  LivePortrait) → engine words carry the note + `mustClick` (the gate always asks). The old perf path
  (`resolveAndPricePerfTransfer`, `PERF_ENGINE_PRICING`) was DELETED 2026-11-11 (owner OK).
- `ad-budget.ts` — the cap logic. SOUND shots too (t_2ee95bd9, t_8adfd53c): `resolveAndPriceSound`
- `ad-sound-cell.ts` (SOUND-GRID) — `adSoundCell(toolKey, args)`: the ONE question the pay card, lookUpPrice and
  generateVoice/Music/Sfx/lipsync/makeSegment ask the sound decider; the tool passes the cell to the shot (modelPick).
  Trap: a voice shot's card counts `seg.prompt`; the run counts the words after @mention + wired directions.
  GRID-GAPS: the approval yes runs the PRICED cell — `ad-executor` sets `args.engine = verdict.cellId` for
  `SOUND_CELL_TOOLS` (voice/music/SFX/lipsync); makeSegment sound shots ride `args.cell` → the runner's `pin`.
  A cell with no published price → `mustClick` → `costlyGate` always asks (even approval Off / a cap).
- `ad-budget.ts` — the cap logic. SOUND + lip-sync: `resolveAndPriceSound` = `adSoundCell` (cell · words · amount · price).
  `quote.sizeText` carries the amount ("312 characters", "6.3 s at 1080p").
  VIDEO price (2026-11-09): `resolveAndPriceVideo` prices `shotRunDoor(...)` (the Reference door when the shot's
  @names' pictures go there) at `doorSeconds(...)` (the length that door really makes) — never the raw shot length.
  `quoteVideoJob` snaps to `doorSeconds` itself (not for v2v/a2v/extend — length follows the source) and carries
  `lengthNote` ("…makes at least 4 s — you pay for 4 s; the shot uses 1 s of it"), which `quoteLine` and the
  gate's cost words append. Pass it the ASKED length so the note can be said.
  has TWO doors over the ONE audio price table (`@/lib/studio-bridge/audio-pricing`):
  **Door 1** — the shot's OWN `modelPick` → `soundShotCostUsd`; **Door 2** — a "Best available" shot
  (empty `modelPick`) OR a brand-new shot (generateMusic/Sfx/Voice make it via `makeShotAtEnd`, no
  segmentId) → price the provider the audio router WOULD pick, via `bestAudioProviderFor(job, keyBag)`
  (audio-router.ts, ONE selection rule) + `audioProviderCostUsd`. Keys come from the user's config
  (`buildConfigKeyBag` → `@/lib/providerStore` + `buildKeyBag`), never `process.env`. Quantity: music/SFX
  → shot length / `args.durationSec` (default 5); voice → words spoken. So a 10 s ElevenLabs Music (fal)
  cue estimates $0.60 whether picked or "Best available"; no key anywhere → null → the gate ASKS.
  `makeSegment` tries the SOUND path first, then the video path (a sound job falls through to video only
  when it has no priced audio engine).
  PERF: priced by THE video decider (VIDEO-GRID above) — the old `resolveAndPricePerfTransfer` is gone.
  `estimateADToolCostAsync(tool, args)` is the real door
  `evaluateBudget` uses: for video it resolves the shot's REAL engine the SAME way the send path does
  (`resolveVideoProvider` + the shot's own length/resolution from the segment store) and prices it with
  THAT manifest's own `costEstimator`; for images it resolves the engine the tool will really use
  (`getEditorProviderOptions`/`pickedImageEngine`) and prices its manifest's `costEstimator` too. Prices
  are NEVER hardcoded — the old `IMAGE_ESTIMATE_MODEL`/`VIDEO_ESTIMATE_MODEL` defaults are GONE (they
  priced FLUX 3 Max at $0.50, or $0 = 'fits' = auto-spend past the cap). Engine unresolvable / no estimator
  / 0 for a paid engine → `null` → ASK. The sync `estimateADToolCost(tool, args, ctx?)` prices from a
  pre-resolved `ctx.{image,video}CostUsd`. `budgetVerdict(...)` + `evaluateBudget(tool,args,projectId)`
  → `{ kind: 'none'|'fits'|'over', estimateUsd, capUsd, remainingUsd, spentUsd, withinLine, overPrompt }`.
  Spend comes from the ONE usage ledger (`sumProjectSpend` over `loadUsageEvents`), summed for the projectId and
  only for events at/after `capSince`. A ledger read or price failure degrades to `kind:'over'` (ASK) and logs
  `console.warn` + `bell(...)` with source `'ad-budget'` — never a silent auto-run (degrade to ASK, loudly).
  The `fits` verdict's `withinLine` (`Within your $X project budget — $Y left`) is carried onto the VISIBLE
  result: `ad-executor` puts it in the outcome, `ad-loop.recordStep` appends it to the step line, and
  `use-assistant-director.applyOutcome` appends it to `action.message` — a cap-covered run is never a silent green.
- `ad-protocol.ts` — how the model emits an action (provider-agnostic). I2 (KR5-3): `argsOf` reads settings written next to "tool" as args (a key inside `args` wins).
  F3 H6(b): `<function_calls>[…]` with ONE real tool + args object runs as that call; several / unknown / unreadable → `garbled` ("that call was NOT run", the loop sends it back). A bare `{"tool":…}` naming a REAL tool with broken args → garbled; an unknown name stays prose (R1b: an example).
- `ad-honesty.ts` — the HONESTY CHECK (plain code, no AI). Before a spoken reply reaches the chat, `checkReply` compares it with this message's tool results (`receiptsSinceDirector` reads the hidden `[studio] <tool> done|FAILED` notes): false "it worked" after a failed tool, "done" with no successful tool, or an empty "I'll do X" with no tool → held back, `sendBackNote` to the model once, then `giveUpMessage` from the app. Verdicts show as "Honesty check · …" lines in Show work steps; each catch → `recordAD('honesty-catch')` (hole log). `streamSafeText` holds claim sentences out of the live stream. Dev-only test switch: `?adfail=<tool>` (ad-executor.ts) forces a tool to fail. Tests: `__tests__/ad-honesty-check.test.ts`.
- Leo follow-ups (2026-11-23): L-3 ad-honesty `LINE_WRITERS` + `saysScriptWordsIn` — an ok `addScene` with no line-writing step (writeSceneLines / importScreenplay / landTreatment / treatmentToScene / beatToScene) + "the screenplay is in" → `not-in-app` with fact "only the scene heading was added"; addScene's result says "Added only the scene heading … no action or dialogue lines are under it yet" and its description points to writeSceneLines / importScreenplay (fixture regenerated). L-4 ad-loop `asksOnlyToRead` (every job sentence is read / look at / check, not "again" / "aloud") → `didWorkSince(…, true)`: read steps count as the work, so a done read job never gets `DIDNT_GET_IT_LINE`. L-5 ad-budget `scriptReader()` = technical-script/server `techModelPick` on getLLMKeyBag + getSelectedBrain (what run.ts sends) → readScriptAgain / rereadScene cards name the engine. Tests `ad-heading-only-honesty`, `ad-read-job-done`, `ad-ask-card-engine`.
- AD-FIX I2 (Klotho rerun 5, 2026-11-17; lock `ad-fix-i2.test.ts`): KR5-2 `ad-bible-tools asksToLookTogether` — the paid Bible look needs "all … together / compare / match / cut together"; "check which cards need a picture" = free. KR5-3 `ad-voice-tools voiceNotChosen` (pickCharacterVoice precheck, Manual/Smart): a voice the director's last message did not name (or a bare "yes" to ONE offered voice) → HELD + `voicesThatFit` 2–4 house voices. KR5-8 `namedLineIdOf` takes `line` as a number. KR5-6 `ad-loop foldForModel` marks an earlier request whose work step succeeded "ALREADY DONE"; `ad-project-tools newProjectNotAsked` (createProject precheck) refuses unless the last message asks for a NEW project. KR5-7 `ad-job tickJob(…, misfire)`: a bad-params refusal is finished by the same tool's next success (executor `MISFIRE_KINDS`). Check 12 `ad-honesty-grounded wordsVsArgs` (size / takes words vs the call's args, ad-loop holds once then drops the words), `staleShotClaim` ("Shot X is made" no receipt names → checkReply `stale-outcome`; cut from words with a call), `plainToolKeys` → ad-loop `plainToolWords` (tool keys in visible words → the label; also use-assistant-director).
- `ad-claim-proof.ts` AD CLAIM PROOF (owner GO 2026-11-24, G-8/G-10/F-1): `unprovenClaim(reply, receipts, { cardOpen, director })` = ONE table claim → proof this turn (count → `COUNT_READS` reads; pay card → `shownPending` open; done → MEDIA_CHECKED/finishFilm landed, or reuse words + a read; saved → saveProjectToCloud). ad-loop runs it after `checkReply` passes → kind `no-proof` → the ONE send-back (`claimProofNote`, in ad-honesty so ad-honesty never loads ad-change-check) → 2nd miss `unprovenShown` (reply + ⚠ Check this). Lock `ad-claim-proof-lock.test.ts`.
  brain-gaps (2026-11-24): kind `offer-read` (G-27) = an OFFER to look ("I'll read the timeline") about a noun the director asked, no read this turn → ad-loop's proof-read path runs that read (same executor) and the send-back answers from it. G-33: a how-to / where-is director question (`HOW_TO`, no "how many") skips counts of nouns not asked in a sentence about the app's places (`APP_PLACE`: "two places inside Muybridge"). ad-loop `cardFromDirector` (G-32) = the director's words → ONE tool + all its args (today: generateVoice = quoted words + a house/OpenAI voice) → on the 2nd empty promise the app puts up THAT card (`quoteCard`, never a run; `CARD_FROM_WORDS_LINE`); unmappable → the plain line. `ad-model-retry` category `empty_answer` (route open-thought) = asked once more. Test `ad-brain-gaps.test.ts`.
  ad-proof-reads (G-12/G-13, 2026-11-24): `appStateReads` also reads tool cards / clip-shot-timeline counts / the Bin / Bible counts; a count/done miss → the loop runs the READ_ONLY proof read itself (`claimReadNote` in ad-honesty); a retry repeating the claim or only promising → `proofReadShown` (the read's `say` + ⚠). `dropSelfTalk` (ad-loop) keeps "I need to fix the parameter name." off the lead words. Lock `ad-proof-reads-lock.test.ts`.
  ad-voice-flow (G-18/G-19, 2026-11-24, lock `ad-voice-flow-lock.test.ts`): `dropSelfTalk` runs ONCE on `parsed.cleanText` right after the no-action branch — every door (pay card `wordsBesideCard`, lead, redo) — and cuts in place; it also takes "the parameters", "for <tool key>", "use the correct …". The sound page's "Line reads and character voices" section names the six VOICE_TOOLS (off KNOWN_UNPAGED); WORD_SKILLS sound adds "read (the) line" / "hear X say"; namedLineIdOf's no-such-line refusal names "Speak / clone a voice" + "Preview a character's voice"; ARG_HINTS `character` → `speaker`.
  ad-proof-lines (G-15/16/17, 2026-11-24): ad-read-lines `readTimeline` = clips by track kind + track names (was `segments` = shot slots, "9 shots" beside 4 clips); `unprovenClaim` judges the director's asked nouns' sentences first and lets an UNASKED count stand on `ProofContext.earlier` (ad-honesty `earlierReadsUnchanged`: earlier messages' reads after the last change step); `ONLY_ASKED` in both send-back notes; ad-honesty-grounded `plainStepTalk` ("the "X" step result" → "the app's read") inside `plainToolWords`. Lock `ad-proof-lines-lock.test.ts`.
- `ad-honesty-grounded.ts` AD-FIX H2 (Klotho rerun 4, 2026-11-17): the AD's facts come from the app. `checkGrounded(reply, receipts, NowFacts.app)` (called by `checkReply`, kind `not-in-app`, `fact` = the real line / list in the send-back): quoted script words + "line N says / is action" vs the technical script + screenplay (KR4-1, "Line N really says: …"); "X is not a voice" / engines offered as voices / unknown voice (KR4-2); ONE name test (`known`) for Bible cards, storyboard shots, engines (`MENU_MODELS`); a list/count against the last tool list (KR-6, `toolList`); "N things are made" with no tool count (KR4-8). `gatherAppFacts` (ad-loop `nowFacts(directorWords, notesSinceDirector)`) reads the stores; `houseVoiceList` = the house voices for the AD's context (ad-state-report). Locks `ad-fix-h2-lock.test.ts`, `ad-fix-h2-voice.test.ts`.
  F3 (2026-11-17): `fake-result` — `fakeResultsIn(reply, receipts)` ("[studio] …" to the end of its paragraph, "Checked: …" with no receipts) is cut from the RAW reply in ad-loop BEFORE `splitThinking` (which only took the marked sentence); a talk-only reply is held. `bell-detour` (`detoursForBell`). KF-1/KF-8 claim patterns: "is set to", "voice/approval… is now", "from now on … spend/card/approval".
  G3 KR3-1 (2026-11-17): `saysStateNow` ("is now selected / set / ready", "is being built", "I've sent", "still reading" — ongoing words only when `NowFacts.jobs` is empty) with ZERO receipts → `no-work-claim` + `stateClaim`: send-back "You claimed X but ran no tool — run it or say it isn't done", give-up `NOT_DONE_LINE` "I haven't done that yet.". Lock `ad-fix-g3-loop.test.ts`.
  OR-4 (2026-11-13): a turn with ZERO tool calls whose reply opens with an app-work "-ing" verb (`saysActingNow`: "Renaming video track V12 to "OR test":", "Making a new shot…") or claims done → `no-work-claim`; the give-up line is `noToolRanLine` "the AD said it did “X” but no tool ran — nothing changed." Lock: `ad-brain-tools-lock.test.ts`.
  SHIP group B (2026-11-13): `isRefusalCard` = a card whose words say "Nothing was spent" — executeInner turns it into an
  error (no Go ahead; ad-budget where a card would ask, the decider's `noRun` (ad-budget `evaluateBudget`) is returned instead), the panel shows such a
  card with Close only (S3-25). `billedLine` / `BILLED_MARK`: a paid run's receipt (model only — `say` keeps the chip's
  words) carries the Usage rows' billed sum (ad-executor `billedSince`); `moneyNotBilled` catches any other dollar amount
  after a run as `price-not-card` with `billed: true` (S3-6/S3-8). Lock: `__tests__/ship-fal-b-lock.test.ts`.
- `ad-landing-check.ts` — the MEDIA RESULT CHECK (plain code). After any tool result that claims a picture/video/sound (`claimsIn`: `{image|video|audio:{mediaKey,binAssetId}}`, a Muybridge take `{clipId,take}`, `makeShotPicture{shotId}`), `ad-executor.verifyLanding` reads it back (`checkLanding`: vault file exists, ≥64 bytes (a sound ≥1 KB, typed audio/* or video/*, with a readable length), right kind; Bin item holds that file; clip is on the timeline with a saved file behind it — the reader's `savedMediaKey` = ltx-persist `durableClipKey` (what the SAVER writes, H-RUN-109), never the live session key; shot card holds the picture). Miss → the result becomes a loud failure ("Do NOT tell the director it was made"); pass → " Checked: …" appended (visible in Show work steps). New media tools are covered automatically when they return those shapes. Deep look (`ad-media-probe.ts`, browser): decodes the file, size/length, and brightness via the shared `lumaStats` (256 px sample, area-averaged) → `isBlackFrame` = "completely black" only when dark on average AND no lit pixels (`litShare` < `MIN_LIT_SHARE`); same rule for pictures and clips (AD-F8). Tests: `__tests__/ad-landing-check.test.ts`, `ad-deep-check.test.ts`, `ad-black-check.test.ts`.
- GPU TEST HOLES (2026-11-15, lock `gpu-test-holes-lock.test.ts`): the landing check also compares the file with what the
  call ASKED (`claimsIn` expect `{seconds, size}` from the args in `ad-executor landingVerdict` → `askedSeconds` / `askedSize`,
  `sizeIsAsked`): "6.0 s long — 1 s was asked" / "2592×1088 — 480p was asked" (a warning on the landed line). `placeAndMake`
  re-sets a NEW shot's asked length after the engine switch. `listVideoEngines` lines carry `lengths` (`shotLengths` = the
  LENGTH chip) + GPU sizes from `gpuVideoPixels` (480p…4K, "or any W×H between"). Notebook lead: a live tool read wins.
- `ad-look-tool.ts` — cutout-as-take: `lookAtTimelineFrame` (atSec / segmentId middle) + `lookAtProgram(t, q)` = the COMPOSITE program picture (media-export-door `programFrame` → web-export `renderTimelineFrame`) through the same eye; the Matte branch of sendToolCardToTimeline calls `lookAtProgram` and reports it. A video mediaKey in lookAtPicture opens as a video (`grabFrame`, middle frame). Lock `cutout-as-take-lock.test.ts`.
- `ad-look-tool.ts` — `lookAtPicture` (GPU TEST H4, lock `ad-look-lock.test.ts`): a still (mediaKey) or a made shot's frame
  (segmentId + which first/middle/last or atSec → `lookTime`, `captureFrame` on the take's saved file) → `ad-continuity
  lookWithEye` → `/api/continuity-check` mode `look` (one picture + the question, `{seen, answer}`). Paid: `paidWhen` + `ask`
  (ad-budget names the looker like bibleStatus lookAtAll). READ_ONLY. Appended LAST in AD_TOOLS.
  OR-8 (2026-11-13): a take whose data says `expectSound: true` (runner `expectsSound`) is read for a sound stream (`soundLook`, bytes via `hasSoundStream`); none → warning "came back without sound" (⚠ Check this; ad-honesty `tellsFlaw` needs "no sound / silent / without sound").
- `ad-change-check.ts` — the CHANGE CHECK (plain code). After a successful change, `ad-executor` runs that tool's `CONFIRMS[key]`, which reads the app back on its own (store, not the tool's return) and compares with what was asked. Miss → loud failure ("Do NOT tell the director it was done"); pass → " Checked: …". Every AD tool must sit in exactly ONE list — `READ_ONLY` (= ad-honesty `LOOK_ONLY_TOOLS`) · `MEDIA_CHECKED` · `CONFIRMS` · `SELF_CHECKED` only on the guard's short allow-list (things outside the app: downloads, server rows, bug report) — enforced by `__tests__/ad-every-tool-checked.test.ts` (+ the older `ad-change-check.test.ts`). `CONFIRMS` = this file's own + `ad-read-backs-{coverage,plan,muybridge}.ts` (later wins). A confirm gets `(args, result, ctx)`; `ctx.changes` = the ad-world diff; `yes(checked, flaw)` → receipt carries `⚠ Check this: <flaw>` (hidden-flaw rule makes the reply say it). `WIDE_SCOPE` = tools that rightly touch more than they name (Step 3b: readScriptAgain = shots/scenes/Bible; rereadScene = `'scene-read'`; tech-line tools = `'scene-shots'` — the change's own sceneId). Canvas cables are read back through `getCanvasEdgeReader()` (muybridge-handle, registered by MuybridgeNodeGraph). Also: `NO_SPEND_ASK_FIRST` (ad-budget) = ask-first tools that spend nothing (rename, import script, land treatment, bug report) → plain yes/no, never money talk, never budget-pre-approved.
- `ad-world.ts` (truth checks 2026-11-11, docs/ad/truth-checks.md) — the app BY ID before/after every changing step: `snapshotWorld` (project store incl. coverage/shotRows/Bible/Bin, segments, timeline door clips/tracks/marks/clipboard, canvas nodes/edges, script lines) → `diffWorld` → `WorldChange{key,before,after}`. Keys: `project.shotRows[id]`, `project.coverage{scene}.cameraMoves{line}` (`[ ]` = id array, `{ }` = map by id). `unasked(changes, idsIn(args,data), wideScope)` = changed/removed things the call never named (not its own id, not pointing at a named id); additions are ignored (the tool's product). `changeWords` = the by-id detail (console record only); `changeSummary` = kinds + counts, the ONLY words that reach the chat / receipt (Step 3b: no ids, no field names). `project.muybridgeCut` is NOT walked: it is a mirror of the segments + the
  open timeline (both read by id) — walking it reported every new clip as "the item tl-1 was changed" (GRID-GAPS #6).
- `ad-brain-down.ts` (H-RUN-100, PURE) — `isOutOfCredits`, `outOfCreditsLine`, `switchedBrainLine`, `jobResultLines`. The hook's
  `sayBrainDown` (every model-failure catch) first posts the paid jobs' done/failed lines as app lines, then the route's plain `said`
  sentence (`ADModelError.said`). `askModel` shows `X-AD-Switched` (Brain: Auto moved brains; a named brain never does).
  Out-of-credits is never busy-retried. Test: `ad-brain-down.test.ts`.
  ai-fallback-honest (2026-11-23): the switch itself now lives in `studio-bridge/credit-switch.ts` (shared with bridgeText);
  `switchLineToSay` = the switch line once per chat (again when it changes / after a normal turn; per-project ref in the hook).
  `ad-model-retry.ts`: a gateway HTML 502/503/504 or a fetch TypeError = category `connection` ("the connection to Story
  Town dropped (502)"), retried ONCE after 2 s with the step line `retryLine` → "Connection dropped — trying again" (safe:
  the route only returns words, every tool runs in the browser). `ad-chat-cloud` retries a dropped chat load once.
  Test: `ai-fallback-honest.test.ts`.
- Paid re-test 2026-11-11 (H-RUN-95..99): the pay card line is `payCardLine` (studio-bridge) via `quoteLine`/`costWords`;
  makeToolCard's ask no longer prints a rate (the gate adds the card line). `ad-budget.resolveAndPriceToolCard` prices a tool
  card's run (card engine or `engine` arg + card settings + the wired clip's real facts → that manifest's `costEstimator`);
  `makeIt4k` = $0 (it only adds a card / uses the GPU). makeSegment gained `engine`; its `precheck` = `switchShotPickTo`: a named
  engine on an EXISTING shot switches `seg.modelPick` to the named cell BEFORE the card, and `videoAskFor` prefers
  cell → engine → model → the shot's pick. Executor: a costly run the director's click started ends with ad-honesty
  `CLICKED_MARK`; `checkReply` holds back "started instead of waiting / without your approval" next to it (`false-approval`,
  `clicked:true`). Tests: `ad-retest-2026-11-11.test.ts`, `ad-new-take-named-engine.test.ts`, `finishing-ledger-once.test.ts`.
- `ad-read-back-kit.ts` — `Confirm`/`ChangeVerdict`/`ConfirmCtx` + `yes/no/settle/addedOf/removedOf/beforeOf` for every read-back.
- `ad-tech-line-tools.ts` (Step 3, 2026-11-16) — THIN: the technical script on Coverage — `readTechScript` (LOOK_ONLY),
  `newShotOverLines`, `addInsertOnLine`, `mergeShotWithNext`, `splitShotAtLine`, `editTechLine`, `splitTechLine` (startsWith),
  `joinTechLines`, `setWhoIsOnLine`, `removeTechLine` (`destroys()` ask), `rereadScene` (costly, ask) → the SAME functions as
  Coverage's line menu (`components/coverage/tech-line-actions.ts`). Lines = numbers on the page ("3", "2-4") or ids.
  Read-backs: `ad-read-backs-tech.ts` (CONFIRMS, by id). Appended LAST (cache order) — the registry-position pins shift.
- `ad-read-backs-coverage.ts` / `ad-read-backs-plan.ts` / `ad-read-backs-muybridge.ts` — the independent read-backs that replaced SELF_CHECKED (coverage lines/shots/Bible · floor plan/camera/blocking · timeline/Muybridge/storyboard). Each reads the store the director's screen reads, by id, against the ARGS.
- Executor (truth checks): `executeGated` snapshots before the run; ok → `confirmChange(…, {changes})` → `withUnasked` (⚠ "also changed …" on the receipt); FAILED/threw → `failedButLanded`: the confirm passes AND a named thing changed → `done` "the app shows it LANDED" (false failure fixed); changed but no pass → the failure names what DID change. Honesty: kind `false-failure` (`saysItFailed` over all-OK changing receipts); `endsOnBareStep` ("Renaming only the new V5 track to QA." = empty promise); ad-loop `lastShownLead`: an EMPTY reply after a promising lead line no longer ends the turn. Tests: `ad-truth-checks.test.ts`.
- `ad-loop.ts` — the work loop (React-free): `MAX_STEPS`, `STUDIO_NOTE_MAX`, `studioNote`,
  AD-FIX H2: never an empty turn — an empty reply with nothing shown → `emptyTurnNote` once; a job ask (`asksForJob`) answered with no work, no question, no why-not → `jobNudgeNote` once; then `DIDNT_GET_IT_LINE`. KR4-8: a costly call whose kind (picture / video / voice read, `KIND_WORDS`) the ask (`askedWords`: a bare yes takes the AD's offer) never named → held (`unaskedSpend`, `unaskedNote`), again → "Not started: …". `ADTool.everyPage` (pickCharacterVoice, previewVoice) = shown on every page (ad-tools `isToolShown`).
  leo-script-read (2026-11-23, lock `leo-script-read-ad-loop.test.ts`): `NAMED_ACTIONS` → `namedActionNotRun(words, receipts)` — "read the script / screenplay again", "the red button", "refresh the characters from the script" = readScriptAgain; not run this message (and the reply neither asks nor says "didn't run") → `[studio:named]` once (catch `named-not-run`), then `didntRunLine` ("I didn't run \"<label>\"."). readScriptAgain's description names the red button; readScene's says it is not the read.
  `foldForModel`. Used by BOTH the app hook and the live test harness.
  AD-F17: a passed reply that names its next step and stops (`announcedNextStep`: "Next/Then I would…", "The next step
  is to…", "Luego …ría"; no question, no offer) is held back and sent back with `[studio:continue]` (`continueNote`),
  max 2 per stretch, catch kind `next-not-run`. A paid next step still meets the executor's OK card. Test: `ad-finish-the-ask.test.ts`.
- `ad-media-wrapup.ts` (AD-F10) — after an APPROVED picture/clip lands (ask card yes = `approvePending`'s media branch;
  Generate sheet = `runToolApproved`), `runMediaWrapUp` asks the model ONCE (hidden `[studio:wrap-up]` note: name,
  tool, model, size, landing check, one suggestion, full voice, the result's words verbatim) through the hook's same
  `askModel` (persona rides along). Never a loop: an action block is NOT run; a caught claim is held back, no send-back.
  Mid-batch (`mediaBatchStillGoing`: planned costly step not-started/waiting, or a Redo card queued) → no model call,
  the next Redo card or the job line instead; the batch's last run speaks once ("All N runs"). Sound is not wrapped.
  Test: `ad-media-wrapup.test.ts`.
- **AD-S1 safety pack (in `runADLoop`)** — A: `ad-model-retry.ts` `askWithBusyRetry` re-asks the MODEL (never a tool)
  when the route's `{error,category,retryable,retryAfterMs}` (built by `modelErrorFromResponse` in the hook) says busy:
  wait `retryAfterMs` (cap 20 s; default 3 s, 8 s), max 2 more, step line "The AI was busy, trying again (1 of 2)",
  Stop during the wait = halt; last try throws `ADModelError` (category plain words + real reason + "tried 3 times").
  B: `ad-protocol.readADAction` → prose | action | garbled{reason (model), plain (director)}; first garble per director
  message → hidden `[studio:garbled]` note, second → `garbledGiveUpMessage`; catch kind `garbled-call`.
  C: same tool + same args (key order ignored) + same error 3× per move → `sameFailureMessage`, `[studio:brake]`,
  stop `'repeated-failure'`, catch kind `same-failure`; errorKind `not-loaded` never counts. Test: `ad-safety-pack.test.ts`.
- `ad-action-log.ts` — ACTION RECORD (honesty list #4/#5), for EVERY user: `executeADTool` logs each action A1, A2… with move+intent (the director message), tool, target ids (`targetsOf`: args named id/*Id/*Ids), params, done/failed/waiting, VERIFICATION (look-only / change-checked / media-checked / self-checked / not-checked-yet / failed-check, from the ad-change-check tables), errorKind, undone (Ctrl+Z → `markMoveUndone`). Session memory, last 200. Look-only tool `readActionLog` = the AD answers "what did I do" from the record. Tests: `__tests__/ad-action-log.test.ts`.
- `ad-metrics.ts` (AD-O1a) — the AD NUMBERS for every signed-in user, table `ad_metrics` (migration 017; read by the
  owner report O1b). NUMBERS/ids/fixed words only: `METRIC_PAYLOAD` allow-list + `checkMetricPayload`/`checkMetricEvent`
  refuse any unknown key or free text. Rows: `model-call` (written ONLY by the chat route, after the reply via
  `after()`: tokens, cached, cost, finish, `chars` per prompt part from `buildADSystemPromptParts` + history +
  pageContext + memory 0 + total), `job-end` (steps, durationMs, outcome done|stopped|error|brake, approvals),
  `honesty-catch` (rule id; hooked once in `recordAD`, before the research-sink check), `verdict` (good bool, ADVerdict),
  `repeat` (`repeatRule` EN/ES on the director's message → rule id). Client: job = one move (`metricsJobFor`/
  `metricsStep` → `adJobId`/`adStepIndex`/`adProjectId` on each step; ask card keeps it open), one batch per job to
  POST `/api/ad-metrics`; signed out / headless = off. `ad-metrics-server.ts` = the server insert (user token + anon
  key, RLS; no service role). Tests: `ad-metrics.test.ts`, `ad-metrics-route.test.ts`. READ by the owner-only
  `/observability` AD report (AD-O1b, `src/lib/observability/`): renaming a payload field or prompt part breaks it.
- `ad-full-record.ts` (AD-O1c, PURE) + `ad-full-record-server.ts` (SERVER) — the FULL record (words) for the owner
  (`RECORDED_ACCOUNTS`, the one list; migration 018 repeats it) and users whose research switch is on
  (`user_tiers.research_consent`). `fullRecordFor(token)` decides (server; the ad-record route uses it too).
  `buildModelCallRecord` → `ad_model_calls` row (what was sent: part refs {sha256, chars}, messages, tool list; what
  came back: text, tool calls, usage; job_id + step_index link to ad_metrics) + distinct texts for
  `ad_prompt_parts` (stored once by hash). Everything through `scrubForRecord`/`scrubDeep` first. Written by the chat
  route in `after()` via RPC `record_ad_model_call` (re-checks the rule). Test: `ad-full-record.test.ts`.
  rec-never-silent (2026-12-01): `fullRecordFor` is TRI-STATE — `on: null` = couldn't reach the cloud (never "off");
  `recordModelCallFull` retries once (`withCloudRetry`) and notes `ad-model-calls` health on every loss.
  `RECORDED_ACCOUNTS` / `isRecordedAccount` live in `recorded-accounts.ts` (pure, browser-safe; re-exported here).
  record-guests (2026-12-01): recorded = owner OR guest (a `guest_passes` row, on or off, read with the user's token)
  OR research — `RECORDED_BECAUSE` in recorded-accounts.ts = the clauses of `ad_full_record_on()` (migration 035).
  RPC answering false for an account the app says is recorded = loud health failure. Lock: `record-guests-lock.test.ts`.
- `ad-record-host.ts` never gives up (rec-never-silent): status unknown (503 / network) → installed in HOLDING mode
  (queue only, nothing sent), `pollADRecordStatus` re-asks with backoff (cap 60 s; every 60 s when on), ONE `loud()`
  per outage, ONE green `bell()` when back; `installing` promise = one install for two callers. Lock: `record-never-silent-lock.test.ts`.
- S25 size truth (2026-11-16): `plainClipNames` (ad-plain-names, in `plainNamesNow`) swaps a clip id (`clip-…`, `seg-asset-…`) for "Shot B's clip" (the shot whose `clipId` it is) else "the clip"; `claimsIn` names a take by its shot ("Shot B", via `plainNamesNow`) else "the clip" — never `clip <id>`. `landingVerdict` (ad-executor): a send with `followsFrame` (an i2v model that takes no shape) is checked against the FIRST FRAME's shape (or not at all when unknown), never the shot's aspect. Test `s25-video-shape-truth.test.ts`.
- `ad-plain-names.ts` (AD-F9) — the director never sees an internal id. `plainNames(text, bin)` swaps a Bin item's id / MediaKey for its name (`binItemName` = the Bin card's label), drops a "[Bin id …]" wrapper after the name, and any leftover `ba-…` → "a Bin item"; a tech line id (`tl-` + 12, `TECH_LINE_ID_RE` — not a timeline's `tl-1`) → the line's words (`plainLineNames`, line-reads `lineName`) or "a line"; a storyboard row id (`sr-` + 12, `STORY_ROW_ID_RE`) → its board name "Storyboard Shot 1A" (`plainRowNames`; dropped right after its own name — 'Shot 1A is sr-…' → 'Shot 1A'), else "a storyboard shot" (test `ad-storyboard-row-ids.test.ts`). readProject rows lead with `label` + `action`, then `id`. Applied at DISPLAY only: the loop's `add` (content + step lines; hidden turns untouched, so the model keeps the ids for its calls) and the hook (live stream, ask lead-in, result line). Bin read lazily via `primeBinNames()` (bin-store `readBinAssets`). House rule in AD_OPERATIONS. Test: `ad-plain-names.test.ts`.
- AD-F15 (step lines): `ADToolResult.say` = the DIRECTOR's words when they must differ from `message` (a shot by its card's name "Shot 1A" / "Shot B", a Bin item by its label, no MediaKey / clip id). `stepLine` and the hook's result line show `shownText(res)` (= `say ?? message`); the model's hidden note and honesty read `message`. `shotName`/`shotLabelOf` = the shot CARD's own name (segment-wired-store label, else the same `nameShots` rule) — H-RUN-42 one naming rule; `storyboardShotName` = "Storyboard Shot 2C" (the board code, = shot-label getShotLabel); `shotNumberOf` (time order) is no longer a name. `plainNamesNow` also swaps a leftover `seg-…` for "Shot <name>". Used by addShot, setShotFormat, makeSegment (placeAndMake), listBin. Test: `ad-step-line-names.test.ts`.
- `ad-bin-tools.ts` (AD-F9 #41) — `showBinItem` (LOOK_ONLY → `openBinQuickLook(id)`, the double-click viewer; no Bin mounted = real reason) and `renameBinItem` (SELF_CHECKED → bin-store `renameBinAsset`, the Bin's Rename; Ctrl+Z). Area project, last in AD_TOOLS; `id` target-checked as a Bin item (ad-target-check `bin-item`); results speak the NAME. State report "Bin:" line names them. Test: `ad-bin-doors.test.tsx`.
- **TOOLS-H4 (2026-11-08, `ad-muybridge-tools.ts`, the LAST four in AD_TOOLS)** — ONE ACTION, TWO DOORS onto the
  three things the user can do by hand that the AD couldn't: `sendToolCardToTimeline(cardId)` calls the SAME
  `sendFinishingCardToTimeline` the card's own Send button calls (`finishing-card-run.ts`) for Grade/finishing,
  or `sendMergeResultToTimeline` (`merge-card-run.ts`, TOOLS-M1 2026-11-08) for a `merge` card — refusing only
  Matte (no Send button) and a card with no result yet; `listClipVersions(segmentId)` (read-only, `reads: true`, every
  page) lists `segmentVersionsNewestFirst(seg)` one line each (id, name, madeBy, active), the SAME list the clip's
  number-badge menu shows; `setClipVersion(segmentId, versionId)` calls `setSegmentVersion` (muybridge-handle.ts,
  the badge's own switch, Ctrl+Z reversible); `putClipVersionAbove(segmentId, versionId)` calls
  `putSegmentVersionOnTrackAbove` (ADD-never-override: a NEW clip on a track above, the shot's own clip/version
  untouched). All four refuse by id, never array position, naming the real version ids on a miss. Change-checked
  in `ad-change-check.ts` (`sendToolCardToTimeline`/`setClipVersion`/`putClipVersionAbove` re-read the live
  `useSegments` store); `listClipVersions` is in `LOOK_ONLY_TOOLS`. Test: `__tests__/ad-version-doors.test.ts`.
  TOOLS-AD3: `sendToolCardToTimeline({cardId, resultId?})` — `resultId` = one of a Grade/finishing card's own results
  (`data.versions[].id`; `makeToolCard` now names it: "result vN (resultId …)" + `data.resultId`), picked with the card's
  OWN v-picker write (`updateCardData(id,{resultMediaKey})`, = the node's `onPick`) then the SAME send door; Merge has one
  result → a resultId is refused. Replies say "Shot N … version N of M ("name")" (`versionNumber`: oldest = 1, by id);
  an unknown shot id is refused (`noShot`) BEFORE any door. None asks first (the buttons don't). Test: `ad-tools-ad3-timeline-versions.test.ts`.
- **TOOLS-AD5 (2026-11-08) — `setToolCard` + the ONE picks write (`ad-tool-card-picks.ts`)** — `setToolCard {cardId,
  engine?, outputFormat?, outputQuality?, outputTier?, settings?}` (area muybridge, reversible: no ask, no cost, LAST in
  AD_TOOLS) sets a tool card's engine/Output/knobs WITHOUT running; reply = `toolCardShownWords(kind, node)` read BACK
  from the card. Both it and `makeToolCard` call `writeToolCardPicks(kind, node, args, deps)` (all checks first, then ONE
  `deps.updateCardData`); a kept-job card takes no picks. The engine pill's patch is `engineSwitchPatch` (tool-output.ts,
  also used by the Matte/Grade/finishing cards' pills). Grade Exact (engine "exact" = `GRADE_EXACT_ID`): settings
  `GRADE_EXACT_SETTING_KEYS` = lift/gamma/gain/saturation/temperature/tint (-100..100) + `lut` (Bin .cube by name; "none")
  + lutStrength (0..100) → `gradeExactWrite` (grade-card.ts, the card's `writeGrade`) into card data `grade`.
  `makeToolCard` on Exact runs `runGradeCard` FREE: `ADTool.freeCall` (ad-types) → `estimateADToolCost[Async]` = $0
  (Merge too). The module also holds the moved picks helpers; ad-muybridge-tools re-exports the old names.
- **TOOLS-AD6 (2026-11-08) — `readToolCards {find?}` (`ad-tool-card-read.ts`)** — reads:true (every page), LOOK_ONLY,
  LAST in AD_TOOLS. One line per tool card from `getToolCardRunDeps().getNodes()` (the canvas's own nodes, no copy):
  shown name + id · "from Shot N" (`findSourceSegmentId` + `toolSourceName`) · `toolCardShownWords` (engine or "none
  picked yet", Output, knobs) · State: kept job (`data.pending.message`; the card stores NO start time) / red line
  (`data.error`, else engine can't run / stale Output — the card's own derived reds) / result W×H, length
  (`clipSourceFacts` on `resultMediaKey`) / nothing · versions + "showing vN". `find` = all words must match
  id/name/kind/engine/from/state; >1 match → reply tells the AD to ask, naming each. Test: `ad-read-tool-cards.test.ts`.
- **AD-DOOR-1 (2026-11-08) — the canvas CARD doors (`ad-canvas-card-tools.ts`, `AD_CANVAS_CARD_TOOLS`, LAST in AD_TOOLS,
  area muybridge)** — addCanvasCard {kind prompt|emotion|fx|transition|reframe|group, values, spot, toShot?}, setCanvasCard,
  setShotPrompt (the shot card's words box, `update(id,{prompt})`; asks only when it replaces other words), putOnCanvas
  (Bin drop), deleteCanvasCard (destroys → ask), duplicateCanvasCard, groupCanvasCards, ungroupCanvasCards, addStickyNote.
  All through `getCanvasCardDoors()` (ltx/muybridge-handle.ts), registered by MuybridgeNodeGraph with its OWN handlers
  (handleAdd*, buildOn*Change, deleteNode, duplicateNode, handleGroupSelected, handleUngroup, placeBinAssetCard). Values
  checked by `checkCardValues` (ltx/canvas-card-door.ts) against modifier-presets; read back by id (`doors.read`) in
  CONFIRMS (`canvasCardThere`/`canvasCardGone`). toShot cables only Prompt/Emotion (`CABLED_KINDS`); others say so.
  setShotSettings + cameraMove/enhancePrompt/negativePrompt/seed/referencePictures, setShotFormat + frameRate: greyed
  rows refuse with `greyedRowWhy` (shot-choices.ts, the SAME words SegmentSettings' `why=` shows). Test: `ad-canvas-card-doors.test.ts`.
- **Tool cards (TOOLS-D2/D3/H2, in `ad-muybridge-tools.ts`)** — `addToolCard {kind, clipId}`,
  `kind` = `TOOL_CARD_KINDS` = `['matte','merge','grade', ...FINISHING_KINDS]` (exported const, never a hand list)
  (reversible, CONFIRMS reads the card back via `readCanvasPositions`) → `getToolCardAdder()`, the timeline Tools row's door.
  `makeToolCard {cardId, engine?, outputFormat?, outputQuality?, outputTier?, checkOnly?, settings?}` (costly → ask-first;
  TOOLS-H10 `checkOnly:true` = only RESUME a kept job (`node.data.pending`); no kept job → `nothingToCheck` refusal
  ("Nothing is being made on the <X> card…paid run (about $…)") from `precheck` (before any ask card) AND `run`, every branch;
  MEDIA_CHECKED via `data.video|image`) → the card's own Make it: `runMatteCard` / `resumeMatteCard` (pending card) /
  `runMergeCard` for matte/merge, `runGradeCard` / `resumeFinishingCard(GRADE_CARD, …)` for grade (TOOLS-H2 — see below),
  OR (TOOLS-D3) `runFinishingCard` / `resumeFinishingCard` (`ltx/finishing-card-run.ts`)
  for `refine`/`upscale`/`decompress`, with the canvas's deps from `getToolCardRunDeps()` (muybridge-handle; read via
  the module namespace until muybridgedev lands it). `toolCardKindOf` recognizes a `gradeNode` (`GRADE_CARD.nodeType`)
  directly and a finishing node via `finishingSpecForNodeType`. Ask = engine + grid price via the GENERIC `jobEngines(job, opts?)`
  (`toolEngines(job, ctx, opts)` + `doorTruth`/`doorPriceWords`; each row also carries `outputs` — the engine's own offered
  Output-format shorts from `outputPlan`, ONE line, so the AD knows e.g. ProRes 4444 is offered before asking; `matteEngines()` =
  `jobEngines('video-matte')`, `gradeEngines()` = `jobEngines(GRADE_CARD.job, {medium:'video'})` — the `{medium:'video'}`
  is the SAME filter `MuybridgeGradeNode.tsx` reads, so a pictures-only cell (fal Color Correction) never shows up for a clip);
  Merge = "no charge". Pending = "still being made".
  **Grade (TOOLS-H2) is AI-engine-only through the AD.** Grade's card has TWO engine kinds on one row — the free, local
  Exact colour tool (`isExactGradeEngine`, `grade-card.ts`; lift/gamma/LUT, card data `grade`, never sent to a maker) and
  AI looks (`toolEngines('grade')`, card data `settings` = Prompt/Strength, through the ONE finishing path). The AD can only
  ever pick/run an AI look: no engine picked (or the card's engine is Exact, the always-there default) → loud refusal
  naming `gradeEngines()`, never a silent Exact run. `planToolCardForClip('grade', …)` (tool-card-door.ts) places a
  `newGradeNode` wired through `resolveFinishConnection`/`FINISH_HANDLES` — the SAME ports the three finishing cards use
  (muybridge-connect.ts's `gradeNode` case → `'finishing'`), so adding Grade needed no new connection kind.
  **TOOLS-D4 — the card's OWN Settings/Output controls, same two doors the controls themselves use, never a third:**
  `applyCardSettingsAndOutput(kind, engineInfo, currentSettings, args)` applies `settings` (checked against
  `KNOWN_SETTINGS_KEYS[kind]` — the exact knobs that kind's card draws; unknown key → `ok:false` naming the known
  ones) and `outputFormat`/`outputQuality`/`outputTier` through `outputPlan`/`applyOutputPick` (`tool-output.ts`,
  the SAME doors the card's Output section calls; an unoffered pick → `ok:false` naming what IS offered, from the
  plan's `offered` picks — never substituted). A successful patch is written via `deps.updateCardData(cardId,
  {settings})` — the SAME call `MuybridgeFinishingNode`/`MuybridgeMatteNode`'s own Settings/Output UI makes — BEFORE
  the run door is called, so the card shows the AD's picks even on a pending/paid job. `describeRequestedPicks` /
  `pickedWords` (via `currentPick`) name the picks in the `ask` question and the result message (e.g. "strength 1.40,
  MP4 H.264"). Test: `ad-tool-cards.test.ts` (TOOLS-D2/D3 doors) + `ad-tool-card-settings.test.ts` (TOOLS-D4 Settings/Output).
  **TOOLS-H3 (2026-11-08) — Merge has a REAL door, not the flat `KNOWN_SETTINGS_KEYS` path.** `KNOWN_SETTINGS_KEYS`'s
  type is now `Exclude<ToolCardKind, 'merge'>` (so is `applyCardSettingsAndOutput`/`pickedWords`'s `kind` param) —
  Merge's controls are typed ranges/enums (opacity 0..1, edgeGrow ±64px, edgeSoften 0..100px, mode enum), not flat
  presence flags. The ONE spec both the card (`MuybridgeMergeNode.tsx`) and the AD read lives in
  `src/lib/compose-merge/merge-graph.ts`: `MergeSettings` type, `MERGE_MODES`/`MERGE_MODE_LABELS`,
  `DEFAULT_MERGE_SETTINGS`, `validateMergeSettings` — no AD-only copy. In `makeToolCard`'s `kind === 'merge'` branch:
  `outputFormat`/`outputQuality`/`outputTier` are refused outright ("The Merge card has no Output picks to set — it
  always writes MP4 H.264 in this browser."); `settings` is checked key-by-key against `MERGE_SETTING_KEYS` (=
  `Object.keys(DEFAULT_MERGE_SETTINGS)`, test-locked equal) then value-validated — an out-of-range value or unknown
  mode is refused NAMING the allowed range/modes, nothing written; a valid patch writes through the SAME
  `deps.updateCardData(cardId, {settings})` the card's own onChange uses, then runs via the dynamically-imported
  `runMergeCard` (`@/components/vpb/ltx/merge-card-run`). `MERGE_SETTINGS_KEYS_FOR_TEST` is a test-only export proving
  the AD's accepted keys equal the card's spec. Test: `ad-tool-card-settings.test.ts` (4 new TOOLS-H3 cases).
  **TOOLS-AD2:** the Merge ask names the controls THIS call sets (`mergeSettingsWords(s, only)` — e.g. "with Soft
  light, opacity 50%"); addToolCard/readToolEngines('merge') help name the controls + where they're set (makeToolCard
  settings). `ad-tools-ad2-merge-controls.test.ts`: each of the 7 controls lands === the card's `patchSettings` write
  (`{settings:{...DEFAULT,...stored,...p}}`, keeps `size`), 12 bad values refused naming the range, nothing run.
- `ad-target-check.ts` — TARGET CHECK (honesty list #9) in code: `TARGET_PARAMS` maps tool→param→kind (storyboard shot / Bible card); `executeADTool` refuses a missing id with errorKind wrong-target BEFORE running or showing an ask card. Per tool on purpose (a timeline `shotId` is a segment id) — except `linkTimelineShot` (L1): makeShotPicture given a timeline shot id → its linked storyboard row (shotRowId). Test guards the table against stale names.
- `ad-lookup.ts` (ad-lookup-1, owner plan 2026-11-25, lock `ad-lookup-lock.test.ts`) — THE lookup: `resolveTarget(kind, words, world)` → `one {id, plainName, segmentId?, take?, trackId?, start?}` | `none {reason}` | `several {choices: [{id, plainName}]}`; kinds storyboard-shot (id / "1A" via `storyboardRowOf`), muybridge-shot (segment id → Storyboard code via its `shotRowId` link → card name `shotName`), take ("1A take 2", reader `takeFacts`), track-position ("end of V1" = after the last clip/box ON V1; "after Shot 1B"). `liveWorld()` = stores + Muybridge reader. `severalQuestion` = "Ask the director: … Which one?" (→ ask-director). `lookupRecord` = {param, status, target plain name, choices} for the tool-step record. Used by: ad-target-check `lookUpTargets` (executor, TARGET_PARAMS kinds muybridge-shot / muybridge-shots / track-position on makeSegment, setSegmentPicture, addShot `at`, setVideoEngine, setStartFrom, unlinkShot, setShotFormat, setShotSettings, makeIt4k, deleteFromTimeline + the old storyboard/Bible/Bin rows), `linkedShotTarget`, `sendShotsToTimeline`. Executor: lookup BEFORE precheck/cards (`afterTargets` = the rest); `cardOnTarget` names the target on the card + keeps the AD's words in `LOOKED_UP` (`lookedUpFrom`); the approved click looks them up again (changed → wrong-target, nothing runs); `ADExecuteOutcome.lookup` → `recordAD('tool-step').lookup`. Read-backs get the same rewritten args (one resolved id). addShot `at` → `args.start` + `args.trackAt` (placeNewShot's empty path puts the shot on that track). G-34: ad-canvas-read `toolCardsByShot(rows)` (tool card rows carry `shotId` = `sourceShotOf`) — readCanvas data + ad-state-report `toolCardsLine` / `readToolCardsByShot` say the SAME count ("not read" when the canvas is closed, never 0).
- leftovers-fix (2026-11-26, lock `leftovers-fix-lock.test.tsx` + `leftovers-fix-one-line.test.ts`): `says()` in ad-lookup — when bare names tie, the bracket words (engine, v1/v2) are the candidate's own words; `sendShotsToTimeline` with every asked shot already on the board = ok no-op ("Shot 1A is already on the timeline at 0:00–0:05 — nothing added"); ad-loop adds at most ONE app line after a reply (stall line → didn't-run line → DIDNT_GET_IT_LINE).
- ad-lookup-2 (owner GO 2026-11-25, lock `ad-lookup-every-tool-lock.test.ts`): ad-target-check `TARGET_PARAMS` = THE one inventory table, a row per AD tool that is not READ_ONLY: `{ param: kind }` or a string (= targets: none + why); `not-yet` = the tool's own finder still resolves it → `ad-lookup-baseline.json` (shrink-only; `notYetParams()` must equal it), `lookupTableGaps()` = the lock's message. New kinds in ad-lookup on the app's own finders: bible-card / bible-person / bible-place (entity-name-key `findBibleCard`, its new `choices`), bin-item (binAssets id / label), clip (id, "A1 at 12 s", words over kind/name/track; `clipWords`), track (id / name), timeline (ad-timeline-edit-tools `nameKey`), canvas-card (readCanvas rows + `rowMatches`), scene (ad-coverage-tools `scenesNamed` / `sceneTiers` — sceneIdOf's matcher; a loose Coverage-card scene / a project scene by id), play-shot (setTimelineOrder: a Storyboard shot or the play order's `shot-N`). List kinds: muybridge-shots / clips / canvas-cards / bible-persons (comma lists). `liveWorld(kindsOf(tool))` reads the canvas / scenes only when the row needs them. `pickOf` apart: twins get kind / track + time / "(the open one)"; `shotsPick`: shots on different timelines each say "on <timeline>". `cardOnTarget` swaps a looked-up id in the card's words for its plain name (`named`).
- ad-lookup-3 (owner GO 2026-11-25, lock `ad-lookup-grounded-lock.test.ts`): G-37 ad-lookup `shotClips` — the `clip` kind takes a shot's name / code ("Shot 1A", "1A") → its clip on the open timeline (`group` = + linked pieces, `linkedGroup` = a copy of the editor's `selectSelectedLinkedGroup` walk over `world.editClips()` = the edit door's view, read lazily); a one-clip param gets the shot's own clip (moveClips / trimClip take the links along), a list param the whole group. G-38 `groundTarget(kind, target, world, talk)` + `candidatesOf(kind)`: ad-target-check `directorTalk()` (latest visible director message, the turns since the 2nd director message before it, on-screen ids: pageContext focused shot / scene / Bible card, `shotFocus`, segment `selectedIds`, reader `selectedClipIds`) → `lookUpTargets(…, talk)` — executor passes it only for `fromModel && !approved`; record `grounded` = named / on-screen / recent / only-one / asked; asked = ask-director stop "Which shot? … Nothing was changed." (≤8 names). `says` = full name phrase, unique short name ("Shot 1" → Shot 1A), or a word only that one has. Takes / track positions aren't grounded (`candidatesOf` null).
- `ad-job.ts` — JOB STATE (honesty list #10): look-only tool `planJob` declares a multi-step plan for the current move; `executeADTool` ticks each step from the REAL result (`tickJob`: done / failed / waiting-for-ok); "Not now" on an ask card ticks `declined` (use-assistant-director `rejectPending`). When the AD stops talking (or hits max steps) with steps left, `ad-loop` `showUnfinishedJob` posts the app's own line "Job · 1 of 2 planned steps done — not done: …" + a hidden note. Plans are optional for the model: no plan = no line. AD-F6: a re-plan keeps done steps; a script step counts done by its outcome (scenes in). Tests: `__tests__/ad-job.test.ts`, `ad-job-count.test.ts`.
- `ad-errors.ts` — ERROR TYPES (honesty list #12): `ADErrorKind` on every failed `ADToolResult`. The executor stamps it where it KNOWS (unknown tool → unsupported, bad input → bad-params, media check → output-invalid, change check → verification-failed); tool messages fall back to `classifyFailure` word rules; unknown stays tool-failed. `studioNote` hands the model the type + `NEXT_MOVE` for it; the record stores `errorKind`. Tests: `__tests__/ad-errors.test.ts`.
- `ad-call-repair.ts` (AD-CALL-1, PURE) — when the AD asks a little wrongly. No tool name → `NO_TOOL_NAME_MESSAGE` + errorKind `garbled` (executeADTool also reads a nameless/argless call as tool `''`, never "undefined"). Unknown name → `unknownToolMessage` = the 3 `closestTools` (letters + key words + synonyms, registry order on ties) with their label. Enum value off-list → `closeChoice` (same letters ignoring case/spaces → unique start → 1-2 letter typo) → executor `repairArgs` runs with the ONE pick and appends `(param: used "x" for "y")`; several → refused listing them. A number param may carry `pickFromText` (ad-types): readScene heading → its number via `pickSceneNumber`. `bridgeCallOf` lets the live bridge take `{name, arguments}` / a bare name; `bridgeOwnCallLine` (bridge hook) answers whoAmI/listTools called as a tool. pickProject also matches a name differing only by spaces/punctuation. Tests: `__tests__/ad-call-repair.test.ts`.
- `ad-stop.ts` — STOP (honesty list #11): the Stop link under the busy AD calls `requestADStop()`; `runADLoop` checks `shouldStop` in CODE before/after every model call, the model stream is aborted (AbortController), a step already running finishes. The stop line lists only real changes (look-only steps skipped), says Ctrl+Z undoes them and money spent is not refunded; a hidden `[studio:stop]` note tells the model. Tests: `__tests__/ad-stop.test.ts`.
- `ad-page-wait.ts` (AD-F18) — `openSection`'s move + bounded wait until the page is really there (see Traps).
- `ad-wait.ts` (AD-P1) — ONE wait helper `waitStoppable(work, {signal, limitMs})` → done · error · stopped · timeout; the timer and Stop listener are always cleared. `ad-executor` runs EVERY `tool.run(args, {signal})` through it (Stop = `errorKind:'stopped'`, "Stopped while …"; `ADTool.waitLimitMs` = loud time limit, set on `makeShotBackgroundCrop` 120 s — the live Maya 1B 3D-render hang). `runADLoop` ends the turn with `stopMessage` right after a stopped step. `makeShotPicture` first runs the storyboard's own stale check (`shotSentRefs().staleWords === STALE_CROP_WORDS`); stale → re-cuts with the button's `makeShotBackgroundCrop` (`shotCoverageLine` finds the line by shot id), says "Shot 1B's background cut was out of date — I cut it again.", reads it back, then asks for the picture; can't → the real reason, no picture asked for. Its picture wait also listens to Stop. Tests: `__tests__/ad-stale-crop.test.ts`.
- `ad-timeline-edit-tools.ts` (AD-DOOR-2) — `AD_TIMELINE_EDIT_TOOLS` (appended LAST in AD_TOOLS): splitClip, trimClip, rippleDelete, setClipSpeed, undoEdit (= `undoNewest`, the app's one Ctrl+Z order: timeline, canvas or AD step, a whole AD request at once; reports `timelineChangeWords` by clip id), redoEdit (same by-id report), addTrack, renameTrack, deleteTrack, setTrackMute, setTrackLock, setInOut, clearInOut, copyClips, cutClips, pasteClips, duplicateClips — all through `getTimelineEditDoor()` (components/vpb/ltx/timeline-edit-door.ts = the editor's own actions). Ids checked against `door.read()` first (unknown → refuse, nothing changes); locked tracks refused; paste/duplicate ADD, NEVER COVER (`clipsUnder` → refuse); speed only `CLIP_SPEEDS` (the menu's list). rippleDelete / cutClips / deleteTrack ask first (`destroys`); clearInOut is on the asks-guard ALLOW list (marks only). All SELF_CHECKED (read back after). Insert vs overwrite of SHOTS stays `sendShotsToTimeline` (its door asks before covering). Tests: `__tests__/ad-timeline-edit-tools.test.ts`.
- `moveClips` (clip-move, in ad-timeline-edit-tools.ts, LAST in AD_TOOLS, SELF_CHECKED) = door `move` = the timeline drag's own commit (`commitClipMove`): by clip id to a time (+ optional same-kind track); linked pieces move along; refuses locked tracks / covering the director's clips; reports the real new start. cutClips/pasteClips descriptions point to it. Tests: `__tests__/clip-move.test.ts`.
- F-9 (2026-11-24) `switchTimeline` (ad-timeline-edit-tools, LAST in AD_TOOLS, CONFIRMS read-back = the open timeline id): opens a timeline by NAME (`findTimeline`: case / spaces / - – — the same; two same names → asks for the id; unknown → refused with every name) through door `switchTimeline` = the tab click. ad-state-report says "Open timeline: … Other timelines (not open): …" (snapshot `otherTimelines`). WIDE_SCOPE `switchTimeline: /^timeline\./`. finishFilm on a Finished timeline = finish-film `onFinishedWords` (update it from its cut, or switch) + how (switchTimeline, then timeline "update"). Lock `__tests__/finish-holes-2-lock.test.ts`.
- G-1..G-7 (Axon live 2026-11-24, lock `__tests__/finish-holes-3-lock.test.ts`): G-1 ad-tool-card-read `toolCardPlainName(node, shot)` = THE plain name of a tool card ("Shot 1A's Upscale (Topaz Precision, v2)"), used by readToolCards (line = name first, `[card <id>]` for tool args) and ad-canvas-read `nameOf` (ctx `sourceShotOf`); both reads `rememberCardNames` → ad-plain-names `plainCardNames` (in `plainNamesNow`) swaps a card id (`TOOL_CARD_ID_RE`) for it, else "that card"; readCanvas's line no longer prints the spot (x/y stay in data); readToolCards' "from Shot X" = `shotName` (the card's own name, not position). G-2 `writeToolCardPicks` returns the `engine` id it picked → setToolCard `data.engine` → CONFIRMS.setToolCard compares by that id (never the typed words). G-3 ad-finish-film-tool `finishCardLines` → estimate `lines` ("Runs: step on engine at W × H.\nShots: N of M on V1 — …") → BudgetVerdict `lines` → ad-executor `withEngine` says them instead of "Engine: …"; `withEngine` never adds a second period. G-4 `cardCounts` (by card id) in readToolCards replies. G-5 switchTimeline's reply has no timeline id. G-6 makeSegment/addShot `aspect` is a string checked by `shotShapeArg` (`shapeFromWord`, like setShotFormat) — the film's 2.39:1 passes; the engine snap says what it makes.
- F-11a (2026-11-24) `generateVideo` `segmentId` (prompt optional with it) = makeSegment's precheck / ask / run (the card's Make it, its own words); ad-budget `videoAskFor` prices it as that shot.
- `relinkShotClipTool` (key `relinkShotClip`, clip-relink, in ad-muybridge-tools.ts, LAST in AD_TOOLS, reversible, SELF_CHECKED, on ALLOWED_NO_DESTROYS: no clip is deleted) = the empty shot card's "Give this shot a clip…" → `relinkShotClip` (muybridge-handle). Drops only an empty duplicate card; refusals passed through word for word. Tests: `__tests__/clip-relink-ad.test.ts`.
- `reuseTakeRecipe` (take-reuse, in ad-muybridge-tools.ts, LAST in AD_TOOLS, reversible, CONFIRMS reads the card's toolParams / the shot's fields back) = the take row's / Bin item's "↺ Reuse this recipe" → `reuseTake` (vpb/ltx/take-reuse). Nothing runs. Lock `take-reuse-lock`.
- `ad-media-export-tools.ts` (AD-DOOR-3) — `AD_MEDIA_EXPORT_TOOLS` (appended LAST, after AD-DOOR-2): exportTimeline, readExport, cropPicture, recreatePicture, addPictureToolCard, runPictureToolCard, readMediaAssets, importMediaFromDisk, replaceClipFromDisk, placeMediaOnTimeline. Doors (muybridge-handle): `getMediaExportDoor` (VideoEditor: File → Export window / the Premiere-DaVinci package (kind package / fcp7-xml → `door.exportEditPackage`, edit-package.ts; result = zip name + where) / Import Media, clip Replace…, Edit → Insert/Overwrite Edit), `getExportRunner` (the Export window's OWN pickers + Export button, only while open) + `getExportStatus` (what the window posts: progress, saved file name, error), `getPictureToolDoor` (canvas: the card menu's add + the tool card's own Run). `exportPickFrom` validates every choice against `runner.choices()` (the window's own lists); a video export starts and returns, `readExport` reports the real %. cropPicture = image-local-ops `centeredRectForAspect`/`cropImage` ($0, `CROP_ASPECTS`); recreatePicture = picture-actions `recreatePicture` (costly, priced as `character-composite` in ad-budget `PICTURE_TOOL_CAPS`); both save a NEW Bin still via ad-picture-tools `saveNewStill` (MEDIA_CHECKED). Import / Replace: the browser opens a file picker only from the director's click → a sonner toast button runs the SAME function (LOOK_ONLY until they pick). Overwrite asks first (`destroys` from `planPlace`, the editor's own `buildSourceRequestClips`). NOT LIVE, refused in words (`NOT_A_CARD_DOOR`): Variation (no engine), 3D Blocking (no add entry; its Run passes no blocking data). Test: `__tests__/ad-media-export-tools.test.tsx` (renders the real ExportModal).
- **Canvas doors (2026-11-10, audit `docs/ad/muybridge-canvas-doors.md`)** — `ad-canvas-read.ts` `readCanvas {find?}` (reads:true,
  LOOK_ONLY): EVERY card one line each `[id] kind · name · state · in/out cables (cardId.socket) · group · at x,y`, from
  `getCanvasCardDoors().list()` (the canvas's live nodes + edges); pure core `canvasCardRows` + `rowMatches`; cap 60 + "N more".
  `cropOnCanvas` (ad-media-export-tools) = the hand's picture "+" → Edit picture… → Crop: `pictureToolDoor.addToolCard(id,'edit')`
  + image-local-ops `cropImage` + `door.run(editCard, {mode:'crop', …rect, imageUrl})` (buildOnModifierRun's ready-result path:
  putMediaToBin + a picture card wired `reframed-out` from the Edit card). `addPictureToolCard` takes `edit`. `exportShotAudio` =
  `getShotAudioExporter()` (the shot menu's Export audio). `addToolCard {unwired:true, nearCardId|x,y}` → `canvasCardDoors.addToolCardAt`
  (the canvas menu's handleAddMerge/Matte/Finishing/Grade). Procedure `canvas-cards` (ad-persona-operations, muybridge):
  readCanvas before acting on a named card. Honesty CANT_TOPICS: crop+canvas/card → cropOnCanvas, crop+picture → cropPicture,
  "list … cards … on the canvas" → readCanvas. Test: `__tests__/ad-canvas-doors.test.ts`.
- `ad-delete-tools.ts` — the AD's deletes (plan rule 14): `deleteFromTimeline` (shots/boxes + clips → `deleteTimelineItems`, the SAME function as the Delete key; link rule, locked tracks, Ctrl+Z; leaves the gap), `deleteStoryboardShot` (→ `deleteShotRow`), `deleteBibleCard` (→ bible-actions remove*), `deleteGap` (→ the panel's own `closeGap` via `getGapCloser()`; gaps have no id → track + start/end, ambiguous = ask). Every one is `reversible` + a `destroys()` question → the AD's own ask card with a RED "Delete" (overlay `isDeleteTool`), never a pop-up. Change-checked in `ad-change-check` CONFIRMS (the thing must be gone). Names said to the director: "timeline Shot N" / "Storyboard Shot N". Scenes NOT here on purpose: scenes are rebuilt from the script — a scene delete is `deleteScene` (ad-scene-delete-tool.ts, AD-T6), which removes the scene's LINES. Tests: `__tests__/ad-delete-tools.test.ts`. ALSO `clearScenePictures` (2026-10-26) → `getSceneImageClearer()` = the scene header's Clear button (VisualPromptBuilder `clearSceneWithAsk`); NO `destroys` because that function asks with StoryTown's own red Clear box (TRAP: adding one = double ask); SELF_CHECKED (after-check reads shots after React commits, 0 cleared = fail). Tests: `__tests__/ad-clear-scene-pictures.test.ts`.
- `ad-set-viewer-tools.ts` (set-viewer, 2026-11-29; appended LAST in AD_TOOLS, area bible) — `openLocationSet` (LOOK_ONLY; waits
  until the viewer has drawn) + `takeSetPicture` (x / z / height m from the set camera spot, facing ° 0 = North, tilt, lens, view;
  none = the viewer's camera now; CONFIRMS in ad-read-backs-coverage: Bin item + file + pose + reference pictures) →
  `components/coverage/set-viewer-actions.ts`, the buttons' own functions. Skill text: bible page (SKILL.md copied verbatim).
  blocking-3d: + `seeShotInRoom` (area coverage, LOOK_ONLY, waits until drawn) → `components/coverage/blocking-3d-actions.ts seeShotInRoom`. Skill: coverage page.
  previs-2b (2026-11-30): + `setShotCameraInRoom` (area coverage, reversible, appended LAST; read back in ad-change-check: the saved
  start / move end / no move vs where the room stood) → `blocking-3d-actions setRoomCameraKey` (= the room's 1 / 2 / Clear end).
  ad-coverage-tools `doingAction`: setCharacterStartInShot / moveCharacterDuringShot take `doing` (a posture verb → setShotPersonAction).
- `ad-previs-steps-tools.ts` (previs-2c-steps, 2026-11-30; appended LAST, area coverage) — `addPersonStep` / `removePersonStep`
  (components/coverage/step-actions) and `addCameraKey` (blocking-3d-actions addRoomCameraKey) / `removeCameraKey`; CONFIRMS
  read-backs in ad-change-check; `actorIdOf` is exported from ad-coverage-tools for it.
- `ad-previs-print-tools.ts` (previs-3-print, 2026-11-30; appended LAST, area coverage) — `printShotPrevis` (THE previs-print-actions
  printShotPrevis; waits `PRINT_AD_WAIT_MS` for the save, else says "still printing" — never done before the file; CONFIRMS reads the shot
  row + vault, or the running job) and `listPrevisTakes` (LOOK_ONLY).
- previs-4-card: `cablePrevisToShot(previs, shot)` (ad-previs-print-tools `AD_PREVIS_CARD_TOOLS`, appended LAST, area coverage) =
- shot-lengths (2026-12-01): `setPrevisLength(shot, seconds)` (ad-previs-print-tools, appended LAST, area coverage) = shot-length-actions setPrevisLength; CONFIRMS reads `previsLengthS` again. `setShotFormat` seconds = `setClipLength` (the Duration picker's door). readCanvas shot state carries both lengths (`clipLengthsOf`); listPrevisTakes says the previs length; addPersonStep says a step past the previs end.
  components/vpb/previs-card `cablePrevisToShot` (putPrevisCard + the canvas connector = THE cable writer; reads the cable back; CONFIRMS
  too). readCanvas: a 'Previs' card kind + a shot's state carries "movement: Previs 1A take 3 (Seedance 2.5 reads it)" (`ctx.movementOf`).
- `ad-coverage-tools.ts` (Coverage C3) — THIN: `readCoverage` (LOOK_ONLY; shows a never-opened scene's would-be lines WITHOUT saving; no `decided` field), `approveCoverageLine` + `approveAllCoverageLines` (owner 2026-12-04: no keep step — kept by NAME for the run map, READ_ONLY, answer "Nothing changed"), `addCoverageLine`, `removeCoverageLine` (`destroys()` ask). Each calls the SAME function as the Coverage page button (`components/coverage/coverage-actions.ts`); scene = script number or id, line = setup label "1A" or line id. SELF_CHECKED (the actions read the saved coverage back and throw). Tests: `__tests__/coverage-page-render.test.tsx` ("two doors"). C4 floor plan: `readFloorPlan` (LOOK_ONLY; previews the auto room/spots without saving), `setUpFloorPlan`, `moveCoverageCamera`, `aimCoverageCamera` (at a character or x/y), `moveCoverageCharacter`, `turnCoverageCharacter`, `setCoverageMode` → coverage-actions `blockScene`/`moveCamera`/`aimCamera`/`moveActor`/`turnActor` + coverage-mode; all SELF_CHECKED. Tests: `coverage-plan-render.test.tsx`. C5: `coverScene` (rule-based, free; adds plain lines, never overrides) → coverage-actions `coverScene`; SELF_CHECKED. Tests: `coverage-cover-render.test.tsx`. C7: `checkCoverageRules` + `explainFilmRule` (LOOK_ONLY; explain returns the SAME film-rules.ts text), `markCoverageRuleOnPurpose` (by 'AD', reason required, description: ask the director first, never silently) and `undoCoverageRuleOnPurpose` (named "undo", not "clear": danger-word guard) → coverage-actions `checkCoverage`/`markOnPurpose`/`clearOnPurpose`; the two writers SELF_CHECKED. Tests: `coverage-rules-doors.test.tsx`. C10: `readBackgroundCast` (LOOK_ONLY), `createBackgroundGroup`, `addBackgroundSeats`, `featureFromGroup` (group by name/id, seat by id or label), `unfeatureToGroup`, `placeGroupOnFloorPlan` (corners "x,y; x,y; …" or default), `addGroupWalkPath` (start+end or neither, optional lineId) → `components/coverage/background-actions.ts`; writers in CONFIRMS. Tests: `coverage-background-doors.test.tsx`. Trap: never say "delete" in a reversible tool's text (ad-delete-asks-guard; "replaces" trips it too). C15: size options = `lining.ts` LINE_SIZES labels (12) + Simple words Close / Extreme Close (enum is strict in ad-executor). `setShotCamera` (shot = setup "4C", shot number or id; size/inFrame/angle/move/lens/aperture) → `components/coverage/camera-actions.ts` `setShotCamera`, the camera card's own function; SELF_CHECKED. Tests: `coverage-c15.test.tsx`. C16b: `moveCameraDuringShot` `from` optional ("where it is now" = the camera's own spot); `placeCharacterOnFloorPlan` (Bible character only, at place words or x,y) → coverage-actions `placeCharacter`, SELF_CHECKED; `placeFloorPlanThing` takes `at` words; move/aim/character replies say places in words (`planWordsOf().spot/at`), never numbers. Tests: `coverage-c16b.test.tsx`. `describeShotPlacement` data has `modelGets`/`notSent` FIRST (= coverage-actions `modelWordsOfSetup` = the render's `coverageForShot`): "will it reach the picture?" is answered ONLY from `modelGets`. Test: `coverage-placement-doors.test.tsx`. Room library: `pickRoom` (room by name/id) → coverage-actions `pickRoom` (the Floor plan "Ready room" list's action), SELF_CHECKED; refuses with the plain question when the director's own pieces/lights/doors would go, `replace=true` → `destroys()` yes/no card. Test: `coverage-room-library.test.tsx`. t_6e5c9cf8: `readRoom` (scene, replace) → coverage-actions `readRoomFromSet` (the Room list's "Read the room"), SELF_CHECKED; result ends with `READ_ROOM_ASK_RESTAGE` ("Room read. Re-stage the scene from the script now?") — re-staging = `reblockFromScript` (t_0683287c: scene, replace → coverage-actions `reblockFromScript`, the Floor plan's "Re-block from the script"; ONE step, hand cameras kept, refuses naming the people placed by hand → replace=true + `destroys()` card; SELF_CHECKED; test `coverage-reblock-script.test.tsx`), only on the director's yes. `readFloorPlan` pieces carry w/d. Test: `coverage-read-room.test.tsx`. t_8ca711a6: `coverScene` takes `style` (directing style id; missing = shot list's); `setSceneTurn` (line id; empty/"none" = no turn) and `addToSceneCast` (character name or Bible id) → coverage-actions `setSceneTurn`/`addToSceneCast`, SELF_CHECKED; `readCoverage` reports the turn + per line `why`, `inFrame`, `offFrame`. Test: `coverage-style-recipes.test.ts`. t_4ebb0498: `rebuildShotList` (scene, replace) → coverage-actions `rebuildShotList` (the bottom bar's "Rebuild shot list"): removes heading-only / name-only rows then `coverScene`, ONE step; ANY removal → refuses with the list of shots + reasons (Job 14b), AD asks in chat, then replace=true + `destroys()` card; SELF_CHECKED. Test: `coverage-rebuild-shot-list.test.ts`. Job 17a: `moveDoorOrWindow` (opening by name / id / kind, `side` compass word, `fromCorner` m to its middle, optional `corner`, `width`) → dance-actions `placeOpening` (the Floor plan door drag), SELF_CHECKED; `readFloorPlan` openings carry id, kind, name, compass `side`, `at`, `w`, `fromCorner`, `words`. Test: `coverage-opening-edit.test.tsx`.
- `ad-muybridge-tools.ts` — every Muybridge tool (`readTimeline`, `makeSegment`, `setSegmentPicture`, · `sendShotsToTimeline` (10-25) = the SAME door as the shot card menu + canvas button (`getShotTimelineSender`); Overwrite asks inside the door, so no `destroys` here; empty `placed` = fail; change check reads each clip back. · `disconnectNodes` (10-25) = Shift/Alt-click's cut via `getCanvasDisconnector`; gold asks inside the door (no `destroys`); change check = cable gone.
- `ad-tool-card-picks.ts` — TOOLS-AD5: the ONE check+write of a tool card's picks (`writeToolCardPicks`, `toolCardShownWords`) for setToolCard + makeToolCard, plus the moved tool-card picks helpers and `ToolCardRunDeps`.
  `changeClip`, `setShotFormat`, `cutMusicIntoShots`, `unlinkShot`, `showShot`, `makeIt4k`, `setVideoEngine`,
  `setTimelineOrder`, …).
  `setTimelineOrder` (t_40cabfd0) = GOLD, the AD's door onto the timeline ORDER. `mode:'put'|'off'|'move'`,
  shot ids from `readTimeline` (never the 1-based numbers). It asks `getTimelineOrderSetter()`
  (`muybridge-handle.ts`) — the panel's `applyTimelineOrder` → the pure `applyTimelineRequest`
  (`components/vpb/muybridge-wiring.ts`), the SAME function the canvas and the timeline drag call. NEVER an
  AD-only reorder; null = Muybridge closed → a loud "open it first". Proof: `__tests__/ad-timeline-order.test.ts`.
  `sendSoundToCanvas`, `bringSoundToTimeline` (t_052d6eac) = green sound cards: canvas ⇄ timeline through the ONE sound door.
  `setShotFormat` now takes `job` (t_4213c193) — the shot's KIND, the SAME choice the card's job menu
  offers (text-to-video / image-to-video / first-last-frame / audio-to-video / keyframes / the sound
  jobs). It calls the ONE shared door `pickShotJobFor` (`components/vpb/ltx/muybridge-handle.ts`), which
  the card's job menu AND the Properties panel's job row also call — never an AD-only path. A job the
  shot's current model can't make is REFUSED (`{ok:false, message:<reason>}`) with the card's own
  greyed-row sentence (`cantMakeReasonAt`). A kind change is the lead of the reply (`Shot <id> is now
  <kind>.`) before the format tail. Proof: `__tests__/ad-shot-job-pick.test.ts`.
  **ADD, NEVER OVERRIDE (owner directive, 2026-10-23) — what the AD MAKES on its own lands on a NEW track.**
  Exports `trackKindForJob(job)` (sound for voice/music/SFX, video otherwise) and `AD_NO_RECUT`. The private
  `placeOnNewTrack(kind, userTrackId?)` is the ONE placer: no explicit `track` → `getTrackAdder()(kind)` (the
  editor's OWN `actions.addTrack`, the "+ V / + A" action — ONE ACTION, TWO DOORS) and the new label; an explicit
  `track` is honoured as the director naming that change, EXCEPT when it holds their clips → refuse loudly
  (`tracksHoldingClips`). `makeSegment` (create branch) and `makeShotAtEnd` both go through it; a take of an
  EXISTING shot (`segmentId`) adds no track and places nothing. A new track that can't be added returns
  `AD_NO_RECUT` (never re-cut the timeline to fit — the separate-timeline feature comes later). Proof:
  `__tests__/ad-add-never-override.test.ts`.
  `unlinkShot({segmentId, what})` — `music` calls `unlinkShotFromSound` (`muybridge-handle.ts`, the SAME
  door the shot-box Unlink uses; `what:'picture'` calls `unlinkPictureOfShot`). Returns the shot's NEW
  type label (`jobLabel`) in `message` + `data.job`. By segment id only, never position.
  `showShot({segmentId})` (AD-3 / Hole 4) — calls the app's own `showShotOnCanvas(segmentId)` (the SAME
  door the shot-box "Show its card" and the timeline double-click call); brings the card into view and
  returns its foot line `kind · model` (`shotFoot` + `shotModelName(seg)`) in `message` + `data.foot`.
  AD-6 (2026-10-23): `shotModelName(seg)` is the SAME `chosenModel` + `plainModelName` the card foot
  uses, so the AD never says a different model than the card — and never the old `'best available'`.
  Reversible and free. By segment id only.
  `setSegmentPicture({segmentId, slot, atSeconds?, shotId?, mediaKey?})` (AD-4 / Hole 2) — wires
  NOTHING itself: hands the picture to `setShotPicture` (`muybridge-handle.ts`, the SAME exported
  function the shot's Properties picture slots call). `slot` = `first` | `last` | `keyframe` (one
  one more picture in the run; `atSeconds` = where). The shot's kind then FOLLOWS its inputs through the
  shared `jobFromInputs`: 1 → image-to-video, first+last → first-last-frame, 3+ → keyframes; a shot
  still linked to music stays `audio-to-video` (the sound wins, as on canvas). By segment id only.
  `slot:'keyframe'` = "add one more picture" and ALWAYS writes (AD-4 fix 2026-10-23): the FIRST EMPTY frame
  port takes it (checked against the CANVAS WIRES, AD-8 — a music-linked shot's panel slots are empty but
  its ports are not), else the run — the result `message` and `data.slot` name where it LANDED. It refuses
  loudly when nothing can change: the picture is already on that slot, or the shot already holds 10 pictures
  (MAX_KEYFRAMES) — never a silent "kind is unchanged". AD-10 (2026-10-23): the kind it reports is the
  CARD FOOT's kind, derived NOW from the canvas wires through `canvasFieldsFromWires` → `jobFromInputs`
  (the SAME shared rule the pass and the card use) — never from `setShotPicture`'s `res.job`, which is read
  a tick before the wiring pass runs and made a real First & Last → Keyframes change say "Its kind is
  unchanged." It says "it is now <card foot>" when the kind changed, "it is still <card foot>" otherwise.
  (The `chained` read went with the chain — t_2f9dcdbe.) Proof: `__tests__/ad-kind-not-unchanged.test.ts`.
  `exportShotFrameTool` (t_2f9dcdbe) is the AD door for "Export a shot's FIRST or LAST frame as a picture":
  it calls the SAME `exportShotFrame` door the shot card's right-click menu calls (one action, two doors) —
  the canvas saves the frame to the Bin at full res and drops a picture card next to the video. No chain.
  `arrangeCanvasTool` (t_77f9784f) is the AD door for "Arrange the canvas" — it calls the SAME
  `arrangeCanvasNow(inputsAbove)` the canvas's Arrange button / ▲▼ drive (one action, three doors),
  via `muybridge-handle.ts`. ONE layout, the storyboard wall (owner 2026-11-13) — no preset param; an old
  call with `preset` (timeline/grid/stack/fan/row) still does the wall and its reply says "Arrange has one
  layout now — the storyboard wall." `inputsAbove` (or `direction:"up"|"down"`) is the ▲/▼. Only MOVES
  cards — never cables/timeline/takes — so it is `reversible`. Refuses LOUDLY when Muybridge is closed.
  Proof: `__tests__/ad-arrange-canvas.test.ts`.
  AD-10: `canvasFieldsFromWires` also powers the graph-load re-derivation of a card's frame slots — an old
  direct write (a `lastKey` with no wire) is dropped so it can't keep a wrong foot line.
  `connectNodes({sourceNodeId, targetNodeId})` (t_f326192d) — the AD door for "cable these two cards": it calls
  the SAME canvas connector the user's drag lands on (`getCanvasConnector` → `resolveConnectionMeaning`), never a
  copy, so the meaning (blue picture input / green sound / gold timeline order / prompt) is decided by WHAT the
  two cards are. A cable that makes no sense gets the canvas's own refusal sentence. Proof: `__tests__/ad-connect-nodes.test.ts`.
  **t_50fc8b6f — a GREEN cable means the SAME thing for BOTH doors, in BOTH directions.** A sound card
  (`node type 'soundNode'`, now a real `'sound'` to `nodeKindFromType`) cabled into a shot runs
  `applySoundCableLink` → `linkShotToSound` (`@/lib/segments`), the SAME write the user's drag makes;
  the shot becomes `audio-to-video` linked BY CLIP ID. A sound card whose piece has no source clip (a
  Bin drag / fresh import) returns `{ok:false}` naming the real reason ("put it on the timeline first"),
  so the AD never reports "connected" for a cable with no link behind it. Cutting the cable (and the AD's
  own `connectNodes` refusal path) share that ONE rule — no AD-only copy, and the canvas registers the
  whole thing through `registerCanvasConnector`.
  AD-8: when the shot is still linked to its music (so
  the job stays `audio-to-video` while 3+ pictures wait), the message says the extra pictures are WIRED and
  ready and that un-linking the music is what makes them drive the shot — never a bare "its kind is unchanged".
  `listBin({kind?, bin?})` (AD-7 / Hole 5, 2026-10-23) — the AD's door onto the Bin's inventory, so it can
  bin-3d-sets-followups: a 3D set = ONE row ("Rosie's Diner — 3D set · 360 + walk-in · 21 MB", the row's `set3dLine` from listBinAssets — the Bin card's own words + `set3dBytes`); the model line names `openLocationSet` + the location id.
  answer "what stills are in my Bin?" and name a picture by its MediaKey. Calls `listBinAssets`
  (`@/lib/bin-store`, the SAME listing the Bin panel's grid is built from — `readBinAssets()` over the
  identical `project.binAssets` array, never an AD-only copy). `kind` = still|video|audio, `bin` = a folder
  id OR label; one line per asset (name, kind, MediaKey, size/duration) + the asset id. Read-only, free.
  The MediaKey it prints is what `setSegmentPicture`/`makeSegment` consume — `setSegmentPicture`'s
  description says so. Proof: `__tests__/ad-list-bin.test.ts`.
  SOUND ON THE CANVAS (owner spec: sound-cards.md, 2026-10-25) — two tools, NO AD-only copy: `sendSoundToCanvas`
  (a timeline audio clip → a green sound card, same media + in/out, linked BY CLIP ID) and `bringSoundToTimeline`
  (a sound card → the timeline: "add-new-track" is the DEFAULT / "replace" only when asked) — both call the SAME
  doors in `components/vpb/ltx/muybridge-handle.ts` (`readSoundCard`, `getSoundTimelinePlacer`, `getSoundClipSender`)
  the user's menus call. LOUD refusals: unknown/missing node id, no open timeline. Replace's success line says
  Ctrl+Z undoes it; add's names the label + time + any run-into warning. Registered in `ad-tools.ts` `AD_TOOLS`.
  Engine list (`listVideoEngines`) takes LIST_JOBS (every capability-map job incl. `lipsync`, `video-to-video`) — read-only;
  making stays on MAKE_JOBS. Its "Ready:" line names EVERY ready engine (a 6-cap once hid Recast → AD guessed). Proof: `ad-engine-list-jobs.test.ts`.
  `engineRows(ranked, gpu, sizesOf?, aspect)` rows carry `sizes`/`sizeText` = REAL pixels ("1920×1080 (16:9)", else "exact size shown after the first take", never "720p"); `wired:false` rows are never ready. `engineRowFor(rows, engine, exactOnly)`: id/alias, then (picture/video) `engine-names.ts` `resolveEngine` (card / research / old names, "<name> via <door>", "<name> — via <door>") — two rows → refused listing ≤ 8 "- name — id"; sound shots use `matchEngineRow`. Test: `one-menu-list-inherit-engines.test.ts`.
  **BRIDGE GRID 4d (2026-11-07):** `EngineRow.door?: string` = the grid cell's `door.doorName` via
  `gridCellByMenuId(id)` (`@/lib/studio-bridge/grid` — NEVER the `@/lib/studio-bridge` index barrel, this
  file is client-reachable); GPU rows get `'your GPU'`; no grid cell → omitted (no guess). `engineDisplayName(rows, row)`
  (exported) appends `" — via <door>"` ONLY when ≥2 rows in `rows` share that row's `name` (same model, two doors) —
  a single-door row's words are unchanged; the door never rides in `name` itself. Wired into `listVideoEngines`'
  Ready/not-wired/current-pick lines. Test: `ad-engine-doors.test.ts` (picks a real GRID row with ≥2 doors — never
  a hard-coded id, the live lineup rotates).
  ONE engine pick: `pickShotEngine(segmentId, engine)` (ad-muybridge-tools) = the Model menu's write; `setVideoEngine` and
  `generateVoice`'s `engine` both call it (AD-F11). Names match loosely (`matchEngineRow`: "Eleven v4" / "Eleven v4 (via
  fal)" / "Eleven v4 voice (fal)" = same engine, the READY one wins). `makeShotAtEnd(…, {engine})` picks it via
  `placeAndMake`'s `beforeMake` BEFORE Make it fires; a refusal leaves the placed shot, unmade, said so. Test `ad-voice-engine-param.test.ts`.
- `ad-spark-tool.ts` — `surpriseMe({source?})` (Hole 16, 2026-10-23) — the retired centre chat's
  "Surprise me", now an AD door. Calls `fetchSpark` (`@/lib/story-spark`, the ONE fetch+parse that used
  to be inline in `StoryChat.handleSurpriseMe`). `source` = wikipedia (default) | met. REVERSIBLE and
  FREE (public read-only APIs — no money/GPU/LLM), so it must NOT hit the cost gate. Returns
  `{ title, text, source }` in `data`. Proof: `__tests__/ad-surprise-me.test.ts`.
- `ad-treatment-tool.ts` — `landTreatment({text, fileName?})` (Hole 16, 2026-10-23) — the output end of the
  retired chat's prose door: pasted treatment → story vision + treatment section + new Bible entities.
  `COSTLY`, so the SAME ask-first card every AD write uses gates it (the write never runs before approval).
  Prose lane only — a screenplay/beat-sheet refuses and names its own door. Calls `proposeTreatmentFromText`
  + `applyTreatmentExtraction` (`@/lib/story-treatment`), which run the app's own `developCommitHandler`
  (kind:'treatment') — the SAME commit StoryChat's handleLandTreatment reached via `aiChat.commit()`.
  Proof: `__tests__/ad-land-treatment.test.ts`.
- `ad-budget-tools.ts` — `setProjectBudget({capUsd})` / `readProjectBudget()` (Hole 15, 2026-10-23) —
  ONE action, TWO doors on the project budget: **Settings → Usage** and the
  AD now move the SAME cap. `setProjectBudget` calls `useADBudgetStore.setCap` (the field's own setter;
  `capUsd: null` clears/drops the line) and `readProjectBudget` reads cap via `budgetFor` + spend via
  `readProjectSpend` (`ad-budget.ts`) — the ONE usage ledger, never a private tally. Both `reversible`:
  setting a cap is free and must NOT hit the cost gate. `BUDGET_SETTINGS_PLACE` = `'Settings → Usage'`
  (the owner, 2026-10-24: **money lives ONLY in Settings → Usage** — the cap used to hide in the AD tab,
  where he never saw it; the field now lives in `components/settings/ProjectBudgetSection.tsx`). Descriptions
  and the cap-refusal prompt all name that place so the AD never mispoints. Also exports
  `readProjectBudgetLine(id)` for reuse. Proof: `__tests__/ad-budget-tools.test.ts`.
- LENGTH LOCK (2026-11-13): `quoteVideoJob` + `ad-tool-engines.shotPriceOf` price at `nearestLength` of the engine's lengths and say `snappedLengthWords` ("made at 6 s, not 5 s — the shortest … makes"); `generateVideo`/`makeSegment`, `setVideoEngine` and `setShotFormat` append the store's `takeLengthNotice(id)` ("Shot C is now 6 s — …").
- `ad-tool-engines.ts` (TOOLS-G3, t_1d313f42) — a tool's engine picker for the AD, from THE picker function
  `toolEngines(job, ctx, {ability})` (studio-bridge): same ids/order/usable/proven/greyed reason; price = cellTruth
  words (`doorPriceWords`), and for a shot (`shotId`) the same door's `priceThroughBridge` at the shot's size ÷ 8 s ×
  its length. `resolveToolJob(word)`: tools with a picker (`PICKER_TOOLS`: Recast = video-to-video +
  performance-transfer + Auto, Matte = video-matte), named card tools (`NAMED_JOB_TOOLS`, TOOLS-H1: Refine,
  Decompress, Clean plate, Grade, Relight-clips → ONE grid job each; the GRID decides: cells → that job's list, 0
  cells → "no engine in the app yet"); `NO_ENGINE_TOOLS` is DERIVED = Merge (no AI, by design) + named tools whose
  job has 0 cells (today only Relight-clips, job `relight-video`), every GRID job by id or plain words, "upscale"/"background removal" → both
  the clip and picture lists; anything else = loud refusal naming every tool + job. Used by `listModels({job})`
  (job path) and the new last tool `readToolEngines({tool, shotId?})` (reads, LOOK_ONLY). Lock:
  `__tests__/ad-tool-engines.test.ts` (every TOOLS-GRID.md job × 3 key contexts; picker sources grepped).
  TOOLS-H5 (with a shot = a CLIP): picture jobs are skipped (`isPictureJob`, JOB_MEDIUM 'image' → "upscale" = clip
  list only; a picture-only word → loud refusal); a query's `clipMedium` (only Grade: `{medium:'video'}`, the Grade
  card's own call) narrows. Each row carries `outputs` (= `outputPlan(...)` offered `short`s, the door `jobEngines`
  uses) → `· outputs: …` / `maker default only`; a list where NO engine offers a format says it once (fold limit).
  Header size = `shotSizeWords`: real `width×height` (readShot: the shot's `modelPick` engine × `pixelSize`), else
  "<label>, exact size shown after the first take". Test `__tests__/ad-read-tool-engines-clip.test.ts`.
  **TOOLS-AD1:** a clip finishing job with grid engines but NO canvas card (`hasNoCanvasCard` in ad-model-catalog:
  `FINISHING_JOBS` × video − `canvasCardJobs()` = Matte + Grade + `FINISHING_CARDS`; today clean plate, colorize,
  HDR) says "<Job> has engines, but there's no card for it on the canvas yet" (`noCardYetWords`), rows "ready, but
  no card to run it yet", never "no engine"/"can run here"; listModels' job line adds "(no card on the canvas yet)"
  and counts 0 "can run now"; addToolCard kind "clean plate" says the same. Test `__tests__/ad-tools-ad1.test.ts`
  (loops EVERY grid job with ≥1 cell: never `no-engine`).
  **For Axon/bridgedev:** GRID cell `MiniMax H3 Max Recast` (`perf-transfer-router:minimax-h3-max-recast`) has NO
  price (cellPrice null → "no price yet") and no `performance-transfer` ability, so the Recast picker (and the AD's
  Recast list) does not offer it; it shows only under plain video-to-video. Prices are bridgedev's (grid.ts untouched).
- `ad-model-catalog.ts` + `ad-model-tools.ts` (GRID 4e) — `listModels({medium?, job?, maker?})`, read-only, `reads: true`,
  LOOK_ONLY, last in AD_TOOLS: EVERY model in the Bridge `GRID` (`@/lib/studio-bridge/grid`, read directly, no copy) —
  one line per row per shelf (picture/video/sound/upscale/lipsync via `JOB_MEDIUM`), the maker's name + jobs, each door
  (cell) with its price from THAT door's manifest `costEstimator` (`providerOptions.model` = the cell's model), its state
  (proven / not tested yet / not connected yet / closing <date> from `retiringAt`) and key (`userKeySet`: "your fal key" /
  "no key for this door"). Three depths (t_9c741de7): no filter = SHORT names only, older versions under "older"; a
  medium/job = COMPACT, one line per model (each door: short price "$0.17/s" + ONE status word), a `Keys:` line (each
  door once: "your fal key" / "no key"), a `Totals:` line; a maker = DETAIL (full price words, state, key per door).
  GPU (ComfyUI, `isGpuDoor`) doors are ALWAYS their own group: "needs your GPU (not connected)" until `userKeySet` has
  `comfyui`, price "GPU rental time", never "free". Price words:
  "$X per second at W×H" (size from pixel-table, else "size not measured"), a range the door can't narrow → "no price yet
  (the door only says $a–$b for 5 s)", $0 on a paid door → "no price yet". `listVideoEngines` (unchanged) points here.
  Video shot doors carry `refs {takes,max,jobs}` from `videoReferencePlan` over ALL the door's shot jobs (the SAME
  answer the shot box + routeVideo use); DETAIL lines say "takes reference pictures on image to video" / "no reference pictures".
  Tests: `ad-list-models.test.ts`, `ad-list-models-fit.test.ts` (every shelf under the fold limit, GPU honesty, keys), `picked-runs.test.ts`.
- REHEARSAL 4 (2026-11-28, lock `rehearsal4-fixes-lock`): `lookUpPrice` prices `makeToolCard` + the clip-tool job words (upscale/matte/grade/refine → makeToolCard with args.cardId; edit → changeClip; replace → perfTransfer). `writeToolCardPicks` `withWholeSize` + `ad-budget` `resolveAndPriceToolCard` complete a one-side Size (720p) from the wired clip's shape. `readToolCards` lines carry `Inputs: port = shot [shot id] / card [card id]` (`ToolCardRead.inputs`). sendToolCardToTimeline: Merge-over → `turnedOffLine`; `binAssetId` + `shotId`. changeClip says `madeSizeWords` (the real output size).
- `ad-price-tool.ts` — `lookUpPrice` (H-RUN-88, 2026-11-11: ONE PRICE PATH). Builds the exact paid call (`callFor`:
  job → generateImage / expandPicture / generateVideo / makeSegment / generateVoice|Music|Sfx; or `tool`+`args` as given,
  needed for lip-sync / perf / upscale / tool cards / an existing shot) → `payCardQuote` = ad-budget `estimateADJobAsync`
  (the gate's own estimate → pictureCell / videoCell / soundCell) → the card's words `quoteLine(quote)` + cell, real
  pixels, real seconds, price (`data.line/cellId/size/seconds/costUsd`, `data.call` = the call to make, pinned to the
  cell). A decider refusal is said as-is — NO list-price fallback (the old NAME_ROUTES table prices were removed).
  `NAME_ROUTES`/`findRoute` = pointer only (which kind of engine; family name → "which one?"). Answer carries
  `CARD_LINE_MARK` (ad-job-quote); `spendMismatch` + recent spend (ledger, `engineModel`) ride along.
  Tests: `ad-spoken-price.test.ts` (guard: tool line == card line for the 5 live asks), `ad-price-tool`, `ad-price-honest-pick`.
- `ad-story-tools.ts` (t_e2b1bdad) — the story steps, each the Story tab control's OWN function: `setLogline` /
  `setSummary` / `setStoryWorld` → `lib/story-steps` writeStory* (the fields' writers; replacing a written one =
  `destroys()` card quoting the old words); `addBeat` / `editBeat` / `moveBeat` / `deleteBeat` (ask) → story-store
  addBeat/updateBeat/reorderBeats/deleteBeat, beats BY ID; `beatsToTreatment` → expandBeatsToTreatment;
  `addTreatmentSection` / `editTreatmentSection`; `treatmentToScene` / `beatToScene` → story-steps convert…ToScene
  (one shared insert, end of the script). All in CONFIRMS (read back). readProject `data.project.story` lists
  logline/summary/world + beats/sections with ids. Persona: suggest 1 Logline · 2 Summary · 3 Beats · 4 Treatment ·
  5 Scenes · 6 Script, one-sentence offer, never refuse. Test: `__tests__/ad-story-steps.test.tsx`.
- `ad-file-door.ts` — AD-T5: a file pasted/dropped/attached in the AD chat. `takeFileDoor(file, io)` reads the kind
  from bytes + MIME (`lib/file-kind.ts`); picture/clip/sound → `importFileToBin` (`lib/bin-import.ts`, the Bin button's
  own function) + `addedToBinTurns` (📎 line, app line "Added to the Bin: <name>", hidden `importToBin` receipt with
  Bin id/name/kind + DIRECT_RUN_MARK); pdf/text → the panel's reader; xml/fcpxml/aaf → importTimeline; else loud
  `cantReadLine`. Hook: `noteAddedToBin`/`noteFileProblem`. Test: `__tests__/ad-file-door.test.ts`.
- `ad-script-tools.ts` / `ad-script-reader.ts` / `ad-reading-tools.ts` — readProject, importScreenplay,
  runFilmCheck (AD-F1: calls `lib/film-check-run.ts runFilmCheck` — the button's run — on `screenplayPrintout`
  of the open version's lines, awaits it, returns count + ≤8 {quote,reason,suggestion}; no page jump) +
  readFilmCheck (reads:true, saved findings + `changedSince`), renameProject, readScriptAgain (Step 2: awaits the import's own AI script
  read `lib/technical-script/run`, costly/ask; CONFIRMS counts techLines + their shots); the MAP-not-the-book script reader; scriptMap/readScene/findInScript.
  The three reading tools are REGISTERED rows in `AD_TOOLS` (ad-tools.ts imports `scriptMap`, `readScene`,
  `findInScriptTool` from `ad-reading-tools`), classification `reversible` — so the outside list can name them.
- `ad-shot-picture.ts` AD-FIX F1 (2026-11-17): `shotPictureStop(args)` = EVERY makeShotPicture check (missing Bible pictures → names the exact retry `makeShotPicture { shot, anyway: true }`; `size` via picture-cell `shotPictureSize`; scene-check `pictureCastStop`; shot-description `pictureGateStop`; the page) — its `precheck` (before any card) AND the top of `run()` (before the Composer). `shotPictureArgs` folds the aliases the brains send (`goAhead`/`force`/`withoutBiblePictures`, "yes"; `resolution` → `size`). The asked size rides ONE render by shot id (`pinShotPictureSize`). The card shows the Composer's paragraph (`composedFor`, filled by the check). `normCode` reads "Shot 1A of scene 1". Lock `ad-shot-picture-klotho.test.ts`.
- `ad-shot-picture.ts` AD-FIX F4 (H7): off the storyboard `shotPictureStop` OPENS it (ad-page-wait `getADNavigator` + `openSectionAndWait`, the openSection door's own wait) and goes on to the card — one ask; no navigator = plain refusal; `navigateForMe` is gone. `ad-loop.ts documentNote` (KR-18): a file with no words = one line on what it is + ONE question, never an unasked summary. Lock `ad-fix-f4-lock.test.ts`.
- `ad-bible-tools.ts`, `ad-shot-picture.ts`, `ad-quick-piece.ts`, `ad-picture-models.ts` — Bible, shot
  pictures, quick-piece storyboard, picture-model choice. **One Story Bible (2026-11-10):** the Story Bible is the only
  Bible; the Writer's Room tab is "Characters & Places" (the writer's view of the same entries). addBibleCards /
  quick piece / look book write ONLY through `lib/bible-actions` (`createEntry` / `writeEntry` / `setEntryFacts`):
  looks → the entry's look paragraph (`profile.text`), wardrobe, personality → inner life. `bibleStatus` lists every card
  + picture state in its message (H-RUN-17); `showCastTiers` says "done" (H-RUN-18). `ingestVisualBible` is
  NO_SPEND_ASK_FIRST (plain yes/no, no pay card) and splits a one-line look book at the known names
  (`visual-bible-mapper inlineSubjectLooks`, H-RUN-65). `ad-direct-style.ts` `directingStyleFor` (H-RUN-3): presets /
  aliases only (beat-extractor `STYLE_ALIAS_MAP`); words naming one preset map to it and say so; else refused.
  Lock: `__tests__/one-story-bible-lock.test.ts`.
  ONE NAME RULE (2026-11-16): addBibleCards / quick piece / the addBibleCards change check (`ad-change-check.ts`) find a
  card by `findEntryByName` (lib/entity-name-key) — "MARIA'S KITCHEN" = the "Maria’s Kitchen" card. Lock:
  `__tests__/script-coherence/one-entry.test.ts`.
  `addBibleCards.destroys` asks "Replace the words on …?" ONLY for a replace:true card that already has real words
  (2026-11-09: a just-made empty Lena asked). `ad-bible-canvas-tools.ts` (Job 1/2): putBibleOnCanvas, newBibleOnCanvas,
  `pickLocationRoom` (location's floor plan = its scene, made if none → coverage-actions pickRoom; CONFIRMS reads the plan's
  roomId back); Job 3: `putCoverageCardOnCanvas` (vpb/coverage-card putCoverageCardOnCanvas; returns the loose scene id) +
  `addCoverageCamera` (one shot row + giveShotACamera). Every other blocking step = the existing coverage tools on that scene
  id: `ad-coverage-tools sceneIdOf` accepts a LOOSE scene by its id only (never by number / heading — it stays hidden).
  Job 4: `attachCoverageToScene` (LAST in AD_TOOLS; vpb/coverage-card attachCoverageToScene, `to` = number / heading / id;
  CONFIRMS reads the hidden scene empty + the screenplay scene holding it). putBibleOnCanvas / putCoverageCardOnCanvas call
  `doors.reveal`; ad-canvas-card-tools putOnCanvas asks `free: true` (visibleSpot) like every other put door.
  ad-budget prices `buildLocationSet3D` (`priceLocationSet`: WORLDLABS_USD_PER_WORLD, 0 when resumable).
  `editShotPictureArea` (ad-shot-picture.ts) — fix ONE part of a shot picture (inpaint-style); box optional.
  **`setShotTake` (t_9c30fb3b, 2026-11-01)** — switch a shot's current take: params `{shotId, take}` where
  `take` = a ref from `media.imageVersions` OR a label/letter ("B", "Take B") matched via
  `imageVersionMeta[].label`; calls `setShotCurrentTake` from `@/lib/shot-picture-edit.ts` and replies
  "Shot <label>: Take B is now the current take." Registered in `ad-tools.ts` next to `editShotPictureArea`.
  Trap: `editShotPictureArea` edits the CURRENT take only — to start from an older take, call `setShotTake` first.
- `ad-shot-ingredients.ts` — **`setShotIngredient` (Job 15)**: `{shotId, ingredientId, on}` → `lib/shot-ingredients setShotIngredient`, the SAME function the card's Ingredients click calls. Test: `__tests__/shot-ingredients.test.tsx`.
- `ad-compose.ts` — **`composeShotPicture` (Job 12)**: `{shotId, steps[]}` layers on the shot's CURRENT take via THE
  compose-actions (`applyComposeSteps` → `saveAndFlattenCompose`, same functions as the Layers buttons) → ONE new take
  (`saveShotPictureTake(…,'compose',{compose:{docKey,…}})`, reopenable). Ops: addLayer(mediaKey|take)/cutOut/setTransform/
  cornerPin/opacity/blur/colorMatch(layer, strength 0–100, default 100 → `colorMatchAction`, free)/hide/show/
  moveLayer/removeLayer/**brush** (Job 20: eraser|restore|blur|clone over `area` box or `{find}` → deps.locate =
  `locateInShotPicture`; clone `source` box/offset/find) + **crop/adjust** LAST (Local tab's cropImage/adjustImage via
  `planPictureSteps`/`runPictureSteps`; recipe `local:{steps,width,height}`); layers by name/id. `runComposeShotPicture(args, deps)`
  is the testable core; browser deps are lazy in `run()`. Costly: price = cutOut count × the Remove BG manifest's
  `costEstimator` (`resolveAndPriceRemoveBackground` in ad-budget); no cutOut = 0; unknown → null (asks). MEDIA_CHECKED.
  Test: `__tests__/ad-compose-tool.test.ts`.
- `ad-media.ts` — image/video/voice/sfx generation (client-only; lazily imported by tools). Every output
  carries the durable landing facts (mediaKey, binAssetId, `binLabel`, seconds/W×H/cost) and files its Bin
  asset under a label built by the exported pure `binLabel(engine, [source→target], fallbackNoun)` — engine
  first, so the Bin is searchable by the engine the director named (t_d3672269).
  `pictureWordsOnly(text, engineNames)` drops engine/price lines ("Nano Banana 2 through OpenRouter — $0.067") so
  only the description reaches the model (H-RUN-73; `adGenerateImage` + the Generate sheet).
  `adGenerateImage` names its Bin picture with `pictureTitle(description)` ("Rainy diner window") — never the engine
  (H-RUN-78; the engine stays in the lineage line) — and sends `makeImageSend(aspect, quality)`, the priced object.
  `ad-executor`: a generateImage ask card's args carry `providerId` = the cell the card priced (`BudgetVerdict.cellId`).
- connector-director-cards (owner 2026-11-27, lock `connector-director-cards-lock.test.tsx`): bridge `runWithClick` — an
  `ask-director` refusal starting `ASK_START` → `putCardUp` with `choices` (START_CHOICES, words `startFromCardWords`); the
  click (`approvePending(choice)` → `decide(true, choice)`) sets `startPickedOnCard` (ad-muybridge-tools, read by
  `startFromPrecheck`) for the ONE re-run, then clears it. `putCardUp` = every bridge card: opens the AD + a Sonner
  "waiting for you" pop-up [Open the AD] until answered. Start-from asks name the PASSED engine (`namedEngineArg`).
  Overlay: `pending.choices` card; the generateImage card shows `pending.prompt` (no $ — NO-PRICES) above Generate image.
- start-from-rule (owner 2026-11-27, lock `start-from-rule-lock.test.tsx`): makeSegment's precheck runs `startFromRule`
  right after `startFromPrecheck` — no startFrom passed / none on the shot → shot-video-plan `pickStartFrom(stored, plan.has)`:
  picture only → First frame, pieces only → Ingredients (args.startFrom + args.startFromSaid, the line the run's result
  starts with; written to the shot only by placeAndMake), both → `askDirectorStart` (connector card), neither →
  `startFromNoneLine`. planPrecheck: the auto pick on an engine without that tool → `startFromEngineOffer` (toolRankings
  + closestEngines), never a swap.
- `ad-outside.ts` — the MCP-ready outside door; `ad-mcp-live-bridge-hook.ts` exposes the executor on
  `window` for a headless Node MCP client (dev-only, NOT advertised). MCP-HONESTY (owner "all 3", 2026-11-20):
  `callTool` never reads the caller's `approved`; a needs-approval outcome → `askDirectorOnCard` puts up the AD
  chat's OWN card (store `pending` with `decide`; use-assistant-director `approvePending` / `rejectPending` call it
  instead of the chat loop) and waits `APPROVAL_WAIT_MS` (10 min): yes → ONE re-run `{approved, card}`, no / timeout →
  `NOT_APPROVED`, card closed by another door → `APPROVAL_GONE`. Off / cap = the executor's own gate. Every answer
  carries `note` (ad-loop `studioNote`, read by scripts/ad-mcp-reply-check.ts) + `stateReport` (`bridgeStateReport` =
  `HAPPENING_RULE` + `gatherStateReport`). Test `ad-mcp-live-bridge-honesty.test.tsx`.
- AD-S2 three layers (owner decisions 2026-11-04): `ad-persona.ts` `AD_VOICE` (how any AD talks) + `STORY_CRAFT` +
  `buildADSystemPrompt()` (the ONE assembly the chat route calls: voice → character → operations → STORY_CRAFT →
  language → rules + tools); `ad-persona-character.ts` `ADCharacter` {id = preset id | 'custom', name, presentation,
  notes, directingStyle, alwaysQuestion} + `buildCharacter(c)` (pure; per-character memory attaches here later);
  `ad-persona-operations.ts` `AD_OPERATIONS` (HOUSE RULES header + reply-language rule + always-on work rules) and
  `AD_PROCEDURES` (quick-piece → project/bible/storyboard = every page; story-steps → story; directing-a-scene →
  coverage; writing-a-scene → write), sent by `operationsFor(page, loadedAreas)` when a department is shown (page or
  listMoreTools — same rule as `isToolShown`). The client sends `persona.id` (`activeCharacterId()`), `adPage`,
  `adLoadedAreas`. Test: `__tests__/ad-persona-split.test.ts`.
- `ad-persona.ts` / `ad-persona-presets.ts` — the film-crew voice. t_6e479fe5 (2026-10-30): each preset
  also carries `directingStyle` (walt classical, pyotr soviet-montage, dani classical-comedy, margaux
  french-new-wave — an engine DIRECTING_STYLE_IDS id). `applyADPersonaPreset(id)` (ad-persona-presets.ts)
  is the ONE function a Settings pick calls: personality/name/presentation/voice AND
  `usePipelineUIStore.setPreferredDirectingStyle` — the SAME setter the shot list's own "Directing:" pick
  uses. `directingStyleLabel(id)` turns an id into plain words ("classical-comedy" → "Classical Comedy")
  for the Settings line ("Walt directs: Classical") — no second label table. `AD_PROCEDURES` 'directing-a-scene' carries the
  shared "directing a scene" workflow (persona's ALWAYS question + its own guess leads; then the turn
  question with its own guess; "skip"/"next" uses the guesses; a yes calls `setSceneTurn` (now takes an
  optional `answer` that writes `Scene.dramaticPurpose` via `updateScene`, read back) then `coverScene`;
  "What would Margaux do?" asks her question then calls `coverScene` with HER style as a proposal — never
  touches the Settings pick). Attitude only ever shapes tone/order — no tool/executor/change-check code
  branches on `personalityNotes`/`voiceNotes` text (guarded by `__tests__/ad-persona-directs.test.ts`).
- AD-P1 voices (owner approved 2026-11-06): the four preset TEXTS live in `ad-persona-preset-notes.ts` (pure, no
  imports): `PRESET_NOTES` (Who · memories · How they talk · Pacing · ALWAYS · the three same moments, plain text),
  `LEGACY_PRESET_NOTES` (the pre-11-06 texts, byte-for-byte), `presetIdOfNotes` (new OR legacy exact match — used by
  `activeCharacterId`, `activePersonaDirectingStyle` and the Settings picker) and `migrateLegacyPresetNotes` (the
  settings store: persist v5 `migrate` + `onRehydrateStorage`, edited notes untouched). `PERSONALITY_VOICE_RULES`
  (ad-persona-character) = the shared voice page, appended ONCE right after the notes by `buildCharacter` whenever there
  are notes; never for plain "AD"; house rules still after. Only the active personality is sent. Test `ad-persona-voices`.
- AD-F16 say it once (owner approved 2026-11-07): `SAY_IT_ONCE` (ad-persona) rides INSIDE `AD_VOICE` (every AD,
  plain too): shot description + model reason in the plan only; each progress line = only what is new, one short line.
  `PERSONALITY_VOICE_RULES` adds "personality shows in word choice, never in saying a thing again" + `STORY_ONLY_ALWAYS`
  (#48: an ALWAYS question / character inner life only on story work, never a logo/sign-in art/test). Test `ad-say-it-once`.
- `ad-recorder.ts` run-map-1: a `director-message` opens a TURN — every 'director-chat' event until the next one gets `payload.turnId`; `noteADBrainCall(jobId, stepIndex)` (askModel, right after `metricsStep`) makes later `tool-step` / `approval` / `honesty-catch` / `honesty-pass` events carry that brain call's `jobId` + `stepIndex` (= `ad_model_calls.job_id/step_index`). Payload's own fields win; Axon MCP sources are never stamped. `ad-reply` is recorded for EVERY brain call (a failed one with `failed`), with `skillsAttached`/`skillsLeftOut`/`jobId`/`stepIndex`/`ms`. `honesty-pass` is recorded inside `ad-honesty.verdictStep` from the same counts as the "passed" line (migration 031; until then api/ad-record stores it as 'verdict' + `recordKind`). Lock `run-map-record-lock.test.ts`.
- `ad-recorder.ts` `currentADTurn()` (app-events) = the open turn as {sessionId, turn: the director message's seq}; it stays until the next message, so callers check the AD is busy.
- `ad-recorder.ts` `beginADWork`/`endADWork`/`isADWorking` (the AD is working) + `beforeADWorkEnds(fn)`: runs just before depth 1→0 (Muybridge saves the AD's pending edit there → authorship `by:"ad"`); a throwing listener is logged, never blocks the end.
  G3 KR3-11: `asSystemWork(actor, fn)` / `systemWorkActor()` — the app's own sync work (technical-script run.ts wraps `applyTechScript` as "script read") → ad-record-host records `system-edit` {actor}, never `director-edit`. The host's AD-made map is keyed `madeKey(projectId, id)` (script ids like 'auto-voice-over' repeat across projects); `madeSince` is empty when the step changed the open project (openProject "made" every item before). Lock `ad-fix-g3-record.test.ts`.
- `ad-continuity.ts`, `ad-recorder.ts`, `ad-record-host.ts` — script-supervisor eye + experience record. `checkShotContinuity(shotId)` / `checkSceneContinuity(sceneId)` compare current state vs rendered and return `{ok, issues, message}`. `locateInShotPicture(shotId, fix)` (t_22804eba; t_538f16f5 Part D) — finds a TIGHT box in a shot picture for editing: asks the eye for a box around ONLY the named objects; if >25% of frame area, asks ONCE more with "too big — box only the <thing>, nothing else"; still too big → throws plain error; accepted box padded 4% each side (clamped 0–1); returns `{box, note?}` (note = found somewhere other than the user said) or `{box:null, seen}` (one line of what IS there); THROWS the check's own message when `ask()` didn't run (t_8897179e). `checkPictureFix(shotId, fix, beforeRef?)` (t_0d4c8869; t_8897179e) — verifies a fix was actually made: with `beforeRef` sends TWO pictures ('Before the edit', 'After the edit') and compares inside the edited area (catches collateral changes); returns `{ok, issues}`; `ok && issues.length===0` means the fix took.
- `ad-export-tools.ts` (AD-E1) — `exportProject` → `lib/storytown-project exportProjectFile()` (File → Export .storytown;
  authorship record sealed in) and `exportScreenplay({format: pdf|fdx|fountain})` → `lib/screenplay-export exportScreenplay`
  (the File menu's PDF/FDX/Fountain via useFountainIO). Area `project` (every page), `reversible`, no ask, SELF_CHECKED;
  downloads only, nothing uploaded. Returns file name + size, or the REAL error. The state report's "Files:" line names
  both by key. Test: `__tests__/ad-export-door.test.ts`.
  Save window (live 2026-11-10 hang): `exportProjectFile({onPicker})` tells the tool when the picker opens/closes → app line
  `PICK_LINE` "Pick where to save it in the window that opened." (appLine: always shown), `PICK_NUDGE_LINE` after 30 s, the AD
  stops waiting after `PICK_GIVE_UP_MS` (120 s; the late real end is posted as an app line); cancel = `CANCEL_LINE`
  "Export cancelled — nothing saved." (ok:false, never a success). Test: `__tests__/ad-export-picker.test.ts`.
- `ad-manners.ts` (owner rule 2026-11-11, LOCK `ad-no-unasked-changes.test.ts`) — talk freely, change only on request.
  F3 KR-7: `isDirectJob(directorWords)` (make/send/read/render/…): a story question is held until a tool of the message changed or made something (`didWork`, ad-loop). STORY words + "lying", "lie to themselves", "believe … isn't true".
  G3 KR3-14: a reply that was ONLY a held story question is never a dead turn — ad-loop re-asks once (`mannersNote`), then `NOT_DONE_LINE`; an empty reply after any hold (`held`) → `NOT_DONE_LINE`. KR3-13: ad-loop `pictureLead(tool, lead)` — before an `IMAGE_TOOLS`/`VIDEO_TOOLS` (ad-budget) call the lead is one sentence ≤ `PICTURE_LEAD_MAX` or nothing ("Picture talk · held back" step); house rule line in ad-persona-operations.
  `gateStoryQuestions(text, {projectId, directorWords, beforeJob})` holds back a story question (`isStoryQuestion`: an
  inner-life "?" that isn't an offer) when the job isn't done (reply carries an action / plan steps open), it was asked
  before in this project (`sameQuestion` ≈ Jaccard ≥ .6; localStorage `storytown-ad-asked-questions`), the director said
  "no questions" (`saysNoQuestions`, until `saysAskAgain`), or it is a 2nd one in the reply. ad-loop `gateQuestions` runs it on
  every shown reply + on the words beside an action; a hold = a "Manners ·" work step, never a send-back.
  Unasked change → `withUnasked` sets `ADToolResult.unasked` → `recordStep` adds an `appLine` with `undoOffer`
  (`unaskedLine`) → the overlay's ONE Undo (newest offer only) presses the app-wide Ctrl+Z. `ad-world.unasked` also
  counts a NEW `script.lines`/`timeline.tracks` entry (`WATCHED_ADDS`) unless the tool's WIDE_SCOPE allows it.
  Notes: `approvesOfferedNote` (ad-notebook-filing) = a yes to a note the AD offered. Show-first: ad-loop checks the
  director's last TWO messages (`directorMessages`) — an answer to the AD's question keeps "show me first".
- `ad-thinking.ts` — `splitThinking(reply)` → `{thinking, said}`: tagged (`<think>`/`<thinking>`/`<reasoning>`, gpt-oss
  `<|channel|>analysis`) or untagged reasoning (`looksLikeThinking`: 2+ machinery/planning markers — "action block",
  "planJob", "Let's emit", "we must", "could say"…) → the "Thought for Ns" row's `stepDetail` (Show work steps only), never
  the reply bubble; the ad-action block is kept. Applied in ad-loop, ad-media-wrapup and the hook's live stream.
  A thought-only turn is an `empty-promise` (sent back once, then the "never started" heads-up). Test: `ad-thinking-leak.test.ts`.
- `ad-authorship-tools.ts` (AD-A7) — `authorshipStatus` → `lib/authorship/app/status` `currentAuthorshipStatus(projectId)` +
  `statusWords(status, name)`, the SAME door as Settings → Authorship (no keeper/IndexedDB reads here, lib is Axon's lane).
  Area `project`, `reversible`, reads only, SELF_CHECKED; personal copy: + `accountLine(accountStatus())` (lib/personal-account; never signs in/out), and with no project it still answers that line; no project → "Open a project first."; the state report's
  "Authorship:" line names it. Description bans "saved in/backed by Bitcoin". Test: `__tests__/ad-authorship-tool.test.ts`.
- `use-assistant-director.ts`, `use-ad-page-context.ts` — the React hook + page-context ("eyes").
  The AD's request body carries ONE key bag, `llmKeys` (getLLMKeyBag) — no separate `openaiKey` field (KEEP-3).
- `ad-brain-check.ts` (KEEP-3) — "does the AD have a writer?": `adHasBrain(getLLMKeyBag())` = the Bridge's
  `canRun('llm-chat', adKeyBag(bag))`; `adNoBrainLine` / `AD_NO_BRAIN_LINE` = the window's "I need an AI key to work."
  Used by the overlay's `useHasAnyBrain`. Test: `__tests__/ad-brain-check.test.ts`.
- **AD-M1 chat in the cloud** — `ad-chat-cloud.ts` (client): signed in → `ad_chat_turns` (migration 019) is the truth;
  the store (`stores/ad-conversation-store.ts`) numbers every turn per project (`seq`, never reused, survives Clear;
  `panelStart` = first seq of the current chat; `cloudSaved[pid]` = last confirmed seq, absent = browser-only chat)
  and calls the installed `ADChatSink` (`setADChatSink`; installed by OpenThoughtProvider when signed in). Saves are
  batched (~1 s), in order, insert-ignoring-existing; failure → `chatSaveError` panel line + bell once per reason,
  retry, never dropped. Open = latest 50 not-archived + the one-time move of a browser chat. "Show earlier messages ·
  N more" (`components/assistant-director/ADEarlierChat.tsx`) pages 50 into `earlier` (display only, never resent).
  Clear = `archived_at` (no delete anywhere). `ad-chat-summary.ts` (client) + `ad-chat-summary-server.ts` +
  `/api/ad-chat-summary`: every 20 dropped entries → previous summary + new whole exchanges → the cheapest text model
  on the user's key via `route()` (task `ad-chat-summary`, economy) → ≤500 words → `ad_chat_summaries`; sent as
  `summaryNote` ("SUMMARY OF EARLIER CHAT (written by the app): …") in place of `droppedNote`; Usage + `ad_metrics`
  kind `memory` (server-only); failure → bell + droppedNote. `sendWindow` (ad-send-order) counts cloud-only older
  entries via `olderOnlyInCloud` (first held seq − panelStart, never `panelOlder` alone); `olderForSend` = the note. O1a part `summary` is carved out of history (`adSummaryChars`). Tests: `ad-chat-cloud`,
  `ad-chat-summary`, `ad-chat-migration`.
- **AD-M2a notebooks** — `ad-notebooks.ts` (client, zustand `useADNotebookStore`): director sheet · personality notes
  (persona id = `activeCharacterId()`, follows the AD across projects) · production book (project id, stays on a persona
  switch) in `ad_notebook_lines` (migration 021; 020 = guest pass elsewhere). The ONE set of functions the AD tools AND the
  M2b Settings panel call: `saveNotebookLine`, `archiveNotebookLine` (archived_at, never a delete), `answerDirectorProposal`
  (Yes = saved with author 'director'; No = nothing), `ensureNotebooks`, `notebookBlock`/`notebookBlockFor`. Sizes in
  `ad-notebook-sizes.ts` (pure; 4,000 / 3,000 / 8,000 live chars; the route reads `NOTEBOOK_BLOCK_MAX`). Refusals
  (loud): full "(used / limit)", secret (`ad-secret-scrub.ts` `looksLikeSecret`, the O1c scrubber + spoken passwords),
  signed out. Tools `ad-notebook-tools.ts`: rememberInProductionBook, rememberInMyNotes, proposeForDirectorSheet,
  forgetLine (area project, right before the guest tools, SELF_CHECKED); result `data.notebookMemo` → `recordStep` →
  `ADTurn.notebookMemo` → `components/assistant-director/ADNotebookLines.tsx` ("Saved to … · Undo" / "Yes · No").
  Hook sends `adNotebooks`; `buildADSystemPrompt({notebooks})` puts it LAST (part `memory`, O1a `chars.memory`).
  AD-P2 wording: the descriptions say WHERE a note goes — the director's way of working → proposeForDirectorSheet,
  this project → rememberInProductionBook, own notes ONLY for that personality's own take/style (★1 misfile:
  "quick drafts first" landed in Pyotr's notes and Walt never saw it). Test `ad-persona-switch.test.tsx`.
- `ad-persona-switch.ts` (AD-P2) — THE personality switch: `switchADPersonality(id)` ('pyotr'… / a name / 'plain')
  is the ONLY caller of `applyADPersonaPreset` (guard test walks src). Three doors call it: Settings → AD
  (`ADSettingsTab`), the AD chat header picker (`components/assistant-director/ADPersonaMenu.tsx`, the name IS the
  button), the AD tool `switchPersonality` (`ad-persona-tools.ts`, area project, SELF_CHECKED, registry slot right
  before the notebook tools). Plan rule from `planFor(tier).personalitySwitch` (plans.ts, the ONE source): Pro = any;
  Free = ONE pick (account `user_metadata.ad_personality_pick` via `auth.updateUser`; existing accounts = the preset
  set now; the same one + Plain AD always OK); refusal = `proRefusal(name)` on every door (header/Settings: toast +
  Settings → Plan; tool: same sentence + "offer the Plan tab"). Reads who is on BACK (`activePersonalityOrPlain`).
  On a change the APP adds `switchLine` as an `appLine` step turn (never sent to the model): "Walt is on the picture.
  Briefed from the production book (N decisions) and your director sheet.", N = this project's live production lines
  (`ensureNotebooks` for the new persona). Notebooks untouched. Account fed by `use-persona-account.ts`
  `usePersonaAccountSync` (overlay + Settings; headless = signed-out Free). Test: `ad-persona-switch.test.tsx`.
- `ad-guest-tools.ts` (KEY-G2) — owner-only guest passes: `addGuestBudget(guest, dollars)`, `setGuestOn(guest, on)`
  (OFF asks first via `destroys`, plain yes/no). Same functions as the /observability Guests tab
  (`lib/observability/guests-actions`); the server 404 is the guard. Department `guests` (page welcome, More tools
  elsewhere); right before the AD-T4 picture tools in the registry; SELF_CHECKED. Never a key tool: keys are typed by the owner only.
  Honesty kind `memory-claim` ("I'll remember", "Noted") needs an ok remember*/propose* receipt. Test: `ad-notebooks`.
- **AD-M3 filing** — `ad-notebook-filing.ts` (pure). M-1: `aboutDirectorsWay(text)` (EN+ES; "the director prefers/always…",
  "you prefer", "they want … first"; a "wants/prefers" line naming ONE project thing = a decision) → `remember()` in
  ad-notebook-tools turns it into the director-sheet proposal (`propose`, same as proposeForDirectorSheet), `say` = the step
  line. M-2: `recordStep` adds `bookAskNote()` ([studio:book]) to the hidden note ONCE per move when a non-look, non-notebook
  step succeeded, the job has nothing left and no book line was saved (`bookAskAfterStep`); the F10 `wrapUpNote(…, askBook)`
  carries it too — H-RUN-34/78: ONLY when the director's message asked for a note (`asksForBook` → ad-loop
  `markBookWanted`; the wrap-up checks the director's words); `rememberInProductionBook` inside an AD move refuses
  without that ask. The reply's ```ad-book``` block → `takeBookLines` (stripped, ≤3) → `fileBookLines` (ad-loop): only if
  asked, skips lines already in the book, each via `executeADTool(rememberInProductionBook)` + `recordStep`, BEFORE the
  reply is shown/checked. No extra AI call. Test: `ad-notebook-filing` (probe lists pinned).
- `ad-picture-tools.ts` (AD-T4) — `expandPicture` (px or % per side, optional fill words), `upscalePicture` (2|4, face),
  `editPicture` (Change by words), `anglePicture` (the editor's 8 looks) on ANY Bin still (binId or mediaKey). Each calls
  the SAME `lib/image-tools/picture-actions` function as the picture editor's Expand / Upscale / Change / Angle button,
  with the editor's picked engine (`pictureEngine`); result = a NEW Bin still (`saveNewStill`: putMediaToBin + ad-gen
  MediaKey + lineage → the source), original untouched; reply via `binLanding`. Department `muybridge` (same as
  generateImage), LAST in the registry, `costly` (ask card; ad-budget `resolveAndPricePicture` prices the picked engine),
  MEDIA_CHECKED. Errors: `reasonOf` = the plain line + the provider's raw words (`BridgeError.detail`); no engine →
  `missingKeyLine` names the key. Honesty topics: extend/expand/outpaint → expandPicture, upscale/sharper picture →
  upscalePicture (above makeIt4k). Tests: `ad-picture-tools.test.ts`, `picture-actions.test.ts`.
  AD-T4b: `expandPicture` also takes `ratio` (= `EXPAND_RATIOS`, the editor's Target aspect list) + `place`
  (center|left|right|top|bottom) → `frameFromPlace(w,h,ratio,placeForRatio(…))` (image-tools/expand-frame; the editor
  calls the same two); ratio + sides = loud error; reply = real size + shape (`shapeWords`).
  hole #42: `allRound` ("20%", 1–100) = the editor's "Add space: all round" → `frameAllRound` (same fn, centred, equal
  margins); allRound + ratio/sides/place = loud error before any call; reply adds "(N% more space all round)".
  `saveNewStill` stores the
  result's width/height in the recipe params. AD-F13: EVERY still in `listBin` says `WxH` — bin-store
  `binStillSize` (saved `asset.width/height` → recipe → decode once with image-recipe `readImageSize`, then SAVED via
  `updateBinAsset`); unreadable → "size unknown (couldn't read the file)". Expand's reply = "A×B → C×D: added N px of
  height (6 on top, 6 at the bottom)" (`expandGrowthWords`, sides from the frame sent). Tests: `ad-bin-picture-sizes.test.ts`.
  `enhanceFace` (AD_FACE_TOOLS, appended after openSkill) = the editor's Face tool: `facePicture` with the Face pick
  (`pictureEngine('image-edit')` = Face Enhancement), no upscale; costly, MEDIA_CHECKED, priced in ad-budget; honesty row
  "retouch/clean/fix … face" sits first among picture rows (a sentence with "only" falls through to the edit row).
  AD-F2: optional `engine` = a face model BY NAME from the Face tab's own list (`faceEngineFor`, from
  `pictureEngine('image-edit').options`); unknown / not offered → loud, via the tool's `precheck` (executor, before the
  ask card); a different model coming back (bridge `provider`) with a named one = refuse, nothing saved; the reply says
  the model + `faceSizeLine` (kept WxH / came back WxH, smaller|bigger). ad-budget prices the named model.
  AD-F4: `ratio` expands come back EXACTLY that shape (picture-actions trims the engine's rounding; the reply says
  "<model> made WxH; a few pixels at the edges were trimmed"); the model named + priced comes from `expandRoute`
  (a frame engine like Bria Expand is no longer mislabelled "Google Gemini" nor left unpriced); no pick → the cheapest
  frame engine (resolveEnginePick). Tests: `ad-expand-exact-shape.test.ts`.
  Tests: `ad-expand-ratio.test.ts`, `ad-enhance-face.test.ts`, `ad-face-model.test.ts`.
- `ad-skills.ts` (AD-K1) — craft playbooks (Agent Skills format): `AD_SKILLS` getting-started · pictures · video · sound ·
  muybridge-editing (start here) · muybridge-canvas · muybridge-timeline · muybridge-finishing (on 2026-11-10) ·
  model-list (`shared`, not in the index), bodies VERBATIM from `~/StoryTown/internal/ad-skills/<name>/SKILL.md`.
  `skillIndex()` (header + `- name: description`, 1720 chars = the test cap since storyboard-page) is appended LAST by `operationsFor` — same on every page.
  `openSkillText(name)` → body (+ the model list for pictures/video/sound/storyboard); unknown → names the real skills.
  `ad-skill-tools.ts` `openSkill` = area project, reversible, LOOK_ONLY, LAST in the registry; the page rides in
  `data.text` (studioNote sends it as plain text), the step line stays short. Test: `ad-skills.test.ts` (also: every
  `area: 'muybridge'` tool is backticked on a Muybridge page; known gap pinned: moveClips, relinkShotClip).
  Shared page `ltx-prompts` (maker-length-builds 2026-11-15) = LTX's own prompting guide (6 elements, one present-tense
  paragraph, 4–8 sentences, multi-shot cuts, single take for i2v, Dub-It template, Prompt Enhance on/off + say when on);
  the video page's "Wording a shot" item 8 sends LTX shots there. Lock: `maker-length-builds-lock.test.ts` (e).
  Trap: only real AD tool keys may be backticked in a page body (ad-skills.test) — write setting names plain.
- `ad-skill-attach.ts` (owner 2026-11-24: the AD opened a page on its own 0 times) — the APP attaches the pages.
  `skillsToAttach(page, directorText, loadedAreas)` = `SECTION_SKILLS` (one slot per AD_PAGE; empty = no page yet) →
  `WORD_SKILLS` (plain words, in the order they appear) → `AREA_SKILLS` (opened departments); no duplicates.
  `attachSkills(names, cap)` = whole `openSkillText` pages up to `ATTACH_CAP` (24k); the model list rides once; a page
  that doesn't fit is NAMED in the head line ("Also fits: X — openSkill it"), never cut. The hook pushes the block LAST
  into the page context (rides on the latest message → the full record's `pageContext` part shows it); `ad-reply`
  records `skillsAttached` / `skillsLeftOut`; dev console "AD skills attached: a, b". studioNote never cuts openSkill;
  every page ≤ `SKILL_PAGE_LIMIT` (12k). Lock: `ad-skill-attach-lock.test.ts`.
- `ad-maker-guides.ts` (owner GO 2026-12-10) — each MAKER'S OWN prompt guide, word for word, for every model we carry.
  Pages = `src/lib/maker-guides/` (outside this folder: its text is not code the folder scans count) (generated by `scripts/sync-maker-guides.mjs` from `~/StoryTown/internal/ad-skills/maker-*/SKILL.md`):
  `pages.ts` (list: name, maker, licence, engines, sources) + `open/` and `reserved/` (one lazy `import()` chunk per page).
  NOT AD_SKILLS (pages up to 60k > SKILL_PAGE_LIMIT): `openSkill` takes a skill name first, else a page name or a MODEL
  name → `openMakerGuide` → `guidesFor(engine)` (pages listing it, most specific first; else its maker's pages via
  `makerOf`; none = nothing). `makerGuideHint(directorText)` (makers named → page names only, no text) is pushed after
  the attached skills in `use-assistant-director`. /credits `MAKER_GUIDES` is built from `pages.ts`. `reserved/` is left
  out of the public copy (stays-private.txt; make-public-copy.sh writes an empty index → "not in this copy").
  `ltx-prompts` ends with a pointer to `maker-ltx` (LTX's newer 2.5 guide). Lock: `maker-guides-lock.test.ts`.
  Trap: the director's words must never reach the system prompt (cache) — attached pages go only in the page context.
  Trap: the index sits near its 1850-char test cap (was 1600; storyboard-page and coverage-page took ~120 each) — a new index line needs room first.
- `storyboard` page (storyboard-page, owner GO 2026-11-25, lock `storyboard-page-lock.test.ts`) — the picture department: readStoryboard first, Prompt Composer → makeShotPicture, ingredients / background crop / picture model / shape (film + per shot, 2.39:1 trimmed), takes (Keep selected = the director's button, NO AD door — setShotTake only picks the current), the 8 picture fixes with a shot, scene organizing, what is retired. `SECTION_SKILLS.storyboard` = ['storyboard']; WORD_SKILLS row = storyboard-only words (never 'picture'). Last in AD_SKILLS.
- `coverage` page (coverage-page, owner GO 2026-11-25 autopilot, lock `coverage-page-lock.test.ts`) — the shot list and the set: read first (readCoverage / readFloorPlan / readTechScript), names by "1C" / line number / person, one table grouped Shot list · Camera · People · Room · Lights · Background people · Background plate · Technical script · Line reads · Film rules · Cinematographer — names all 78 area-coverage tools (KNOWN_UNPAGED.coverage 65 → gone). `SECTION_SKILLS.coverage` = ['coverage']; WORD_SKILLS row = Coverage-only words (coverage / floor plan / blocking / shot list / technical script / film rules / cinematographer). Last in AD_SKILLS. Door audit: docs/ad/coverage-doors.md.
- `ad-coverage-doors.ts` (coverage-page 2026-11-25) — 4 tools, appended LAST: `removeGroupArea` / `removeGroupWalk` (Floor plan "Remove area" / "walk N ×" → background-actions clearGroupArea / removeGroupWalkPath; group = TARGET `bible-person` then groupIdOf; walk = its number in the group list, two and none named → asks; both ask first via `destroys`) + `askCinematographer` (READ_ONLY, area coverage: the 🎬 panel's proposal by shot name, ticked / yours / same) + `useCinematographerPicks` (reversible; `shots` = names in THAT scene → `pickedIds` refuses others with the scene's names; none = the panel's ticked set; a hand-set ("yours") shot asks via `destroys`). Both call components/cinematographer/cinematographer-actions. Read-back in ad-read-backs-coverage (each pick's saved Size · Angle · Lens + cameraSetBy, no other shot changed). TARGET_PARAMS `{ scene: 'scene' }`. Appended LAST in AD_TOOLS.
- `ad-bible-doors.ts` + `ad-read-backs-bible.ts` (bible-page, owner GO 2026-11-25 autopilot, lock `bible-page-lock.test.ts`) — 4 tools, area bible, appended LAST, each = the Story Bible button's own function: `renameBibleCard` (the card's name → bible-actions updateCharacter / updateLocation / updateObject; a new name that is another entry's (entityNameKey via findEntryByName) is refused naming it), `setPersonOnScreen` (the role line's On screen / Off screen → setOnScreen true / undefined; refused for a crowd or a person the script already has on screen — the button's own show rule), `setLocationDetails` (Edit details → Time of Day / Atmosphere → updateLocation; a filled box asks via `destroys`), `setLookRows` (Visual Signature chips by their on-screen label → bible-look setLookStyle; `clear` asks when a row is set). Entries via `bibleCardOf` (findBibleCard: names, refusals list names). TARGET_PARAMS: bible-card / bible-person / bible-place / WHOLE. Read-backs `BIBLE_READ_BACKS` (in CONFIRMS) read the entry / visualStyle by id. `setLookPreset` now calls the same setLookStyle. Door audit: docs/ad/bible-doors.md.
- `setPersonBody` (ad-bible-doors, previs-1b 2026-11-30) — appended LAST in AD_TOOLS: a person's body kind / height in the 3D room or `match` = the Body row's own bible-actions `setPersonBody`; read-back `BIBLE_READ_BACKS.setPersonBody` (personBody by id); TARGET `character: bible-person`; named on the bible skill page. Lock `previs-bodies-lock.test.ts`.
- `setBiblePictureVersion` (ad-bible-doors, BIBLE CARD VERSIONS owner 2026-11-26) — appended LAST in AD_TOOLS (not inside AD_BIBLE_DOOR_TOOLS: cache order): go back to a Story Bible card's picture version = the card strip's click (bible-media `setBibleCardVersion`); `destroys` always asks when it changes the picture; read-back `BIBLE_READ_BACKS.setBiblePictureVersion` (imageRef = that version's key); TARGET `card: bible-card`. The read is `bibleStatus entry=<name>` + `versionsReport` (lib/bible-versions — the SAME usedIn()). Lock `bible-card-versions-lock.test.ts`.
- `bible` page (bible-page, owner GO 2026-11-25 autopilot, lock `bible-page-lock.test.ts`) — who and what is in the film and how it looks: bibleStatus / readBackgroundCast / readLocationSet3D first, names never ids, one entry per person/place, pictures = a new take at the model's best size (shape per kind), no-picture entries are never sent as references, what lives elsewhere (Coverage / Storyboard / Write / Muybridge / Settings → Training); one table Entries · Cast · Background groups · Places · The film look · LoRAs — names all 30 area-bible tools (KNOWN_UNPAGED.bible 18 → gone). `SECTION_SKILLS.bible` = ['bible']; WORD_SKILLS row = Bible-only words (story bible / bible / cast tier / background people|cast|group / film look / look preset / visual signature / lora) — never picture / character / voice. Last in AD_SKILLS. Index cap 1850 → 1980.
- `ad-write-doors.ts` + `ad-read-backs-write.ts` (write-page, owner GO 2026-11-25 autopilot, lock `write-page-lock.test.ts`) — 4 tools, appended LAST, each = the Write button's own function: `setWriteFormat` (area write; mode menu Script / Freeform + the Story tab's Script ✓ / Freeform ✓ → lib/write-format setWriteFormat; a project field = one Ctrl+Z), `setBeatAct` (Act tag → story-store setBeatActLabel), `moveTreatmentSection` (drag → reorderTreatment), `deleteTreatmentSection` (⋯ Delete → deleteTreatmentSection; asks via `destroys`, says no Ctrl+Z). Rows by number / words / id through `pickRow` (`ad-story-rows.ts`, no store imports; one finder; `says` = words the row must hold, a mismatch refused with the rows listed) — also THE lookup's kinds `story-beat` / `treatment-section` (ad-lookup storyRow, candidatesOf). `storyDoc()` is now exported from ad-story-tools. Read-backs `WRITE_READ_BACKS` (in CONFIRMS). Door audit: docs/ad/write-doors.md.
- `write` page (write-page, owner GO 2026-11-25 autopilot, lock `write-page-lock.test.ts`) — the words: scriptMap / readScene / findInScript / readFilmCheck / listConcepts / readProject first, scenes by number + heading, the story in order (ideas → logline / summary / world → beats → treatment → scenes), import + the title-page ask (renameOffer → renameProject only on yes), Film Check, what lives elsewhere; one table The script · Bring in · The story — names all 30 area-write + area-story tools + the 4 new + exportScreenplay / renameProject / readProject (KNOWN_UNPAGED.write 10 + story 20 → gone, project 25 → 22). `SECTION_SKILLS.develop` = ['write']; WORD_SKILLS row = Write-only words (screenplay / writer's room / logline / treatment / beat sheet / film check / spell-check / scene heading / import … script) — never 'script' alone (technical script = Coverage). Last in AD_SKILLS. Index cap 1980 → 2110.
- `ad-muybridge-doors.ts` + `ad-read-backs-muybridge-doors.ts` (muybridge-page, owner GO 2026-11-25 autopilot, lock `muybridge-page-lock.test.ts`) — 2 tools, area muybridge, appended LAST, each = the canvas menu's own function through `getCanvasCardDoors()`: `addDraftShot` (right-click → Make → Shot → MuybridgeNodeGraph `addDraftShotAt`; read back: the segment is in the store with no timelineId) and `addCardToTimeline` (a card's "Add to timeline" → `addNodeToTimeline` → the timeline sink = overwrite-at-playhead; asks via `destroys` — it covers clips; new clip ids = timeline edit door read before/after, read back by id; `says` = the card's name, checked through THE lookup `canvas-card`). TARGET_PARAMS card / nearCardId = 'canvas-card'. Door audit: docs/ad/muybridge-doors.md. muybridge-playhead (2026-11-26, lock `muybridge-playhead-lock.test.ts`): +`setPlayhead` (the ruler's "Move playhead here" → timeline edit door `setPlayhead` → `actions.setCurrentTime`; atSec or after = a clip / shot by THE lookup → its end; read back ±1 frame, CONFIRMS; TARGET_PARAMS after = 'clip'); `addCardToTimeline`'s `destroys` is ASYNC (the executor awaits it) and names the card, the live playhead time (`mmss` m:ss.f) and the clips it covers by shot name (`clipNamer`); its result carries the landed start.
- Muybridge pages (muybridge-page 2026-11-26): the four SKILL.md sources re-synced from ad-skills.ts first (code = newer), then: timeline page names `moveClips`, `relinkShotClip`, `sendSoundToCanvas` / `bringSoundToTimeline` (the sound doors live where the director meets them: the clip menu / the sound card), `addCardToTimeline` + a "No tool yet — point at the menu" line; canvas page drops the retired Reframe card, names `addDraftShot` / `addCardToTimeline`. KNOWN_UNPAGED.muybridge + .sound → gone.
- `ad-unpaged-tools.ts` (owner 2026-11-24) — DATA ONLY, every list may only shrink: `KNOWN_UNPAGED` (tool keys on no
  skill page, by department; `PAGES_TO_WRITE` (sections with
  an empty `SECTION_SKILLS` slot), `INDEX_ONLY_PAGES` (page → reason), `KNOWN_MODEL_MISMATCH` (model-list table names
  not in the Studio Bridge registry — EMPTY since model-names-docs 2026-11-24; the page uses the makers' names). Lock: `ad-pages-current-lock.test.ts`. A page now naming a tool → delete its line here.
  Trap: a new tool goes on its section page (backticked), never into KNOWN_UNPAGED — the lock only lets the list shrink.
- **AD-M2b Memory panel** — `components/settings/ADMemorySection.tsx` (Settings → Assistant Director → Memory): tabs
  You / This project (+ chat summary, read-only) / <AD name> (+ picker), "used / limit", Edit · Forget · Show archived →
  Bring back · Add · Export (.md) · Delete all (typed DELETE). `MEMORY_PANEL_ACTIONS` = the ad-notebooks functions
  themselves: `notebookLines`, `saveNotebookLine`, `editNotebookLine` (author → director), `archiveNotebookLine`,
  `bringBackNotebookLine`, `personasWithNotes`, `exportMemory`, `deleteAllMemory` (re-reads; loud if rows are left =
  migration 022 not run). `NotebookScope.browse` = the panel on a notebook that may not be the AD's open one (checks read
  that notebook from the cloud). F1: exact duplicates refused in `checkNewLine` (`duplicateMessage`); a proposal's answer
  rides on `notebookMemo.answer` (store `setProposalAnswer` → browser save + `ADChatSink.updateTurn` → cloud row; 022 lets
  the 019 trigger accept ONLY that change). F2: remember* results/descriptions say the app shows the line — do not repeat.
  Tests: `ad-memory-m2b`, `ad-memory-panel`.

## How it connects
Model reply → `ad-protocol` parse → `ad-executor` (gate) → the tool's `run` → result →
`ad-loop` `studioNote` (hidden note back to the model) + `stepLine` (UI only).
Muybridge tools reach the editor through `@/components/vpb/ltx/muybridge-handle` — ONE door
per action (the canvas/menus call the SAME function), never an AD-only copy.

- t_6ab5a36b Blocking parity: `moveCoverageLight` (place or ring side), `aimCoverageLight`, `setCoverageLight` (on/warmth/high/name), `swapCoverageLight` + `removeFloorPlanThing` (destroys() asks), `duplicateCoverageLight`, `faceCoverageCharacter`, `setCharacterWalkShape`, `characterStaysPut`, `stopCameraMove` → components/coverage/blocking-actions.ts / dance-actions; all in CONFIRMS. readCoverage lines + describeShotPlacement carry `sees` + `lens`. Hand-kept list: `__tests__/ad-blocking-parity.test.ts` (in step with docs/AD-BLOCKING-PARITY.md).

- `ad-scene-write-tool.ts` (t_b1f894f6) — `writeSceneLines({scene, lines:[{type,text}], afterLineId?})` ("Write in a
  scene", Direct): ADDS action/character/dialogue/parenthetical/transition lines after the scene's last line (or a
  named line inside it) through the editor's own `updateLines(…, 'editor')`, ids from `nextLineId`; then
  `materializeScenesFromScreenplay`. Scene = heading words, project scene id, or heading line id (`findSceneSpan`,
  pure). `addScene` (ad-tools) now goes through story-steps `insertSceneIntoScript` (heading INTO the script, the
  "Convert to Scene" door). Both in CONFIRMS. Test: `ad-write-scene-lines.test.ts`.

- `ad-project-tools.ts` (AD-T6) — `listProjects` (LOOK_ONLY: name, id, last saved, shots), `createProject` /
  `openProject` (area project, reversible + `destroys()` = ask first; CONFIRMS reads the open project's id back). They
  call `@/lib/project-open` (`listProjectsForMenu`/`startNewProject`/`openProjectFromMenu`) = the SAME functions as
  the header's Project menu (AppHeader). `pickProject`: id → exact name → part of a name; two fits = loud "which one"
  with dates + ids, never a guess. Never navigates (the header's New goes to /?mode=chat; the AD stays on the page).
- `saveProjectToCloudTool` (item 12, 2026-11-15, in ad-project-tools, appended LAST in AD_TOOLS) — lib/project-cloud-save `saveProjectToCloud` (Project menu → Save Project's own `saveNow` + the online copy read back); read-back in ad-change-check OWN_CONFIRMS. Lock `ad-save-to-cloud-lock.test.ts`.
- `reportBug` (REPORTS-C, in ad-project-tools, appended LAST in AD_TOOLS, area project = every page) — the app menu's own
  "Report a bug": `sendBugReport({text, screenshot?, via:'ad'})` (lib/reports/client) + `captureScreen()` (lib/reports/
  capture), lazy. costly + `NO_SPEND_ASK_FIRST` = plain yes/no card (`Send this bug report to the Story Town team? "<140>"`
  + " (with a picture of your screen)"). `precheck` refuses blank words with a plain question. Picture fails → words still
  go, `say` "Bug report sent without a picture: <reason>"; send fails → ok:false with the thrown words. SELF_CHECKED.
  Test: `ad-report-bug.test.ts`.
- `ad-scene-delete-tool.ts` (AD-T6) — `deleteScene({scene})`: `findSceneSpan` (heading line id / project scene id /
  heading words; same words twice → loud "which one", a number is never a scene) → `updateLines(next, 'editor')` (a
  writer's select + Delete) → `materializeScenesFromScreenplay`. Ask card: heading + line count + shots/pictures on it
  (`sceneToDelete`). Ctrl+Z = the `writeSceneLines` undo (AD step snapshot); refuses to empty the whole script.
  Tests: `ad-project-tools.test.ts`, `ad-scene-delete.test.ts`, `project-open.test.ts`.
- AD-F6: `startNewProject(name, {carry})` / `openProjectFromMenu` switch the AD chat AT ONCE (`syncProject`; the
  provider's effect is then a no-op). `createProject` passes `carryForNewProject(turns)`: the director's last
  message onward (+ a just-dropped document), ONLY when there is a document (pasted script = shape-classifier ≠ prose
  or ≥1500 chars → `holdPastedDocument`, held like a dropped file). Copies without seq/verdict; old chat untouched.
  createProject's result names what the carried script is held as ("Pasted text"…) = importScreenplay's fileName.
  Tests: `ad-project-carry.test.ts`, `ad-paste-import-held.test.ts`.

- `muybridge-holes` (2026-11-11, guard `muybridge-bin-holes.test.ts`): `setShotFormat` takes `aspect` (the shot's own `seg.aspect`, refused when the model can't make it; `wholeFilm` = the card's Aspect ratio row → `useOutputAspect`); `unlinkShot what:'picture'` also cuts a cable-wired first frame through `getCanvasDisconnector` (the Shift-click cut); `deleteBinItem` (ad-bin-tools: the Bin's own `removeBinAsset`, asks first, CONFIRMS reads the Bin); `openSettings` (ad-tools: `openSettingsOn` + `lib/settings-tabs.ts`, look-only, run() reads the open tab from the screen); `showBinItem` reads Quick Look back by id (`readQuickLook`, overlay `data-asset-ids`); `duplicateClips` reports the sound copies and its read-back fails a copy still linked to an original; `treatmentToScene`/`beatToScene` take `place` and ASK when the words name no known place (`story-steps sceneHeadingFor`). **Owner 2026-11-11: `openSettings` REMOVED — the AD does not open Settings.**
- **Training Studio (2026-11-12)** — `ad-training-tools.ts`: `readTrainingStudio` (reads, every page), `explainTrainingSetting`,
  `startTraining` (costly), `stopTraining`, `captionTrainingClips` (costly, 2026-11-19: Caption all (AI); read-back counts the
  studio's AI drafts), `continueTraining` (costly, 2026-11-19: "Continue from step N"; read-back = the GPU holds the new run
  + the run record's `continuedFrom`; registered LAST) — each the page's own `training-store` action. Read-backs `ad-read-backs-training.ts`
  (in CONFIRMS); the two readers are in `LOOK_ONLY_TOOLS`. Page/area `training` (route `/training`). The state report adds the
  studio's lines (`training-report.ts`) only when something is set up there.
- **Project LoRAs (owner 2026-11-19, docs/ad/project-loras.md)** — `ad-lora-tools.ts`: `newProjectLora` (area bible; = the "What do you
  want to train?" menu: kind + realPerson / voice / soundDrives / trigger → `createProjectLora`; Voice / Sound + Control refused "Coming next"), `setProjectLora`
  (version in use + "Use on new shots", area bible), `openTraining` (the studio for a LoRA by NAME, or Settings → Training; area
  training) — the LoRAs panel's own lib/project-lora functions; read-backs `LORA_READ_BACKS` (in CONFIRMS: the entry by id / the page
  or window open). A shot's LoRA = setShotSettings / makeSegment / generateVideo `styleLora` by Bible NAME (`loraAskFromWords`, LoRAs
  only, ambiguous refused) → `setShotStyleLora`; the result, the shot read and the read-back say `shotLoraWords(shotLora(...))`.
  bibleStatus lists the project's LoRAs (`loraLines`) after the story cards; `entry=<lora name>` reads one. Registered LAST (+3 pins).
- **Make box phase 2 (2026-11-13)** — `ad-make-box-tools.ts`: `fillMakeBox` (area project, free, NEVER Generate) and
  `readMakeBox` (reads, every page) call `lib/make-box/make-fill` — the Make box's own doors (one action, three doors).
  `fillMakeBox` checks every id first (typed refusal, box stays closed), fills, and its message = `readMakeBox()` after the
  fill; `say` = "I filled the Make box for Shot C — check it and press Generate." Read-back `MAKE_BOX_READ_BACKS` (in
  CONFIRMS) reads the box again. Skill pages video / pictures / muybridge-timeline name both. Lock `make-box-ad-lock.test.ts`.
  Names (2026-11-13 fix): refs + the video target take an id OR exact name ("Maya", "Shot C") — `resolveFillNames`
  (make-fill) maps them to ids ONCE for the fill AND the read-back; unknown / ambiguous = refused with the names it could mean.

- **Playbook `pod-fix` (2026-11-12)** (`ad-skills.ts`) — a GPU tool says a model file is missing / in the wrong folder → the
  AD tells the director the fix (pod repair call, or RunPod web terminal + the one command). Source: `gpu-pod/GPU-REPAIR.md` (lab/ltx).

- **Cloud GPU (2026-11-13)** — `ad-cloud-gpu-tools.ts`: `cloudGpuStatus` (read-only) also returns the GPU line (job-status/gpu-line `readGpuLine` words: now / waiting / done + the GPU's real failure reason) — the same read as the clock menu, no AD-only copy; `rentCloudGpu` (costly; 2026-11-14 the ask card is the rent's own:
  `gpuAskEstimate` = THE pick `pickGpu` × RunPod's live rate × hours → ad-budget `estimateADJobAsync` returns `card` +
  engine "RunPod · <GPU>" + `cellId` = the RunPod id (the executor pins `args.gpu` to it); `costlyGate` puts the card + the
  limit line up in EVERY mode — a rental always waits for the click; market unreadable / no such GPU → `refusal`, no rent),
  `cloudGpuStatus` (reads, every page), `extendCloudGpu` (costly), `stopCloudGpu` — the SAME `lib/cloud-gpu/cloud-gpu.ts` actions as
  Settings and the top-bar clock. Read-backs `ad-read-backs-cloud-gpu.ts` (RunPod asked again by pod id; stop = gone). Area `cloudgpu`.
  ONE TRY (2026-11-14): a rent that failed for a reason a retry can't fix (app-bug, refused, kit-missing, over-cap, no-key,
  bad-input) is refused by `precheck` for the rest of that director message; a network failure (provider/timeout) may
  retry once. Trap: a 413 mapped to 'network' made the AD say "RunPod hiccupped" and rent twice more.
  BILLING TRUTH (2026-11-14): rent result / status / read-back say "Billing started when it was rented (setup time is billed
  too)."; status `data.billingSince` + "billing: running since HH:MM (N min)". ad-honesty: `false-not-billed` ("nothing is
  billed yet" while a rental exists — `checkReply(…, gpuRented)`, ad-loop `gpuRentedNow`) and `stale-outcome` ("failed /
  refused / can't rent" with NO tool step this message → "I haven't tried yet this time — want me to?"). Lock `gpu-billing-truth-lock`.

- `ad-maker-tools.ts` (2026-11-14) — readRecipeSettings (reads) / setRecipeSetting (maker-choices setMakerChoice; read-back MAKER_READ_BACKS from the stored choice; target = segmentId, clipId + tool, or cardId = a canvas tool card on your GPU) / readTakeWords (reads, takeWordsOf). `fillMakeBox settings` / `generateImage settings` carry the same choices (maker-doors-lock). makeSegment + runGpuTool receipts carry `madeWithLine` + StoryTown's rewrites.

- GUARD Q2 (2026-11-18): `ad-honesty-grounded.ts` `dropIdTalk` — an AD sentence about an "id" is dropped from the shown words (ad-loop `plainToolWords`, the stream too) (KC12-5). makeSegment's card ends "Wait: …" (`pastWaitFor(segmentId, pick)` = `pastRunsWait` over the Usage log, KC12-3). listVideoEngines / switchShotPickTo / `shotUsableNow` check engines at the FILM's shape (`shotShape`). setShotSettings' kind word = `shotJobLabel`. Locks `guard-q2.test.tsx`, `whole-path-lock.test.tsx`.

- `use-assistant-director.ts`: the AD's page moves call `goToPage(router, href)`; its openProject / createProject / newProjectLora tools get the horse through the shared actions (`runWithLoader` inside lib/project-open + lib/project-lora).

- ai-switch-offer (2026-11-29): `ad-continuity.ts` (askContinuityEye / lookWithEye; the "no key" pop-up said once) — an AI that can't answer shows the shared pop-up via `lib/llm/brain-offer.ts` `offerFromBody` / `offerFromError` ([Use X] = setSelectedBrain + the same action again), a good answer's `switched` line via `saySwitched`. Inventory: `docs/ai/credit-switch-doors.md`.
- ad-ask-not-retry (2026-12-01, lock `ad-ask-not-retry-lock.test.ts`): fix 1 `ad-lookup groundTarget(…, label)` — a brain-picked
  target the director's words didn't name → "Ask the director first: the director asked for X — not Y. Ask: "…"" (or "named no
  <noun> — Y was your own pick"); "Which shot? The shots are …" only when the noun was said with no name; `askDirectorSay` shows
  the `Ask: "…"` question alone; ad-loop `sameFailures.asked` = after an ask-director result the same tool never runs again this
  message (the turn ends with the question). Fix 2: makeBiblePicture's success = "(N other cards have no picture yet — only make
  them if the director asks.)" (names in `data.stillNeedPictures`, read by ad-honesty-grounded `toolList`); ad-executor
  `paidMakeOf` / `asksForMore` = one paid make per target per move (second → ask-director, nothing spent). Fix 3: ad-executor
  `SHOT_PAIRS` in `checkArgNames` (shot↔shotId, shots↔shotIds; scene+setup → shot).
- ad-diner-slips (2026-12-02, lock `ad-diner-slips-lock.test.ts`): H-1 `ad-honesty-grounded` CANVAS_CARD + name starts a word. P-2
  `ad-types` `freeWhen` (asCalled) + `ad-shot-picture` `waitingShotPicture` / `fetchesMade` / `newOne`; `ad-executor` `asksForNewOne`.
  D-3 / D-4 `ad-loop` KIND_WORDS third column, `askedPlanSteps`. D-2 NAMED_ACTIONS `ran`. D-1 readFloorPlan sides[].at.

- `ad-shot-agreement.ts` — AD pieces of shot-agrees-words: `saidWith` (ad-executor: every tool's result also says who a shot stopped / started seeing), split / in-room doors; Step 7 `splitAsked` (atTheMove), `aimAsked` (holdEveryone, atShotStart), `shotMarkAsked` (rule "shot frame" / "shot size"). `ad-read-back-kit withAgreement` = cast / camera read-backs carry the disagreement as a flaw.

- `ad-shot-frames.ts` — THE REPLY IS CHECKED AGAINST THE SHOT (shot plan Step 8, pure): `shotFramesOf` (AppFacts.shotFrames, only from `readShot`),
  `frameClaims` (sentences that say who is in a shot, judged), `frameProof` (a read / tool result of this turn says it), `shotFrameLine` (the app's
  line). Row 'shot-frame' of `ad-claim-proof unprovenClaim` (first row) → `ad-loop holdShotFrames` (final reply, words beside a step or a pay card,
  wrap-up): no proof → `appStateReads` read, then a false sentence is replaced; recorded as 'honesty-catch' {shot, sentence, appLine}.
  Guard "no truths of its own" (shot-agrees-words.test.ts): counts every `characterIds` / `subjectIds` / `seenBy` / `presence` word in this folder's
  code (comments off), cast decision or not; the uses left are on its shrink-only list with a reason.

## Finish vs Upscale (2026-12-08)
- `makeIt4k` picks a row of the SAME `finishMenu` the menus show (`finishRowFor`: size / format / mode "edit"|"reference");
  a model with no finish is refused, pointing at Upscale. `addToolCard` kind upscale + `engine` + `size` →
  `addUpscaleCard` (the Upscale… rows' door). Engine list = `readToolEngines` tool "upscale". Skill: muybridge-finishing.
- makeIt4k / addToolCard / changeClip take `take` (number) or `takeId` (vault key) → `namedTakeKey`; the job runs on THAT
  take by id and never switches the shown take. Sizes come from the take's measured pixels (`sourceSizeOf`).

## Traps
- Maker guide pages are the makers' words: never edit `src/lib/maker-guides/` by hand — change the SKILL.md page and re-run
  `node scripts/sync-maker-guides.mjs`. Never put open and maker-reserved text on one page. MiniMax H3 prompt guides
  (licence excludes US/EU/UK/Korea) and the Qwen-Image-2.1 rewriter (non-commercial) are never copied (lock fingerprints).
- LTX-FIX (live 2026-12-10): `landCardAndShow` pans the canvas, so off-screen Change it cards MOUNT during an add — a card saved on a retired model (LTX-2 19B) writes its successor then (`retiredPick` effect) = "⚠ Not asked for: 1 canvas card changed". ad-world `withoutViewCache(data, retiredPick)` reads such a card as its pre-pick already. `runChangeCard`: an error saying "Nothing was sent" is worded "refused by StoryTown BEFORE sending, $0" (the AD had said "at the lab").
- LTX-RUN-FIX-2 (live 2026-12-10): a makeToolCard BATCH with one card failed is `ok:false` — honesty checks that look for backing (`staleShotClaim`) must read its `✓` lines, or the report of the card that landed is held back ("didn't match what this message read"). `editPicture` (run + pay card) asks `sourcePictureResolution` (smallest size covering the source), not the TOP size.
- ad-approval-loop (live 2026-12-09): the "Do you want “<tool>” for <target>?" line is the TARGET check (ad-lookup `groundTarget`), not the money gate. It rides as `question` → the executor returns a `confirmsTarget` Go-ahead card; its yes (click or typed `isGoAheadReply` in `send`) re-runs with `mustAsk`, never `approved` (that would skip the price card). Never turn it back into an `ask-director` error: the brain re-says it as prose and a typed "yes" names no target, so it asks forever. A free tool that only adds beside its target gets `addsOnly` (the ONE place — no prompt list). Narration: `planLines` (ad-loop) hides a 2nd "I'll …" lead before a real result.
- ad-approval-loop-2 (live 2026-12-09): in `groundTarget` the `madeHere` check (cards this chat's tools made, ad-loop `madeCardOf`) comes RIGHT after `named` and wins over every named SHOT card (where the card hangs); (the `rival` exception was removed by ad-card-target-3, next line). The director names the card's SHOT ("the Restyle card you added to Shot 1A") → Shot 1A's own canvas card is "another one" → `… for Restyle too?` forever. Every asking branch carries `question` + `choices` → executor `needs-approval` with `choices`/`choiceFor` → the overlay's choice card; `approvePending(id)` / bridge `goAhead` swap it in with ad-target-check `withChoice`; `send` releases it on a typed name (ad-lookup `namedChoice`). makeToolCard `cardIds` (ad-muybridge-tools `cardIdsOf`/`oneCardArgs`) = one card, ad-budget sums each card's price (`lines`), landing check reads `data.each`. Lock `__tests__/ad-approval-loop-2-lock.test.tsx`.
- ad-card-target-3 (live 2026-12-10): `madeHere` (ad-target-check `directorTalk`: step `madeCards` + hidden note `picked`, from ALL job turns) is checked FIRST in `groundTarget` with NO rival exception — part 2's "another named TOOL card beats it" fired on the director's own ask naming "Edit Video" (a card already on 1A) and on tied names (every Change it card is just "Performance-reimagine", one per shot). `lookUpTargets`: `several` with ONE own card → that card. `namedChoice` takes ONE whole button name said as a phrase first ("…card **you** just added" also hit storyboard 1F "You're not…" by its own word). ad-world `CARD_VIEW_CACHE` has `sourceVideoUrl` / `sourceImageUrl`: MuybridgeNodeGraph's reframe wiring effect re-resolves them on EVERY Change it card when any cable is added — they were the "2 canvas cards changed". A scripted lock must name an existing TOOL card in the director's words and tie a name, or it can't see this.
- `ad-coverage-tools.ts` (and every AD tool file): `src/lib/observability/run-map-tool-code.json` pins each tool's `key:` LINE and the app part its `run` calls. An edit must keep line counts above/inside a tool and keep the run calling the same part (e.g. `actions()` = coverage-actions), else `run-map-record-lock` fails — and observability/ is not ours to regenerate (2026-12-04, approve tools).
- `ad-pay-warnings.ts` (Step 9): the AD's pay cards say `findingsCard`'s words (`notePictureWarn` / `noteVideoWarn`) and Go ahead accepts them; `checkAsked` = `lookAtPicture { shot }` = the Check button. Trap: tool files keep their line numbers (the run map's committed code list), so new helpers go here. Marks take rule "shot picture" / "shot previs" / "shot lengths".
- Step 9 fix trap (live 2026-12-03, shot 1J): the AD called `generateVideo` with only a description, so the call named no shot, skipped every check and would have made a loose new shot. `nameTheShotAsked` (called in `ad-executor` before the lookup, AD steps only) puts the ONE Storyboard shot the director's words name into `segmentId`; the lookup does the rest (one / several / not on the board). `rowOfCall` = the one answer to which Storyboard shot a call makes. It edits the call's args IN PLACE (the step record reads them); a copy breaks `whole-path-lock`.
- Step 9 fix trap: the big-job card and the over-the-limit card never call a tool's `ask`, so they lost the warnings. `withVideoWarn` adds them to every `generateVideo` / `makeSegment` card in `ad-executor`.
- (SHOT FRAMES) `holdShotFrames` runs BEFORE `checkReply`: after it, "All five are now in…" is caught as a no-work claim and the director never sees
  who the shot holds. Names are matched only right beside the verb ("1A holds X and Y", "X is in 1A"), so "1A shows Maya looking at Sal" never
  says Sal is in frame. A wording the rules don't know is not judged.
- (SHOT FRAMES) `ad-coverage-tools.ts` and `ad-shot-picture.ts`: keep the line count, or the run map's list of tool lines goes stale.
- Step 7: `aimCoverageCamera` / mark / undo read-backs branch on `data.shotId` (a shot's offer) before the plain path. `duplicateShot` atTheMove: the two sizes may differ (each follows its own camera).
- ad-diner-slips: `asCalled` can change after a run (`freeWhen` is false once the picture lands) — read it BEFORE the run.
- ad-diner-slips: "frame" / "shot" / "look" describe a shot; never count them alone as asking for a paid picture or video.
- ad-ask-not-retry: never put remaining work in a tool's SUCCESS message as a list ("Still to do: A, B") — the brain reads it as
  the next order. Say it as information with "only if the director asks", the names in `data`. Never alias a shot spelling to
  `segmentId` / `clipId`.
- Don't use studio-bridge/guest-pass.ts `getGuestPassStatus` to decide the record: its row read turns every error into
  "not a guest" (a cloud outage would silently stop a guest's record). `fullRecordFor` reads `guest_passes` itself.
- rec-never-silent: `loud()` already lands in the Bell (sonner-logger turns every toast into a Bell line) — never add a
  `bell()` beside it (two lines). Status 401/403 = signed out ("off"), never "can't reach". A held queue of a non-owner is
  dropped ONLY when Supabase really says no.
- A pay-card price must resolve `args.engine` the way the run does (`ad-tool-card-picks` `engineToRun`) — an `id|id`-only check priced the card's OLD engine when the AD named one (rehearsal 3 G6).
- (rehearsal2 G10) Anything that clears a bridge card (`setPending(null)`) reads to the bridge as "card gone" → APPROVAL_GONE. A door that REPLACES the card (the picture card's Generate box) must answer through the card's own `decide(true, _, args)` — `runToolApproved` does it when a bridge card for that tool is up, and the bridge runs those args and returns the result.
- (rehearsal2 G1) A makeSegment run that already carries `cell` (the pay card's re-run) still runs `startFromRule` for the one line ("Shot 1E starts from its storyboard picture (First frame).") — it only fills, never stops, and never picks a tool that engine can't do.
- A card name is remembered when read (`rememberCardNames`) — after a picks write or a new result, `refreshCardName` (ad-tool-card-read) re-remembers it, or later lines say the stale "(no engine picked)". A probe that couldn't open a file goes to `warnings`, never `checked`.
- `startPickedOnCard` is set ONLY by the bridge hook after the director's click — never from a tool's args (a caller could fake it). The card's pop-up is dismissed in `putCardUp`'s finish; a new card door must go through `putCardUp`, not `setPending` directly, or it can sit unseen in a closed AD window.
- (BOARD READ NOTES, 2026-11-26) a read that omits a kind of saved item makes the AD guess from its last edit: readStoryboard showed shots only, so the AD denied scene 1's saved picture note and skipped a text note. A read lists every kind of saved thing the director can ask about (notes, colour too).
- Words beside a pay card that name a picture model or a W×H the card doesn't say are the AD's own text — `askLeadIn(reply, card, pictureModelNames())` holds them (`pickNotCard`, model-names-1). A Generate-window change rides `windowChangedFrom` onto the generateImage receipt. `sendShotsToTimeline` all-already-there → `data.alreadyRows`, read back by shotRowId as an ok no-op (never "no clip came back").
- A new AD tool goes at the END of AD_TOOLS — not inside an older group spread (`...AD_BIBLE_DOOR_TOOLS`) that later groups follow: that moves every from-the-end pin of the groups after it (coat-versions 2026-11-26). The `bible` skill page must stay byte-equal to ~/StoryTown/internal/ad-skills/bible/SKILL.md (bible-page-lock): add a row to BOTH.
- **Bracket words count only on a tie** (leftovers-fix B): `ownWords`/`core` strip ( … ) so "Shot 1" vs "Shot 1A" stays exact; three "Shot 1A's Upscale (Topaz …)" cards were then identical and the AD's right pick was refused 3×. A tied bare name alone names NONE of the twins. **One app line after a reply** (leftovers-fix C): never `add` a second fallback line — pick one `tail`. "Already there" is a done job, not a failed step.
- leftovers-ad: a check that `run()` does AFTER `destroys()` shows the ask card first — put it in `precheck` (it runs before the ask).
- leftovers-ad: `updateBibleEntity` / `_mutate` clone the arrays, not the entries — an entry read before an update shows the NEW values after it; copy what you will say first.
- leftovers-ad: a tool's data the model reads is AD words too — never ship an internal size setting ("720p") or a stored value ("teal-orange") next to the plain words.
- leftovers-ad: a lookup kind hands the tool an entry's ID; a refusal that echoes the arg leaks it — name the entry.
- (slips-2) Page words alone don't stop a brain from a picture card on a "words only" ask (G-14 missed live twice) — the card's prompt is checked in CODE (`pictureCardMiss`). It reads planLine's words: if "Starts from …" / "Uses: …" wording changes, change `pictureCardMiss` + its lock. A picture under "Skips:" is not used.
- `DONE_VERBS` (ad-honesty.ts) is a fixed list: a lead line in a verb it lacks ("is now configured", live 2026-11-26) stays on screen above a FAILED step. Add the verb + a test in `slips-configured-claim.test.ts`.
- (slips A) `plainToolKeys` puts "the" before a key's label even after a possessive ("the app's readTimeline step" → "the app's the "…" step"); `plainStepTalk` must catch "app's [the] "X" step" with no "result" too.
- (slips B) A not-asked count resting on an earlier read passes with ANY number — "no cards" and "4 cards" for the same shot both passed; `mixedCount` runs before the per-sentence loop.
- (slips C) Never show NOT_DONE_LINE / a give-up raw: go through `fitsQuestion` (a how-to question is not a job; an asked count already read must be shown).
- (slips D) A `/g` regex used with `.test()` keeps `lastIndex` — test with a fresh non-global copy (`SPECIAL_TOKEN`). New reply formats are parsed in `readADAction` only.
- `presentsMakeUnderway`'s broad verb test reads "running" as a make: a LENGTH ("10 shots running 50 seconds", "running time") is stripped first (`LENGTH_WORDS`) — otherwise a true timeline read is held twice and the app's "nothing is being made" replaces it (live 2026-11-26, pinned in fix-r1).
- (coverage-page) A tool whose key starts with "use" (`useCinematographerPicks`) is exported as `…Tool`, never `useX` — the hooks lint rule reads a `use…` name as a React hook. A coverage tool whose scene may be off the screenplay (shot-list scenes) takes a project scene id as is before `sceneIdOf` (that finder only knows screenplay scenes).
- A tool that inserts/moves a shot renumbers that scene's later shots: give it `scene-shots` in WIDE_SCOPE (ad-change-check), or the unasked-change look calls the renumbering "N things you didn't ask for" and the honesty check overwrites a true reply (insertStoryboardShot, live 2026-11-25).
- storyboard-doors-3: a new tool appended LAST shifts every end-relative pin (`AD_TOOLS.at(-N)`, `AD_TOOLS.length - N`) in ~11 tests + the count pins (ad-tools-by-page, ad-pages-current-lock) + the describe-tools fixture + run-map-tool-code.json (RUN_MAP_WRITE=1). A description with "clears"/"delete" etc. needs `destroys` or the delete-asks guard fails — say "puts back".
- (storyboard-doors-1) A picture tool's fix on a Storyboard shot must land as a TAKE (`saveNewStill` with `shot` → saveShotPictureTake), never a loose Bin still the card never shows; a board read must come from the rows + `allTakeRefsForShot`, never a second list.
- ad-lookup-4 (G-39): 'recent' grounding is NOT "the target appears in the last 2 turns" — an AD reply naming Shot 1A AND 1B grounded both, and the brain moved both. `groundTarget` counts the shots named (`directorTalk` `recent` = director words, `recentAD` = AD words): exactly one → that one (director first); 2+ → asked; the latest naming another shot → never 'recent'.
- ad-lookup-3: a replay / test that lets the brain pick a shot from "that shot" / "the shot" with 2+ shots and none open or named is now ASKED (G-38) — name the shot in the director's words (or put it on screen) when the test means to run.
- ad-lookup-2: a param that takes MIXED refs (a clip OR a voice shot's id — makeSegment `soundClipId`; lipsync refs; sendShotsToTimeline) is `not-yet`, never one kind — the lookup would refuse the other half. A new changing tool needs a TARGET_PARAMS row or the build fails.
- ad-lookup-1: never `segs.find((x) => x.shotRowId === row.id)` — one Storyboard shot can be linked to SEVERAL Muybridge shots; go through `resolveTarget` (several = ask). A report that doesn't count something (tool cards) is read by the brain as "0": say "not read" instead.
- (voice-fail-reply) Regex `\b` typed through a tool can land as a backspace BYTE (0x08) — `SAYS_WHY_NOT` never matched for weeks. Check new regexes with `grep -P "\x08"`.
- A voice name is not only a house voice: a loose clip (generateVoice) can use any voice engine's own voices (`engineVoiceLists`). Never judge a voice against `ELEVEN_VOICES` alone, and never write an engine id ("TTS-1") in a fact line — read the name from MENU_MODELS.
- (voice-errors-honest) Out of credit is never the 'network' kind — `classifyFailure` checks `isOutOfCredits` (ad-brain-down) FIRST → 'permission-denied' (offer another engine, no retry). A paid retry is never "free". `dropAdInstructions` keeps a list item and the AD's own offer ("I can use …") — dropping one left an empty bullet. `stepLine` strips the executor's `Tool "<key>" failed:` prefix (the label already names the step).
- Card voices are the HOUSE voices only (Eleven v3, `ELEVEN_VOICES`); `previewVoice` speaks the person's first line, never given words. Words not in the script / an OpenAI voice = `generateVoice` (a loose clip). Never tell the AD otherwise on a page (ad-voice-flow).
- (G-1) Never name a card to the director by its id or its canvas spot — a card read that prints "at x,y" or a bare id teaches the model to say it. Name = `toolCardPlainName`; new card reads call `rememberCardNames`.
- (G-2) A read-back never compares the director's typed engine words to an id — compare the id the tool resolved (its `data`).
- (F-11a) A required `prompt` on a make tool refuses an EXISTING shot whose words are on its card (executor 'Missing required parameter "prompt"', live 2026-11-23) — an existing shot goes by `segmentId` to the card's Make it; never require words the card already holds.
- FINISH HOLES (2026-11-23): every door that takes an engine matches it with `findEngineRow` (ad-tool-card-picks: exact id → id/model/display name → a near id whose words are all in ONE row; two hits = miss) and a miss lists `engineNames` (no price). `resolveOutputPickId` also takes a maker word's wire part ("prores" for "prores (10-bit …)"). No price in `engineList` / `toolCardShownWords` / nothingToCheck; an unasked "Billed $x" is held (`unasked-price`). makeToolCard's finishing result says the MADE size and sends the asked size as `video.makes` (landing check: a different saved size = not done). Grounded `nameCatch` skips canvas cards (Grade/Upscale/… card) and names quoted by this message's tools.
- TOPAZ-TRIO: `applyCardSettingsAndOutput` accepts the card's own keys PLUS the picked engine's `cardSettingsFor` keys
  (range-checked by `cardSettingRefusal`); tests that mock `@/lib/studio-bridge/output-options` must also mock `cardSettingsFor`.
  The muybridge-finishing skill page names the three Topaz engines (one line each).
- The listModels video shelf is ~3 chars under `LIST_MODELS_FOLD` (4,500, never raised) in `ad-list-models-fit`'s
  "+15 finishers" case after TOPAZ-TRIO — the next finishing engine on the video shelf needs words cut elsewhere first.
- A READ job ("read the Leo and Witch cards") is done by read tools — `didWorkSince` without `asksOnlyToRead` called it "nothing done" (L-4).
- Never show a non-JSON error body: a 502 from Cloudflare is its HTML page ("ie6 oldie") — `modelErrorFromResponse` names it (`connectionDroppedLine`).
- leo-script-read: "read the screenplay again… the red button" was answered with readScene + rebuildShotList (neither is the read) and "Done" — a named action is checked by TOOL KEY (`NAMED_ACTIONS`), never by "some work happened".
- Personal mode: chat + notebook backends' `userId()` = null (chat stays in this browser; notebooks refuse with
  `SIGNED_OUT_REFUSAL`, which says "not in personal mode yet"); persona pick save is a no-op (Pro: every pick open).
- A project LoRA (`type:'lora'`) is not a Bible card: deleteBibleCard refuses it, readProject's `bible` list skips it, honesty `cards` skip it.
- Trap (FIX S1): a new `reads: true` tool needs its line in `ad-read-lines.ts` READ_LINES (fix-s1 walks AD_TOOLS). Never put a price, id or tool name in a read line; scriptMap keeps its scene list on the row (H-RUN-11 lock).
- Trap (FIX S1): a list that hands the brain prices must check `costAsked(lastDirectorTurn())` — an unasked price in the brain's read becomes an unasked price in the reply.
- FIX O1: a wait said to the director comes only from job-status `waitRuns` (via `estimateFromRuns` / `pastRunsWait`) — never a ledger row's `latencyMs` or the runner result's `latencyMs` (server call only).
- FIX R1: a fixed phrase list for "the make started" always misses the next wording ("starting now" passed check 13) — hold by STATE (a card waiting / Not now / no job) + `presentsMakeUnderway`; a new state question word goes in `appStateReads`. A test whose director words are an app-state QUESTION now gets the free read first (no hold) — test the hold path with non-question words.
- FIX P1: a tool result's AD-only instruction ("End your reply with …") never goes in `say` — the step row prints `say ?? message` (KC11-5). A "Shot X is making" line before the OK is a claim (`claimsRunning`), not chat.
- (FIX N1) A grounded catch's `fact` is SHOWN to the director (giveUpMessage): an instruction for the AD ("say that", a step key) goes in `hint`, never in `fact`. A new catch kind must join ad-metrics `HONESTY_RULE_IDS` (tsc lock) or the metrics validator refuses it.
- (AD-FIX M1) A take's engine is compared by its FULL name: never `startsWith` alone — "MiniMax H3 Max" is a prefix of the different engine "MiniMax H3 Max Reference". And strip `**` before matching any claim: Haiku bolds names, and a bolded true answer was held.
- A tool result's first line is not the whole result: ground facts on `receiptText(r)` (`full`), never `r.message` alone — readTimeline's shot/take lines sit below its summary (KC7-3).
- A director QUESTION that names a kind ("which cards still need a picture?") is no ask to spend — `unaskedSpend` checks the question first (KC7-5).
- (AD-FIX K2) A precheck's "Ask the director: …" is a QUESTION, not a failure: keep that exact opening (`isAskDirector`) — it makes the Job line "waiting for your choice" and strips tool names from the chat. Write a new ask-stop the same way; never return a plain failure for a choice only the director can make.
- (AD-FIX I2) A look word alone ("check") is NOT an ask for the paid Bible look — the director must ask for ALL the pictures TOGETHER. And a voice described ("calm warm male") is not a voice named: the AD offers, the director picks.
- (AD-FIX I2) Guards that read the director's words use `jobTurns()` (the store) — loop tests that only pass `getTurns` see no director message, so those guards stand aside; set the store's turns in such tests.
- (AD-FIX K1) The AD's own createProject moves its job to the NEW chat (followJobProject), so its studio note never lands in the chat it left — read the old chat by what IS there (the call, no note: `projectMadeAway`). Never write into the old chat: `ad-project-carry.test.ts` locks it untouched. And ad-loop must not import ad-project-tools / project-open (loop tests mock the stores those load).
- "Cheapest" / "best" must SET the engine (makeSegment `sort`), not just be said — the card once priced the shot's old engine while the AD named another (KR5-4).
- AD-FIX H2: bibleStatus must NOT name the voice-only people (ad-fix-f2-doors lock) — the KR-6 fix is the reply check (`checkGrounded` list), not the tool's words. `ad-state-report` has a 6000-char cap test: keep the voices/script lines short.
- H1: never price a video from a rate (`pricePerSec`, `VIDEO_PRICING` base, `resolvePricingKey`) — the size tier the run sends changes it (Turbo 768p $0.20 vs 1080P $0.40). Price through `enginePrices` / `videoCell`. And a started line never says a bare "about N s": length = "a N-second clip", wait = "the wait is usually …".
- KR3-11 (G3): a script-made Bible id ('auto-voice-over') is the SAME in every project — never key AD-record state by a bare item id (ad-record-host `madeKey`).
- KR3-14 (G3): a hold that strips the whole reply must send it back or say `NOT_DONE_LINE` — `if (text) add(…)` alone ends the turn on nothing.
- KR3-6: never send a Storyboard row's picture card through the timeline door — the door's 'end' only knows V1 CLIPS, not shot boxes, so it lands on top of a placed shot. Rows go through placeNewShot.
- KR3-8: a precheck must never write the shot (the card can be declined) — mutate only the call's args.
- makeShotPicture: a check that can refuse goes in `shotPictureStop` (before the card), never only in `run()` — a refusal after Go ahead is a card that lied, and a refusal after `composeForPicture` rewrote the shot (KR-11). A new param alias goes in `shotPictureArgs`, never silently dropped (KR-9).
- KR-9 (F3): a model call naming a setting the tool doesn't list is REFUSED by `checkArgNames` (ad-executor, `fromModel` calls only — app-built calls such as a quote card carry their own extra args like `engine`). An alias must be in the tool's `argAliases`; an alias handled only inside `run()` never runs, the executor refuses first.
- G1: never write a refusal that says "re-read with readProject" for a Bible card — readProject lists no ids. Refuse with `findBibleCard`'s names. A Bible-card tool's card check goes in `precheck` (before the ask card), and pricing (ad-budget `biblePictureKind`) resolves `card ?? cardId` the same way.
- KR-5: bibleStatus `lookAtAll` is the paid look ONLY when `=== true` (boolean); a word ("yes", "characters") was six unasked pay cards. `cardsMissingPictures` skips voice-only / mentioned-only people (offScreenKinds), photo-only still need a face (KR-6).
- `ad-change-check` OWN_CONFIRMS entries for sendShotsToTimeline / setShotTake / sendSoundToCanvas are SHADOWED by ad-read-backs-muybridge (spread later) — edit the read-back there.
- KLOTHO-A: `readFloorPlan` names who is on the plan and "Voice only (not on the floor plan, never in frame): …" (`voiceOnlyNamesOf`); `placeCharacterOnFloorPlan` refuses a voice-only person before anything else; `bibleCardList` / `readProject` mark them `voiceOnly` (no tier). All from character-kind `voiceOnlyIds` — never the AD's own guess.
- S25 polish (live: Uses/Skips card → Go ahead → the runner's skip-ask AGAIN): the approved card's words ride to the run (`executeADTool(…, {approved, card: p.prompt})` → `tool.run(args, {signal, card})`); makeSegment `cardAcceptedPlan(segmentId, card)` returns the signature the card SHOWED (`shownPlans`, set by `ask`) → `packageAccepted` before the runner. Off / a cap has no card → asked once by the runner; a plan changed since the card fails acceptPlan's signature match → asked once. Test: `s25-shot-video-plan-lock.test.ts`.
- **`primeBinNames` runs before the AD's first model call — never await a heavy module there.** Awaiting coverage-actions (for line scene numbers) delayed the first ask past a quick Stop (`ad-stale-crop`); it loads in the background now.
- **A voice tool's ask card / result said "line tl-69325561d4c5" (S24 live).** An `ask` that echoes `args` shows whatever the AD passed — often an id. Name the thing from the store (line-reads `lineName`), never `String(args.x)`.
- **A shot named by code acts on THAT shot or refuses (Step 4b, live: asked 1A, picture went to 1C).** `makeShotPicture`
  takes `shot: "1A"` → `resolveShotArgs` resolves it by the shot's CURRENT code (`storyboardShotName`) to its id; a
  `shotId` that disagrees = a plain refusal in `precheck` (before the pay card). The confirm + result name the shot as
  "shot 1A (“first words…”)". `readProject` gives `shotRows[].label`. The honesty check holds a reply naming another
  shot code than the shot-picture tool's receipt (`wrong-shot`).
- **Line-read guard (2026-11-16, same rule for lines)**: `makeLineRead` needs the director's `words` and/or `speaker`;
  `ad-voice-tools.namedLineIdOf` checks them against the line (`line-reads.lineMismatch`) → a refusal as `noRun` (no ask
  card, no call); no / bad `line` → the ONE matching dialogue line (`linesMatching`). `pickLineRead` checks the take's line
  when words/speaker are given. ad-honesty `wrong-line`: a reply quoting words the makeLineRead/pickLineRead result doesn't.
- **makeShotPicture's confirm size (Step 4c)** = `ad-budget.resolveAndPricePictureCell` → `filmPictureSize` at the film target +
  the shot's shape (override, else the film's) on the picked engine — the same send + words as the shot card and the
  storyboard's request (never `makeImageSend`'s 16:9 default). Lock: `__tests__/film-picture-size.test.tsx`.
- GPU smoke 2026-11-15 (Haiku AD): ad-honesty `claimedStarted` counts the clip tools a reply says started / are in line (sentences + a "Queued:" list) — each needs its own ok tool result or a live job-list row (`NowFacts.jobs`), else `no-work-claim` + `unstarted` ("start each one with its own call"). Its own QUEUE_NOT, NOT `conditional` (CONDITIONAL reads "on your GPU" as a condition).
- Plain tool names → ids: an enum param's `optionNames` (ad-types) is mapped in ad-executor `repairArgs` before closeChoice (runGpuTool = clip-tools `gpuToolNames`). Display: ad-plain-names `plainEngineWords` (in `plainNamesNow`) swaps engine ids / dashed GPU tool ids for names and drops raw `{"tool":…}` calls; ad-protocol `looseCall` RUNS a ```json / bare JSON call that names a real tool. `startedResult` says `makes` (the job's size) when known.
- Appending an AD tool shifts ~15 position pins (`AD_TOOLS.at(-N)` / `slice(-a, -b)` / `length - N`) + the page counts in
  `ad-tools-by-page.test.ts` + the describe fixture — grep `AD_TOOLS.at(-\|slice(-\|length - ` in `src/__tests__` and shift them all.
- `exportShotFrame` / `lookAtPicture` "middle" = half the TAKE FILE's length (probed), not the trimmed timeline clip.
- ENGINE NAMES (2026-11-14): `engineRowFor` (picture/video) = `engine-names.ts` `resolveEngine` — the SAME resolver as the pay card. `listVideoEngines` prints one row per line "- name — id (jobs; where; cost…)"; its `data.engines` drops the internal `view`. A row videoCell would refuse (`doorTakesJob`) is never ready in the list (Seedance 2.0 t2v). A GPU row's `how` is 'your GPU' even when off (never 'needs a key'); its reason rides `why`. GPU v2v rows carry how they run (`GPU_V2V_HOW`).
- A make tool that `await`s the whole render holds the AD chat for minutes (owner 2026-11-14): wait only for accept (`untilJobAccepted`), return `startedResult`; a long runner with no job-list row (changeClip today) can't be detected as accepted — report a job row first.
- The fixed rules text of `buildADDirective` is pinned byte-identical (prompt cache, `ad-tools-by-page.test.ts`): a new always-on rule goes in the state report (e.g. `HAPPENING_RULE`), not there.
- "Billing started …" as the LAST sentence read as a bare "-ing" step (empty-promise): `billing` is in `BARE_NOT_STEP`.
- Trap (OR-4): `endsOnBareStep` skips a last line with a colon ("Renaming V12 to "OR test":") — a model that never calls tools ends exactly like that. With zero receipts `saysActingNow` catches any sentence.
- SHIP-FAL-D (2026-11-13): a NEW audio-to-video shot's length = `a2vShotSeconds` (ad-muybridge-tools: asked duration, else
  the sound left under it from `start`) — the pay card (ad-budget) AND placeNewShot read it (the card said 5.8 s, the shot was
  placed 5 s). The AD pay card's size = `cellSizeWords(cell)` (always a shape). `verifyLanding` compares the file's shape to
  the director's asked shape, else to the run's `sent.aspect` (R-2: a 16:9 Turbo file in a 2.39:1 film went unflagged).
- **A new shot is checked before its card** (SHIP R-4/R-5, 2026-11-13, `__tests__/ship-fal-c-lock.test.ts`): makeSegment's precheck = `newShotPrecheck` (words, start, and an a2v shot's sound via muybridge-handle `soundClipOnOpenTimeline` → segments `soundClipFor`) then `switchShotPickTo`; `soundClipId` may be a clip id or a voice/music SHOT id. ad-budget prices the a2v length through the same resolver. A precheck refusal = no card, no track. Read-back of setShotSettings `take`: readTimeline's `take` is 1-based already (`shownTakeOfClip`) — never `- 1` (R-10).
- **A NEW shot honours the named engine** (S3-26/27, 2026-11-13): ad-budget `videoAskFor` new-shot path reads `cell ?? engine ?? model` (it read only `model` → best available on every a2v / Happy Horse ask) and prices an a2v shot at its `soundClipId` clip's length; `placeAndMake` pins the new shot to that engine (`switchShotPickTo`) and writes `args.aspect` on it (generateVideo's aspectRatio was dropped → the film's 2.39:1 ran).
- A refusal is never an ask: a decider's "can't run … Nothing was spent" goes back as `refusal`, never as the card's engine words (S3-25).
- After a paid run, money = the receipt's `BILLED_MARK` number only; never put that number in `say` (NO-PRICES: the chip is the director's).
- **A shared `sceneId` is not "pointing at" the call** (H-RT-19, 2026-11-13): ad-world `unasked` drops `"sceneId":"…"` before its points-at test — every shot row carries its scene, so a scene-named call hid 1D's size change. `changeWords` names EVERY changed field (`changedFields`, before → after), never just "was changed". resizeCoverageLine's stale guard asks for `otherLineId` (both ends in one call), never "move the other end first" (H-RT-18 deadlock). Lock: `__tests__/ad-holes-c-lock.test.ts`.
- A canvas read-back right after a door's `setEdges` / `setNodes` sees the OLD canvas until React renders — wait (≤1 s) and
  read by id (LTX-14: "the cable is not on the canvas" while it was). A card writing into its own data on mount (frame
  cache) is not the director's change — strip it in `ad-world` (LTX-12, like H-RUN-92's measured size).
- `ad-model-catalog` listModels video shelf sits ~at its 4,500-char fold (`LIST_MODELS_FOLD`, never raised): GPU rows say "same" when the GPU is down (the heading says "GPU not connected"); `statusWord` says "door not ready" for a DFR row whose GPU answers but whose Fidelity door doesn't — never "GPU not connected" (2026-11-12).
- LTX-LATEST (2026-12-10): 7 new LTX rows pushed the every-key shelf over 4,500 — fixed by words, never the fold: GPU rows drop "untested" (no word = untested, `COMPACT_LEGEND`), shorter legend + finishing header; change-it page marks advanced settings with `*` (12,000 cap). `ad-list-models-fit` TODAY = 2026-12-10 so the retired 19B rows count as closed.
- **The result check must read what a RELOAD reads** (H-RUN-109): checking a clip by its live key map said "It's saved and plays" for a voice the saver wrote as `blob:` — gone after reload. `timelineClip().savedMediaKey` (ltx-persist `durableClipKey`) is the key checked.
- **A shot is called what its card shows, never a list number (H-RUN-42/32).** "Shot 6" meant both storyboard row 6 and the 6th timeline box, so the AD sent the wrong one. Every namer (`shotName`, `storyboardShotName`, `timelineNames`, the state report, `shotLines`, `playName`, `storyboardName`) goes through `ad-plain-names`. `ad-plain-names` must NOT import `shot-label.ts` (→ shot-display → posthog.tsx breaks the headless MCP child); the board code is inlined there and the guard pins it equal to `getShotLabel`.
- **New AD tools go at the END of `AD_TOOLS`** (provider cache order) — never inside a spread group like `AD_BIN_TOOLS`; then shift the "registered last" pins (+N) in the tests that slice from the end.
- H-RUN-106: a Story Bible picture's card size comes from `biblePictureSend(kind)` (resolution-floor) — never price/size
  it without the entry's kind (a 16:9 card for a 3:4 portrait).
- H-RUN-107: `/api/continuity-check` tries every vision key in order on an empty account (the brain's Auto fallback),
  returns `switched` (said in the result) and `noKey` (said ONCE; automatic callers use `autoLine` so it isn't repeated).
  Its name is "the continuity check" (Settings → Usage) — of a picture against its Story Bible entry; never "the Bible check".
- H-RUN-108: Story Bible write read-backs (addBibleCards, setCastTier, featureFrom*) end with `readBibleEntry` — the
  entry's full words. `bibleStatus entry=<name>` reads one entry whole. Don't trim those words.
- Talk freely, change only on request (owner 2026-11-11): a new change tool that rightly adds a script line or a track
  needs a WIDE_SCOPE entry, or every run says "⚠ Not asked for". Never widen TIMELINE to an ADD tool to hide a warning —
  find why the other clip moved (H-RUN-45/89). `writeSceneLines` refuses words already in the scene (H-RUN-21; `repeat:true`).
- addShot (H-RUN-37): an EMPTY shot needs no prompt (`placeNewShot(…, {empty:true})` → the bottom bar's `addSegmentAt`, first
  free existing track); a new track only when every one is busy there, and the reply says so. `plainShotNames` keeps an id
  the reply is GIVING ("its id is seg-…"); "(id seg-…)" asides still read the card name ("Shot A").
- The timeline edit door (`components/vpb/ltx/timeline-edit-door.ts`) closes any open editor history GESTURE before every
  edit (H-RUN-45: an AD edit folded into a left-open drag/lasso step, so Undo/Redo also moved another clip). Writers outside
  that door (track adder, shot runner, sendShotsToTimeline) don't close it yet.
- A "points at a named id" change counts as asked (ad-world `unasked`), so a lost field INSIDE a named record (1D's own
  `chainFrom`, H-RUN-29) can't be caught by the diff — fix such tools at the source (dance `clearCameraMoveOp`).
- ad-thinking `MACHINERY` drops ONE sentence; never put "action block" in it (a real screenplay word).
- No AD file calls `updateBibleEntity` / `addBibleEntity` / `deleteBibleEntity` — the Story Bible's actions only
  (one-story-bible lock scans this folder). Never call the Writer's Room tab "Bible" in a tool or skill text.
- A tool description must not say "replaces" on a reversible tool (ad-delete-asks-guard) — say "adds after".
- NO-PRICES lock (owner 2026-11-11): the pay card (`quoteLine`), the big-job ask (`bigJobAsk`/`bigPriceAsk`), the cap asks
  (`budgetVerdict`: "This would pass your project spending limit — go ahead anyway?", "Within your project spending limit")
  and the Bin/take receipts carry NO amount. Only lookUpPrice says a price (`pricedQuoteLine`, the decider's number), and only
  when the director asks. `askLeadIn` holds back ANY "$"+digit beside a card (the AD never volunteers one). AD_VOICE /
  ad-skills say so. Guard: no-prices-lock.test.ts; ad-spoken-price.test.ts (lookUpPrice = card line + decider's price).
- H-RUN-103: a before/after look across a project switch is not a diff — `diffWorld` collapses it to ONE `project.id` change (it listed "64 things changed: Shots 1–6 removed" when the project went to Untitled mid-step). A read-back of a canvas tool-card write must `settle()` on the card door against the ARGS: run deps write `nodesRef` at once, React Flow's store (door + after-look) only on the next render (setToolCard said "card did not take SeedVR2"). createProject/openProject call `followJobProject` — the job's chat follows only the AD's OWN switch. Guard: h-run-103-project-unload.test.ts.
- A restyle list (readToolEngines 'restyle' / listVideoEngines job video-to-video) must mark cells changeClip refuses (`offeredForRestyle` → "NOT a restyle engine"); filtering breaks the TOOLS-G3 picker lock and perfTransfer's list. (H-RUN-104 marked LTX-2 19B; since 2026-11-11 it IS a restyle — its ModelSpec `supportedFeatures` carries 'restyle', which `canRestyle` reads.) A source-sized engine's card needs the source pixels: ad-budget clipFactsFor + changeClip both probe them. changeClip's card length = the probed source file (clipFactsFor), not the cut (H-RUN-105).
- H-RUN-102: Brain: Auto changes the AD's brain per turn — the AD only knows which one from the route's last system line (`thisTurnBrainLine`, ad-brain-down; same `brainName` = MODEL_LABELS + maker as the switch line). Rebuild that line when the route switches brains; the client reads `X-AD-Brain` → `io.brain` → `checkReply`'s `wrong-brain` check ("I'm running on OpenAI" while Gemini answered). Guard: ad-brain-self-name.test.ts.
- The brain fetch sends `adDirectorLine` (the director's latest own words) — the route classifies the turn's kind of work from it (src/lib/llm/ad-brain-tiers.ts). Drop it and every app-note-only turn falls back to scanning messages.
- A named engine for a NEW TAKE must reach the shot's pick before the card (`switchShotPickTo`) — the runner decides from `seg.modelPick`, so a card priced from the AD's words alone ran the old engine (H-RUN-97).
- Python/sed edits: a `\b` in a non-raw Python string is a backspace byte — it silently broke an ad-honesty regex once; grep -P '\x08'.
- H-RUN-91: a quote IS the card. `lookUpPrice` with `tool`+`args` (a real call) returns `data.card`; ad-loop `quoteCardCall`
  runs that call with `quoteCard: true` → the executor's gate asks as Manual would (every approval mode) and the turn ends
  on the card. "Wait for my go" (`showFirst`) holds with approval Off too. Money is `sayUsd`/`formatUsd` (sub-cent → $0.0034,
  never `toFixed(2)`); a character count said off the card is held back (ad-honesty `priceNotCard`); the card's count is the
  run's send (ad-sound-cell `spokenWords` = segmentWords). Guard: `ad-pay-card-at-quote.test.ts`.
- H-RUN-94: lip-sync takes any media BY ID (`ad-media.mediaKeyOfId`: timeline clip / Bin item / canvas sound or clip card /
  shot id → MediaKey). Never place a sound card or a clip just to reach a voice. H-RUN-93: `performance-actions.lipSync`
  reads browser media into bytes (`toReadableMedia`) before the route. Guard: `ad-lipsync-any-voice.test.ts`.
- H-RUN-92: a canvas card's width/height is React Flow's MEASURED size, absent until the card is on screen
  (`onlyRenderVisibleElements`) — a voice run's pan onto the new card "changed" shot-0. `ad-world` leaves size out of
  the look (position + data stay). Guard: ad-voice-no-unasked.test.ts.
- H-RUN-90: `generateVideo` / `makeSegment` take `resolution`; `videoAskFor` (ad-budget) prices it and `placeAndMake`
  writes it on THAT shot before Make it — card send = run send. No size arg = the engine's own default
  (`makerDefaultSize`; there is no film resolution since 2026-11-25). Guard: ad-video-size-asked.test.ts.
- readStoryboard's header says the Film menu's Safe lines (`safeLinesWords`: "safe lines: on, also for 9:16"); no AD tool
  sets a film resolution (none exists). Lock: shape-not-resolution-lock.test.ts.
- H-RUN-88: never let the AD read a price from anywhere but the pay card's estimate (`lookUpPrice` → `estimateADJobAsync`).
  A list price for a send that won't run let it say "estimated $0.65" beside a $0.54 card. Rate lists (listModels,
  listVideoEngines, readToolEngines) end with `RATES_NOT_PRICES`; `checkReply`/`askLeadIn` hold back off-card price words.
- `sentencesOf` (ad-honesty) must not split on a dot inside "$0.65" / "fal.ai" / "2.5" (it did: "$0." + "65").
- H-RUN-34/78: a production-book line is an app change — never filed after a make unless the director asked for a note.
- A MIRROR in the project store (e.g. `muybridgeCut` = segments + the saved cut) must stay out of `ad-world`'s look —
  its whole-timeline entry `timelines[tl-1]` changes with every new clip and was reported as an unasked change (live
  generateVideo run, 2026-11-11). Read the real thing by id (timeline door, segment store) instead.
- VIDEO-GRID (2026-11-11): a video tool's price, its ask card and its run read ONE `videoCell` answer; the AD's engine
  words go in the tool's `engine` arg (generateVideo had none → a named Higgsfield shot ran on fal MiniMax). `cell`
  is set by the executor only. Never re-add "best available" behind a named engine, or a try-next loop after a failure.
- H-RUN-80: never let the director's go word or a small price start a paid run in Smart — only a click, Off, or a
  fitting cap without "show me first". Tests that mock `./ad-executor` must not need new exports from it (put pure
  helpers the loop needs in ad-loop.ts — `askedToSeeFirst` lives there for that reason).
- MONEY-GRID (2026-11-11): every picture tool's price = `ad-budget.resolveAndPricePictureCell` → `pictureCell`
  (lib/image-tools/picture-cell) with the SAME engine arg (`ENGINE_PARAM`, ad-picture-tools) and send fields as the run;
  the quote carries `engine` words, so the ask card names engine + provider + price. Never add a picture tool that
  picks its engine without that arg, and never "named engine not found → the pick". `storyboardQuickPiece` makes no
  picture ($0, still asks — NO_SPEND_ASK_FIRST). Door map: `docs/ad/money-doors.md`.
- **A check must read what the DIRECTOR sees, by id, and the rest of the object too** (truth checks, 2026-11-11). Live lies that HAD checks: setShotTake read `shotRows.media.imageRef` while the card draws its own hydrated-once state; pickShotForMoment "checked" a mark no screen reads; character start checked "a start is saved", never WHERE (`placeOnPlan` had no doors: "front door" → the front wall); sendShotsToTimeline checked "the clip id exists", never which shot/when; setShotCamera / stopCameraMove changed OTHER shots / the 1C→1D link unseen. A new read-back compares with the ARGS and uses `ctx.changes`; side effects come back as a flaw. Never take the tool's own return as the truth.
- **A read too early is a false failure** (sendSoundToCanvas, undoEdit): canvas cards land on React's next render → `settle()`; an undo is proven by the editor history (canRedo), not by a partial fingerprint.
- A "Crop card" request: the hand's Crop CARD is retired (swept on canvas open) — the canvas crop is the Edit card path
  (`cropOnCanvas`); never build an AD-only Crop card. `addCanvasCard` has NO `reframe` kind (removed 2026-11-10, owner: crop =
  the Image tool) — asking for reframe/crop refuses with `NO_CROP_CARD` (cropOnCanvas / cropPicture / setShotFormat), and
  setCanvasCard refuses a reframe-shell tool card (setToolCard). Don't re-add the `aspect` value param.
- A NEW AD tool file must not STATICALLY import `media-export-door` (or other `@ltx-editor/*` code): the registry loads in the
  headless MCP server (`scripts/ad-mcp-server.ts`), which can't resolve it — import lazily (readCanvas passes `mediaCardType` in its context).
- readCanvas ids are the canvas node ids (`segment-<shotId>` for shots) — tools that want a shot id strip `segment-`.
- **Thinking is never the reply (live 2026-11-10).** A brain wrote "…Need action block last. Since 2+ change steps planJob
  first. Let's emit." as its answer: shown as the reply bubble, nothing ran. Every reply goes through `splitThinking` before
  `readADAction`; never show model text that skipped it. A go-ahead message + a reply that lays the work out with NO tool
  run (`announcedNothingRan`, ad-loop; only when no plan step waits) = empty promise → sent back, then the heads-up.
- **Tool data names sizes as the menu does** (`resolutionLabel`, shot-choices): MiniMax's floor is stored '720p' but is
  768P — data said '720p' and the AD told the director "768p landed as 720p". Never put a stored resolution in a result raw.
- To MOVE a clip the AD uses `moveClips`, never cutClips + pasteClips (Maya Test 2026-11-09: the paste minted a new clip id → Shot 3's card "not made" + a second card on reload). A cut's first paste now keeps ids, but moveClips is the one move door.
- "Give Shot N back its clip / remove the duplicate card" = `relinkShotClip`, never deleteFromTimeline on the duplicate (a card delete deletes its clip too).
- **A longer model name never prices a shorter row (PRICE-FIX 2026-11-09).** `findRoute` used `s.includes(k)`:
  "Nano Banana Pro" priced the 'nano banana' row (= Nano Banana 2.1, $0.0336) while real runs cost $0.134. The extra
  word IS the variant. Multi-model manifests (nano-banana, fal-nano-banana) must be priced WITH
  `providerOptions.model` — without it the estimator prices its default (ad-budget priced a picked Pro as NB2).
- **A turn never ends quietly after failed steps.** `stallLine` (ad-loop) adds the app's own line when the director
  asked for work, steps failed, nothing was made/changed and the reply neither asks nor admits it; the step cap
  says `MAX_STEPS` by number (`maxStepsMessage`).
- `generateImage` lands through `landNewPicture` (src/components/vpb/new-picture.ts) — the SAME landing as the canvas/Bin
  "New picture": card on the canvas + Bin when Muybridge is open (message names the card id, `data.cardId`), Bin only +
  "open Muybridge to put it on the canvas" when not. Never call `putMediaToBin` directly for it again.
- **A canvas card's setNodes lands on React's NEXT render** — read a new/changed card back by id with a short retry
  (≤1 s, `readCard` / `canvasCardThere`), never once right after the door call, or every add looks like a failure.
- **Canvas card ids come from `freshCardId(kind)`** (MuybridgeNodeGraph), never bare `${kind}-${Date.now()}`: the AD adds
  several cards in one millisecond and React Flow keys on the id. The `${kind}-` prefix stays (guards key on it).
- A new `reads: true` tool shifts EVERY page count in `ad-tools-by-page.test.ts` (+1 each) and every tail-position pin (`AD_TOOLS.at(-N)` / `slice(-N…)` in ~9 test files, incl. observability-guests-tab); regenerate `fixtures/ad-describe-tools.main-2026-11-04.txt` from `describeADTools()`.
- AD-DOOR-3: a file picker (Import / Replace from disk) never opens from the AD's loop — the browser needs the director's own click; put the SAME function behind a button (toast action). An AD tool that waits on React (the Export window registering its runner) must not be run inside a test's `act()` — React holds the render until act ends.
- **No engine on a Grade card is NOT Exact for the AD (TOOLS-AD5).** The card's `isExactGradeEngine(undefined)` is true
  (its pill shows Exact by default), but the AD uses `isExactGradePicked` (needs an explicit pick) so makeToolCard never
  silently runs Exact (TOOLS-H2 refusal kept). Exact sliders store "untouched" (colour 0, LUT strength 100) as NO key —
  writeToolCardPicks passes `undefined` to `gradeExactWrite` for those, exactly like the card's onChange.
- AD-CALL-1: never answer a bad call with "Unknown tool X" or "call listMoreTools first". Nameless → say which tool (garbled); unknown → did-you-mean; closed department → AD-T3 opens it and runs (same step). A close value runs only when exactly ONE choice fits — several are listed, never guessed. The Struggles tab counts errorKind garbled as garbled, not tool-failed.
- **The "no writer" check never builds its own key bag from the Settings config (KEEP-3).** `buildKeyBag(config)` turns
  Ollama on only for the STRING `'true'`, but `localAiEnabled` is a BOOLEAN → an Ollama-only director saw "I need an
  AI key". Start from `getLLMKeyBag()` (maps local AI → `ollamaBaseUrl`) and go through `adKeyBag`, which carries
  `ollamaBaseUrl` over the way the open-thought route does.
- **An Output pick from the AD is the card's WORDS, not only the wire id (TOOLS-H7).** The AD only ever sees
  `short`/`label` ("ProRes 4444"), but `applyOutputPick` matches `id` only ("PRORES4444 (.mov)"). Resolve first
  with `resolveOutputPickId(plan, field, word)` (ad-muybridge-tools; id/short/label, trimmed, case-insensitive,
  offered only, never "nearest"); the refusal lists `short (id)`. Same class as Merge modes "Soft light"/"soft-light".
- X-Ray markers (`xrayStep`/`xrayDone` from `@/lib/xray/track`, owner-approved 2026-11-07): `send()` "Message reached the AD", `askModel` "Context assembled" (use-assistant-director.ts); `runADLoop` "Reply read" + "Tool ran" (ad-loop.ts). Dev-only no-ops in production; keep them on a merge (xray/reports/job5-tracker-spots.md).
- makeToolCard on a card with a PENDING paid job must refuse new Settings/Output picks (they would not apply to that job; labelling them as used lies) — Axon review TOOLS-D4.
- TOOLS-H10: plain `makeToolCard` on a card with NO kept job STARTS A NEW PAID JOB (live run: a "check" fired a new SeedVR2 job). A CHECK must pass `checkOnly:true`; never tell the model "call makeToolCard again to check" without it.
- **A tool's engine list is `toolEngines`, never the catalog (TOOLS-G3).** `listModels({job})` and `readToolEngines`
  both go through `ad-tool-engines.ts` → `toolEngines(job, ctx, {ability})`, the pickers' own call. Never sort,
  group by maker or filter those rows yourself (the live Recast miss: the catalog grouped by maker and rejected
  "Recast"). A new picker = a row in `PICKER_TOOLS` with its `pickerFile`; the lock greps that file for the call.
  Descriptions must not say "removal"/"cut" (danger-word guard → ask-first); say "no background".
- **Never a blanket `{medium:'video'}` on clip lists (TOOLS-H5).** Many real clip engines (LTX Upscale 2x, Topaz,
  every lip-sync, most Recast cells) declare no 'video'-category ability and would vanish. Narrow only where the
  clip card itself does (`clipMedium` on the query, today Grade), and skip picture JOBS by `JOB_MEDIUM`.
- **Never hand-write "X has no engine" (TOOLS-H1).** Refine/Decompress/Clean plate sat in a hand list after the grid
  gained their cells, so the AD lied. A tool word → `NAMED_JOB_TOOLS` with its grid job; the grid decides. Only Merge
  is no-engine by design; the lock fails if any other `NO_ENGINE_TOOLS` entry has grid cells.
- **A new tool goes at the END of AD_TOOLS (TOOLS-D2).** Inserting mid-list changes the cached tool prefix the
  provider bills on; append, regenerate `fixtures/ad-describe-tools.main-2026-11-04.txt` (check it only GREW), and shift
  every tail pin (`slice(-N)` / `length - N` in ad-bin-doors, ad-enhance-face, ad-list-models, ad-notebooks,
  ad-project-tools, ad-skills, ad-tool-engines, observability-guests-tab) plus the 191→N counts in ad-tools-by-page.
- **A matte card with a `pending` job is CHECKED, never run again.** `makeToolCard` calls `resumeMatteCard` when the
  card already holds `pending` (fal billed it); `runMatteCard` would bill a second job.
- **AD tool-card door must expose every control the card has.** TOOLS-D4: the card on screen had a Settings section
  and an OUTPUT section the AD's `makeToolCard` couldn't touch (engine only) — "one action, two doors" where one door
  was missing controls. Any NEW card control added to a `Muybridge*Node.tsx` card must get a matching optional param
  on `makeToolCard` (or whichever AD tool runs that card), applied through the card's OWN write path — never a
  second, AD-only settings path.
- **The model list reads the GRID, never a list of its own (GRID 4e).** `listModels` walks `GRID` rows and prices each
  door with that door's own `costEstimator`; a missing rate shows "no price yet", never another door's price (OpenRouter's
  Seedance 2.0 has no rate in video-pricing.ts yet — a bridgedev fix, it shows up here with no AD change). The grid pulls
  in the whole Bridge registry: import it LAZILY inside `run()` (headless MCP trap below).
- **A table the AD transcribes must not fold (t_9c741de7).** `foldForModel` folds old hidden notes over
  `foldLimitFor(tool)` = `FOLD_OVER_CHARS` (1,500) unless the tool sets `foldOverChars` (listModels: `LIST_MODELS_FOLD`
  4,500). Grow a shelf and `ad-list-models-fit` fails — keep the compact line short, never raise the limit to fit.
- **A new finishing engine must NOT add a compact line (t_70c88719).** On the video + picture shelves a model whose
  every job is in `FINISHING_JOBS` (ad-model-catalog) is only NAMED on its job's one line ("refine: 3 engines — …,
  ask for details"); price/state come from the detail view (`maker`). Door words the keys line or `COMPACT_LEGEND`
  already say are left out (`compactStatus`: no word = untested; "needs key" only when the door NAME has a key here).
  A new finishing job = one `FINISHING_JOBS` entry. Test: `ad-list-models-fit` §5 (15 synthetic finishers still fit).
  The job line must END in ", ask for details" (§5 regex): put any marker before it (TOOLS-AD1 "(no card …)").
- **"Has engines" ≠ "can run" (TOOLS-AD1).** A job can have grid cells but no canvas card (clean plate): never say
  "no engine", never "can run here". A new card kind updates `canvasCardJobs()` by itself via FINISHING_CARDS/GRADE_CARD.
- **"Now sound…" is an unfinished step.** `announcedNextStep` treats "now/next/then <words>…" (a trailing ellipsis, no
  tool, no question) as a named next step → `continueNote` sends it back so a multi-part read finishes in ONE turn.
- **A grid cell may have NO `menuModel` (GRID 4e fix).** Same-model door cells (`routedOnly: true`, from
  `VIDEO_SAME_MODEL_DOORS`: OpenRouter Veo 3.1 Fast/Lite, Kling, Wan, Omni…) carry no menu row. Read the key via
  `cellKeyName` (menu row, else the door manifest's `auth.clientField` → `keyNameForField`); never `cell.menuModel.x`
  unguarded, never drop the cell. Its state says "reachable, not in the shot menu yet".
- **A price the AD says names REAL pixels + length (#55).** "3840×2160, 8 s — about $12.44", never "4K" alone; no
  measured size → "exact size shown after the first take". Prices only from the Bridge door; `ad-job-quote.ts` must hold no rate
  (`__tests__/ad-true-prices-55.test.ts` scans it). Over $3 asks even in Off / after a go word.
- **Which notebook a line goes to is decided in CODE (AD-M3), not by the tool description.** Never widen
  `aboutDirectorsWay` without adding the honest lines it must NOT catch to the probe lists in `ad-notebook-filing.test.ts`
  ("she prefers…" is a character: pronoun lines count only in the "… first" form).
- **Adding words to a result after the tool ran (checks, receipts)? Use `withSuffix(res, …)` (AD-F15).** `{...res, message: res.message + x}` drops them from the director's `say` line.
- **A preset's ALWAYS paragraph fires on any "look" talk, a logo included (AD-F16 #48).** Never fix that by editing a
  preset text (presetIdOfNotes = exact match); scope it in the shared rules (`STORY_ONLY_ALWAYS`). A rule for EVERY AD
  (plain too) goes in `AD_VOICE`; `PERSONALITY_VOICE_RULES` is only sent when there are notes.
- **An "open the page" tool must not say done before the page is there (AD-F18, hole #50).** `openSection` used to
  return a `navigateTo` intent; the hook pushed AFTER the result, Muybridge (a lazy `next/dynamic` page) mounted
  seconds later, and the next tool found "Muybridge is not open" → the AD opened it twice. Now `ad-page-wait.ts`:
  the hook registers a navigator (`registerADNavigator`: beginPageSwitch + router.push, page-loader `failed`
  read); `openSectionAndWait` moves and polls until `sectionIsReady` (route + for Muybridge BOTH
  `getMuybridgeReader` and `getSegmentAdder`), max `OPEN_PAGE_LIMIT_MS` 30 s, Stop ends it, broken/timeout =
  loud real reason. No navigator (headless/MCP) → the old `navigateTo`. A new page whose tools need a door =
  one `PAGE_READY` row. Other `navigateTo` tools (script import, quick piece…) still don't wait. Test:
  `ad-open-section-wait.test.ts`.
- **A pasted document must be held as a File too, or importScreenplay can't find it (AD-F12).** importScreenplay lands
  only from the dropped-File map; a paste held only in the reader said "drop the file on me again". Hold every
  document through `holdDocument(name, text, file?)` (a paste: `holdPastedDocument(text)` → its name), never
  `holdDroppedText` alone. Two pastes = "Pasted text", "Pasted text 2" (same words → same name); never hardcode
  `'Pasted text'` when holding. Tests: `ad-pasted-script-import.test.ts`, `ad-paste-import-held.test.ts` (real importer).
- **A tool reply that says a size must name WHICH sides grew (AD-F13).** "Expanded … to 2752×1548" let the model say
  "widened" when only height was added. Use `expandGrowthWords`; and listBin never leaves a still's WxH blank — read
  it once through bin-store `binStillSize` (never a second decoder) and say "couldn't read the file" when it fails.
  Changing listBin's `description` breaks the byte-identical catalog pins (`ad-areas`, `ad-tools-by-page`).
- **An engine name in `voiceId` sends it to every engine as a voice → fal 422 / OpenAI 400, nothing made (AD-F11).**
  Engines go in `engine`. `generateVoice` turns an engine-looking voiceId (`isVoiceEngineName`) into the engine and
  says so, checked against THE one list `MENU_MODELS` (`@/lib/menu-models`), never the old `capability-map.data`
  (grid-only voice engines were missed → 422; GRID 6, ad-voice-engine-name-grid.test.ts). Pick an engine BEFORE the make (`beforeMake`), never after: `makeSegment` places AND makes in one go.
  The catalog line shows param NAMES only — a rule the model must see goes in the tool description.
- **Same model, two doors reads as two identical lines unless EngineRow carries its own door (BRIDGE GRID 4d).**
  Seedance 2.0 on fal AND on OpenRouter used to print the same words twice and `setVideoEngine` by name refused
  as ambiguous with no way to disambiguate except the raw id. `door` comes ONLY from the grid cell
  (`gridCellByMenuId`, imported from `@/lib/studio-bridge/grid` — never the index barrel, this file is
  client-reachable) — never guessed. `engineDisplayName` only prints "via <door>" when the SAME name repeats in
  THAT list (a single-door row elsewhere in the catalog stays plain); `engineRowFor` accepts "<name> via <door>"
  as an exact pick before falling to the ambiguous-name refusal, which now lists that same "<name> via <door>" text.
- **"Black" = nothing there, never "dark on average" (AD-F8, hole #44/#31).** A woman alone on black (0.7% of the
  frame) averaged 0.9/255 and was called "completely black". Judge with `isBlackFrame` (lit-pixel share), and never
  shrink the sample to a few pixels: a tiny sample skips a small subject.
- **The AD chat is per project (AD-F6).** A tool that swaps the project must switch the chat in the same call and
  carry what the next step needs; a React effect switches too late, and the job's next step then reads an empty chat.
- **A re-plan must never wipe done steps (AD-F6).** `planJobFor` carries ticked steps over (same tool, same label
  first); a "bring the script in" step counts done when the scenes are in (`registerJobOutcomeReader`), and the line
  says "done another way". `tickJob`'s target key is compared with `ranAs`, never with the plan label `what`.
- **Muting words after the character win (AD-F6).** The rules + tools text comes AFTER the persona: any "plain"/
  "at most a touch" line there flattens the voice. Wrap-ups get the full voice; test: `ad-wrapup-voice.test.ts`.
- **The media wrap-up is ONE call (AD-F10).** Never hand it to `runADLoop` (a reply with an action would run it and
  loop; a caught claim would be sent back = a second paid call). A new direct media door that should speak calls
  the hook's `wrapUpMedia(call, result)` after `applyOutcome`, never its own fetch.
- **Never call `applyADPersonaPreset` from a door (AD-P2).** Every personality pick goes through
  `switchADPersonality` (ad-persona-switch), where the Pro-only rule lives; a direct call skips the plan. A guard test
  in `ad-persona-switch.test.tsx` fails if any other src file calls it. Plain AD must SAVE the Free pick before
  clearing the notes, or turning the personality off frees a second pick. The tool sits before the notebook tools
  (not at the END) on purpose: AD-P2 also rewrote the notebook descriptions, so the cached prefix breaks there anyway.
- **A tool's promise about its result must come from the result, never its description (AD-F2).** enhanceFace said
  "same size" while Face Enhancement made 1440×800 → 1392×752, and a director-named model (CodeFormer) silently became
  the editor's pick. Name the model from the tab's OWN list (never an AD name list); measure before and after.
  `ADTool.precheck` refuses impossible args BEFORE the ask card. A "can't" that reports the Face tool's own refusal
  (failed enhanceFace receipt + "Face tool") is honest; the same words with no try are still caught.
- **AD-F1: a deleted scene's shots must NOT be re-homed by words.** Its auto shots still name the deleted line ids; the
  Writer's Room fold (`coverage/fold-stranded.ts`) used to treat them as "made before the screenplay", re-tie them by
  loose words to ANOTHER scene and drop that scene's own shots — import → delete a scene lost shots and Ctrl+Z came
  back short. A shot ever tied to script lines is never folded now; `undoLastADStep` reads back what it restored and
  says so loudly when anything didn't come back. Test: `ad-scene-delete.test.ts` "AD-F1" (real import, 7 shots).
- **AD scene delete = script lines via updateLines, not the old timeline DeleteSceneCommand (AD-T6).**
  `lib/commands/scene/delete-scene.ts` is the retired editor's timeline command; Write has no scene button — the scene
  list follows the script. A delete that only touches `project.scenes` comes straight back on the next materialize.
- **A project switch must never leave an empty project in place of the director's (AD-T6).** The reset swaps in a
  blank BEFORE the load; `openProjectFromMenu` puts the previous project back on failure and throws. Never fall back
  to `newProject()`. An ask-first tool whose `destroys()` can return null on a stale read opens UNASKED — always ask.
- **Never decide a file's kind by reading it as text (AD-T5).** The chat once sent any unknown type to `file.text()`:
  storyi-logo.png was read as "a long document" and never reached the Bin. Kind = magic bytes, then MIME; the name only
  for text formats with no magic number (fountain/fdx/txt/md/xml). Route through `takeFileDoor`.
- **A saved chat turn that changes later must be UPDATED, not re-saved (AD-M2b F1).** The cloud save inserts ignoring
  existing seqs, so a proposal answered after its turn was saved never reached the cloud and a reload asked "Yes · No"
  again. Use `setProposalAnswer` (→ `updateTurn`); the browser save (`partializeADConversation`) must keep `notebookMemo`.
- **Supabase deletes nothing, silently, without a delete policy.** `deleteAllMemory` re-reads after deleting and says
  what is left; never trust the delete's own "no error".
- **The notebooks ride at the very END of the system prompt (AD-M2a).** Anything after rules + tools keeps the cached
  prefix byte-identical; an empty block adds NOTHING (not even a blank line). A note can never switch off ask-first.
  The UI line comes from the tool's `notebookMemo`, never from the AI's words. Never cut a notebook to fit: refuse.
- **Never count the cloud-only part from `panelOlder` alone (AD-M1b).** It is in memory only, zeroed by every
  project open/Clear and refilled only by a finished cloud load — after a reload it was 0, so no summary AND no
  note, silently. Use `olderOnlyInCloud`; every "no summary" path rings the bell (`olderForSend` never returns empty).
- **The AD chat's store never imports the cloud (AD-M1).** It talks through `setADChatSink`; no sink = today's
  browser-only behaviour (signed out, tests, headless MCP). The browser keeps the last 50 + EVERY unsaved turn
  (`localWindowOf`) — trimming an unsaved turn is a silent drop. Entries in `earlier` are display only: never send
  them to the AD (the summary covers them). A `turn` row can only be archived (DB trigger) — no delete path.
- **The chat summary must end before a director message (AD-M1)** — `wholeExchanges`, so an AD step is never
  summarised without its studio result. The summary's cost row (`memory`) is written by the server only.
- **Who gets WORDS recorded is the server's call (AD-O1c).** Owner OR research_consent, read with the user's own
  token; never a body flag. Hash the text AFTER scrubbing (the DB checks hash = sha256(text)). Turning research
  off must delete `ad_session_events` + `ad_model_calls` + orphan parts (migration 018's `delete_ad_full_record`).
- **AD numbers carry NO words (AD-O1a).** A new metric field = one `METRIC_PAYLOAD` row (number / bool / enum / id
  ≤40 chars); never a message, reply, note, title or tool arg. The prompt's part sizes come from
  `buildADSystemPromptParts` while it assembles — never re-parse the prompt text; a new prompt part = a new `chars`
  key. The model-call insert runs in `after()` and only logs on failure: it must never touch the reply.
- **A character's notes are voice only; rules live in AD_OPERATIONS** (AD-S2). Never put a tool key or a working
  rule in a preset's notes or in `AD_VOICE` (`ad-persona-split.test.ts` checks every key against `AD_TOOLS`). A new
  page-bound recipe = one `AD_PROCEDURES` row with its departments, never a line in the voice. Operations stay AFTER the
  character so the rules have the last word.
- **Every app wait goes through `waitStoppable` (AD-P1).** A tool that waits on the app (an event answer, a 3D render)
  takes `ctx.signal` and clears its own listener + timer on Stop; the executor also races every run against Stop and
  `waitLimitMs`. A stopped run keeps going in the app (can't recall it) — the stop line says it may still land.
- **The state report's "WHAT YOU CAN DO RIGHT NOW" says "offer ONLY these" (AD-E1).** A capability missing from that
  block gets refused even when a tool exists ("project handoff isn't open to me" for export). A new kind of job the AD
  can do gets a line there naming its tools BY KEY ("Files: … (exportProject) … (exportScreenplay)").
- **Retry the MODEL call only, never a tool (AD-S1).** Asking the model is replay-safe; a tool changes the project
  (or spends). `askWithBusyRetry` wraps `io.askModel` and nothing else; a tool failure goes back to the AD as a note.
- **Executor failures come back as `status: 'error'`, not `'done'` (AD-S1).** Anything counting failures must read
  `!outcome.result.ok`, never `status === 'done' && !ok` (that never fires).
- **A garbled ad-action block is not prose (AD-S1).** `parseADAction` returning null used to send a broken block to the
  honesty check as talk. The loop uses `readADAction`; the director only ever sees the `plain` reason, never the block or
  JSON words (`reason` is for the model's note and the step detail).
- **A look that SPENDS is still a look (AD-A1).** `runFilmCheck` is in `LOOK_ONLY_TOOLS` (changes nothing) AND
  `costly` (spends on the AI) — today the only such tool. `splitPlanSteps` drops looks from `job.steps`, so
  `directorAskedFor` never saw it and the director's own "run the Film Check" got a second button. The dropped looks
  now live on `job.looks` (`planJobFor` 3rd arg); a planned look is covered by his go ONCE (`tickJob` marks it `used`
  on done/declined). Cap over, Manual mode and a question still ask. Test: `ad-costly-look-go.test.ts`.
- **A "not possible" line in the rules text / state report must name tools BY KEY** so a registry test can catch it
  going stale (AD-T2b): "Not possible: editing the screenplay text" outlived writeSceneLines and, once AD-T2 hid that
  tool's description on Muybridge, the AD refused to add a line. Guard: `ad-stale-cant-lines.test.ts`. The rules text
  also says a More-tools tool IS available (open it with listMoreTools, never refuse); fixture regenerated.
- Film Check findings live in `lib/film-check-run.ts` (localStorage `storytown-filmcheck-<projectId>:<versionId>` + subscribe), never only in the hook's React state — a tool that fires a window event and says "started" can't name one finding (AD-F1). Test `ad-film-check-findings`.
- **A page filter must never hide a tool for good (AD-T2).** Reading tools are marked `reads: true` on the tool, never
  guessed from a name; a new tool lands in its department's pages and in "More tools" everywhere else. The page set
  must stay in REGISTRY ORDER (provider cache) and the per-page counts are pinned in `ad-tools-by-page.test.ts`.
  The executor's page gate is only for the MODEL's calls (`onPage`) — never gate an approved card or a drop.
- **A page filter must never become a wall (AD-T3, live 2026-11-06 on Muybridge: "the only direct picture edit
  available is Face Enhancement").** A closed department's tool opens on call and runs; never reintroduce a refusal.
  The false-"can't" catch (`ad-honesty` `cantClaimOf` / `CANT_TOPICS`, kind `false-cant`) is DATA ONLY — ad-honesty
  must not import ad-tools (ad-tools → ad-job → ad-honesty cycle); `ad-any-tool-anywhere.test.ts` pins every topic's
  key/label/department to the registry. A "can't" that names a real reason (budget, key, approval) or follows a try of
  that same tool in this message is honest and passes. So is a report of what it LOOKED for ("I couldn't find /
  see / read / hear …", `CANT_PERCEIVE`) or a limit with a reason ("because", "under 2 s"): review caught
  "I couldn't find any video clips in the Bin" flagged as "generateVideo exists", which would make the app lie.
- **A real tool refusal beats the false-"can't" rule (AD-F14, live 2026-11-06: setVideoEngine refused Kling 4.0
  Flash, the nudge said "generateVideo exists; call it" → a paid take on the wrong engine).** `refusalAbout` (a FAILED
  receipt, or a done one whose message is a "can't", sharing a word with the sentence AND the denied tool) → honest.
  `CantTool.paid` (pinned to registry costly − NO_SPEND_ASK_FIRST by `ad-honesty-refusal.test.ts`): the nudge never
  names a paid tool or says "call it"; `giveUpMessage` after any refusal relays the tool's words, never "it can — ask again".
- Compose for the AD: never reimplement a Layers button — add it to `src/lib/compose-actions.ts` and call it from both doors.
- checkPictureFix needs the BEFORE picture to catch collateral changes; an after-only check can't know what was lost (t_8897179e).
- A continuity check that didn't run (`ask()` ok:false, no key / HTTP) must THROW its message — never read empty issues as "not there" (t_8897179e).
- Tool param descriptions are single-quoted strings: an apostrophe ("they're") breaks the parse and blanks the WHOLE app (500), though the bot's own tests can still pass. Write "they are" or use double quotes; reload :3000 after every merge.
- **The picked AD's directing style is NOT in pipeline-ui-store across a reload** (t_0d499d29). `preferredDirectingStyle` is not persisted and a loaded project's wizardState always says 'classical'. `activePersonaDirectingStyle()` (ad-persona-presets: preset whose notes === personalityNotes → its style, custom notes → null) is the truth; `syncPersonaDirectingStyle()` runs in `app/Providers.tsx` after the AD settings rehydrate, and every project-load site (page.tsx, AppHeader, ScreenplayEditor, GeneratePage) asks `activePersonaDirectingStyle() ||` before the saved style. A new load path must do the same. Test `ad-style-reload`.
- **A preset is recognised by EXACT notes text** (AD-P1). Picking a preset COPIES its notes into the saved personality notes; `presetIdOfNotes` matches them byte-for-byte. Change a preset text in `ad-persona-preset-notes.ts` = move the previous text into `LEGACY_PRESET_NOTES` (+ the store migration swaps it), or every director on that preset silently flips to "custom" (no style, no memory notebook). Never match presets with your own `.find(p => p.notes === …)`: use `presetIdOfNotes`. The store cannot import `ad-persona-presets` (it imports the store; persist hydrates during `create`), hence the pure notes file.
- **addScene must write the SCRIPT, not only `project.scenes`** (t_b1f894f6). A scene pushed only into the project's
  list never showed on Write, and the next materialize removed it as a stray. Heading → `insertSceneIntoScript`.
- Coverage side look-up (`sideIdOf`): id → compass side it faces NOW → old saved name ("wall 1", "1"). Answers name only the compass side ("North"), never "Wall N".
- t_673ac818: the 4 location side-picture tools (readLocationSides, describeLocationSide, makeLocationSidePicture, editLocationSideArea, pickLocationSideTake, makeLocationSides), `bibleStatus lookAtWalls`, ad-continuity `checkSidePicture`/`wallFixOffer` and the ad-loop wall guard are REMOVED. A location's look = pick its Main picture, then `buildLocationSet3D`. Never re-add a side tool.
- **The empty-promise check must not be tail-only** (t_a59145b0, 2026-10-28). `checkReply` used to inspect only `sentences.slice(-2)` for a promise, so a no-tool reply that opened "I’m reading Scene 1’s live floor plan…" and then said "Then I’ll answer… Nothing will change." passed as honest despite calling no tool. The rule now: when NO successful receipt exists, a promise in ANY sentence is empty; the tail-only rule survives only when a tool really ran (an earlier "I'm reading…" is honest once its receipt lands). A connector-led clause ("Then/Next/After that/First/Now …") is judged on the words AFTER the connector (`hasPromiseAfterConnector` + `CONNECTOR_LEAD`), so "Then I’ll check…" is a promise while "Then I’ll answer." is talk. Proof: `ad-honesty-check.test.ts` "live miss 4".
- **Words before an ask card never say "now" (AD-F5, ship blocker ★3).** `createProject` asks first, so "Creating and opening the empty project … now." + the action stopped the loop on a card while nothing ran, and the welcome doors hid that card: the director saw a promise and nothing. `askLeadIn` (ad-honesty) holds back, above a waiting card, any sentence that says it is done OR happening now (`promisesNow`); `use-assistant-director` uses it for every needs-approval outcome. The shared voice rules (`PERSONALITY_VOICE_RULES`) say progress lines go WITH the action block, never instead of it. The loop and the honesty check never read the personality: one rule for Pyotr and plain AD. Proof: `__tests__/ad-say-means-do.test.ts`.
- A SCREENPLAY has one door: `landScreenplay(file, mode)` (ad-script-tools) → `importScreenplayFile`, for a dropped file AND pasted text (`ingestDocument` checks the shape first). `importScreenplay` `mode`: "replace" (default — the OPEN project, same id, one AD Ctrl+Z) or "new"; the ask card, the result (`importLine`) and the read-back (project id kept / changed) all come from that one mode — "replace" once made a NEW project called "Pasted text" while the AD said "replacing" (H-RUN-53). Counts in the reply = the result's, never the AD's own. Lock: `script-import-one-door.test.ts`, docs/ad/script-import.md. Never send a screenplay to `developCommitHandler` — it invents scenes + shots tied to no script line, and the film lands twice (Klotho First). Test: `ad-one-door-screenplay.test.ts`.
- **An AD reader never cuts a script line silently** (H-RUN-20/22): readCoverage cut every line at 80 chars, so a full action block "ended on a comma" and the AD told the director the script was truncated. Whole lines everywhere (readCoverage, readProject beats/treatment, findInScript hits); a reader with a size cap PAGES loudly (readScene "part 1 of N", scriptMap `startScene`, the studio note's "(cut: N more…)"). scriptMap's scene list is its message AND `say` (H-RUN-11: map promised, never shown).
- A dropped file and a pasted script become the SAME turns: `ad-paste-door.ts` `documentTurns` (holds the document via `holdDocument` (ad-script-tools): reader text AND a File for importScreenplay — a paste gets a text File under its name, a real drop keeps the original file; the AD-F6 carry uses it too; + "📄 name" + Read step + hidden `documentNote`), used by the hook's `readDocument`. AD-F7: words typed with a paste → `readDocument(…, said)` adds those turns then `send(said)` (drop + message: one move, so planJob/createProject/carry work as for a drop). Never let a script reach the AD as a typed one-line message: the box drops line breaks.
- **NEVER import a `*-router.ts` from this package (t_d84aaa97) — the app renders BLANK.** `ad-budget`
  / `ad-executor` are client-reachable (AssistantDirectorOverlay → use-assistant-director). The routers
  are node-only (`@/lib/ai/perf-transfer-router` → comfyui-loader → 'child_process'); even a DYNAMIC
  `import()` bundles them for the browser → Next "Module not found: Can't resolve 'fs/promises'" →
  blank page. `tsc` is clean. Pure selection/data a client needs lives in a node-free module
  (`@/lib/ai/perf-transfer-pick`); import THAT. Guard: `__tests__/perf-transfer-pick-client-safe.test.ts`.
- **Every tool needs an `area` (AD-T1)** — the department = the page where its button lives (`ad-areas.ts`).
  It is a required field, so tsc refuses a tool without one; a factory (`fieldTool` in ad-story-tools) sets it
  inside. A new department = one `AD_AREAS` row with ONE plain sentence + its pages. `ad-areas.test.ts` also pins
  `describeADTools()` to `__tests__/fixtures/ad-describe-tools.main-2026-11-04.txt`: changing a key/description/
  param ON PURPOSE = regenerate that fixture in the same commit and say so; an area tag must never change it.
- **A tool module that is never imported by `ad-tools.ts` is invisible**: the registry is the ONE list, so
  `ad-reading-tools.ts`'s `scriptMap`/`readScene`/`findInScript` were dead until their rows were added.
  `ad-outside.ts`'s `OPEN_TODAY` names keys, and `staleOutsideNames()` FAILS LOUDLY when a key has no registry
  row — the fix is adding the registry row, never an exception list. Note the key/export mismatch: the tool
  with `key:'findInScript'` is exported as `findInScriptTool` (the helper `findInScript` already owns the name).
- **The hidden note is CAPPED** at `STUDIO_NOTE_MAX` (6 000 chars) — `studioNote` cuts `data` with a
  loud `(cut: N more characters)` marker (never silent). A read tool whose important ids sit LATE in
  `data` will lose them. AD-1/Hole 3: `readTimeline` puts a compact `shots` list FIRST
  (`shotLines` in `muybridge-handle.ts`) AND repeats the ids in `message` (the message is never cut).
- **A PICTURE is `firstKey` + `lastKey` + `keyframes[]`**, not `keyframes` alone (that is the canvas's
  `pictureKeys` order). So (a) a keyframe run needs count ≥ 3 counting first+last, and (b) when the job
  is re-derived at a door with no canvas wires, pass `hasKeyframes: (seg.keyframes?.length ?? 0) >= 3` —
  a bare `inputFactsOf(next)` forces the fact `false` and the `keyframes` job becomes unreachable
  (`jobFromInputs` reads `facts.hasKeyframes ?? …`, and `inputFactsOf` always defines it).
- Never write a tool action that can do NOTHING and still report `ok: true` (AD-4: `slot:'keyframe'` on a
  shot with <3 pictures wrote nothing and said "kind is unchanged"). Every door must either change the shot
  or answer `{ ok: false, message }` — the door's own `{refused:'dup'|'full'}` results must be translated,
  never dropped (`!res` is a refusal too, not only a vanished shot).
- Never put a literal model id in a tool — declare a TIER (repo AGENTS.md); the bridge resolves it.
- **Merge's settings are validated by VALUE, not by a flat key list (TOOLS-H3).** Don't add `merge` back to
  `KNOWN_SETTINGS_KEYS` (its type excludes it on purpose) — Merge's controls (mode/opacity/edgeSoften/edgeGrow/x/y/
  scale) have real ranges/enums the flat presence-check can't validate. Any new Merge control goes in
  `merge-graph.ts`'s `MergeSettings`/`DEFAULT_MERGE_SETTINGS`/`validateMergeSettings` first (the card reads it there
  too) — never a second AD-only list.
- **A tool card's v1/v2 pick has no exported function yet (TOOLS-AD3).** `MuybridgeGradeNode`/`MuybridgeFinishingNode`
  `onPick` is inline `updateNodeData(id,{resultMediaKey})`; the AD repeats that ONE patch through `deps.updateCardData`.
  If the card ever adds more to its pick (or vpbdev exports a pick function), the AD must call THAT — never drift.
- **The Merge card's number boxes do NOT clamp** (`MuybridgeMergeNode.tsx` min/max are spinner hints only: x/y ±8192,
  scale 1..1600%); the real gate both doors hit is `validateMergeSettings` (x/y any number, scale >0..16). Don't
  hand-type the spinner bounds into the AD — if they must become rules, they go in `merge-graph.ts` first (vpb lane).
- **The project cap reads spend from the ONE usage ledger** (`loadUsageEvents` + `sumProjectSpend`, defined in
  `@/hooks/usage-events.ts` and re-exported from `@/hooks/useUsageData`), the SAME data Settings→Usage shows.
  Never keep a private spend tally in a store — two sums drift. The cap itself
  carries `capSince`; only events at/after that ISO time count. An unreadable ledger or an unknown price MUST
  degrade to ASK (`kind:'over'` with the money prompt) AND log to the Bell — never to a silent auto-run;
  the money bug is auto-spending blind, and a silent green hides it.
- A tool that needs a store/browser module must `await import(...)` it lazily, so this package stays
  importable in the headless test env.
- **The headless graph may contain only `.ts` files — never a `.tsx`.** `scripts/ad-mcp-server.ts` runs under
  plain Node ESM (`alias-resolve-hook.mjs` resolves the `@/` alias but only RESOLVES `.tsx`, it has no load
  hook for it), so importing anything that transitively reaches a `.tsx` (e.g. `@/lib/auth`) kills the server
  with `TypeError [ERR_UNKNOWN_FILE_EXTENSION]: Unknown file extension ".tsx"` and the MCP test fails as
  `MCP error -32000: Connection closed`. `ad-budget.ts` hit this by importing the ledger from `@/hooks/useUsageData`
  (a hook module that imports `auth.tsx`); the fix was extracting the React-free `@/hooks/usage-events.ts`.
  Any module reachable from `ad-executor`/`ad-budget` must stay React-free. A `.ts` file in the graph can
  still break the child at INSTANTIATION: `src/lib/providers/comfyui.ts` imports interfaces as VALUES
  (`import { GeneratedImage } from '../imageTypes'`) with no runtime export, so anything that STATICALLY
  imports the Studio Bridge registry (which imports every manifest, incl. `comfyui.ts`) crashes with
  `SyntaxError: does not provide an export named 'GeneratedImage'`. The registry is therefore imported
  LAZILY + guarded in `ad-budget.ts` (`getManifest`) — never at the top of a module the MCP server loads.
- **Price the shot's REAL engine, never a default/$0.** The estimator used to price every video at one
  hard-coded id; `llmPricing`'s 2-entry video table returned 0 for everything else, so FLUX 3 Max (real
  billed $1.45) estimated $0.50 or $0 → `fits` → auto-spend past the cap. Resolve the engine the send path
  will run (`resolveVideoProvider`) + the segment's own duration/resolution, and price it with THAT manifest's
  `costEstimator`. Charge 0 only for `manifest.local` (ComfyUI); everything else that prices ≤ 0 → `null` → ASK.
- **The job→CAPABILITY map has ONE door — never a second copy (t_34fa0484, 2026-10-23).** `ad-budget.ts`
  kept its own `job → capability` switch, which knew neither the `keyframes` job nor the `keyframed` spelling
  the catalog matches. A Keyframes shot (3+ pictures — the LIVE shot `seg-mvkecthl-sf2q60`) fell to
  `default: undefined` → `resolveAndPriceVideo` returned null at `if (!capability)` → the gate said
  "This has no clear price yet" for a shot the run WOULD have billed ($1.45). The rule now lives ONCE —
  `clipCapabilityForJob(job)` in `@/components/vpb/ltx/segment-provider-pick` — and BOTH doors call it:
  the money path (`use-segment-runner`'s `cap`) and the estimator, via a LAZY guarded import
  (`capabilityForJobAsync`; the module reaches the segment store + key bag, which the headless MCP child
  must not pull in at startup). Add a new job to the send path → it prices automatically; never re-add a
  private switch here. Proof: `__tests__/ad-budget-capability-drift.test.ts`.
- **The price tool's name index is POINTERS ONLY — never a second price list (t_7c835022).** `ad-price-tool.ts`'s
  `NAME_ROUTES` maps a maker's official name → a pricing id / manifest id; it must carry NO rate. Every dollar
  comes from the ONE table (`AUDIO_PRICING` / `video-pricing` / a manifest `costEstimator`) or the audio
  router's own pick (`bestAudioProviderFor`) — if this file ever grows a `rate: 0.6` it is the double-table
  bug. An unknown name → "unknown" honestly, never an invented number. Read-only → `reversible` (never gated).
- **MONEY LIVES ONLY IN Settings → Usage (the owner, 2026-10-24).** The project budget cap used to hide
  in the AD settings tab; the field now lives at the TOP of the Usage tab
  (`components/settings/ProjectBudgetSection.tsx`), the SAME `useADBudgetStore.setCap` the AD's
  `setProjectBudget` drives. Every AD string that names the place (the tool descriptions,
  `BUDGET_SETTINGS_PLACE`, and the over-cap `overPrompt` in `ad-budget.ts`) says `Settings → Usage` —
  never re-point a new message anywhere else.
- **`setSceneTurn`'s optional `answer` writes `Scene.dramaticPurpose` OUTSIDE coverage-actions'
  `undoable()` wrapper (t_6e479fe5)** — it's a plain `useProjectStore.updateScene` call made right after,
  read back in the same tool run. That's fine ONLY because the AD's step-undo (`ad-step-undo.ts`,
  `beginADMove`) already wraps EVERY tool call in one director message into ONE Ctrl+Z — never assume a
  second store write inside a tool is independently undoable outside that move wrapper.
- Errors return loudly (`{ ok: false, message }`), never a silent catch.
- **A write tool that the director must approve is `costly` even when it spends no money** (Hole 16):
  `landTreatment` creates/overwrites project structure (vision + treatment section + Bible entities), so it
  carries `classification: 'costly'` — the class doubles as "ask-first". The gate shows the approval card
  BEFORE `run` is called, so the AD never lands a treatment the director didn't approve. Never add a
  silent write as `reversible` just because it is free.
- **The AD's model words must be the CARD FOOT's words** (AD-6, 2026-10-23). `readTimeline`'s shot
  lines and `showShot` reported model `'best available'` for an unpinned shot while the card foot showed
  the real default ("Audio to Video · LTX 2.5 Fast"). The display name must come from the SAME
  `chosenModel` + `plainModelName` (`@/lib/capability-map`) the card's `useSegmentPlan.chosen` uses —
  never an AD-only pick rule, never a placeholder for "no pick".
- **ADD, NEVER OVERRIDE (owner directive, 2026-10-23).** The AD going the extra mile is GOOD — a missing
  score, a shot, a picture, it should make it. It must NEVER overwrite/delete/replace/re-cut the director's
  own Muybridge material unless they named that exact change. Live bug: asked to cut to a missing
  `temp-soundtrack.wav`, it made its own score (good) but dropped it onto the director's music track and cut
  8 shots to fit (bad). The audit of every AD timeline writer:
  **ADDS (safe — they append/create, never touch an existing range):** `makeSegment` (new shot, now on a NEW
  track), `makeShotAtEnd`/`generateVideo`·`generateVoice`·`generateMusic`·`generateSfx` (append at the end of
  their kind, now on a NEW track), `addSegmentAt` via the shared "new shot here", `setSegmentPicture`
  (wires a picture onto its own shot's ports), `cutMusicIntoShots` (LOCKs the source track and lays its pieces
  on a NEW muted track under it — one action, two doors with the clip's "Create shots"), `importTimeline`
  (opens the editor's own window; nothing loads until Import). **OVERRIDE-SHAPED (allowed only when the
  director names the target — the tool's ARGS ARE the name):** `changeClip`/`setTake` (a restyle/reimagine/upscale
  writes a NEW TAKE on the clip whose id was passed — the take is additive, but the shot's *active* media moves,
  so the clip must be named), `unlinkShot` (rewrites the shot whose id was passed), `setVideoEngine`/
  `setShotFormat` (change the named shot's engine/format), `trimClip`/`moveClip`-style calls and
  `ingestDocument`→timeline. **NEVER:** remove clips, clear a timeline, re-cut the whole timeline (→ answer
  `AD_NO_RECUT`).
- **ONE ACTION, TWO DOORS.** A tool that mirrors a button/menu must call the SAME exported function
  the UI calls (never an AD-only copy), so the two can't drift. AD-2: `unlinkShot` → `unlinkShotFromSound`
  lives in `muybridge-handle.ts`; `TrackRulerMenu` calls the same function. Unlinking sound also drops a
  `modelPick` the queued new job can't make (`keepModelPick`) — so the label the tool reports must be read
  AFTER the store write, from the segment itself, not from the pre-write pick.
- **A generate tool's ok() line must say WHERE it landed (t_d3672269).** The live hole: the AD ran
  perfTransfer, said "✓ Made a performance-transfer clip", then denied making it when asked "where did it
  land?" — because the ok() line named no place (no Bin label, no binAssetId). Every AD generate tool
  (generateImage/Video/Voice/Sfx/Music, lipsync, perfTransfer) appends `binLanding(out)` (ad-tools.ts,
  exported pure) to its message and puts `binAssetId` in `data`; the Bin label leads with the engine
  (`binLabel`, ad-media.ts) so a search for the engine ("Genjutsu") finds the clip. `ad-persona-operations.ts` (AD_OPERATIONS) carries
  the matching rule: before saying something was NOT made, call `listBin` and check; never contradict a ✓
  result from this conversation. Proof: `__tests__/ad-honesty.bin-landing.test.ts`.
- **The Bin's inventory has ONE source: `readBinAssets()` in `@/lib/bin-store`** (AD-7). The Bin panel's
  grid renders the identical `project.binAssets` array; `listBin` must read through `listBinAssets()` —
  never re-scan the store or keep its own copy of the asset list. The still/video/audio split is likewise
  ONE rule, `binAssetKind` (bin-store.ts): don't classify by `BinAsset.type` (a shot's image and video are
  both `type:'shot'`) — the key prefix (`mediaRole`) is the signal.

## AD TRUTH stage 1 (2026-10-25)
- `ad-state-report.ts` — "WHAT IS TRUE RIGHT NOW": built by the app before EVERY AD call (project, section, Muybridge shots by number, open/selected card, storyboard counts, which-shot rule). Wired in `use-assistant-director.ts`; failure = loud toast. Dev: `globalThis.__adLastStateReport`.
  t_3611f197: `readOpenBibleCard()` (bible-view-store openCardId + project) → `openBibleCardLines`: "Open Bible card: Rosie's Diner (location)" + for a location "3D set: <readLocationSet status | no 3D set yet>" — read live each call, so the AD never repeats an old "still building". Tool `openBibleCard` (ad-coverage-tools) = the same `openCard(id)` as double-click; reads openCardId back.
- `ADTool.destroys(args)` (ad-types) — free tools ask first when THIS call overwrites the director's work; checked in `ad-executor.ts`. updateShotAction (user-written text), ingestBeatsheet (replace mode). makeIt4k → costly.
- Honesty: curly apostrophes normalized (`straightQuotes`); promises checked clause by clause.
- **Never reword a skill page in `ad-skills.ts` (AD-K1).** The owner reads the SKILL.md files; change the page there
  and copy it again (escape only backticks/`${`). Every backticked word in a body must be a real tool key — the test
  fails on a page that names a tool that doesn't exist yet.
- **Pages and `ad-skills.ts` drifted both ways once (found 2026-11-13):** bodies were edited here without the page. Edit
  the PAGE, then copy it in; a page-only line that the code can't back is dropped, not copied. Changes log: `CHANGES-<date>.md` next to the pages.
- **A new tool goes at the END of the registry, and three tests pin the tail (AD-T4).** `ad-notebooks.test.ts` and
  `observability-guests-tab.test.tsx` slice `AD_TOOLS` from the end, `ad-tools-by-page.test.ts` pins the counts, and the
  describe fixture must stay a byte-identical PREFIX (regenerate it, then check `now.startsWith(before)`).
- **A picture tool's result is a NEW Bin still, never the source (AD-T4).** `putMediaToBin` returns the EXISTING id for
  identical bytes — `saveNewStill` refuses when that id is the source's (no fake "new picture").
- Trap (t_56b39484 review): a new AD tool must sit in one of the 5 check lists (`ad-change-check.ts`; `setShotTake` → CONFIRMS, reads the saved row's imageRef back) or `ad-change-check.test.ts` fails; and heavy libs like `shot-picture-edit.ts` are imported LAZILY in tool `run()` — a static import into the registry breaks `ad-tooling-phase2` mocks.
- Trap (AD-T4b live): a tool that only does PART of an editor tab makes the AD fake the rest ("clean up the face" ran an upscale 2x). Give the editor's own tab its own door (enhanceFace), and a new tool goes at the END of AD_TOOLS: bump ad-tools-by-page counts + the slice/last-key checks in ad-notebooks / ad-skills tests, regenerate the describe fixture.
- Trap (AD-F9): never scrub ids from HIDDEN turns or from what the honesty check reads — the model needs the id for its next call; names are swapped only on what the director sees (`plainNamesNow`). A new visible AD line outside the loop's `add` must go through it too.
- Trap (AD-F9): Bin rename / full-size view go ONLY through the Bin's own functions — bin-store `renameBinAsset` and `openBinQuickLook` (components/vpb/bin-quicklook-handle, registered by BinDrawer) — never an AD-only `updateBinAsset` call or a private viewer. A Bin change the AD needs = a vpbdev card first.
- Trap (AD-F17): "I would" is not a promise to the honesty check, so "Next I would rename the layers." ended the turn
  halfway when there was no planJob plan. The send-back lives in the LOOP (`announcedNextStep`), not ad-honesty; it never
  spends by itself: the AD must still call the tool, and the executor's gate asks for money.
- Trap (AD-F4): an Expand "with <model>" line or price must read `expandRoute` (picture-actions), never `supportsMask` alone — a frame engine (Bria Expand) has no mask yet runs itself. And the editor list only shows `wireVerified` manifests: Bria Expand stays hidden (so never the default) until bridgedev live-verifies it.
- Trap (AD-F19): a check line / say line is read by the director: name a timeline shot with `shotName(id, segments)` ("Shot 2"), never `id.slice(-6)` (live: "shot uwniw1 is on the timeline"). Engine size words go through `sizePhrase` (no "sizes exact size shown after the first take"). AD_VOICE has a length cap in ad-persona-split.test.ts (now 1650).

## GRID-HONEST (t_3d319bb2, 2026-11-07)
- `listModels` (ad-model-catalog) words every door with cellTruth via `browserTruthContext()`; `listVideoEngines` ranks with `truthContextOf(userKeySet())` + a fresh GPU answer, so `ready = truth.usable`. GPU engines say "your GPU time" (never $0/free).
- Trap: no AD-only key / GPU / closing / price rule — locked by grid-honest-lock.test.ts.

## TOOLS-AD4 (t_a25f8c73, 2026-11-08) — real pixels, 4K only on LTX
- `setShotFormat` / `setShotSettings` say a shot's size as the pixels its engine makes (`settingPixels` / `settingsAsPixels` in ad-muybridge-tools → `pixelSize`, pixel-table); the "720p" setting word only rides in `data` (`resolution`, `sizes[].setting`). `shotSizeWords` (ad-tool-engines) = width×height or "exact size shown after the first take".
- `makeIt4k` = LTX-only: `fourKRefusal` (precheck + run) passes only when `barePick(effectivePick(seg))` is `comfyui` (LTX on the GPU — the same rule the Properties/right-click button shows by); any other shot is refused before the ask card, pointing to the Upscale card + its grid engines (`jobEngines(FINISHING_CARDS.upscale.job)`).
- Trap: never say a "480p/720p/1080p/4K" label as a clip's size in a reply (ad-tools-ad4-pixels-4k.test.ts). Honesty: "upscale/higher resolution" for a clip names `addToolCard` (Upscale card), only "4K" names `makeIt4k`; "4K … only … LTX" is a true limit, not a false can't.
- Not AD lane, still says "<word> (exact size shown after the first take)": studio-bridge `output-options.ts sizeWordFor` (→ listModels) and vpb `tool-output.ts` (card size labels).
## AD-UPSCALE-NUDGE (t_ff95e579, 2026-11-08)
- Trap: the clip "4K / upscale" can't-topic (ad-honesty `CANT_TOPICS`) names `makeToolCard` labelled "Upscale a clip (Upscale card)" — NEVER `makeIt4k` (LTX-take only, rented GPU). `makeIt4k` stays registered. The label-check in ad-any-tool-anywhere lets a `makeToolCard` topic name "(<Kind> card)" when the tool's description names that kind.
- Trap: "No engine in the app" is the app's gap, not a key problem — the getting-started skill (ad-skills) says so; Settings → Keys only when the tool's own words name a missing key. Locked by ad-skills.test.ts.
- Trap (REPORTS-C): a tool that sends the director's words OUTSIDE the app (reportBug) is ask-first even though it is free:
  `classification: 'costly'` + `NO_SPEND_ASK_FIRST`, so a "send it" go word or a budget can never answer yes for him.
  Never give it `reads`/reversible. `NO_SPEND_ASK_FIRST` is still skipped in approval mode Off (the director's own pick).

## AD-CRASH-1 (2026-11-08) — code crashes become plain words
- `ad-crash-words.ts` — `isCodeCrash` (JS engine crash wording; a ReferenceError must be the whole message),
  `crashLine` (the ONE plain line), `reportCrash` (one bug report per tab per tool+error through the app's own
  `sendBugReport`, only when Settings → Send error reports is on; tool key, label, scrubbed error, argument NAMES only).
- `ad-executor.ts` `executeADTool` is the single place it runs; the result is typed `errorKind: 'app-crash'`
  (observability counts it as App crash). `ad-continuity.ts`: bibleStatus fetch failures + 413 in plain words,
  max 8 pictures shrunk under the cap in `src/lib/continuity-check-limits.ts` (the route uses the same number).

## runGpuTool (2026-11-11)
- `ad-muybridge-tools.ts runGpuTool` — the LTX GPU tools (tiled-4k, alpha-gen, clean-plate, day-to-night…) via the SAME
  runner as the clip menu (`getGpuToolRunner`). costly (asks first), $0 in `ad-budget.ts` ("your GPU time"),
  MEDIA_CHECKED (result `{clipId, take, fileSeconds, makes, readBack, masterKey}` read back by the landing check:
  the saved timeline file vs the promised W×H (`expectSize`), the master's alpha plane via `readBytes`). Grayed tools refused
  with reason. `ask` says the real W×H + length before the click (`gpuToolMakes` on the clip reader's width/height).
- `listGpuTools` (LTX-6, look-only, muybridge) = `clip-tools gpuToolRows` (the ONE table); listModels' video shelf says
  `gpuToolsCount`, the short list + listVideoEngines say `gpuToolsLine`. `checkClipTakes` (LTX-8, look-only) reads every
  take from the vault by its SAVED key (`ltx-persist durableTakeKeys`, via the clip key reader's `takes`).
- Skill pages per GPU tool family (`ad-skills.ts`, shared — not in the 1600-char index): gpu-finishing, gpu-change,
  gpu-repair, gpu-motion, gpu-sound; each names its tools as "runGpuTool tool=<id>" (the lock checks every id has one).
  Source text: ~/StoryTown/internal/ad-skills/gpu-*/SKILL.md (copied verbatim).
- `take` param (LTX-11): the take the director named runs (never "whatever is showing"); a result whose `sourceTake` ≠ the
  named take is a wrong-target failure. The reply says "done from take N".
- LTX-11 follow-up (2026-11-13): `precheck` resolves `take` (the director's number) ONCE to `args.takeId` (the take's saved
  vault key, via the clip key reader's `takes`) before the ask card; `run` passes `takeId` (never the number) and checks
  `res.sourceTakeId`. A deleted take never shifts the target. Lock `gpu-holes-lock.test.ts`.
- LTX-15: `STYLE_LORA_PARAMS` (styleLora, styleLoraStrength) on setShotSettings + makeSegment (+ generateVideo → makeShotAtEnd
  → placeAndMake); `applyStyleLoraArgs` → `lib/style-lora setShotStyleLora` (the card slot's own function) BEFORE the make;
  off LTX-on-your-GPU = refused, the placed shot stays NOT made, nothing spent.
- LTX-14: connectNodes returns `edgeId`; its change check reads THAT cable from the live canvas (`getCanvasEdgeReader(s, t, id)`)
  and waits ≤1 s (disconnect too). makeSegment's receipt adds `sentRefsLine` = the pictures the runner REALLY sent
  (`res.refs`) + any wired Bible card that did not go.
- LTX-12: `ad-world` drops a card's own view cache (`extractedFrames`, `withoutViewCache`) from the canvas look.
- Trap: the compact video shelf sits at its 4,500-char fold — add a pointer line there, never a list (reasons go to listGpuTools).

## AD HOLES group A (2026-11-13) — the AD said what the app did not show (lock `ad-holes-a-lock.test.ts`)
- H-RT-1 `openProject` checks the open project against the one ASKED for (`pick.entry.folderName`) and does NOT call
  `followJobProject` (createProject still carries on purpose): the job stays in the old project's chat.
- H-RT-2 / H-RUN-17 `ad-bible-tools bibleCardList(cards)` = every card's picture + shown/hidden by the page's own rule
  (BibleStudio `isHiddenByTier`; a background group has no tier → always shown). Used by `bibleStatus` (both branches)
  and `showCastTiers` (names who is still on the page).
- H-RT-3 `ad-coverage-tools resizeStaleError` refuses a dead script line id (asked, or the line's kept edge) BEFORE the
  drag, listing the scene's live action/dialogue ids; `resizeCoverageLine` takes `edge` ("start" = the start tick).
- H-RT-7 `readTimeline` puts EVERY clip in the message (`clipLines`: id · track · start–end (len) · name · take).
- H-RT-8 `unlinkShot` waits (`settle`, ≤1 s) until the shot (by id) stops showing the cut card as its first picture.
- H-RT-12 `ad-media mediaKeyOfId` falls back to a NAME (`mediaByName`: every clip on every track, canvas card labels,
  Bin labels; one hit only); lipsync's not-found line lists every sound clip on every track.
- Trap: the canvas picture reader (`readCanvasShotPictures`) reads a ref that catches up on React's NEXT render — read
  it right after a canvas write and it shows the OLD wires. Settle first.
- Trap: a stale id in an error message gets resent by the model — always list the CURRENT ids in the refusal.
## AD HOLES B (owner plan 2026-11-13) — nothing changes that nobody asked for; cards say their engine
- `ad-world.ts` — CHANGE CHECK gaps closed: `WATCHED_ADDS` also watches `project.shotRows[` (a new row nobody named is said);
  `withSubjectsSplit` turns a setup whose `subjectIds` changed into its own `…setups[id].subjectIds` change ("who-is-on of camera"),
  so a scope that allows camera spots never hides a who-is-on change. `unasked()` runs it first.
- `ad-change-check.ts` — `WIDE_SCOPE.reblockFromScript` = people's spots + camera spots only (regex), no longer 'scene'; 'scene' tools
  (coverScene, rebuildShotList…) may also add/change shot rows.
- `ad-read-backs-plan.ts` — `reblockFromScript` read-back = every scripted person's SAVED mark in place words (that IS the reply; the tool
  message says "TELL THE DIRECTOR NOW"), flaw on any who-is-on / margin line / shot row change; `stopCameraMove` FAILS on a dropped link
  (`holdsStill` = a hold is still).
- `ad-make-box-tools.ts` — fillMakeBox result carries `data.before` (shotHolds); its CONFIRMS fails on `unaskedInBox`.
- `ad-continuity.ts` (H-RT-16) — `checkBibleContinuity` / `checkShotContinuity` / `checkPictureAgainstCard` take `{ auto: true }` from callers
  that run on their own; off (`autoContinuityOn()` = ad-settings-store `autoContinuity`, default false) → no call. `askContinuityEye` sends
  `pickedProvider` (the Settings brain), asked first by `/api/continuity-check`.
- `ad-executor.ts` `withEngine(ask, verdict)` (H-RT-10/11) — on the FINAL ask of every costly card (cap, no clear price, big job, redo = forced
  card); `askFor`'s fallback never says "your AI engine" (NO_SPEND tools: "No AI engine runs and nothing is spent").
- `ad-budget.ts` — `TEXT_TASKS` (runFilmCheck, ingestDocument, generateConcepts → route task) + `textWriter(task)` = the card's "model · provider"
  (picked brain as the run sends it, else `getModelPlan`); text quotes are `noSize`; `shapeOf({w,h})` = changeClip's size lookup shape (H-RT-13:
  the SOURCE clip's shape, never the film's).
- Locks: `__tests__/ad-holes-b-lock.test.ts`, `ad-no-unasked-paid-calls.test.ts`, `ad-ask-card-engine.test.ts`.
- Trap: a scope (WIDE_SCOPE) that allows a whole key also allows everything in its JSON — split the part the director must hear about
  (who-is-on) into its own key, as `withSubjectsSplit` does.
- Trap: a new automatic AI call must pass `{ auto: true }` / sit behind a Settings switch — the guard scans `src`.
## AD HOLES group D (owner plan 2026-11-13, round 3) — lock `__tests__/ad-holes-d-lock.test.ts`
- H-RT-16 `ad-look-step.ts` keeps only `LOOK_MARK` + `dropClosingQuestion`: the word triggers (director's "match"/"continuity",
  the AD's verdict) and `runLook` in `ad-loop` are gone. A paid look = the AD's `bibleStatus lookAtAll` call or `{ auto: true }` with
  the Settings switch On. "One look per director message" (LOOK_MARK) still holds.
- H-RT-17 `ad-send-order.ts` `endOnUser(messages)` (the route appends a studio line when the chat ends on the AD — never a prefill)
  and `projectLeftLine(jobProjectId, open)`; `ad-loop` `io.projectLeft` ends a job whose project was switched away with that ONE
  line, before any model call. `askModel` sends `jobTurns()` (the job's own chat), never the newly opened project's.
- H-RT-20 `unlinkShot` picture: cut FIRST (door returns `edgeIds`), then `unlinkPictureOfShot` (writes `firstKey/pictureId: undefined`
  + `jobPicked`), then `settle`: THAT cable gone from the live edges (`getCanvasEdgeReader`), the shot's job/modelPick/duration/start
  equal before (re-applied if a wire pass re-derived them).
- H-RT-9 r2 `sendShotsToTimeline` names a storyboard card via `storyboardCardToSend` (the send's own lookup; `shotrow-<row>` too).
- H-RT-21 `readMakeBox` reads `keptMode` when closed (`open:false`, fields kept); `makeBoxLines` says "closed … KEEPS everything below".
- Trap: `useSegments.update` MERGES — a key deleted from the patch is KEPT. Clear a field by writing it as `undefined`.
- Trap: never start a paid call from text matching (the AD's own words fed the old look step — it paid for itself).
- Trap (H-RT-26): a free tool with ONE paid option (bibleStatus lookAtAll) is marked `paidWhen(args)` — `asCalled` (ad-executor) turns that call into a `costly` one, so the money gate / ask card / budget apply. A paid branch inside a `reversible` tool without `paidWhen` runs with no ask card.
- Trap (H-RT-9 r3): readCanvas names a storyboard card by `data.shotCode` + `shotLabel` + card id (ad-canvas-read `nameOf`); `label`/`slateName` alone read as plain "Picture".
- Trap (H-RT-25): the unlinkShot read-back fails on ANY gold `canvas.edges[edge-seq-*]` change — the play order is derived; an unlink must never move it.
## AD HOLES group F (owner plan 2026-11-13, last blocking holes) — lock `__tests__/ad-holes-f-lock.test.ts`
- H-RT-27 `ad-coverage-tools chainCameraMoves` = THE named-pair door: link (from → to) or `unlink` (to; from optional, must
  match) through `dance-actions unchainShotCameraMove` — the camera card's "Starts: —" / diagram Unlink body. linkShotToNextShot
  = "the next shot" only. `ad-read-back-kit unlinkAsked` reads the flag for tool AND read-back (any non-"no" value = unlink).
  Both tools return `lineId` / `nextId` / `freedId` = the shot whose link is asked. `ad-change-check NAMED_ONLY` →
  `ad-world unasked(…, namedOnly)`: a cameraMoves change is asked only when its OWN shot is named. `ad-read-backs-plan
  unlinkVerdict` = every unlink read-back: still linked / a link MADE = fail; says "back to what it was before the link: it …".
- H-RT-28 `disconnectNodes` returns `segmentId` for a cable into `segment-<id>`; `ad-change-check shotKindDrift(ctx, id)` fails
  disconnectNodes / unlinkShot on a kind / engine / length / place change (the pin itself lives in the canvas cut path).
- H-RT-29 `bibleStatus lookAtAll` text: runs on the cards that HAVE pictures; no "complete set" rule.
- Trap (H-RT-27): a change that merely POINTS at a named id (1A's `chainFrom` = the named 1B) counted as asked — that hid the
  unasked 1A re-link. Link tools are `NAMED_ONLY`; name the asked shot with an `…Id` key in the result data.
- Trap: a result data key not ending in `Id`/`id` (`from`, `to`, `next`) names NOTHING for the change check.
- `setShotInput` (ad-muybridge-tools `setShotInputTool`, 2026-11-14) — ONE action with the Properties input slots (`muybridge-handle.setShotInput`); read-back `ad-read-backs-muybridge.setShotInput` re-reads the shot's field + `shotModeNow` by id. `shotKindDrift` no longer counts a KIND change (owner GO 2026-11-14: removing an input goes back); engine drift ignores a Best-available pin.
- (CLAIM PROOF) ad-claim-proof imports ad-change-check, which reads ad-honesty's LOOK_ONLY_TOOLS on load — ad-honesty must never import ad-claim-proof at runtime (type-only), or the cycle crashes on load.
- (PROOF READS) a card count after ANY card read passes the claim check (COUNT_READS), even with a wrong number — only the exact repeated claim after the app's proof read is caught. A test that wants the guess/send-back path must use non-question director words, or appStateReads answers first.
- (PROOF LINES) `earlierReadsUnchanged` sees only change STEPS — a hand edit by the director leaves no receipt, so an unasked carried-over count can pass after one. The asked thing always needs a read this turn.
- (brain-gaps) An offer / how-to rule in ad-claim-proof keys on the DIRECTOR's asked nouns (`asked`): an offer about something not asked is a suggestion, never forced; a how-to skip never covers a noun the director asked about.
- (PICTURE CLAIMS) A "needs a picture" sentence about SHOTS is never a Bible claim (G-40: a true "Six shots … 1C, 1D" from readStoryboard was replaced by the Bible list). Shots → readStoryboard; cards → bibleStatus; a sentence naming neither is not checked.
- (bible-page) `bibleCardOf(args)` reads only card / cardId / character / entry — a tool whose param is `location` (setLocationDetails) must pass `{ card: args.location }`, or every place is "not found" (and `destroys` silently returns null).
- (write-page) Beats and treatment live in the story store (localStorage), NOT the project: the AD undo step (ad-step-undo, project fields only) never takes them back. A beat / section tool must say "not on Ctrl+Z" and a delete must ask — never promise Ctrl+Z there. A page word in backticks must be a real tool key (`replace` / `new` broke ad-skills: use **bold**).
- (write-page) Never import `@/stores/story-store` statically from a module ad-change-check / ad-lookup load (read-backs, lookup): it subscribes to the project store on load and breaks every test that mocks project-store without `subscribe` — import it inside the function (like ad-change-check storyBeats).
- (muybridge-page) A test file's header comment must never contain `muybridge-*/` — `*/` closes the block comment and the file fails to parse (write `muybridge-<page>/`).
- (muybridge-playhead) A placement tool must name the real playhead time — the AD promised 10 s while the playhead sat at 0 (the ask card said only "at the playhead"). Read it live in `destroys` (may be async) and say what it covers by plain name.
- (muybridge-page) A canvas door that answers the AD must RESOLVE or THROW (addNodeToTimeline used to `return` silently when the card had no media — the AD would have said done). The menu keeps its toasts in a thin `…FromMenu` wrapper.
- merge-over (2026-11-27): addToolCard `matteCardId` + `background` = the Matte card's "Merge over…" (`mergeOverFromMatte`); sendToolCardToTimeline: Matte = the layer above again (cutout-as-take's take reverted), a Merge-over card's send LOOKS at the composite (`lookAtClipMiddle` → lookAtProgram). exportTimeline package result carries `notes` ("preview quality", missing layers) — say them.
- Marey (2026-11-29): setShotSettings' Avoid / Seed now also take Marey (`takesNegativeAndSeed`); ad-skills 'Clip from words' row names it for licensed-footage work. Lock `marey-lock.test.ts`. **OFF 2026-11-29 (owner): fal sunsets Marey Nov 30, 2026; Moonvalley API = waitlist. Unregistered; file moved to `studio-bridge/off-models/fal-marey.ts`; menu/route checks skipped, 'Marey is OFF' check added.**

## Change it cards (2026-12-09)
- `ad-change-card.ts` — `setChangeCard` fills the card's own fields (engine / prompt / size / quality / picture / expand), only
  from the card's own lists, then reads the card back (`changeCardShownWords`). `setToolCard` delegates change cards here;
  for other tool cards `expand: open|close` writes `expanded` and reads it back.
- AD-CHANGE-IT (2026-12-09, lock `change-it-page-lock.test.ts`): `addToolCard` kind `change` + `row` (a menu row or a card
  name, `changeRowFor`) → StoryTownMenuItems `addChangeCardToClip` (THE menu adder); `makeToolCard` on a Change it card:
  precheck `changeCardBlock` (no model / required picture / bare guide frame → refused before the Go-ahead card), ask
  `changeCardAskWords`, priced in ad-budget by run-modifier `changeCardCell`, run `runChangeCard` (picture-tool door `run` =
  the card's own Make it; read back: the card's new result + the shot's new take id — none = no claim) or runGpuTool for a
  `comfyui|` engine; setToolCard `grabFrameAt` → muybridge-handle `getGuideFrameGrab` (the strip's "+ Add", registered by
  the strip — NOT registered yet: refused loudly, never a second grabber). Skill pages `change-it` / `change-it-models`
  (shared, WORD_SKILLS `CHANGE_IT_WORDS`): SKILL.md prose + `ad-change-it-page.ts` generated half (`changeItCards`,
  `changeItModels`, via ad-skills `GENERATED`). `runItLine(cardId)` = every card-adding reply's next step.
  Failure b: ad-loop `madeCardOf` puts `madeCards` on the step turn → directorTalk `madeHere` → groundTarget `'made-here'`.
- Trap (failure a, 2026-12-08): a tool reply that says "ask the director before running it" makes the AD ask in PROSE —
  no Go-ahead card. A paid next step says "call makeToolCard — the app shows the Go-ahead card" (`runItLine`).
- Trap (failure b): the grounding check only trusted names in the last 2 turns; a card the AD's own tool made is known by
  id (`madeCards` on the step), never by its name.
- Trap: `happeningNowLines` must show the Bell entry's `detail` — the engine's reason lived there and the AD said "failed" with no why.
- TRAP (take-shape-fit-2, 2026-12-10): "⚠ Not asked for" on a card's own mount upkeep — `ad-world` `isCardEngineSeed` (an EMPTY engine filled: Change it `toolParams.preferredProvider`, Matte `engine`) is never counted; a make names `shotCardId` / `takeClipId` / `resultCardIds` (runChangeCard — take-no-switch: never `clipId`, which the landing check reads as "the timeline clip shows this"; runChangeCard fails if the shot SWITCHED to the new take), placing names `segmentId` / `shotCardId` (addChangeCard). The dev line `[ad-executor] <tool> NOT ASKED FOR (dev): <key> <field paths>` (console.warn → the dev log) names each remaining one.
- card-source-take-2 (2026-12-10, lock `card-source-take-2-lock.test.ts`): setToolCard `take` on a Change it card = the card's Source pick (`wireCardTake`, read back by id); `changeCardSourceLine` puts "Source: Shot 1A · Take N · W × H" in the read-back + Go-ahead. setClipVersion names `shotCardId` + `takeClipId` (never `clipId`) — the director's own switch is not "⚠ Not asked for".
- change-it-polish-3 (2026-12-11, lock `change-it-polish-3-lock.test.ts`): `changeToolOf` returns the card with its SHOWN name as `label` (`changeCardName`: "Day to Night", never "Relight"); `changeCardAskWords` + addToolCard kind change name the take the card SENDS; `batchChangeNotes` (makeToolCard `cardIds` precheck → `batchNotes`) = held-back cards of the same shot with why + "send DIFFERENT takes", on the ask and the reply; ad-budget prices a short take on its SENT scaled copy (`sourceSendUp`, `changeSentUpWords`).
