/* ═══════════════════════════════════════════════════════════════
   AD full record — the server side (AD-O1c). SERVER ONLY.
   ───────────────────────────────────────────────────────────────
   fullRecordFor(token)  → is THIS signed-in user fully recorded?
       the owner (RECORDED_ACCOUNTS) always; every GUEST always (a row in
       guest_passes, on or off — owner 2026-12-01); anyone else only while
       their research switch is on (user_tiers.research_consent). Both read
       with their own token. Decided here, never from the browser.
       The database re-checks it (ad_full_record_on, migrations 018 + 035).
   recordModelCallFull(token, input)  → the chat route's post-reply
       hook (next/server `after`): build the record (scrubbed, de-duped),
       send it through the one write RPC. Never blocks or changes the
       reply; a failure is console.error AND noted in the record health
       (cloud-retry.ts, kind 'ad-model-calls') so the browser says it out loud.
   rec-never-silent (2026-12-01): "could not reach the cloud" is a THIRD
   answer (on: null), never "off" — the status route turns it into a 503.
   ═══════════════════════════════════════════════════════════════ */

import { createClient } from '@supabase/supabase-js';
import { isCloudConnectionError, noteCloudRecordFailure, noteCloudRecordOk, withCloudRetry } from '@/lib/cloud-retry';
import { checkSignIn } from '@/lib/sign-in-check';
import { buildModelCallRecord, isRecordedAccount, type ModelCallInput } from './ad-full-record';

export type FullRecordDecision =
    | { on: true; userId: string; email: string; why: 'owner' | 'guest' | 'research' }
    | { on: false; userId: string | null; why: string }
    /** Could not reach the cloud: unknown — NEVER treated as "off". */
    | { on: null; userId: string | null; why: string };

function userClient(token: string) {
    return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
    });
}

/** Who is fully recorded. Supabase said no / consent off → off; could not reach the cloud → unknown (on: null). */
export async function fullRecordFor(token: string): Promise<FullRecordDecision> {
    if (!token) return { on: false, userId: null, why: 'not signed in' };
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anon) return { on: null, userId: null, why: 'the StoryTown cloud is not configured on this server' };
    const sb = userClient(token);
    const who = await checkSignIn(token, sb);
    if ('unreachable' in who) return { on: null, userId: null, why: `could not reach the cloud to check the sign-in (${who.detail})` };
    if ('no' in who) return { on: false, userId: null, why: who.why };
    const userId = who.user.id;
    const email = (who.user.email ?? '').toLowerCase();
    if (isRecordedAccount(email)) return { on: true, userId, email, why: 'owner' };
    // Guest = a row in guest_passes (the SAME rule as studio-bridge/guest-pass.ts lookupGuestPassRow; an OFF guest is
    // still a guest). Read with the user's own token (020's "read own" policy), not that helper: it turns every error
    // into "not a guest", and "could not check" must never be "no".
    let g;
    try {
        g = await withCloudRetry('guest pass read', async () => {
            const r = await sb.from('guest_passes').select('user_id').eq('user_id', userId).maybeSingle();
            if (r.error && isCloudConnectionError(r.error)) throw r.error;
            return r;
        });
    } catch (e) {
        if (!isCloudConnectionError(e)) throw e;
        return { on: null, userId, why: `could not reach the cloud to check the guest pass (${e instanceof Error ? e.message : String((e as { message?: unknown }).message ?? e)})` };
    }
    if (!g.error && g.data) return { on: true, userId, email, why: 'guest' };
    let t;
    try {
        t = await withCloudRetry('research choice read', async () => {
            const r = await sb.from('user_tiers').select('research_consent').eq('id', userId).maybeSingle();
            if (r.error && isCloudConnectionError(r.error)) throw r.error; // returned connection error → retry once
            return r;
        });
    } catch (e) {
        if (!isCloudConnectionError(e)) throw e;
        return { on: null, userId, why: `could not reach the cloud to read the research choice (${e instanceof Error ? e.message : String((e as { message?: unknown }).message ?? e)})` };
    }
    if (t.error) return { on: false, userId, why: `the research choice could not be read (${t.error.message})` };
    if ((t.data as { research_consent?: boolean } | null)?.research_consent) return { on: true, userId, email, why: 'research' };
    return { on: false, userId, why: g.error ? `research switch is off, and the guest list could not be read (${g.error.message})` : 'research switch is off' };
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
        if (who.on === null) {
            // Unknown is NOT "not recorded": this call is lost, so say it (the browser's status poll reads the health).
            console.error(`[ad-full-record] model call not saved: ${who.why}`);
            noteCloudRecordFailure('ad-model-calls', who.why);
            return { stored: false, why: who.why };
        }
        if (!who.on) return { stored: false, why: who.why };
        const { call, parts } = buildModelCallRecord(input);
        const { data, error } = await withCloudRetry('AD model call record', async () => {
            const r = await userClient(token).rpc('record_ad_model_call', { p_call: call, p_parts: parts });
            if (r.error && isCloudConnectionError(r.error)) throw r.error;
            return r;
        });
        if (error) {
            const why = cloudReason(error.message);
            console.error(`[ad-full-record] model call not saved: ${why}`);
            noteCloudRecordFailure('ad-model-calls', why);
            return { stored: false, why };
        }
        if (data === false) {
            // The app says recorded, the database says no: a lost call, said out loud (a guest before migration 035 runs).
            const why = who.why === 'guest'
                ? 'the StoryTown cloud does not record guest accounts yet (run supabase/migrations/035_ad_record_guests.sql)'
                : 'the StoryTown cloud says this account is not recorded';
            console.error(`[ad-full-record] model call not saved: ${why}`);
            noteCloudRecordFailure('ad-model-calls', why);
            return { stored: false, why };
        }
        noteCloudRecordOk('ad-model-calls');
        return { stored: true, why: who.why };
    } catch (e) {
        const why = e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e);
        console.error(`[ad-full-record] model call not saved: ${why}`);
        noteCloudRecordFailure('ad-model-calls', why);
        return { stored: false, why };
    }
}
