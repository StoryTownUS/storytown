# `gpu-pod/run/` — the one script that rents, boots, uses and stops a GPU pod (RunPod, HTTPS only)

## Files
- `gpu-run.ts` — CLI (`node gpu-pod/run/gpu-run.ts …`): `prices`, `up`, `status`, `check`, `render`, `extend`, `stop`, `run`.
  Key functions: `up` (preflight → rent → `waitReady`: stops a setup only after 30 min with no new pod output (gate `quiet_s`)
  or at the 180 min cap — the app's `setupStopRule`; the timeout message carries the pod's now/steps/log_tail), `check` (app LTX recipes vs live pod through the gate),
  `stop` (terminate + verify gone + receipt), `buildKit` (boot kit + LTX recipes → base64 tar.gz for the pod env),
  `receipt` (markdown built only from recorded steps), `trainSmoke` (pod renders its own clips → 50-step LoRA through
  the training door → preview checked → newest version installed → render WITH it), `extend`.
- `render` (in gpu-run.ts) — one shot through the APP's own `submitWorkflowGraph` + `pollForCompletion`
  (`src/lib/ai/comfyui-run.ts`), then the RESULT CHECK (ffprobe: asked W×H, length ±0.5 s, audio). Receipt = measured.
- `app-alias.mjs` — Node resolve hook (`@/` → `src/`, extension-less → `.ts`) so plain Node loads the app module.
- `test-gpu-run.ts` — THE RUNNER LOCK: fake RunPod + fake gate/ComfyUI serving real ffmpeg clips + a real CLI child
  for Ctrl+C, 67 checks (fake = RunPod REST API v2; incl. the training smoke flow). Preflight refuses to rent when the RunPod HF secret is missing.
  Run by `.github/workflows/lab-lock.yml`.

## Honesty (docs/ad/HONESTY.md on main — the 12 steps, applied here)
Look first (prices/key) · change check (rent read back; stop = pod GONE, not "asked") · action record (steps + receipt) ·
one id (run id) · ask first (no rent without `--max-price` + `--max-hours`) · target by id · job state (boot phases) ·
**Stop**: SIGINT/SIGTERM while a pod exists → terminate + verify, exit 130 · **Error types**: `Fail.kind`
(no-key, bad-input, over-cap, provider, boot-failed, timeout, gate-auth, check-failed, not-gone, stopped) ·
money rule: default = ONE named GPU; a `--gpus` list is the caller's explicit fallback and the receipt names what ran.
Result check: done (render, ffprobe). Not yet: Usage ledger + grayed "add a RunPod key" (app side).

## How it connects
`up` POSTs a pod with `dockerStartCmd` = unpack kit → `gpu-pod/boot.sh`; env carries the kit, a fresh 64-hex gate
token, `HF_TOKEN={{ RUNPOD_SECRET_hf_token }}`, origins, `MAX_HOURS`. Only `8888/http` is exposed →
`https://<pod>-8888.proxy.runpod.net` → `gate/gate.py` → ComfyUI 127.0.0.1:8188. State + token in
`$STATE_DIR` (default `~/.storytown-gpu-runs`, 0600), never in the repo.

## Profiles
`up --profile render|train|both` → env `PROFILE` on the pod (default render). The kit ships the trainer files either way.

## Decisions
- 2026-11-11 (the owner): **no network volume for now** — every session re-installs (~36 min, ≈$1.10 at $1.79/h);
  cheaper than ~$21/month at low use. Revisit when sessions get frequent or when training needs datasets kept in the cloud.

## Traps
- Refuses without `--max-price` and `--max-hours` (≤12). Any failure after renting terminates the pod.
- Never call python/children synchronously (`execFileSync`) while polling — it froze the runner (found by the lock).
- The cloud chat must allow each pod's exact `<pod>-8888.proxy.runpod.net` host before it can reach the gate.
- Behind an HTTPS proxy (the cloud chat), run with `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=<proxy CA>`:
  Node's fetch ignores HTTPS_PROXY otherwise ("fetch failed" before any spend, 2026-11-11).
- RunPod REST **v1 + GraphQL are deprecated (v1 retires 2026-11-15)**; new scoped keys 403 on v1 POST /pods. The runner
  uses **v2** (`https://api.runpod.io/v2`): key needs Pods R/W, Catalog R, Secrets R, Billing R. v2 takes ONE GPU type
  per pod; boot failures include the pod's own log (`/v2/pods/{id}/logs`).
- Proven by mutation (2026-11-11): no-stop-on-failure, ignored cap, literal HF token, false "stopped", no Ctrl+C guard, disabled result check —
  each fails the lock.
- Node runs this file by type stripping: no TS parameter properties / enums / namespaces (they crash at load).
- **First live pod (2026-11-11, run-mwcoaw4l, A100 SXM US-MD-1, $1.79/h, 37 min, ≈$1.09):** PROVEN — v2 rent with a
  scoped key, self-boot with no SSH, gate over HTTPS, RunPod `{{ RUNPOD_SECRET_hf_token }}` substitution (gated files
  downloaded), full install in ~36 min (55/55 files, 233 GB models, 87 GB free of 350), **10/10 app LTX recipes ready**,
  terminate verified. FAILED on pod-check's package row: 2 EXTRA packages (`lazy-importer`, `tzdata`) were treated as
  fatal and the runner terminated a ready pod → row fixed (extras = ✅ + note; missing/changed = ❌), locked by
  `gpu-pod/test-pod-check-pkgs.sh`; `--keep-failed` now real (boot failures only, on request).
- RunPod's proxy (Cloudflare) answers **403 to Python's default User-Agent** (`Python-urllib`); every Python client
  must send its own UA (recipe-check.py does). curl / Node / browsers are fine.
- Second live pod (2026-11-11, run-mwcq1zl0): READY in ~37 min, every pod-check row ✅, `check` through the gate 10/10.
- Live renders + ffprobe result check: PROVEN (2026-11-12, 6 clips 512×512 3.04 s aac; 95 s cold, 28 s warm).
- Training smoke (2026-11-12, run-mwctr1p9, pod nufozabpvhut3j): PROVEN end to end — clips → preprocess → 50/50
  steps in 12.9 min wall (loss 0.887) → preview step 50 checked 512×512 → install 428 MB LoRA → render WITH it ✅.
  Trap: the trainer's reported s/step (74.9) ≠ wall/steps (≈15.5 s incl. startup); most likely the last step's time
  incl. preview sampling (not yet verified). Estimate cost from wall time, never from that number.
- **Self-delete after MAX_HOURS FAILED live** (2026-11-12): pod g6d4s33xv9i3h9 (old kit, deadline ≈02:13 UTC) was still
  RUNNING at 02:44. Cause not yet known (the in-pod key RunPod injects may lack delete rights). Until fixed and proven, a
  person/`gpu-run stop` must end every pod; never rely on the timer.
- Lifetime is extendable only on pods booted from the kit AFTER 2026-11-12 00:10 UTC (gate-owned deadline).
  Older pods (e.g. g6d4s33xv9i3h9) keep their fixed boot.sh timer.
- The key cannot `exec` in pods ("This API key cannot run commands on pods") — don't plan on /pods/{id}/exec.
- `/pods/{id}/logs` is an event stream: on the live failure the 8 s read timed out with no lines (the gate's
  `/gate/status` detail carried the real reason). Treat container logs as best-effort.
- **DFR (2026-11-12): built, NOT yet run live.** Next pod (`--profile both`): `node gpu-pod/run/gpu-run.ts dfr <run-id>`
  (default 1024×576, 121 frames, temporal 0) → then `--width 3840 --height 2176 --spatial 2` and `--temporal 1`. Record the
  measured GPU seconds per setting here; that is what the app's DFR card will quote. Docs say 4K + temporal rounds grow fast.
