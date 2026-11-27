# `gpu-pod/train/` — Training Studio → Lightricks' ltx-trainer (on the pod)

Design: `lab/TRAINING-DESIGN.md`. Installed on a pod by `../setup-trainer.sh` (profiles `train` / `both`) into
`$POD_ROOT/train-kit/`; run by the gate's training door (`../gate/train_api.py`).

## Files
- `make_config.py` — the Studio's ~6 choices (preset · trigger · length · strength · bucket · previews) → a full
  ltx-trainer YAML built ON Lightricks' example configs (`t2v_lora.yaml`, `v2v_ic_lora.yaml`). Model paths = the pod's
  LTX-2.5 split pack (Dev transformer, Gemma 4 encoder, video + audio VAE). Anything outside the lists is refused (exit 2).
  `music` = `a2v_lora.yaml` (sound frozen, picture learned; previews `{prompt, audio}` → `audio_to_video`). `buckets` =
  1–3 sizes → `resolution_buckets` (batch 1 when > 1; previews at the longest). No size sent → `default_bucket(preset)`
  (music 768×448 · 97, others 1280×704 · 121 = the app's `defaultBucket`). Music previews = a2v_lora.yaml's own except
  `frame_rate` 24 (the clips' rate) and `video_dims` = the training's shape (low VRAM: ≤ 49 frames, Lightricks').
- `choice-cases.json` — refusal cases shared with the app's `training-choices.test.ts`; both sides run every one. A case
  with `buckets` also checks the clip sizes both sides resolve (the preset default when none is sent).
- `run_train.py` — runs in the trainer's venv: `LtxTrainerConfig.from_dict` → `LtxvTrainer.train(step_callback=…)`, exactly
  like Lightricks' `scripts/train.py`, plus `progress.json` (phase, step, total, metrics incl. loss, s/step, WALL s/step,
  first step time, save interval, resumed_from, error). A resumed run whose first step is not `resumed_from + 1` FAILS loudly.
- LIVE words (2026-11-20): `install_hooks()` wraps Lightricks' own methods → progress.json `stage` (load · train · finish ·
  done), `now` ("Loading LTX", "Making previews 2 of 3 (step 0)", "Saving version (step 250)"), `stages` {started, ended},
  `previews_at`. `run_train.py --preprocess <their preprocess.py> <config> <progress>` runs THEIR script (runpy) with their
  `preprocessing_progress` counted → "Preparing clips 30 of 68" (`PREP_WORDS` = their descriptions). No new kit file:
  setup-trainer.sh copies only make_config.py + run_train.py.
- RESUME (2026-11-19): choice `resume` (set by the gate only, "resume/step_NNNNN") → `checkpoints.load_checkpoint`;
  `save_training_state: "minimal"` always (Lightricks' default, written out) so every save is resumable.
- `test_make_config.py` — THE SETTINGS LOCK (~140 checks): refusals; every preset accepted by Lightricks' OWN checker in
  BOTH modes (preprocess: latents folder absent · train: present); triggers, output dir, W&B off, keep every version;
  the trainer hooks run_train.py relies on still exist, and its live words are proven on THEIR classes (stand-ins for the heavy
  work). CI installs LTX-2 at the pin read from setup-trainer.sh.

## How it connects
Studio page → app → `POST /gate/train {choices, clips}` → train_api: download clips (signed URLs; `test` clips → `tests/`,
not in dataset.json — the held-out previews) → `dataset.json` →
`make_config.py` → `preprocess.py` (Lightricks) → `run_train.py` → `out/samples/step_*_*.mp4` (previews) +
`out/checkpoints/step_*/weights.safetensors` (versions) → `POST /gate/train/<id>/publish` → Supabase.

## Traps
- The trainer validates `preprocessed_data_root` differently per mode: may be missing for `preprocess`, MUST exist for
  `train` (found by the settings lock, 2026-11-12). Load configs with the mode the step really runs in.
- Preview prompts must contain the trigger word (make_config prepends it) — Lightricks: "include it in inference prompts".
- Pin: LTX-2 `4f521619` (setup-trainer.sh). Moving it = re-run the settings lock first.
- Resume fingerprint = optimizer, scheduler, training mode, LoRA rank (flexible/strategy.py); a mismatch → THEIR trainer
  restarts at step 0 with a warning only. The lock proves it (`CheckpointManager.resolve`) — run_train.py's first-step check catches it.
- Not proven on a GPU yet: the smoke training run (needs a pod, profile `both`), and no music (A2V) run yet.
- A music preview's `audio` = `tests/<clip>.wav` (the app's `previewsFor`): `run_train.py preview_sound` takes it out of the
  test clip `tests/<clip>` with ffmpeg before their preprocess (Lightricks reads it with `torchaudio.load`; a .wav is their
  example). Missing → the run fails loudly. Preprocessing skips clips shorter than the shortest bucket.
- Lightricks' encoders import `preprocessing_progress` BY NAME — patching `common` alone counts nothing; patch each module's copy.
- Preview files are `step_<6 digits>_<sample index + 1>` — the index is THEIR id for the preview prompt (the app's filmstrip rows).
- Run the lock locally: venv + `pip install torch --index-url …/cpu` + `-e LTX-2/packages/ltx-core -e …/ltx-trainer`.
- Trap (run 1, 2026-11-21): Lightricks keeps validation SAMPLES under `training_strategy.validation`; top-level `validation`
  is only the interval. `preview_sound` read the top level → no .wav → their preprocess failed on the missing sound. Tests
  must feed the layout make_config really writes.
