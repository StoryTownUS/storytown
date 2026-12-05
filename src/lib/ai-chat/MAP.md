# `src/lib/ai-chat` — shared AI-chat plumbing (surfaces, actions, commits, prompts)

Pure/logic half of the app's AI chats. Each CHAT is a *surface* (`types.ts` `AIChatSurface`);
each surface's actions + commit handler + prompt live in the matching subfolder. The UI half
lives in the owning component (e.g. `lab/LabChat.tsx`, `StoryChat.tsx`).

## `surface` → files
- `develop` → `handlers/develop-commit.ts`, `prompts/develop-producer.ts`, `StoryChat.tsx`
- `lab`     → `actions/lab-actions.ts`, `handlers/lab-commit.ts`, `prompts/lab-agent.ts`, `lab/LabChat.tsx`
- `shot` / `vpb` → **DELETED 2026-10-24 (t_7d9c78b4).** `vpb/ShotChatPanel.tsx`, `vpb/FloatingChatBar.tsx`
  and their actions/commit/prompt files are gone; the canvas has ONE chat (the 1st AD overlay) and it
  opens from its own button. Do NOT rebuild a `shot`/`vpb` surface.
- `moodboard`, `bible` → no component yet (stubs for Phase D/E).

## Files
- `types.ts` — `AIChatSurface` union (`develop|shot|vpb|moodboard|lab|bible`) + shared message types. The
  surface→component table in its header comment is the authority; update it when a surface is added/removed.
- `parse-action-blocks.ts` — `parseActionBlocks(text, blockType)` pulls fenced ```<blockType>``` JSON blocks
  out of a model reply. `blockType` is a language id (e.g. `'shot-actions'`, `'canvas-commands'`), NOT a surface name.
- `commit-handler.ts` / `commit-intent.ts` — turn a parsed reply into a typed commit intent, then dispatch it.
- `ingest.ts`, `migration.ts`, `beatsheet-mapper.ts`, `visual-bible-mapper.ts`, `shape-classifier.ts` — develop-side
  ingest / one-time migration / beatsheet+Bible+shape mapping helpers.
- One Story Bible (2026-11-10): `develop-commit` commitVisualBible / commitLookRevision write entries ONLY through
  `lib/bible-actions` (`writeEntry` append / `updateLocation` / `createEntry`): a character's look → its look paragraph,
  costume → wardrobe. `visual-bible-mapper inlineSubjectLooks` splits a one-line chat look book at known names (H-RUN-65).
  NOT changed: the develop/treatment commits' `addBibleEntity` calls (import-side, parallel rebuild) — when rebuilt they
  must create through `bible-actions createEntry`.
- `handlers/develop-commit-script.ts` (pure) — `planScriptTies`: the Writer's Room commit ties every shot to a script
  line AT CREATION. No screenplay → its scenes are written into it (heading + one action line per shot, via the
  screenplay store's `updateLines`) and each shot holds that line (`sourceLineIds` + exact `scriptSpans`, `source:'user'`
  so the script read never re-makes it). A screenplay there → words matched (`lib/script-line-match.ts`).
  Test: `writers-room-tie.test.ts`.

- ai-switch-offer (2026-11-29): `ingest.ts` (/api/extract-document) — an AI that can't answer shows the shared pop-up via `lib/llm/brain-offer.ts` `offerFromBody` / `offerFromError` ([Use X] = setSelectedBrain + the same action again), a good answer's `switched` line via `saySwitched`. Inventory: `docs/ai/credit-switch-doors.md`.
## Traps
- A beat sheet can come on ONE line ("BEAT 1 — … BEAT 2 — …", H-RUN-12): `shape-classifier.ts` `beatSheetLines`
  normalizes it (also "Beat N:" and numbered beats under a beat-sheet title) and `beatsheet-mapper` reads the SAME
  normalized text. Prose carries `kind` treatment/outline/prose; `ingest` still sends every prose kind to the AI reader.
- Writer's Room commit never reports success over a lost shot: addShotRow/addScene failures and untied shots go into
  `CommitResult.notes` + the toast ("3 shots not tied to a line — place them in Coverage"). Never guess a line (< 2 shared real words → untied).
- `commitStructured` calls `newProject()` first, so in practice the screenplay is always written fresh; the "screenplay already there" branch is a safety net.
- `classifyDocumentShape`: ONE `INT./EXT.` heading = screenplay (a one-scene screenplay read as prose went to the AI scene builder → duplicate film). Screenplays go to the importer, never the structured commit.
- **One chat per surface area.** The Muybridge canvas has EXACTLY ONE chat — the 1st AD (`src/components/assistant-director/*`),
  opened from its own button. There is NO canvas-wide chat and NO `T`-key handler (the editor keyboard follows Adobe
  Premiere Pro, so `T` is inert). t_7d9c78b4 deleted the `vpb`/`shot` surfaces and their tests; don't reintroduce them.
- **A `blockType` string is not a surface.** `'shot-actions'` in `parse-action-blocks.ts` is a fenced-block language
  id that survives the deletion — grepping it is not a leftover.
- Routes are keyed by **surface id**, never array position.
