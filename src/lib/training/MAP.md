# `src/lib/training` — Training Studio (Pro): train LTX LoRAs on the user's cloud GPU

Design: `lab/TRAINING-DESIGN.md` (branch `lab/ltx`). Pod side: `gpu-pod/`. Credits: `docs/training/REFERENCES.md`.
## Files
- `training-choices.ts` — the settings: `TrainChoices`, `checkChoices` (refuses exactly what the pod's
  `make_config.py check_choices` refuses), menu lists (`RESOLUTIONS` landscape/portrait/square/4:3, `FRAME_CHOICES`,
  `LEARNING_RATES`, `RANKS`…), `HELP` (the "?" texts, page + AD). `PRESET_CHOICES` = the pod presets (actor · performance ·
  look · music = Lightricks A2V). Clip sizes: `bucket` or `buckets` (1–3, batch 1), `bucketsOf` (none picked → `defaultBucket(preset)`:
  music 768×448 · 97, others 1280×704 · 121 = the pod's `default_bucket`); `clipFrames`, `lengthFor`, `autoLengths` ("Clip lengths: Auto").
- `training-gate.ts` — the pod's training door: `startTraining` (+ `resume` = continue), `trainingStatus`, `stopTraining`, `publishVersion`, `installLoraFromUrl` = the gate's `/gate/loras` (a stored version onto the shots GPU).
  `installVersion`, `extendPod`, `uploadResumeSet`, `podMinutesLeft` (gate clock); `checkTrainBody`; `TrainError` (`kind`, `addHours`); `RESUME_FILES`.
- `training-time.ts` — long trainings (owner 2026-11-19): `runEstimate` + `fitCheck` (the hours check, safe defaults documented),
  `pauseWarning` ("The GPU stops in 25 min — add 2 hours or…"), `trainingLine` = THE line (top bar `TrainingClock` + AD, one reader).
- `lora-kinds.ts` — "What do you want to train?" (first screen; menu = `components/bible/TrainKindMenu.tsx`, AD = `newProjectLora`):
  Lightricks' kinds `LORA_KINDS`, `KIND_FIELDS` (only what each asks), `presetFor` (→ existing presets), `kindOfPreset`, `COMING_NEXT`
  (Voice / Sound, Control), `triggerFrom`, `kindWords`. Next build: Voice / Sound + Control (pose/depth) GPU side.
- `training-readiness.ts` — "Ready to train?" lines (`readiness`, `isReady`, `notReadyReason`), `checksOf(choices, person)` (the run's
  person/voice checks), hold-out (`pickHoldOut(clips, checks, lengths)`, owner item 4, uploaded only; clips the user already marked `heldOut` win (max 4, Lightricks "reuse user examples"), else the first 3 usable; none = "No previews: no test
  clips set aside", non-blocking), `previewsFor(preset, tests)` (the held-out clips → `choices.previews`, Lightricks' sample shapes),
  `clipFlag` (THE card flag — card, Flagged filter, AD read), `trainingClips`, `tooShort`. Lines per length (too-short named, not
  counted); music: no-sound / not-checked clips block (`hasSound`, read on add by mediabunny in the store).
- `training-storage.ts` — the private `training` bucket (migration 025: own folder only; uploads need a paid plan,
  `has_paid_plan`): `uploadClip` (real progress), `clipDownloadUrls` (signed, 6 h, for the GPU), `versionUploadUrl`,
  `storedSize` (the READ-BACK: a version is saved only when storage shows it with a size), `resumeUploadUrls` / `removeStored`
  (the newest resume set `{uid}/{ds}/resume/step_N/…`; the older one is deleted after the new one reads back).
- `training-captions.ts` — "Caption all (AI)" = LIGHTRICKS' OWN captioner (ltx_trainer/captioning.py, cloud backend
  `gemini_flash`): `DEFAULT_VIDEO_CAPTION_INSTRUCTION` (theirs, verbatim — pinned to `src/__tests__/fixtures/lightricks-captioning.py`),
  `CAPTION_MODEL` gemini-3.5-flash (their MODEL_ID; owner-picked → brain, not a tier), `parseCaptionResponse` (their parse,
  key `combined_caption_english`), `captionWithPreview` (3 first shown in full → "Caption the other N the same way?" → rest),
  `captionClips` (one at a time, skips clips with words, Stop), `captionForTrainer` (trigger stripped), `postCaption` →
  `/api/training/caption` (signed link → Gemini inline video+sound via `bridgeText` → route(), Google key, 20 MB cap).
- `training-live.ts` — the page LIVE (2026-11-20): `trainStepLines` (✓/●/○ rows), `lastActivityLine`, `trainStuckLine` (10 min, pod clock: `quiet_s` + `seen_at`), `previewRows` (row per Lightricks sample index, step order, `making`; row N's original = the job's `tests[N-1]`, by id).
- `training-report.ts` — `trainingLines`: the studio for the AD (`readTrainingStudio`; flags via `clipFlag`; "Top bar: ● <trainingLine>"; resume offer).

## How it connects
Page buttons (`components/training/`) and AD tools (`assistant-director/ad-training-tools.ts`) call the SAME `stores/training-store.ts`
actions → the functions here (one action, two doors). Pod address + token = the user's GPU settings (BYOK); never `process.env`.

## Locks (vitest, rows in LOCKS.md → the required `typecheck` CI job)
`src/__tests__/training-choices.test.ts` (settings + request body = pod rules; every menu size passes; every setting
has help; ETA from wall time) · `src/__tests__/training-readiness.test.ts` (AI captions never count as reviewed,
consent for actors, the reason is always said, held-out clips never trained on) · `src/__tests__/ad-training-tools.test.ts`
(paid only, start/stop read back from the GPU, saved = storage read back with size) · `src/__tests__/training-captions.test.ts`
(Caption all: Lightricks' instruction/model/parse, preview, Stop, route() with Gemini, trigger once, AD door) · `train-safe-lock.test.ts`
(resume, hours check, one training line, credits) · `train-kind-menu.test.tsx`.

## Traps
- Personal mode: training-storage `userId()` throws `PERSONAL_TRAINING_LINE` (clips go to our Supabase bucket so the
  pod can fetch them); TrainingStudio shows the same line. Local/direct-to-GPU clips = a later job.
- The previews ARE the held-out clips (2026-11-20): `start()` builds `choices.previews` from `pickHoldOut` ids and sends those clips with
  `test: true` (pod: `tests/`, never dataset.json); `TrainJob.tests` = clip id per preview row. Continue re-sends them; `previews` is not
  a "setting" for the same-settings check. Before this, held-out clips made NO previews at all (interval None).
- A LoRA can be anything (owner 2026-11-19): people/consent only for Subject + "This is a real person", the voice line only with "Include their voice?" (`checksOf` — never `preset === 'actor'` alone); NO people detection — `people` = 1 only when a person approves a real person's clip. Locks: training-any-lora, train-kind-menu.
- A kept version of a project LoRA lives on its Bible entry (`BibleEntity.lora.versions`, cloud-saved) — `kept[entityId]` in the store is this browser only. Installing a kept version needs its `jobId` (the pod installs by run); a version kept before 2026-11-19 has none → the plain line says to open the studio.
- Paid plans only: page (`planFor().trainingStudio`), store (`requirePaid`), database (025, APPLIED 2026-11-12: private 5 GB, 4 policies).
- MXF is refused by the pod (`CLIP_EXT`); the page says to export MOV/MP4. Pod-side MXF + captioning + smart cut are next.
- Training files COUNT toward the Pro storage (owner 2026-11-12): migration 025 makes `media_bytes_used` sum media + training; the app pre-checks (`readMediaQuota`) before every upload link.
- The trainer's `s_per_step` is not the per-step time (live: 74.9 vs ≈15.5 s wall). ETA from wall time (`wall_s_per_step`, run_train.py).
- Lightricks silently restarts at step 0 on a resume-fingerprint mismatch — Continue refuses changed settings; run_train.py fails loudly.
- The resume set leaves the GPU only while the app is open (top bar / studio poll `refresh`). Closed app + dead pod = the last uploaded set.
- Pod lists change (`make_config.py`) → change `training-choices.ts` + its test; a new refusal case → `choice-cases.json` (both sides).
- A 5.0 s clip at 24 fps is 120 frames — one short of 121: Lightricks SKIPS it (own frames, first N kept). Fixtures use 6 s.
- Caption all needs the user's GOOGLE key (Gemini = the only engine taking video + sound). Clips > 20 MB refused per clip.
- Never write our own caption prompt or vocabulary: Lightricks' instruction is the standard (owner 2026-11-19).
- Captions NEVER hold the trigger: the pod's make_config.py sets `training_strategy.data.lora_trigger` and Lightricks'
  preprocessing prepends it (docs/dataset-preparation.md § LoRA Trigger Words). `start()` sends `captionForTrainer(...)`.
- Idle rule vs unsaved versions: `gpuHoldsUnsaved(podUrl)` (training-store) — CloudGpuClock never idle-stops a training GPU still holding a saved version that is not in storage (run 2, 2026-11-21 lost 8 versions that way). Result tab: **Save again** (`saveAgain()`) re-sends failed versions + read-back.
- Previews leave the GPU too: `_refresh` fetches each `samples/step_*_*.mp4` (`fetchPreview`) → `savePreview` (`{uid}/{ds}/previews/{jobId}/`, read back) → `job.previewsSaved`; the filmstrip plays the stored copy; an unsaved preview keeps the GPU like an unsaved version.
