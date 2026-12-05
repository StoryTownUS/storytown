# src/components/settings — the tabs/widgets inside the Settings window

Rendered by `../SettingsPanel.tsx` (the window shell + tab bodies). One line per file.
Job 48 redesign = owner-approved mockup `~/StoryTown/boards/settings-mockup-v1.html`: dark grays +
gold (palette in `src/styles/settings-window.css`, classes `stw-*`), a thin one-line overview per
tab, then sections (`Fold`) that expand. Pure rules: `@/lib/settings-ui.ts`.

## Files
- `Fold.tsx` — ONE collapsible section: name · optional on/off switch NEXT TO THE NAME · meta · right
  note. Closed unless `defaultOpen`. With a switch: off = folded away and can't open; on → opens.
- `KeyLines.tsx` — Access → Keys: one line per provider (name + plain capabilities | Working / Added /
  Didn't work / Not added | Change / Add + Get key ↗). Added first; the rest behind "Show all"
  (coming-soon providers only there). Paste = save (caller's `onSaveKey`) + check (`validateKey` →
  manifest `auth.validate`). Remembers the CHECK only (`recordKeyCheck`: ok + last 4), never the key.
  KEY-OR1 (t_2dabb7c8): the OpenRouter line ALSO gets a "Connect OpenRouter" plain-text button
  (`onConnectOpenRouter` prop, only rendered `group.organization === 'OpenRouter'`) — one-click OAuth
  PKCE via `@/lib/openrouter-connect`, callback at `src/app/connect/openrouter/page.tsx`. Same key bag,
  same check; see `src/lib/MAP.md` for the flow.
  Non-manifest lines (rented cloud GPU, `@/lib/cloud-gpu/providers`) pass an OrgGroup with `manifests: []`,
  `blurb` (plain words) and `check` (own key check). Optional `onChecked(field, key, ok)` after every check.
- `RentGpuPanel.tsx` — Server → Cloud GPU (owner 2026-11-13: the RunPod key's ONE home): TOP = RunPod KeyLines row
  GPU split (2026-11-20): lists BOTH GPUs (Shots GPU · Training GPU), each its own `RentalCard` + Stop; exports `RentForm` /
  `RentalCard` (role-keyed) — the Training Studio's `TrainingGpu` reuses them. No "For" (both) choice.
  (key bag field via `CLOUD_GPU_PROVIDERS[0].keyField`) + "RunPod Secret name" (`runpodHfSecret`, default `hf_token`);
  no Working key → no `listGpus`, picker + Rent in a disabled `<fieldset>`, one line "Add your RunPod key above to
  rent."; then the rent card / running GPU (Add 2 hours · Stop). Lock `runpod-key-home-lock.test.tsx`.
- `ServerSection.tsx` — Access → "Run your own server": ComfyUI, Local / Cloud GPU (→ `RentGpuPanel`), address + Test
  connection, public-host token, "What can my server run?" (`ComfyUILocalRecipes`).
- `LocalAdSection.tsx` — Access → "Assistant Director on this computer": explanation, "Your computer:"
  (navigator.deviceMemory + WebGL renderer), `LOCAL_AD_MODELS` with "best fit for you" + Pick (saves
  `localAiModel`), the existing guided setup (`LocalAiWizard`), Ollama address + Check.
  NO one-click installer here — that is a separate later job.
- `useSettingsWindowSize.ts` — the window's remembered size (CSS `resize: both` + ResizeObserver →
  `saveWindowSize`, clamped to the screen).
- `ProjectBudgetSection.tsx` — the ONE-LINE **Spending cap** at the very top of Usage ("This project ·
  spent $Y · blank = ask every time" + Reset spent). Writes via `useADBudgetStore.setCap` — the SAME
  setter the AD's `setProjectBudget` tool drives. Spend is READ from the ONE usage door
  (`loadUsageEvents`+`sumProjectSpend`); a failed read is LOUD (`bell(...)`, "couldn't read Usage").
- `BrainAlarm.tsx` — AD brain DAILY ALARM (owner 2026-11-11): `BrainAlarmField` (Usage, under the cap: "Daily alarm",
  default $5, writes `useADBudgetStore.setDailyAlarm`) + `BrainAlarmBanner` (Usage only: loud `role=alert` line with
  the amount, from `brainAlarm`, re-read every 60 s / focus / `st:ai-result` — `useBrainAlarm`; a failed read → `bell`).
  `BrainAlarmBell` (AD-FIX L1, owner 2026-11-17 — no bar in the AD panel): mounted by `AssistantDirectorOverlay`,
  `bellBrainAlarm` rings ONE Bell line per crossing (day + alarm, localStorage `st:brain-alarm-belled`) with NO amount
  (`BRAIN_ALARM_BELL_LINE`, NO-PRICES) and `opens: 'cost'` (the Bell button → Settings → Usage). Never blocks work.
- `CloudStorageMeter.tsx` — Usage (and Plan) → "Cloud storage" Fold (collapsed): "X of <plan quota> · N%
  full" — quota = `planFor(tier, proStorageGb).bytes` (`@/lib/plans`; Pro follows the user's 10/50/100 GB stop), never hardcoded; notes when Free has more cloud projects than `plan.cloudProjects`. On the
  line; open = bar + per-project "Free up" (server-side delete). Read/purge failures are shown. After a
  Free up it calls `invalidateMediaQuota()` + `drainUploadQueue()` so over-quota files waiting in the queue upload (Job 51).
- `PlanTab.tsx` record-guests: a guest (cached `getCachedGuestPassStatus`) sees `GUEST_RECORD_LINE` and NO research switch (owner 2026-12-02; migration 036 refuses off; lock owner-calls-1202).
- `PlanTab.tsx` GIVE PRO: a gifted user sees `proGiftLine` (not "Pro, given free"); research switch OFF while gifted =
  askConfirm danger `PRO_GIFT_STUDY_OFF_ASK` first, then `research.set(false)`, then `refreshTier()` (lock pro-gift-ui).
- `PlanTab.tsx` — Plan tab (layout owner 2026-11-06, mockup `~/StoryTown/boards/shots/plan-mockup.html`): pitch
  (PLAN_MOTTO + NO_FEES_LINE), then the Pro block: ONE top row `plan-pro-row` = Monthly/Yearly toggle · price
  ($ struck, $/month · Save N%) · the one button (so it's visible in the smallest window), then `.stw-pro-under`
  (Save up to N% yearly | renewal note), THEN `ProStorageSlider`, price detail, all-prices row. The button
  from `planActionFor` (Free "Choose 10 GB" → checkout; Pro "Change to 100 GB · $/yr" → portal
  confirm page; same stop+interval → disabled "Your current plan"; interval unknown → "Checking your plan…").
  "Pro, given free" (`isProGivenFree`: Pro, Stripe says no subscription) → plain line + buttons go to CHECKOUT.
  Pro: visible "Switch to Free" button (stw-btn, never a hidden link) → portal cancel page; "Card & invoices"
  → full portal. Live sub (interval/end) from GET /api/billing/change. Then research switch, Cloud storage LAST.
  `useBillingReturn(refreshTier, {tier, gb, endsAt})` shows ONE plain line after Stripe ("You’re on Pro 100 GB.").
- `ProStorageSlider.tsx` (Job 53) — controlled 3-stop range (index 0..2 → `PRO_STORAGE_STOPS`), plain-number
  tick buttons, "· Your plan" on the user's stop, "Best value" on `bestValueGb()`. "Save N%" / "Best value" are
  plain orange words INSIDE each tick button (click = pick that size, hover underline). Styles `.stw-stops*`,
  `.stw-pro-*`, `.stw-save`, `.stw-best` in `src/styles/settings-window.css` (2026-11-06 overrides at the end of the Plan block).
  Tests: `__tests__/plan-tab-render.test.ts`, `__tests__/settings-save-plan-labels.test.tsx`, `__tests__/billing-plan-change.test.ts`, `__tests__/research-consent.test.ts`.
- Settings footer (in `../SettingsPanel.tsx`): Save + Cancel on every tab; Save (`data-testid="settings-save"`) is grey
  like Cancel until `settingsChanged(opened, now)` (profile + logo + providerConfig vs. the snapshot taken on open) is
  true, then orange (`.g`); undo → grey. Test `__tests__/settings-save-button.test.tsx` (mounts the real panel).
- `ADSettingsTab.tsx` — AD tab, same pattern: overview line, then Folds: Name & personality, Show
  H-RT-16 (2026-11-13): the "Automatic continuity checks" switch (ad-settings-store `autoContinuity`, default OFF) — paid, on your own key and the picked brain, listed in Usage, no price. Lock: `__tests__/ad-no-unasked-paid-calls.test.ts`.
  thinking (switch), Focus (switch), Listening, Speaking. No budget here (it lives in Usage).
  t_6e479fe5: picking a preset calls `applyADPersonaPreset` (also sets the shot list's directing style).
  AD-M2b: last Fold "Memory" = `ADMemorySection.tsx` — the AD's notebooks; every action is an `ad-notebooks.ts`
  function (`MEMORY_PANEL_ACTIONS`), never a Supabase call here. Test `__tests__/ad-memory-panel.test.ts`.
- `OrgCard.tsx` — `groupManifestsByOrg` (+ the old per-org card, no longer rendered by Settings).
- `ProviderCard.tsx`, `CapabilityCoverage.tsx` — old Access widgets, no longer rendered by Settings.
- `ComfyUILocalRecipes.tsx` — local ComfyUI recipe list.
- `BrainPicker.tsx` — the chat-brain model picker (user-chosen model id, not a tier). Mounted by the AD panel and the
  Write bottom bar. Order (owner 2026-11-16): Auto · every row whose maker key is in the bag (`hasKey`, same check as
  `available`; maker + model order kept) · divider + "Needs a key" · the rest. Chosen row scrolled into view on open.
  Test `__tests__/brain-menu-runnable-top.test.tsx`.
  G-31 (2026-11-24): the label = `brainName(getSelectedBrain())` (lib/llm/brain-name) read every render — never state kept from mount; a brain with no row shows its real id. Test `brain-name-g31.test.tsx`.
  OR-4 (2026-11-13): a model with `toolCalling: false` (ModelSpec) is greyed with `NO_TOOLS_HINT` "Can't use the app's tools — chat only." — never hidden, never Auto. Lock: `ad-brain-tools-lock.test.ts`.
  Fal-served rows (`route === 'via fal.ai'`) get a small `CircleDollarSign` cost icon
  (t_2343e8de, 2026-11-03) wrapped in a title-bearing `<span>` (lucide icons don't
  take a `title` prop — TS2322). Colors/exact hover text live in `brain-picker.css`.
- `index.ts` — barrel export for the settings components.
- `TrainingTab.tsx` (owner 2026-11-19) — Settings → Training (Pro): the project's LoRAs (`ProjectLorasList`, the Story Bible's list), `TRAINING_DOORS_LINE` (LoRA entry · "Train this actor"), back to the last studio target; a link click closes Settings; "+ New LoRA" closes Settings + `openTrainKindMenu()` (bible/TrainKindHost — the menu hid behind the window, owner 2026-11-20). Ends with the credits line ("Training runs Lightricks’ LTX Trainer. Studio ideas from Ostris AI Toolkit." + both links; `docs/training/REFERENCES.md`, lock `train-safe-lock`).

- `TrainingTab` / `PlanTab` wait for `useAuth().planKnown` with `PageWaiting` (horse in the tab's content area); a failed tier read is said (`PLAN_READ_ERROR_LINE`); `CloudStorageMeter`'s quota waits with `LoadingLine`. Small "Loading…" spots here use the shared `LoadingLine` (`components/ui/loading-line.tsx`, owner 2026-11-29) — never a grey text or spinner of their own.

## Traps
- Never read `tier` as Free before `planKnown`: a Pro director on slow wifi was told to upgrade (lock `plan-known-lock.test.tsx`).
- Personal mode (lib/personal-mode.ts): SettingsPanel hides Plan tab, account name, Pro badge, Sign out and shows
  `PERSONAL_MODE_LINE` in the footer; CloudStorageMeter renders nothing; AuthorshipTab shows the Story Town account (`personal-account/AccountSection`) and, when not connected, `accountLine` in
  the witness / server rows (credit: typed one in localStorage, else the account's name, via credit.ts); RentGpuPanel / TrainingTab say the plain line.
- `BrainPicker.tsx` = a hand-rolled list (provider groups, dots, Beta, cost icon) wearing the shared `.st-ctx` surface with `role="listbox"/"option"` — pinned in `one-menu-look-lock.test.ts`; its stylesheet sets layout only (min-width 340px: 220 wrapped every row).
- Drop-downs here are `StSelect` (`@/components/ui/select`, native-like props) — never a native `<select>`, and never a menu look (bg / corners / font) at the call site: the look is st-design.css "ONE MENU LOOK" (lock `one-menu-look-lock.test.ts`).
- Trap (OR-4): OpenRouter's "tools" in `supported_parameters` is necessary, not enough — DeepSeek V3.1 lists it and never wrote an ad-action block. Field proof sets `toolCalling: false`.
- Orange in this window ONLY where the owner asked (Pro badge, PLAN_MOTTO, rgb(249,115,22)). Plan area (2026-11-06):
  orange = the buy button, the slider dot, the "Save N%"/"Best value" words — nothing else (toggle, track, big
  "Save N%" by the price are neutral). Settings Save is orange ONLY when something changed.
  Everything else: the app's dark theme sets `--accent`/`--gold` to orange. `.stw` re-points
  them to gold for everything inside — never hard-code an orange fallback (`#e8823a`, `#f76b15`).
- Keys are saved ONLY through SettingsPanel `saveGroupKey` → `saveProviderConfig` (BYOK key bag); the RunPod key
  through RentGpuPanel → ServerSection `onChange` → SettingsPanel `changeConfig` (same key bag). Never in Access → Keys
  too — one home (owner 2026-11-13).
  Never store a key anywhere else; the check record holds ok + last 4 only.
- "Working" only when THIS key (same last 4) passed a check. Never-checked = "Added". A check that
  couldn't reach the provider (CORS/offline) = "couldn't check from here", NOT "Didn't work".
- Usage sections start collapsed — don't add `defaultOpen` (test: `__tests__/settings-ui.test.ts`).
- The 6th tab is "Plan" (final). Never "Billing". Plan names/quotas/prices come ONLY from
  `@/lib/plans` (test bans `$` digits in PlanTab.tsx — even in comments).
- Cancelling must be as easy as buying (owner, hard): Switch to Free stays a visible button, one click → Stripe
  cancel page. No "are you sure" loops, no retention offers (never add `retention` to the cancel flow_data).
- Budget store action is `useADBudgetStore.setCap(projectId, capUsd, capSince)` — no second tally.
- Files the headless AD MCP graph can reach must stay React-free (`.ts`); these are UI-only.
- Access → Keys (KEY-G1c B3): a guest (`getCachedGuestPassStatus().guest`) never sees the `Fold`/`KeyLines`
  key fields — `SettingsPanel.renderAccess` shows ONE plain line instead ("Guest pass · AI provided by
  StoryTown · $X of $Y used", or "Guest pass · turned off"). No box, no switch. `KeyGate.tsx` needs no
  guest check of its own — `getProviderConfig()`'s placeholder overlay (`@/lib/providerStore`) already
  makes `hasAnyKey()` true for a guest, so the first-run gate just never shows.
