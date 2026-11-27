#!/usr/bin/env python3
"""run_train.py — runs ON THE POD inside the trainer's venv. Same steps as Lightricks' scripts/train.py
(LtxTrainerConfig.from_dict → LtxvTrainer.train), plus an honest progress file the gate reports:

  progress.json  {"phase": "starting"|"training"|"done"|"failed", "step", "total", "metrics": {"train/loss": …},
                  "s_per_step", "wall_s_per_step", "first_step_ts", "save_every", "resumed_from", "checkpoint", "error",
                  "stage", "now", "stages": {stage: {"started", "ended"}}, "previews_at", "ts"}

stage = which step of the Training page's list runs now (load · train · finish · done; the gate owns download · prepare),
now = what it is doing, in plain words ("Loading LTX", "Making previews 2 of 3 (step 0)", "Saving version (step 250)").
Both come from Lightricks' OWN hooks (wrapped, never parsed out of log text): LtxvTrainer._build_and_prepare (models
load), _run_training_loop, _run_validation + TrainingProgress.start_sampling / SamplingContext.start_video (one preview
at a time), _save_checkpoint, _finalize_training. previews_at = the step whose previews are being made now (else null).

wall_s_per_step = WALL time between this run's steps (the trainer's own s_per_step is not the per-step time — live
2026-11-12: 74.9 vs ≈15.5 s wall); the app's hours check uses it. A RESUMED run (checkpoints.load_checkpoint set) must
really continue: Lightricks falls back to step 0 when the resume fingerprint differs ("Missing training state or
incompatible resume metadata also falls back to saved weights at step 0" — docs/training-guide.md, Resume Training),
so the first step is checked and a silent restart fails loudly instead.

Step and total come from the trainer's own step_callback; metrics (loss, learning rate) from the values the trainer
hands to its progress display (TrainingProgress.update_training). Nothing is parsed out of log text.
  run_train.py <config.yaml> <progress.json>
  run_train.py --preprocess <their scripts/preprocess.py> <config.yaml> <progress.json>
      = Lightricks' preprocess.py run as-is (runpy), with "Preparing clips 30 of 68" written from THEIR progress hook
        (ltx_trainer.preprocessing.common.preprocessing_progress — the advance() each encoder calls per clip).
"""
import contextlib
import json
import runpy
import sys
import time
import traceback
from pathlib import Path

state = {"phase": "starting", "step": 0, "total": None, "metrics": {}, "s_per_step": None, "wall_s_per_step": None,
         "first_step_ts": None, "save_every": None, "resumed_from": None, "checkpoint": None, "error": None,
         "stage": None, "now": None, "stages": {}, "previews_at": None}
first = {}  # the first step this process saw: {"step", "t"}
out: Path = Path("progress.json")


def write():
    state["ts"] = int(time.time())
    tmp = out.with_suffix(".tmp")
    tmp.write_text(json.dumps(state))
    tmp.replace(out)  # atomic: the gate never reads half a file


def say(now, stage=None):
    """The plain-words line (+ a new stage: the open one ends now). Written at once — the page shows it live."""
    t = int(time.time())
    if stage and stage != state["stage"]:
        if state["stage"] in state["stages"]:
            state["stages"][state["stage"]]["ended"] = t
        state["stages"][stage] = {"started": t, "ended": None}
        state["stage"] = stage
    state["now"] = now
    write()


# Lightricks' preprocess progress descriptions (preprocessing/encode.py, captions.py) → the page's words.
PREP_WORDS = {"Processing videos": "Preparing clips", "Encoding audio": "Preparing clip sound",
              "Processing captions": "Preparing captions"}


def preview_sound(cfg_path):
    """Music previews (a2v_lora.yaml's `audio_to_video` sample): the test clip's own sound as a .wav — Lightricks' example
    is a .wav and their validation runner reads it with torchaudio.load. The app sends `tests/<clip>.wav`; the gate
    downloaded `tests/<clip>`; ffmpeg (installed by setup-trainer.sh) pulls the sound out. A missing sound fails loudly."""
    import subprocess

    import yaml

    cfg = yaml.safe_load(cfg_path.read_text()) or {}
    # Lightricks keeps the samples under training_strategy.validation (a2v_lora.yaml: "Content lives under
    # training_strategy.validation"); top-level `validation` only holds the interval. Reading only the top level found
    # no samples, made no .wav, and run 1 (2026-11-21) failed in their preprocess. Both places are read.
    samples = [*(((cfg.get("training_strategy") or {}).get("validation") or {}).get("samples") or []),
               *((cfg.get("validation") or {}).get("samples") or [])]
    for sample in samples:
        for c in sample.get("conditions") or []:
            if c.get("type") != "audio_to_video":
                continue
            wav = Path(c["audio"])
            if wav.suffix == ".wav" and not wav.is_file() and wav.with_suffix("").is_file():
                r = subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-i", str(wav.with_suffix("")), "-vn", str(wav)],
                                   capture_output=True, text=True)
                if r.returncode:
                    raise RuntimeError(f"could not take the sound out of test clip {wav.with_suffix('').name}: {r.stderr.strip()[-300:]}")
            if not wav.is_file():
                raise RuntimeError(f"music preview: no sound file {wav.name} on the GPU")


def preprocess(script):
    import ltx_trainer.preprocessing.common as common

    orig = common.preprocessing_progress

    @contextlib.contextmanager
    def counted(description, total):
        words = PREP_WORDS.get(description, description)
        with orig(description, total) as advance:
            done = 0
            say(f"{words} 0 of {total}")

            def step():
                nonlocal done
                advance()
                done += 1
                say(f"{words} {done} of {total}")

            yield step

    common.preprocessing_progress = counted
    for mod in ("encode", "captions", "decode"):  # they imported it by name: patch their copy too
        m = __import__(f"ltx_trainer.preprocessing.{mod}", fromlist=["x"])
        if hasattr(m, "preprocessing_progress"):
            m.preprocessing_progress = counted
    say("Preparing clips")  # the gate owns the "prepare" stage's times
    preview_sound(cfg_path)  # before their script: the previews' sound exists before training starts
    sys.argv = [script, str(cfg_path)]
    runpy.run_path(script, run_name="__main__")  # their typer app; its exit code is the process's


def install_hooks():
    """Wrap Lightricks' own methods so each writes what it is doing (the settings lock calls this on their classes)."""
    from ltx_trainer import progress as ltx_progress
    from ltx_trainer.trainer import LtxvTrainer

    def wrap(cls, name, before, after=None):
        orig = getattr(cls, name)

        def hooked(self, *a, **kw):
            back = state["now"]
            before(self, *a, **kw)
            try:
                return orig(self, *a, **kw)
            finally:
                (after or (lambda *_: say(back)))(self)

        setattr(cls, name, hooked)

    _orig_update = ltx_progress.TrainingProgress.update_training

    def _capture(self, *, metrics, step_time, advance=True):
        state["metrics"] = {k: float(v) for k, v in metrics.items()}
        state["s_per_step"] = round(float(step_time), 3)
        return _orig_update(self, metrics=metrics, step_time=step_time, advance=advance)

    ltx_progress.TrainingProgress.update_training = _capture
    previews = {"n": 0}

    def _sampling(self, *a, **kw):
        previews["n"] = kw.get("num_prompts", a[0] if a else 0)

    wrap(ltx_progress.TrainingProgress, "start_sampling", _sampling, after=lambda *_: None)
    wrap(ltx_progress.SamplingContext, "start_video",
         lambda self, *a, **kw: say(f"Making previews {kw.get('video_idx', a[0] if a else 0) + 1} of {previews['n']} "
                                    f"(step {state['previews_at']})"), after=lambda *_: None)

    def _validation_start(self, *a, **kw):
        state["previews_at"] = max(self._global_step, 0)
        say(f"Making previews (step {state['previews_at']})")

    def _validation_end(self):
        state["previews_at"] = None
        say("Training")

    wrap(LtxvTrainer, "_run_validation", _validation_start, _validation_end)
    wrap(LtxvTrainer, "_save_checkpoint", lambda self: say(f"Saving version (step {self._global_step})"))
    wrap(LtxvTrainer, "_build_and_prepare", lambda self: say("Loading LTX", "load"), after=lambda *_: None)
    wrap(LtxvTrainer, "_run_training_loop", lambda self, *a: say("Training", "train"), after=lambda *_: None)
    wrap(LtxvTrainer, "_finalize_training", lambda self, *a: say(f"Saving the last version (step {self._global_step})", "finish"),
         after=lambda *_: None)


def train():
    import yaml
    from ltx_trainer.config import LtxTrainerConfig
    from ltx_trainer.trainer import LtxvTrainer

    install_hooks()

    def resume_step(cfg) -> int | None:
        """The step the run must continue from (metadata.json global_step of load_checkpoint), or None for a fresh run."""
        load = cfg.checkpoints.load_checkpoint
        if not load:
            return None
        return int(json.loads((Path(load) / "metadata.json").read_text())["global_step"])

    def on_step(step, total, _last_validation):
        now = time.time()
        if not first:
            first.update(step=int(step), t=now)
            state["first_step_ts"] = int(now)
            want = state["resumed_from"]
            if want is not None and int(step) != want + 1:
                raise RuntimeError(f"the trainer did not continue from step {want} (it started at step {step}) — the saved "
                                   "run's settings differ from this one; nothing was continued")
        elif int(step) > first["step"]:
            state["wall_s_per_step"] = round((now - first["t"]) / (int(step) - first["step"]), 2)
        state.update(phase="training", step=int(step), total=int(total))
        write()

    config = LtxTrainerConfig.from_dict(yaml.safe_load(cfg_path.read_text()))
    state["total"] = config.optimization.steps
    state["save_every"] = config.checkpoints.interval
    state["resumed_from"] = resume_step(config)
    say("Loading LTX", "load")
    checkpoint, _stats = LtxvTrainer(config).train(disable_progress_bars=True, step_callback=on_step)
    state.update(phase="done", checkpoint=str(checkpoint))
    say("Done", "done")


if __name__ == "__main__":
    pre = sys.argv[1] == "--preprocess"
    if pre:
        script, cfg_path, out = sys.argv[2], Path(sys.argv[3]), Path(sys.argv[4])
    else:
        cfg_path, out = Path(sys.argv[1]), Path(sys.argv[2])
    try:
        preprocess(script) if pre else train()
    except SystemExit:
        raise
    except Exception as e:  # loud: the reason reaches the gate, the app and the receipt
        state.update(phase="failed", error=f"{type(e).__name__}: {e}"[:2000])
        write()
        traceback.print_exc()
        sys.exit(1)
