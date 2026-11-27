-- ═══════════════════════════════════════════════════════════════
-- 016 — DROP the retired Memory Palace tables (AD-M0, 2026-11-05)
--
-- WRITE ONLY — NOT APPLIED. Axon applies this on ship, AFTER a
-- backup check of the four tables below.
--
-- Owner decision 2026-11-04: Memory Palace was never tested and is
-- not the AD memory plan. All app code that read or wrote these
-- tables (/api/palace/*, mempalace-client, use-context-sync,
-- use-performance-takes, the phone Capture tab, embed.ts) was removed
-- in the same branch. Nothing in src/ touches them any more.
--
-- Created by: 001_mempalace.sql (palace_memories, palace_triples,
-- match_palace_memories) and 002_performance_takes.sql (palace_takes,
-- palace_context).
--
-- NOT dropped here: the Supabase Storage bucket `performance-takes`
-- (phone take videos). It was made in the dashboard, not by a
-- migration; empty/remove it by hand after the backup check if wanted.
--
-- Old project files may still carry `shot.performanceTakeId`; that
-- field stays in schema.ts as legacy/unused, so dropping
-- palace_takes does not break project load.
-- ═══════════════════════════════════════════════════════════════

begin;

drop function if exists match_palace_memories(vector, int, uuid, text, text);

drop table if exists palace_memories cascade;
drop table if exists palace_triples  cascade;
drop table if exists palace_takes    cascade;
drop table if exists palace_context  cascade;

commit;
