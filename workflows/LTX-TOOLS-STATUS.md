# LTX GPU tools — status (2026-11-11/12, rented A100 80 GB, RunPod, ComfyUI 0.41 behind the token gate)

## 2026-11-15 — maker length + builds (job maker-length-builds). NOTHING below has run on a GPU (no pod rented).
| Recipe / tool | What it is (source) | State |
|---|---|---|
| T2V / I2V / two-stage (+ drafts) · Length | Set seconds (template default 5 s @ 24) or Auto = core `LTXVDurationPredictor` + `ltx-2.5-duration-head-bf16` (built from the node docs — no official workflow wires it); the take says LTX's predicted seconds + the actual 8n+1 length | built, pod-checked (nodes on `/object_info`); not smoked |
| T2V / I2V / two-stage · Model build Dev | `ltx-2.5-22b-dev-transformer-bf16`, stage 1 = AlphaGen_Chunked_Full's sampler chain (LTXVScheduler + Euler) + ltx-pipelines 2.4+ guidance (CFG 3 / STG 1 / rescale 0.7 / modality 3, audio CFG 7), stage 2 = distilled LoRA 450; steps 20–50, CFG 2–5 (docs) | built, pod-checked; not smoked |
| `ltx-extend` · Extend (your GPU) | LTXVExtendSampler, node-docs defaults (80 new frames, overlap 16, strength 0.5, STGGuiderAdvanced at CFG 1) — built from node docs | grayed until a smoke PASSES |
| `ltx-long-shot` · Long Shot (your GPU) | LTXVLoopingSampler + MultiPromptProvider, node-docs defaults (tile 80 / overlap 24 / 0.5) — built from node docs; no sound | grayed until a smoke PASSES |
| `ltx-instant-shave` · Instant Shave | 2.5 generic V2V graph + 2.3 Instant-Shave card (catalog pairing) | grayed until a smoke PASSES |
| `ltx-cross-eyed` · Cross-Eyed | 2.3 V2V graph + 2.3 stack (adapter is 2.3-only) | grayed until a smoke PASSES |
| NOT built | Native HDR EXR I2V / EXR inpaint (needs the pod's converter + an EXR input + a clip mask painter); Motion Transfer (workflow not published); NVFP4 (Blackwell only) | — |

## 2026-11-14 — maker recipes (owner rule: "the default is how the manufacturer says it is")
Every LTX recipe now runs Lightricks' documented recipe by default and declares its documented settings (manifest
`settings`, user-choosable at the maker default; Prompt Enhance words read back from a PreviewAny). Built by
`scripts/ltx-recipes/maker/*.py`; lock `src/__tests__/maker-recipes-lock.test.ts`. **None of the graph changes below has
run on the GPU yet** (the pod was stopped for this job): the smoke columns further down describe the OLD graphs.

| Recipe | What changed (official source) |
|---|---|
| every LTX-2.5 recipe | Model build: BF16 reference stack by default, real INT8 trio on choice (docs workflow-asset-compatibility); the pod no longer fakes INT8 with links; CFG 1 (1–1.5) on every guider |
| Union Control / Reimagine | official stage 2 (latent ×2, Inplace 1.0, sigmas 0.909375…0), first frame = Inplace 1.0, VDA depth / Canny / DWPose (`controlType`), Prompt Enhance; size = the guide's (depth caps 960) ×2 — said before the run. Reimagine: the Motion-Track LoRA (not official) is gone |
| Motion Track (picture → video) | Inplace 0.7 on the 544 /64 picture, drawn paths → `points_store` in pixels, tracks preview = 2nd output, Prompt Enhance (on) |
| T2V / I2V | two-stage like the ComfyUI templates (final size in, stage 1 = half), Prompt Enhance on, template negative; single stage kept as `*-draft` |
| First-Last Frame | flf2v template: AddGuide 0 / −1 at 0.7, Euler Ancestral eta 0, scale-dimensions crop |
| two-stage hires / lip-sync / slow motion | final size in, `a/2` inside |
| Alpha Gen | mirror-pad /32 + crop back (no stretch), ≤ 1920×1088, ≤ 145 frames (refused above), prompt forced empty |
| SDR → HDR | official mirror pad + last-frame freeze ×7 / trim (every frame kept, exact W×H) |
| Deblur / Colorize / Decompress / Water / Clean Plate / Day to Night | card working size, card trigger as an editable setting (`{trigger}`), card fps by real resample (VHS force_rate), card frame limits refused before the run |
| Restore | card qHD tiles, aspect canvas in the 1920×1088 box, exact tail — never smaller than the clip |
| Refine Details / 4K | tile + output size settings (card 1024×576, 4K) |
| Reframe | no crop of the shot (multiple 1), short side ≤ 1088, frame rounded UP; Prompt Enhance (on) restored |
| Sound Effects (Foley) | trim to 8n+1 before VAEEncode, 544 proxy (training 960×544); STG 1.0 (maker): the pod pin's stg.py crash is patched in setup-pod.sh (LTX PR #580) |
| New Lines (Dub-It) | stage-1 size from the clip (no fixed 960×544) |
| NEW `ltx-2.3-t2a-foley` | sound effects from words = 2.3 T2A + Foley LoRA (docs rule); 2.5 T2A stays for voices |
| Motion Transfer | NOT built: the docs name `LTX-2.5_ICLoRA_Motion_Transfer_Distilled.json`, Lightricks has not published it (GitHub master tree + HF Lightricks models checked 2026-11-14) |

2026-11-12 correction: the LTX-2.3 text encoder `comfy_gemma_3_12B_it.safetensors` IS on the pod (listed by
`LTXAVTextEncoderLoader` with `ltx-2.3-22b-dev.safetensors`); the 2.3 rows below were re-done.

Every recipe = Lightricks' official graph, converted to API format by ComfyUI's own frontend on the pod
(`scripts/ltx-recipes/convert.mjs`), values set by `build.py`. Pod check = `/object_info` snapshot
(`ltx-pod-snapshot.json`). Smoke = through the app's own `submitWorkflowGraph` + `pollForCompletion`, output
downloaded via `/view` and ffprobed (`<recipe>/SMOKE.md`), mid frame looked at. Table in code: `src/lib/ltx-gpu-tools.ts`.
Lock: `src/__tests__/ltx-gpu-tools.test.ts`. Usage: every GPU job records $0 "your GPU time · <recipe>".

| Tool (clip menu) | Recipe id | Official graph | Pod check | Smoke (time, output) | Wired | Why not |
|---|---|---|---|---|---|---|
| 4K / 8K (Tiled Fusion) | `ltx-tiled-fusion-4k` | 2.5 V2V_TiledFusion_Native_4K_8K | ✅ | ✅ 1696 s · 1920×1080 → 3840×2176, 49 fr, 2.04 s, AAC kept (decode ~21 min of it); since LTX-4 a tail scales to exact **3840×2160** | ✅ menu + AD (`outputSize` FullHD/4K/8K; 8K not smoke-tested) | — |
| Alpha Matte (Alpha-Gen) | `ltx-alpha-gen` | 2.5 V2V_ICLoRA_Single_Stage + README tail | ✅ | ✅ 53 s · **ProRes 4444 yuva444p12le** .mov 768×384 + matte mp4 (1st smoke FAILED by eye: alpha inverted → fixed) | ✅ take = matte preview, `.mov` in the vault, export ships the `.mov` | — |
| Clean Plate | `ltx-clean-plate` | 2.5 V2V_ICLoRA_Single_Stage | ✅ | ✅ 58 s · 768×384, people removed | ✅ | — |
| Day to Night | `ltx-day-to-night` | 2.5 V2V_ICLoRA_Single_Stage | ✅ | ✅ 53 s · 768×384 night | ✅ | — |
| Slow Motion | `ltx-slow-motion` | HF LTX-2.5_I2V_Speed_Control_flow | ✅ | ✅ 136 s · still → 1920×1088, speed 0.5 (fixed 16:9 base) — NEW footage from the first frame | ❌ grayed on clips (owner 2026-11-12) | the owner wants the director's ACTUAL clip slowed; Lightricks' Slow-Motion LoRA is image-to-video only (HF card: "Modality: image-to-video", "Out of scope: arbitrary video restyling"; `--image` conditions only the opening frame) and Lightricks publishes no video retime recipe (ComfyUI-LTXVideo example_workflows + Lightricks HF models, checked 2026-11-12) |
| SDR to HDR | `ltx-sdr-to-hdr` | 2.5 HDR_workflows/ICLoRA_SDR_to_HDR_Distilled (official values kept: ACEScg, half_precision true) | ✅ (2026-11-12, after the lab moved both scene-emb files to models/embeddings/) | ✅ 380 s · 768×384 2 s → HLG BT.2020 10-bit preview (h264 High 10, yuv420p10le, arib-std-b67/bt2020, 49 fr) + **49 half-float ACEScg EXRs** 768×384 (max 5.59, 7 % above 1.0); looked at | ✅ menu + AD: preview = the take, EXR frames = ONE zip in the vault (`EXR frames key`), read back `exr16`; the export unzips them into `media/<clip>_EXR/` | — |
| SDR to HDR · **4K** (size choice on the same row) | `ltx-sdr-to-hdr-4k` | 2.5 HDR_workflows/V2V_TiledFusion_SDR_to_HDR (official values; + LTX-4 exact-size tail `T1` before the EXR writer and the preview) | ✅ | ✅ **1695 s (28 min)** · 1920×1080 2 s → HLG BT.2020 10-bit preview **3840×2160** (h264 High 10, yuv420p10le, arib-std-b67/bt2020, 49 fr) + **49 half-float ACEScg EXRs 3840×2160** (340 MB, ~7 MB/frame; max 4.08); looked at: same shot, no seams; detail = the source's (range, not detail) | ✅ menu: the SDR to HDR row shows "· Normal" and "· 4K" with each size before the click; AD: `runGpuTool tool=hdr outputSize=4K`; read back `exr16` at the exact 4K W×H | browser holds the whole EXR zip (~7 MB/frame: 2 s ≈ 340 MB) — long clips at 4K are heavy |
| (Upscale 4K, 2.3 x4) | `ltx-upscale-x4` | 2.3 ICLoRA_Pixel_Spatial_Upscaler | ✅ | ✅ 47 s · 192×96 → 768×384 — by eye: sharp, composition kept, details RE-INVENTED (paint, clothes, hats) at this tiny input | clip row `gpu-upscale-x4` (grayed: the 540p → 2160p check) | no free row: Upscale is a canvas card and "Make it 4K" runs the old `ltx-upscale-2x` — pointing either at x4 changes an existing row (owner's OK); needs a real 540p → 2160p check (beyond the ≤768 px smoke rule) |
| (Upscale x2, 2.5) | `ltx-upscale-x2` | 2.5 V2V_ICLoRA_Single_Stage | ✅ | ✅ 48 s · 384×192 → 768×384 | clip row `gpu-upscale-x2` (ready, 2026-11-15) | Upscale is a canvas card today; "4K / 8K" covers the menu |
| Relight | `ltx-relight` | HF LTX-2.3_Relight_ICLoRA_SingleStage_Distilled | ✅ | ✅ 106 s · 768×384 2 s, relit (softer, warmer side light; modest on a sunny source) | ✅ menu + AD | one light direction: the official ball (hard low sun from the right). The sphere node = pod's `SphereLightManualNode`, set by hand with the graph's values + baked ball (its server only decodes the browser-baked ball) |
| Restore | `ltx-restore` | 2.5 V2V_TiledFusion_Upscale (README) | ✅ | ✅ 361 s · crushed 768×384 → 1920×960 clean | ✅ | — |
| Colorize | `ltx-colorize` | 2.5 V2V_ICLoRA_Single_Stage | ✅ | ✅ 53 s · B/W → colour | ✅ | — |
| Deblur | `ltx-deblur` | 2.5 V2V_ICLoRA_Single_Stage | ✅ | ✅ 53 s · sharp | ✅ | — |
| Fix Compression | `ltx-decompress` | 2.5 V2V_ICLoRA_Single_Stage | ✅ | ✅ 52 s · blocks removed | recipe only | the row is an existing canvas card (not changed) |
| Refine Details | `ltx-refine-details` | 2.5 V2V_TiledFusion_Upscale | ✅ | ✅ 362 s · 768×384 → 1920×960 | clip row `gpu-refine` (grayed: frames not looked at yet) | the row is an existing canvas card (not changed) |
| Water | `ltx-water` | 2.5 V2V_ICLoRA_Single_Stage | ✅ | ✅ 53 s · bow wave/spray added (modest) | ✅ | — |
| Ingredients (shot engine "LTX-2.5 22B Distilled · Ingredients · your GPU", reference pictures) | `ltx-ingredients` | 2.5 ICLoRA_Ingredients_Single_Stage_Distilled (+ 2.5 LoRA per its card; sheet tail: ImageStitch ×2 → ResizeAndPadImage) | ✅ | ❌ FAIL by eye ×2 at 2 s (plays the sheet back); ✅ **PASS by eye** at 5 s (2026-11-12, 768×448, 121 fr, AAC, 215 s): Maya + Joe walk down Main Street (Maya borrows the place picture's raincoat — use an empty place) | ✅ engine row `comfyui\|ltx-ingredients` (text-to-video, minSec 5) + reference path | — |
| Layout to Render | `ltx-layout-to-render` | HF LTX-2.5_ICLoRA_Layout_To_Render | ✅ | ✅ 105 s · 1536×768, no sound (pipeline only) | ❌ grayed | needs a painted look-frame picker on a clip |
| Cinemagraph (from first frame) | `ltx-cinemagraph` | 2.5 T2V_I2V_Single_Stage_Distilled + `ltx-2.5-22b-lora-cinemagraph-0.9` (its HF card) | ✅ | ❌ **FAIL by eye** ×2 (2026-11-12, 2 s, 43 s / 55 s): boat still → boat + crew move; rainy-street still → the camera pushes in, the street shifts | ❌ grayed menu row | the card's 30 steps / guidance 4 / STG need a dev-model graph — not built |
| Remove or Replace (Inpaint) | `ltx-inpaint` (not built) | 2.3 / 2.5 Inpaint | — | not run | ❌ grayed | needs a mask painter for clips (the app paints masks on pictures only) |
| Reframe (Outpaint) | `ltx-outpaint-25` | 2.5 ICLoRA_Outpaint_Two_Stage (2.3 In/Outpaint IC-LoRA on the 2.5 base) | ✅ | ✅ 137 s · 512×384 → 704×384, edges painted, faint corner tint | ✅ menu + AD (16:9 around the clip; 2.39:1 if already wide) | the 2.3 graph (`ltx-outpaint`) also ran (53 s) but left coloured seam bands — recorded, not used |
| Sound Effects (Foley V2A 2.3) | `ltx-foley` | HF ltx-2.3-foley-v2a.json (already API) | ✅ | 1st ❌ pod error in the STG pass (`AttentionTensorContainer`) · 2nd ✅ 116 s, STG off, 2.01 s MP3, real sound (no music/voice) | ✅ menu + AD → a sound clip under the clip (re-run = new take) | internal nodes swapped for pod ones (see recipe notes); STG off until the lab fixes the pod's ComfyUI/LTXVideo mismatch; ≤169 frames (~7 s) |
| New Lines (Dub-It 2.3) | `ltx-dub-it` | 2.3 ICLoRA_DubIt_Two_Stage | ✅ | ✅ 48 s · 768×384 2 s, lips re-made, NEW speech (words not checked by ear) | ✅ menu (asks for the line) + AD (words required) | — |
| Instant-Shave / Cross-Eyed | — | — | — | skipped (owner: skip unless trivial) | ❌ | — |

Also found: the existing `ltx-upscale-2x` recipe (old "Make it 4K" on LTX takes) names int8 files that are NOT on this pod
(pod-snapshot ❌) — "4K / 8K (your GPU)" is the working path; the old row was left untouched (owner's OK needed).
2026-11-15 (draft-finish): since maker-recipes its default build is BF16 — every node + file of `ltx-upscale-2x` IS on the
pod list now. It is the "Finish in high quality" tool (`finish-hq`, LTX stage 2 on a Draft take); grayed until its first
smoke render of the CURRENT graph passes (`scripts/ltx-recipes/smoke.ts workflows/ltx-upscale-2x <a 960×544 draft>`).

## Shots on your GPU — fixes (2026-11-12, ltx-fixes job)

| Hole | Fix | Proof |
|---|---|---|
| LTX-1 exact size: asked 1280×704 → made 960×544 ("720p preset") | Your-GPU shots send the asked W×H (`gpuVideoPixels`: snapped to 32; two-stage to 64, base = half on the wire). The shot card's size rows on your GPU are pixels (1280×704, 1920×1088), the card/AD line says the made W×H before the run; a shot's exact pixels = `seg.size`. | unit: `ltx-gpu-tools.test.ts`; smoke `image-to-video/SMOKE.md` 2026-11-12: bridge-built inputs 1280×704 → **1280×704**, 1 s, 74 s |
| LTX-2: text-and-image LTX refused a start picture ("comfyui can't do image to video") | Two causes: the GPU's capability list is read async (a fresh server held only text-to-image) → a picked GPU now reads its recipes before the check (`routing.ts gpuRecipesRead`); and a text→video recipe with a `source_image` input now also counts as image→video. The picture goes with `use_image=true`. | unit: `ltx-gpu-tools.test.ts` (fails without either half); smoke `text-image-to-video/SMOKE.md` 2026-11-12: 1 s 768×384, first frame = the picture (SSIM 0.90) |
| LTX-4: Tiled Fusion "4K" = 3840×2176 | The graph stretches the source to a /32 canvas; a lanczos tail `T1` (built by `build.py`) scales the decoded frames back to the exact size the app sends (`tiledOutputSize`): 1920×1080 → **3840×2160** (4K) / **7680×4320** (8K). Menu row, run toast and AD say the real size. | unit: `ltx-gpu-tools.test.ts`; tail pod-check (same nodes, 768×416 → 768×384, 17 s) in `ltx-tiled-fusion-4k/SMOKE.md`. Full 4K not re-run (28 min); 8K never smoke-tested |
| Ingredients (owner: "bring the characters into the location") | Lightricks' graph converted on the pod; the 1–3 Story Bible pictures the shot's @names send (by Bible id, the existing reference path) become one sheet grid on black in the graph; words in the LoRA card's format. The GPU's recipe declares `referenceImages`, so `videoReferencePlan` (shot card box + AD) offers it like any reference engine; uploads are now named by role (several pictures in one job overwrote each other — also first+last frame). | pod ✅; smoke ❌ by eye at 2 s (plays the sheet back) — card needs ≥ 121 frames; the 5 s smoke (2026-11-12) ✅ by eye → engine row `comfyui|ltx-ingredients` (minSec 5); the AD's video shelf made room by tightening its repeated words |
| Cinemagraph (item 5) | Lightricks has a Cinemagraph LoRA + names its official T2V/I2V graph → recipe `ltx-cinemagraph` built the same way (LoRA added, enhancer off so the `CINEMAGRAPH_MOTION` trigger survives), menu row "Cinemagraph (your GPU)" from the first frame. | pod ✅; smoke ❌ by eye twice — grayed with that reason |

## LTX GPU tools are full AD citizens (2026-11-12, ltx-honesty job)
Every tool above is listed to the AD from the ONE table (`listGpuTools`; the shelves name them), has a skill page
(gpu-finishing / gpu-change / gpu-repair / gpu-motion / gpu-sound), says the W×H + length it makes on the menu row and
the ask card BEFORE the click, and is read back per kind from the SAVED file (W×H + length; exact 3840×2160 / 7680×4320;
ProRes alpha plane; 16-bit EXR; sound stream) — a mismatch fails typed `wrong-output`. A new take = a new random seed
(recorded as `Seed` on the take; LTX-7). After a reload, `checkClipTakes` reads each take from the vault (LTX-8).
The LTX-2.3 rows (ltx-23 merge, 2026-11-12) are in the same table: Relight / Reframe read back W×H + length; New Lines
reads back a sound stream in the new take; Sound Effects reads back the saved MP3's sound stream + length (it has no W×H)
before it is placed as a sound clip under the video clip.

User LoRA on your GPU (2026-11-12): the shot card's Style LoRA slot (GPU's `storytown/` + `LTX/` LoRAs + strength) reaches
the picture/text-to-video recipes' `LoraLoaderModelOnly` (node 9500, after the model loader). Smoke: 1 s 512×288, seed 7,
blank vs `storytown/train-20261112-011704-44810e-step50.safetensors` at 1.0 → frames differ (SSIM 0.88) — it loads and acts
(`workflows/text-image-to-video/SMOKE.md`).

## SDR to HDR (2026-11-12, ltx-hdr job)
The lab put `ltx-2.5-22b-ic-lora-sdr-to-hdr-scene-emb.safetensors` (+ the 2.3 one) in `models/embeddings/`; the official
graph was re-converted on the pod (identical to the earlier conversion), pod-checked ✅ and smoked ✅ (`ltx-sdr-to-hdr/SMOKE.md`).
The EXR frames are not in ComfyUI's history: the app fetches `frame_00000.exr …` by name from the run's own folder,
zips them as ONE take file (application/zip) and keeps the HLG mp4 as the viewable take. Read-back `exr16`: the saved zip
is opened, every EXR header read — ≥1 frame, all 16-bit half, the preview's W×H, the clip's frame count (8k+1) — before
the take lands; the AD's landing check and `checkClipTakes` read the same zip. Lock: `ltx-gpu-tools.test.ts`.


## SDR to HDR · 4K + Slow Motion (2026-11-12, ltx-4khdr-slowmo job)
- **4K HDR**: Lightricks' official Tiled Fusion SDR→HDR graph, converted earlier, now smoked for real on the A100: PASS in
  1695 s, exact 3840×2160 (the LTX-4 tail `T1` scales the 3840×2176 canvas on the ACEScct frames before BOTH outputs), 49
  16-bit half EXRs + HLG preview. Wired as the 4K size choice of the SAME SDR to HDR row (`at4k` in the one table,
  `gpuToolSized`); a size other than Normal / 4K on that row is refused, never swapped. Lock: `ltx-gpu-tools.test.ts`.
- **Slow Motion**: grayed on clips. Lightricks' Slow-Motion LoRA is image-to-video only (HF card) and Lightricks has no video
  retime recipe — the tool made NEW footage from the first frame, not the clip slowed. Reason on the row + to the AD.
