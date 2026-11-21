#!/usr/bin/env python3
"""make_config.py — the Training Studio's ~6 choices → a full ltx-trainer YAML, built ON Lightricks' own example
configs (never a hand-written config). One source of truth: the gate runs it on the pod, the CI lock runs it on every
preset and feeds the result to the trainer's own checker (LtxTrainerConfig).

  make_config.py <choices.json> <trainer_repo> <models_dir> <job_dir>  > config.yaml

choices.json:
  preset     "actor" | "look" | "performance" | "music" | "smoke"
  trigger    word that calls the result in prompts   ([A-Za-z0-9_]{2,32})
  length     "short" | "normal" | "long"              (steps 1000 / 2000 / 4000; smoke = 50)
  strength   "light" | "normal" | "strong"            (LoRA rank = alpha 16 / 32 / 64)
  bucket     [width, height, frames]  default 1280×704·121; music 768×448·97 (multiples of 32, 256–1920 each, ≤ 1920×1088 pixels — so
                                                       portrait 704×1280 and 1088×1920 are fine; frames = 8n+1 ≤ 257)
  buckets    [[w, h, f], …] 1–3 sizes instead of bucket (never both; each checked like bucket, each once; batch must be
             1 with more than one — Lightricks docs/dataset-preparation.md "Multiple buckets require batch_size: 1").
             Each clip goes to the longest bucket it fills; clips shorter than every bucket are skipped by preprocessing.
  previews   ["prompt", …] (≤ 4)  — performance: [{"prompt": …, "reference_video": "<job-relative path>"}]
                                    music: [{"prompt": …, "audio": "<job-relative path>"}] (its sound drives the preview)
  preview_every  steps between previews + saved versions (default: steps / 8, rounded to 50, ≥ 50)
Advanced (all optional; the page's Advanced panel sends ONLY these, each from a fixed list or range):
  learning_rate  one of LEARNING_RATES · steps  exact count 50–10000 (overrides length)
  rank / alpha   one of RANKS (rank overrides strength; alpha defaults to rank)
  layers         "attention" | "attention+ff"     voice  true|false (actor only; look is always picture only)
  start_frame    true|false (actor/look: also learn image-to-video)   batch / accumulation  1|2|4 · 1|2|4|8
  preview_steps  20–50 · guidance 1.0–7.0 · seed 0–2147483647
  vram           "full" (80 GB, default) | "low" (32–48 GB: Lightricks' own t2v_lora_low_vram.yaml memory settings —
                 8-bit text encoder, int8 model, 8-bit optimizer, optimizer offloaded during previews, previews ≤ 49 frames)
Set by the gate, never by the page:
  resume         job-relative checkpoint dir ("resume/step_01250", holding weights.safetensors + state.pt +
                 metadata.json) → checkpoints.load_checkpoint — Lightricks' own resume (docs/training-guide.md
                 "Resume Training"). Steps stay the run's total (theirs: "Total target step, not additional steps").
Anything else, or a value outside these lists, is refused (exit 2) — the page can't send the trainer a surprise.
"""
import json
import re
import sys
from pathlib import Path

import yaml

PRESETS = {  # preset → Lightricks example config it is built on
    "actor": "configs/t2v_lora.yaml",          # face + voice: video AND audio generated
    "look": "configs/t2v_lora.yaml",           # film look: video only (audio block removed)
    "performance": "configs/v2v_ic_lora.yaml", # IC-LoRA: reference clip → target clip
    # A2V: the clip's sound is a FROZEN condition (no noise, no loss), only the picture is learned.
    # https://raw.githubusercontent.com/Lightricks/LTX-2/main/packages/ltx-trainer/configs/a2v_lora.yaml (same at the pin)
    "music": "configs/a2v_lora.yaml",
    "smoke": "configs/t2v_lora.yaml",          # pod self-test: tiny, fast
}
STEPS = {"short": 1000, "normal": 2000, "long": 4000}
RANK = {"light": 16, "normal": 32, "strong": 64}
# The LTX-2.5 split pack on the pod (ltx-package.tsv) — the files the trainer reads; nothing new is downloaded.
MODEL_FILES = {
    "model_path": "diffusion_models/ltx-2.5-22b-dev-transformer-bf16.safetensors",
    "text_encoder_path": "text_encoders/gemma4-12b-with-proj-ltx-2.5-bf16.safetensors",
    "video_vae_path": "vae/ltx-2.5-video-vae-bf16.safetensors",
    "audio_vae_path": "vae/ltx-2.5-audio-vae-bf16.safetensors",
}
LEARNING_RATES = (2e-5, 5e-5, 1e-4, 2e-4, 3e-4)
RANKS = (8, 16, 32, 64, 128)
FF_MODULES = ["ff.net.0.proj", "ff.net.2"]  # Lightricks' i2v_lora.yaml names these (video feed-forward)
ADVANCED = {"learning_rate", "steps", "rank", "alpha", "layers", "voice", "start_frame", "batch", "accumulation",
            "preview_steps", "guidance", "seed", "vram"}
# Exactly what Lightricks' t2v_lora_low_vram.yaml changes vs t2v_lora.yaml (rank aside: Strength stays the user's choice).
LOW_VRAM_BASE = "configs/t2v_lora_low_vram.yaml"
ALLOWED = {"preset", "trigger", "length", "strength", "bucket", "buckets", "previews", "preview_every", "resume"} | ADVANCED
MAX_BUCKETS = 3
DEFAULT_BUCKET = [1280, 704, 121]


def default_bucket(preset: str) -> list:
    """The clip size when none is sent — the SAME rule as the app's `defaultBucket` (training-choices.ts).
    Music → picture = 768×448 · 97 (3.9 s at 25 fps / 4.04 s at 24, owner 2026-11-19): Lightricks docs/dataset-preparation.md "For
    longer, motion-focused videos: use smaller spatial dimensions with more frames" (their example 768x448x89)."""
    return [768, 448, 97] if preset == "music" else DEFAULT_BUCKET


def _job_path(v) -> bool:
    return isinstance(v, str) and bool(v) and ".." not in v and not v.startswith("/")


def _check_bucket(b):
    if not (isinstance(b, list) and len(b) == 3 and all(isinstance(x, int) and not isinstance(x, bool) for x in b)):
        raise Refused("bucket must be [width, height, frames]")
    w, h, f = b
    if w % 32 or h % 32 or not (256 <= w <= 1920 and 256 <= h <= 1920) or w * h > 1920 * 1088:
        raise Refused("bucket width/height must be multiples of 32, 256–1920 each, at most 1920×1088 pixels")
    if (f - 1) % 8 or not 9 <= f <= 257:
        raise Refused("bucket frames must be 8n+1 between 9 and 257")


class Refused(Exception):
    pass


def check_choices(c: dict) -> dict:
    extra = set(c) - ALLOWED
    if extra:
        raise Refused(f"unknown choices: {sorted(extra)}")
    if c.get("preset") not in PRESETS:
        raise Refused(f"preset must be one of {sorted(PRESETS)}")
    if not re.fullmatch(r"[A-Za-z0-9_]{2,32}", str(c.get("trigger", ""))):
        raise Refused("trigger must be 2–32 letters, digits or _")
    smoke = c["preset"] == "smoke"
    if not smoke and c.get("length", "normal") not in STEPS:
        raise Refused(f"length must be one of {sorted(STEPS)}")
    if c.get("strength", "normal") not in RANK:
        raise Refused(f"strength must be one of {sorted(RANK)}")
    if "bucket" in c and "buckets" in c:
        raise Refused("send bucket or buckets, not both")
    if "buckets" in c and not (isinstance(c["buckets"], list) and 1 <= len(c["buckets"]) <= MAX_BUCKETS):
        raise Refused("buckets: 1–3 clip sizes")
    buckets = c["buckets"] if "buckets" in c else [c.get("bucket", default_bucket(c["preset"]))]
    for b in buckets:
        _check_bucket(b)
    if len({tuple(b) for b in buckets}) != len(buckets):
        raise Refused("buckets: each size only once")
    previews = c.get("previews", [])
    if not isinstance(previews, list) or len(previews) > 4:
        raise Refused("previews: at most 4")
    for p in previews:
        if c["preset"] == "performance":
            if not (isinstance(p, dict) and set(p) == {"prompt", "reference_video"}
                    and isinstance(p["prompt"], str) and _job_path(p["reference_video"])):
                raise Refused("performance previews need {prompt, reference_video} (job-relative path)")
        elif c["preset"] == "music":
            if not (isinstance(p, dict) and set(p) == {"prompt", "audio"} and isinstance(p["prompt"], str) and _job_path(p["audio"])):
                raise Refused("music previews need {prompt, audio} (job-relative path to the sound)")
        elif not (isinstance(p, str) and 0 < len(p) <= 2000):
            raise Refused("previews must be prompt strings (≤ 2000 chars)")
    def pick(key, ok, why):
        if key in c and not ok(c[key]):
            raise Refused(f"{key}: {why}")
    isint = lambda v: isinstance(v, int) and not isinstance(v, bool)
    pick("learning_rate", lambda v: v in LEARNING_RATES, f"one of {list(LEARNING_RATES)}")
    pick("steps", lambda v: isint(v) and 50 <= v <= 10000, "integer 50–10000")
    pick("rank", lambda v: v in RANKS, f"one of {list(RANKS)}")
    pick("alpha", lambda v: v in RANKS, f"one of {list(RANKS)}")
    pick("layers", lambda v: v in ("attention", "attention+ff"), '"attention" or "attention+ff"')
    pick("voice", lambda v: isinstance(v, bool) and (c["preset"] == "actor" or v is False), "true/false, actor only")
    pick("start_frame", lambda v: isinstance(v, bool) and (c["preset"] in ("actor", "look", "music") or v is False),
         "true/false, actor, look or music only")
    pick("batch", lambda v: v in (1, 2, 4) and (len(buckets) == 1 or v == 1), "1, 2 or 4 (1 with several clip sizes)")
    pick("accumulation", lambda v: v in (1, 2, 4, 8), "1, 2, 4 or 8")
    pick("preview_steps", lambda v: isint(v) and 20 <= v <= 50, "integer 20–50")
    pick("guidance", lambda v: isinstance(v, (int, float)) and not isinstance(v, bool) and 1.0 <= v <= 7.0, "1.0–7.0")
    pick("seed", lambda v: isint(v) and 0 <= v <= 2147483647, "integer 0–2147483647")
    pick("vram", lambda v: v in ("full", "low"), '"full" or "low"')
    pick("resume", lambda v: _job_path(v) and re.fullmatch(r"resume/step_\d{5}", v) is not None, 'a job folder "resume/step_NNNNN"')
    steps = 50 if smoke else c.get("steps") or STEPS[c.get("length", "normal")]
    every = c.get("preview_every") or max(50, round(steps / 8 / 50) * 50)
    if not (isinstance(every, int) and 10 <= every <= steps):
        raise Refused("preview_every must be an integer between 10 and the number of steps")
    return {**c, "buckets": buckets, "previews": previews, "steps": steps, "every": every,
            "rank": c.get("rank") or RANK[c.get("strength", "normal")]}


def with_trigger(prompt: str, trigger: str) -> str:
    return prompt if trigger in prompt else f"{trigger}, {prompt}"  # the trainer docs: include the trigger in prompts


def build(c: dict, trainer_repo: Path, models_dir: Path, job_dir: Path) -> dict:
    c = check_choices(c)
    low = c.get("vram") == "low"
    base = LOW_VRAM_BASE if low and PRESETS[c["preset"]] == "configs/t2v_lora.yaml" else PRESETS[c["preset"]]
    cfg = yaml.safe_load((trainer_repo / "packages/ltx-trainer" / base).read_text())
    ts = cfg["training_strategy"]
    for key, rel in MODEL_FILES.items():
        ts["model"][key] = str(models_dir / rel)
    ts["model"]["load_text_encoder_in_8bit"] = low
    ts["lora"]["rank"] = c["rank"]
    ts["lora"]["alpha"] = c.get("alpha") or c["rank"]
    if c.get("layers") == "attention+ff":
        ts["lora"]["target_modules"] = list(ts["lora"]["target_modules"]) + FF_MODULES
    ts["data"]["dataset_file"] = str(job_dir / "dataset.json")
    ts["data"]["preprocessed_data_root"] = str(job_dir / ".precomputed")
    ts["data"]["resolution_buckets"] = c["buckets"]
    ts["data"]["lora_trigger"] = c["trigger"]
    if c.get("start_frame"):  # exactly Lightricks' i2v_lora.yaml: half the time the first frame is given
        ts["video"]["conditions"] = [{"type": "first_frame", "probability": 0.5}]
    picture_only = c["preset"] == "look" or (c["preset"] == "actor" and c.get("voice") is False)
    if picture_only:  # a look (or actor with voice off) is picture only: no audio branch, no audio in previews
        ts.pop("audio", None)
        ts["model"]["audio_vae_path"] = None
    w, h, f = max(c["buckets"], key=lambda b: b[2])  # previews at the longest clip size
    v = ts["validation"]
    if c["previews"]:
        if c["preset"] == "performance":
            v["samples"] = [{"prompt": with_trigger(p["prompt"], c["trigger"]),
                             "conditions": [{"type": "reference", "video": str(job_dir / p["reference_video"]),
                                             "include_in_output": True}]} for p in c["previews"]]
        elif c["preset"] == "music":  # exactly a2v_lora.yaml's validation samples: the sound is given, the picture is made
            v["samples"] = [{"prompt": with_trigger(p["prompt"], c["trigger"]),
                             "conditions": [{"type": "audio_to_video", "audio": str(job_dir / p["audio"])}]} for p in c["previews"]]
        else:
            v["samples"] = [{"prompt": with_trigger(p, c["trigger"])} for p in c["previews"]]
        v["video_dims"] = [w, h, f]
        v["generate_audio"] = c["preset"] in ("actor", "smoke") and not picture_only
        if c["preset"] == "music":
            # Everything else in the music preview is a2v_lora.yaml's own (steps 30, cfg 3/7, stg 1/1 blocks [28],
            # rescale 0.7, modality 3/3, generate_audio false):
            # https://raw.githubusercontent.com/Lightricks/LTX-2/main/packages/ltx-trainer/configs/a2v_lora.yaml
            # frame_rate stays their 25 (the owner's Klotho clips are 25 fps, checked 2026-11-19 with ffprobe).
            # One deliberate difference: video_dims = the training's own shape (768×448 · 97), not their
            # 576×576 · 89, so a preview shows what the add-on learned. Low VRAM keeps Lightricks' ≤ 49-frame cap below.
            pass  # nothing to override: their frame_rate 25 = the clips' rate
        cfg["validation"] = {"interval": c["every"], "skip_initial_validation": False}
    else:
        v["samples"] = []
        cfg["validation"] = {"interval": None, "skip_initial_validation": True}
    if "preview_steps" in c:
        v["inference_steps"] = c["preview_steps"]
    if "guidance" in c:
        v["video_cfg_scale"] = float(c["guidance"])
    if "seed" in c:
        cfg["seed"] = v["seed"] = c["seed"]
    if "learning_rate" in c:
        ts["optimizer"]["learning_rate"] = c["learning_rate"]
    cfg["optimization"]["batch_size"] = c.get("batch", cfg["optimization"]["batch_size"])
    cfg["optimization"]["gradient_accumulation_steps"] = c.get("accumulation", cfg["optimization"]["gradient_accumulation_steps"])
    if low:  # the same memory settings on every preset (the IC-LoRA config has no low-VRAM twin)
        ts["quantization"] = "int8-quanto"
        ts["optimizer"]["optimizer_type"] = "adamw8bit"
        cfg["optimization"]["offload_optimizer_during_validation"] = True
        if v.get("video_dims"):
            v["video_dims"] = [w, h, min(f, 49)]
    cfg["optimization"]["steps"] = c["steps"]
    # Resume = Lightricks' own (https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-trainer/docs/training-guide.md#resume-training):
    # load_checkpoint = a step dir; "minimal" (their default, written out) = weights + step + scheduler + RNG, fresh optimizer.
    cfg["checkpoints"].update({"interval": c["every"], "keep_last_n": -1, "save_training_state": "minimal",
                               "load_checkpoint": str(job_dir / c["resume"]) if c.get("resume") else None})
    cfg["output_dir"] = str(job_dir / "out")
    cfg["wandb"]["enabled"] = False
    return cfg


if __name__ == "__main__":
    if len(sys.argv) != 5:
        sys.exit(__doc__)
    try:
        out = build(json.loads(Path(sys.argv[1]).read_text()), Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4]))
    except Refused as e:
        print(f"refused: {e}", file=sys.stderr)
        sys.exit(2)
    yaml.safe_dump(out, sys.stdout, sort_keys=False, allow_unicode=True)
