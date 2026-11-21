import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { supabaseAuthStorageKey } from './supabase-ref';

/* Lazy-initialized Supabase client.
   Env vars may not exist during Vercel static page generation (SSG).
   We defer creation until first use so the module can be imported safely. */

let _supabase: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
    if (!_supabase) {
        const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
        if (!url || !key) {
            throw new Error(
                'Supabase env vars not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.',
            );
        }
        // Session key pinned to the project ref (supabase-ref.ts): a new address must not sign everyone out.
        const storageKey = supabaseAuthStorageKey();
        _supabase = createClient(url, key, storageKey ? { auth: { storageKey } } : undefined);
    }
    return _supabase;
}

/** @deprecated Use getSupabase() — this exists for backward compatibility */
export const supabase = new Proxy({} as SupabaseClient, {
    get(_target, prop) {
        return (getSupabase() as any)[prop];
    },
});
