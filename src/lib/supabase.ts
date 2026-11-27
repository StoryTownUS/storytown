import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { supabaseAuthStorageKey } from './supabase-ref';
import { isPersonalMode } from './personal-mode';

/* Lazy-initialized Supabase client.
   Env vars may not exist during Vercel static page generation (SSG).
   We defer creation until first use so the module can be imported safely. */

let _supabase: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
    if (!_supabase) {
        // Personal mode (personal-mode.ts): no cloud on this computer. Every door checks isPersonalMode() first;
        // reaching here means one forgot — say so loudly.
        if (isPersonalMode()) {
            throw new Error('Personal mode: there is no Story Town cloud on this computer (this part needs the online service).');
        }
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
