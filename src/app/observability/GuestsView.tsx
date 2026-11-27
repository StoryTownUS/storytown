'use client';

/* ═══════════════════════════════════════════════════════════════
   GuestsView — the Guests tab of /observability (KEY-G2, owner only).
   "Add guest" (KEY-G2d), then one line per guest (budget, used, left, last
   used, On/Off, add money, New password, Delete) and the guest AI keys below
   (one row per key that IS set + ONE "Add a key" line).
   Every button calls the SAME function the AD's guest tools call
   (src/lib/observability/guests-actions.ts).
   Every action → ONE loud result line (the server's exact error when it
   says no) → the list is re-loaded. Turning a guest OFF, removing a key,
   a new password and deleting a guest ask first in StoryTown's own box
   (askConfirm), never window.confirm.
   A typed key is cleared from its field the moment Save is pressed; only
   the server's masked "••••a1b2" is ever shown.
   A new guest password is shown ONCE (the secret line) until ×: it lives
   only in that line's state — never localStorage, the URL or the console.
   GIVE PRO (owner 2026-11-18, owner by hand only — NO AD door): search every
   account by email → Give Pro (date field + ask first) → the gifts list
   (Change date, End Pro — ask first, danger). Lines come from the read-back.
   DaVinci-minimal: plain text + numbers, text buttons, no boxes/switches.
   ═══════════════════════════════════════════════════════════════ */

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { askConfirm } from '@/components/ui/confirm-host';
import {
    addGuestBudget, createGuest, deleteGuest, guestName, GUEST_KEY_PROVIDERS, loadGuests, money, providerName,
    removeGuestKey, resetGuestPassword, setGuestActive, setGuestKey,
    searchAccounts, giveProGift, endProGift,
    type Done, type Failed, type GuestKeyRow, type GuestList, type GuestRow,
} from '@/lib/observability/guests-actions';
import { when } from './ConversationsView';
import { PRO_GIFT_STORAGE_GB } from '@/lib/plans';
import { giftDateField, giftDateWords, giftEndOfDay, giftStatusWords, type ProAccount, type ProGiftRow } from '@/lib/pro-gift';

const link = 'text-muted-foreground hover:text-foreground disabled:opacity-40';
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });

function Head({ children }: { children: ReactNode }) {
    return <h2 className="mt-6 mb-2 text-[10px] font-medium uppercase tracking-[0.05em] text-muted-foreground">{children}</h2>;
}

/** Ask first before turning a guest OFF (red "Turn off"); ON just goes. Same function as the AD's setGuestOn. */
export async function toggleGuest(g: GuestRow): Promise<Done | Failed | null> {
    if (g.active) {
        const yes = await askConfirm({
            title: `Turn off ${guestName(g)}?`,
            message: `${guestName(g)} can't use the AI on StoryTown until you turn them back on. Their work stays.`,
            okLabel: 'Turn off',
            danger: true,
        });
        if (!yes) return null;
    }
    return setGuestActive(g, !g.active);
}

/** The set keys (A→Z by the maker's name) and the providers NOT set yet (A→Z) — the "Add a key" picker. */
export function guestKeyRows(keys: readonly GuestKeyRow[]) {
    const set = keys.map((k) => ({ id: k.provider, name: providerName(k.provider), masked: k.masked })).sort(byName);
    const unset = GUEST_KEY_PROVIDERS.filter((p) => !keys.some((k) => k.provider === p.id)).sort(byName);
    return { set, unset };
}

/** Give (or re-date) Pro — ask first. Same function the page's two buttons use. */
export async function askGivePro(a: Pick<ProAccount, 'userId' | 'email'>, ymd: string, changing: boolean) {
    const end = ymd ? giftEndOfDay(ymd) : null;
    if (!end) return { ok: false as const, error: `Pick the date ${a.email ?? 'their'} Pro ends first.` };
    const yes = await askConfirm(changing
        ? { message: `Change ${a.email}'s Pro to end ${giftDateWords(end)}?`, okLabel: 'Change date' }
        : {
            message: `Give ${a.email} Pro ${PRO_GIFT_STORAGE_GB} GB until ${giftDateWords(end)}? This also turns on their research study: their AD conversations are recorded.`,
            okLabel: 'Give Pro',
        });
    return yes ? giveProGift(a, ymd) : null;
}

/** End a gift today — ask first (danger). */
export async function askEndPro(g: Pick<ProGiftRow, 'userId' | 'email'>) {
    const yes = await askConfirm({
        message: `${g.email} goes back to Free today and their research study turns off. Nothing they made is deleted; over the Free limits they can't add more until they're under them or buy Pro.`,
        okLabel: 'End Pro',
        danger: true,
    });
    return yes ? endProGift(g) : null;
}

/** Why Give Pro is not offered for this account ('' = offered). */
const giveBlocked = (a: ProAccount) => a.paying ? 'Already paying for Pro' : a.handGiven ? 'Pro given by hand — left as is' : '';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A once-only password line (new guest or New password). Gone from state when dismissed. */
type Secret = { name: string; email: string; password: string; copied: boolean };

/** What one action may hand back: the plain list actions, plus createGuest / resetGuestPassword / deleteGuest. */
type Outcome = { ok: true; line: string; list?: GuestList } | Failed | null;

export function GuestsView({ onOpenGuest }: { onOpenGuest?: (guest: GuestRow) => void }) {
    const [list, setList] = useState<GuestList | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [line, setLine] = useState<{ text: string; bad: boolean } | null>(null);
    const [busy, setBusy] = useState(false);
    const [addField, setAddField] = useState<Record<string, string>>({});
    const [keyField, setKeyField] = useState<Record<string, string>>({});
    const [newEmail, setNewEmail] = useState('');
    const [newLabel, setNewLabel] = useState('');
    const [secret, setSecret] = useState<Secret | null>(null);
    const [pickProvider, setPickProvider] = useState('');
    const [pickKey, setPickKey] = useState('');
    const [findWords, setFindWords] = useState('');
    const [found, setFound] = useState<ProAccount[] | null>(null);
    const [giftDate, setGiftDate] = useState<Record<string, string>>({});

    const refresh = useCallback(async () => {
        const r = await loadGuests();
        if (r.ok) { setList({ guests: r.guests, keys: r.keys, gifts: r.gifts, giftsError: r.giftsError }); setLoadError(null); } else setLoadError(r.error);
    }, []);
    useEffect(() => { void refresh(); }, [refresh]);

    /** Run one action: one loud line (none when `line` is ''), then the re-loaded list (the action's own read-back,
     *  or a fresh load). Returns whether it went through. */
    const act = async (work: () => Promise<Outcome>): Promise<boolean> => {
        setBusy(true);
        try {
            const r = await work();
            if (r === null) return false; // "Cancel" in the ask box: nothing happened, nothing to say
            if (r.ok) {
                setLine(r.line ? { text: r.line, bad: false } : null);
                if (r.list) { setList(r.list); setLoadError(null); } else await refresh();
                return true;
            }
            setLine({ text: r.error, bad: true });
            await refresh();
            return false;
        } catch (e) {
            setLine({ text: `That did not go through: ${e instanceof Error ? e.message : String(e)}`, bad: true });
            return false;
        } finally {
            setBusy(false);
        }
    };

    const addTyped = (g: GuestRow) => {
        const raw = (addField[g.userId] ?? '').trim();
        const cents = Math.round(Number(raw) * 100);
        if (!raw || !Number.isFinite(cents) || cents <= 0) {
            setLine({ text: `Type an amount in dollars to add to ${guestName(g)} (for example 10).`, bad: true });
            return;
        }
        setAddField((f) => ({ ...f, [g.userId]: '' }));
        void act(() => addGuestBudget(g, cents));
    };

    const saveKey = (provider: string) => {
        const key = keyField[provider] ?? '';
        setKeyField((f) => ({ ...f, [provider]: '' })); // gone from the page at once, before the server answers
        void act(() => setGuestKey(provider, key));
    };

    const saveNewKey = () => {
        const key = pickKey;
        setPickKey(''); // gone from the page at once, before the server answers (also when it refuses)
        if (!pickProvider) {
            setLine({ text: 'Pick which key it is first (the list after "Add a key").', bad: true });
            return;
        }
        const provider = pickProvider;
        void act(() => setGuestKey(provider, key)).then((ok) => { if (ok) setPickProvider(''); });
    };

    const removeKey = (provider: string, name: string) => void act(async () => {
        const yes = await askConfirm({ message: `Remove the guests' ${name} key? Guests can't use ${name} until you set a new one.`, okLabel: 'Remove', danger: true });
        return yes ? removeGuestKey(provider) : null;
    });

    const addGuest = () => {
        const email = newEmail.trim();
        const label = newLabel.trim();
        if (!email) { setLine({ text: "Type the guest's email first.", bad: true }); return; }
        void act(async (): Promise<Outcome> => {
            const r = await createGuest(email, label || undefined);
            if (!r.ok) return r;
            setNewEmail('');
            setNewLabel('');
            if (r.existed) {
                return { ok: true, line: `${email} was already a StoryTown account. It is now a guest pass (they keep their own password).`, list: r.list };
            }
            if (!r.password) {
                return { ok: false, error: `The account for ${email} was made, but the server sent no password. Use "New password" on their line.` };
            }
            const made = r.list.guests.find((g) => g.userId === r.userId);
            setSecret({ name: made ? guestName(made) : label || 'Guest', email, password: r.password, copied: false });
            return { ok: true, line: '', list: r.list };
        });
    };

    const newPassword = (g: GuestRow) => void act(async (): Promise<Outcome> => {
        const yes = await askConfirm({ title: `Make a new password for ${guestName(g)}?`, message: 'Their old password stops working.', okLabel: 'Make new password' });
        if (!yes) return null;
        const r = await resetGuestPassword(g);
        if (!r.ok) return r;
        setSecret({ name: guestName(g), email: g.email ?? '', password: r.password, copied: false });
        return { ok: true, line: '' };
    });

    const removeGuest = (g: GuestRow) => void act(async (): Promise<Outcome> => {
        const name = guestName(g);
        const yes = await askConfirm({
            title: `Delete ${name}?`,
            message: `Delete ${name} (${g.email ?? 'no email'})? Their account, projects and files are removed for good. Their spending record stays.`,
            okLabel: 'Delete account',
            danger: true,
        });
        if (!yes) return null;
        const r = await deleteGuest(g);
        if (!r.ok) return r;
        return { ok: true, line: `${name} deleted · ${plural(r.removed.projects, 'project')}, ${plural(r.removed.files, 'file')} removed`, list: r.list };
    });

    const search = () => void act(async (): Promise<Outcome> => {
        const r = await searchAccounts(findWords);
        if (!r.ok) return r;
        setFound(r.accounts);
        return { ok: true, line: r.accounts.length ? '' : `No account's email contains "${findWords.trim()}".` };
    });

    /** `current` = the live gift's end (Change date) — the field starts on it. */
    const give = (a: Pick<ProAccount, 'userId' | 'email'>, current: string | null) => void act(async (): Promise<Outcome> => {
        const r = await askGivePro(a, giftDate[a.userId] ?? (current ? giftDateField(current) : ''), !!current);
        if (r?.ok) {
            setFound((rows) => rows?.map((x) => (x.userId === a.userId ? r.account : x)) ?? rows);
            setGiftDate((d) => ({ ...d, [a.userId]: '' }));
        }
        return r;
    });

    const endGift = (g: ProGiftRow) => void act(async (): Promise<Outcome> => {
        const r = await askEndPro(g);
        if (r?.ok) setFound((rows) => rows?.map((x) => (x.userId === g.userId ? r.account : x)) ?? rows);
        return r;
    });

    const dateField = (userId: string, email: string | null, current?: string | null) => (
        <Input
            data-testid="gift-date"
            aria-label={`Date ${email ?? 'their'} Pro ends`}
            type="date" size="xs"
            className="obs-field w-36 px-1"
            min={giftDateField(new Date().toISOString())}
            value={giftDate[userId] ?? (current ? giftDateField(current) : '')}
            onChange={(e) => setGiftDate((d) => ({ ...d, [userId]: e.target.value }))}
        />
    );

    const copySecret = async () => {
        if (!secret) return;
        try {
            await navigator.clipboard.writeText(secret.password);
            setSecret((s) => (s ? { ...s, copied: true } : s));
        } catch (e) {
            setLine({ text: `Could not copy the password (${e instanceof Error ? e.message : String(e)}). Select it and copy it by hand.`, bad: true });
        }
    };

    if (!list && !loadError) return <p className="text-[13px] text-muted-foreground">Loading…</p>;

    const keyRows = list ? guestKeyRows(list.keys) : null;

    return (
        <section data-testid="guests" className="text-[13px]">
            {line && <p data-testid="guests-line" role="status" className={`mb-3 ${line.bad ? 'text-[#f3a3a3]' : 'text-foreground'}`}>{line.text}</p>}
            {loadError && <p data-testid="guests-error" className="mb-3 text-[#f3a3a3]">{loadError}</p>}

            {secret && (
                <div className="mb-3">
                    <p data-testid="guest-secret" className="flex flex-wrap items-center gap-x-3">
                        <span>{secret.name} · {secret.email} · password</span>
                        <span className="font-mono tabular-nums select-all">{secret.password}</span>
                        <button type="button" data-testid="guest-secret-copy" className={link} onClick={() => void copySecret()}>{secret.copied ? 'copied' : 'Copy'}</button>
                        <button type="button" data-testid="guest-secret-dismiss" aria-label="Hide the password" className={link} onClick={() => setSecret(null)}>×</button>
                    </p>
                    <p data-testid="guest-secret-note" className="text-[12px] text-muted-foreground">Shown once. Send it to them; they sign in with this email and password.</p>
                </div>
            )}

            {list && (
                <div data-testid="new-guest-row" className="mb-3 flex items-center gap-3">
                    <span className="text-muted-foreground">Add guest</span>
                    <Input
                        data-testid="new-guest-email"
                        aria-label="New guest's email"
                        type="email" autoComplete="off" spellCheck={false} size="xs"
                        className="obs-field w-56 px-1"
                        placeholder="email"
                        value={newEmail}
                        onChange={(e) => setNewEmail(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') addGuest(); }}
                    />
                    <Input
                        data-testid="new-guest-label"
                        aria-label="New guest's name (optional)"
                        type="text" autoComplete="off" size="xs"
                        className="obs-field w-28 px-1"
                        placeholder="Guest 6"
                        value={newLabel}
                        onChange={(e) => setNewLabel(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') addGuest(); }}
                    />
                    <button type="button" data-testid="new-guest-add" disabled={busy} className={link} onClick={addGuest}>Add</button>
                </div>
            )}

            {list && (list.guests.length === 0 ? (
                <p className="text-muted-foreground">No guests yet.</p>
            ) : (
                <Table data-testid="guests-list">
                    <TableHeader>
                        <TableRow className="obs-row hover:bg-transparent">
                            <TableHead>Guest</TableHead>
                            <TableHead>Email</TableHead>
                            <TableHead className="text-right">Used</TableHead>
                            <TableHead className="text-right">Budget</TableHead>
                            <TableHead className="text-right">Left</TableHead>
                            <TableHead>Last used</TableHead>
                            <TableHead>On/Off</TableHead>
                            <TableHead />
                            <TableHead />
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {list.guests.map((g) => (
                            <TableRow key={g.userId} data-testid="guest-row" className="obs-row hover:bg-transparent">
                                <TableCell>
                                    <button type="button" className="hover:underline" title="Show this guest's conversations" onClick={() => onOpenGuest?.(g)}>{guestName(g)}</button>
                                </TableCell>
                                <TableCell className="text-muted-foreground">{g.email ?? '—'}</TableCell>
                                <TableCell className="text-right tabular-nums">{money(g.spentCents)} of {money(g.budgetCents)}</TableCell>
                                <TableCell className="text-right tabular-nums">{money(g.budgetCents)}</TableCell>
                                <TableCell className="text-right tabular-nums">{money(g.budgetCents - g.spentCents)}</TableCell>
                                <TableCell className="text-muted-foreground">{g.lastUsedAt ? when(g.lastUsedAt) : 'never'}</TableCell>
                                <TableCell>
                                    <button
                                        type="button"
                                        data-testid="guest-onoff"
                                        disabled={busy}
                                        aria-label={g.active ? `${guestName(g)} is on. Turn off` : `${guestName(g)} is off. Turn on`}
                                        className={g.active ? 'text-foreground hover:underline disabled:opacity-40' : 'text-[#f3a3a3] hover:underline disabled:opacity-40'}
                                        onClick={() => void act(() => toggleGuest(g))}
                                    >
                                        {g.active ? 'On' : 'Off'}
                                    </button>
                                </TableCell>
                                <TableCell>
                                    <span className="flex items-center gap-3 whitespace-nowrap">
                                        <button type="button" data-testid="guest-add5" disabled={busy} className={link} onClick={() => void act(() => addGuestBudget(g, 500))}>+ $5</button>
                                        <button type="button" data-testid="guest-add20" disabled={busy} className={link} onClick={() => void act(() => addGuestBudget(g, 2000))}>+ $20</button>
                                        <span className="text-muted-foreground">Add $</span>
                                        <Input
                                            data-testid="guest-add-field"
                                            aria-label={`Dollars to add to ${guestName(g)}`}
                                            type="number" min="0" step="1" inputMode="decimal" size="xs"
                                            className="obs-field w-16 px-1"
                                            placeholder="0"
                                            value={addField[g.userId] ?? ''}
                                            onChange={(e) => setAddField((f) => ({ ...f, [g.userId]: e.target.value }))}
                                            onKeyDown={(e) => { if (e.key === 'Enter') addTyped(g); }}
                                        />
                                        <button type="button" data-testid="guest-add" disabled={busy} className={link} onClick={() => addTyped(g)}>Add</button>
                                    </span>
                                </TableCell>
                                <TableCell>
                                    <span className="flex items-center gap-3 whitespace-nowrap">
                                        <button type="button" data-testid="guest-new-password" disabled={busy} className={link} onClick={() => newPassword(g)}>New password</button>
                                        <button type="button" data-testid="guest-delete" disabled={busy} className={link} onClick={() => removeGuest(g)}>Delete</button>
                                    </span>
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            ))}

            {list && (
                <>
                    <Head>Give Pro</Head>
                    <p className="mb-2 text-[12px] text-muted-foreground">Pro {PRO_GIFT_STORAGE_GB} GB until a date you pick. It turns on their research study; turning the study off ends it.</p>
                    <div data-testid="gift-search-row" className="mb-3 flex items-center gap-3">
                        <Input
                            data-testid="gift-search"
                            aria-label="Search accounts by email"
                            type="text" autoComplete="off" spellCheck={false} size="xs"
                            className="obs-field w-56 px-1"
                            placeholder="email"
                            value={findWords}
                            onChange={(e) => setFindWords(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') search(); }}
                        />
                        <button type="button" data-testid="gift-search-go" disabled={busy} className={link} onClick={search}>Search</button>
                    </div>
                    {found && found.length > 0 && (
                        <Table data-testid="gift-accounts">
                            <TableBody>
                                {found.map((a) => {
                                    const blocked = giveBlocked(a);
                                    return (
                                        <TableRow key={a.userId} data-testid="gift-account-row" className="obs-row hover:bg-transparent">
                                            <TableCell>{a.email ?? '—'}</TableCell>
                                            <TableCell className="text-muted-foreground">{a.plan}</TableCell>
                                            <TableCell className="text-muted-foreground">study {a.studyOn ? 'on' : 'off'}</TableCell>
                                            <TableCell>
                                                {blocked ? (
                                                    <span className="flex items-center gap-3 whitespace-nowrap">
                                                        <button type="button" data-testid="gift-give" disabled title={blocked} className={link}>Give Pro</button>
                                                        <span className="text-muted-foreground">{blocked}</span>
                                                    </span>
                                                ) : (
                                                    <span className="flex items-center gap-3 whitespace-nowrap">
                                                        {dateField(a.userId, a.email, a.giftUntil)}
                                                        <button type="button" data-testid="gift-give" disabled={busy} className={link} onClick={() => give(a, a.giftUntil)}>
                                                            {a.giftUntil ? 'Change date' : 'Give Pro'}
                                                        </button>
                                                    </span>
                                                )}
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    )}
                    {list.giftsError && <p data-testid="gifts-error" className="mt-3 text-[#f3a3a3]">{list.giftsError}</p>}
                    {(list.gifts ?? []).length > 0 && (
                        <Table data-testid="gifts-list" className="mt-3">
                            <TableHeader>
                                <TableRow className="obs-row hover:bg-transparent">
                                    <TableHead>Gift to</TableHead>
                                    <TableHead>Until</TableHead>
                                    <TableHead>Study</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead />
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {(list.gifts ?? []).map((g) => (
                                    <TableRow key={g.userId} data-testid="gift-row" className="obs-row hover:bg-transparent">
                                        <TableCell>{g.email ?? '—'}</TableCell>
                                        <TableCell className="tabular-nums">{g.until ? giftDateWords(g.until) : '—'}</TableCell>
                                        <TableCell className="text-muted-foreground">{g.studyOn ? 'on' : 'off'}</TableCell>
                                        <TableCell data-testid="gift-status" className={g.active ? 'text-foreground' : 'text-muted-foreground'}>{giftStatusWords(g)}</TableCell>
                                        <TableCell>
                                            {g.active && (
                                                <span className="flex items-center gap-3 whitespace-nowrap">
                                                    {dateField(g.userId, g.email, g.until)}
                                                    <button type="button" data-testid="gift-change-date" disabled={busy} className={link} onClick={() => give(g, g.until)}>Change date</button>
                                                    <button type="button" data-testid="gift-end" disabled={busy} className={link} onClick={() => endGift(g)}>End Pro</button>
                                                </span>
                                            )}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </>
            )}

            {list && keyRows && (
                <>
                    <Head>Guest AI keys</Head>
                    <p className="mb-2 text-[12px] text-muted-foreground">Guests use these keys (never their own). A saved key is never shown again: only its last 4 characters.</p>
                    {keyRows.set.length > 0 && (
                        <Table data-testid="guest-keys">
                            <TableBody>
                                {keyRows.set.map((p) => (
                                    <TableRow key={p.id} data-testid="guest-key-row" className="obs-row hover:bg-transparent">
                                        <TableCell className="w-[160px]">{p.name}</TableCell>
                                        <TableCell className="w-[110px] tabular-nums text-muted-foreground" data-testid={`guest-key-${p.id}`}>{p.masked}</TableCell>
                                        <TableCell>
                                            <span className="flex items-center gap-3">
                                                <Input
                                                    data-testid={`guest-key-field-${p.id}`}
                                                    aria-label={`New ${p.name} key`}
                                                    type="password" autoComplete="new-password" spellCheck={false} size="xs"
                                                    className="obs-field w-64 px-1"
                                                    placeholder="paste key"
                                                    value={keyField[p.id] ?? ''}
                                                    onChange={(e) => setKeyField((f) => ({ ...f, [p.id]: e.target.value }))}
                                                    onKeyDown={(e) => { if (e.key === 'Enter') saveKey(p.id); }}
                                                />
                                                <button type="button" data-testid={`guest-key-save-${p.id}`} disabled={busy} className={link} onClick={() => saveKey(p.id)}>Save</button>
                                                <button type="button" data-testid={`guest-key-remove-${p.id}`} disabled={busy} className={link} onClick={() => removeKey(p.id, p.name)}>Remove</button>
                                            </span>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                    {keyRows.unset.length === 0 ? (
                        <p data-testid="guest-key-add-row" className="mt-3 text-muted-foreground">Every key is set.</p>
                    ) : (
                        <div data-testid="guest-key-add-row" className="mt-3 flex items-center gap-3">
                            <span className="text-muted-foreground">Add a key</span>
                            <Select value={pickProvider} onValueChange={setPickProvider}>
                                <SelectTrigger data-testid="guest-key-pick" aria-label="Which key" variant="outline" className="h-6 min-w-40 text-[13px]">
                                    <SelectValue placeholder="provider" />
                                </SelectTrigger>
                                <SelectContent position="popper">
                                    {keyRows.unset.map((p) => (
                                        <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <Input
                                data-testid="guest-key-add-field"
                                aria-label="New key"
                                type="password" autoComplete="new-password" spellCheck={false} size="xs"
                                className="obs-field w-64 px-1"
                                placeholder="paste key"
                                value={pickKey}
                                onChange={(e) => setPickKey(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter') saveNewKey(); }}
                            />
                            <button type="button" data-testid="guest-key-add-save" disabled={busy} className={link} onClick={saveNewKey}>Save</button>
                        </div>
                    )}
                </>
            )}
        </section>
    );
}
