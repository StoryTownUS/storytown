# Training Studio — what we copy and learn from (developer notes)

> The ONE public credits list is `src/lib/credits.ts` (the /credits page). Anything added here must also be there.
> HOUSE RULE #1 (owner 2026-11-19): use what exists, copy it verbatim with URL + licence, never rewrite.

Owner 2026-11-19: credit every outside project the Training Studio follows. Code that follows one of them carries the
source URL in a comment next to it. Settings → Training ends with the same credit in one plain line.

## Lightricks LTX-2 / LTX Trainer — Apache-2.0

- Repo: https://github.com/Lightricks/LTX-2 (trainer: `packages/ltx-trainer`) · licence: Apache-2.0 (repo `LICENSE`).
- Pinned commit: `4f521619` (`gpu-pod/setup-trainer.sh`); the settings lock runs their own config checker at that pin.
- What we use, as they ship it:
  - **The trainer itself** — `scripts/preprocess.py` + `LtxvTrainer.train` (`gpu-pod/train/run_train.py`, like their `scripts/train.py`).
  - **Configs** — every preset is built ON their example configs (`t2v_lora.yaml`, `t2v_lora_low_vram.yaml`,
    `v2v_ic_lora.yaml`, `a2v_lora.yaml`, `i2v_lora.yaml` first-frame condition) — `gpu-pod/train/make_config.py`.
  - **Captioner instruction** — their `DEFAULT_VIDEO_CAPTION_INSTRUCTION` and caption parse, verbatim
    (`src/lib/training/training-captions.ts`, pinned to `src/__tests__/fixtures/lightricks-captioning.py`).
  - **Dataset rules** — buckets (multiples of 32, frames 8n+1, batch 1 with several buckets), trigger word via
    `lora_trigger` (`docs/dataset-preparation.md`) — `training-choices.ts` + `make_config.py`.
  - **Resume** — `checkpoints.load_checkpoint` on a saved `step_NNNNN/` dir, `save_training_state: "minimal"`, the
    `metadata.json` resume fingerprint, steps = the total target, temp dir then rename on save
    (`docs/training-guide.md` "Resume Training", `docs/configuration-reference.md` checkpoints):
    https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-trainer/docs/training-guide.md#resume-training
  - **Kinds of LoRA** — https://ltx.io/blog/when-to-train-a-lora · https://ltx.io/model/ltx-trainer (`lora-kinds.ts`).

## Ostris AI Toolkit — MIT

- Repo: https://github.com/ostris/ai-toolkit · licence: MIT.
- Ideas only, no code copied — for the studio's UI: resume a stopped run from its last save, a job queue, a dataset
  library (reuse clips), merging LoRAs, job notes, lengths in seconds instead of frames.
- Built so far from these ideas: resume ("Continue from step N", 2026-11-19). The rest are next jobs.
- Training METHODS from AI Toolkit (EMA, Differential Output Preservation) are NOT used — house rule: follow Lightricks
  unless Lightricks documents it.
