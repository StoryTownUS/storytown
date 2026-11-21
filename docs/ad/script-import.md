# Script import — every door, every reader, ONE of each

Owner rule (2026-11-11): one import function for a script, used by every door; "replace" really replaces;
a new project/export takes the script's title; one shot count; every AD reader gets the whole script.
Lock: `src/__tests__/script-import-one-door.test.ts` (LOCKS.md row "One script import door…").

## What happened before

- 2026-11-06 the import was patched door by door: AD-T5 (a dropped file goes to the Bin or the reader by its bytes),
  AD-F6 (a paste follows the AD into a new project), AD-F7 (paste door on every screen), AD-F12 (a paste is held as a
  File called "Pasted text"). H-RUN-1 (dialogue merged into action) passed on re-test.
- The full AD run (2026-11-10) still found: H-RUN-53 "replace the old script" made a NEW project called
  "Pasted text" while the AD said "I'm replacing", then said 5 shots, then 6; H-RUN-9 export "Pasted_text.fountain";
  H-RUN-11 script map promised, never shown; H-RUN-12 a one-line beat sheet called "Prose"; H-RUN-20/22 the AD read
  an action block "ending on a comma" and called the script truncated.
- Root: several doors (the Write tab had its own parser road) and readers with silent cuts.

## Doors (how a script comes in)

| Door | Path | Before | Now |
|---|---|---|---|
| Top menu → Import screenplay | `AppHeader.handleImportScreenplay` → `importScreenplayFile(file)` | same function; project named from the file | same; open project = replace, none = new, named after the script |
| Write tab → Import (toolbar) | `ScreenplayEditor.handleImportFile` → `importScreenplayFile(file, {mode:'replace'})` | **its own road**: own PDF/FDX/text parse straight into the lines — no scenes, no shots, no title | the one function |
| AD chat file drop | Overlay `handleFile` → `takeFileDoor` → `routeDocumentText` → `documentTurns` (`holdDocument`, original File kept) → AD asks → `importScreenplay` → `landScreenplay` → `importScreenplayFile(file, {mode})` | any project with a script → **new project named after the file** | `mode` on the card: replace (default) / new |
| AD long paste ("Pasted text") | Overlay `pasteDocument` → `routeDocumentText('Pasted text')` → `documentTurns` → `holdPastedDocument` (a text File) → same as the drop | new project **named "Pasted text"** (H-RUN-53, H-RUN-9) | same as the drop; named after the script |
| AD new project + script (carry) | `createProject` → `carryForNewProject` → `holdPastedDocument` → `importScreenplay` in the new project | same function | replace into the new (empty) project; keeps the name the director gave |
| AD "Import a document" with a screenplay | `ingestDocument` → `landScreenplay(File 'Screenplay.txt', mode)` | new project named "Screenplay" | a script already there → `new`, else `replace`; named after the script |
| Beat sheet / look book pasted or dropped | `routeDocumentText` → `ingestBeatsheet` / `ingestVisualBible` | not a script | unchanged |
| Develop / new-project wizard "Import screenplay" form | `StoryDevelopment.handleStartImport` / `ReviewPage` auto-import → `useImportActions.importScreenplay` → server `/api/import-screenplay` (AI enrichment, paid) → `confirmImport` → `formatOutsideText` | **its own road** | **still its own road — NOT changed in this job** (it is an AI concept builder with its own review/confirm; folding it in needs the owner's call) |

`importScreenplayFile` (src/lib/screenplay-import.ts): read first (PDF → `/api/extract-pdf-text`; FDX by extension or
content; Fountain/plain → `parseScreenplayTextToLines`) → mode → name → lines (read back: a replace that didn't
replace fails loudly) → `materializeScenesFromScreenplay` → counts from the project → the AD thread line
(`importLine`) → result `{mode, projectId, projectName, title, lineCount, sceneCount, shotCount}`.

- **Replace** keeps the project id; the script lives in project data, so the AD step undo (one Ctrl+Z per AD move)
  brings the old script back. The Write tab's own import is the director's hand: no AD undo (as before).
- **Name** = title page (PDF title page, Fountain `Title:`, a plain "TITLE / Written by" page) → else the first
  scene heading's place ("INT. ROSIE'S DINER - NIGHT" → "Rosie's Diner") → else the file name, never a paste name.
  Replace keeps a real project name; only a placeholder/paste name is renamed. The concept title follows the same
  rule, so an export file is named after the script.
- **One shot count**: `materializeScenesFromScreenplay` now defaults to the shot list's directing style
  (`preferredDirectingStyle`). Before, the import built shots with no style and the shot list rebuilt them with the
  preferred one — 5 shots, then 6. The import line and the AD's result are both `importLine(…)` of the same counts.

## Readers (what the AD reads a script with)

| Reader | Source | Before | Now |
|---|---|---|---|
| Dropped/pasted document note (`documentNote`) | the held text | whole ≤ 20,000 chars, else the MAP + "open scenes with readScene" (loud) | unchanged |
| `scriptMap` | dropped or Writer's Room | message = first line only; the list sat in data (H-RUN-11) | the list IS the result and the step line (`say`); a long list is paged loudly (`startScene`) |
| `readScene` | dropped or Writer's Room | whole scene in 4,000-char parts, "part 1 of N" | unchanged (pages loudly) |
| `findInScript` | dropped or Writer's Room | each hit line cut at 240 chars + "…" | whole line; "first 40 shown" stays loud |
| `readCoverage` | Coverage + script lines | **every script line cut at 80 chars** (H-RUN-20/22) | whole line |
| `readProject` | project + story | beats cut at 120, treatment at 400 | whole |
| `runFilmCheck` / `readFilmCheck` | the printout | whole; the check itself says "only the first ~25 pages" loudly | unchanged |
| `writeShotDescription` facts | screenplay action lines | whole lines (no cut) | unchanged |
| Any tool result → the model | `studioNote` | over 6,000 chars cut WITH "(cut: N more characters…)" | unchanged (loud) |

Not closed by this job (different roots, said plainly): H-RUN-26 (re-block found "no standing marks") and H-RUN-31
(the Prompt Composer ignored 1D's new action, said "wide" for a Full card, sunlight at night) read the whole lines —
they are not reader cuts. The wizard door above.

## classifyDocument

`classifyDocumentShape` (src/lib/ai-chat/shape-classifier.ts): beat sheet = 2+ beats after `beatSheetLines`
("BEAT N —" anywhere, even on one line; "Beat N:"; numbered lines under a "Beat sheet"/"Beats" title) — the beat-sheet
mapper reads the same normalized text; screenplay = one scene heading; visual bible; else prose with `kind`
treatment / outline / prose (still the prose lane — the AI document reader).
