# components/personal-account — the personal copy's account on screen

- `PersonalAccountGate.tsx` — wraps the app in `app/Providers.tsx`. Personal + never signed in → `FirstLaunchScreen`
  (welcome.css look: "Sign in with Story Town (free)", "Create a free account" (new tab),
  `FIRST_LAUNCH_LINE`) with the licence tick above the buttons (both off until ticked; the licence name opens a
  read-only dialog of `/api/personal-account/licence`; "Create a free account" → the live site's `/account/new` checkpoint). Signed in before but `needsLicenceTick()` → `LicenceAgainScreen`
  (tick + Continue only). Otherwise each launch retries `recordLicence()`; a failed old-projects claim (`personalScopeProblem()`, lib/user-storage.ts) goes on the Bell. `goSignIn()` = start the sign-in (failure → shown + Bell). Live site: renders children only.
- `UpdateNotice.tsx` — `UpdateBrand` wraps the header's "Story Town vX" wordmark (AppHeader). Personal + newer version →
  amber dot; click → ui/popover (`st-ctx` look): "Story Town vX is out (you have vY)", `HowToUpdateSteps` (git pull →
  npm install → npm run build → restart, or the GitHub page), What's new (`WHATS_NEW_URL`), Not now (hides THAT version).
  Offline / no token → plain wordmark; the reason is in Settings. No bottom toast (owner 2026-11-27).
- `use-account-status.ts` — `useAccountStatus()` → `[accountStatus() | null, reload]`.
- `AccountSection.tsx` — Settings → Authorship: the account line, Sign out (askConfirm), Sign in / Sign in again,
  `licenceLine()` ("Licence agreed: <date> (version)", red + "will retry" when not on the account yet), `updateLine()`
  ("Updates: up to date …" / "vX is out" / red "not checked — reason"), same once-per-launch check as the notice.
- `PersonalAccountWho.tsx` — the tail of the Settings "Personal mode" line (email / not connected).
Logic lives in `lib/personal-account` (see its MAP).

- Small "Loading…" spots here use the shared `LoadingLine` (`components/ui/loading-line.tsx`, owner 2026-11-29) — never a grey text or spinner of their own.

## Traps
- The gate decides after mount (localStorage) and skips `/account/callback`. While deciding / heading to sign-in it shows
  the horse (`PageLoader full`), never a blank page.
- `PopoverContent` without `st-ctx` is see-through here (`bg-popover` doesn't resolve) — use the shared menu look.
