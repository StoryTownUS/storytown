/* ═══════════════════════════════════════════════════════════════════════
   supabase-ref.ts — the project's permanent id vs. its public address.

   The public address (NEXT_PUBLIC_SUPABASE_URL) can change: since v2.5.1 it is the
   vanity name https://story-town.supabase.co (owner 2026-11-03: Google sign-in showed
   random letters). The project id (ref) never changes, and BOTH addresses keep serving.

   Two things must follow the REF, not the address:
   - the saved sign-in key (sb-<ref>-auth-token), or every user is signed out when the
     address changes;
   - saved media URLs on the old address (…<ref>.supabase.co/storage/…) must still pass
     the media proxy allow list.
   ═══════════════════════════════════════════════════════════════════════ */

/** The Supabase project id. Env first (set it whenever the URL is a vanity/custom name), else the URL's subdomain. */
export function supabaseProjectRef(): string | null {
    const pinned = process.env.NEXT_PUBLIC_SUPABASE_PROJECT_REF;
    if (pinned) return pinned;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!url) return null;
    try { return new URL(url).hostname.split('.')[0]; } catch { return null; }
}

/** Where supabase-js keeps the session in localStorage — pinned to the ref so an address change keeps people signed in. */
export function supabaseAuthStorageKey(): string | undefined {
    const ref = supabaseProjectRef();
    return ref ? `sb-${ref}-auth-token` : undefined;
}

/** Every host that serves OUR project: the current address + the permanent <ref>.supabase.co. */
export function ourSupabaseHosts(): string[] {
    const hosts = new Set<string>();
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (url) { try { hosts.add(new URL(url).hostname); } catch { /* bad env: no host */ } }
    const ref = supabaseProjectRef();
    if (ref) hosts.add(`${ref}.supabase.co`);
    return [...hosts];
}
