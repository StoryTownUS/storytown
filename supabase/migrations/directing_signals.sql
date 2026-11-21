-- ═══════════════════════════════════════════════════════════════
-- Directing Signals — Supabase Table
--
-- Append-only. No mutations. Ever.
-- One row per creative decision.
--
-- Run this in the Supabase SQL Editor:
--   Dashboard → SQL Editor → New Query → Paste → Run
-- ═══════════════════════════════════════════════════════════════

-- Table
CREATE TABLE IF NOT EXISTS directing_signals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id TEXT NOT NULL,
    user_id UUID NOT NULL REFERENCES auth.users(id),
    scene_id TEXT NOT NULL,
    shot_id TEXT NOT NULL,

    -- The decision
    intent TEXT NOT NULL CHECK (intent IN ('accept', 'reject', 'override', 'comparison', 'defer')),

    -- Full shot state at decision time (the creator's record; see 010 for research consent)
    snapshot JSONB NOT NULL DEFAULT '{}',

    -- What changed (override signals only)
    delta JSONB,

    -- Comparison data (comparison signals only)
    alternatives JSONB,

    -- Time signals — first-class data, not metadata
    timing JSONB NOT NULL DEFAULT '{}',

    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_signals_project ON directing_signals(project_id);
CREATE INDEX IF NOT EXISTS idx_signals_user ON directing_signals(user_id);
CREATE INDEX IF NOT EXISTS idx_signals_intent ON directing_signals(intent);
CREATE INDEX IF NOT EXISTS idx_signals_shot ON directing_signals(shot_id);
CREATE INDEX IF NOT EXISTS idx_signals_created ON directing_signals(created_at DESC);

-- RLS: users can only read their own signals
ALTER TABLE directing_signals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can insert own signals"
    ON directing_signals FOR INSERT
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can read own signals"
    ON directing_signals FOR SELECT
    USING (auth.uid() = user_id);

-- Service role can always read/write (for the beacon API endpoint)
-- This is automatic with service_role key — no policy needed.

-- ═══════════════════════════════════════════════════════════════
-- Useful queries (run in Supabase SQL Editor or Dashboard)
-- ═══════════════════════════════════════════════════════════════

-- 1. Total signals per type
-- SELECT intent, COUNT(*) FROM directing_signals GROUP BY intent;

-- 2. Average decision time by intent
-- SELECT intent, AVG((timing->>'decisionDurationMs')::int) as avg_ms
-- FROM directing_signals GROUP BY intent;

-- 3. Most revised shots (high override count = creative friction)
-- SELECT shot_id, COUNT(*) as revisions
-- FROM directing_signals WHERE intent = 'override'
-- GROUP BY shot_id ORDER BY revisions DESC LIMIT 20;

-- 4. Hesitation signals (long decision times = doubt)
-- SELECT * FROM directing_signals
-- WHERE (timing->>'decisionDurationMs')::int > 30000
-- ORDER BY created_at DESC;

-- 5. Override patterns (what fields do users change most?)
-- SELECT delta->>'field' as field, COUNT(*) as changes
-- FROM directing_signals WHERE intent = 'override'
-- GROUP BY field ORDER BY changes DESC;
