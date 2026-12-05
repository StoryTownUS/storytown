# lib/undo — one Ctrl+Z for the whole app (owner rule 2026-10-25)
Rule: anything the AD does, ONE Ctrl+Z undoes the whole step — timeline, storyboard, canvas, Bible…
- `undo-order.ts` — the ONE app-wide undo order (10-25: + 'storyboard'; doors use `rivalsOf(sys)`, never a hand list). Each system marks its steps (`markUndoable`):
  'timeline' (editor-store recordHistoryStep + gesture end; editor-actions undo/redo), 'canvas'
  (vpb/useUndoRedo), 'ad' (ad-step-undo). Ctrl+Z goes to the system with the NEWEST step
  (`mayUndo`) — fixed one press undoing a step in BOTH timeline and canvas. `isTypingTarget`: text
  boxes / contentEditable keep native undo.
- ONE AD REQUEST = ONE UNDO (owner 2026-11-11): every mark carries `group` = the director message (move) whose tool was
  running (`beginADStep` → `openUndoGroup(currentMove)`, `endADStep` → `closeUndoGroup()` with a 400 ms tail for after-render
  effects). When any door undoes a grouped step (`unmarkUndoable`), a microtask undoes the rest of the group through the
  systems' doors (`registerUndoDoor`: 'timeline' = registerTimelineEditDoor, 'canvas' = MuybridgeNodeGraph's useUndoRedo,
  'ad' = undoLastADStep). A missing door = loud `reportUndo(ok:false)`. `undoNewest()` = the AD's undoEdit: the newest step,
  any system; a door that pops nothing = stale mark, dropped (no false "can't", H-RUN-40/44). `answerUndoKey`/`undoKeyAnswered`:
  one key press = one undo across the timeline + canvas window listeners. Lock: `__tests__/ad-one-request-one-undo.test.ts`.
- `ad-undo-note.ts` — HONESTY: every undo/redo (AD step, timeline, canvas → `reportUndo`) leaves a visible "Ctrl+Z · …" line + hidden studio note in the AD thread (repeats fold into one). Listener mounted in AssistantDirectorOverlay.
- `ad-step-undo.ts` — ONE MOVE = ONE Ctrl+Z: `beginADMove()` at each director message (use-assistant-director send); every AD step until his next message (ask-card approvals included) folds into one undo step (earliest before / latest after per field).
  Also STAGE 1: AD steps on PROJECT data (storyboard, scenes, Bible, concepts…; project-store
  has no undo of its own). ad-executor wraps every non-look-only tool in begin/endADStep; changed fields'
  before-values are kept (deep copies — some store actions edit rows IN PLACE). Undo refuses LOUDLY if the
  user changed the same field since. Media a step deletes is HELD (project-store deleteShotRow →
  holdMediaForADStep) until the step leaves the history (30 steps). Key door = `handleADUndoKey`, capture
  listener mounted in AssistantDirectorOverlay. Tests: __tests__/ad-step-undo.test.ts.
  READ-BACK (AD-F1): after `restoreProjectFields`, `readBackMisses` compares every restored field with its before-value;
  any miss → `ok:false` "Tried to undo …, but the storyboard did not come back as it was: N of M shots are back" (never "Undid").
  STAGE 1 LIMIT: a step that ALSO touched timeline/canvas records no AD step (timeline/canvas undo as
  before). STAGE 2 (11-09, part): shot-box WORDS — begin/endADStep also diff segment-store `prompt` by segment id
  (`ADStep.words`); undo refuses loudly if those words changed since / the shot is gone, restores through
  `useSegments.update` (same write as the words box), reads back, and says the words that came back. Tests:
  __tests__/ad-shot-words-undo.test.ts. Still NOT covered: small stores (look, frame shape, picture engine, budget),
  other shot-box fields, boxes made/removed (addShot leaves its box on Ctrl+Z), merged cross-system steps. Audit: ~/StoryTown/internal/plans/ad-undo-audit-2026-10-25.md
- `bible-undo.ts` (10-26) — a Bible card deleted by hand; key door mounted in OpenThoughtProvider (always on).
- `bin-undo.ts` (11-06) — 'bin': a Bin item renamed by hand (`renameBinAsset` in lib/bin-store records it). Undo puts back
  only that item's label (by id); refuses loudly if renamed again since / item gone. Key door `handleBinUndoKey` mounted by
  BinDrawer, which the (pipeline) layout ALWAYS mounts (open or closed). Tests: __tests__/bin-rename.test.ts.
- `coverage-undo.ts` (C14) — 'coverage': EVERY Coverage change by hand. `coverageStep(label, fn)` (coverage-actions / background-actions
  `undoable`) keeps an `id-patch.ts` diff of `project.coverage` + `shotRows` (+ Step 3: each scene's `techLines`, put back on
  `scenes`) = ONE step. Undo puts back only what the step changed (rows by id),
  so later edits elsewhere stay; says plainly when the step's things are gone. ↶ ↷ and keys share `coverageUndoDoor` (→ `reportUndo`).
  Key door `handleCoverageUndoKey` (Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y) mounted ALWAYS in OpenThoughtProvider. Tests: __tests__/coverage-c14.test.tsx.
  previs-1b (2026-11-30): + `bodies` = every person's Bible `body` (null = automatic) — the Body row's change (bible-actions
  setPersonBody) is a coverage step (its undo line says "in Coverage").

- `coverageStep` runs inside `lib/shot-agreement-news watchAgreement`: a change that alters a shot's agreement with its words is said (Bell / AD result).

## Traps
- `unmarkUndoable(sys, false)` for bookkeeping (endADStep re-marking a merged step as newest) — the default follows the group and
  would UNDO the rest of it. Never undo inside a store reducer from a follow-up: it runs in a microtask on purpose.
- Group redo is NOT built: after one undo takes a request back, Ctrl+Shift+Z redoes one step at a time.
- A new system must join `ALL_UNDO_SYSTEMS` (doors use `rivalsOf`) AND have an always-mounted key door, or its newest step blocks every
  other system's Ctrl+Z on pages where its door is not mounted.
- Inside an open AD step a hand door records NOTHING (`isADStepOpen`) — ad-step-undo already folds the move; recording both = two Ctrl+Z.
- Redo: Coverage takes Ctrl+Shift+Z only right after a Coverage undo (another system's undo report ends that turn).
- Only the OUTERMOST `coverageStep` records (drawLine opens the scene first = still one step). Auto fills are never steps (they'd just re-run).
- AD-F1: an undo that restores fields is not proof they stayed restored — a re-derive (materialize → reconnectShots → fold) can change them in the same tick. Undo reads back; the fold no longer touches shots tied to deleted lines (coverage/fold-stranded.ts).
- `project.muybridgeCut` is a MIRROR of segment-store + the editor cut (syncMuybridgeCut). It is IGNORED by the AD step diff:
  restoring the mirror changed nothing visible yet said "Undid" (setShotPrompt, 11-09). Undo the real store, never its mirror.
- An AD promise "Ctrl+Z brings it back" must name a change some system in `ALL_UNDO_SYSTEMS` really records — check the store the tool writes.
- Job 3 (2026-11-09): the Muybridge Coverage & Blocking window has NO undo of its own — its edits are 'coverage' steps (key door always
  mounted, window capture, runs before the window's key stop), the card's add/move are 'canvas' steps; the ONE order picks the newest.
  Making the card's loose scene is not a step (the scene stays hidden; Ctrl+Z on the card's add removes only the card).
