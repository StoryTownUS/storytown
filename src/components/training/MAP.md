# `src/components/training` — the Training Studio page (/training, Pro)

- `TrainingStudio.tsx` — the page: Pro gate (Free → plain upsell), target from `?entity=<id>&kind=` (by id; a missing entry is
  said plainly; a project LoRA entry trains what its entry's saved kind says — `trainTargetOf`, never re-asked; person checks = Subject + a real person), stages Setup · Training · Result. No target → `NO_TARGET_LINE`
  names both doors (a LoRA's Train · "Train this actor") + "Open Settings → Training". Not in the Visualize menu (owner 2026-11-19).
- `SetupStage.tsx` — THREE columns (`.trs-3col`, each scrolls; page = `.trs--fill`, no page scroll): LEFT drop zone (many
  files AND whole folders; folder name = scene) + upload queue with real progress; MIDDLE clips + captions by scene, filters,
  select-all per scene, find & replace, direction per scene, Review mode (keys); RIGHT Settings ("What to train" = ONE line,
  the kind already picked = the header's `kindWords` prop + Change = `openTrainKindMenu`), "Ready to train?" + likeness
  consent + Train. "Caption all (AI) — Lightricks' captioner (Gemini 3.5 Flash)" (3 first in a box,
  then the rest on yes; progress "Captioning N of M" + Stop). Add direction asks with `askText`.
- `AdvancedSettings.tsx` — every value is a button; click it and its choices open in place (resolution landscape / portrait /
  square / 4:3, frames with seconds, "Clip lengths": one · Auto (fit my clips) · toggle up to 3, "recommended" marked,
  Reset to recommended = the preset's own size, `defaultBucket`). Auto never goes below the preset's default length.
- `TrainingStage.tsx` — polls the GPU every 15 s (loud when it can't), the pod's step rows + now line (`trainStepLines`; old pod →
  the phase chips), "Last activity", the stuck alert (Details = log tail + Stop), previews as a FILMSTRIP per test (`previewRows`:
  the original first — stored clip via `clipPreviewUrl`, else the prompt — then step 0 → …, "making…", newest scrolled in), loss chart, measured time left, saved versions
  and whether each is in storage, previews (gate `?access_token`), Add 2 hours, Stop · keep versions, "Continue from step N"
  (`canContinue`, a paused / failed / stopped run), the resume-copy error. `withHours(run)` = Train / Continue with the hours
  check: a run that won't fit asks "Add N hours and start" (store `extend` = the GPU clock's `extendCloudGpu`) — SetupStage uses it.
- `TrainingGpu.tsx` — "Ready to train?"'s GPU line: "Training GPU: not rented — [Rent a training GPU]" → the SAME
  `RentForm` Settings uses (role training, PROFILE=train); rented → the SAME `RentalCard` (setup display, Add 2 h, Stop).
- `ResultStage.tsx` — pick a version, put it on the SHOTS GPU from storage (no shots GPU → "Rent a shots GPU to use it"), name it, Use this one (re-read from storage). Clicking a step slides every preview row sideways to that step and outlines it (`PreviewPanels focus`, `.trs-card--pick`); rows never move by themselves.
- `Help.tsx` — the "?" (shared `ui/tooltip`, opens to the SIDE, collision padding) with `training-choices HELP` words.

Styles: `.trs*` in `src/styles/st-design.css` (dark default, `[data-theme="light"]` set). State/actions: `stores/training-store.ts`.

- `TrainingStudio` waits (`PageWaiting`) until `planKnown` AND the project store `isHydrated` (and the target effect ran) — never "part of the Pro plan" or "not in the open project" before the reads answered; it renders `<PageReadySignal pageKey="/training">` itself (CONTENT_READY_PAGES). `SetupStage` clip waits = `LoadingLine`.

## Traps
- "Ready" for /training = its content: every return path renders the ready signal, or the switch horse waits for the 15 s cap.
- Never list the presets (`PRESET_CHOICES`) in Settings again — the kind is picked once in "What do you want to train?".
- A music clip still waiting to upload has `hasSound` undefined (read when its turn comes) — `clipFlag` must not flag it.
- Card flags = `clipFlag` (lib/training/training-readiness) only — never a flag rule in the component. Actor-only bits
  (consent box, "The actor speaks" box, actor hint/placeholder) hide on every other kind.
- Buttons call store actions only — the AD's tools call the same ones. Never put logic in a component the AD can't reach.
- Previews/clip thumbnails use object URLs for display only; nothing `blob:` is ever saved (the copy is in storage).
- "Caption all (AI)" = `st.captionAll()` (lib/training/training-captions.ts, Lightricks' captioner via the Bridge). Off only when every clip has words.
- The caption box placeholder has NO trigger word — the trainer adds it (it must appear exactly once).
  Drafts are captionBy ai + never reviewed; a clip's failure shows on its card (`captionError`), the rest go on.
- Never window.prompt / confirm / alert here: `askText` / `askConfirm` (ui/confirm-host). Guard: training-captions.test.ts.
- Plan read failed (`tierError`) → the page shows only `PLAN_READ_ERROR_LINE` (lib/plans); the detail goes to console.error (2026-11-29). "Go to the Story Bible" = `<Link>` + `beginPageSwitch`.
