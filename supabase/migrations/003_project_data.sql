-- ═══════════════════════════════════════════════════════════════
-- Story Town — Migration 003: Full Project Data Column
-- 
-- Adds project_data JSONB column to store the complete Project
-- schema (scenes, shotRows, bibleEntities). This makes Supabase
-- the source of truth for all project state.
--
-- Run this in: Supabase Dashboard > SQL Editor
-- ═══════════════════════════════════════════════════════════════

-- Add full Project schema as JSONB (the complete Project object)
ALTER TABLE projects ADD COLUMN IF NOT EXISTS project_data JSONB DEFAULT NULL;

-- Schema version for future client-side migrations
ALTER TABLE projects ADD COLUMN IF NOT EXISTS schema_version INT DEFAULT 1;
