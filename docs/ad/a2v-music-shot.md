# Music + first frame + LoRA → video (LTX-2.5 audio-to-video on your GPU)

Owner goal (Klotho, 2026-11-19): the director's music clip + a first-frame picture (conductor / musicians) + the
trained orchestra LoRA → Lightricks' official Audio-to-Video graph on the user's GPU pod.
Lightricks: "You supply an audio clip — music, speech, or ambience — and the workflow holds it fixed while generating
video whose motion and pacing follow the sound. An optional first-frame image sets the opening shot."
(https://docs.ltx.io/open-source-model/usage-guides/audio-to-video). Recipe: `workflows/video-lipsync-ltx25`
(id `ltx-2.5-lipsync-v1`, kept for saved cards), official file `2.5/LTX-2.5_A2V_Two_Stage_Distilled.json`.

## Doors (who can start it)
| Door | Button | AD | Path |
|---|---|---|---|
| **Shot from sound** (the Klotho shot) | Muybridge shot, job "Audio to Video", engine "LTX-2.5 … Audio to Video · your GPU", First frame, Style LoRA slot | `makeSegment` / `generateVideo` (job audio-to-video, `styleLora`) → `placeAndMake` → the SAME shot runner; LoRA via `setShotStyleLora` (the slot's own write) | `use-segment-runner` → `/api/generate-video` → `routeVideo` → Studio Bridge `route()` → `manifests/comfyui.ts buildRecipeInputs` → `submitWorkflowGraph` |
| **Lip-sync** (voice → talking picture) | Muybridge lip-sync (`lipSync`, performance-actions) | `adLipsync` (ad-media) → the same `lipSync` | `/api/route-lipsync` → `routeLipsync` → `comfyLipsync` (`lipsyncRecipeInputs`) → `submitWorkflowGraph` |

## Readers (shot → the recipe's roles) — before this change they differed
| Role | Shot door (`buildRecipeInputs`) | Lip-sync door (`lipsyncRecipeInputs`) |
|---|---|---|
| `driving_audio` (the music) | **never sent** → "Missing required input" | the voice |
| `source_image` (first frame) | `firstFrame` | the portrait |
| `duration` | the sound's length, NOT on LTX's 8n+1 frame grid | `ltxSeconds(length)` |
| `prompt` | the shot's words | none (and the manifest marked it required → refused) |
| `style_lora` / `lora_strength` | the shot's Style LoRA — but the recipe had no LoRA node, so it was dropped silently | none (no LoRA picker on lip-sync) |
| audio upload | — | `submitWorkflowGraph` uploaded only image/video; a sound went in as a raw URL |

## Now ONE function
- `a2vRecipeInputs` (`src/lib/ai/a2v-recipe-inputs.ts`) = sound + picture + length → `driving_audio`, `source_image`,
  `duration` (LTX length). `lipsyncRecipeInputs` IS it; `buildRecipeInputs` calls it for every `audio-to-video` shot.
- Style LoRA stays the ONE existing mapping in `buildRecipeInputs` (roles `style_lora` + `lora_strength`); the A2V
  recipe now declares those roles on node `9500` LoraLoaderModelOnly (same as text/image-to-video), after the model
  loader and feeding BOTH stage guiders. Unset = `lora_blank.safetensors` at 0 (no style).
- The LoRA list: Training Studio "install on the pod" lands in `loras/storytown/` (`gpu-pod/gate/train_api.py`), the
  slot lists `storytown/` + `LTX/` (`style-lora.ts isStyleLoraFile`).
- `submitWorkflowGraph` uploads `audio` inputs like pictures (ComfyUI `/upload/image` stores any file in input/;
  `LoadAudio` lists it).
- The recipe's prompt is optional: the lip-sync door keeps the graph's own talking-head words; a shot sends its own.

## Not built (said plainly)
- Ingredients + A2V (not an official Lightricks path) — a side try on the GPU rental.
- No-picture A2V: the docs make the first frame optional; this recipe always opens on a picture (its
  `makerDifferences`). A shot from sound on the GPU without a First frame is refused loudly.
- Never run on a GPU in this change (no paid calls): proven by graph tests only.
