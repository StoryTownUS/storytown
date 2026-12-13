# TOOLS-GRID — every Muybridge tool's engine list, against the grid

TOOLS-G1 (owner, 2026-11-07): "every EXISTING Muybridge tool must match the grid …
never a hand-kept list." This is the read-only inventory (tool-manifest.ts +
Muybridge*.tsx, read only — bridgedev does not edit them) plus what `toolEngines()`
(tool-engines.ts) now answers for each job. Jobs WITH at least one GRID cell today
(`npx vitest` against GRID, 2026-11-07): `audio-to-audio, audio-to-video, colorize, extend,
first-last-frame, grade, hdr, image-edit, image-to-video, keyframes, lipsync, reframe,
remove-background, retake, text-to-image, text-to-music, text-to-sfx,
text-to-speech, text-to-video, upscale-image, upscale-video, video-matte,
video-to-video`. (NOTE, 2026-11-07: `refine`/`decompress`/`clean-plate` ALSO carry a real GRID
cell since TOOLS-C2 — deliberately left OFF this header list for now, because
`src/lib/assistant-director/ad-tool-engines.ts`'s `NO_ENGINE_TOOLS` (a different lane) still
calls them no-engine; `src/__tests__/ad-tool-engines.test.ts` reads this header as its oracle
and would fail the moment they're listed here until that file is updated too. Flag for Axon/the
assistant-director owner — don't add them to this header until `NO_ENGINE_TOOLS` is fixed in
step with it.)

Columns: **tool** (tool-manifest.ts `key`, or the Output-node job when there's no
Modifier tool) · **job** (the `Job` the tool's `capability`/`capabilityCategory`
resolves to via `CAPABILITY_TO_JOB`, menu-models-builder.ts) · **engines in grid**
(door · proven?, from `toolEngines(job, ctx)`) · **engines the tool lists today** ·
**mismatch**.

## Still (image) tools — src/components/vpb/tool-manifest.ts `STILL_TOOLS`

UPRES LADDER (2026-12-08): `finish-draft` ALSO carries GRID cells — the makers' own "same take, bigger" doors
(`fal-seedance-2.5-draft-complete`, `fal-flux3-draft-enhance`). Left OFF the header list above on purpose: no tool
card lists them; they are reached only through the clip's Finish row / the AD's makeIt4k (one door, `upscale4k`).

GPT-IMAGE-FAL (2026-12-11): `fal-gpt-image` adds fal cells for GPT-Image-2.6 Sunburst / Flare on the SAME rows as the
OpenAI door — `text-to-image` + `image-edit` (instruct-edit, inpaint with mask). Not proven (no real run yet).
Sizes (fix 2026-12-11): real pixels sent as {width,height}, 1K/2K/4K × 16:9, 9:16, 1:1, 4:3, 3:4, 3:2, 2:3, 2.39:1 — up to
3840×2160 (pixel-table `FAL_GPT_TABLE`). Price $0.053 at 1024×1024 · high quality · low reasoning (fal's only example).
Not wired: GIF, SVG (a still picture only), number of pictures > 1 (one picture per run).

| tool | job | engines in grid | engines tool lists today | mismatch |
|---|---|---|---|---|
| `to-video` (Animate → Video) | opens an Output node (no job of its own) | n/a | n/a — opens the Output node's own provider picker | none — the Output node's picker already reads `rankModels`/GRID via `segment-provider-pick.ts` |
| `coverage` (Angles/Camera) | `image-edit` (character-angle, inpaint) | nano-banana family + any image-edit door, proven/not-tested per key | fixed text: "Nano Banana multi-angle" | **mismatch** — `engine` field is a hand-written label, not read from GRID; availability is `canRun('character-angle'\|'inpaint')` (boolean), never a ranked engine list |
| `skin` | `image-edit` | same image-edit cells | "fal: Recraft Crisp / Clarity / Face Enhancement" | **mismatch** — hand-written text; no Recraft manifest/cells exist in GRID for this job today (orphan label) |
| `upscale` (lab-only) | `upscale-image` | upscale-image cells (door varies by key) | "fal/Replicate upscalers (Clarity, ESRGAN-class)" | **mismatch** — hand-written text, boolean gate only |
| `edit` | `image-edit` | image-edit cells | "Gemini Flash Image (Nano Banana)" | partial — the real default picks nano-banana already (image-router.ts), but the LABEL is hand text, no ranked list shown |
| `step-inside` | `3d-world` → `CAPABILITY_TO_JOB['3d-world'] = null` | **no job — not a GRID job at all** | "WorldLabs Marble" | not a mismatch to fix here — 3d-world is a standalone door (worldLabsManifest), never meant to rank against other engines |
| `recreate` (lab-only) | `image-edit` (character-composite) | image-edit cells | "Gemini Flash Image (Nano Banana)" | same as `edit` |
| `expand` | `image-edit` (outpaint) | image-edit cells | "Gemini / Flux outpaint" | **mismatch** — hand text |
| `variation` | `image-edit` + `text-to-image` | both jobs' cells | "GPT Image 2 / Grok / Flux / SDXL" | **mismatch** — hand text, two jobs folded into one tool with no ranked picker |
| `remove-bg` (soon) | `remove-background` | remove-background cells exist in GRID | "BiRefNet / Rembg (fal)" | tool is `runState:'soon'` — never reaches the Bridge yet; label is aspirational |
| `inpaint` (soon) | `image-edit` | image-edit cells | "Flux Fill / SDXL Inpaint" | soon — same as above |
| `restyle-image` (soon) | `image-edit` (instruct-edit) | image-edit cells | "Flux Redux / IP-Adapter" | soon |
| `depth-map` (soon), `color-grade` (soon) | no capability → no job | — | — | correctly undecided — **no engine yet**, honestly unwired |

## Clip (video) tools — `CLIP_TOOLS`

| tool | job | engines in grid | engines tool lists today | mismatch |
|---|---|---|---|---|
| `motion` (Motion/Transition) | `keyframes` (keyframed-multi) | keyframes cells | "Luma Ray3.2 (keyframes)" | **mismatch** — hand text; `runState:'soon'` so not live yet |
| `edit-video` ("Edit Video" / Clean Plate) | `video-to-video` + `gridAbility:'region-edit-video'` | Aleph 2.0, Kling 3.0 Omni Edit Standard/Pro/4K, Seedance 2.5 (fal) | `changeEngineRows` = `toolEnginePicks(job, {ability})` + your-GPU `cardGpuEngines('edit-video')` (LTX Clean Plate / Instant Shave / Cross-Eyed) | none — CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): only models whose OWN `capabilities` carry the tag (maker docs: add/remove/swap things by words) |
| `relight` ("Relight" / Day to Night) | `video-to-video` + `gridAbility:'relight-video'` | MiniMax H3 Max Relight, Aleph 2.0, Kling 3.0 Omni Edit ×3, Ray3.2 (fal + Luma), LTX-2.3 22B, LTX 2.3 Quality Day to Night (the Day to Night row opens on it) — LTX-2 19B (+ Distilled) closed: retired by fal 2026-12-10 | same + your-GPU LTX Relight / Day to Night | none — CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): only models whose OWN `capabilities` carry the tag |
| `replace-char` ("Replace Character") | `video-to-video` + `gridAbility:'performance-transfer'` | Act-Two, Genjutsu, Kling 3.0 Motion Control, LivePortrait (FACE ONLY — only here), LTX-2.3 22B (19B closed 2026-12-10), MiniMax H3 Max Recast, Ray3.2 (Luma), Wan 2.2 Animate Replace (fal + Replicate), Akool | `changeEngineRows` (perf door `transferPerformance`) | none |
| `extend-video` | `extend` | extend cells | "Luma Ray3.2" | **mismatch** — hand text; `toolEngines('extend', ctx)` now has the real ranked list |
| `restyle` (Restyle / Layout to Render) | `video-to-video` + `gridAbility:'restyle-video'` | Aleph 2.0, Seedance 2.5 (fal), Kling 3.0 Omni Edit ×3, LTX-2.3 22B, LTX 2.5 Shot Edit, LTX 2.3 Quality Render to Real (the Layout to Render row opens on it), MiniMax H3 Max 3D to Video, Ray3.2 (fal + Luma) — LTX-2 19B (+ Distilled) closed 2026-12-10 | same + your-GPU Union Control / Reimagine / Layout to Render | none — CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): only models whose OWN `capabilities` carry the tag. NOT on it (doc): Seedance 2.0 + MiniMax H3 Max Reference (no video-to-video wire), Seedance 2.5 on OpenRouter ("supported_tasks: null" = generates only), Higgsfield Cinema Studio 4.0 ("Editing and extension use the separate Seedance 2.5 endpoints"), MiniMax H3 Max Camera (picture in) |
| `performance-reimagine` ("Reimagine") | `video-to-video` + `gridAbility:'reimagine-performance'` | the Replace Character list minus LivePortrait (face only) | `changeEngineRows` (perf door) | none — CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): only models whose OWN `capabilities` carry the tag |
| `upscale-video` | `capabilityCategory:'video'` (closest real `Job`: `upscale-video`) | upscale-video cells | "x4 IC-LoRA upscaler (local ComfyUI) / Topaz" | **mismatch** — hand text + category gate instead of `toolEngines('upscale-video', ctx)` |
| `speed-ramp` (soon), `stabilize` (soon) | no capability → no job | — | — | **no engine yet**, honest |
| `blocking` | `video-conditioning` → `video-to-video` | video-to-video cells | "Seedance 2.0 (video-conditioning via fal)" | **mismatch** — hand text, single engine named instead of the ranked list |
| `vfx`, `replace-bg-video` | `video-to-video` + `gridAbility:'vfx-video'` / `'background-video'` | VFX: Aleph 2.0, Kling 3.0 Omni Edit ×3, Seedance 2.5 (fal), LTX 2.3 Quality Water Simulation (the Water row opens on it). Background: those + Ray3.2 (fal + Luma), LTX-2.3 22B (19B closed 2026-12-10) | same + your-GPU (`vfx`: LTX Water; `replace-bg-video`: LTX Remove or Replace) | none — CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): only models whose OWN `capabilities` carry the tag |

## Audio tools — `AUDIO_TOOLS`

| tool | job | engines in grid | engines tool lists today | mismatch |
|---|---|---|---|---|
| `lip-sync` ("Lip-sync") | `lipsync` | lipsync cells (sync-labs et al.) | "Sync lip movement to audio or text" (no `engine` text) | soon; no hand list to fix yet, but `toolEngines('lipsync', ctx)` is ready for when it un-soons |
| `tts` ("voice/music" #1) | `text-to-speech` | text-to-speech cells | "ElevenLabs / Google TTS" | **mismatch** — hand text; soon |
| `voice-clone` | `voice-clone` → `CAPABILITY_TO_JOB[...] = null` | **no job** | "ElevenLabs Voice Lab" | not a GRID job at all — out of scope until voice-clone gets a `Job` |
| `sfx-gen` ("voice/music" #2) | `text-to-sfx` | text-to-sfx cells | "LTX-2.3 text→audio (local ComfyUI) / ElevenLabs SFX" | **mismatch** — hand text, two real doors folded into one label |
| `music-gen` ("voice/music" #3) | `text-to-music` | text-to-music cells | "LTX-2.3 text→audio (local ComfyUI) / Suno" | **mismatch** — hand text |
| `audio-clean` (soon) | no capability → no job | — | — | no engine yet, honest |

## Jobs with no Modifier-dial tool at all (Output-node / finishing-door jobs)

| job ("tool" named in the card) | where it's driven today | engines in grid | mismatch |
|---|---|---|---|
| `text-to-video`, `image-to-video`, `first-last-frame` ("first/last frame"), `keyframes` | the Output node's own provider picker, via `segment-provider-pick.ts`'s `effectivePick`/`resolveVideoProvider` → `rankModels(CAPABILITY_MAP, job, …)` — which already reads `MENU_MODELS = menuModelsFromGrid(GRID)` | cells present for all four | **no mismatch** — these already are GRID-derived, end to end; nothing to fix |
| `video-matte` ("matte") | **no canvas tool/card wires it yet** — only `finishing-tool.ts`'s `runFinishingTool()` door exists (TOOLS-C1); no `ToolDef` in `tool-manifest.ts`, no `Matte` label anywhere under `src/components/vpb` | video-matte cells (Bria Video BG, VEED) | not a mismatch to fix in THIS card — it's simply not on the canvas yet, contrary to the card body's assumption. Flag for Axon: `video-matte` needs a `ToolDef` before `toolEngines('video-matte', ctx)` has anything to plug into. |
| `refine`, `decompress`, `clean-plate` | `finishing-tool.ts`'s `FINISHING_JOB_CAPABILITY` — TOOLS-C2 (2026-11-07) gave each a real fal `ProviderManifest` (same `runFinishingTool()` door, no new sender); **no canvas tool/card wires any of the 3 yet** — like `video-matte`, it's a door with no `ToolDef` in `tool-manifest.ts` on the canvas side | `refine`: 1 cell (`fal-topaz-video-refine\|topaz-upscale-video-generative`); `decompress`: 1 cell (`fal-ltx-decompression\|ltx-2-3-quality-decompression`); `clean-plate`: 1 cell (`fal-bria-clean-plate\|bria-video-eraser`) — all `wireVerified:false`, status "not tested", greyed per `cellTruth` | not a mismatch to fix in THIS card. Flag for Axon (same shape as `video-matte`): none of the 3 has a `ToolDef`/canvas card yet; `toolEngines(job, ctx)` now has a real ranked list to plug into once one ships. Price sources: the dated finishing-engines price sweep (the owner's private notes). |
| `hdr` | no Modifier tool; cells exist (`DEFAULT_DOOR_TABLE_JOBS` fallback in `grid.ts`) via same-model-doors fold-in | hdr cells present | no tool reads them yet — flag for Axon if/when an HDR dial ships |
| `grade` (the Grade tool, TOOLS-C3 2026-11-07) | **no canvas tool/card wires it yet** — not in `FINISHING_JOB_CAPABILITY` on purpose (spans 3 capabilities — `hdr-look`, `color-correction`, `color-grade` — across 2 media, no single `VideoCapability` fits); `toolEngines('grade', ctx)` is the ONE place that reads it today | 5 cells: `fal-ltx-hdr\|ltx-2-3-quality-hdr` (video, HDR look); `fal-color-correction\|fal-post-processing-color-correction` (**pictures only** — no video job on this model, naturally greyed "pictures only" under the video column); `runway\|aleph2`, `fal-luma-modify\|ray-3.2-video-to-video`, `fal-kling-o3-edit\|kling-o3-edit-{standard,pro,4k}` (reused cells, prompt-driven re-look — re-creates the picture) — all `wireVerified:false`, status "not tested" except the 3 reused cells (already proven/not-tested per their own door) | not a mismatch — new job, no canvas tool yet. Flag for Axon: `grade` needs a `ToolDef` before it's reachable from the canvas. Price sources: the dated grade/colorize price sweep (the owner's private notes). |
| `colorize` (black-and-white footage only, TOOLS-C3 2026-11-07) | `finishing-tool.ts`'s `FINISHING_JOB_CAPABILITY` — single capability `'colorize'`, same `runFinishingTool()` door, no new sender; **no canvas tool/card wires it yet** | 2 cells: `fal-ltx-colorization\|ltx-2-3-quality-colorization`, `fal-topaz-colorize-video\|topaz-colorize-video` — both `wireVerified:false`, status "not tested" | not a mismatch — new job, no canvas tool yet. Flag for Axon: `colorize` needs a `ToolDef` before `toolEngines('colorize', ctx)` has anything to plug into. Price sources: the dated grade/colorize price sweep (the owner's private notes). |

## TOOLS-C4 (2026-11-08) — fill the finishing-tool engine variety

Owner exception in effect (headdev, 2026-11-08): *"ship fal finishing engines NOW so the owner
can test them himself in the cards — no deep study needed: official name, endpoint id, inputs,
output options and a dated price from the maker's page are enough; status 'not tested', usable
with his fal key (not greyed for being unproven). Speed over completeness: ship the fal ones
first, GPU rows after."* This OVERRIDES house rule 9a ("studied first") for finishing tools
ONLY — every engine below is `wireVerified: false` and still fully **usable** (`cellTruth`
only greys a cell for a missing key / GPU down / closed date, never for being unproven).

Axon's dump before this card: `upscale-video` = Topaz only (fal + Replicate, 2 engines);
`refine` = Topaz only (1); `decompress` = LTX decompression only (1); `clean-plate` = Bria
Eraser only (1); `video-matte`/`grade` already OK (unchanged by this card).

### `upscale-video` — was 2, now **7**

| Engine | Door | Price | Status |
|---|---|---|---|
| SeedVR2 Video Upscale | `fal-seedvr\|seedvr2` | $0.25 min + $0.001/MP | not tested, usable |
| ~~FlashVSR Video Upscale~~ | ~~`fal-flashvsr\|flashvsr`~~ | RETIRED 2026-12-08 (fal: deprecated) → FlashVSR+ (retired-models.ts) | off (off-models/) |
| FlashVSR+ (UPRES LADDER 2026-12-08) | `fal-flashvsr-plus\|flashvsr-plus` | $0.0005/MP of output | not tested, usable |
| Flux Video Upscale (UPRES LADDER 2026-12-08) | `fal-flux-video-upscale\|flux-video-upscale` | $0.084–$0.474/s of output (size × mode) | not tested, usable |
| Crystal Upscaler [Video] (MORE UPSCALERS 2026-12-08) | `fal-crystal-video-upscaler\|crystal-video-upscaler` | $0.10/MP/s of output | **proven 2026-12-08** (1472 × 624 → 2546 × 1080, 38 s); sizes floor to even (measured) |
| Topaz Upscale Video Generative (MORE UPSCALERS 2026-12-08) | `fal-topaz-video-generative-upscale\|topaz-starlight-upscale` | $0.12 / $0.26 per s (≤1080p / 4K) | **proven 2026-12-08** (1472 × 624 → 2544 × 1078); long side floors to ×4, short follows (measured) |
| ~~Video Upscaler~~ (RealESRGAN) | `fal-video-upscaler\|video-upscaler` | RETIRED by fal 2026-12-08 — HTTP 410 "This endpoint is deprecated and no longer available." (`retiringAt`, kept registered) | closed: in no engine list, refused if named; Models page shows it closed |
| LTX 2.5 Upscale (UPRES LADDER 2026-12-08, up to 8K) | `fal-ltx-25-upscale\|ltx-2.5-upscale` | $0.08 / $0.30 / $1.20 per s of input (1080p / 4K / 8K) | not tested, usable |
| Bria Video Upscaling | `fal-bria-video-upscale\|bria-video-upscale` (new manifest, `bria/video/increase-resolution`, checked 2026-11-08) | $0.14/s | not tested, usable |
| ~~Topaz Upscale Video~~ | ~~`post-processing-router:topaz-fal` / `:topaz-replicate`~~ | REMOVED 2026-12-08 (owner: one door — the old Upscale Video modifier's router). Topaz on fal = Topaz Precision / Creative manifests | gone |
| LTX-2.3 Pixel Upscaler (x4 IC-LoRA) | **GPU door** `comfyui\|ltx-pixel-upscaler-4k-v2` | $0, your GPU time | grayed: archived recipe only |
| LTX-2.5 Upscale 2x (LTX takes only) | **GPU door** `comfyui\|ltx-2.5-upscale-2x` | $0, your GPU time | runs from the card (needs the take's own words in Prompt), max short 2176 |
| LTX-2.5 Pixel Upscaler x2 (ONE-DOOR 2026-12-08) | **GPU door** `comfyui\|ltx-upscale-x2` | $0, your GPU time | runs from the card: 2× the clip, max short 2176 |
| LTX-2.3 Pixel Upscaler x4 (ONE-DOOR 2026-12-08) | **GPU door** `comfyui\|ltx-upscale-x4` | $0, your GPU time | grayed: its 540p → 2160p check isn't done (ltx-gpu-tools reason) |
| LTX-2.5 Tiled Fusion 4K / 8K (ONE-DOOR 2026-12-08) | **GPU door** `comfyui\|ltx-tiled-fusion-4k` | $0, your GPU time | runs from the card: FullHD / 4K / 8K by the picked Size, max short 4320 |

Root cause (per the card): SeedVR2 and FlashVSR were already fully-wired manifests (real
request/response/async-poll code — SeedVR2 even has PRORES4444 output) but their
`ModelSpec.capabilities` never named `'upscale-video'`, so `modelJobs()`
(`menu-models-builder.ts`) never put them under that job, so the grid never carried a cell for
them, so `toolEngines('upscale-video', ctx)` returned only the 2 Topaz rows. Fixed by tagging
the MODEL (never the manifest's top-level list — TOOLS-G2a rule) with its real abilities.
**Also fixed `finishing-tool.ts`'s `FINISHING_JOB_CAPABILITY` table** — a grid cell existing
is not the same as a cell being runnable; `'upscale-video'` was missing there too and would
have thrown "name only" on every run attempt even with the grid cells present. (This is the
exact same shape of gap row 54/76 above already named for this job — now closed.)

The two GPU rows are kept as separate GRID cells, never merged into an API row (owner rule) —
`ltx-2.5-upscale-2x` is LTX-takes-only (needs the take's own motion prompt) while
`ltx-pixel-upscaler-4k-v2` is a general x4 IC-LoRA upscaler for any clip (mandatory
content-describing prompt). Neither is wired through `finishing-tool.ts`'s `runFinishingTool`
— GPU/ComfyUI dispatch is a separate execution path (`video-router.ts`/`comfyui-loader.ts`),
same as every other GPU-only recipe in this app; the cell exists so the Models tab/tool picker
never silently hides it (same pattern as `ltx-2-19b`'s `wireOwner`).

### `refine` — was 2, now **3** (TOOLS-C5, 2026-11-08)

Added: `fal-ltx-detailer.ts` — `fal-ai/ltx-2.3-22b/reference-video-to-video` with
`ic_lora_type: 'detailer'` (new manifest, own async-queue wiring modelled on `fal-ltx.ts`,
$0.001605/MP, confirmed real on fal's own llms.txt 2026-11-08). The gap this doc flagged last
pass is now closed: the manifest exists, is registered, tagged `capabilities: ['refine']`,
`wireVerified: false` (owner exception — usable with his key, not yet proven with a real
run). Unchanged: SeedVR2 (`fal-seedvr\|seedvr2`), Topaz Upscale Video Generative.

### `decompress` — was 2, now **3** (TOOLS-C5, 2026-11-08)

Added: `fal-topaz-video-denoise.ts` — `topaz/denoise/video` (Nyx/Nyx Fast/Nyx XL/Nyx HF, new
manifest, $0.10-$0.60 per 10s block tiered by model+resolution, confirmed real on fal's own
llms.txt 2026-11-08). This is Topaz's OWN dedicated artifact/noise-removal endpoint — distinct
from the general upscale endpoints the prior pass's "10 best upscalers" roundup turned up — so
it is a genuinely separate `decompress` engine, not a renamed upscaler. Unchanged: SeedVR2
(`fal-seedvr\|seedvr2`), LTX 2.3 Quality Decompression.

### `clean-plate` — was 1, now **3** (TOOLS-C5, 2026-11-08)

Added: `fal-bria-erase-prompt.ts` (`bria/video/erase/prompt`, text-prompt-driven erase, no
mask needed) and `fal-bria-erase-keypoints.ts` (`bria/video/erase/keypoints`, click-point-
driven erase, no mask/prompt needed) — both confirmed REAL separate queue endpoint ids via
fal's own llms.txt pages (checked 2026-11-08), closing the "may be separate endpoints, not
confirmed" gap this doc flagged last pass. Each is its OWN manifest (own request/response
shape, own async-poll wiring) rather than extra models bolted onto `fal-bria-clean-plate.ts`,
since the wire payload shape differs enough (prompt string vs. a list of string-encoded
keypoint dicts vs. a mask image) to earn separate files, same granularity as the refine/
decompress additions above. Unchanged: Bria Video Eraser (mask-based, `fal-bria-clean-plate.ts`).
Still searched and still found nothing for MiniMax/Wan/VACE-class video object-removal on fal
— every other object-removal model on fal remains image-only (re-checked 2026-11-08).

### GPU door — no row added for refine/decompress/clean-plate (TOOLS-C5, 2026-11-08, documented, not a silent miss)

Re-read `/workflows/README.md` and every manifest in `/workflows` + `/workflows/_archive_ltx23`
looking for a local recipe that takes an EXISTING clip and denoises/restores/removes an object
from it (the finishing-tool shape, not a generation shape). None exists: `video-two-stage-hires`
and `video-union-control` are text/image-to-video GENERATION recipes (they build a new clip from
a prompt/control signal, not fix an existing one); the only two "existing clip in, modified clip
out" GPU recipes in this repo are the 2 upscale-only LTX doors already in the grid
(`ltx-pixel-upscaler-4k-v2`, `ltx-2.5-upscale-2x`) — neither denoises, restores detail lost to
compression, nor removes an object; tagging them with `refine`/`decompress`/`clean-plate` job
entries in `capability-map.data.ts` without a real code path behind those jobs would be exactly
the "grid cell with no real execution" lie TOOLS-C4/C5 were built to prevent (same reasoning the
`refine` gap note above used before `fal-ltx-detailer.ts` existed). **Next step for whoever
wants a GPU door here:** build a real ComfyUI recipe (e.g. an LTX IC-LoRA detailer pass run
locally instead of through fal, or a dedicated denoise/inpaint graph) under `/workflows`, THEN
add its GRID row — never the row first.

### The TOOLS-C4 lock (`src/__tests__/tools-c4-finishing-lock.test.ts`)

Narrower than TOOLS-G1's lock above (which checks tool↔grid; this checks manifest↔grid):
1. Every `PROVIDERS` model whose OWN declared `ModelSpec.capabilities` include a finishing
   ability (`upscale-video`, `refine`, `decompress`, `clean-plate`, `video-matte`, `grade`,
   `colorize`, `hdr`) is EITHER a GRID cell for that job OR named in the test's own
   `TO_STUDY_SHELF` export with a non-empty reason — a manifest silently missing from both
   fails loudly, naming the exact manifest|model|ability. `TO_STUDY_SHELF` is empty today
   (nothing in `PROVIDERS` declares a finishing ability without a grid cell behind it).
2. `TO_STUDY_SHELF` never names an id that's already a live grid cell (stale shelf entry).
3. The 4 jobs this card targets each have ≥1 grid cell (never 0).

### Process note: do not run the full `build-capability-map.mjs` regen casually

Running the FULL regenerator (not a surgical append) during this card pulled in ~15 unrelated
entry drops (stale elevenlabs/stable-audio/gemini-omni duplicates) and a MiniMax H3 Max
`promptRewrite` field change from OTHER tickets' edits to `~/StoryTown/research/capability-map/
*.json` that were never regenerated into `capability-map.data.ts`. That diff was reverted —
the 2 new GPU rows were appended by hand instead (research JSON files were still updated, for
the NEXT proper regen). `capability-map.data.ts` is currently stale relative to the research
files on disk; the next full regen will surface that unrelated drift — review it as its own
change, flagged for Axon/research-file owner, not folded into an unrelated card.

## The lock (`src/__tests__/tools-g1-grid.test.ts`)

1. Every job in the tables above that is marked "engines in grid: … cells" has
   `toolEngines(job, ctx).length > 0` for at least one `ctx` (all-keys, GPU up).
   TOOLS-C2 (2026-11-07) moved `refine`/`decompress`/`clean-plate` into this bucket.
2. Every job still marked **no engine yet** (now just any capability that maps to
   `null` — `3d-world`, `motion-control`, `voice-clone`, `depth-map`/
   `speed-ramp`/`stabilize`/`audio-clean` (all "soon"))
   has `toolEngines(job, ctx)` return `[]` for every `ctx` tried, i.e. the "no
   engine yet" label is not a lie.
3. `toolEngines` never returns an engine whose `(manifestId, modelId)` pair isn't a
   real GRID cell — checked structurally (every returned `ToolEngine.cell` is
   `===` (same reference) to a cell actually in `GRID`), so it can't drift from a
   copy.


## CHANGE-IT CARDS (owner GO 2026-12-08) — the clip menu's Change it rows = these cards
Row → card → engine job: Reimagine → `performance-reimagine` (video-to-video, ability performance-transfer) · Restyle,
Layout to Render → `restyle` · Replace Character → `replace-char` (performance-transfer) · Relight, Day to Night →
`relight` · Remove or Replace → `replace-bg-video` · Clean Plate → `edit-video` · Water → `vfx` (all video-to-video).
Your-GPU recipes are engines inside the card (`clip-tools.ts cardGpuEngines`, from the ONE GPU table `LTX_GPU_TOOLS`).
NOT GRID cells yet (they run, the Models page can't show them — pre-existing, listed shrink-only in
`change-it-cards-lock.test.ts`): ltx-relight, ltx-day-to-night, ltx-clean-plate, ltx-water, ltx-instant-shave,
ltx-cross-eyed, ltx-layout-to-render, ltx-inpaint. Adding them needs research rows in the capability map (scripts/build-capability-map.mjs).

## CHANGE-IT CARDS: ONE FACE (owner GO 2026-12-09)
Every Change it card reads the GRID for its face: Model menu = `toolEnginePicks` (no 'auto') + `cardGpuEngines`, grouped by door;
Size = `changeCardSizes`; Draft/Final only when the ModelSpec has both `draft` and `finish`; extra picture slot only when
`videoReferencePlan(..., 'video-to-video', ...)` takes one (Replace Character = Character picture). No price on the card.
Ability fact: `ModelSpec.guideFrames` — `guideFramesOf(menuId)` in grid.ts (see GUIDE FRAMES below for its shape today).
No price / size / door changed; BOARD unchanged.

## CHANGE-IT CARDS: EACH MODEL'S OWN SETTINGS (owner GO 2026-12-09)
Each Change card engine's rows = its `ModelSpec.cardSettings` (maker field names, main + "More settings"); the card, Expand,
Make it and the AD read that one list. Grid changes: MiniMax H3 Max Relight sizes = fal's own (480p / 720p→768P / 1080p /
1440p→2K, own price row `minimax/h3-max/relight`); Seedance 2.5 fal no longer shows Extend (no extend wire). Maker field
lists: `src/__tests__/fixtures/maker-fields/change-card-engines.json`. Lock `change-cards-settings-lock`.

## GUIDE FRAMES FOLLOW THE MODEL (owner GO 2026-12-09, cc/guide-frames)
`ModelSpec.guideFrames` is now ONE description per model (`GuideFramesSpec`), read by `guideFramesOf(menuId)` → the card strip,
Expand, Make it and the AD. Cells (= BOARD "Guide frames on a video edit"):
| Cell | Kind | Wire (maker doc) |
|---|---|---|
| `fal-luma-modify\|ray-3.2-video-to-video` (NEW ability) | pinned ≤64, excludes `start_image_url` | `keyframes` + `keyframe_indexes` (fal schema) |
| `luma-ray\|ray-3.2` | pinned ≤64, excludes `start_frame` | `video.edit.keyframes` [{url}] + `video.edit.keyframe_indexes` (Luma Agents API) |
| `fal-ltx\|ltx-2-19b` (NEW ability) | start-end | `image_url` / `end_image_url` (+ `image_strength` / `end_image_strength`) |
| `fal-ltx\|ltx-2-19b-distilled` (NEW ability) | start-end | same fields |
| `fal-ltx\|ltx-2-5-shot-edit` (LTX-LATEST 2026-12-10) | pinned ≤10 | `keyframes` [{`image_url`, `time` (s)}] — the strip's looks + each pin's frame time |
Every other Change it engine: none (no strip). Other grid changes in the same commit set: Ray 3.2 (fal) Size row = fal's
`resolution` enum 540p / 720p / 1080p (no pixel size published by fal or Luma — the maker's words are shown); Wan 2.2 Animate
(fal) + 580p (fal: $0.06 per 16-frame second, no pixel size published); Luma direct door moved from `api.lumalabs.ai/dream-machine/v1`
to `agents.lumalabs.ai/v1` (Ray 3.2 is documented only there; result `output[].url`; source ≤18 s).

## LTX-LATEST (owner 2026-12-10: "don't retire LTX, make sure we have the latest one")
fal stopped serving LTX-2 19B (live HTTP 410). Its two rows STAY on the grid, CLOSED (`ModelSpec.retiringAt` 2026-12-10 +
`replacedBy`), out of every menu; a saved card on one says "LTX-2 19B was retired by fal — pick another" with LTX-2.3 22B
pre-picked (written, never run). Rows added (all fal, not tested):
| Cell | Cards | Price (fal llms.txt, 2026-12-10) |
|---|---|---|
| `fal-ltx\|ltx-2-3-22b-v2v` LTX-2.3 22B | Restyle, Reimagine, Replace Character, Relight, Replace Background — makes each side rounded UP to 32 (1280×720 → 1280×736, 1920×1080 → 1920×1088; the card promises + sends that, LTX-FIX 2026-12-10) | $0.001605 / MP (w×h×frames, rounded up) |
| `fal-ltx\|ltx-2-5-shot-edit` LTX 2.5 Shot Edit | Restyle, Edit Video (guide frames pinned, at least 1, ≤10 — none = Make it blocked on the card and refused by the AD before any Go-ahead) | $0.12/s input ≤720p, $0.17/s ≤1080p |
| `fal-ltx-quality-effects\|ltx-2-3-quality-day-to-night` | Relight (Day to Night row pre-picks it) | $0.0024075 / MP |
| `fal-ltx-quality-effects\|ltx-2-3-quality-clean-plate` | Edit Video (Clean Plate row) | $0.0024075 / MP |
| `fal-ltx-quality-effects\|ltx-2-3-quality-water-simulation` | VFX (Water row) | $0.0024075 / MP |
| `fal-ltx-quality-effects\|ltx-2-3-quality-render-to-real` | Restyle (Layout to Render row) | $0.0024075 / MP (detail refine = 2× sides) |
| `fal-ltx-25-hdr\|ltx-2-5-sdr-to-hdr` LTX 2.5 SDR to HDR | HDR card (`hdr-look`) | $0.20/s ≤1080p, $0.40 ≤1440p, $0.80 above |
Already on: LTX 2.5 Upscale (Upscale card). Available on fal, no card yet: LTX 2.5 Reframe (the Reframe row is a your-GPU
recipe, no engine list), and the other LTX 2.3 Quality jobs (inpaint, outpaint, deblur, extend-video, reference-video-to-video).
Lock: `ltx-latest-lock.test.ts`.

## Source floors — sent scaled (change-it-polish-3, 2026-12-11)
- A maker that refuses short clips declares `sourceMinPx` (the HEIGHT) on its manifest — today **Kling 3.0 Omni Edit**
  (Standard / Pro / 4K, fal): 720 px (fal 422 "Minimum height is 720 pixels. Found 624 pixels height.").
- Change it cards never refuse it: the take is SENT as a copy scaled up to the floor, same shape (video-cell `sourceSendUp`,
  ffmpeg.wasm `take-fit` `scaleClipTo`): Take 1 1472 × 624 → sent 1698 × 720; the result lands fitted back to 1472 × 624.
  The card's Size row and the Go-ahead say "sent at 1698 × 720 — … needs 720 px high; comes back 1472 × 624"; the Go-ahead
  prices the SENT copy. Shots (videoCell) still refuse a short source. Grid cell `fitsToShot` carries the floor line.
