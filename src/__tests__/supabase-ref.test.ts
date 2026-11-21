// Owner 2026-11-03: the Supabase address became my-project.supabase.co (a vanity name). The project id
// (ref) never changes, so the saved sign-in and old media URLs follow the ref, not the address.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { supabaseProjectRef, supabaseAuthStorageKey, ourSupabaseHosts } from '../lib/supabase-ref';

afterEach(() => vi.unstubAllEnvs());

describe('supabase-ref', () => {
    it('vanity address + pinned ref: sign-in key stays the old one (nobody signed out)', () => {
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://my-project.supabase.co');
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_PROJECT_REF', 'abcdefghijklmnopqrst');
        expect(supabaseProjectRef()).toBe('abcdefghijklmnopqrst');
        expect(supabaseAuthStorageKey()).toBe('sb-abcdefghijklmnopqrst-auth-token');
    });
    it('both addresses pass the media proxy (saved pictures keep the old one)', () => {
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://my-project.supabase.co');
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_PROJECT_REF', 'abcdefghijklmnopqrst');
        expect(ourSupabaseHosts().sort()).toEqual(['abcdefghijklmnopqrst.supabase.co', 'my-project.supabase.co']);
    });
    it('no pinned ref: falls back to the address subdomain (old behaviour)', () => {
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://abcdref.supabase.co');
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_PROJECT_REF', '');
        expect(supabaseAuthStorageKey()).toBe('sb-abcdref-auth-token');
        expect(ourSupabaseHosts()).toEqual(['abcdref.supabase.co']);
    });
});
