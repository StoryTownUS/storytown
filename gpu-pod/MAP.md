# `gpu-pod/` — rented cloud GPU kit (LTX; RunPod, first Prime Intellect)
Lab-branch copy (`lab/ltx`) of the 2026-10-18 kit. Takes a fresh pod to "ComfyUI + full LTX package, all app recipes ready".

## Files
- `gate/dfr_api.py` — the DFR door (`/gate/dfr`): Lightricks' Diffusion Fidelity Rendering (`python -m ltx_pipelines.dfr_pipeline`,
  same LTX-2 checkout as the trainer, the pod's own model files). Not a ComfyUI node, so it has its own door like training;
  never alongside training. Lock `gate/test_dfr_api.py`. Runner: `gpu-run dfr <run-id>` (measured result).
- `GPU-REPAIR.md` — symptom → fix for a pod that is "almost right" (wrong folder: `POST /gate/repair` or the web terminal). The AD reads the same steps (playbook `pod-fix`).
- `README.md` — toolkit overview, prices (Oct), connecting the app; start here.
- `DEPLOY.md` — the one how-to: restart checklist, every LTX tool in the app, draft → 4K finish, traps.
- `STATE.md` — live pod status: a LOCAL file (git-ignored — it holds the pod's public IP). Create it per pod.
- `DEPLOY-files.md` — generated file table (`connect.sh table`); never hand-edit.
- `test-plan.md` — Oct test order, file naming, cost log format.
- `connect.sh` — laptop entry point: `up`, `check`, `tunnel`, `setup`, `package`, `pull`, `shell`, `table`.
- `_pod-lib.sh` — finds the pod and its SSH address (Prime CLI).
- `setup-pod.sh` — on the pod: pinned ComfyUI, node packs, uv venv, torch constraints, DepthCrafter weights.
- `install-ltx-package.sh` + `ltx-package.tsv` — every official LTX file, size-checked, incl. the REAL INT8 build (the
  user's modelBuild=int8) and Union's preprocessors (VDA vits, DWPose torchscript, yolox_l.onnx); one stand-in: `lora_blank`.
  The Dev transformer (42.02 GB), the distilled LoRA 450 (8.90 GB, Dev stage 2) and the duration head (3.8 MB, Auto
  length) are listed; every LTX file a recipe names must be here (lock `maker-length-builds-lock.test.ts` (d)).
- `pod-lock.txt` — exact pip freeze of the working pod (installed `--no-deps`).
- `patches/ltxvideo-stg-attention-container.patch` — LTX PR #580's STG fix for the pinned ComfyUI-LTXVideo, applied by
  setup-pod.sh (loud failure). In both kit lists + `connect.sh setup`. Lock `src/__tests__/pod-stg-fix-lock.test.ts`.
- `pod-check.sh` / `recipe-check.py` — read-only ✅/❌ readiness, incl. every app recipe vs live `/object_info`.
- `gen-file-table.py` — builds DEPLOY-files.md.
- `check-hf-access.sh` — which gated HF pages still need "Agree and access".
- `stop.sh` — prints the terminate command, never runs it · `smoke/` — minimal recipe submit + T2V smoke test.
- `fetch-kit.sh` — the APP's pod entrypoint (2026-11-14): fetch `KIT_URL` (signed link to our storage), refuse unless
  sha256 = `KIT_SHA256`, then run boot.sh with `KIT_FILE`. Refusal = plain reason on :8888 (`failed:kit`). Pinned in
  `src/lib/cloud-gpu/gpu-kit.generated.ts` (`GPU_KIT_FETCH_SH`); bash-tested in `src/__tests__/gpu-kit-url-lock.test.ts`.
- `boot.sh` — the pod's start command (no SSH): unpack kit (`KIT_FILE` from fetch-kit.sh, or the lab runner's `STORYTOWN_KIT` parts) → gate → by `PROFILE` (render | train | both) setup/package/trainer
  → pod-check and/or train-check → status `ready`/`failed:*`;
  self-deletes after `MAX_HOURS`. Refuses to start without kit / HF token / strong gate token, or with < 64 GB system RAM
  (docs.ltx.io recommended; the smaller of MemTotal and the cgroup limit, printed every boot).
- `progress.sh` — sourced by boot.sh / setup-pod.sh / setup-trainer.sh: `_progress plan|step|now|phase` writes the status
  file (`steps` = this profile's ordered list, pending/running/done/failed + started/ended; `now` = the sub-step in plain
  words, e.g. "Installing add-on 7 of 9: ComfyUI-KJNodes"). No `BOOT_STATUS` (connect.sh) → no-op. A failed phase fails
  every running step. Steps proven by `test-boot-order.sh`.
- `pick-root.sh` (+ lock `test-pick-root.sh`, fake `df`) — install root by REAL free space: /workspace if ≥ 300 GB free,
  else /root (container disk), else refuse → boot `failed:disk` before any download; status carries `free_gb`.
- `test-boot-order.sh` — BOOT-ORDER LOCK: real boot.sh + stand-in installers; downloads must overlap the software
  install; a failed download fails the boot; too little disk → `failed:disk`, nothing downloaded (mutation-proven).
- `setup-trainer.sh` — pod: Lightricks' LTX-2 at a pin + `uv sync` + our training kit; GPU import check (profiles train/both).
- `train-check.sh` — pod: read-only trainer readiness rows + a real config check against Lightricks' checker.
- `train/` — Training Studio → ltx-trainer (config builder, launcher, settings lock); see `train/MAP.md`.
- `run/` — `gpu-run.ts`, the RunPod runner (rent → boot → check → stop, receipt) + its lock; see `run/MAP.md`.
- `gate/` — token gate (public 8888 → ComfyUI 8188) + its lock test; see `gate/MAP.md`. CI: `.github/workflows/lab-lock.yml`.

## How it connects
New (RunPod, HTTPS only — what the app/AD can also do): `run/gpu-run.ts up` → pod runs `boot.sh` → `gate/gate.py` on 8888.
Old (Prime, SSH, laptop only): `connect.sh up <pod>` → setup-pod.sh → install-ltx-package.sh → pod-check.sh → ssh tunnel :8188.

## Speed (2026-11-12)
boot.sh clones ComfyUI at setup-pod.sh's pin, then ALL model downloads run in the background (`PARALLEL`=8) while setup-pod.sh
(`SKIP_MODELS=yes`) / setup-trainer.sh install software. Was ~36 min; target ≈ the longer of the two — MEASURE it next
rental (boot.log: "downloads finished N s after they started"). Later: a pre-built image, optional no-2.3.

## Traps
- A new setup step = a `progress_step <id> running|done` pair at an existing boundary + its id/label in boot.sh's plan
  (labels are what the user reads). install-ltx-package.sh writes `$PKG.sizes` first; the gate reads it for "12.4 of 61 GB".
- HDR scene-emb files go in `models/embeddings/` (Lightricks' LTXV conditioning loader reads that folder), NOT `loras/`. Fixed 2026-11-12 after the app agent caught it; pods booted before that have them in loras.
- Renting/stopping a pod costs money: Alejandro's OK every time.
- No persistent disk by decision: terminating a pod deletes models and outputs. `connect.sh pull` first.
- Never pick the install folder by "it exists" (RunPod may add a 20 GB /workspace); the app sends NO `mounts`.
- Rent ≥350 GB disk; 250 GB overflows. The app's minimum is 300 GB (Settings → Cloud GPU → Disk space) and it reads back
  RunPod's `disk` after creating the pod.
- The kit must NOT ride in the RunPod request: v2 refuses a body over 102400 bytes (413, live 2026-11-14). The app sends
  a link + sha256 (fetch-kit.sh); only the lab runner still sends env parts.
- `recipe-check.py` checks recipes on `origin/main`, not this branch.
- Never link a file name to another file (the old int8 → bf16 links made the INT8 choice silently run BF16). A
  stale link left on a pod is replaced by fetch_one's size check. ComfyUI-LTXVideo pin 44c8a36b: STG crashes on ComfyUI
  >= 0.40 unless `patches/ltxvideo-stg-attention-container.patch` (LTX PR #580) is applied — setup-pod.sh applies it or
  dies; pod-check has an "STG fix" row. Fixed upstream 339ecc13: drop the patch when the pin moves past it. Bumping
  the pin means migrating `LTXVVAEForceFloat32` (deprecated) in the two HDR graphs first.
- The cloud planner chat cannot SSH (port blocked); pod work runs from a Claude session on the pod itself.
- Snapshots and test media from 2026-10-18 were left out of this copy (they live on the machine that ran it).
