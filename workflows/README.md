# ComfyUI Workflows — THE contract (single format, both sides)

## Recipe index (public)

Every recipe below is a ready-to-run ComfyUI API-format graph (`workflow.json`) plus a
`manifest.json` listing the exact model files and official download links. Times and VRAM
are from one RTX 3090 (24 GB) with 64 GB RAM, ComfyUI 0.34.0 Windows portable. Recipes
with a `NOTES.md` have a full write-up: every setting we tried, what went wrong, and the
winning Best/Fast settings.

### Images

| Recipe | What it does | Presets | Time on a 3090 | Peak VRAM | Notes |
|---|---|---|---|---|---|
| `text-to-image-zimage` | **Default.** Text → picture, 2048x1024 + **4K film refine** (Z-Image Turbo). Most natural film look we have locally | Best 2 MP / Fast 1.2 MP (both with 4K refine) | ~60–110 s | ~16–22 GB | [NOTES](text-to-image-zimage/NOTES.md) |
| `text-to-image-flux-realism` | Text → picture, "cinematic realism" graded look: Flux dev + Realism LoRA, 1920x1088 + 4K film refine | Best 28 steps / Fast 20 steps | ~175 s / ~130 s | ~23–24 GB | [NOTES](text-to-image-flux-realism/NOTES.md) |
| `text-to-image-flux` | Text → picture, **stylized / illustration look (not for natural film)**, 1920x960 + 4K copy (Flux.1 dev) | Best 30 steps / Fast 20 steps | ~70–95 s / ~35–55 s | ~23 GB | [NOTES](text-to-image-flux/NOTES.md) |
| `text-to-image-hidream` | **Experimental.** Text → picture, 2560x1440 + 4K copy (HiDream-O1). Best layout/sign text, but over-processed look | Best = Full bf16 / Fast = Dev fp8 | ~85–240 s / ~40–120 s | ~20 / 14 GB | [NOTES](text-to-image-hidream/NOTES.md) |
| `image-edit-hidream` | Edit a picture by instruction, ~4 MP out (HiDream-O1) | Best = Full / Fast = Dev | Best ~380 s, Fast ~96 s | 14.6 / 12.1 GB | [NOTES](image-edit-hidream/NOTES.md) |
| `image-edit-kontext` | Edit a picture by instruction (Flux Kontext dev), ~1 MP edit + **2 MP refine** output | one | ~50 s warm, ~195 s cold | ~23 GB | quality pass (render-PC audit, the owner's private notes) |
| `inpaint-hidream` | Paint an area, say what goes there (HiDream-O1) | Best = Full / Fast = Dev | Best ~440 s, Fast ~135 s | 14.6 / 11.9 GB | [NOTES](inpaint-hidream/NOTES.md) |
| `inpaint` | Paint an area, say what goes there (Flux Fill dev) | one | ~230 s cold | ~24 GB | — |
| `character-hidream` | Same person, new scene, 1728x2304 (HiDream-O1) | Best = Full / Fast = Dev | Best ~360 s, Fast ~138 s | 14.4 / 11.7 GB | [NOTES](character-hidream/NOTES.md) |
| `character-consistent` | Same face, new scene, 1024x1440 (PuLID + Flux dev) | one | ~80 s cold | ~23 GB | — |
| `style-transfer` | Prompt's subject in a reference picture's look (Flux Redux, attn_bias 0.05) | one | ~30–50 s | ~23 GB | — |
| `styled-generation` | Text → picture with your own style LoRA (Flux) | one | ~25 s (1024x1024) | ~23 GB | — |
| `image-upscale` | 4x upscale (4x-UltraSharp) | one | ~3–9 s | <1 GB | — |
| `remove-background` | Cut out the subject (BiRefNet) | one | ~3 s (2 MP) | ~1 GB | — |

When two recipes do the same job (HiDream vs Kontext / Flux Fill / PuLID), both stay
installed and you pick. Short version from our side-by-side tests (incl. the "STORY TOWN"
rainy-street benchmark and the October 2026 quality pass): for a natural film still use
Z-Image (4K film refine); for a graded "cinematic realism" look use Flux + Realism LoRA;
HiDream text-to-image is experimental (over-processed look). For time-of-day changes and
relighting use Kontext (HiDream regrades colours muddily on those); for "put this object
there" and "same person, new scene" HiDream was the more reliable one; Flux Fill still
blends a patch into the photo best; PuLID is the fastest for a quick same-face draft.

### Video and sound

| Recipe | What it does |
|---|---|
| `image-to-video` / `text-image-to-video` | LTX-2.5 image/text → video, TWO-stage like the ComfyUI templates the docs name (final W×H in, stage 1 = half). Single-stage = `*-draft` (fast draft). Timings not re-measured since 2026-11-14 |
| `video-two-stage-hires` | LTX-2.5 two-pass, 960x544 → 1920x1088. 3 s clip ≈ 55 s, ~23 GB |
| `video-union-control` | LTX-2.5 video driven by depth / pose / edges. ~960x512, 2 s ≈ 100 s, ~24 GB. To change WHO is in the shot, feed a Kontext-edited first frame (see manifest) |
| `video-motion-track` | LTX-2.5 picture → video following drawn sparse tracks (544-short /64 canvas; tracks preview = 2nd output) |
| `video-reimagine-combined` | LTX-2.5 restyle a clip (structure + motion). Same identity note as union-control |
| `video-lipsync-ltx25` | LTX-2.5 animate a still face to an audio track |
| `video-audio-t2a` | LTX-2.5 text → audio |

Video times are from the quality pass (render-PC audit "Quality pass", the owner's private notes).

## How to run long batches (render box)

Every test batch longer than ~10 minutes runs ON the 3090 through the batch runner,
not in a loop on the laptop. It runs as a Windows scheduled task, so it survives ssh
closing and the laptop closing.

```bash
export RENDER_BOX_HOST=you@<your-pc>.ts.net          # required: your render PC over Tailscale ssh
scripts/render-box/submit-batch.sh my-batch.json    # copy to the PC + start "StoryTown batch <name>"
scripts/render-box/batch-status.sh <name> [--log]   # done / FAILED (ComfyUI error text) / pending
scripts/render-box/fetch-results.sh <name>          # -> $RENDER_TESTS_DIR (default ~/StoryTown/render-tests)/<name>/
```

A batch file lists jobs. Each job names a recipe folder from this directory (or a path
to an API-format graph), an optional manifest `preset`, `set` overrides as
`"nodeId.field": value` (the same injection contract the app uses, so the graph is
never edited), `uploads` (`"nodeId.field": "local file"`), `out` (a subfolder),
`filename`, and optionally `save_nodes` and `timeout_s`. Example:
`scripts/render-box/examples/smoke-3.json`. Jobs run one at a time. Each one appends a
line to `<name>.progress.jsonl`. A failed job is recorded with its error and the batch
carries on. Re-submitting the same name resumes the batch: finished jobs are skipped.
The full write-up (render-PC audit, "Long batches") is in the owner's private notes.

---

## The app ↔ render-machine contract
This folder is the app↔render-machine handoff point (Directive #72 A1). The
render machine authors workflows; the app calls them as black boxes. **This
manifest format is the ONE contract** — the render machine's `03_workflows/`
deliverables must arrive in this shape. There is no second format.

Hard rules (#72 A2):
- **API-format only.** Workflows saved from the ComfyUI editor are UI-format and
  will NOT run via `/prompt`. Use **Workflow → Export (API)** ("Save (API Format)").
- **The app only sets values — it never edits the graph.** Everything tunable
  must be declared as an input below.
- **One 3090 = one job.** The app serializes submits (`src/lib/comfy-serial.ts`);
  workflows don't need to care, but expect queue waits, not parallelism.

## Adding a new workflow

1. Build the workflow in ComfyUI's visual editor
2. **Export (API)** — not the normal save
3. Create a folder here: `/workflows/{capability-name}/`
4. Add two files:
   - `workflow.json` — the API-format export
   - `manifest.json` — the contract below

## manifest.json format

```json
{
  "id": "character-image-pulid-v1",
  "capability": "character-image",
  "workflowFile": "character-image/workflow.json",
  "description": "PuLID + realism LoRAs — character-consistent stills",
  "version": "1.0.0",
  "inputs": [
    { "nodeId": "6",  "fieldName": "text",       "type": "text",   "description": "Prompt", "required": true },
    { "nodeId": "13", "fieldName": "image",      "type": "image",  "description": "Character reference (source_image)", "required": true },
    { "nodeId": "3",  "fieldName": "seed",       "type": "number", "description": "Seed", "required": false },
    { "nodeId": "5",  "fieldName": "width",      "type": "number", "description": "Width", "required": false },
    { "nodeId": "5",  "fieldName": "height",     "type": "number", "description": "Height", "required": false },
    { "nodeId": "10", "fieldName": "lora_name",  "type": "lora",   "description": "Realism LoRA (.safetensors)", "required": false }
  ],
  "outputs": [
    { "nodeId": "9", "type": "image", "description": "Styled still" }
  ]
}
```

Canonical knobs (use these names/types so the Look Workshop renders proper
controls): **prompt** (`type: "text"`), **seed / width / height / steps**
(`type: "number"`), **source_image** (`type: "image"` — the app uploads the
file via `/upload/image` and injects the returned filename), **lora_name**
(`type: "lora"` — a `.safetensors` filename that exists on the render machine).

## Capability folders the FILM needs (#72 A4)

| Folder | Capability | Status |
|---|---|---|
| `video-generation/` | `image-to-video` (LTX-2.3 two-stage I2V) | ✅ registered |
| `character-image/` | character-consistent stills (PuLID + realism LoRAs) | ⏳ render-side |
| `style-image/` | style / look transfer | ⏳ render-side |
| `video-keyframed/` | LTX start/end-keyframe — the FREE camera-move path (#71 Task 3) | ⏳ render-side |

Other accepted capability strings: `text-to-video`, `video-to-video`,
`motion-control`, `text-to-speech`, `voice-clone`, `text-to-sfx`,
`text-to-music`, `audio-to-lipsync`, `video-lipsync`, `full-body-transfer`,
`face-swap`, `expression-transfer`, `image-upscale`, `video-upscale`,
`segmentation`, `background-removal`.

## Node IDs

`nodeId` values are the top-level keys of the API-format `workflow.json`
(e.g. `"3"`, `"7"`, `"15"`). Open the export in a text editor and match the
node ID to the node whose input field you want the app to set.
