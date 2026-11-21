# Engine names — every door, one resolver (owner GO 2026-11-14)

Why: on the owner's rented A100 (2026-11-14), makeShot refused 3× because the AD sent an id the list had never shown
(`comfyui|ltx-2.5-t2v-single-stage-distilled`). The refusal was ~40 engines in one grey block. The AD asked for
"single-stage" and got another GPU row because two rows shared one name. And a rented GPU lost the default to paid cloud.

## Before: where an engine name / id was shown or accepted

| Door | Shows | Accepts | Code |
|---|---|---|---|
| Shot card face, Properties Model menu, "Models that can…", Make box | `plainModelName` (GPU: "LTX-2.5 22B Distilled · your GPU": **the same name for two rows**) | menu value = id (`manifestId\|modelId`, GPU rows `gpu:<machine>\|…`) | `SegmentSettings.tsx`, `shot-mode.ts`, `make-box/make-engines.ts` |
| Saved shot pick (`seg.modelPick`) | — | exact id or alias, `gpu:` prefix stripped | `capability-map.ts` `pickNames` / `findPickModel` / `chosenModel` |
| Pay card, run, Retake, take label (`videoCell`) | `rowWords` = research name · door ("LTX-2.5 local t2v/i2v · your GPU") | `matchVideoRows`: id/alias, door id, name ± door, door alone | `components/vpb/ltx/video-cell.ts` |
| AD `listVideoEngines` | research name ("LTX-2.5 local t2v/i2v"), **no id in the text**, not-ready GPU rows left out | — | `ad-muybridge-tools.ts` `engineRows` |
| AD `setVideoEngine` / `pickShotEngine` / `makeShotAtEnd` | refusal: every ready row "name (id)" in one line | `engineRowFor`: id/alias, "name via door", exact research name (**a second word resolver**) | `ad-muybridge-tools.ts` |
| AD `makeSegment` new take (`engine`/`model`) | `videoCell` refusal (all ready rows, one block) | `switchShotPickTo` → `videoCell` → `matchVideoRows` | `ad-muybridge-tools.ts` |
| AD `changeClip` (GPU v2v names) | — | regex on the words (union-control / reimagine) | `ad-muybridge-tools.ts` |

Three spellings (research name, card name, pay-card words), two word resolvers. The AD could only speak a name the
menu never shows, or guess an id.

## Now: one name, one resolver

- **One name per engine** = the card name `plainModelName` (`capability-map.ts` `LTX_GPU_VARIANT`). Every GPU workflow
  runs Lightricks' `ltx-2.5-22b-distilled` transformer (see `workflows/<dir>/manifest.json`), so each GPU row is
  "LTX-2.5 22B Distilled · <pipeline> · your GPU". `engineLabel` (engine-names.ts) is what the pay card, refusals and the
  AD list say. A cloud row = "<maker's name> · <door>".
- **One resolver**: `src/lib/engine-names.ts` `resolveEngine`. `matchVideoRows` (pay card / run / makeShot new take)
  and `engineRowFor` (setVideoEngine / pickShotEngine / makeShotAtEnd) both call it. Step 1 is `pickNames`, the
  saved-pick rule, so a saved id opens on the same engine as before. Sound shots keep AD-F11's `matchEngineRow` after
  the id (unchanged).
- **Old names stay accepted**: research names (always), the shared old card name (`OLD_ENGINE_NAMES` → the t2v/i2v row).
- **Refusals**: `closestEngines`: ≤ 8 rows closest to the words, one per line "- name — id", then "N more (listVideoEngines)".
- **The list is the truth**: each `listVideoEngines` line is "- name — id (jobs; where; cost; proven; sizes; how)". It
  also lists the GPU rows that are not ready, with their reason, the GPU engines for other jobs, and the key rows a door
  can't run for this job. A row `videoCell` would refuse (`doorTakesJob`) is never "ready". A GPU row is "your GPU"
  even when the machine is off, never "needs a key".
- **GPU default**: `rankModels`. Among unlocked, proven rows, a GPU row comes first for a video job (an unlocked GPU row
  means the machine answers now). Fidelity (DFR) is excluded; it runs only when named.

## Old → new names (GPU video rows)

| id | was (card) | was (research, still accepted) | now |
|---|---|---|---|
| `comfyui\|ltx-2.5-text-image-to-video-v2` | LTX-2.5 22B Distilled · your GPU | LTX-2.5 local t2v/i2v | LTX-2.5 22B Distilled · Single-Stage · your GPU |
| `comfyui\|ltx-2.5-i2v-single-stage-distilled` | LTX-2.5 22B Distilled · your GPU | LTX-2.5 local i2v (single stage) | LTX-2.5 22B Distilled · Single-Stage (picture only) · your GPU |
| `comfyui\|ltx-2.5-two-stage-hires-v1` | (same) | LTX-2.5 local two-stage hi-res | LTX-2.5 22B Distilled · Two-Stage · your GPU |
| `comfyui\|ltx-2.5-lipsync-v1` | (same) | LTX-2.5 local lip-sync (A2V) | LTX-2.5 22B Distilled · Audio to Video · your GPU |
| `comfyui\|ltx-union-control-v2` | (same) | LTX-2.5 local Union Control | LTX-2.5 22B Distilled · IC-LoRA Union Control · your GPU |
| `comfyui\|ltx-motion-track-v2` | (same) | LTX-2.5 local Motion Track | LTX-2.5 22B Distilled · IC-LoRA Motion Track · your GPU |
| `comfyui\|ltx-reimagine-combined-v2` | (same) | LTX-2.5 local Reimagine (union+motion) | LTX-2.5 22B Distilled · Reimagine · your GPU |
| `comfyui\|ltx-ingredients` | (same) | LTX-2.5 local Ingredients | LTX-2.5 22B Distilled · Ingredients · your GPU |
| `comfyui\|ltx-2.5-dfr` | (same) | LTX 2.5 · Fidelity (DFR) | LTX 2.5 · Fidelity (DFR) · your GPU |

Pay-card / refusal words for GPU rows changed from "<research name> · your GPU" to the card name above.

Lock: `src/__tests__/engine-names-lock.test.ts` (LOCKS.md). A new door that turns words into an engine calls
`resolveEngine`; never a fifth per-door matcher.
