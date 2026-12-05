# src/components/pipeline — MAP

The Visualize/Write page shells the pipeline routes render.

| File | What |
|---|---|
| `ReviewPage.tsx` | (pending wizard paste → `useImportActions` → importScreenplayFile, the one import door) The 5-slide carousel behind /develop?tab=story, /bible, /storyboard, /muybridge: Story (0), Shot List (1), Bible (2), Storyboard (3), Muybridge (4). `reviewStep` comes from the URL. |
| `GeneratePage.tsx` | The concept-generation page shell. |
| `PhaseBar.tsx` | The phase strip. |

- `ReviewPage.tsx`: its 4 lazy rooms' Suspense fallbacks are `PageWaiting` (horse in place, nothing while a switch horse covers it) — never a second loading look.

## Traps
- storyboard-doors-3 (owner ruling 2026-11-25): the Storyboard LIST view is retired — no Cards/List switch, no `storyboardViewMode`; `?tab=shots` opens the cards (slide 3). Slide 1 (Shot List) stays in the code but `reviewStep` is never 1 (unreachable; kept, not deleted). ShotListPanel lives on in Coverage + Write's navigator.
- ReviewPage draws ONLY the active slide (speed card t_9e393d67). The others are empty `.generate-slide` boxes, kept so
  the `translateX(-step*100%)` track keeps its layout. Pinned by `review-page-one-slide.test.tsx`.
- No exceptions: Muybridge (step 4) mounts only Muybridge. Shot pictures have ONE source chosen by step:
  step 3 = the live Storyboard's `onStateSync` (fresh generations), step 4 = `useShotPictureStates(projectId)` (reads
  `project.shotRows` + media URL cache). Never feed both at once. `useProjectBridge` re-indexes the states by
  `shotRowId` against `projectDerivedShots` (the hook lists shots in shotRows order, the bridge in scene/shot order).
- `handleVpbStateSync` must stay a stable `useCallback`: it is a useEffect dep inside the Storyboard (∞ loop otherwise).
- Slide 1 (Shot List) is unreachable: no route maps to step 1 (`?tab=shots` = the Storyboard's list view). Don't reuse
  index 1 without a route.
- Anything that must survive a page switch lives in a store, never in slide-local state (a switch unmounts the slide).
- The Write hidden shot runner (NavigatorPanel `.spe-navigator-shotlist-runner`) is NOT in this carousel.
- Page loader: Storyboard (step 3) and Muybridge (step 4) render `<PageReadySignal>` only when
  `useFirstScreenReady` passes (pictures hydrated + first in-view pictures loaded; Muybridge also needs
  `.react-flow__node`). Removing those lines leaves the horse up until the 15 s cap.
