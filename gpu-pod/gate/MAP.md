# `gpu-pod/gate/` — token gate in front of ComfyUI on a rented pod

## Files
- `gate.py` — aiohttp reverse proxy: public `GATE_PORT` (8888) → ComfyUI `127.0.0.1:8188`. Requires
  `Authorization: Bearer <token>` or `?access_token=<token>` (the shapes `src/lib/studio-bridge/comfy-auth.ts` sends).
  Strips both before forwarding. CORS only for `GATE_ALLOWED_ORIGINS`. Open: OPTIONS preflight, `GET /gate/health`.
  Token-only: `GET /gate/status` (boot phase + `deadline` + `minutes_left` + `live` = ComfyUI asked NOW: answering /
  running / pending — `detail` is the boot script's last line), `POST /gate/extend?hours=N` (0<N≤12),
  `POST /gate/ws-ticket` (a one-time, 30 s ticket). Boot proof (2026-11-20, `boot_progress`): `download` {done_gb,
  total_gb, files_done, files_total} from `GATE_DOWNLOAD_SIZES` vs bytes on disk, `last_output` + `quiet_s` (newest
  write to `GATE_BOOT_LOGS` or a download), `log_tail` (15 lines, `scrub`bed of tokens/keys/query strings). `GET /ws?ticket=` relays ComfyUI's websocket both ways (GPU activity
  2026-11-15); a foreign Origin → 403; ticket/token never forwarded.
  **Owns the pod's lifetime**: deletes the pod at `MAX_HOURS` after start (runpodctl, else REST v2), extendable,
  never past `GATE_HARD_CAP_HOURS` (24). `boot.sh`'s sleep is only the backstop at the hard cap.
- `train_api.py` — the TRAINING door (token-checked by gate.py): `POST /gate/train` (a clip with `test: true` = held out →
  `tests/<name>` for the previews, never in dataset.json; at least one non-test clip; optional `resume` {step, files} → downloaded
  to `resume/step_NNNNN/`, metadata step checked), `GET /gate/train/<id>` (+ `resumable`, `wall_s_per_step`) (+ `/file`,
  `/stop`, `/publish`, `/install`, `/resume-upload` = PUT a step's weights + state.pt + metadata.json to 3 signed URLs), `POST /gate/loras`. Frees ComfyUI VRAM (`/free`) before training. One job at a time; plain file names only; https only; size caps; serves only
  `out/samples/step_*_*.mp4|png|wav`. Unknown `/gate/*` → 404 (never proxied).
  LIVE (2026-11-20): the status adds `steps` (`STAGES` rows, same {id,label,state,started,ended} as the setup list), `now`
  (the gate's words while downloading — "Downloading your clips 12 of 68" — then run_train.py's), `previews_at`,
  `last_output` / `quiet_s` (newest progress/log write), `log_tail` (15 lines, `scrub`bed). Preprocess runs through
  `run_train.py --preprocess` (Lightricks' script, their progress hook).
- `test_train_api.py` — THE TRAINING DOOR LOCK (36 checks, fake trainer with Lightricks' file layout; mutation-proven).
- `test_gate.py` — THE GATE LOCK (53 checks incl. boot progress + log scrub, /ws relay + one-time ticket + live status; incl. lifetime/extend with a fake clock against a fake ComfyUI). Run by `.github/workflows/lab-lock.yml`.

## How it connects
Pod startup starts ComfyUI (pod-local) then `gate.py` with the ComfyUI venv python (aiohttp ships with ComfyUI).
RunPod exposes only 8888/http → `https://<pod-id>-8888.proxy.runpod.net`. The app's Settings → Cloud GPU gets that
URL + `STORYTOWN_GPU_TOKEN`.

## Traps
- `train_api.scrub` is a copy of the setup job's gate.py scrub with ONE fix: "Authorization: Bearer x" hid only the word
  Bearer (the token leaked). Keep both copies the same rule when they meet.
- Never expose 8188 directly; ComfyUI has no auth. Only the gate's port is public.
- The gate refuses to start with a token under 32 chars — that is intended, not a bug.
- `/ws` takes a ticket (single use) or the token — never put the token itself in the app's websocket URL.
- A gate change only reaches NEW pods: regenerate the kit (`npm run -s gen:gpu-kit`); a running pod keeps its old gate.
- Proven by mutation (2026-11-11): auth bypass → 13 checks fail; weak-token start → 2 fail.
