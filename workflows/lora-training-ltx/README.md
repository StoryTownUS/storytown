# LTX-2.5 style-LoRA training probe — 9 nodes, no subgraphs

`probe_train.json` is an API-format graph, **validated field-by-field against the live
box's `/object_info`** (every class exists, every enum value is legal, every link
resolves). Submit it exactly like the smoke test:

```powershell
$body = @{ prompt = (Get-Content probe_train.json -Raw | ConvertFrom-Json) } | ConvertTo-Json -Depth 100
Invoke-RestMethod -Uri http://localhost:8188/prompt -Method Post -Body $body -ContentType 'application/json'
```

## Why no subgraph archaeology was needed

`TrainLoraNode` wants three things, and each is reachable from a top-level loader we
already use in the render path — LTX's V2V/Inpaint templates never enter into it:

    MODEL        UNETLoader        ltx-2.5-22b-distilled-transformer-comfy-int8-convrot
    CONDITIONING CLIPLoader(ltxv) → CLIPTextEncode        gemma4-12b-with-proj…
    LATENT       VAELoader + LoadImage → VAEEncode        ltx-2.5-video-vae-conv-bf16

Then `TrainLoraNode → SaveLoRA` (writes to `LTX/`, where the app's picker looks) and
`→ LossGraphNode` (so a run that "works" can still be checked for a falling loss).

## The settings, and why each one

    steps                  8      probe, not a training run — cheap to lose
    rank                   8      smallest useful adapter
    quantized_backward     true   THE crux: can it backprop through the int8 base?
    gradient_checkpointing true   trade compute for VRAM
    offloading             true   spill to the box's 68 GB of system RAM
    batch_size             1
    training_dtype         bf16

## What each outcome MEANS (read before interpreting)

- **Runs 8 steps, saves `LTX/probe_style_v1.safetensors`** → local training is real.
  The app's Style group fills for the first time. Move to a genuine run (more steps,
  a real dataset of the film's frames).
- **OOM** → raise `checkpoint_depth` (2, 4, 8) and retry; that's the strongest VRAM
  lever left. Still OOM at depth 8 → 24 GB genuinely can't, and cloud training is the
  honest answer.
- **Rejects the LATENT / type error** → LTX's audio+video latents aren't what this
  node expects. That's a compatibility ceiling, not a memory one — don't retry with
  smaller settings, go to WSL2 + Lightricks' trainer.
- **Errors on `quantized_backward`** → the int8-convrot checkpoint can't be trained
  through. Training would need the bf16 dev weights (~44 GB) which don't fit. Also a
  hard ceiling; go cloud.

Distinguishing these four is the whole point of the probe — a bare "it failed" tells
us nothing.

## Note on `existing_lora`
Left as the string `[None]` (ComfyUI's literal for "start fresh"). If the box rejects
it, drop the field entirely — it is optional and defaults correctly.

## One image is deliberate
A single frame proves accept-vs-OOM, which is all we're asking. A real style LoRA
wants 6-10+ frames of the film's own material; swap `LoadImage` for a set loader once
the probe is green.
