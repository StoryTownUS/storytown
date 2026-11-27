-- ═══════════════════════════════════════════════════════════════
-- Story Town — Restore Points Table
-- 
-- Restore points are snapshots of projects at points in time.
-- Media is NOT copied (stored once by hash), so these are small.
-- 
-- Run: npx supabase db push (or apply manually)
-- ═══════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS restore_points (
    id TEXT PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL,
    point_data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Index for listing restore points by project (newest first)
CREATE INDEX IF NOT EXISTS idx_restore_points_user_project ON restore_points (user_id, project_id, created_at DESC);

-- RLS: users can only see their own restore points
ALTER TABLE restore_points ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own restore points"
    ON restore_points
    FOR SELECT
    USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own restore points"
    ON restore_points
    FOR INSERT
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own restore points"
    ON restore_points
    FOR DELETE
    USING (auth.uid() = user_id);

-- Comment for documentation
COMMENT ON TABLE restore_points IS 'Restore points: snapshots of projects at points in time (media stored once by hash)';
COMMENT ON COLUMN restore_points.point_data IS 'Full project record at the time of the restore point';
