/* The always-recorded accounts (the owner), PURE so the browser can read it too (ad-record-host's held queue:
   an owner's held steps are always kept). ad-full-record.ts re-exports both names — same API as before. */

/** Accounts whose AD sessions are ALWAYS fully recorded (the owner). Mirrored in migration 018's SQL (a test pins it). */
export const RECORDED_ACCOUNTS: readonly string[] = ['ale@thinkingmonkeys.us'];

export function isRecordedAccount(email: string | null | undefined): boolean {
    return !!email && RECORDED_ACCOUNTS.includes(email.trim().toLowerCase());
}

/** Why an account's AD sessions are recorded — the SAME three, in the same order, as ad_full_record_on() in
 *  supabase/migrations/035_ad_record_guests.sql (a test pins it). A guest = any row in guest_passes, on or off. */
export const RECORDED_BECAUSE = ['owner', 'guest', 'research'] as const;

/** The one line a guest sees next to the research switch (owner 2026-12-01). */
export const GUEST_RECORD_LINE = 'Guest pass: your sessions are recorded to improve the app.';
