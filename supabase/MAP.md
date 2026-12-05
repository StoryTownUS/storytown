# supabase — schema + migrations

## Files
- `schema.sql` — base tables (projects, commits, ot_messages, user_tiers) + RLS.
- `migrations/001…008` — mempalace + takes (001/002, retired: dropped by 016), project_data, usage events, `media_usage()` (004, per-project cloud bytes),
  AD events, restore points, `user_tiers` check widened to free/pro/solo/studio (008).
- `migrations/009_plan_limits.sql` (Job 51, WRITE ONLY — Axon applies) — server-side Free limits:
  `plan_limits` table (seed GENERATED from `src/lib/plans.ts` via `planLimitsSeedSql`, NULL = unlimited),
  `my_plan_limits(uid)` (unknown tier → free), `projects.is_real` + trigger `projects_cloud_project_limit`
  (raises `plan_limit_cloud_projects limit=N used=M`), RPCs `cloud_project_quota()` / `media_quota()`,
  `user_quota_bytes(uid)`; RESTRICTIVE insert/update policies on `storage.objects` (bucket media): used + new size <= quota via `media_upload_allowed(size)`.
- `migrations/010_research_consent.sql` (Job 52, WRITE ONLY — after 009) — `user_tiers.research_consent` (default false;
  users may UPDATE only that column, own row; no user INSERT/DELETE), author-only RLS re-asserted on `directing_signals`,
  `research_signals` (contributed copies, filled by an AFTER INSERT trigger only while consent is on; no user access),
  anonymized `research_signals_export` view, withdrawal trigger deletes contributed rows, RPC `set_research_consent(p_on)`
  (creates a 'free' row if missing, returns rows deleted).
- `migrations/011_pro_storage.sql` (Job 53, WRITE ONLY — after 010) — `user_tiers.pro_storage_gb` int default 10,
  CHECK in (10,50,100), users read-only (payment webhook sets it); `pro_storage` (gb → media_bytes, GENERATED seed);
  `user_quota_bytes(uid)` replaced: paid tiers use their stop, Free/unlimited unchanged, missing → tier default.
- `migrations/012_stripe_billing.sql` (Job 54, WRITE ONLY — after 011) — `user_tiers.stripe_customer_id` +
  `stripe_subscription_id` text (unique partial index on customer id); column REVOKEs from anon/authenticated.
  Written only by `/api/billing/checkout` + `/api/billing/webhook` with the service role (`src/lib/billing/MAP.md`).
- `migrations/029_pro_gift.sql` (GIVE PRO, owner pastes after 028) — `user_tiers.pro_gift_until/_given_at/_seen_at/
  _ended_at/_end_reason` (users read-only); BEFORE UPDATE OF research_consent trigger ends a live gift on study off (both
  the RPC and a direct update); `end_expired_pro_gifts()` hourly via pg_cron; `mark_pro_gift_seen()` for the notice.
- `migrations/036_guest_research_stays_on.sql` (WRITE ONLY, owner pastes) — a guest (`guest_passes` row) can't turn research off:
  `set_research_consent` (018's body + the refusal) and a BEFORE UPDATE trigger for the direct update; service role passes.
- `migrations/016_drop_memory_palace_tables.sql` (AD-M0, WRITE ONLY — Axon applies after a backup check) — drops
  `palace_memories/_triples/_takes/_context` + `match_palace_memories()`. Storage bucket `performance-takes` is left (dashboard-made).
- `migrations/directing_signals.sql` — the creator's authorship record table (hand-run, unnumbered).

## Traps
- Quotas live in `src/lib/plans.ts` only. Never hand-type them here; `__tests__/plan-limits.test.ts` fails on drift.
- `user_tiers` is user-UPDATE on `research_consent` ONLY (010). Never grant users INSERT/UPDATE on it — they'd set their own tier
  (or their own `pro_storage_gb`, 011 — that one is set only by the payment webhook / service role; same for the
  Stripe ids, 012).
- Upserts fire BEFORE INSERT triggers even when they end as UPDATE — look the row up, don't trust TG_OP.
- Storage policy can't see the new file's size reliably → server refuses at/over quota; the exact per-file
  check is the client pre-check in `src/lib/media-cloud.ts`.
- Policies on storage.objects must be RESTRICTIVE so they never loosen the per-user ones.
