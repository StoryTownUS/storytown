# Modifier ↔ Engine Map (tools → our modifiers → BYOK models)

> **Date.** 2026-06-18. **Author.** Iris, with the owner. **Status.** Living map — fill the Engine column as the
> owner shares OpenArt's per-tool model list. This IS the manifest roster: **one modifier = one capability = one
> (or more) manifest rows**, each row a BYOK engine (`SPEC_MUYBRIDGE_CARD_STRUCTURE.md` §3a/§8, `SPEC_BIN` §8b).
> A modifier may carry **>1 engine** behind a model toggle (multi-model A/B → compare in the Bin).

---

## What the Modifier dropdown OFFERS — by card type (LOCKED 2026-06-19, owner)
> The dropdown is **filtered by the card** (§3a). A **still** card and a **clip** card offer **different tools.**
> **Disconnected (no card wired) → show ALL tools** (still + clip). (LOCKED 2026-06-20, owner — this is also why a
> fresh, unwired modifier must reveal the video roster; defaulting an unwired modifier to "still" is a bug.)
> **Every tool below is backed by a REAL model** reachable through an aggregator (fal · Replicate · WaveSpeed ·
> Segmind) or a direct BYOK provider — we do not list a tool we can't actually run.

### STILL card → still tools
| Tool (our name) | What it does | Engine (real, BYOK) |
|---|---|---|
| **Crop** | freeform / aspect crop | client-side canvas — no model |
| **Coverage** ⭐ | **the multi-cam / multi-view tool, renamed.** Take one image → generate **many images (angles/POVs) of the same shot.** Click a still → "Coverage" → it fans out alternate angles to the Bin. *Film word: coverage = shooting a scene from multiple angles.* | **Qwen Image Edit Multiple Angles** (96-pose) · Kling Multi-Shot (9-view) · fal multiple-angles |
| **Skin / Face detail** | the "sharpen / detail on the face" enhancer (skin realism) | **Crystal Upscaler** (Clarity AI) · SUPIR — fal/Replicate |
| **Upscale** | resolution up-res | fal/Replicate upscalers (Clarity, ESRGAN-class) |
| **Edit** | inpaint / area-edit / describe | **Gemini Flash Image (Nano Banana, already wired)** · Wan |
| **Expand** | outpaint / extend the frame | Gemini · Flux/SDXL outpaint |
| **Variation** | img2img re-roll | GPT Image 2 · Grok · Flux · SDXL |

### CLIP card → moving-image tools
Motion / Transition (Ray3.2 keyframes) · Edit Video · Replace Background · Relight · VFX · Motion Sync · Replace
Character · Extend Video · Restyle · Upscale Video · Lip-Sync · Add SFX. (Full list + engines: `SPEC §8.2`.)

> **⚠️ The legacy "FX" presets (Color Grade · Weather · Lens · Film Stock emoji grid) are NOT real tools** — they
> were placeholder content on the old FX node. **Remove them.** If we keep a "look/grade" modifier it's
> prompt-driven (one text field), not a multi-category preset picker. What's on screen today is the old node, not
> this roster.

---

## The map (from the OpenArt tool screens, 2026-06-18)

| OpenArt tool | Our modifier (capability) | I/O | Candidate BYOK engine(s) | Source | Status |
|---|---|---|---|---|---|
| **Image Variations** | **Variation** (img2img re-roll) | image → image | GPT Image 2 (OpenAI) · Grok Imagine (xAI) · Juggernaut Flux Pro · Z-Image · SDXL family (Juggernaut/DynaVision/Pony) | OpenAI · xAI · fal/Replicate | engines plentiful — pick defaults |
| **Edit Image** (Describe · Area Edit · Annotate) | **Edit** | image (+mask/bbox) → image | **Nano Banana Pro/2 = Google Gemini Flash Image** · Wan 2.7 Image Pro | **Gemini (already wired)** · fal/Replicate | strong — Gemini BYOK is live |
| **+ simple Crop** (owner ask) | **Reframe** (already = crop) | image → image | **client-side canvas — NO model** | n/a | ✅ have it; add a freeform-crop mode to Reframe |
| **Multi View** (9-view) + **Camera Angle Control** (rotate R-L/U-D, camera type, "create all angles") | **Angle Control (Multi-View)** | image → image(s) | **Qwen Image Edit Multiple Angles** (96-pose: 8 H × 4 V × 3 dist, ~$0.025/run) · **Kling Multi-Shot** (9 views) · our `fal-ai/flux-2-lora-gallery/multiple-angles` | WaveSpeed · Segmind · Eachlabs · fal | **it's a MODEL, not a script** (see below) |
| **Expand Image** (outpaint to aspect/social presets) | **Expand / Outpaint** | image → image | Gemini/Nano-Banana outpaint · Flux outpaint · SDXL outpaint | Gemini · fal/Replicate | verify exact outpaint endpoint |

## Already-rostered modifiers + their engines (for completeness)

| Modifier | Engine(s) | Source | Status |
|---|---|---|---|
| **Reframe (Crop)** | client-side canvas (zero AI cost) | n/a | ✅ built — proof-of-pattern |
| **Skin Realism** | Crystal Upscaler (Clarity AI) · SUPIR (alt) | fal + Replicate | engine identified |
| **FX · Color Grade / Prompt / Emotion** | the project's image model (Gemini) via prompt injection | Gemini | existing |
| **Motion / Transition (video)** | **Luma Ray3.2** (keyframes) · LTX i2v | Luma (BYOK) · fal | Ray3.2 researched |

---

## The two owner flags

### Simple Crop — we already have it
Crop is **client-side** (pure pixels, zero AI cost) — it's the **Reframe** modifier. The only gap is a **freeform
crop mode** (drag any rectangle) alongside Reframe's aspect-ratio crop. No model, no BYOK key — just a canvas mode
on the existing Reframe node. So: not a new engine, a small UI mode on a modifier we've already built.

### Multi-View — it's a MODEL, not a script (answered)
There are dedicated single-image → multi-angle **models available over API today**, so we don't have to script a 3D
pipeline:
- **Qwen Image Edit Multiple Angles** — explicit rotation control (96-pose system: 8 horizontal × 4 vertical × 3
  distance), ~$0.025/run. **This is the closest match to OpenArt's Camera Angle Control** (rotate R-L / U-D + camera
  type). BYOK via WaveSpeed / Segmind / Eachlabs.
- **Kling Multi-Shot** — generates the **9-view grid** from one image (OpenArt's "Multi View").
- Our existing **`fal-ai/flux-2-lora-gallery/multiple-angles`**.
- (Academic/3D-consistent: Zero123++, SyncDreamer, MVDream, MV-Adapter — more for 3D reconstruction; not the
  cinematic-angle use we want, but noted.)

**Read:** map **Angle Control (Multi-View)** to a real model (Qwen Multiple-Angles is the strongest BYOK match).
"**Create all angles**" = sweep the model's pose set — either one multi-pose call or a thin **script looping the
angle model** over a fixed set, then fanning the outputs to the Bin. Either way the engine exists; the "script" is
only the orchestration of N calls, not the angle synthesis itself.

---

## Next
- **Owner:** share OpenArt's per-tool model list → I lock the Engine column + confirm BYOK availability per row.
- **Then:** each finalized row becomes a **manifest entry** (the Step-6 single source) → drops into the **one
  Modifier shell** as a dropdown option (no new node type), per §3a.

*Sources (multi-view research 2026-06-18):* WaveSpeedAI Qwen Image Edit Multiple Angles; Segmind / Eachlabs Qwen
Multiple-Angles; Nano AI Multi-Shot (Kling V1); Zero123++ / SyncDreamer / MV-Adapter (3D-consistent, academic).
