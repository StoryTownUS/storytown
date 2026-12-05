# src/components/cinematographer — the Cinematographer panel (propose size · angle · lens for a scene)

- `CinematographerPanel.tsx` — the 🎬 panel from the shot list's scene header (Coverage's; storyboard-cleanup 2026-11-25: no longer on the Storyboard banner nor the Storyboard List view — `ShotListPanel noCinematographer`). Math lives in `src/lib/cinematographer.ts` (`proposeCoverage`).
  coverage-page (2026-11-25): its plan + "Use ticked" are `cinematographer-actions.ts` (the panel keeps only the view, ticks and its toast Undo).
  C15: the size-mix bar's colours, order and words come from `lib/coverage/lining.ts` LINE_SIZES (all 12 sizes; zero counts are hidden).
- `cinematographer-actions.ts` — THE actions, two doors (the panel AND AD `askCinematographer` / `useCinematographerPicks`, lib/assistant-director/ad-coverage-doors.ts): `cinematographerPlanOf(rows, bible, sceneId, style)` (pure: the scene's shots + `proposeCoverage`), `cinematographerPlan(sceneId)` (the open project + pipeline-ui `preferredDirectingStyle`), `applyCinematographerPicks(sceneId, ids)` (writes Size · Angle · Lens, `cameraSetBy: 'cinematographer'`; throws on a shot not in the scene; returns the before values for the panel's Undo). Free — no AI (the "✦ Ask the DP (AI)" button is a disabled placeholder).

## Traps
- Never write shot cameras from the panel itself: go through `applyCinematographerPicks` (the AD's door calls it; lock `coverage-page-lock.test.ts`).
- Never keep a local size list or colour map here: read `LINE_SIZES` / `ALL_FRAMINGS` (a `Record<Framing,…>` literal breaks when a size is added).
- `applyCinematographerPicks` writes inside `watchAgreement`: a size / lens that breaks a shot's agreement is said.
