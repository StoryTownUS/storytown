# src/_legacy — retired code kept for reference (excluded from tsc)

`tsconfig.json` excludes `src/_legacy`. Nothing here is imported by the live app —
it is a graveyard so a future reader can see what a surface used to be. Do NOT import
from here; if a need for it returns, revive the file into its real home, don't reach in.

## Folders
(`opencut-nle/` = the old OpenCut editor and `wizard-2026-04/` = the old Your Story wizard were deleted 2026-11-08 on the owner's OK — still in git history.)
- `open-thought/` — `OpenThoughtPanel.tsx` + `OpenThoughtDroplet.tsx`, the retired standalone
  Open Thought floating panel/orb. Archived 2026-10-24 when the Assistant Director became the
  single face: neither was rendered anywhere (only the ORB was, and that was already removed),
  and `open-thought-store` was slimmed to `pageContext` only, which broke their imports.
  The AD overlay's own thread lives in `ad-conversation-store`; a "deep tools" renderer, if
  wanted again, should be rebuilt against `ad-conversation-store`, not resurrected from here.

## Traps
- These files are NOT type-checked (excluded). They may reference deleted exports — that is
  expected and harmless. Never import them into `src/` code or tsc will not catch breakage.
