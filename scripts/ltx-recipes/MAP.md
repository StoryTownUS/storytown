# scripts/ltx-recipes/ — LTX GPU recipes: official graph → app recipe → maker settings → pod check → smoke

## Files
- `convert.mjs` — UI graph → API format with ComfyUI's OWN frontend on the pod (`outer:inner` ids). Needs `PLAYWRIGHT_CORE`
  + `STORYTOWN_GPU_URL/TOKEN`.
- `build.py` — writes `workflows/<id>/{workflow,manifest}.json` from converted graphs (`<api-dir>/<name>.api.json`).
- `maker/*.py` (owner rule 2026-11-14, maker defaults) — idempotent graph fixes + manifest `settings` (src/lib/maker-settings.ts):
  - `control.py` Union / Reimagine / Motion Track · `core.py` T2V/I2V two-stage like the templates, drafts, FLF, foley-23 ·
    `v2v.py` V2V IC-LoRA tools + SDR→HDR (card settings, trigger, card fps) · `post.py` Restore / Refine / 4K / x4 / Foley /
    Dub-It / Outpaint / Relight.
  - `extend.py` — `ltx-extend` (LTXVExtendSampler) + `ltx-long-shot` (LTXVLoopingSampler + MultiPromptProvider) from the NODE
    DOCS (no official example); source basis `node-docs`.
  - `common.py` — `modelBuild` (BF16 / INT8) + `cfg` on every LTX-2.5 recipe. `common.py <wf> <folder…>` = only those.
  - `length.py` — Length Set|Auto (`L_pred` LTXVDurationPredictor, lazy `L_frames`, read-back `L_secondsOut/L_framesOut`) on
    T2V/I2V/two-stage + drafts; Dev build on the 3 two-stage graphs (`S_dev` → `D_swG/D_swS/D_swM`). Adds Dev to modelBuild.
  - `official.py` — our graphs set to the official files' values (template decoders, V2V use image on, …).
- `official-compare.ts` — `readOfficial` (UI file → flat nodes, inputs BY NAME), `rawDiffs`, `check` (official pairs),
  `checkNodeDocs` (node-docs recipes: defaults vs `vendor/ltx-official/nodes/node-defaults.json`). CLI = the full list.
- `widget-order.py` → `vendor/ltx-official/nodes/widget-order.json`; `node-defaults.py` (reuses it, `WITH_DEFAULTS`) →
  `node-defaults.json` for the node-docs classes. Both read pinned node sources with `ast`, never run them.
- `maker-diff.ts` + `maker-diff-rules.ts` — KEPT differences (narrow rules, plain reasons) → `workflows/<r>/maker-diff.json`,
  `manifest.makerDifferences`, `manifest.source` (ONE shape: `{file, revision, doc, basis, note?}`). Unexplained = printed.
- `suggest-node-map.ts` — helper: proposes a nodeMap; reviewed by hand.
- `pod-snapshot.py` — `/object_info` → `workflows/ltx-pod-snapshot.json` + ✅/❌ per recipe.
- `smoke-benchmark.ts` — `benchmarkLine` + `appendBenchmark`: a smoke PASS → one row in src/lib/job-status/gpu-benchmarks.ts
  above its marker (GPU type: `STORYTOWN_GPU_TYPE`, default the A100). smoke.ts prints its output folder: a node script
  can't reach the browser's project — bring a result in with Muybridge → File → Import Media….
- `smoke.ts` — one render through `submitWorkflowGraph` + `pollForCompletion`, ffprobes outputs, appends `SMOKE.md`.
  `node --import ./scripts/alias-loader.mjs scripts/ltx-recipes/smoke.ts <workflows-dir> <clip> [role=value|role=@file]`.
  Runs when the gate says ready / package, or 'trainer' with ComfyUI answering (prints: the training kit is still installing).

## Order
`build.py` (its /tmp/ltxwork/api inputs are partial — run only with the ids you need) → control/core/v2v/post → extend →
common → length → `maker/official.py` → `node scripts/ltx-recipes/maker-diff.ts` → `npm run gen:gpu-kit`.

## How it connects
Official graphs (src/lib/maker-official-map.ts pairs each recipe; `MAKER_NODE_DOCS` = no official file) → built → maker →
pod-checked → smoked. `src/lib/ltx-gpu-tools.ts` = which clip tool runs which recipe. Locks: `maker-official-match.test.ts`,
`maker-recipes-lock.test.ts`, `maker-length-builds-lock.test.ts`, `ltx-gpu-tools.test.ts`.

## Traps
- Promoted subgraph widgets live on the OUTER node. Inner ids are reused across roles: check nodeMaps by title.
- Settings run AFTER role inputs and omitWhenMissing: a setting overwrites a role on the same field, and must never target a
  cuttable node (use `S_*` primitives).
- "scale to multiple" FLOORS + centre-CROPS; IC-LoRA graphs use 32 × the LoRA's downscale factor. Union sizes from the GUIDE.
- `PadImageNode` is NOT on the pod (v2v.py builds it). Relight's sphere node = `SphereLightManualNode`, set by hand.
- Foley STG crash = pod pin 44c8a36b's stg.py; fixed on the pod by gpu-pod/patches (LTX PR #580), so foley runs the maker's STG 1.0 (no rule).
- SDR→HDR: `LTXVLoadConditioning` reads `models/embeddings/`; `LTXVHDRDecodePostprocess` reports NO output — fetch EXRs by
  name, one folder per run; keep `half_precision: true`. LTXVGetTilingSizes has no custom canvas: Restore computes its own.
- Slow Motion's LoRA is image-to-video ONLY. Ingredients needs ≥ 121 frames. Tiled Fusion's /32 canvas STRETCHES → tail T1.
- `pollForCompletion` reads VHS_VideoCombine from `gifs`. Foley's HF graph names internal nodes → replaced by pod nodes.
- 2.3 graphs name LoRAs `ltxv/ltx2/<file>`; the pod keeps them flat. `omitWhenMissing` rewires in ONE pass.
- Re-running `common.py` drops length.py's Dev option — always `length.py` after it. `core.py` rewrites
  `audio-t2a-foley-23/manifest.json` whole: run maker-diff.ts after it.
- LTXVExtendSampler re-makes + blends the overlap: frames = old + 8·ceil(N/8), NOT old + N − overlap.
- STGGuiderAdvanced's widget defaults are LTXV-0.9 numbers: on the 2.5 distilled model run cfg "1", stg "0".
- MultimodalGuider runs its STG pass when ANY GuiderParameters has stg ≠ 0: Dev `stgScale` writes `D_pV` AND `D_pA`
  (audio at 1.0 kept STG on at "0", GPU smoke DEV2). Lock `maker-dev-stg-lock.test.ts`. core.py names T2V/I2V saves
  `storytown/<folder>` ("output" made the "lands in your project" reason untrue; `maker-diff-reasons-lock.test.ts`).
- `manifest.source` is an OBJECT; render it only through `sourceLine()` (an object as a React child crashed every door).
- The 2.3 generic V2V file ships the Instant Shave LoRA as its example; our Instant Shave pairs with the 2.5 file (catalog).
- A new GPU engine row lengthens the AD's video shelf (`ad-list-models-fit.test.ts`). `capability-map.data.ts` is hand-edited.
- `smoke.ts` takes the FOLDER name; the token is never printed. One job at a time on the GPU.
- Re-run ONE recipe's maker step: `cd scripts/ltx-recipes/maker && python3 -c "import core; core.lipsync()"` then `maker-diff.ts <folder>` + `npm run gen:gpu-kit` (a loop var named `f` in `lipsync()` shadows the folder — it wrote to workflows/<field>/).
