# components/personal-account — the personal copy's account on screen

- `PersonalAccountGate.tsx` — wraps the app in `app/Providers.tsx`. Personal + never signed in → `FirstLaunchScreen`
  (welcome.css look: "Sign in with Story Town (free)", "Create a free account" → the live site in a new tab,
  `FIRST_LAUNCH_LINE`) with the licence tick above the buttons (both off until ticked; the licence name opens a
  read-only dialog of `/api/personal-account/licence`). Signed in before but `needsLicenceTick()` → `LicenceAgainScreen`
  (tick + Continue only). Otherwise each launch retries `recordLicence()`. `goSignIn()` = start the sign-in (failure → shown + Bell). Live site: renders children only.
- `UpdateNotice.tsx` — rendered by the gate next to the app (personal only): slim bottom line "A new version of Story
  Town is out (vX — you have vY)" + "How to update" (`HowToUpdateDialog`, ui/dialog: git pull → npm install →
  restart, or the GitHub page) + × (hides THAT version). Offline / no token → nothing; the reason is in Settings.
- `use-account-status.ts` — `useAccountStatus()` → `[accountStatus() | null, reload]`.
- `AccountSection.tsx` — Settings → Authorship: the account line, Sign out (askConfirm), Sign in / Sign in again,
  `licenceLine()` ("Licence agreed: <date> (version)", red + "will retry" when not on the account yet), `updateLine()`
  ("Updates: up to date …" / "vX is out" / red "not checked — reason"), same once-per-launch check as the notice.
- `PersonalAccountWho.tsx` — the tail of the Settings "Personal mode" line (email / not connected).
Logic lives in `lib/personal-account` (see its MAP).

## Traps
- The gate decides after mount (localStorage) and skips `/account/callback`.
