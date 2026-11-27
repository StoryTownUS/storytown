# compose-grade — the Grade card's EXACT engine (TOOLS-B7)

- `grade-graph.ts` — PURE. `GradeSettings` (lift/gamma/gain/saturation/temperature/tint −100…100, 0 = untouched;
  lutStrength 0…100). `buildGradeFilterGraph` → `-filter_complex` string; `buildGradeArgs` → full ffmpeg args;
  `isBigGradeMove` (|slider| > 50 or LUT > 50 % on an 8-bit source) + `GRADE_BIG_MOVE_WARNING` (owner's words);
  `validateGradeSettings` (loud), `gradeSettingsFrom` (card data → settings), `isNeutralGrade`.
- `grade-clip.ts` — `gradeClip({clip, lut?, …settings})`: getMedia (vault) → ffmpeg.wasm (@ffmpeg/core 0.12.6,
  same as Merge) → `putMediaToBin` → `{ mediaKey: 'grade-video:<id>', binAssetId }` with a `grade` recipe.
  `addLutToBin(file)` files a .cube as `lut:<id>` (tag `lut`). All browser deps injectable for tests.

## The graph (owner quality rule: "grading small 8-bit files cooks ugly")
`[0:v] scale(accurate_rnd,full_chroma_int) → format=gbrp16le → lutrgb (lift/gamma/gain curve)
 → colorchannelmixer (sat/temp/tint matrix) → [lut3d tetrahedral, blended at Strength]
 → scale(sws_dither=ed) → yuv420p [out]`, encoded libx264 CRF 10, sound → AAC.

## Traps
- Never drop the 16-bit step or the dither — that is what stops banding (compose-grade.test checks both).
- yuv420p 8-bit on purpose: ffmpeg.wasm's x264 is 8-bit only and 4:4:4 H.264 won't play in most players.
- Inputs are MediaKeys only — `blob:`/`data:`/http keys are refused loudly.
- Used by `src/components/vpb/ltx/grade-card-run.ts` (Exact engine). AI looks never come here (finishing door).
