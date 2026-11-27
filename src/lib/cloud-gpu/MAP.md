# src/lib/cloud-gpu — rented cloud GPU (RunPod first; provider-neutral)

Pod side: `gpu-pod/` (boot kit, gate, trainer, DFR). Work order `lab/WORK_ORDER_cloud_gpu_in_app.md` (branch lab/ltx):
Stages 1–4 (key · rent/status/stop · Usage + Pro · AD tools) built 2026-11-13; live rentals from 2026-11-14.

## Files
- `providers.ts` — the provider list `CLOUD_GPU_PROVIDERS`, `DEFAULT_HF_SECRET_NAME`, `checkCloudGpuKey` (the key row's "Check").
- `runpod-key-check.ts` — server-only key check (`GET /v2/account/secrets`, spends nothing). Exports `RUNPOD_REST`.
- `kit-store.ts` — SERVER ONLY: `kitForPod` = the kit in our private 'gpu-kit' bucket as `kit-<sha256>.tar.gz` (uploaded on
  Personal mode (`isPersonalMode`): `rentPod` refuses FIRST with `PERSONAL_GPU_LINE` ('kit-missing', $0, no RunPod call) —
  the kit lives in our bucket; a personal-mode kit source (e.g. a public release asset, same sha256) is a later job.
  first rent, our service key) → 24 h signed link + sha256. No bucket/key → RentFail `kit-missing` ("isn't uploaded yet", $0).
- `runpod.ts` — SERVER ONLY: `gpuCatalog` (RunPod's live market: secure GPUs, memory, rate now, `fit` = proven / untested /
  too-small < 80 GB / not-supported (not NVIDIA)), `rentPod` (refusals first → ONE named GPU → pod at another price/GPU terminated at once),
  `podState`, `terminatePod` (DELETE then read back gone), `podEnv` (KIT_URL + KIT_SHA256, never kit bytes), `podBody`
  (the POST /pods body; > `MAX_POD_BODY_BYTES` 90 KB = app-bug before sending), `ENTRYPOINT` (= gpu-pod/fetch-kit.sh).
  After create: GET the pod, `disk` < asked → terminate at once + plain line. 413 → `app-bug` (`TOO_LARGE_LINE`), other
  4xx → `refused` (RunPod's own reason), 5xx/unreachable → `provider` (the only kinds the AD may retry, once).
- `gpu-kit.generated.ts` — GENERATED (`npm run gen:gpu-kit` = `scripts/build-gpu-kit.mjs`): the pod kit, tar.gz base64,
  deterministic, + `GPU_KIT_SHA256` and `GPU_KIT_FETCH_SH`. Never edit by hand; a lock fails if stale.
- `providers.ts` also holds the disk setting: `DEFAULT_POD_DISK_GB` 350 / `MIN_POD_DISK_GB` 300, `podDiskGb(cfg)`,
  `diskRefusal` (one setting `runpodDiskGb` → Settings field, the button's rent and the AD's rent + ask card).
- `cloud-gpu.ts` — THE browser actions, ONE set for Settings, the clock and the AD: `rentCloudGpu`, `cloudGpuStatus`,
  `gpuShareLine(ms, rental)` (GPU TEST H3): a GPU run's share of the rental in words; registered into `usageStore
  setGpuShareWords` so EVERY browser `comfyui` Usage row (ok or failed) says it. The money stays on the rental's ONE row.
  `stopCloudGpu`, `extendCloudGpu`, `podExists`; `useCloudGpuStore` (persisted `st-cloud-gpu`); `canRentGpu` (Pro);
  `idleDecision` (20 warn / 40 stop, from the pod's own `busy`); `cloudGpuLines` (the AD's words); `rentCardLine` (Settings);
  `pickGpu` (THE GPU pick on the live market — the AD's rent AND its ask-card price run it); `rentPriceCard` (the AD's
  rent / extend ask card: live rate × hours + "setup about N min (≈ $X of it)", N = `setupMinutes(gpu)`);
  SETUP TIME (B1, 2026-11-15): the usual rent → ready of THIS GPU type from real boots (job-status/gpu-runs recipe 'boot':
  own ≥2, else the A100 benchmark 16 min) — `setupWords` / `setupCardWords` / `settingUpLine` ("Setting up · typical ~16 min
  · 9 min in"); ready → `recordGpuRun` boot + ONE green Bell `readyLine`. `SETUP_MINUTES` 40 = only when nothing was measured.
  The booting detail is plain step words (`SETUP_STEPS`), never the gate's step code; `billingLine` / `BILLING_STARTED` (billing since `rentedAt` — every rent/status/clock money text).
  `gpuEndLine`/`gpuEndKind`/`announceGpuEnd` (2026-11-14): ONE line for an end without the director's Stop (setup failed: step via
  `setupStepWords`; idle / time-limit; vanished) → Bell (raw `failLog` = Details; failure red, auto-stop amber) + AD chat app line (a red via the Bell's new-red subscriber, an amber via `sayInADChat` here) + `lastError`.

- SETUP STEPS (2026-11-20): `setupProgressPatch` (gate steps/now/download/quiet_s/log_tail → Rental; old pod → {}),
  `setupStepLines` (✓ 3 min · ● now / "12.4 of 61 GB" · ○), `lastActivityLine`, `setupStuckLine` (booting + quiet ≥
  `SETUP_QUIET_MIN` 10 → amber; RentGpuPanel shows the log under Details beside Stop; clock + AD lines say it too).
  Lock `src/__tests__/gpu-setup-steps.test.tsx`.
- SETUP STOP RULE (owner 2026-11-21): `setupStopRule` = quiet ≥ `SETUP_QUIET_STOP_MIN` 30 min ('quiet') or past `SETUP_CAP_MIN`
  180 min ('cap') → `phase 'failed'`, `failStep` = the rule (replaces the fixed 90 min `BOOT_TIMEOUT_MIN`). Every status read
  keeps steps/now/log_tail on the rental; `endSnapshotLine` ("it was at: … · last activity N min ago") + `endDetails` go in
  `gpuEndLine` / the Bell's Details; the clock passes the end line to `stopCloudGpu(role, endNote)` → the Usage row's text.
  Lock `src/__tests__/gpu-stop-honest.test.ts`.
- READY FOR VIDEO (gpu-fixes-3): gate 'trainer' + `live.comfy` 'answering' → `phase 'ready'` + `kitInstalling` (machine set,
  pill "Ready for video", `VIDEO_READY_WORDS`, never idle) until the gate says ready ('boot-all' recorded + Bell). Booting past
  2× usual → `setupLongLine` (menu amber + ONE amber Bell, `setupLongBelled`).

- GPU SPLIT (owner 2026-11-20): TWO rentals by role, at the same time — `GpuRole` 'shots' (store field `rental`, PROFILE
  render, Settings) and 'training' (field `training`, PROFILE train = trainer + 4 files, Training Studio `TrainingGpu`).
  `rentalOf(role)` / `rentalAt(url)` / `roleOf(r)`; every action takes the role (default shots → old callers unchanged).
  Only the shots GPU fills the Cloud GPU machine. Persist v1 `migrateGpuStore` (old render|both → shots). Training boots
  are timed as recipe 'boot-train' (`bootRecipe`). The run ended + all versions stored → training-store
  `stopTrainingGpuWhenStored` stops it. Clocks: `CloudGpuClock role=` one per GPU. Lock: `gpu-split.test.ts`.

## How it connects
Routes `src/app/api/cloud-gpu/{gpus,rent,status,stop}` (key from the key bag via `_shared.ts gpuKeyFromBag`) → `runpod.ts`.
The browser asks the pod's gate directly with the pod token (`/gate/status`: phase, lifetime, busy, `live` · `/gate/extend`).
Ready → `detail` = `liveWords(live)` ("ready · ComfyUI: 1 running, 2 waiting" / "not answering"), never the boot text.
On ready: `comfyMachines.cloud = {url, token}` + active → every existing GPU tool works unchanged. Stop/gone → one Usage
row (`task: cloud-gpu`, model = the GPU that ran, cost = rate × time) and the token cleared.
UI: `components/settings/RentGpuPanel.tsx` (Settings → Run your own server → Cloud GPU — the RunPod key's ONE home, at its
top; not in Access → Keys) · `components/CloudGpuClock.tsx`
(top bar; the watcher: app open + every 30 s; idle + failed-setup auto-stop). AD: `assistant-director/ad-cloud-gpu-tools.ts`
(area `cloudgpu`), read-backs `ad-read-backs-cloud-gpu.ts`, state report lines.

## Traps
- Never offer "both" again (owner 2026-11-20): server `rentPod` refuses it; a persisted old 'both' pod is the shots GPU and
  trains via `connectedPod` until it ends. A training GPU has NO ComfyUI — never put it in the Cloud GPU machine.
- "Put on my GPU" = `putVersionOnShotsGpu` (training-store): the version FROM STORAGE onto the SHOTS GPU via the gate's
  `/gate/loras` (signed link). Never the training pod's `/install` — it has no ComfyUI (only an old 'both' pod that ran the job).
- Disk per role (`providers.ts` `diskForProfile`): shots = the Settings "Disk space" (≥ 320); training = `TRAIN_POD_DISK_GB`
  (fixed, no input). Change it together with boot.sh's `NEED_GB` for train (the test pins both).
- A per-job GPU Usage row is $0 on purpose (the rental row bills the time) — never put the share in `estimatedCost` (billed twice).
- Signed in, Settings → Usage reads ONLY the server ledger (`usage-events loadFromSupabase`): browser-only rows (runGpuTool,
  the rental row from `finishRental`) don't show there. Server doors (Bridge poll, /api/generate-video) write their own rows.
- The key lives in the Cloud GPU panel only (owner 2026-11-13, lock `runpod-key-home-lock.test.tsx`). Errors say
  "Settings → Run your own server → Cloud GPU", never "Settings → Keys".
- Owner 2026-11-13: offer RunPod's CURRENT market, not only the A100. The Settings picker shows each GPU's live rate (an
  owner exception to no-prices, recorded in `no-prices-lock.test.ts` ALLOW). Since 2026-11-14 the AD's rent / extend ask
  card carries it too (`rentPriceCard`, the ONE pinned ask-card exception in that lock; lock `cloud-gpu-price-lock.test.ts`).
- Never a second GPU guess: the card's price and the rent both use `pickGpu`; the yes rents the priced RunPod id.
  Only the A100 SXM 80GB is proven; every other 80 GB+ NVIDIA card is offered as "not tested yet" until a live run.
- RunPod REST v1 + GraphQL are deprecated (v1 retires 2026-11-15) — use v2 only. Not a guest-pass provider (user's own account).
- RunPod bills from pod CREATION, setup included — never "not billed yet" (ad-honesty `false-not-billed`; lock `gpu-billing-truth-lock`).
- The lock allow-lists the files that may mention `runpodKey`/`RUNPOD_API_KEY`; a new one needs review + a list edit.
- RunPod v2 refuses a request body over 102400 bytes (413) — the kit never goes in the request; it is fetched by link and
  sha256-checked on the pod (lock `gpu-kit-url-lock.test.ts`). A 413 is OUR bug, never "the network".
- RunPod v2's container-disk field is `disk` (GB) — not v1's `containerDiskInGb`/`volumeInGb`
  (docs.runpod.io/api-reference-v2/pods/create-a-pod). A wrong name = RunPod's small default silently; the read-back catches it.
  We send NO `mounts` (a persistent /workspace volume is separate and deprecated); the pod's pick-root.sh installs by real
  free space and reports `free_gb` (gate status → `Rental.freeGb`, the clock: "setting up · 348 GB free").
- New kit content needs no manual upload: the first rent with a new sha uploads it (needs the 'gpu-kit' bucket, migration 027).
- The pod's self-delete at its lifetime FAILED live once (2026-11-12) — the clock's idle stop and the user's Stop are the
  real off switches until it is proven. A closed app can't stop anything: the pod's own lifetime is the last line.
- Settings holds its own copy of the config: the rent panel re-reads it when the phase changes (else a stale save could
  wipe the pod's address).
