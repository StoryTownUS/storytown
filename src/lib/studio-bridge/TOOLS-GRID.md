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
| `edit-video` | `video-to-video` | video-to-video cells | no `engine` text set | soon, no mismatch to list (none claimed) |
| `relight` ("Relight") | **no capability set — no job** | — | "Change the lighting of a clip" (description only) | **no engine yet**, honestly: code comment says *"No Bridge video-relight capability yet — 'relight' is image-only. soon anyway."* Image-side relight already exists as the `relight` **Capability** (`CAPABILITY_TO_JOB['relight'] = 'image-edit'`) but no manifest declares it yet, so even the image-edit job carries no cell whose door actually offers video/`relight`. Leave as "no engine yet" until a provider ships it. |
| `replace-char` ("Recast" family #1) | `capabilityCategory:'video'` — **category gate, not a job**, so `toolEngines()` can't rank it today | n/a (category, not job) | "LTX-2.3 Reimagine (local ComfyUI) / Akool / Runway" | **mismatch** — hand text; needs a real `Job` (closest: `video-to-video`) before `toolEngines('video-to-video', ctx)` can replace the category boolean |
| `extend-video` | `extend` | extend cells | "Luma Ray3.2" | **mismatch** — hand text; `toolEngines('extend', ctx)` now has the real ranked list |
| `restyle` | `capabilityCategory:'video'` | n/a (category) | "LTX-2.3 Reimagine (local ComfyUI) / Luma / Runway" | same class of mismatch as `replace-char` |
| `performance-reimagine` ("Recast" proper) | `capabilityCategory:'video'` (closest real `Job`: `video-to-video`, via `performance-transfer` capability) | video-to-video cells **filtered by ability** — `toolEngines('video-to-video', ctx, {ability:'performance-transfer'})`. TOOLS-G2a (2026-11-07) gave 5 hand-kept engines a real GRID cell carrying `performance-transfer` (higgsfield\|higgsfield/genjutsu/motion-transfer/v1.0, luma-ray\|ray-3.2, runway\|act-two, kling\|kling-v3, fal-ltx\|ltx-2-19b); GRID-9cad (2026-11-07) added a 6th — `fal-minimax-h3-max-recast\|minimax-h3-max-recast` (real `ProviderManifest`, NOT proven — no `MODEL_PROOFS` row) | **`PerfReimagineBody.tsx`'s own `ENGINE_LABELS`** — a hand-kept `Record<Engine,string>` (`auto, higgsfield-genjutsu, luma-ray-edit, runway-act-two, kling-motion, ltx-control, minimax-h3-max-recast`) feeding a pill picker | **grid fixed (TOOLS-G2a + GRID-9cad); tool still hand-kept** — the pill list is a literal hardcoded id→label map in the `.tsx`; GRID now has every one of its 6 engines with the real ability, so the swap to `toolEngines(..., {ability:'performance-transfer'})` (bridgedev, child card) will LOSE NOTHING |
| `upscale-video` | `capabilityCategory:'video'` (closest real `Job`: `upscale-video`) | upscale-video cells | "x4 IC-LoRA upscaler (local ComfyUI) / Topaz" | **mismatch** — hand text + category gate instead of `toolEngines('upscale-video', ctx)` |
| `speed-ramp` (soon), `stabilize` (soon) | no capability → no job | — | — | **no engine yet**, honest |
| `blocking` | `video-conditioning` → `video-to-video` | video-to-video cells | "Seedance 2.0 (video-conditioning via fal)" | **mismatch** — hand text, single engine named instead of the ranked list |
| `vfx`, `replace-bg-video` | `capabilityCategory:'video'` — no job | — | description only, no `engine` text | no engine claimed, category gate stands |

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
| FlashVSR Video Upscale | `fal-flashvsr\|flashvsr` | $/MP (fal-deprecated endpoint — unverified door) | not tested, usable |
| Bria Video Upscaling | `fal-bria-video-upscale\|bria-video-upscale` (new manifest, `bria/video/increase-resolution`, checked 2026-11-08) | $0.14/s | not tested, usable |
| Topaz Upscale Video | `post-processing-router:topaz-fal` | existing | proven |
| Topaz Upscale Video | `post-processing-router:topaz-replicate` | existing | proven |
| LTX-2.3 Pixel Upscaler (x4 IC-LoRA) | **GPU door** `comfyui\|ltx-pixel-upscaler-4k-v2` | $0, your GPU time | not connected (no GPU) / usable when connected |
| LTX-2.5 Upscale 2x (LTX takes only) | **GPU door** `comfyui\|ltx-2.5-upscale-2x` | $0, your GPU time | not connected (no GPU) / usable when connected |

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
