# src/app/api/observability/guests/

Owner-only admin endpoint for managing guest-pass accounts (StoryTown-provided-key test accounts).

- `route.ts` — `POST` dispatches on `body.action`:
  - `createGuest` — new auth user (or flips an existing account to guest), creates `guest_passes` row, returns password once.
  - `resetGuestPassword` — new password for an existing guest; refuses non-guests.
  - `deleteGuest` — full account teardown, in strict order (each step's error names what's already gone so a partial failure is diagnosable):
    1. storage media files under `{userId}/` (recursive list+remove)
    2. `projects` rows
    3. `guest_spend_log.user_id` → null (rows KEPT for the money record, never deleted)
    4. `directing_signals` rows — **no `ON DELETE CASCADE`** on `user_id` (see `supabase/migrations/directing_signals.sql`); must be deleted here or `auth.admin.deleteUser` below fails with an FK violation
    5. `guest_passes` row
    6. `auth.admin.deleteUser` — last, since every row above referenced it
  - Returns `{ ok: true, removed: { projects, files, signals } }` on success.
- GIVE PRO (owner 2026-11-18, owner by hand only — NO AD door): `searchAccounts` / `giveProGift` / `endProGift` →
  `src/lib/observability/pro-gift-server.ts` (read back; each logged with `logAdminAction`). GET adds `gifts` +
  `giftsError`. The gift block may only call that module (lock `pro-gift-lock.test.ts` slices it out by its comment).

## Traps
- Every other guest-linked table cascades on `auth.users` delete (`palace_*`, `usage_events`, `ad_*`, `restore_points`, `research_signals`, `guest_*`). `directing_signals` does NOT — don't assume a new user-linked table cascades; check its migration's FK clause before adding it to a path that ends in `deleteUser`.
- Keep `guest_spend_log` rows (null the FK) — never delete them; they're the financial record.
- Step order matters for honest error reporting: later steps' error messages list which earlier steps already succeeded.
