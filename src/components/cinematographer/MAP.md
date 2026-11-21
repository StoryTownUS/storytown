# src/components/cinematographer — the Cinematographer panel (propose size · angle · lens for a scene)

- `CinematographerPanel.tsx` — the 🎬 panel from the shot list's scene header. Math lives in `src/lib/cinematographer.ts` (`proposeCoverage`).
  C15: the size-mix bar's colours, order and words come from `lib/coverage/lining.ts` LINE_SIZES (all 12 sizes; zero counts are hidden).

## Traps
- Never keep a local size list or colour map here: read `LINE_SIZES` / `ALL_FRAMINGS` (a `Record<Framing,…>` literal breaks when a size is added).
