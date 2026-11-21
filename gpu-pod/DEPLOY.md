# DEPLOY.md: StoryTown on a rented cloud GPU (the one how-to)

**What this is:** how to take a freshly rented GPU pod to "StoryTown renders on it" with **one command**.
It is written so that 2026-10-18 never repeats: 4 hours, the LTX install redone ~6 times, while the same
recipes already ran on the 3090.

| File | What it is | Who edits it |
|---|---|---|
| `STATE.md` (local, git-ignored) | **Live status**: the current pod, what is installed, last check. **Read it first. Never reinstall what it lists; verify it with `./connect.sh check`.** | Render Dev, after every change |
| **`DEPLOY.md`** (this file) | **How to deploy**, what gets installed, the traps | Render Dev |
| [`DEPLOY-files.md`](DEPLOY-files.md) | Every model file installed: name, HF repo, size, folder, which app recipe uses it | **Generated** by `./connect.sh table`. Never type it by hand |
| [`README.md`](README.md) | The toolkit: prices, persistent disk, what each script does | Render Dev |
| [`test-plan.md`](test-plan.md) | What to render once the pod is up | Render Dev / AD-learning |
| Sources merged here | [handoff 2026-10-18](../handoff-cloud-gpu-2026-10-18.md) · [rental runbook](../../.hermes/profiles/headdev/skills/storytown/storytown-render-box/references/cloud-gpu-rental-runbook.md) | (history; don't edit) |

Only Render Dev touches the pod. Renting or stopping it needs **Alejandro's OK** (it bills by the hour).

---

## 0. Tomorrow's restart (pod #1 → pod #2): exact checklist

The kit was diffed against the live pod #1 before it stopped (snapshot: [`_snapshots/2026-10-18-final/`](_snapshots/2026-10-18-final/),
check output `connect-check.txt` in the same folder). On 2026-10-18 at 23:25 EDT every row was ✅:
ComfyUI fc04da91, 10/10 node packs at pinned commits, 55/55 LTX files, DepthCrafter weights, **197/197 Python packages = `pod-lock.txt`**,
no example.png, and 10/10 app LTX recipes. `check-hf-access.sh` says 55 OK, 0 need a click.

**Target: ~1 hour from "rent" to "first render".**

| # | Do this | Who | Expect | Done when |
|---|---|---|---|---|
| 1 | Prime Intellect web UI: rent **1× A100 80 GB** (H100 80 GB is OK), Ubuntu + CUDA 12, **disk 350 GB** (pod #1 had 120 GB root + volume and overflowed onto root) | Alejandro (OK + click) | 2–5 min to ACTIVE | `prime pods list` shows ACTIVE |
| 2 | `cd ~/StoryTown/gpu-pod && ./check-hf-access.sh` | Render Dev | 10 s | `55 OK, 0 need a click` (if not: Alejandro clicks "Agree and access" on the listed repos) |
| 3 | `./connect.sh up <new-pod-id>` (leave the window open: it ends as the tunnel) | Render Dev | **35–55 min** total: venv + torch + nodes + `pod-lock.txt` ~8–12 min, DepthCrafter/SVD ~1 min, LTX package ~233 GB at the measured ~350 MB/s ≈ 12 min best case, 25–40 min realistic | It prints the table and `READY: all checks passed.` |
| 4 | Any ❌ row: fix only that row (usually `./connect.sh package` for a short file), then `./connect.sh check` | Render Dev | 0–10 min | every row ✅, `10/10 recipes ready` |
| 5 | Update `STATE.md`: new pod id, host/port, check time, the table | Render Dev | 2 min | saved |
| 6 | Laptop: `npm run dev` → http://localhost:3000 → **Settings → Cloud GPU = `http://localhost:8188`** | whoever renders | 1 min | app shows the GPU online |
| 7 | One smoke render: Image-to-Video, short, 720p (no example image) | Render Dev | ~2–3 min incl. first model load | a real mp4 under `output/storytown/…` |

What is in the scripts since the diff (were not before):
- `pod-lock.txt` = pod #1's exact pip freeze (minus torch). `setup-pod.sh` installs it with `--no-deps` as its last Python step, because the
  proven env is not resolver-clean (albumentationsx wants albucore 0.2.21, the pod runs 0.0.24 and works). `connect.sh` copies the lock to the pod.
- `pod-check.sh` has a **"Python pkgs = pod-lock.txt"** row (read-only diff of `uv pip freeze`).
- Relight's requirements now install under the torch constraints too.

Not reproduced, on purpose: the hand-made test files in `ComfyUI/input/` (FluxMachine_00013_.png, last.png, source.mp4, …) and
`user/default/` (UI settings, saved UI workflows). No recipe depends on them (`recipe-check.py --static`: 25/25 recipes with no default media).
Copies are kept in the snapshot folder (`input-by-hand/`, `user-default/`) if a test needs one.

> ⚠️ **Unproven: a fresh-pod run.** Every piece was checked against the live pod, which was built by hand plus these scripts. `setup-pod.sh`
> and `install-ltx-package.sh` have **never run start-to-finish on an empty pod**. Expect step 3 to be where surprises appear (e.g. a node's
> requirements pulling a package `pod-lock.txt` then pins back down). Budget +15 min for that. If `up` stops, read the last 30 lines and
> fix forward. Do not start over: every stage skips what is already present.

## 0b. Every LTX tool in the app: what each button is (inventory, app v1.67, 2026-10-18)

One line per tool: **button**, where it is, and what it does in film words. The ✅/❌ "proven by clicking" results are in §5.

| # | Button (where) | Recipe on the pod | What it does, in film words |
|---|---|---|---|
| 1 | **Make it**, engine "LTX-2.5 local t2v/i2v" (Develop → shot/segment card → Properties → Model) | `text-image-to-video` | Type what happens and get a shot with sound. Give it a picture and the shot starts on that picture. |
| 2 | **Generate** on the Output card in Muybridge (Develop → node graph, one keyframe wired in), engine ComfyUI/LTX | `image-to-video` (single-stage Distilled) | The **draft**: animates your approved still into a moving shot, fast. Step 1 of the two-step workflow (§6). |
| 3 | **Make it**, engine "LTX-2.5 local two-stage hi-res" | `video-two-stage-hires` | Same as #1, but draws a small version and then sharpens it to 2× in the same render. Slower, cleaner. |
| 4 | **Generate** on the Output card with **two** keyframes wired in (first + last), or Make it on a "First + last frame" shot | `first-last-frame` | You give the first and the last picture; LTX invents the move between them. Like a keyframed camera/action move. |
| 5 | **Make it** on a **Sound** shot (sound effect / music / speech), or the scene audio lane | `video-audio-t2a` | Describe a sound ("rain on a tin roof") and get the audio clip. LTX's own audio model. |
| 6 | **Make it**, engine "LTX-2.5 local lip-sync (A2V)" on an audio-to-video shot | `video-lipsync-ltx25` | Give it a face picture plus a voice track; the face talks along with that voice. |
| 7 | Engine "LTX-2.5 local Motion Track" (Properties → Model, image-to-video shot) | `video-motion-track` | Take the movement from a reference clip (how a body or camera moves) and apply it to your own picture. |
| 8 | **Reimagine** (clip menu ⋯ on a video take, "Change it" group) | `video-reimagine-combined` | Keep the actor's performance, the blocking and the camera move; change who they are or what the world looks like. |
| 9 | Engine "LTX-2.5 local Union Control" (video-to-video shot) | `video-union-control` | Reshoot a clip from its skeleton: depth, pose or edges of the old clip drive a brand-new look. Same composition, new image. |
| 10 | **Upscale 2x (LTX)** (Output card / take menu, only on takes LTX made) | `ltx-upscale-2x` | The **finish**: sends the chosen take back through LTX's second pass. Same shot, same timing, twice the size (1080p → 4K). Step 2 of §6. NOT the generic "Upscale". |
| — | **Cinematographer** 🎬 (Writer's Room shot list and storyboard, on a scene) | *no render* | A planning helper, not a renderer. It proposes **Size · Angle · Lens** for every shot of a scene (wide / medium / close; eye-level / low / high; 24–85 mm) and writes only the shots you tick. Those choices then go into the shot's prompt. Runs in the browser and costs nothing. |
| — | **Camera motion** (shot Properties → Camera; Muybridge Motion) | *rides on #1–#4* | Dolly in, jib up, static, etc. On LTX-local it travels as words in the prompt. Only the paid LTX API has a real camera-motion parameter. |
| — | **Style LoRA** (Output card → Advanced → Style LoRA) | `image-to-video`, `first-last-frame` | Puts a look LoRA on the draft at strength 0.8. "None" sends a blank LoRA at 0. |
| — | IC-LoRAs (HDR, Relight, Restore, Day-to-Night, Clean Plate, Deblur, Colorize, …) | *no app recipe yet* | Installed on the pod. The clip-menu buttons exist but are greyed out (`wired: false`). Recipes are coming on cards t_dadedc4e and t_af03d394. |

Clip-menu buttons with no LTX path today (`wired:false` in `src/lib/clip-tools.ts`): Retake a Part, Extend, Replace Character, Relight, Day to Night, Remove or Replace, Clean Plate, Water, Layout to Render, Reframe, Upscale (generic), SDR to HDR, Refine Details, Matte, Restore, Colorize, Deblur, Fix Compression, Lip-Sync (clip menu), New Lines, Sound Effects.

## 1. Fresh pod in one command

| # | Step | Who | Time |
|---|---|---|---|
| 1 | Rent in the Prime Intellect web UI: **1× A100 80 GB** (or H100 80 GB), Ubuntu + CUDA 12 image, **disk 350 GB** (the package is 250 GB; 250 GB disk is too small once the venv + outputs land). Prices: [README → Prices](README.md#prices-today-snapshot-2026-10-16-1838-edt-1-gpu) | Alejandro (OK + click) | ~2 min |
| 2 | Once per laptop: save a Hugging Face token to `~/.cache/huggingface/token` (chmod 600). It is never printed and never stored on the pod; it travels over ssh stdin only during setup. | Alejandro, once | — |
| 3 | `cd gpu-pod && ./connect.sh up <pod-id>` | Render Dev | see below |
| 4 | App: `npm run dev` (must be **http://localhost:3000**, the CORS origin) → **Settings → Cloud GPU = `http://localhost:8188`** | whoever renders | 1 min |
| 5 | When done: `./stop.sh` (with Alejandro's OK). Closing the tunnel does **not** stop billing. | Render Dev | — |

What `./connect.sh up` does (reviewed 2026-10-18 against `connect.sh`, matches this table):

| Stage | Script | What it does | Safe to re-run? |
|---|---|---|---|
| setup | `setup-pod.sh` | ComfyUI at a pinned commit, Python 3.12 venv made with **uv**, torch 2.11 cu128 held by a constraints file, all node packs at pinned commits (§2), CORS `http://localhost:3000`, listen on 127.0.0.1:8188 only, DepthCrafter weights (pinned revisions), official LTX-2.5 templates | Yes. Skips what is present |
| package | `install-ltx-package.sh` (+ `check-hf-access.sh` first) | Every file in [`ltx-package.tsv`](ltx-package.tsv), size-checked, 4 at a time, plus the **app file-name stand-ins** (§3) | Yes. Only fetches missing files |
| check | `pod-check.sh` + `recipe-check.py` | The read-only ✅/❌ table (§4), including **every app recipe** checked against the live ComfyUI | Yes. Read-only |
| tunnel | ssh `-L 8188` | Laptop `localhost:8188` → pod `127.0.0.1:8188`. Leave the window open | Yes |

If anything is ❌, `up` still opens the tunnel and prints the table; fix the ❌ row, then `./connect.sh check`.
Other commands: `./connect.sh check` (read-only), `./connect.sh package` (repair files), `./connect.sh table` (regenerate DEPLOY-files.md), `./connect.sh tunnel`.

**Timings measured on pod #1:** the model downloads ran at roughly **350 MB/s** from Hugging Face on the pod
(DepthCrafter + SVD-xt, 7.1 GB, took 20 s), so the 250 GB package is bandwidth-bound in tens of minutes, not hours.
The 4 hours on 2026-10-18 went into the traps in §7, not downloading.

## 2. Software installed (pinned)

Values below are what the live pod reports in `./connect.sh check` (2026-10-18). The pins live in `setup-pod.sh`.

| Piece | Pin / version | Why it matters |
|---|---|---|
| GPU / driver | NVIDIA A100-SXM4-80GB, driver 595.91.07 | 80 GB fits the 22B bf16 files; no int8 needed |
| ComfyUI | v0.41.0 @ `fc04da91` | LTX-2.5 nodes need ≥ this |
| Python / torch | 3.12.15 / torch 2.11.0+cu128 | Held by `/workspace/storytown/torch-constraints.txt`; no node pack may swap torch |
| ComfyUI-LTXVideo | `44c8a36` | Lightricks' LTX nodes |
| ComfyUI-KJNodes | `17195fc` | Used by the official LTX graphs (was missing on day 1) |
| ComfyUI_essentials | `9d9f4be` | Same (was missing on day 1) |
| ComfyUI-VideoHelperSuite | `4d907be` | Video load/save |
| comfyui_controlnet_aux | `a587a4c` | Pose / depth preprocessors (DWPose weights in its `ckpts/`) |
| ComfyUI-Video-Depth-Anything | `a0db08e` | Depth for control recipes |
| **ComfyMath** | `c0117722` ([evanspearman/ComfyMath](https://github.com/evanspearman/ComfyMath)) | `CM_FloatToInt` in motion-track / union-control / reimagine-combined. **Installed 2026-10-18** |
| **ComfyUI-DepthCrafter-Nodes** | `f469414d` ([akatz-ai](https://github.com/akatz-ai/ComfyUI-DepthCrafter-Nodes)) | Video depth for union-control / reimagine-combined. **Installed 2026-10-18** |
| DepthCrafter weights | `tencent/DepthCrafter` @ `c1a22b53` + `stabilityai/stable-video-diffusion-img2vid-xt` @ `9e439095` (fp16 files only), in `models/depthcrafter/` | Pre-fetched so the node never downloads on first render |
| Sphere-Light-Render-ComfyUI | `cc89da6` ([eric-venti-seeds](https://github.com/eric-venti-seeds/Sphere-Light-Render-ComfyUI)) | LTX-2.3 Relight |
| ComfyUI-Manager | `4d3bed4b` | Convenience only |

## 3. Model files installed: the complete LTX engine

**Full table: [`DEPLOY-files.md`](DEPLOY-files.md)**, generated from `ltx-package.tsv` + the app's
`workflows/*/workflow.json`+`manifest.json` (origin/main) + the pod's real file sizes. Regenerate with `./connect.sh table`.
Today it says: **57 / 57 needed files on the pod, 250 GB** (the 55 package files + the 2 DepthCrafter weight folders).

In short:

| Group | What | On pod |
|---|---|---|
| LTX-2.5 core | 22B **Distilled** and **Dev** transformers (bf16), video + audio VAE, Gemma 4 12B text encoder, distilled LoRA, spatial upscaler x2, the small Gemma 4 prompt writer | ✅ |
| LTX-2.5 tools | IC-LoRAs: SDR-to-HDR, Alpha-Gen, Layout-to-Render, Refine-Details, Restore, Pixel Upscaler, **Clean Plate**, Colorization, Day-to-Night, Deblur, Decompression, Ingredients, Water-Simulation; LoRAs: Cinemagraph, Slow-Motion | ✅ all |
| LTX-2.3 (OK'd for the rented GPU only) | 22B Dev + distilled LoRA, Gemma 3 encoder, and the 2.3-only tools: Relight, Dub-It, Foley (V2A), Instant-Shave, Cross-Eyed, In/Outpainting, Union-Control, Motion-Track-Control, HDR, Pixel Upscaler x2/x4, Deblur, Ingredients, **Clean Plate**, Day-to-Night, Colorization, Decompression, Water-Simulation, Cinemagraph | ✅ all |
| DepthCrafter | UNet + SVD-xt fp16 base | ✅ |

**IC-LoRAs: complete.** Every Lightricks IC-LoRA for the 22B models on Hugging Face (2.5 and 2.3) is in the package
and on the pod (checked against the HF model list on 2026-10-18). **LTX-2.3 Clean Plate** was the last one: its
"Agree and access" page is now accepted on the owner's Hugging Face account, and it was installed 2026-10-18. The older
LTX-Video 13B and LTX-2 19B IC-LoRAs belong to other base models and do not apply.

**App file-name stand-ins.** The app's recipes were written on the 3090 and ask for its int8 file names. On the
A100, `install-ltx-package.sh` links those names to the real bf16 files (same model, better precision). It never
overwrites a real file:

| App asks for | Pod gives it |
|---|---|
| `diffusion_models/ltx-2.5-22b-distilled-transformer-comfy-int8-convrot.safetensors` | `ltx-2.5-22b-distilled-transformer-bf16.safetensors` |
| `text_encoders/gemma4-12b-with-proj-ltx-2.5-comfy-int8-convrot.safetensors` | `gemma4-12b-with-proj-ltx-2.5-bf16.safetensors` |
| `loras/lora_blank.safetensors` | `ltx-2.5-22b-ic-lora-clean-plate-1.0.safetensors` (loaded at strength 0.0, a placeholder slot) |

## 4. The ready check (`./connect.sh check`)

Read-only. Every row is ✅ or ❌. The **App recipes** row ships the app's `workflows/` (origin/main of
`~/GitHub/story-town`) to the pod and checks each recipe's node types and model dropdowns against the live
ComfyUI `/object_info`, so a `value_not_in_list` error is caught here instead of at render time.

Output on 2026-10-18 (pod `4f3d1d1d…`, after the ComfyMath + DepthCrafter + Clean Plate installs):

```
✅ GPU                                  NVIDIA A100-SXM4-80GB, 81920 MiB, 425 MiB, 595.91.07
✅ ComfyUI folder                       /workspace/storytown/ComfyUI @ fc04da91
✅ ComfyUI running                      v0.41.0 · py 3.12.15 · torch 2.11.0+cu128
✅ CORS                                 http://localhost:3000
✅ Listens pod-local only               127.0.0.1:8188
✅ Queue                                0 running, 0 waiting
✅ node: ComfyUI-LTXVideo … ComfyUI-Manager   (10 packs, pins as §2)
✅ LTX package                          55 / 55 files
✅ DepthCrafter weights                 models/depthcrafter
   ✅ recipe first-last-frame … video-union-control   (10 rows)
   10/10 recipes ready
✅ App recipes                          all 10 recipes ready

READY: all checks passed.
```

## 5. App recipes on this pod

"Files ready" = `recipe-check.py`: every node and model file the recipe names exists on the pod.
"Renders" = proven end-to-end through the app. **That column comes from the AD-learning bot's tool tests
(t_9458716c / t_ab977fc8), not from this doc. Pending until they comment.**

| Recipe (`workflows/…`) | App capability | Extra files beyond the LTX-2.5 core | Files ready | Renders through the app |
|---|---|---|---|---|
| first-last-frame | keyframed-start-end | — | ✅ | pending t_9458716c |
| image-to-video | image-to-video | — | ✅ | pending (a test clip exists, see §8) |
| ltx-upscale-2x | video-upscale-ltx ("Upscale 2x (LTX)", the 4K finish, §6) | spatial upscaler x2 | ✅ | recipe graph proven (clip E, §6); in-app button pending |
| text-image-to-video | text-to-video | — | ✅ | pending |
| video-audio-t2a | text-to-audio | — | ✅ | pending |
| video-lipsync-ltx25 | video-lipsync | spatial upscaler x2 | ✅ | pending |
| video-motion-track | video-motion-track | 2.3 Motion-Track IC-LoRA, ComfyMath | ✅ | pending |
| video-reimagine-combined | video-reimagine-combined | 2.3 Motion-Track + Union IC-LoRAs, ComfyMath, DepthCrafter | ✅ | pending |
| video-two-stage-hires | text-to-video | spatial upscaler x2 | ✅ | pending |
| video-union-control | video-union-control | 2.3 Union IC-LoRA, upscaler x2, ComfyMath, DepthCrafter | ✅ | pending |

**Sweep 2026-10-18 (t_9458716c, A100 80 GB, seed 42, all 5 s / 121 frames; files in `render-tests/ltx-app-sweep-2026-10-18/`).**
- **App column (Shot Properties → Make it, Model "LTX 2.5 · your GPU"): ❌ for every tool.** `POST /api/generate-video` 502: "The picked engine (comfyui-ltx) can't do text to video. Pick another model." (`studio-bridge/routing.ts:278`). No job reaches the pod, and nothing is charged.
  - Fix request (Axon): add `'comfyui-ltx': 'comfyui'` to `LEGACY_TO_BRIDGE_ID` in `src/lib/ai/video-router.ts`.
- **Recipe column:** the app's own recipe graph, submitted straight to the pod, each run proven in `/history`.

| # | Tool | Button | What it does | Model | Recipe-direct | Time | App |
|---|---|---|---|---|---|---|---|
| 01 | text-image-to-video | Make it (T2V) | prompt → clip | 22B Distilled | ✅ 1920×1088 | 291 s | ❌ 502 |
| 02 | image-to-video | Make it (I2V) | still → clip | 22B Distilled | ✅ 1920×1088 | 112 s | ❌ 502 |
| 03 | video-two-stage-hires | Make it, hires | draft + upscale in one render | Dev + Distilled | ✅ 1920×1088 | 436 s | ❌ 502 |
| 04 | first-last-frame | Start/End frames | clip between two stills | 22B Distilled | ✅ 1920×1088 | 118 s | ❌ 502 |
| 05 | video-audio-t2a | Make sound | prompt → audio | 22B Distilled | ✅ 5 s audio | 5 s | ❌ 502 |
| 06 | video-lipsync-ltx25 | Lip sync | face + audio → talking clip | 22B Distilled | ✅ 1920×1088 | 437 s | ❌ 502 |
| 07 / 07b | video-motion-track | Motion track | image + drawn tracks → steered clip | 22B Distilled + 2.3 MT IC-LoRA | ✅ 960×512 (07b with 2 tracks) | 35 / 43 s | ❌ 502 |
| 08 | video-reimagine-combined | Reimagine | restyle a clip, keep its motion | Distilled + MT/Union IC-LoRAs | ✅ | 119 s | ❌ 502 |
| 09 | video-union-control | Union control ("cinematographer": depth/pose/edge guided) | new clip following a source's structure | Distilled + Union IC-LoRA | ✅ | 86 s | ❌ 502 |
| 10 | ltx-upscale-2x | Upscale 2x (LTX) | 4K finish of a take (§6) | Distilled + upscaler x2 | ✅ 3840×2176 | 370 s | ❌ (take-menu button + 502) |
| 11–12 | Dev draft → upscale 2x | — | §6 | 22B Dev bf16 | ✅ 1080p → 4K | 727 + 416 s | — |
| IC | IC-LoRAs (Clean Plate, colorization, deblur, …) | no app recipe | v2v effects | Distilled + IC-LoRA | Clean Plate ✅ 245 s, colorization ✅; rest running (batch2) | — | n/a |

The other IC-LoRAs (HDR, Relight, Restore, Dub-It, …) are installed but have **no app recipe yet**. They run from
ComfyUI's own graphs until the app gets recipes for them.

## 6. LTX is two steps: draft fast, then finish the chosen take in 4K

Alejandro's core LTX workflow (2026-10-18; full note: [ltx-two-step-workflow.md](../../.hermes/profiles/headdev/skills/storytown/storytown-render-box/references/ltx-two-step-workflow.md)).
The pod must serve **both** steps.

| Step | What | Recipe / button | Model | Size |
|---|---|---|---|---|
| 1. Draft | Render shots fast and cheap; pick the take you like | the normal LTX recipes (§5), single stage | LTX-2.5 22B **Distilled**, 8 steps | **≤ 1080p** (1280×704 or 1920×1088) |
| 2. Finish | Send the ONE chosen take back through LTX's own second pass: encode into LTX latent space → Lightricks latent spatial upscaler x2 → re-sample ~3 steps. Same framing, motion, timing and sound; more detail | `workflows/ltx-upscale-2x`, button **"Upscale 2x (LTX)"**, capability `video-upscale-ltx` | Distilled + `ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0` | **1920×1088 → 3840×2176 (4K)**; 1280×704 → 2560×1408 |

Rules:
- **"Upscale 2x (LTX)" is NOT the app's generic Finish → Upscale** (a pixel upscaler). They are two different tools; never merge or rename one as the other. It works only on takes LTX made on the GPU.
- Don't draft in 4K. It wastes time and GPU money; 4K is the finish step.
- Re-rendering the prompt at a bigger size is a **new take**, not the same one. Use the finish pass.
- `video-two-stage-hires` does both steps in one render. Useful, but it doesn't replace draft → pick → finish.
- On 2026-10-18 the app's finish-pass code (`loadTakeAsDataUri`, `advanced.upscaleFrom`) was on local `feat/ad-recorder`, not `main`. Any merge must keep it.
- Needs ~80 GB for a 4K result: A100/H100 80 GB. A 24 GB card can only finish 720p takes (→ 1440p).

**Proof of the pair on this pod (A100 80 GB, 2026-10-18, seed 42; ffprobe on the real files in
`~/StoryTown/render-tests/2026-10-18_seed-and-ltx-upscale/`):**

| Clip | Step | ffprobe: size · frames @ fps · audio | Render time |
|---|---|---|---|
| `C_same-seed-bigger-size_1080p_…_153s.mp4` | 1. Draft (Distilled, 8 steps) | 1920×1088 · 121 @ 24 · aac | 153 s |
| `D_C-upscaled-by-LTX-x2_4K_…_612s.mp4` | 2. Finish of **C** (latent upscaler x2, 3 steps) | **3840×2176** · 121 @ 24 · aac | 612 s |
| `A_draft_720p_…_234s.mp4` | 1. Draft | 1280×704 · 121 @ 24 · aac | 234 s (incl. first model load) |
| `E_app-recipe_upscale2x_from-A-720p_…_350s.mp4` | 2. Finish of **A**, using the app's own `ltx-upscale-2x` recipe graph | **2560×1408** · 121 @ 24 · aac | 350 s |

Same frame count, fps and audio on both sides of each pair: same shot, 2× the size. Pressing the button in the
app UI end to end is part of the AD-learning tool tests (pending t_9458716c).

**Finish on a Dev take too (2026-10-18 22:00 EDT, A100 80 GB, seed 42, recipe-direct; files in
`render-tests/ltx-app-sweep-2026-10-18/`).** Draft = the app's T2V recipe with LTX-2.5 22B **Dev** bf16
(`ltx-2.5-22b-dev-transformer-bf16`), LTXVScheduler 30 steps, CFG 4, LTX negative prompt, no distilled LoRA:

| Clip | Step | ffprobe: size · frames @ fps · audio · duration | Render time | /history |
|---|---|---|---|---|
| `01_text-to-video_ltx25-22b-distilled_1920x1088_24fps_5s` | 1. Draft (**Distilled**, 8 steps) | 1920×1088 · 121 @ 24 · aac · 5.04 s | 291 s | ✅ |
| `10_upscale-2x_ltx25-22b_from01-…_to-3840x2176_24fps_5s` | 2. Finish of 01 | **3840×2176** · 121 @ 24 · aac · 5.04 s | 370 s | ✅ |
| `11_text-to-video_ltx25-22b-DEV-bf16-30steps-cfg4_1920x1088_24fps_5s` | 1. Draft (**Dev**, 30 steps, CFG 4) | 1920×1088 · 121 @ 24 · aac · 5.04 s · 6.1 MB | **727 s** | ✅ `5d4ece14` |
| `12_upscale-2x_ltx25-22b_from11-DEV-…_to-3840x2176_24fps_5s` | 2. Finish of 11 (Dev take) | **3840×2176** · 121 @ 24 · aac · 5.04 s · 19.3 MB | **416 s** | ✅ `2e3be486` |

The finish holds a Dev take as well as a Distilled one: draft-vs-finish SSIM (finish scaled to 1080p) is
0.877 (Y) on the Dev pair and 0.880 on the Distilled pair. Framing, motion and audio are unchanged (frames at 0.5 s and 4.5 s checked).
One small drift: a tiny background figure in the lantern room (draft at 4.5 s) becomes a lamp in the finish.
That is the 3-step re-sampler re-interpreting detail at <1% of the frame. Dev costs **2.5×** the Distilled draft time
(727 vs 291 s) for 1080p 5 s; the finish costs about the same either way (416 vs 370 s).

## 7. Traps (what cost the 4 hours) and their fixes, all now in the scripts

| Trap | Symptom | Fix (where) |
|---|---|---|
| New pod = new ssh host key | `ssh` refuses or asks | Separate `~/.ssh/known_hosts_primeintellect` + `accept-new` (`connect.sh`) |
| `pip` on the pod image | Slow, broken resolves, torch replaced | **uv** venv + torch constraints file (`setup-pod.sh`) |
| KJNodes / essentials missing | Official LTX graphs show red nodes | In the pinned pack list (`setup-pod.sh`) |
| ComfyMath / DepthCrafter missing | 3 recipes fail (`CM_FloatToInt`, depth nodes) | In the pack list + weights pre-fetched (`setup-pod.sh` step 4c) |
| CORS origin | App says it can't reach ComfyUI | `--enable-cors-header http://localhost:3000`; run the app on port 3000 |
| ComfyUI open to the internet | (risk) | Listens on 127.0.0.1 only; reached through the ssh tunnel |
| Gated HF "Agree and access" pages | Files silently MISSING | `check-hf-access.sh` lists unaccepted pages before downloading; Alejandro clicks once per account |
| Token not on the pod | Manual `hf download` on the pod gets "Access denied" | Expected; the token exists only during `./connect.sh setup`/`package`. Use those, or download on the laptop and `scp` |
| Prompt writer gibberish | LTX output ignores the prompt ("EVGNOBKIY…SSSESE…") | Prompt polishing now uses the small Gemma 4 writer, as Lightricks' own graphs do |
| App `comfyui` vs `comfyui-ltx` provider mismatch | App sent jobs to the wrong backend | Fixed in the app, v1.66 |
| Recipes ask for 3090 file names | `value_not_in_list` on submit | Stand-in links (§3), checked by `recipe-check.py` |
| Re-installing instead of checking | 6 reinstalls, real money | **Read STATE.md → `./connect.sh check` → install only ❌ rows** |
| Root disk fills | Downloads stop | Rent 350 GB; check shows `free on root` |

## 8. Proof

| What | Where |
|---|---|
| Ready check, 2026-10-18 | §4 (full text saved by `./connect.sh check`) |
| Draft → 4K finish pair (ffprobe) | §6 |
| Test renders on the A100 (prompt-writer fix, first-last-frame, seed + LTX upscale) | `~/StoryTown/render-tests/2026-10-18_*` (each folder has a README with the exact graph sent) |
| Per-tool ✅/❌ through the app | pending: the AD-learning bot's comment (t_9458716c / t_ab977fc8) |
