# src/lib/technical-script — THE TECHNICAL SCRIPT (Step 2, owner 2026-11-16)

ONE AI read on import → (a) Story Bible entries WITH descriptions, (b) numbered lines, ONE IDEA PER LINE, the writer's
words, tied to screenplay line ids, (c) per line who is present / mentioned / memory / photo / voice. Shots from lines.

## Files
- `tech-script.ts` — PURE. `TECH_SCRIPT_SYSTEM` (the prompt, 2 worked examples), `buildTechScriptRequest(lines, entities,
  problems?)` (lines labelled L1…), `readTechAnswer` (JSON → shape), `toLineIds` (L-labels → real ids),
  `repairTechScript` (Step 2b: fixes what is SAFE in the writer's words — wrap → wider sources, near-miss → the writer's
  whole sentence, dropped sentences put back in place, ONLY-description line removed, wrong heading id; > 30% rewritten
  = untouched; ends with `settleTechAnswer`: page marks out, title → divider, 'voice' per line, no title/narration
  names as people), `checkTechScript` (THE LOCK: writer's exact words inside the source lines, nothing dropped, no line ONLY a
  description, real ids, dividers only on EPISODE/ACT lines, dialogue has a speaker; shares `coverage()` with the
  repair), `scriptBatches` (one batch ≤ `LONG_SCRIPT_CHARS` 40k, else whole scenes), `mergeAnswers`.
- `server.ts` — SERVER. `techModelPick` (the task's tier (TASK_TIERS) on the FIRST reachable direct maker in
  PROVIDER_PRIORITY — the AD's Auto order, never price (no-price-pick 2026-11-27); the AD brain's maker first when its
  key is there, its model only if itself flagship; fal only when it is the one cloud key), `readWithLock` (ask → repair → check → ONE retry only if problems remain → repair → check →
  `TechReadRefused`; returns `repairs`), `techLLMRequest`, `withGuestTag`.
- `tech-lines.ts` — PURE (Step 3). `linesOfShot` (techLineIds, else [techLineId]) / `coverFields` (writes both),
  AD-FIX F4 (KR-14): `techCount` / `techCountWords` = THE count ("45 technical lines + 2 titles"; dividers named apart) — run.ts Bell line, apply report (`techLines` + `titles`), readTechScript, readScriptAgain read-back.
  `techNumbers`, `techRange` / `wholeRun` (whole lines, no dividers), `techMargin`, `shotAtTechLine`, `scriptOrder`,
  `castOfLines` / `wordsOfLines` / `sourcesOfLines`, `presenceStrip`, `splitAtSentence`, `sourceHash` /
  `changedTechLines` (screenplay changed after the read; re-numbered ids = unchanged when the words are still there),
  script-read-locks lock 1: `wordsOf` / `scriptWordsHash` / `sceneHashes` hash the WORDS (trim, whitespace collapsed,
  blank lines out, ids ignored; type only as heading / transition / cue / words); `legacy…Hash` + `sameWords` = old
  saved hashes still match. Lock 2: `scenesToRead` by scene id, `readPlan` (old project = per-scene tech-line hashes). `keepIds` (re-read: words, then place in the changed area;
  vanished → nearest kept line), `saysItsLines` / `sameCast`.
- `apply.ts` — store. `applyTechScript(projectId, answer, lines, sent?)` (`sent` = a ONE-scene re-read's lines): Bible find-or-create (ONE NAME RULE), descriptions
  fill ONLY EMPTY fields (character: looks+other → profile (source 'script'), wardrobe, innerLife → psychologicalProfile,
  age; place/prop → description), `Scene.techLines` (ids by `keepIds`, each with `sourceHash`; a divider before the
  heading survives a one-scene re-read), then `rebuildShotsFromTechLines` (PURE; lock 5: shots already in the scene keep their order and stored letter, a new
  shot sits after the shot of the line above its own; Step 3: a shot on lines keeps them —
  a vanished line's USER-WORK shots move to the nearest kept line, `needs_review`; a machine shot whose lines are all gone
  is removed (read-gone-shot-dup); `reattachRow`; `shotFieldsOfLines`) written once
  with `restoreProjectFields`, read back (every line ≥ 1 shot). Step 3b: marks read cards `fromScriptRead`, keeps
  `Scene.techNames`; `restoreReadCards()` = missing tech-line ids → cards back by name (Bell line).
  Lock 4: `previewTechScript` (PURE: per scene new / changed / gone shots, new cards, fills, `items` = one plain line per
  shot / card in the script's words) → `readQuestion` = THE question text (pop-up, Bell, AD chat; ≤ 6 lines + "and N more"),
  `READ_QUESTION_TITLE`, `READ_NOT_NOW`, `lostShotQuestion` (per-box). read-question-and-place: a NEW shot is slotted after
  the shot of the nearest line above its own (letters first, as if appended).
- `run.ts` — client. `readTechnicalScript()` = THE action (Bell "Reading the script…" → success line "… · the check
  G3 KR3-11: `applyTechScript` runs inside ad-recorder `asSystemWork('script read', …)` — the AD record logs the fill as `system-edit`, never a director-edit.
  repaired N lines · read by <MODEL_LABELS name>" + AD chat line (repairs in the console + outcome.repairs), or a
  red Bell line + "Try again" toast; a newer read supersedes an older one). `startTechScriptRead()` = the import doors
  (background). leo-script-read: `readIfScriptChanged()` = the typed / pasted / AD-written door (hooks/use-auto-script-read
  `readScriptNow`: save / leaving Write / AD job end — never a typing pause, never a page open) — only with a scene heading AND an action / dialogue line (`hasSeenWords`; L-2: a heading alone = nothing a camera sees → skipped silently) and words ≠ `Project.scriptReadHash` (`scriptWordsHash`, types
  count); a failed auto read is not retried until the words change; a typed script's missing scenes are materialized first.
  script-read-on-need (2026-11-27): only CHANGED scenes are sent (`sceneHashes` vs `Project.scriptReadScenes`, `scenesToRead`
  in tech-lines; one `{ sceneId, auto }` read per scene, in order); first read / scene list differs = whole read. `auto` →
  body `auto: true` → server `techTaskOf` = 'technical-script-auto' (standard tier); director reads stay 'technical-script'.
  `readTechnicalScript({ sceneId })` (Step 3) = ONE scene's lines only ("Re-read this scene", AD
  rereadScene). `postTechScript` → `/api/technical-script`. `techReadInFlight()` / `_setTechPostForTests` for tests.
  ai-out-of-credits (2026-11-27): a failure throws `TechPostError` = the server's `said`/`error` (`techFailureWords`, never a
  status number) + `offers`; `fail()` hands them to `lib/llm/brain-offer` ([Use <brain>] + retry, [Settings]); a Brain: Auto
  switch (`switched`) is a Bell warning "… for this script read." before the success line.

shot-box-tie (owner 2026-11-30): `Scene.readLines` = the scene's screenplay lines at the last read ([id, `lineHash`]).
  tech-lines `writerLineMap` (paste = same words on a new id → `remap`; `changed`), `partialRead` (keep / dirty / send),
  `writerIds`, `movedOf`. run.ts: an AUTO scene read with `readLines` sends only `partialRead.send` + `context` (the scene;
  route → `readWithLock(…, context)` → `buildTechScriptRequest(…, scene)` numbers only the sent lines); nothing new to read
  (a delete / paste) = no call; `onlyTheSentLines` drops a Bible entry no sent line says. apply.ts: `techPlan` (pure, the
  question AND the write) → `mergePartial` (fresh line takes the id of an old one on the same screenplay line);
  `rebuildShotsFromTechLines(…, remove)` Part 2 (box by writer lines when `remap` is known; `lost` = user-work boxes whose
  lines are gone → the per-box question "remove the shot, or keep it?"; flags `reviewNote` CANT_FIND_WORDS / WORDS_CHANGED,
  shown by Coverage). `previewTechScript` counts BOXES from the same rebuild. Lock: `__tests__/shot-box-tie.test.tsx`.

## How it connects
`importScreenplayFile` (every import door) → `startTechScriptRead` → POST per batch → `src/app/api/technical-script/route.ts`
(resolveLLMKeyBag + `routeWithCreditSwitch` (studio-bridge/credit-switch) + recordTextUsage per try, task 'technical-script' = flagship;
failure = `bridgeTextFailure`, 402 with offers / 429 busy / 500, 422 = TechReadRefused) → `applyTechScript`.
AD: `readScriptAgain` (ad-script-tools) awaits the same `readTechnicalScript`; read-back in ad-change-check.
`materialize-scenes` skips any scene that has `techLines` (the rules never rebuild a read scene).
Locks: `__tests__/script-coherence/` technical-script, tech-repair, klotho-import (KLOTHO-B), shelf R7–R16.

Lock 4 (script-read-locks 2026-11-30): `run` with `auto` fetches every changed scene (`{ sceneIds }`), then asks ONCE
  (`askConfirm` Go ahead / Not now; `_setReadAskForTests`) before anything lands; Not now = nothing written. Lock 6:
  the whole read sends `withoutTitlePage(lines)`.

## Traps
- script-read-locks (owner 2026-11-30, live Maya Test): never hash raw text or line ids for "changed" (a space read the
  whole script); never fall to 'all' for a project already read; never read on a page open; an AUTOMATIC read never
  lands shots / Bible fills without the director's Go ahead; never sort existing shots by script order (names move);
  never send title-page lines. Lock = `__tests__/script-read-locks.test.tsx`.
- Never pick a maker by price ("priciest = strongest" sent the read to an OpenAI key with no credits). Order = PROVIDER_PRIORITY; lock `no-price-pick-lock.test.ts`.
- Never answer an AI failure with 502 or show "answered <status>": Cloudflare swaps a 502 body (the reason is lost).
- KR-14: never count `techLines.length` as "technical lines" — it holds dividers/titles too; use `techCount`.
- The model answers in L-labels and NAMES; ids happen in `toLineIds` (server) and `apply.ts` (names → entry ids).
- Shot cast = 'present' only; the dialogue speaker joins unless their presence is 'voice'. ONE reader: `shotCast`
  (shot-bible-context) — card chips, faces sent and `buildShotPackage` all go through it (Step 4b: it used to pick
  people by NAMES in the words, so a photo-only Josh showed as cast).
- A read character gets the `auto-<key>` id; every card the read makes / names is `fromScriptRead` → never pruned (3b).
- `nameOfIn(bible, scene.techNames)` never says "someone"; `restoreReadCards` runs on the Bible merge + Coverage open.
- A rules shot with the user's work that spans many lines is re-pointed to its best-scoring line (first on a tie).
- The repair never writes a word that is not a slice of a screenplay line; a sentence partly covered by a model line
  that cut mid-sentence comes back WHOLE (some words then sit in two lines).
- Inline "JOSH, 40s," inside an action sentence is NOT a description-in-line problem (owner); only a line that is
  ALL description words is.
- leo-script-read (2026-11-23): Writer's Room edits DO get read. script-read-on-need (2026-11-27): NEVER on a typing pause —
  only save / leaving Write / AD job end (a result page no more — lock 3), and only the changed scenes. Don't add a timer back.
- `techModelPick(keys, brain, task)`: pass the task in; don't fork its maker sort for the auto tier.
  Coverage still shows "The script changed here since it was read" (hash per tech line) between reads.
- `applyTechScript` checks every answer scene lands BEFORE the Bible fill — a "failed" read writes nothing (it used to fill
  cards, then throw). A screenplay with no scene heading can't be read (no auto read for it).
- Step 3: never write `techLineId` alone on a new shot — `coverFields(ids)` writes `techLineIds` + `techLineId` together;
  readers use `linesOfShot` (a shot may cover a run, and an insert shares its line with another shot).
- KLOTHO-B: a name only MENTIONED in normal dialogue keeps its card (Step 3b "BILL"); only titles + narration are
  words-not-people. An on-screen title = a `divider`. Pre-KLOTHO-B imports keep their fake cue: re-import to fix.
- L-2: the director's read on a heading-only script fails BEFORE any paid call: "the screenplay has only scene headings so far …".
- read-gone-shot-dup (2026-11-30): never send a MACHINE shot through keepIds' `moved` — it landed on the line before as a
  duplicate while the question said "1 gone". Only the user's work moves; lock `__tests__/read-gone-shot-dup.test.tsx`.
- shot-box-tie (2026-11-30): never decide a box's life by `techLineIds` alone — the AI re-mints them on every cut. A box
  lives by its screenplay lines (`sourceLineIds`, `remap` for a paste). Never send untouched lines as lines to cut (only as
  `context`); a scene with no `readLines` (read before 2026-12-01) is read whole ONCE, said in the Bell.
- read-question-and-place (owner 2026-12-01, live: "Sal hums." after 1C landed as 1Q after 1P): never append a new shot
  at the end of the scene, never re-sort the shots already there (only the new one is slotted in), never reuse a letter
  of a shot leaving in the same read; never word the question in counts ("1 gone — add them?") — shot names + the
  script's words, from `readQuestion` only. Lock = `__tests__/read-question-and-place.test.tsx`.
- `run.ts` applies a read inside `watchAgreement` (shot plan Step 3): what it does to who shots see / name is said.
- Step 5: `staging.ts` checks the read's staging (`stagingProblem`, used by `settleTechAnswer` AND `checkTechScript`). Any code that changes a line's
  words must pass its staging through `fitStaging`; read it with `tech-lines.stagingOn` (only people in the room on that line).
- A hand change of presence writes `presenceByHand` too, or the next read undoes it (`staging.keepHand`, run by `techPlan` on every path).
- `staging.ts` and `tech-script.ts` import each other: only functions may cross (a `const` used at load time would be empty).
