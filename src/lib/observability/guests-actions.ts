/* ═══════════════════════════════════════════════════════════════
   guests-actions — the owner's guest-pass actions (KEY-G2).
   ONE ACTION, TWO DOORS: the Guests tab's buttons (src/app/observability/
   GuestsView.tsx) AND the AD's tools (assistant-director/ad-guest-tools.ts)
   call THESE functions. Never a second copy.

   Everything goes to /api/observability/guests (owner-only; anyone else
   gets its plain 404, which here becomes NOT_OWNER — that 404 IS the guard,
   nothing in the browser decides who the owner is).
   Errors: the server's own `error`, word for word. Never "try again".
   A change is read back (the list is re-loaded) before it is called done.
   React-free + store-free: safe to import lazily from an AD tool.
   ═══════════════════════════════════════════════════════════════ */

import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { GUEST_PROVIDERS } from '@/lib/guest-pass-providers';
import { giftDateWords, type ProAccount, type ProGiftRow } from '@/lib/pro-gift';

export const GUESTS_API = '/api/observability/guests';

export interface GuestRow {
    userId: string;
    label: string;
    email: string | null;
    active: boolean;
    budgetCents: number;
    spentCents: number;
    createdAt: string;
    lastUsedAt: string | null;
}
export interface GuestKeyRow { provider: string; masked: string; updatedAt: string }
/** GIVE PRO: `gifts` = every Pro gift (newest first); `giftsError` = why they couldn't be read (shown loud). */
export interface GuestList { guests: GuestRow[]; keys: GuestKeyRow[]; gifts?: ProGiftRow[]; giftsError?: string | null }

/** The guest key providers (ids = guest_keys.provider, studio-bridge/guest-pass.ts), with the makers' own names.
 *  KEY-G1d Part A: re-exported from the ONE list (guest-pass-providers.ts) — every key Settings → Access
 *  offers, not a hand-kept subset of 5. */
export const GUEST_KEY_PROVIDERS = GUEST_PROVIDERS.map((p) => ({ id: p.id, name: p.name }));
export type GuestKeyProvider = (typeof GUEST_KEY_PROVIDERS)[number]['id'];

export const NOT_OWNER = "Guest passes are only open to the StoryTown owner's account (the server answered 404).";

export type Failed = { ok: false; error: string };
export type Done = { ok: true; line: string; list: GuestList };

/** "$12.40" — always two decimals (the table). */
export function money(cents: number): string {
    return `${cents < 0 ? '-' : ''}$${(Math.abs(cents) / 100).toFixed(2)}`;
}
/** "$5" / "$7.50" — the result line ("Added $5 to Guest 2"). */
export function dollars(cents: number): string {
    return cents % 100 === 0 ? `$${cents / 100}` : money(cents);
}
export const guestName = (g: Pick<GuestRow, 'label'>) => g.label?.trim() || 'Guest';
export const providerName = (id: string) => GUEST_KEY_PROVIDERS.find((p) => p.id === id)?.name ?? id;

async function callGuests<T>(init?: { body: Record<string, unknown> }): Promise<({ ok: true } & T) | Failed> {
    let res: Response;
    try {
        const headers = await getAuthHeaders();
        res = await fetch(GUESTS_API, init
            ? { method: 'POST', headers, body: JSON.stringify(init.body), cache: 'no-store' }
            : { headers, cache: 'no-store' });
    } catch (e) {
        return { ok: false, error: `The guest passes could not be reached: ${e instanceof Error ? e.message : String(e)}` };
    }
    if (res.status === 404) return { ok: false, error: NOT_OWNER };
    const body = (await res.json().catch(() => null)) as (T & { ok?: boolean; error?: string }) | null;
    if (!res.ok || !body?.ok) return { ok: false, error: body?.error ?? `The guest passes answered ${res.status} with no reason.` };
    return { ...body, ok: true } as { ok: true } & T;
}

/** GET: every guest + the guest key list (masked only). */
export async function loadGuests(): Promise<({ ok: true } & GuestList) | Failed> {
    const r = await callGuests<GuestList>();
    if (!r.ok) return r;
    return { ok: true, guests: r.guests ?? [], keys: r.keys ?? [], gifts: r.gifts ?? [], giftsError: r.giftsError ?? null };
}

/** Re-load after a change; a failed re-load is a failure (the change can't be checked). */
async function reloadAfter(what: string): Promise<({ ok: true; list: GuestList }) | Failed> {
    const r = await loadGuests();
    if (!r.ok) return { ok: false, error: `${what}, but the list could not be read back: ${r.error}` };
    return { ok: true, list: { guests: r.guests, keys: r.keys, gifts: r.gifts, giftsError: r.giftsError } };
}

/** Raise one guest's budget by `cents`, then read it back. */
export async function addGuestBudget(guest: Pick<GuestRow, 'userId' | 'label' | 'budgetCents'>, cents: number): Promise<Done | Failed> {
    if (!Number.isFinite(cents) || cents <= 0 || Math.round(cents) !== cents) {
        return { ok: false, error: 'The amount must be more than $0.00 (whole cents).' };
    }
    const name = guestName(guest);
    const r = await callGuests<object>({ body: { action: 'addBudget', userId: guest.userId, cents } });
    if (!r.ok) return r;
    const back = await reloadAfter(`The server added ${dollars(cents)} to ${name}`);
    if (!back.ok) return back;
    const now = back.list.guests.find((g) => g.userId === guest.userId);
    if (!now) return { ok: false, error: `The server said yes, but ${name} is no longer in the guest list.` };
    if (now.budgetCents !== guest.budgetCents + cents) {
        return { ok: false, error: `The server said yes, but ${name}'s budget reads ${money(now.budgetCents)} (expected ${money(guest.budgetCents + cents)}).` };
    }
    return { ok: true, line: `Added ${dollars(cents)} to ${name}`, list: back.list };
}

/** Turn one guest on or off, then read it back. (The page and the AD ask first before OFF.) */
export async function setGuestActive(guest: Pick<GuestRow, 'userId' | 'label'>, active: boolean): Promise<Done | Failed> {
    const name = guestName(guest);
    const r = await callGuests<object>({ body: { action: 'setActive', userId: guest.userId, active } });
    if (!r.ok) return r;
    const back = await reloadAfter(`The server turned ${name} ${active ? 'on' : 'off'}`);
    if (!back.ok) return back;
    const now = back.list.guests.find((g) => g.userId === guest.userId);
    if (!now) return { ok: false, error: `The server said yes, but ${name} is no longer in the guest list.` };
    if (now.active !== active) return { ok: false, error: `The server said yes, but ${name} still reads ${now.active ? 'on' : 'off'}.` };
    return { ok: true, line: `${name} turned ${active ? 'on' : 'off'}`, list: back.list };
}

/** Save the guest key for one provider (owner's typing only — no AD door). Only `masked` comes back. */
export async function setGuestKey(provider: string, key: string): Promise<Done | Failed> {
    const k = key.trim();
    const name = providerName(provider);
    if (!k) return { ok: false, error: `Type the ${name} key first.` };
    const r = await callGuests<{ masked?: string }>({ body: { action: 'setKey', provider, key: k } });
    if (!r.ok) return r;
    const back = await reloadAfter(`The server saved the ${name} key`);
    if (!back.ok) return back;
    const row = back.list.keys.find((x) => x.provider === provider);
    if (!row) return { ok: false, error: `The server said yes, but no ${name} key is in the list.` };
    return { ok: true, line: `${name} key saved ${r.masked ?? row.masked}`, list: back.list };
}

/** Remove the guest key for one provider (owner only — no AD door). */
export async function removeGuestKey(provider: string): Promise<Done | Failed> {
    const name = providerName(provider);
    const r = await callGuests<object>({ body: { action: 'removeKey', provider } });
    if (!r.ok) return r;
    const back = await reloadAfter(`The server removed the ${name} key`);
    if (!back.ok) return back;
    if (back.list.keys.some((x) => x.provider === provider)) return { ok: false, error: `The server said yes, but the ${name} key is still in the list.` };
    return { ok: true, line: `${name} key removed`, list: back.list };
}

export type GuestCreated = { ok: true; line: string; list: GuestList; userId: string; existed: boolean; password?: string };

/** KEY-G1d Part C: "Add guest" — owner-typed email only, no AD door (the password
 *  this returns is shown ONCE and never stored/logged by the caller either). */
export async function createGuest(email: string, label?: string): Promise<GuestCreated | Failed> {
    const r = await callGuests<{ userId?: string; label?: string; existed?: boolean; password?: string }>({
        body: { action: 'createGuest', email, label },
    });
    if (!r.ok) return r;
    const back = await reloadAfter(r.existed ? `${email} is now a guest` : `Created a guest account for ${email}`);
    if (!back.ok) return back;
    if (!r.userId) return { ok: false, error: 'The server said yes, but returned no userId.' };
    return {
        ok: true,
        line: r.existed ? `${email} is now a guest (${r.label})` : `Created guest account for ${email} (${r.label})`,
        list: back.list,
        userId: r.userId,
        existed: Boolean(r.existed),
        password: r.password,
    };
}

export type PasswordReset = { ok: true; line: string; userId: string; password: string };

/** KEY-G1d Part C2: new password for an EXISTING guest, returned once. No AD door. */
export async function resetGuestPassword(guest: Pick<GuestRow, 'userId' | 'label'>): Promise<PasswordReset | Failed> {
    const name = guestName(guest);
    const r = await callGuests<{ password?: string }>({ body: { action: 'resetGuestPassword', userId: guest.userId } });
    if (!r.ok) return r;
    if (!r.password) return { ok: false, error: 'The server said yes, but returned no password.' };
    return { ok: true, line: `New password generated for ${name}`, userId: guest.userId, password: r.password };
}

export type GuestDeleted = { ok: true; line: string; list: GuestList; removed: { projects: number; files: number } };

/** KEY-G1d Part D: delete a guest's WHOLE account (destructive — the owner does
 *  this on the page; no AD door). Reads the list back to confirm the guest is gone. */
export async function deleteGuest(guest: Pick<GuestRow, 'userId' | 'label'>): Promise<GuestDeleted | Failed> {
    const name = guestName(guest);
    const r = await callGuests<{ removed?: { projects: number; files: number } }>({ body: { action: 'deleteGuest', userId: guest.userId } });
    if (!r.ok) return r;
    const back = await reloadAfter(`The server deleted ${name}'s account`);
    if (!back.ok) return back;
    if (back.list.guests.some((g) => g.userId === guest.userId)) {
        return { ok: false, error: `The server said yes, but ${name} is still in the guest list.` };
    }
    return { ok: true, line: `Deleted ${name}'s account (removed ${r.removed?.projects ?? 0} project(s), ${r.removed?.files ?? 0} file(s))`, list: back.list, removed: r.removed ?? { projects: 0, files: 0 } };
}

/* ── GIVE PRO (owner 2026-11-18): ONLY the owner, by hand on the Guests page. NO AD door —
   nothing under assistant-director/ may import these (lock: pro-gift-lock.test.ts). ── */

/** Search every account by email (contains, max 25). */
export async function searchAccounts(query: string): Promise<{ ok: true; accounts: ProAccount[] } | Failed> {
    const q = query.trim();
    if (!q) return { ok: false, error: 'Type part of an email to search.' };
    const r = await callGuests<{ accounts?: ProAccount[] }>({ body: { action: 'searchAccounts', query: q } });
    if (!r.ok) return r;
    return { ok: true, accounts: r.accounts ?? [] };
}

export type GiftDone = Done & { account: ProAccount };

/** Give (or re-date) Pro until `ymd` (YYYY-MM-DD). The line is built from the server's READ-BACK row. */
export async function giveProGift(account: Pick<ProAccount, 'userId' | 'email'>, ymd: string): Promise<GiftDone | Failed> {
    if (!ymd) return { ok: false, error: 'Pick the date the gift ends first.' };
    const r = await callGuests<{ account?: ProAccount; changedDate?: boolean }>({ body: { action: 'giveProGift', userId: account.userId, until: ymd } });
    if (!r.ok) return r;
    const a = r.account;
    if (!a?.giftUntil) return { ok: false, error: `The server said yes, but ${account.email ?? 'the account'} reads back with no live gift.` };
    const back = await reloadAfter(`The server gave Pro to ${a.email}`);
    if (!back.ok) return back;
    if (!back.list.gifts?.some((g) => g.userId === a.userId && g.active)) {
        return { ok: false, error: `The server said yes, but ${a.email}'s gift is not in the gifts list as Active.` };
    }
    const study = `study ${a.studyOn ? 'on' : 'off'}`;
    const line = r.changedDate
        ? `${a.email}'s Pro now ends ${giftDateWords(a.giftUntil)} — ${study}`
        : `Gave Pro to ${a.email} until ${giftDateWords(a.giftUntil)} — ${study}`;
    return { ok: true, line, list: back.list, account: a };
}

/** End a live gift today → Free. Nothing they made is deleted. Line from the READ-BACK row. */
export async function endProGift(gift: Pick<ProGiftRow, 'userId' | 'email'>): Promise<GiftDone | Failed> {
    const r = await callGuests<{ account?: ProAccount }>({ body: { action: 'endProGift', userId: gift.userId } });
    if (!r.ok) return r;
    const a = r.account;
    if (!a || a.giftUntil || a.plan !== 'Free') {
        return { ok: false, error: `The server said yes, but ${gift.email ?? 'the account'} reads back as ${a?.plan ?? 'nothing'}.` };
    }
    const back = await reloadAfter(`The server ended ${a.email}'s Pro`);
    if (!back.ok) return back;
    return { ok: true, line: `${a.email} is on ${a.plan} now — Pro ended, study off, nothing they made deleted`, list: back.list, account: a };
}

/** "Guest 2", "guest 2", "2", an e-mail or a user id → that guest, or the plain reason. */
export function findGuest(guests: readonly GuestRow[], words: string): { ok: true; guest: GuestRow } | Failed {
    const w = words.trim().toLowerCase();
    const names = guests.map(guestName).join(', ') || 'none yet';
    if (!w) return { ok: false, error: `Which guest? The guests are: ${names}.` };
    const num = /^(?:guest\s*)?#?(\d+)$/.exec(w)?.[1];
    const hits = guests.filter((g) =>
        g.userId.toLowerCase() === w
        || guestName(g).toLowerCase() === w
        || (g.email ?? '').toLowerCase() === w
        || (num !== undefined && guestName(g).toLowerCase() === `guest ${num}`));
    if (hits.length === 1) return { ok: true, guest: hits[0] };
    if (hits.length > 1) return { ok: false, error: `More than one guest matches "${words}" (${hits.map((g) => `${guestName(g)} ${g.email ?? ''}`.trim()).join('; ')}). Which one? Use the e-mail.` };
    return { ok: false, error: `No guest called "${words}". The guests are: ${names}.` };
}
