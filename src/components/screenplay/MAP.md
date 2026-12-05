# src/components/screenplay — pieces of the Writer's Room (Write)

The editor itself is `src/components/ScreenplayEditor.tsx`; styles in `src/styles/screenplay.css` (`spe-*`).

## Files (partial — the ones touched recently)
- `NavigatorPanel.tsx` — Write's right side panel: drag edge (`.spe-nav-drag-handle`, 220–1000 px) + `.spe-navigator` + tab strip
  (`.spe-navigator-tabs`). Tabs: Title · Story · Characters & Places · Crew (Crew greyed, not clickable, tooltip "Coming soon").
  **Characters & Places** (One Story Bible, owner 2026-11-10; tab id `characters`, old saved `bible` → it) =
  `CharactersPlacesTab`: the writer's view of the Story Bible's OWN entries. Each box (character: Look · Wardrobe ·
  Inner life; place/prop: Look) reads `bible-actions entryWords` and saves on blur through `writeEntry` (loud toast on a
  miss). Small picture + "Make / change picture ↗" = `bible-view-store openCard(id)` + go to the Story Bible — pictures
  are made only there.
  Default tab = Title. `WRITE_NAVIGATOR_TABS` / `resolveWriteNavigatorTab` (exported): a saved tab of shots / craft /
  director (or crew) shows Title. Tabs use the app font (`var(--font-sans)`, DM Sans), like Muybridge.
  Owner 2026-10-29: Shots, Craft, Director are OUT of Write. Where they live now:
  - Shot list = `src/components/ShotListPanel.tsx`, embedded in Coverage (`components/coverage/CoveragePage.tsx`).
  - Craft (directing style / pacing / genre) + Director readout = still inline JSX in this file behind
    `activeTab === 'craft' | 'director'` — dead from Write's tab strip, kept as code; their store = `prodSettings` props.
  - Crew content (`SidecarPanel`) stays wired behind `activeTab === 'crew'`, unreachable while Crew is greyed.
- `TreatmentEditor.tsx`, `StatusBar`… — see the files' own headers.
- Owner 2026-10-29 reshape (t_a47c5f86): **Write's mode menu = Script · Freeform only** (`WRITE_MODES` /
  `resolveWriteMode` in `hooks/screenplay/use-story-projection.ts`; a saved `'beats'`/`'treatment'` opens as Script,
  the store type is unchanged). **No logline bar** above the page — the Story tab's LOGLINE is the one logline, with
  the one "Generate from script" button (= `generateStoryIdentity`). **Beats + Treatment live in the Story tab** under
  STORY WORLD: `StoryPanelSection` (collapsible ▾) → the SAME `BeatSheetEditor` / `TreatmentEditor` with `compact`
  (no own header, row actions in `StoryRowMenu.tsx` = ⋯ with the house `.st-ctx` look). Same story-store actions.
- Story tab (t_dbc45ffd): no "Story Identity" header. Top = `ScriptFormatToggle` **Script ✓/— · Freeform ✓/—** = the SAME
  switch as Write's mode menu: both call `lib/write-format.ts` `setWriteFormat` → `project.sequenceMode`. Compact
  Beats/Treatment fit any panel width (`writing-modes.css` compact block; `.spe-navigator-story` overflow-x guard).
- `location-ref-migration.ts` — the Story tab's old "Location References" are gone. ScreenplayEditor moves any
  `locationRefImages` (from a loaded .storytown) into the matching Story Bible location (name, case/space-insensitive; max 5;
  no dupes; data:/blob: → `putMediaToBin` under a MediaKey). Unmatched/full/failed stay in `locationRefImages` (still
  exported) and ring the bell once. The Story Bible keeps them in `entity.media.locationRefs` (export packs those keys).
- STEP 2b — shared with Coverage (one copy, two pages):
  - `ScriptBottomBar.tsx` — THE bottom bar: model picker · Breakdown on/off · (Coverage only, `scriptView` prop) Script | Shot lines · Film Check (`filmCheckLabel`) · `StatusBar`.
    `StatusBar` has optional `counter` / `sceneSlot` / `center` slots; Write leaves them empty (page count, scene, Tab/Enter).
  - `ScriptContextMenu.tsx` — THE script right-click: Copy · Paste · Mark as ▸ · Story day… · (Coverage only, `turn` prop) This is the turn / Not the turn · Remove mark · Create Shot ▸. `disabled` (Step 3): Coverage turns it off while the technical script shows (its own menu).
  - `script-menu-actions.ts` — `markBreakdownWords` / `createShotFromWords` over a `WordSelection` (line indexes + offsets
    into the ONE screenplay's lines). Write turns its Slate selection into one; Coverage its DOM selection.

- ai-switch-offer (2026-11-29): `LoglineBar`, `MontageBreakdownDialog` — an AI that can't answer shows the shared pop-up via `lib/llm/brain-offer.ts` `offerFromBody` / `offerFromError` ([Use X] = setSelectedBrain + the same action again), a good answer's `switched` line via `saySwitched`. Inventory: `docs/ai/credit-switch-doors.md`.
## Traps
- Drop-downs here are `StSelect` (`@/components/ui/select`, native-like props) — never a native `<select>`, and never a menu look (bg / corners / font) at the call site: the look is st-design.css "ONE MENU LOOK" (lock `one-menu-look-lock.test.ts`).
- Never call the Writer's Room tab "Bible" (label, tooltip, AD text, skill page, map) — it is **Characters & Places**;
  the Story Bible is the only Bible (lock: `__tests__/one-story-bible-lock.test.ts`).
- Characters & Places boxes never write a field the Story Bible doesn't show (the old "Physical" box saved into
  `description`, which the picture maker never read as a look). Only `bible-actions` `writeEntry`.
- Its boxes save on blur, not per keystroke: `writeEntry` trims, so a controlled box would eat every typed space.
- Changing the bar / menu / actions changes Coverage too — its tests (`coverage-step2b-bar-menu`, `coverage-c13`) check them.
- Coverage copies this panel's SHELL (same classes) — change `.spe-navigator*` styles knowing Coverage uses them too.
- The shot pipeline (auto shots from the script) runs where `ShotListPanel` is mounted and active. In Write it is
  mounted in `.spe-navigator-shotlist-runner` (`hidden`, `display:none`, `aria-hidden`, `inert`) — **invisible on
  purpose: it runs the shot pipeline while writing** (800 ms after typing → `materializeScenesFromScreenplay`). Never
  delete it as "dead UI"; never show a second, visible one in Write (test: `write-shotlist-running`). It lives inside
  NavigatorPanel, so it runs while the side panel is open (as before; the panel is open by default).
  Import does NOT depend on it: `lib/screenplay-import.ts` calls `materializeScenesFromScreenplay` (tests:
  `import-materialize`, `write-panel-tabs`). Never make scenes/shots depend on a panel being on screen.
- Un-greying Crew = remove it from `WRITE_NAVIGATOR_DISABLED` (and update `write-panel-tabs.test.tsx`).
- `currentLineId` comes from ScreenplayEditor's Slate selection; a stale path falls back to the first scene.
- "Convert to Scene" (treatment row AND beat row) = `lib/story-steps.ts` `convertTreatmentSectionToScene` /
  `convertBeatToSceneInScript` → ONE `insertSceneIntoScript`: appends heading + action at the END of the script (never
  changes a written line), then makes the project's scenes. The AD's treatmentToScene / beatToScene call the same two.
  Beat ⋯ menu: Convert to Scene (into the script) · Expand to treatment · Add beat · Delete. Test: `ad-story-steps.test.tsx`.
- Zustand under `renderToStaticMarkup` reads the store's INITIAL state — test seeded story data with a jsdom mount
  (`writers-room-story-tab-actions.test.tsx`), not SSR.
- Script/Freeform has ONE state (`project.sequenceMode`). Never add a local `useState` copy in the editor/hook/toolbar
  (two copies disagreed before). Test: `story-tab-cleanup.test.tsx`.
- Side panel = ONE font: `.spe-navigator` sets `var(--font-sans)` (it sits inside Courier `.spe-environment`); form
  controls `font-family: inherit`. Only the script page keeps Courier Prime. Compact editors: no px widths.
- Beat/treatment boxes = `AutosizeTextarea` (re-fit on width change; never clip). Script/Freeform ON look =
  `.spe-format-btn.active` (--st-sel) in writing-modes.css. Test: `story-tab-autosize.test.ts`.
- Logline/Summary/World/Contact (NavigatorPanel) = `AutosizeTextarea` + `.spe-autosize` (no handle/scrollbar).
  Test: `story-fields-autosize.test.ts`.
