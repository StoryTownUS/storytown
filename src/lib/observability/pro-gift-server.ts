/* ═══════════════════════════════════════════════════════════════
   pro-gift-server — GIVE PRO (owner 2026-11-18), SERVER ONLY.
   The owner's /api/observability/guests route calls these with its
   service-role client AFTER its owner check (404 for anyone else).
   Only the owner, by hand, on the Guests page: NO AD door
   (lock: src/__tests__/pro-gift-lock.test.ts).

   A gift touches ONLY user_tiers' tier / pro_storage_gb / research_consent
   (ON on give; OFF on End Pro — owner 2026-11-18: the study was part of the
   gift deal, so it ends with it. Study off withdraws the anonymized research
   copy via 010's trigger, exactly like the user's own switch; their own record
   and everything they made stay) and the pro_gift_* columns. It never deletes anything, never
   touches projects, files or Stripe columns (the same lock scans this file).
   Every write is READ BACK; a mismatch is a loud 502 with the real values.
   ═══════════════════════════════════════════════════════════════ */

import type { SupabaseClient } from '@supabase/supabase-js';
import { PRO_GIFT_STORAGE_GB } from '@/lib/plans';
import {
    GIFT_TIER_COLS, giftDateWords, giftEndOfDay, toProAccount, toProGiftRow,
    type GiftTierRow, type ProAccount, type ProGiftRow,
} from '@/lib/pro-gift';

export const SEARCH_MAX = 25;

export type GiftResult<T> = ({ ok: true } & T) | { ok: false; status: number; error: string };

const no = (status: number, error: string) => ({ ok: false as const, status, error });

async function readRow(sb: SupabaseClient, userId: string): Promise<GiftResult<{ row: GiftTierRow | null }>> {
    const { data, error } = await sb.from('user_tiers').select(GIFT_TIER_COLS).eq('id', userId).maybeSingle();
    if (error) return no(502, `Reading the account's plan failed: ${error.message}`);
    return { ok: true, row: (data as GiftTierRow | null) ?? null };
}

async function emailOf(sb: SupabaseClient, userId: string): Promise<GiftResult<{ email: string }>> {
    const { data, error } = await sb.auth.admin.getUserById(userId);
    // obs-buttons: never 404 here — the page reads a 404 as "not the owner" (the owner guard's own answer).
    if (error || !data?.user) return no(error ? 502 : 400, `No StoryTown account with that id${error ? ` (${error.message})` : ''}.`);
    return { ok: true, email: data.user.email ?? '(no email)' };
}

/** Email contains `query` (any case), first 25, over EVERY signed-up user (listUsers paged like createGuest). */
export async function searchAccounts(sb: SupabaseClient, query: string): Promise<GiftResult<{ accounts: ProAccount[] }>> {
    const q = query.trim().toLowerCase();
    if (!q) return no(400, 'Type part of an email to search.');
    const hits: { id: string; email: string | null }[] = [];
    for (let page = 1; hits.length < SEARCH_MAX; page += 1) {
        const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 });
        if (error) return no(502, `Listing accounts failed: ${error.message}`);
        for (const u of data.users) {
            if ((u.email ?? '').toLowerCase().includes(q)) hits.push({ id: u.id, email: u.email ?? null });
        }
        if (data.users.length < 200) break; // last page
    }
    const found = hits.slice(0, SEARCH_MAX);
    if (found.length === 0) return { ok: true, accounts: [] };
    const { data, error } = await sb.from('user_tiers').select(GIFT_TIER_COLS).in('id', found.map((h) => h.id));
    if (error) return no(502, `Reading the accounts' plans failed: ${error.message}`);
    const byId = new Map(((data ?? []) as GiftTierRow[]).map((r) => [r.id, r]));
    return { ok: true, accounts: found.map((h) => toProAccount(h.email, h.id, byId.get(h.id) ?? null)) };
}

/** Every gift ever given (live + ended), newest first. */
export async function listGifts(sb: SupabaseClient): Promise<GiftResult<{ gifts: ProGiftRow[] }>> {
    const { data, error } = await sb.from('user_tiers').select(GIFT_TIER_COLS)
        .not('pro_gift_given_at', 'is', null).order('pro_gift_given_at', { ascending: false });
    if (error) return no(502, `Reading the Pro gifts failed: ${error.message}`);
    const rows = (data ?? []) as GiftTierRow[];
    const emails = await Promise.all(rows.map(async (r) => {
        const e = await emailOf(sb, r.id);
        return e.ok ? e.email : null;
    }));
    return { ok: true, gifts: rows.map((r, i) => toProGiftRow(emails[i], r)) };
}

const sameInstant = (a: string | null | undefined, b: string | null | undefined) =>
    (a == null && b == null) || (a != null && b != null && new Date(a).getTime() === new Date(b).getTime());

const readBackWords = (r: GiftTierRow | null) => r
    ? `tier ${r.tier ?? 'none'}, ${r.pro_storage_gb ?? '?'} GB, study ${r.research_consent ? 'on' : 'off'}, until ${r.pro_gift_until ?? 'none'}, ended ${r.pro_gift_end_reason ?? 'no'}`
    : 'no row';

/** Give Pro 10 GB until the end of `ymd` (New York). Re-giving a live gift = a new date only. */
export async function giveProGift(sb: SupabaseClient, userId: string, ymd: string, now: number = Date.now()): Promise<GiftResult<{ account: ProAccount; changedDate: boolean }>> {
    if (!userId) return no(400, 'Which account? (userId is required)');
    const until = giftEndOfDay(String(ymd ?? ''));
    if (!until) return no(400, 'Pick the date the gift ends.');
    if (new Date(until).getTime() <= now) return no(400, `The end date must be in the future (${giftDateWords(until)} has passed).`);

    const who = await emailOf(sb, userId);
    if (!who.ok) return who;
    const before = await readRow(sb, userId);
    if (!before.ok) return before;
    const acct = toProAccount(who.email, userId, before.row, now);
    if (acct.paying) return no(409, 'Already paying for Pro — nothing to give');
    if (acct.handGiven) return no(409, `Already Pro ${before.row?.pro_storage_gb ?? 10} GB, given by hand — left as is`);

    const changedDate = acct.giftUntil !== null;
    const write = changedDate
        ? await sb.from('user_tiers').update({ pro_gift_until: until }).eq('id', userId)
        : await sb.from('user_tiers').upsert({
            id: userId, tier: 'pro', pro_storage_gb: PRO_GIFT_STORAGE_GB, research_consent: true,
            pro_gift_until: until, pro_gift_given_at: new Date(now).toISOString(),
            pro_gift_seen_at: null, pro_gift_ended_at: null, pro_gift_end_reason: null,
        }, { onConflict: 'id' });
    if (write.error) return no(502, `Giving Pro to ${who.email} failed: ${write.error.message}`);

    const back = await readRow(sb, userId);
    if (!back.ok) return no(502, `Pro was written for ${who.email}, but it could not be read back: ${back.error}`);
    const r = back.row;
    if (!r || r.tier !== 'pro' || r.pro_storage_gb !== PRO_GIFT_STORAGE_GB || r.research_consent !== true || !sameInstant(r.pro_gift_until, until)) {
        return no(502, `Pro was written for ${who.email}, but the account reads back as: ${readBackWords(r)} (expected tier pro, ${PRO_GIFT_STORAGE_GB} GB, study on, until ${until}).`);
    }
    return { ok: true, account: toProAccount(who.email, userId, r, now), changedDate };
}

/** End a live gift today → Free + research study off (owner 2026-11-18). Nothing they made is removed. */
export async function endProGift(sb: SupabaseClient, userId: string, now: number = Date.now()): Promise<GiftResult<{ account: ProAccount }>> {
    if (!userId) return no(400, 'Which account? (userId is required)');
    const who = await emailOf(sb, userId);
    if (!who.ok) return who;
    const before = await readRow(sb, userId);
    if (!before.ok) return before;
    const acct = toProAccount(who.email, userId, before.row, now);
    if (acct.paying) return no(409, `${who.email} pays for Pro — Stripe decides, there is no gift to end`);
    if (!acct.giftUntil) return no(409, `${who.email} has no live Pro gift to end`);

    const { error } = await sb.from('user_tiers').update({
        // research_consent off in the SAME write as pro_gift_until → null, so 029's study-off trigger sees no live
        // gift and doesn't re-stamp the reason; 010's trigger withdraws the research copy (same as the user's switch).
        tier: 'free', research_consent: false, pro_gift_until: null, pro_gift_ended_at: new Date(now).toISOString(), pro_gift_end_reason: 'owner',
    }).eq('id', userId);
    if (error) return no(502, `Ending ${who.email}'s Pro failed: ${error.message}`);

    const back = await readRow(sb, userId);
    if (!back.ok) return no(502, `${who.email}'s Pro was ended, but it could not be read back: ${back.error}`);
    const r = back.row;
    if (!r || r.tier !== 'free' || r.research_consent !== false || r.pro_gift_until !== null || r.pro_gift_end_reason !== 'owner') {
        return no(502, `${who.email}'s Pro was ended, but the account reads back as: ${readBackWords(r)} (expected tier free, study off, no gift, ended by you).`);
    }
    return { ok: true, account: toProAccount(who.email, userId, r, now) };
}
