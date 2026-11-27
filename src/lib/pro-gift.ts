/* GIVE PRO (owner 2026-11-18) — the pure bits of a Pro gift, shared by the owner's Guests route, its page, the
 * auth read, the Plan tab and the one-time notice. React-free, DB-free.
 * A gift = Pro 10 GB (PRO_GIFT_STORAGE_GB, plans.ts) until the END of a day the owner picks, New York time.
 * Only the owner gives or ends it, by hand on /observability → Guests. NO AD door (lock: pro-gift-lock.test.ts). */

/** The gift's day ends at 23:59:59 in this zone (the owner's). */
export const PRO_GIFT_TZ = 'America/New_York';

/** The owner's exact words for the one-time notice. */
export const PRO_GIFT_NOTICE = 'Storytown gave you Pro. It includes our research study — your AD conversations help us improve the app.';

/** The ask before a gifted user turns the research study off. */
export const PRO_GIFT_STUDY_OFF_ASK = {
    title: 'Turn off the research study?',
    message: 'Your free Pro is part of the research study. Turning the study off ends your Pro today. Nothing you made is deleted; over the Free limits you can\'t add more until you\'re under them.',
    okLabel: 'Turn off and end Pro',
    danger: true,
} as const;

export type GiftEndReason = 'owner' | 'date' | 'study_off' | 'paid';

/** "GMT-05:00" → minutes east of UTC (-300) for `zone` at instant `ms`. */
function zoneOffsetMinutes(ms: number, zone: string): number {
    const name = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' })
        .formatToParts(new Date(ms)).find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
    const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
    return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 0;
}

/** "2027-02-12" → ISO instant of 23:59:59 that day in New York, or null for a bad date. */
export function giftEndOfDay(ymd: string): string | null {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
    if (!m) return null;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const wall = Date.UTC(y, mo - 1, d, 23, 59, 59);
    const check = new Date(wall);
    if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null; // 2027-02-31
    // ponytail: DST flips at 2 am, so the offset at the wall time read as UTC is the offset at 23:59 that day.
    return new Date(wall - zoneOffsetMinutes(wall, PRO_GIFT_TZ) * 60_000).toISOString();
}

/** ISO → "12 Feb 2027" (New York day). */
export function giftDateWords(iso: string): string {
    return new Date(iso).toLocaleDateString('en-GB', { timeZone: PRO_GIFT_TZ, day: 'numeric', month: 'short', year: 'numeric' });
}

/** ISO → "2027-02-12" (New York day) — the date field's value for "Change date". */
export function giftDateField(iso: string): string {
    return new Date(iso).toLocaleDateString('en-CA', { timeZone: PRO_GIFT_TZ });
}

/** A gift is live while its date hasn't passed. (The DB sweep is hourly; the client never waits for it.) */
export function isGiftActive(until: string | null | undefined, now: number = Date.now()): boolean {
    return !!until && new Date(until).getTime() > now;
}

export const GIFT_END_WORDS: Record<GiftEndReason, string> = {
    owner: 'by you',
    date: 'date passed',
    study_off: 'study switched off',
    paid: 'now paying',
};

/** user_tiers columns the owner's gift doors read (service role). */
export interface GiftTierRow {
    id: string;
    tier: string | null;
    pro_storage_gb: number | null;
    research_consent: boolean | null;
    stripe_subscription_id: string | null;
    pro_gift_until: string | null;
    pro_gift_given_at: string | null;
    pro_gift_seen_at: string | null;
    pro_gift_ended_at: string | null;
    pro_gift_end_reason: GiftEndReason | null;
}
export const GIFT_TIER_COLS = 'id, tier, pro_storage_gb, research_consent, stripe_subscription_id, pro_gift_until, pro_gift_given_at, pro_gift_seen_at, pro_gift_ended_at, pro_gift_end_reason';

const isProTier = (t: string | null | undefined) => t === 'pro' || t === 'solo' || t === 'studio';

/** One account as the owner's search shows it. */
export interface ProAccount {
    userId: string;
    email: string | null;
    /** "Free" / "Pro 10 GB, paying" / "Pro 100 GB, given by hand" / "Pro, given until 12 Feb 2027". */
    plan: string;
    studyOn: boolean;
    /** The live gift's end (null = none live). */
    giftUntil: string | null;
    paying: boolean;
    /** Pro set by hand with no gift (e.g. 100 GB for a friend) — Give Pro would lower it, so it's not offered. */
    handGiven: boolean;
}

/** One gift (live or ended) for the owner's gifts list. */
export interface ProGiftRow {
    userId: string;
    email: string | null;
    until: string | null;
    active: boolean;
    givenAt: string;
    endedAt: string | null;
    endReason: GiftEndReason | null;
    studyOn: boolean;
}

export function toProAccount(email: string | null, userId: string, row: GiftTierRow | null, now: number = Date.now()): ProAccount {
    const pro = isProTier(row?.tier);
    // A set gift date means NOT paying: a payment clears the gift (webhook). An ex-subscriber keeps an old
    // stripe_subscription_id on file after cancelling, so the id alone can't mean "paying".
    const paying = pro && !!row?.stripe_subscription_id && !row?.pro_gift_until;
    const giftLive = pro && !paying && isGiftActive(row?.pro_gift_until, now);
    const handGiven = pro && !paying && !row?.pro_gift_until;
    const gb = row?.pro_storage_gb ?? 10;
    const plan = paying ? `Pro ${gb} GB, paying`
        : giftLive ? `Pro, given until ${giftDateWords(row!.pro_gift_until!)}`
        : handGiven ? `Pro ${gb} GB, given by hand`
        : 'Free';
    return { userId, email, plan, studyOn: !!row?.research_consent, giftUntil: giftLive ? row!.pro_gift_until : null, paying, handGiven };
}

export function toProGiftRow(email: string | null, row: GiftTierRow, now: number = Date.now()): ProGiftRow {
    const active = isProTier(row.tier) && isGiftActive(row.pro_gift_until, now);
    // Date passed but the hourly sweep hasn't run yet → shown as ended by date, at that date.
    const lapsed = !active && !!row.pro_gift_until && !row.pro_gift_ended_at;
    return {
        userId: row.id, email, until: row.pro_gift_until, active,
        givenAt: row.pro_gift_given_at ?? '',
        endedAt: lapsed ? row.pro_gift_until : row.pro_gift_ended_at,
        endReason: lapsed ? 'date' : row.pro_gift_end_reason,
        studyOn: !!row.research_consent,
    };
}

/** The gifts list's status words: "Active" / "Ended 3 Mar 2027 — by you". */
export function giftStatusWords(g: Pick<ProGiftRow, 'active' | 'endedAt' | 'endReason'>): string {
    if (g.active) return 'Active';
    const when = g.endedAt ? ` ${giftDateWords(g.endedAt)}` : '';
    return `Ended${when}${g.endReason ? ` — ${GIFT_END_WORDS[g.endReason]}` : ''}`;
}
