/* AD-M1 — migration 019 (ad_chat_turns + ad_chat_summaries): the text is the contract until it is applied. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const sql = readFileSync('supabase/migrations/019_ad_chat.sql', 'utf8');
const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
/** Columns are aligned with padding: compare with runs of spaces collapsed. */
const flat = code.replace(/[ \t]+/g, ' ').toLowerCase();

describe('019_ad_chat.sql', () => {
    it('has NO delete policy and no delete grant (Clear archives; a real delete comes with the Settings memory panel)', () => {
        expect(code).not.toMatch(/for\s+delete/i);
        expect(code).not.toMatch(/grant[^;]*delete/i);
        expect(code).not.toMatch(/\bdelete\s+from\b/i);
        expect(code).not.toMatch(/drop\s+table/i);
    });

    it('both tables, RLS on, own rows only', () => {
        expect(code).toMatch(/create table if not exists (public\.)?ad_chat_turns/i);
        expect(code).toMatch(/create table if not exists (public\.)?ad_chat_summaries/i);
        expect(code.match(/enable row level security/gi)?.length).toBe(2);
        expect(code).toMatch(/auth\.uid\(\)\s*=\s*user_id/i);
    });

    it('turns: the card\'s columns, unique per number, the paging index', () => {
        for (const col of ['id uuid', 'user_id uuid', 'project_id text not null', 'seq bigint', 'created_at', 'role', 'hidden boolean', 'turn jsonb', 'archived_at timestamptz null'])
            expect(flat).toContain(col);
        expect(code).toMatch(/references auth\.users[^,]*on delete cascade/i);
        expect(code).toMatch(/unique\s*\(\s*user_id\s*,\s*project_id\s*,\s*seq\s*\)/i);
        expect(code).toMatch(/\(\s*user_id\s*,\s*project_id\s*,\s*archived_at\s*,\s*seq desc\s*\)/i);
    });

    it('turns can be read, added and archived — an update may change ONLY archived_at', () => {
        expect(code).toMatch(/for select/i);
        expect(code).toMatch(/for insert/i);
        expect(code).toMatch(/for update/i);
        // RLS policies can't limit columns: a trigger refuses any update that touches more than archived_at.
        expect(flat).toMatch(/before update on ad_chat_turns/);
        expect(flat).toContain("raise exception 'ad_chat_turns: only archived_at can be changed'");
        for (const c of ['id', 'user_id', 'project_id', 'seq', 'created_at', 'role', 'hidden', 'turn'])
            expect(flat).toContain(`new.${c} is distinct from old.${c}`);
        expect(flat).not.toContain('new.archived_at is distinct');
    });

    it('summaries: (user_id, project_id) key, text, covers_through_seq, words, updated_at', () => {
        expect(code).toMatch(/primary key\s*\(\s*user_id\s*,\s*project_id\s*\)/i);
        for (const col of ['text text not null', 'covers_through_seq bigint', 'words int', 'updated_at timestamptz']) expect(flat).toContain(col);
    });

    it('safe to run twice', () => {
        expect(code).not.toMatch(/create table (?!if not exists)/i);
        expect(code).not.toMatch(/create (unique )?index (?!if not exists)/i);
        // every policy is dropped-if-exists before it is created
        const created = [...code.matchAll(/create policy\s+"([^"]+)"/gi)].map((m) => m[1]);
        expect(created.length).toBeGreaterThan(0);
        for (const p of created) expect(code).toContain(`drop policy if exists "${p}"`);
        expect(flat).toContain('drop trigger if exists ad_chat_turns_archive_only');
        expect(flat).toContain('create or replace function ad_chat_turns_archive_only');
    });
});
