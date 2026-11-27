# `src/lib/job-status/` — honest job progress (owner decision 2026-11-13)

ONE job list (`src/stores/job-status-store.ts`) for everything being made, every engine. Runners REPORT into it;
the cards (`GenerationProgress`, `SegmentCard`), the top bar (`src/components/JobsIndicator.tsx`) and the AD
(`ad-state-report.ts` + `ad-muybridge-tools.ts withProgress`) only READ it. Lock: LOCKS.md "Honest job progress"
→ `src/__tests__/job-progress-lock.test.ts`.

## Files
- `job-status.ts` — pure. `Job` type; `phaseLine(job, now)` = THE words (In line · 2nd / Making · 47% + Stage · step /
  Making · 1:12 + "usually about 2 min on X (your last N runs)" / "taking longer than usual" / Saving and checking /
  Didn't work + `billedWords`); `jobLine`, `jobsSummary` ("2 making · 1 waiting"), `shownJobs` (failed rows 10 min),
  `jobLinesForAD`; `estimateFromRuns` (median of own successful ledger runs, same model + `sizeKey`, <2 = null),
  `normalModel` (drops the GPU's "· N s measured" tail), `sizeKey` ("1280x720·5s").
- `segment-jobs.ts` — Muybridge shots → the list (job id `shot:<segment id>`; GPU tools `gpuId(clip)` = `gpu:<clip id>:<run>` — ONE PER RUN). One-line
  helpers the shot runner calls (`shotJobStart/Saving/Done/Fail/Report`, `dfrPhase`, `shotJobPending`,
  `shotJobPollTick`, `settleShotJob`, `gpuToolJob*`). `rehydrateShotJobs()` (mounted once by JobsIndicator): on every
  project load, pending shots (lost-clip resume) re-enter with their real start; `orphanedShots` (saved "making",
  nothing runs/resumes them) → segment failed + red job `CUT_OFF` ("The page was reloaded…").
- `comfy-watch.ts` — your GPU, READ-ONLY: `GET /queue` every 3 s → `comfyPlace` (submitted: its real place; not yet:
  behind the whole GPU queue + our own earlier GPU jobs) + each prompt's graph (`graphInfo`: node titles, node count,
  what went in = words + input picture/clip). ComfyUI websocket `/ws` (GPU ACTIVITY 2026-11-15): execution_start /
  _cached / executing / progress / executed → `step/of`, `stage`, `node` (graph title), `nodesDone/Total`, `lastEventAt`,
  `watch: 'live'`; a GPU with a token goes through the gate with a one-time `POST /gate/ws-ticket` (its ONE POST).
  Can't connect → `watch: 'polling'` (retried every 30 s). `stuckBell` = ONE amber Bell line (with `jobId`) per stuck spell.
  Server-submitted GPU jobs (shots via
  /api/generate-video) get a place too: `claimRunning` = the OLDEST unclaimed one takes the prompt the pod runs
  that no job owns (queue tick + socket); the rest wait behind it. `fetchComfyQueue` = the one GET /queue.
- `gpu-line.ts` — "On your GPU" (owner 2026-11-14): `readGpuLine()` = THE line, read by the GPU clock menu AND the AD's
  `cloudGpuStatus` (one list, two doors). Pure `buildGpuLine` (Now = the prompt the pod runs · Waiting = pod pending in
  queue order, then app-held jobs by ask time, places count the running one as 1st · Done = store `gpuDone`, newest
  first) + `gpuLineWords` / `nowWords` / `waitingWords` / `doneWords`. A failed row with a prompt id → the pod's
  `/history/<id>` → `comfyFailureReason` (ai/comfyui-run.ts). Slow = > `SLOW_FACTOR` (3) × the usual time. Lock:
  `gpu-line-lock.test.ts`.

- `gpu-runs.ts` — RUN-TIME MEMORY (items 11/16/17): ONE store of GPU runs (`st-gpu-runs` ≤100 + `gpu-benchmarks.ts`, the A100
  table smoke.ts appends to): `recordGpuRun`, `usualGpuTime` (own ≥2 'yours' › benchmark 'typical' › null), `setupWords`.
  Boot = 'boot' (rent → ready for VIDEO; the setup lines) + 'boot-all' (rent → all ready). `podSettingUp(url)` (reader set by
  cloud-gpu.ts): a pod still setting up → readGpuLine says `SETTING_UP_WORDS`, comfy-watch makes no reads.
- `gpu-overrun.ts` — past `OVERRUN_FACTOR` 1.8× usual: read-only pod check → `overrunVerdict` (4 fixed verdicts) → `job.overrun`
  + ONE Bell line per verdict change (jobId); re-check every 3 min; never cancels. Run from comfy-watch's tick.
  `setupOverrunLine` / `SETUP_OVERRUN_FACTOR` 2×: the same idea for a pod still setting up (cloud-gpu `setupLongLine`).
- `gpu-cancel.ts` — THE Cancel (owner GO 2026-11-15), one function for the clock menu, "N making", the Bell row and the
  AD's `cancelGpuJob`: `cancelPlan` (running → `/interrupt {prompt_id}`, pod-waiting → `/queue {delete}`, else why not),
  `cancelGpuJob` (POST, read the queue BACK, `markJobCancelled`, ONE Usage row via `usageStore.recordGpuCancel`), `askCancelGpuJob` (asks first), `tokenFor`.
- `job-status.ts` GPU half: `gpuProgressWords`, `gpuStuck` (live only; N = Settings `gpuStuckMin` via `setStuckMinutes`,
  default 5; loader node → "Loading the model…" ≤ 15 min), `POLLING_WORDS`; phaseLine "Seems stuck" / "Cancelled by you".

## Who reports
use-segment-runner (video / DFR / sound / Make it 4K / GPU tools / resume / Try saving again), MuybridgePanel (old
Muybridge cards, `card:<row id>`), use-vpb-generation (storyboard picture `sb:<row id>`), vpb-video-generation
(storyboard clip `sbv:<row id>`), BibleStudio + bible-picture.ts (`bible:<entry id>`), image-make.ts makePicture
(`pic:<rand>` — Image tool, AD picture, Make box picture), comfyui-client runWorkflow `opts.jobId` (place + steps).
fal place in line: fal-queue.ts `takeFalQueueState` → routing.ts `pollAsyncJob` → `/api/studio-bridge` mode:'poll'
answers `{done:false, state, place}` → `shotJobPollTick` (only where the browser already polls: the resume door).

## Traps
- FIX O1 (KC10-4): `waitRuns(runs)` is THE wait source — `estimateFromRuns` calls it first (cloud video rows count only with `waitKind: 'finished'` → `waitMs`; comfyui rows and pictures keep latency). Never filter the ledger for a wait anywhere else.
- A pod setting up is not an error: never ask its queue then (a timeout there read as "Could not ask your GPU…").
- GPU smoke 2026-11-15 (R2d): a GPU tool job keyed by CLIP (`gpu:<clip>`) + `startJob`'s "one job per target" dropped every earlier waiting tool on that clip. Ids are per run; `startJob` replaces only a red failure. Lock: gpu-smoke-fixes-lock.
- P2: ComfyUI sends executing / executed / execution_cached ONLY to the submitting client id (none = never): the browser submits with `WATCH_CLIENT_ID` (comfyui-run `setComfyClientId`); `progress_state` (broadcast) counts finished nodes for server-sent prompts.
- A waiting GPU job says "Waiting · Nth in line on your GPU" — never "making". "Usually ~N min" = own ledger runs only.
- A pod set up before 2026-11-15 has an older gate (no `/gate/ws-ticket` → 404) → polling words, never a %. No token in
  a websocket URL (a failed connect prints the URL in the console) — a one-time ticket only.
- The stuck check runs ONLY on live events: polling can't see progress (the 3× "longer than usual" rule covers it).
- Never show a % that isn't `step/of` from the engine. The estimate bar is elapsed ÷ usual, dimmed, NO number.
- Start the job in the SAME tick as the segment's `status: 'generating'` write, or a project switch flags it cut off.
- A run WITH a usual has no fixed-minutes "Seems stuck" (the overrun check owns it). Benchmark = "typical", never "your usual".
- Watching never POSTs to ComfyUI (serial ComfyUI law) — the guard scans for `/prompt` / `submitSerial`; Cancel's POSTs
  live in gpu-cancel.ts only. After a Cancel the runner's "interrupted" failure never overwrites "Cancelled by you" (failJob)
  nor adds a 2nd Usage row — the cancel row goes through `recordGpuCancel`, never a bare recordUsageEvent.
- No Stop button; Cancel only for GPU jobs on the pod's queue (fal / app-held / saving say why not). A done job leaves the
  list; a failed one stays red until the same target runs again. Lock: `gpu-activity-lock.test.ts`.
