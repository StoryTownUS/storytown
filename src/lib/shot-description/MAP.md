# Shot Description Module

## Files
- `facts.ts` — Gathers ShotFacts from Coverage blocking + screenplay action lines; builds person facts list.
- `facts.ts` `actionsByName(lines, people, before)` (AD-FIX H3, KR4-3) — each person's sentences; a He/She/His/Her sentence goes to its SUBJECT (the one non-group person present on its tech line → the nearest named non-group person in the previous lines → the only non-group person), never to a group or a name it only has as object. Both fact paths in write.ts use it.
- `check.ts` — Validates description text against facts; reports missing names/actions/facing/lens.
- `write.ts` — Main action: writeShotDescription() calls writer, checks result, saves or fails loud. `composeForPicture(shotId)` = THE picture gate (Step 4) the Generate hook AND the AD's makeShotPicture call: package stop → plain message (+ fix, `openStopFix`); missing / stale → the Composer runs now; the director's own stale paragraph → a stop (never overwritten). `pictureGateStop(shotId)` (AD-FIX F1) = the same stops with NO Composer call and nothing saved (asked before the pay card), else `text` = today's fresh paragraph or null.
- write.ts (shot plan Step 2): names said = `readShot.picture` (lib/shot-read.ts). Someone in the lens who was taken off the shot is not named.

- write.ts (AD-FIX H3, KR-11): `pictureGateStop(shotId, { anyway })` ALSO drafts + checks the Composer's paragraph before the pay card (`draftShotDescription`, NOT saved), cached by facts hash in `drafts`; failure → plain stop ("it doesn't say what X does … fix the shot's words, or say go ahead anyway"); `anyway` → ok text null (the run retries). `writeShotDescription` uses that cached checked draft (no second writer call).

## Key functions
- `buildShotFacts(input)` → ShotFacts (facts.ts:85) — from PlacementParts + action lines.
- `checkShotDescription(text, facts)` → CheckResult (check.ts:63) — pure validation.
- `writeShotDescription(shotId)` → WriteResult (write.ts:79) — the AD tool + card button call.
- `currentShotFacts(shotId)` → ShotFacts|null (write.ts:16) — gathers facts for a shot.
- `shotDescriptionState(shotId)` → 'blocked' (package stop, reason + fix) / 'missing' / 'stale' / 'fresh'. There is no 'none' any more.

## Connections
1. write.ts imports buildShotFacts from facts.ts, checkShotDescription from check.ts.
2. currentShotFacts() builds the shot PACKAGE first (`lib/shot-package.ts`; a stop → null + reason). With blocking → buildShotFacts() (moment = the package's words, `facts.package` = `packageSheet`); without blocking (or the camera sees nobody) → the package's people UNPLACED (no side / facing; an insert = nobody).
3. writeShotDescription() → askWriter() → checkShotDescription() → retry or save.

## Traps
- Step 9 trap: no place in Blocking (`castNotPlaced`) is never a stop: named without a side, warned on the pay card. `facts.room` = room things in thirds; `writtenFrom` still accepts the director's OWN paragraph from before it.
- **A "He…" sentence is not the action of everyone it names (KR4-3).** `actionsOf` (name match) gave "He … looks at his orchestra." to ORCHESTRA → a false miss, two failed Composer runs. Use `actionsByName`; groups (`isBackgroundGroup`) are never a "he".
- **The card's own action, its size and the scene's time are facts (H-RUN-31).** The Composer wrote 1D from the scene's old words, "wide", in sunlight at NIGHT: `currentShotFacts` now passes `row.action` (`shotAction`), the card size (`row.shotFraming` → `sizeLabel`) and `scene.timeOfDay`; at night daylight light words are dropped. Because they are in the facts, an edited action makes the paragraph stale.
- With blocking, people come from the Coverage camera; the package's present cast (shotCastNames) catches anyone unplaced (castNotPlaced → a warning on the pay card, never a stop).
- Step 4: never let a shot with no blocking fall back to the old compiler prompt ('none' was that door, a tester S18). And the card's Generate must not pass its name box as `overridePrompt` (that skipped the gate).
- A photo-only person is dropped from `notInFrame` (they may be named as the photo's subject).
- Array order means nothing; identity is always by id.
- Never save unchecked paragraph; never fail quietly.
- Distance in words only (never "6.26 metres"); lens in mm stays.
- shotCast returns ShotCast object with inFrame: string[] (character IDs), not an array of objects.
- castNotPlaced computed by comparing shot cast IDs against placed person IDs; name reported, not ID.
- Two cast with same name but different ids — only the unplaced id is reported in castNotPlaced.
- shotCast must get the project or the cast falls back to script names (false 'no place in Coverage').
- **The Composer sends `brain: getSelectedBrain()` (H-RT-22).** Without it the route's tier auto-pick ran (a dead OpenAI key 429) while the director's brain was Claude via fal. Lock: `__tests__/ad-holes-d-lock.test.ts`.
