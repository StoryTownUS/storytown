/* ═══════════════════════════════════════════════════════════════
   AD full record — the server side (AD-O1c). SERVER ONLY.
   ───────────────────────────────────────────────────────────────
   fullRecordFor(token)  → is THIS signed-in user fully recorded?
       the owner (RECORDED_ACCOUNTS) always; anyone else only while
       their research switch is on (user_tiers.research_consent, read
       with their own token). Decided here, never from the browser.
       The database re-checks it (record_ad_model_call, migration 018).
   recordModelCallFull(token, input)  → the chat route's post-reply
       hook (next/server `after`): build the record (scrubbed, de-duped),
       send it through the one write RPC. Never blocks or changes the
       reply; every failure is console.error with the real reason.
   ═══════════════════════════════════════════════════════════════ */

import { createClient } from '@supabase/supabase-js';
import { buildModelCallRecord, isRecordedAccount, type ModelCallInput } from './ad-full-record';

export type FullRecordDecision =
    | { on: true; userId: string; email: string; why: 'owner' | 'research' }
    | { on: false; userId: string | null; why: string };

function userClient(token: string) {
    return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
    });
}

/** Who is fully recorded. Any doubt (signed out, sign-in or consent read failed) → off, with the reason. */
export async function fullRecordFor(token: string): Promise<FullRecordDecision> {
    if (!token) return { on: false, userId: null, why: 'not signed in' };
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anon) return { on: false, userId: null, why: 'the StoryTown cloud is not configured on this server' };
    const sb = userClient(token);
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data.user?.id) return { on: false, userId: null, why: `the sign-in could not be checked${error ? ` (${error.message})` : ''}` };
    const userId = data.user.id;
    const email = (data.user.email ?? '').toLowerCase();
    if (isRecordedAccount(email)) return { on: true, userId, email, why: 'owner' };
    const t = await sb.from('user_tiers').select('research_consent').eq('id', userId).maybeSingle();
    if (t.error) return { on: false, userId, why: `the research choice could not be read (${t.error.message})` };
    return (t.data as { research_consent?: boolean } | null)?.research_consent
        ? { on: true, userId, email, why: 'research' }
        : { on: false, userId, why: 'research switch is off' };
}

/** The table/function is missing → say which migration to run. */
function cloudReason(message: string): string {
    return /(record_ad_model_call|ad_model_calls|ad_prompt_parts)/.test(message) && /(does not exist|schema cache|Could not find)/i.test(message)
        ? 'the AD full-record tables are not set up in the StoryTown cloud yet (run supabase/migrations/018_ad_full_record.sql)'
        : `the StoryTown cloud refused it: ${message}`;
}

/**
 * Save one model call's full record, if this user is recorded. Not recorded → nothing is built or sent.
 * Returns what happened (for tests and the log); never throws.
 */
export async function recordModelCallFull(token: string, input: ModelCallInput): Promise<{ stored: boolean; why: string }> {
    try {
        const who = await fullRecordFor(token);
        if (!who.on) return { stored: false, why: who.why };
        const { call, parts } = buildModelCallRecord(input);
        const { data, error } = await userClient(token).rpc('record_ad_model_call', { p_call: call, p_parts: parts });
        if (error) {
            const why = cloudReason(error.message);
            console.error(`[ad-full-record] model call not saved: ${why}`);
            return { stored: false, why };
        }
        if (data === false) return { stored: false, why: 'the cloud says this account is not recorded' };
        return { stored: true, why: who.why };
    } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        console.error(`[ad-full-record] model call not saved: ${why}`);
        return { stored: false, why };
    }
}
