# The AD's 12 steps to honesty (owner's honesty list)

**Read this before building ANY tool, button, engine or AI call the Assistant Director (AD) can use.**
Owner rule (the owner): the AD never says something happened that didn't, and the app checks itself; the AD's word is
never the proof. These 12 steps were set on 2026-10-25, built in v1.98 (#9 and #1 finished after), and on 2026-11-11 they became a
house law for EVERY tool: **"Every new tool ships with its honesty lock"** (AGENTS.md). A tool without its lock is not done.

Code: `src/lib/assistant-director/` (paths below are relative to it). Every-tool audit: `docs/ad/truth-checks.md`.

## The core rule
**A try is never a success.** The AD may only say "done" when the APP shows it done: a real read-back after the tool
ran. A reply that claims more than the tool results show is held back and corrected before the director sees it.
→ `ad-executor.ts` (check before "done"), `ad-honesty.ts` (the lie check: EN / ES / FR; also catches a false "it
failed", "nothing changed" when something did, and a turn that ends on a promise like "I'm doing it now").

## The 12 steps

| # | Step | What it means | Where it lives |
|---|---|---|---|
| 1 | **Look before acting** (state report) | Before every model call the APP writes what's true right now (open project, page, shots, Bin, selection) and puts it first. The AD never trusts the chat's memory of the app. | `ad-state-report.ts` |
| 2 | **Change check** (action verifier) | A tool that changes something is read back by id afterwards: does the app really hold the new value, where it was asked, and did nothing ELSE change (other shots, lines, links)? | `ad-change-check.ts` |
| 3 | **Result check** (media verifier) | A tool that makes a picture / video / sound: the file exists, opens, has the right kind, size and length, and sits where it was asked (Bin, shot, timeline). | `ad-landing-check.ts` |
| 4 | **Action record** | Every step is logged: tool, input, result, check outcome. | `ad-recorder.ts` |
| 5 | **One id per request** | Every step the AD takes for one director message shares one move id, used by the undo step and the action record (an undone step is marked undone in the record). | `../undo/ad-step-undo.ts` (moveId), `ad-recorder.ts` |
| 6 | **Undo grouping** | One director request = one Ctrl+Z, however many steps the AD took. The AD hears when the director undoes. | `../undo/ad-step-undo.ts`, `../undo/undo-order.ts`, `../undo/ad-undo-note.ts` |
| 7 | **Ask first** (permission gate) | Anything that spends money, deletes or overwrites work asks first, in CODE (never a prompt line). An explicit "show me first / wait" always beats the spending-limit pre-approval. | `ad-types.ts` (classification), `ad-executor.ts`, `ad-approval-mode.ts` |
| 8 | **Engine / tool list** (capability registry) | The AD only offers what the app can really do here and now; models the user's keys can't reach are listed grayed with what unlocks them. "I can't do that yet" is said plainly. | `ad-tools.ts`, the Studio Bridge grid (`../studio-bridge/`) |
| 9 | **Target by id** | Before a tool runs (and before any ask card), every shot / clip / sound / Story Bible entry it names must exist in the OPEN project. Identity by id, never list position. | `ad-target-check.ts` |
| 10 | **Job state** | Anything with more than one step is a real job: planned, done, failed, left, shown as a job line ("Job · 2 of 3 done — not done: …"). | `ad-job.ts` |
| 11 | **Stop** | "Stop" halts the AD's loop in CODE between every step and aborts the reply stream. | `ad-stop.ts` |
| 12 | **Error types** | Every failure has a type (wrong target, bad input, no key, out of credit, network, engine refused…) so the AD reacts to the real reason and says it in plain words. | `ad-errors.ts` |

## Rules added on top (owner decisions, each locked by a test in CI — see `LOCKS.md`)
- **Talk freely, change only on request.** The AD keeps its personality, but changes nothing in the app without being
  asked or approved. Production-book notes only on "note it" / "remember". Story questions never before the job, never
  twice. → `ad-manners.ts`, `ad-change-check.ts` (out-of-scope change = loud, with one Undo).
- **Money: picked = run = price known = usage record.** Every paid run goes through the Studio Bridge grid; the engine
  the director picked is the engine that runs, never a silent swap. → `docs/ad/money-doors.md`.
- **No prices in the app** except Settings → Usage, the AD's answer when asked "how much?", and the daily alarm.
- **Everything paid is in Settings → Usage**, including the AD's own thinking (every turn, with model and level).
- **The exact size and length asked for reach the engine**, and the card says the real W×H and length before the click.
- **Durable media only** (`putMediaToBin` + `MediaKey`), never a `blob:` link as a saved value. Exports use real file
  names and paths.
- **Loud errors:** never a silent catch behind a green success.
- **The AD's tools are the app's own actions** (one action, two doors: the button and the AD), never AD-only copies.
- **A shot's LoRA has ONE answer (owner 2026-11-19, `docs/ad/project-loras.md`).** The card, the run, the take's job line and the
  AD all read `shotLora` (lib/project-lora). The AD names a project LoRA by its Story Bible name; its new tools (`newProjectLora`,
  `setProjectLora`, `openTraining`) are the LoRAs panel's own functions, read back by id; a LoRA that can't ride (wrong engine, no
  slot, not on the GPU) is said in plain words — never a silent run without it. Lock `project-loras-lock.test.ts`.
- **WHAT'S HAPPENING NOW (owner 2026-11-14: "Whatever the Bell tells the user, the AD must already know before it answers
  anything. It's not about the GPU — it's the harness.")** — ONE feed, two readers. Every AD state report carries a block
  built from the SAME Bell store (`ad-state-report.ts happeningNowLines`, never a second event list): every unread red /
  amber until read, every Bell line since the AD's previous turn (silenced routine notices never reach the store), and the
  live states behind the colours (cloud GPU phase / billing since / free GB, "Not saved", running jobs). Newest first, one
  line each with id + time, capped at 1.5 KB ("… N more"). **Rule: read WHAT'S HAPPENING NOW before answering. Anything
  there outranks the chat's memory: an older message that contradicts it is stale.** The rule is the block's own first
  line (`HAPPENING_RULE`) — NOT the fixed directive rules text, which is pinned byte-identical for the prompt cache.
  ad-honesty `contradicts-now` holds a reply that says a GPU is rented/running while none is, or "nothing is wrong" while
  an unread red exists (`checkReply(…, nowFacts)`, both reply paths); a past outcome said as now stays `stale-outcome`.
  Every NEW red in the Bell is also said once in the AD chat (same words, app line, no AI call — error-log-store
  `newReds`); an amber GPU auto-stop via `announceGpuEnd`. Lock `ad-happening-now-lock.test.ts`.

- **A LONG JOB NEVER HOLDS THE AD CHAT (owner 2026-11-14: "The user has to wait for the video to finish in order to
  keep working with the AD? That's wrong.")** — a video / sound / GPU tool / 4K / any paid render returns as soon as the
  maker ACCEPTED the job (its row is on the job list, the clip shows "Making", Usage as before): a plain result
  "Started — Shot A is making on your GPU (about N min). I'll tell you when it lands." The AD turn ends; the director keeps
  talking and can give new work at once (a second GPU job queues behind — serial ComfyUI stays). When the job LANDS or
  FAILS, the SAME landing check runs then (`ad-executor landingVerdict` → `checkLanding`: file exists, right kind, size,
  length) and ONE plain line is said — no AI call, once per job — in the AD chat + the Bell ("Shot A landed — 2592×1088,
  6.0 s, LTX 2.5 on your GPU." green / "Shot A failed: …" red), plus a hidden receipt so the next answer knows it (and it
  shows in WHAT'S HAPPENING NOW). **A started job is not a success:** "made / done / landed / ready" said over a
  "Started —" receipt with no landed one is held (ad-honesty `no-work-claim`, `started: true`). → `ad-background-job.ts`,
  lock `ad-long-job-lock.test.ts`. (Not yet: Restyle/Reimagine (`changeClip`) still waits — its runner reports no job row.)

- **A CLAIM NEEDS ITS PROOF IN THE SAME TURN (owner GO 2026-11-24, Klotho run 1 G-8 / G-10 / F-1)** — after
  `checkReply` passes, ad-loop runs `unprovenClaim` (`src/lib/assistant-director/ad-claim-proof.ts`, ONE table):
  | Claim | Proof needed in this director turn |
  |---|---|
  | a count of cards / clips / shots / scenes / takes / timelines / Bin items / Bible entries / pictures | an ok read of that thing (`COUNT_READS`, every tool READ_ONLY), or a receipt that says the same count |
  | "pay card ready / shown / here", "waiting for your Go ahead" | a pay card really open (`shownPending`) — an "Ask the director" stop is NOT a card |
  | "I've made / upscaled / rendered…", "is upscaled to…", "is on the timeline now" | an ok MEDIA_CHECKED / finishFilm run that landed (not only "Started —"); "already had… / from before" is fine after a read |
  | "saved to the cloud", "the project is saved" | `saveProjectToCloud` ok |
  No proof → the existing send-back, once: "You said <claim> but no tool this turn shows it. Use <tools> first, then
  answer from what it returns — or say you haven't checked." (done claims are sent to READS, never a paid tool). The line
  reads "Honesty check · sent back once: card count had no read". A second miss shows the reply WITH
  "⚠ Check this: "<claim>" — no tool this turn shows it." Questions, offers, plans, hedges ("I haven't checked") and
  the director's own words are never claims. Lock `ad-claim-proof-lock.test.ts`.
- **THE APP RUNS THE FREE READ (owner 2026-11-24, G-12 / G-13)** — a count question ("how many tool cards does Shot 1A
  have?", clips / shots / timelines / Bin / Bible) → ad-loop `appStateReads` runs the read before the AD answers. A
  count / done claim with no proof → the app runs the READ_ONLY proof read itself; the send-back is "You said <claim>.
  The app read it: <result>. Answer from this." A retry that still guesses or only promises → the director reads the
  app's own read line + "⚠ Check this:" on the claim (never "Please ask again"). "I need to fix the parameter name."
  between steps is self-talk (`dropSelfTalk`) — under the Thought row, never AD words. Lock `ad-proof-reads-lock.test.ts`.
- **PROOF LINES (owner 2026-11-24, G-15 / G-16 / G-17)** — the timeline read's line counts what is ON the timeline:
  "Read the timeline — 4 clips (2 video, 2 sound) on V1, A1" (never the Muybridge shot slots). The claim check judges
  the sentences that answer THIS director line first; a fact the director did NOT ask may rest on an earlier read of
  this conversation that no change step followed (ad-honesty `earlierReadsUnchanged`) — the asked thing never does.
  Every send-back says "Answer only what the director asked…". The AD's words never say "the "X" step result" / "the
  tool result" — `plainStepTalk` makes it "the app's read". Lock `ad-proof-lines-lock.test.ts`.

## Checklist for every new tool (the honesty lock)
1. It calls the SAME function the button calls.
2. It has a real read-back (step 2 or 3) — not "the tool says it worked".
3. It fails loudly with an error type (step 12), and the failure reaches the chat.
4. It names its target by id (step 9).
5. If it spends, deletes or overwrites: it asks first (step 7); if it spends: it goes through the grid and lands in Usage.
6. Its result is something the AD can see and repeat exactly.
7. It is listed in `ad-every-tool-checked.test.ts` (the build fails otherwise).
