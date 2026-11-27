#!/usr/bin/env python3
"""THE SETTINGS LOCK. Run: python gpu-pod/train/test_make_config.py <LTX-2 checkout at the pinned commit>
Every Training Studio preset → make_config.py → Lightricks' OWN checker (ltx_trainer.config.LtxTrainerConfig).
A setting the page can send that the trainer would reject fails here, not in a paid run. Bad choices are refused.
Needs ltx-core + ltx-trainer importable (CI installs them; see .github/workflows/lab-lock.yml).
"""
import json
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, os.path.dirname(__file__))
import make_config as M  # noqa: E402

repo = Path(sys.argv[1] if len(sys.argv) > 1 else os.environ.get("LTX2_REPO", ""))
fails = []


def check(name, cond):
    print(("✅ " if cond else "❌ ") + name)
    cond or fails.append(name)


def refused(c):
    try:
        M.check_choices(c)
        return False
    except M.Refused:
        return True


ok = {"preset": "actor", "trigger": "ANA_OBJ"}
# a) refusals — the page can't send a surprise
check("unknown choice refused", refused({**ok, "optimizer_type": "sgd"}))
check("learning rate outside the list refused", refused({**ok, "learning_rate": 1}))
check("rank outside the list refused", refused({**ok, "rank": 48}))
check("exact steps out of range refused", refused({**ok, "steps": 20}))
check("layers not in the list refused", refused({**ok, "layers": "everything"}))
check("voice on for a look refused", refused({"preset": "look", "trigger": "L_K", "voice": True}))
check("start frame for performance refused", refused({"preset": "performance", "trigger": "P_K", "start_frame": True}))
check("batch 3 refused", refused({**ok, "batch": 3}))
check("guidance 9 refused", refused({**ok, "guidance": 9}))
check("seed as text refused", refused({**ok, "seed": "42"}))
check("vram not full/low refused", refused({**ok, "vram": "tiny"}))
check("bucket over 1920×1088 pixels refused (portrait too)", refused({**ok, "bucket": [1280, 1920, 121]}))
check("portrait 704×1280 accepted", not refused({**ok, "bucket": [704, 1280, 121]}))
check("bad preset refused", refused({**ok, "preset": "full_finetune"}))
check("bad trigger refused (spaces)", refused({**ok, "trigger": "ana obj"}))
check("bucket not multiple of 32 refused", refused({**ok, "bucket": [1000, 704, 121]}))
check("bucket frames not 8n+1 refused", refused({**ok, "bucket": [1280, 704, 120]}))
check("bucket over 1920×1088 refused", refused({**ok, "bucket": [3840, 2176, 121]}))
check("more than 4 previews refused", refused({**ok, "previews": ["a"] * 5}))
check("performance preview path escaping the job refused",
      refused({"preset": "performance", "trigger": "ANA_PERF", "previews": [{"prompt": "x", "reference_video": "../../etc/passwd"}]}))
check("performance preview absolute path refused",
      refused({"preset": "performance", "trigger": "ANA_PERF", "previews": [{"prompt": "x", "reference_video": "/root/a.mp4"}]}))
check("resume outside the job refused", refused({**ok, "resume": "../other/step_01000"}))
check("resume not a step dir refused", refused({**ok, "resume": "resume/latest"}))
check("resume step dir accepted", not refused({**ok, "resume": "resume/step_01250"}))
check("good choices accepted", not refused({**ok, "length": "long", "strength": "strong", "bucket": [960, 544, 97], "previews": ["a woman waits"]}))
# the SAME cases the app's checkChoices runs (src/__tests__/training-choices.test.ts): both sides must agree
for case in json.loads((Path(__file__).parent / "choice-cases.json").read_text())["cases"]:
    check(f"shared: {case['name']}", refused(case["choices"]) is case["refused"])
    if "buckets" in case:
        check(f"shared: {case['name']} (clip sizes)", M.check_choices(case["choices"])["buckets"] == case["buckets"])

# b) every preset → a config Lightricks' own checker accepts
try:
    from ltx_trainer.config import LtxTrainerConfig
except Exception as e:  # loud: the lock is not complete without the real checker
    print(f"❌ ltx_trainer not importable ({e}) — install ltx-core + ltx-trainer from the pinned LTX-2 checkout")
    sys.exit(1)

cases = {
    "actor": {"preset": "actor", "trigger": "ANA_OBJ", "previews": ["ANA_OBJ, close-up, she waits by the window"]},
    "look": {"preset": "look", "trigger": "OBJETOS_LOOK", "length": "short", "strength": "light", "previews": ["a rainy street at night"]},
    "performance": {"preset": "performance", "trigger": "ANA_PERF",
                    "previews": [{"prompt": "she says the line", "reference_video": "refs/take03.mp4"}]},
    "smoke": {"preset": "smoke", "trigger": "SMOKE_T", "bucket": [512, 512, 49], "previews": ["a red ball rolls"]},
    "no previews": {"preset": "actor", "trigger": "ANA_OBJ"},
    "advanced, every knob": {"preset": "actor", "trigger": "ANA_OBJ", "bucket": [704, 1280, 121], "learning_rate": 5e-5,
                             "steps": 3000, "rank": 64, "alpha": 32, "layers": "attention+ff", "start_frame": True,
                             "batch": 2, "accumulation": 4, "preview_every": 500, "preview_steps": 40, "guidance": 4.0,
                             "seed": 7, "previews": ["she turns to the window"]},
    "actor, voice off": {"preset": "actor", "trigger": "ANA_OBJ", "voice": False, "previews": ["she waits"]},
    "actor, low VRAM": {"preset": "actor", "trigger": "ANA_OBJ", "vram": "low", "previews": ["she waits"]},
    "look, low VRAM": {"preset": "look", "trigger": "OBJETOS_LOOK", "vram": "low", "previews": ["a rainy street"]},
    "performance, low VRAM": {"preset": "performance", "trigger": "ANA_PERF", "vram": "low",
                              "previews": [{"prompt": "she says the line", "reference_video": "refs/take03.mp4"}]},
    "music": {"preset": "music", "trigger": "KLOTHO_ORCH",
              "previews": [{"prompt": "close on the horns", "audio": "clips/horns_01.mp4"}]},
    "music, three lengths + start frame": {"preset": "music", "trigger": "KLOTHO_ORCH", "start_frame": True, "batch": 1,
                                           "buckets": [[1280, 704, 49], [1280, 704, 97], [1280, 704, 121]],
                                           "previews": [{"prompt": "the conductor lifts both arms", "audio": "clips/horns_01.mp4"}]},
    "music, low VRAM": {"preset": "music", "trigger": "KLOTHO_ORCH", "vram": "low",
                        "previews": [{"prompt": "wide of the full orchestra", "audio": "clips/horns_01.mp4"}]},
    # the Studio's held-out test clips (training-readiness.ts previewsFor): the sound = tests/<clip>.wav (run_train.py extracts it)
    "music, 3 test clips": {"preset": "music", "trigger": "KLOTHO_ORCH",
                            "previews": [{"prompt": f"test clip {i}", "audio": f"tests/held{i}.mp4.wav"} for i in (1, 2, 3)]},
    "actor, continued (resume)": {"preset": "actor", "trigger": "ANA_OBJ", "resume": "resume/step_01250", "previews": ["she waits"]},
    "look, two lengths": {"preset": "look", "trigger": "OBJETOS_LOOK", "buckets": [[960, 544, 49], [960, 544, 97]],
                          "previews": ["a rainy street"]},
}
with tempfile.TemporaryDirectory() as t:
    models, job = Path(t) / "models", Path(t) / "job"
    for rel in M.MODEL_FILES.values():  # the checker only asks that the files exist
        (models / rel).parent.mkdir(parents=True, exist_ok=True)
        (models / rel).touch()
    (job / "refs").mkdir(parents=True)
    (job / "refs/take03.mp4").touch()
    (job / "clips").mkdir(parents=True)
    (job / "clips/horns_01.mp4").touch()
    (job / "dataset.json").write_text("[]")
    pre = job / ".precomputed"
    for name, choices in cases.items():
        cfg = M.build(choices, repo, models, job)
        # the two moments on the pod, exactly as Lightricks' scripts load it:
        #   preprocess.py → mode "preprocess" (latents folder not made yet) · train → mode "train" (folder exists)
        ok_all = True
        for mode in ("preprocess", "train"):
            if mode == "preprocess" and pre.exists():
                pre.rmdir()
            if mode == "train":
                pre.mkdir(exist_ok=True)
            try:
                LtxTrainerConfig.from_dict(json.loads(json.dumps(cfg)), mode=mode)
            except Exception as e:
                ok_all = False
                check(f"preset '{name}' → Lightricks' checker accepts it ({mode}: {str(e)[:300]})", False)
        if not ok_all:
            continue
        check(f"preset '{name}' → Lightricks' checker accepts it (preprocess + train)", True)
        ts = cfg["training_strategy"]
        check(f"  '{name}': model = the pod's Dev transformer", ts["model"]["model_path"].endswith("ltx-2.5-22b-dev-transformer-bf16.safetensors"))
        check(f"  '{name}': trigger + output inside the job, W&B off",
              ts["data"].get("lora_trigger") == choices["trigger"] and cfg["output_dir"] == str(job / "out") and cfg["wandb"]["enabled"] is False)
        check(f"  '{name}': every preview prompt carries the trigger",
              all(choices["trigger"] in s["prompt"] for s in ts["validation"]["samples"]))
        check(f"  '{name}': keeps every saved version (pick any step later)", cfg["checkpoints"]["keep_last_n"] == -1)
    look = M.build(cases["look"], repo, models, job)["training_strategy"]
    check("look trains picture only (no audio branch)", "audio" not in look and look["model"]["audio_vae_path"] is None)
    adv = M.build(cases["advanced, every knob"], repo, models, job)
    ats = adv["training_strategy"]
    check("advanced: every knob lands where Lightricks reads it",
          ats["optimizer"]["learning_rate"] == 5e-5 and adv["optimization"]["steps"] == 3000
          and ats["lora"]["rank"] == 64 and ats["lora"]["alpha"] == 32 and set(M.FF_MODULES) <= set(ats["lora"]["target_modules"])
          and ats["video"]["conditions"] == [{"type": "first_frame", "probability": 0.5}]
          and adv["optimization"]["batch_size"] == 2 and adv["optimization"]["gradient_accumulation_steps"] == 4
          and ats["validation"]["inference_steps"] == 40 and ats["validation"]["video_cfg_scale"] == 4.0
          and adv["seed"] == 7 and ats["data"]["resolution_buckets"] == [[704, 1280, 121]]
          and adv["checkpoints"]["interval"] == 500)
    off = M.build(cases["actor, voice off"], repo, models, job)["training_strategy"]
    check("actor with voice off trains picture only", "audio" not in off and off["validation"]["generate_audio"] is False)
    for name in ("actor, low VRAM", "performance, low VRAM"):
        lc = M.build(cases[name], repo, models, job)
        lt = lc["training_strategy"]
        check(f"{name}: Lightricks' low-VRAM memory settings (8-bit encoder, int8 model, 8-bit optimizer, offload, previews ≤ 49 frames)",
              lt["model"]["load_text_encoder_in_8bit"] is True and lt["quantization"] == "int8-quanto"
              and lt["optimizer"]["optimizer_type"] == "adamw8bit" and lc["optimization"]["offload_optimizer_during_validation"] is True
              and lt["validation"]["video_dims"][2] <= 49)
    full = M.build(cases["actor"], repo, models, job)
    check("full VRAM (default) keeps the full-quality settings", full["training_strategy"]["model"]["load_text_encoder_in_8bit"] is False
          and full["training_strategy"].get("quantization") is None and full["training_strategy"]["optimizer"]["optimizer_type"] == "adamw")
    mu = M.build(cases["music"], repo, models, job)
    mts = mu["training_strategy"]
    check("music = Lightricks' A2V: picture learned, sound frozen (the condition), audio VAE kept",
          mts["video"]["is_generated"] is True and mts["audio"]["is_generated"] is False
          and mts["model"]["audio_vae_path"] is not None)
    check("music previews = A2V previews: the clip's sound is given, no sound generated",
          mts["validation"]["samples"][0]["conditions"] == [{"type": "audio_to_video", "audio": str(job / "clips/horns_01.mp4")}]
          and mts["validation"]["generate_audio"] is False and mts["validation"]["generate_video"] is True)
    ml = M.build(cases["music, three lengths + start frame"], repo, models, job)
    check("three lengths → three buckets, batch 1, previews at the longest, start frame on the picture",
          ml["training_strategy"]["data"]["resolution_buckets"] == [[1280, 704, 49], [1280, 704, 97], [1280, 704, 121]]
          and ml["optimization"]["batch_size"] == 1 and ml["training_strategy"]["validation"]["video_dims"] == [1280, 704, 121]
          and ml["training_strategy"]["video"]["conditions"] == [{"type": "first_frame", "probability": 0.5}])
    mp = mts["validation"]
    check("music previews = a2v_lora.yaml's own, except the training's shape 768×448 · 97 (frame_rate their 25)",
          mts["data"]["resolution_buckets"] == [[768, 448, 97]] and mp["video_dims"] == [768, 448, 97]
          and mp["frame_rate"] == 25.0 and mp["inference_steps"] == 30 and mp["video_cfg_scale"] == 3.0
          and mp["audio_cfg_scale"] == 7.0 and mp["video_stg_scale"] == 1.0 and mp["audio_stg_scale"] == 1.0
          and mp["stg_blocks"] == [28] and mp["guidance_rescale"] == 0.7
          and mp["video_modality_guidance_scale"] == 3.0 and mp["audio_modality_guidance_scale"] == 3.0)
    check("actor previews keep Lightricks' frame rate (only music moves to 24)",
          full["training_strategy"]["validation"]["frame_rate"] == 25.0)
    mv = M.build(cases["music, low VRAM"], repo, models, job)["training_strategy"]
    check("music, low VRAM: same memory settings, still A2V, Lightricks' low-VRAM preview cap (≤ 49 frames)",
          mv["quantization"] == "int8-quanto" and mv["audio"]["is_generated"] is False
          and mv["validation"]["video_dims"] == [768, 448, 49])
    rc = M.build(cases["actor, continued (resume)"], repo, models, job)
    fresh = M.build({k: v for k, v in cases["actor, continued (resume)"].items() if k != "resume"}, repo, models, job)
    check("resume = Lightricks' load_checkpoint on the step dir, 'minimal' state, same total steps",
          rc["checkpoints"]["load_checkpoint"] == str(job / "resume/step_01250") and rc["checkpoints"]["save_training_state"] == "minimal"
          and rc["optimization"]["steps"] == fresh["optimization"]["steps"])
    check("a fresh run loads nothing and still saves the resume state ('minimal')",
          fresh["checkpoints"]["load_checkpoint"] is None and fresh["checkpoints"]["save_training_state"] == "minimal")
    rc_only = {k: v for k, v in rc.items() if k != "checkpoints"}
    check("resume changes nothing but checkpoints.load_checkpoint", rc_only == {k: v for k, v in fresh.items() if k != "checkpoints"}
          and {**rc["checkpoints"], "load_checkpoint": None} == fresh["checkpoints"])
    # the Studio's held-out test clips → 3 music previews (training-readiness.ts previewsFor): a2v_lora.yaml's samples
    hv = M.build(cases["music, 3 test clips"], repo, models, job)
    check("3 test clips → 3 music samples, each the clip's own sound (audio_to_video), step 0 + every 250",
          [s_["conditions"] for s_ in hv["training_strategy"]["validation"]["samples"]]
          == [[{"type": "audio_to_video", "audio": str(job / f"tests/held{i}.mp4.wav")}] for i in (1, 2, 3)]
          and hv["validation"] == {"interval": 250, "skip_initial_validation": False}
          and all(s_["prompt"].startswith("KLOTHO_ORCH, ") for s_ in hv["training_strategy"]["validation"]["samples"]))
    check("no test clips → no previews (the app says so on the Ready panel)",
          M.build({"preset": "music", "trigger": "KLOTHO_ORCH"}, repo, models, job)["validation"] == {"interval": None, "skip_initial_validation": True})
    check("smoke is 50 steps", M.build(cases["smoke"], repo, models, job)["optimization"]["steps"] == 50)

# c) the two trainer hooks run_train.py relies on still exist at this pin (an upstream rename fails CI, not a pod)
import inspect  # noqa: E402

from ltx_trainer import progress as ltx_progress  # noqa: E402
from ltx_trainer.trainer import LtxvTrainer  # noqa: E402

check("trainer.train(step_callback=…) exists", "step_callback" in inspect.signature(LtxvTrainer.train).parameters)
upd = getattr(ltx_progress.TrainingProgress, "update_training", None)
check("TrainingProgress.update_training(metrics, step_time) exists",
      upd is not None and {"metrics", "step_time"} <= set(inspect.signature(upd).parameters))

# c2) the LIVE words (owner 2026-11-20): run_train.py's wrappers on Lightricks' OWN classes say what each step does
import importlib.util  # noqa: E402
import runpy  # noqa: E402

spec = importlib.util.spec_from_file_location("run_train", Path(__file__).parent / "run_train.py")
RT = importlib.util.module_from_spec(spec)
spec.loader.exec_module(RT)  # __main__ guard: nothing runs
for name in ("_build_and_prepare", "_run_training_loop", "_run_validation", "_save_checkpoint", "_finalize_training"):
    check(f"LtxvTrainer.{name} exists (run_train.py wraps it for the live words)", callable(getattr(LtxvTrainer, name, None)))
check("TrainingProgress.start_sampling(num_prompts, …) + SamplingContext.start_video(video_idx) exist",
      "num_prompts" in inspect.signature(ltx_progress.TrainingProgress.start_sampling).parameters
      and "video_idx" in inspect.signature(ltx_progress.SamplingContext.start_video).parameters)
import ltx_trainer.preprocessing.encode as ltx_encode  # noqa: E402
import ltx_trainer.preprocessing.captions as ltx_captions  # noqa: E402

src = inspect.getsource(ltx_encode) + inspect.getsource(ltx_captions)
check("Lightricks' preprocess progress names = the ones run_train.py words (Processing videos / Encoding audio / captions)",
      all(f'preprocessing_progress("{d}"' in src for d in RT.PREP_WORDS))
NAMES = ("_build_and_prepare", "_run_training_loop", "_run_validation", "_save_checkpoint", "_finalize_training")
saved = {n: getattr(LtxvTrainer, n) for n in NAMES}
saved_p = (ltx_progress.TrainingProgress.update_training, ltx_progress.TrainingProgress.start_sampling, ltx_progress.SamplingContext.start_video)
with tempfile.TemporaryDirectory() as t:
    RT.out = Path(t) / "progress.json"
    seen = []
    read = lambda: json.loads(RT.out.read_text())  # noqa: E731

    def stand_in(name):  # the heavy work replaced; the wrappers + THEIR progress classes are what is proven
        def run(self, *a, **k):
            if name == "_run_validation":  # what their runner does: start_sampling, then start_video per preview
                a[0].start_sampling(num_prompts=3, num_steps=30).start_video(1)
            seen.append((name, read()["now"], read()["previews_at"]))
        return run

    for n in NAMES:
        setattr(LtxvTrainer, n, stand_in(n))
    RT.install_hooks()

    class Fake:
        _global_step = 250

    LtxvTrainer._build_and_prepare(Fake())
    LtxvTrainer._run_training_loop(Fake(), None, None)
    LtxvTrainer._run_validation(Fake(), ltx_progress.TrainingProgress(enabled=False, total_steps=10))
    check("previews: 'Making previews 2 of 3 (step 250)' (their start_video index, their num_prompts), previews_at 250",
          ("_run_validation", "Making previews 2 of 3 (step 250)", 250) in seen)
    check("after the previews: back to 'Training', previews_at cleared", read()["now"] == "Training" and read()["previews_at"] is None)
    LtxvTrainer._save_checkpoint(Fake())
    check("saving: 'Saving version (step 250)' while it saves, 'Training' after",
          ("_save_checkpoint", "Saving version (step 250)", None) in seen and read()["now"] == "Training")
    LtxvTrainer._finalize_training(Fake(), 0.0)
    r = read()
    check("stages: load → train → finish, each ended when the next started ('Loading LTX' while models load)",
          list(r["stages"]) == ["load", "train", "finish"] and r["stages"]["load"]["ended"] and r["stages"]["train"]["ended"]
          and r["stage"] == "finish" and ("_build_and_prepare", "Loading LTX", None) in seen)
    # preprocess: THEIR progress hook (imported by name into encode.py) counts the clips
    fake = Path(t) / "fake_preprocess.py"
    fake.write_text("from ltx_trainer.preprocessing import encode\n"
                    "with encode.preprocessing_progress('Processing videos', total=2) as adv:\n    adv()\n    adv()\n")
    RT.cfg_path = Path(t) / "config.yaml"
    RT.cfg_path.write_text("validation: {samples: []}\n")  # no music previews: nothing to extract
    RT.preprocess(str(fake))
    check("preprocess: 'Preparing clips 2 of 2' from Lightricks' own preprocessing_progress", read()["now"] == "Preparing clips 2 of 2")
    # music previews: the test clip's sound → tests/<clip>.wav before their preprocess runs; missing = loud
    import shutil, subprocess, yaml  # noqa: E401
    wav = Path(t) / "tests/held1.mp4.wav"
    wav.parent.mkdir(exist_ok=True)
    # the REAL layout make_config writes (a2v_lora.yaml): samples under training_strategy.validation, top level = interval
    # only. Run 1 (2026-11-21) failed because preview_sound read the top level and this test fed it that wrong shape.
    RT.cfg_path.write_text(yaml.safe_dump({"training_strategy": {"validation": {"samples": [{"prompt": "p", "conditions": [
        {"type": "audio_to_video", "audio": str(wav)}]}]}}, "validation": {"interval": 250, "skip_initial_validation": False}}))
    try:
        RT.preview_sound(RT.cfg_path)
        check("a music preview with no test clip on the GPU fails loudly", False)
    except RuntimeError as e:
        check("a music preview with no test clip on the GPU fails loudly", "held1.mp4.wav" in str(e))
    if shutil.which("ffmpeg"):
        subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "sine=d=1", "-f", "lavfi", "-i", "color=d=1:s=64x64",
                        "-shortest", str(wav.with_suffix(""))], check=True)
        RT.preview_sound(RT.cfg_path)
        check("music preview sound: ffmpeg takes it out of the test clip as a .wav", wav.is_file() and wav.read_bytes()[:4] == b"RIFF")
    else:
        print("  (ffmpeg not here: sound extraction not run — setup-trainer.sh installs it on the pod)")
for n, f in saved.items():
    setattr(LtxvTrainer, n, f)
ltx_progress.TrainingProgress.update_training, ltx_progress.TrainingProgress.start_sampling, ltx_progress.SamplingContext.start_video = saved_p

# d) Lightricks' checkpoint layout the gate's resume relies on (train_api RESUME_FILES, step_NNNNN dirs)
from ltx_trainer import checkpoint_manager as ltx_ckpt  # noqa: E402

check("checkpoint files = weights.safetensors + state.pt + metadata.json",
      (ltx_ckpt.WEIGHTS_FILE, ltx_ckpt.STATE_FILE, ltx_ckpt.METADATA_FILE) == ("weights.safetensors", "state.pt", "metadata.json"))
with tempfile.TemporaryDirectory() as t:
    cm = ltx_ckpt.CheckpointManager(t, precision="bfloat16", keep_last_n=-1)
    check("a saved step dir is named step_NNNNN (step 1250 → step_01250)", cm.step_dir(1250).name == "step_01250")
    sd = cm.step_dir(1250)
    sd.mkdir(parents=True)
    (sd / "weights.safetensors").touch()
    (sd / "state.pt").touch()
    fp = {"optimizer_type": "adamw", "scheduler_type": "linear", "training_mode": "lora", "lora_rank": 32}
    (sd / "metadata.json").write_text(json.dumps({"format_version": 1, "global_step": 1250, "resume_fingerprint": fp}))
    plan = cm.resolve(str(sd), no_resume=False, expected_fingerprint=fp)
    check("resolve(step dir, same fingerprint) → continues at its global_step", plan.initial_step == 1250 and plan.resume_dir == sd)
    plan = cm.resolve(str(sd), no_resume=False, expected_fingerprint={**fp, "lora_rank": 64})
    check("resolve(other fingerprint) → step 0 (why run_train.py checks the first step and fails loudly)", plan.initial_step == 0)

print(f"\n{'SETTINGS LOCK OK' if not fails else f'SETTINGS LOCK FAILED: {len(fails)}'}")
sys.exit(1 if fails else 0)
