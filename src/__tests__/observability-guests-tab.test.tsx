// @vitest-environment jsdom
/* KEY-G2 · Guests tab on /observability + the AD's guest tools.
   A fake /api/observability/guests (fetch mocked) holds the state, so every
   button's POST and the re-load after it are real round trips through
   lib/observability/guests-actions (the SAME functions the AD tools call). */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
    asks: [] as { title?: string; message: string; okLabel?: string; danger?: boolean }[],
    answer: true,
}));
vi.mock('@/components/ui/confirm-host', () => ({
    askConfirm: vi.fn(async (o: { title?: string; message: string; okLabel?: string; danger?: boolean }) => { h.asks.push(o); return h.answer; }),
}));
/* The house Select (Radix) can't open in jsdom: a small stand-in with the SAME props the Guests tab uses
   (value / onValueChange / SelectContent position / SelectItem value) so the picker's wiring is what's tested. */
vi.mock('@/components/ui/select', async () => {
    const React = await import('react');
    const Pick = React.createContext<(v: string) => void>(() => {});
    type P = { children?: React.ReactNode; value?: string; onValueChange?: (v: string) => void; position?: string; placeholder?: string; 'data-testid'?: string };
    return {
        Select: ({ value, onValueChange, children }: P) => React.createElement(Pick.Provider, { value: onValueChange ?? (() => {}) },
            React.createElement('div', { 'data-testid': 'fake-select', 'data-value': value }, children)),
        SelectTrigger: ({ children, ...p }: P) => React.createElement('div', { 'data-testid': p['data-testid'] }, children),
        SelectValue: ({ placeholder }: P) => React.createElement('span', null, placeholder),
        SelectContent: ({ position, children }: P) => React.createElement('div', { 'data-testid': 'fake-select-content', 'data-position': position }, children),
        SelectItem: function Item({ value, children }: P) {
            const pick = React.useContext(Pick);
            return React.createElement('button', { type: 'button', 'data-testid': 'fake-select-item', 'data-value': value, onClick: () => pick(value!) }, children);
        },
    };
});
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json', Authorization: 'Bearer t' }) }));

import { leftTone, GuestsView } from '@/app/observability/GuestsView';
import { conversationListUrl } from '@/app/observability/ConversationsTab';
import { findGuest, type GuestRow } from '@/lib/observability/guests-actions';
import { GUEST_PROVIDERS } from '@/lib/guest-pass-providers';
import { AD_TOOLS, getADTool, toolsFor, MORE_TOOLS_KEY } from '@/lib/assistant-director/ad-tools';
import { AD_GUEST_TOOLS } from '@/lib/assistant-director/ad-guest-tools';
import { AD_PAGES } from '@/lib/assistant-director/ad-areas';
import { SELF_CHECKED } from '@/lib/assistant-director/ad-change-check';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';
import { NO_SPEND_ASK_FIRST } from '@/lib/assistant-director/ad-budget';

const G2 = '22222222-2222-4222-8222-222222222222';
const G3 = '33333333-3333-4333-8333-333333333333';
const G5 = '55555555-5555-4555-8555-555555555555';
const G6 = '66666666-6666-4666-8666-666666666666';
const PASSWORD = 'Kq7mT2vWx9pR4hNs';
const PASSWORD2 = 'Zz9yX8wV7uT6sR5q';
const SECRET = 'sk-or-THIS-IS-A-SECRET-a1b2';

let server: { guests: GuestRow[]; keys: { provider: string; masked: string; updatedAt: string }[] };
let posts: Record<string, unknown>[];
let refuse: string | null;
let status404: boolean;

function resetServer() {
    server = {
        guests: [
            { userId: G2, label: 'Guest 2', email: 'two@example.com', active: true, budgetCents: 2000, spentCents: 1240, createdAt: '2026-11-05T10:00:00Z', lastUsedAt: '2026-11-05T18:30:00Z' },
            { userId: G3, label: 'Guest 3', email: 'three@example.com', active: false, budgetCents: 500, spentCents: 0, createdAt: '2026-11-05T11:00:00Z', lastUsedAt: null },
        ],
        keys: [{ provider: 'fal', masked: '••••f00d', updatedAt: '2026-11-05T12:00:00Z' }],
    };
    posts = [];
    refuse = null;
    status404 = false;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function fakeFetch(_url: string, init?: RequestInit): Promise<Response> {
    if (status404) return Promise.resolve(new Response('Not found', { status: 404 }));
    if (!init?.method || init.method === 'GET') return Promise.resolve(json(200, { ok: true, guests: structuredClone(server.guests), keys: structuredClone(server.keys) }));
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    posts.push(body);
    if (refuse) return Promise.resolve(json(400, { ok: false, error: refuse }));
    const g = server.guests.find((x) => x.userId === body.userId);
    switch (body.action) {
        case 'addBudget': g!.budgetCents += Number(body.cents); return Promise.resolve(json(200, { ok: true }));
        case 'setActive': g!.active = Boolean(body.active); return Promise.resolve(json(200, { ok: true }));
        case 'setKey': {
            const masked = `••••${String(body.key).slice(-4)}`;
            server.keys = [...server.keys.filter((k) => k.provider !== body.provider), { provider: String(body.provider), masked, updatedAt: 'now' }];
            return Promise.resolve(json(200, { ok: true, masked }));
        }
        case 'removeKey': server.keys = server.keys.filter((k) => k.provider !== body.provider); return Promise.resolve(json(200, { ok: true }));
        case 'createGuest': {
            const email = String(body.email);
            const label = typeof body.label === 'string' && body.label ? body.label : `Guest ${server.guests.length + 4}`;
            const existed = email === 'old@example.com';
            const userId = existed ? G5 : G6;
            server.guests.push({ userId, label, email, active: true, budgetCents: 2000, spentCents: 0, createdAt: 'now', lastUsedAt: null });
            return Promise.resolve(json(200, existed ? { ok: true, userId, label, existed: true } : { ok: true, userId, label, existed: false, password: PASSWORD }));
        }
        case 'resetGuestPassword': return Promise.resolve(json(200, { ok: true, userId: body.userId, password: PASSWORD2 }));
        case 'deleteGuest': server.guests = server.guests.filter((x) => x.userId !== body.userId); return Promise.resolve(json(200, { ok: true, removed: { projects: 2, files: 14 } }));
    }
    return Promise.resolve(json(400, { ok: false, error: 'unknown action' }));
}

let host: HTMLDivElement;
let root: Root;
const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const q = (sel: string) => host.querySelector(sel) as HTMLElement | null;
const qa = (sel: string) => [...host.querySelectorAll(sel)] as HTMLElement[];
const click = async (el: HTMLElement | null) => { expect(el).toBeTruthy(); await act(async () => { el!.click(); }); await flush(); };
function type(el: HTMLElement | null, value: string) {
    const input = el as HTMLInputElement;
    const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
    act(() => { set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
}
const resultLine = () => q('[data-testid="guests-line"]')?.textContent ?? '';

async function mount(onOpenGuest?: (g: GuestRow) => void) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root.render(<GuestsView onOpenGuest={onOpenGuest} />); });
    await flush();
}

beforeEach(() => {
    resetServer();
    h.asks = [];
    h.answer = true;
    vi.stubGlobal('fetch', vi.fn(fakeFetch));
});
afterEach(() => {
    act(() => root?.unmount());
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
});

describe('Guests tab: the list', () => {
    it('renders one line per guest (money plain) and one line per key provider (masked or "not set")', async () => {
        await mount();
        const rows = qa('[data-testid="guest-row"]');
        expect(rows).toHaveLength(2);
        expect(rows[0].textContent).toContain('Guest 2');
        expect(rows[0].textContent).toContain('two@example.com');
        expect(rows[0].textContent).toContain('$12.40 of $20.00');
        expect(rows[0].textContent).toContain('$7.60'); // left
        expect(rows[0].textContent).toContain('On');
        expect(rows[1].textContent).toContain('never');
        expect(rows[1].querySelector('[data-testid="guest-onoff"]')!.textContent).toBe('Off');
        // KEY-G2d: one row per key that IS set (not ~23 rows), then ONE "Add a key" line
        const keys = qa('[data-testid="guest-key-row"]').map((r) => r.textContent);
        expect(keys).toHaveLength(1);
        expect(keys[0]).toContain('fal.ai');
        expect(q('[data-testid="guest-key-fal"]')!.textContent).toBe('••••f00d');
        expect(q('[data-testid="guest-key-openrouter"]')).toBeNull();
        expect(q('[data-testid="guest-key-add-row"]')!.textContent).toContain('Add a key');
    });

    it('a 404 (not the owner) says so plainly, never a blank page', async () => {
        status404 = true;
        await mount();
        expect(q('[data-testid="guests-error"]')!.textContent).toMatch(/only open to the StoryTown owner/);
    });

    it("clicking a guest's name hands that guest to the page (→ Conversations, only them)", async () => {
        const opened: GuestRow[] = [];
        await mount((g) => opened.push(g));
        await click(qa('[data-testid="guest-row"]')[0].querySelector('button'));
        expect(opened.map((g) => g.userId)).toEqual([G2]);
        expect(conversationListUrl('7d', G2)).toBe(`/api/observability/conversations?range=7d&user=${G2}`);
        expect(conversationListUrl('7d', null)).toBe('/api/observability/conversations?range=7d');
    });
});

describe('Guests tab: budget', () => {
    it('+ $5, + $20 and "Add $" post addBudget with the right cents, say so loudly, and re-load', async () => {
        await mount();
        const row = () => qa('[data-testid="guest-row"]')[0];
        await click(row().querySelector('[data-testid="guest-add5"]') as HTMLElement);
        expect(posts.at(-1)).toEqual({ action: 'addBudget', userId: G2, cents: 500 });
        expect(resultLine()).toBe('Added $5 to Guest 2');
        expect(row().textContent).toContain('$12.40 of $25.00');
        await click(row().querySelector('[data-testid="guest-add20"]') as HTMLElement);
        expect(posts.at(-1)).toEqual({ action: 'addBudget', userId: G2, cents: 2000 });
        expect(resultLine()).toBe('Added $20 to Guest 2');
        type(row().querySelector('[data-testid="guest-add-field"]') as HTMLElement, '7.5');
        await click(row().querySelector('[data-testid="guest-add"]') as HTMLElement);
        expect(posts.at(-1)).toEqual({ action: 'addBudget', userId: G2, cents: 750 });
        expect(resultLine()).toBe('Added $7.50 to Guest 2');
        expect(row().textContent).toContain('$12.40 of $52.50');
        expect((row().querySelector('[data-testid="guest-add-field"]') as HTMLInputElement).value).toBe('');
    });

    it("the server's refusal is shown word for word (never a generic error)", async () => {
        await mount();
        refuse = 'A guest budget cannot go above $200.00.';
        await click(qa('[data-testid="guest-add20"]')[0]);
        expect(resultLine()).toBe('A guest budget cannot go above $200.00.');
    });

    it('an empty "Add $" field posts nothing and says what to type', async () => {
        await mount();
        await click(qa('[data-testid="guest-add"]')[0]);
        expect(posts).toEqual([]);
        expect(resultLine()).toMatch(/Type an amount in dollars to add to Guest 2/);
    });
});

describe('Guests tab: readable (OBS-READ)', () => {
    it('summary tiles = the guest list numbers; Left is coloured by what is left; Delete is set apart in red', async () => {
        await mount();
        const tiles = qa('[data-testid="guests-sum"] > div').map((t) => `${t.querySelector('b')!.textContent} ${t.textContent!.replace(t.querySelector('b')!.textContent!, '')}`);
        const gs = server.guests;
        const m = (c: number) => `$${(c / 100).toFixed(2)}`;
        expect(tiles).toEqual([
            `${gs.length} guests`, `${gs.filter((g) => g.active).length} on`,
            `${m(gs.reduce((a, g) => a + g.spentCents, 0))} used`, `${m(gs.reduce((a, g) => a + g.budgetCents - g.spentCents, 0))} left`,
        ]);
        expect(leftTone(2000, 1240)).toBe('ok');
        expect(leftTone(2000, 1800)).toBe('nt');
        expect(leftTone(2000, 2000)).toBe('bad');
        const del = q('[data-testid="guest-delete"]')!;
        expect(del.className).toContain('obs-btn--danger');
        expect(del.closest('td')).not.toBe(q('[data-testid="guest-add"]')!.closest('td')); // never next to Add
        expect(qa('[data-testid="guests"] .obs-card-title').map((h) => h.textContent)).toEqual(['Guests', 'Give Pro', 'Guest AI keys']);
    });
});

describe('Guests tab: look (KEY-G2c)', () => {
    it('rows carry the subtle line, no hover fill; the key + Add $ fields are visible fields; no lone "Set" word', async () => {
        await mount();
        const rows = [...qa('[data-testid="guests-list"] tr'), ...qa('[data-testid="guest-key-row"]')];
        expect(rows.length).toBe(4); // header + 2 guests + the one set key
        for (const r of rows) {
            expect(r.classList.contains('obs-row')).toBe(true);
            expect(r.classList.contains('hover:bg-transparent')).toBe(true);
        }
        const keyField = q('[data-testid="guest-key-field-fal"]') as HTMLInputElement;
        expect(keyField.classList.contains('obs-field')).toBe(true);
        expect(keyField.placeholder).toBe('paste key');
        expect(keyField.type).toBe('password');
        expect(keyField.autocomplete).toBe('new-password');
        expect(keyField.className.split(/\s+/)).not.toContain('border-0');
        expect(keyField.className.split(/\s+/)).not.toContain('bg-transparent');
        expect((q('[data-testid="guest-add-field"]') as HTMLElement).classList.contains('obs-field')).toBe(true);
        for (const id of ['guest-key-add-field', 'new-guest-email', 'new-guest-label']) {
            expect((q(`[data-testid="${id}"]`) as HTMLElement).classList.contains('obs-field'), id).toBe(true);
        }
        expect(qa('[data-testid="guest-key-row"] span').some((s) => s.textContent === 'Set')).toBe(false);
    });
});

describe('Guests tab: On/Off', () => {
    it('Off asks first (red "Turn off") and Cancel changes nothing', async () => {
        await mount();
        h.answer = false;
        await click(qa('[data-testid="guest-onoff"]')[0]);
        expect(h.asks).toHaveLength(1);
        expect(h.asks[0]).toMatchObject({ okLabel: 'Turn off', danger: true });
        expect(h.asks[0].title).toContain('Guest 2');
        expect(posts).toEqual([]);
        h.answer = true;
        await click(qa('[data-testid="guest-onoff"]')[0]);
        expect(posts.at(-1)).toEqual({ action: 'setActive', userId: G2, active: false });
        expect(resultLine()).toBe('Guest 2 turned off');
        expect(qa('[data-testid="guest-onoff"]')[0].textContent).toBe('Off');
    });

    it('On just goes (no ask)', async () => {
        await mount();
        await click(qa('[data-testid="guest-onoff"]')[1]);
        expect(h.asks).toEqual([]);
        expect(posts.at(-1)).toEqual({ action: 'setActive', userId: G3, active: true });
        expect(resultLine()).toBe('Guest 3 turned on');
    });
});

describe('Guests tab: guest AI keys (owner types them; never shown back)', () => {
    const pick = (id: string) => click(qa('[data-testid="fake-select-item"]').find((b) => b.dataset.value === id) ?? null);
    const pickIds = () => qa('[data-testid="fake-select-item"]').map((b) => b.dataset.value);

    it('Add a key: Save posts setKey with the PICKED provider id; the typed key is gone at once; only the masked value shows', async () => {
        await mount();
        await pick('openrouter');
        const field = () => q('[data-testid="guest-key-add-field"]') as HTMLInputElement;
        expect(field().type).toBe('password');
        expect(field().autocomplete).toBe('new-password');
        type(field(), SECRET);
        await click(q('[data-testid="guest-key-add-save"]'));
        expect(posts.at(-1)).toEqual({ action: 'setKey', provider: 'openrouter', key: SECRET });
        expect(field().value).toBe('');
        expect(host.innerHTML).not.toContain(SECRET);
        expect(host.innerHTML).not.toContain('THIS-IS-A-SECRET');
        expect(q('[data-testid="guest-key-openrouter"]')!.textContent).toBe('••••a1b2');
        expect(resultLine()).toBe('OpenRouter key saved ••••a1b2');
        // now a set row of its own, and gone from the picker
        expect(qa('[data-testid="guest-key-row"]')).toHaveLength(2);
        expect(pickIds()).not.toContain('openrouter');
    });

    it("the picker lists ONLY the providers not set yet, by the makers' names A→Z, World Labs Marble included (popper)", async () => {
        await mount();
        const items = qa('[data-testid="fake-select-item"]');
        const names = items.map((b) => b.textContent!);
        expect(pickIds()).not.toContain('fal'); // already set
        expect(items).toHaveLength(GUEST_PROVIDERS.length - 1);
        expect(pickIds()).toContain('worldlabs');
        expect(names).toContain('World Labs Marble');
        expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })));
        expect(q('[data-testid="fake-select-content"]')!.dataset.position).toBe('popper');
    });

    it('Add a key: World Labs Marble saves under its own id', async () => {
        await mount();
        await pick('worldlabs');
        type(q('[data-testid="guest-key-add-field"]'), 'wl-key-9z9z');
        await click(q('[data-testid="guest-key-add-save"]'));
        expect(posts.at(-1)).toEqual({ action: 'setKey', provider: 'worldlabs', key: 'wl-key-9z9z' });
        expect(resultLine()).toBe('World Labs Marble key saved ••••9z9z');
    });

    it('Save with no provider picked posts nothing and says what to do', async () => {
        await mount();
        type(q('[data-testid="guest-key-add-field"]'), 'abc-1234');
        await click(q('[data-testid="guest-key-add-save"]'));
        expect(posts).toEqual([]);
        expect(resultLine()).toBe('Pick which key it is first (the list after "Add a key").');
    });

    it('a set key is replaced from its own row (paste + Save)', async () => {
        await mount();
        type(q('[data-testid="guest-key-field-fal"]'), 'fal-new-beef');
        await click(q('[data-testid="guest-key-save-fal"]'));
        expect(posts.at(-1)).toEqual({ action: 'setKey', provider: 'fal', key: 'fal-new-beef' });
        expect((q('[data-testid="guest-key-field-fal"]') as HTMLInputElement).value).toBe('');
        expect(q('[data-testid="guest-key-fal"]')!.textContent).toBe('••••beef');
    });

    it('a refused key still leaves the field empty and shows the exact reason', async () => {
        await mount();
        refuse = "That doesn't look like an OpenAI key (it should start with sk-).";
        await pick('openai');
        type(q('[data-testid="guest-key-add-field"]'), 'nope-1234');
        await click(q('[data-testid="guest-key-add-save"]'));
        expect(posts.at(-1)).toMatchObject({ action: 'setKey', provider: 'openai' });
        expect((q('[data-testid="guest-key-add-field"]') as HTMLInputElement).value).toBe('');
        expect(host.innerHTML).not.toContain('nope-1234');
        expect(resultLine()).toBe("That doesn't look like an OpenAI key (it should start with sk-).");
    });

    it('Remove asks first (red "Remove") and then removes; the provider is back in the picker', async () => {
        await mount();
        await click(q('[data-testid="guest-key-remove-fal"]'));
        expect(h.asks[0]).toMatchObject({ okLabel: 'Remove', danger: true });
        expect(posts.at(-1)).toEqual({ action: 'removeKey', provider: 'fal' });
        expect(q('[data-testid="guest-key-fal"]')).toBeNull();
        expect(pickIds()).toContain('fal');
        expect(resultLine()).toBe('fal.ai key removed');
    });
});

describe('Guests tab: Add guest (KEY-G2d)', () => {
    const secretLine = () => q('[data-testid="guest-secret"]');

    it('a new account: ONE line with the password + Copy, kept until ×; then gone (never stored)', async () => {
        await mount();
        type(q('[data-testid="new-guest-email"]'), 'guest6@storytown.us');
        type(q('[data-testid="new-guest-label"]'), 'Guest 6');
        expect((q('[data-testid="new-guest-label"]') as HTMLInputElement).placeholder).toBe('Guest 6');
        await click(q('[data-testid="new-guest-add"]'));
        expect(posts.at(-1)).toEqual({ action: 'createGuest', email: 'guest6@storytown.us', label: 'Guest 6' });
        expect(secretLine()!.textContent).toContain(`Guest 6 · guest6@storytown.us · password${PASSWORD}`);
        expect(q('[data-testid="guest-secret-note"]')!.textContent).toBe('Shown once. Send it to them; they sign in with this email and password.');
        expect(qa('[data-testid="guest-row"]')).toHaveLength(3);
        expect((q('[data-testid="new-guest-email"]') as HTMLInputElement).value).toBe('');
        // Copy → the clipboard, then "copied"
        const wrote: string[] = [];
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => { wrote.push(t); } } });
        await click(q('[data-testid="guest-secret-copy"]'));
        expect(wrote).toEqual([PASSWORD]);
        expect(q('[data-testid="guest-secret-copy"]')!.textContent).toBe('copied');
        // kept through another action, until dismissed
        await click(qa('[data-testid="guest-add5"]')[0]);
        expect(secretLine()!.textContent).toContain(PASSWORD);
        await click(q('[data-testid="guest-secret-dismiss"]'));
        expect(secretLine()).toBeNull();
        expect(host.innerHTML).not.toContain(PASSWORD);
        expect(JSON.stringify({ ...localStorage })).not.toContain(PASSWORD);
        expect(JSON.stringify({ ...sessionStorage })).not.toContain(PASSWORD);
        expect(window.location.href).not.toContain(PASSWORD);
    });

    it('the password never reaches the console', async () => {
        const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m));
        await mount();
        type(q('[data-testid="new-guest-email"]'), 'guest6@storytown.us');
        await click(q('[data-testid="new-guest-add"]'));
        await click(q('[data-testid="guest-secret-dismiss"]'));
        for (const s of spies) {
            expect(JSON.stringify(s.mock.calls)).not.toContain(PASSWORD);
            s.mockRestore();
        }
    });

    it('Enter in the email field = Add; no name typed → no label sent, the server picks one', async () => {
        await mount();
        const email = q('[data-testid="new-guest-email"]') as HTMLInputElement;
        type(email, 'guest6@storytown.us');
        await act(async () => { email.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
        await flush();
        expect(posts.at(-1)).toEqual({ action: 'createGuest', email: 'guest6@storytown.us' });
        expect(secretLine()!.textContent).toContain('Guest 6 · guest6@storytown.us');
    });

    it('an email that already had an account: the plain message, no password line', async () => {
        await mount();
        type(q('[data-testid="new-guest-email"]'), 'old@example.com');
        await click(q('[data-testid="new-guest-add"]'));
        expect(resultLine()).toBe('old@example.com was already a StoryTown account. It is now a guest pass (they keep their own password).');
        expect(secretLine()).toBeNull();
        expect(qa('[data-testid="guest-row"]')).toHaveLength(3);
    });

    it("an error is the server's words, as is (the typed email stays, to fix)", async () => {
        await mount();
        refuse = 'A valid email is required.';
        type(q('[data-testid="new-guest-email"]'), 'nope');
        await click(q('[data-testid="new-guest-add"]'));
        expect(resultLine()).toBe('A valid email is required.');
        expect(secretLine()).toBeNull();
        expect((q('[data-testid="new-guest-email"]') as HTMLInputElement).value).toBe('nope');
    });

    it('an empty email posts nothing and says what to type', async () => {
        await mount();
        await click(q('[data-testid="new-guest-add"]'));
        expect(posts).toEqual([]);
        expect(resultLine()).toBe("Type the guest's email first.");
    });
});

describe('Guests tab: New password + Delete (KEY-G2d)', () => {
    it('New password asks first; Cancel posts nothing; yes → the same once-only line', async () => {
        await mount();
        h.answer = false;
        await click(qa('[data-testid="guest-new-password"]')[0]);
        expect(h.asks).toHaveLength(1);
        expect(h.asks[0]).toMatchObject({ okLabel: 'Make new password', message: 'Their old password stops working.' });
        expect(h.asks[0].title).toContain('Guest 2');
        expect(posts).toEqual([]);
        h.answer = true;
        await click(qa('[data-testid="guest-new-password"]')[0]);
        expect(posts.at(-1)).toEqual({ action: 'resetGuestPassword', userId: G2 });
        expect(q('[data-testid="guest-secret"]')!.textContent).toContain(`Guest 2 · two@example.com · password${PASSWORD2}`);
        await click(q('[data-testid="guest-secret-dismiss"]'));
        expect(host.innerHTML).not.toContain(PASSWORD2);
        expect(JSON.stringify({ ...localStorage })).not.toContain(PASSWORD2);
    });

    it('Delete asks first (red "Delete account"); Cancel keeps the guest; yes → what was removed', async () => {
        await mount();
        h.answer = false;
        await click(qa('[data-testid="guest-delete"]')[1]);
        expect(h.asks[0]).toMatchObject({
            okLabel: 'Delete account', danger: true,
            message: 'Delete Guest 3 (three@example.com)? Their account, projects and files are removed for good. Their spending record stays.',
        });
        expect(posts).toEqual([]);
        expect(qa('[data-testid="guest-row"]')).toHaveLength(2);
        h.answer = true;
        await click(qa('[data-testid="guest-delete"]')[1]);
        expect(posts.at(-1)).toEqual({ action: 'deleteGuest', userId: G3 });
        expect(resultLine()).toBe('Guest 3 deleted · 2 projects, 14 files removed');
        expect(qa('[data-testid="guest-row"]')).toHaveLength(1);
    });

    it("Delete: the server's error is shown as is", async () => {
        await mount();
        refuse = 'Only guest accounts can be deleted here.';
        await click(qa('[data-testid="guest-delete"]')[0]);
        expect(resultLine()).toBe('Only guest accounts can be deleted here.');
        expect(qa('[data-testid="guest-row"]')).toHaveLength(2);
    });
});

describe('the AD door (one action, two doors)', () => {
    it('addGuestBudget + setGuestOn are registered after the older tools (AD-T4 picture tools, AD-K1 openSkill, AD-T4b enhanceFace and the 4 AD-T6 tools come later), in the guests department, self-checked, never an outside tool', () => {
        expect(AD_GUEST_TOOLS.map((t) => t.key)).toEqual(['addGuestBudget', 'setGuestOn']);
        // newer tools always go last (the cache order stays): AD-T4 appended its 4 picture tools after these, AD-K1 openSkill, AD-T4b enhanceFace, AD-T6 listProjects/createProject/openProject/deleteScene
        expect(AD_TOOLS.slice(-159, -157).map((t) => t.key)).toEqual(['addGuestBudget', 'setGuestOn']); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk); storyboard-doors-3 +5 2026-11-25; F-9 +switchTimeline 2026-11-24; Finish the film +finishFilm 2026-11-23; AD-FIX F2 +2 (listLineReads, setApproval); S24 +5 voice / line-read tools; Step 3 +11 technical-script tools; Step 2 readScriptAgain +1; gpu-smoke-fixes-2 saveProjectToCloud +1; gpu-activity cancelGpuJob +1; gpu-test-holes lookAtPicture +1; ad-takes-drawer showTakesDrawer +1; ; muybridge-holes deleteBinItem +1 (openSettings removed by owner); TOOLS-G3 readToolEngines + TOOLS-D2 appended addToolCard + makeToolCard + TOOLS-H4 4 version/send doors + REPORTS-C reportBug + TOOLS-AD5 setToolCard + TOOLS-AD6 readToolCards + AD-DOOR-1 9 canvas card tools ; AD-DOOR-2 +17 ; AD-DOOR-3 +10 ; Job 1 Bible-on-canvas +2 ; Job 2 pickLocationRoom +1 ; Job 3 Coverage & Blocking +2 ; clip-move moveClips +1 ; clip-relink relinkShotClip +1 // canvas doors appended readCanvas + cropOnCanvas + exportShotAudio (+3) ; LTX citizens +2 listGpuTools / checkClipTakes ; Training Studio +4 ; Make box p2 +2 (fillMakeBox, readMakeBox) ; Training captionTrainingClips +1 ; Project LoRAs +3; Long trainings +continueTraining 2026-11-19; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        for (const t of AD_GUEST_TOOLS) {
            expect(t.area).toBe('guests');
            expect(t.classification).toBe('reversible');
            expect(SELF_CHECKED[t.key], t.key).toBeTruthy();
            expect(LOOK_ONLY_TOOLS.has(t.key)).toBe(false);
            expect(t.outside).toBeFalsy();
        }
        expect(NO_SPEND_ASK_FIRST.has('setGuestOn')).toBe(false);
    });

    it('no AD tool can set or remove a guest key', () => {
        const keys = AD_TOOLS.map((t) => t.key.toLowerCase());
        expect(keys.filter((k) => k.includes('guest') && k.includes('key'))).toEqual([]);
        expect(AD_TOOLS.filter((t) => /setKey|removeKey/.test(t.key))).toEqual([]);
    });

    it('shown on the page /observability lives on (welcome); behind "More tools" everywhere else', () => {
        for (const page of AD_PAGES) {
            const shown = toolsFor(page).some((t) => t.key === 'addGuestBudget');
            expect(shown, page).toBe(page === 'welcome');
            expect(toolsFor(page).some((t) => t.key === MORE_TOOLS_KEY), page).toBe(true);
        }
    });

    it('turning OFF is a plain yes/no ask; ON and adding budget never ask', () => {
        const on = getADTool('setGuestOn')!;
        expect(on.destroys!({ guest: 'Guest 2', on: false })).toMatch(/^Turn off Guest 2\?/);
        expect(on.destroys!({ guest: 'Guest 2', on: false })).not.toMatch(/\$|cost|budget/i);
        expect(on.destroys!({ guest: 'Guest 2', on: true })).toBeNull();
        expect(getADTool('addGuestBudget')!.destroys).toBeUndefined();
    });

    it('"give guest 2 another $5" posts the same addBudget as the button and reads it back', async () => {
        const r = await getADTool('addGuestBudget')!.run({ guest: 'guest 2', dollars: 5 });
        expect(r.ok).toBe(true);
        expect(posts).toEqual([{ action: 'addBudget', userId: G2, cents: 500 }]);
        expect(r.message).toContain('Added $5 to Guest 2');
        expect(r.message).toContain('$12.40 of $25.00');
    });

    it('setGuestOn(false) posts setActive and reads it back', async () => {
        const r = await getADTool('setGuestOn')!.run({ guest: 'two@example.com', on: false });
        expect(r).toMatchObject({ ok: true });
        expect(posts).toEqual([{ action: 'setActive', userId: G2, active: false }]);
        expect(server.guests[0].active).toBe(false);
    });

    it('not the owner → the real reason; an unknown guest → the names; a read-back mismatch → refused', async () => {
        status404 = true;
        const a = await getADTool('addGuestBudget')!.run({ guest: 'Guest 2', dollars: 5 });
        expect(a).toMatchObject({ ok: false });
        expect(a.message).toMatch(/only open to the StoryTown owner/);
        status404 = false;
        const b = await getADTool('addGuestBudget')!.run({ guest: 'Guest 9', dollars: 5 });
        expect(b.message).toBe('No guest called "Guest 9". The guests are: Guest 2, Guest 3.');
        expect(posts).toEqual([]);
        // the server says yes but nothing changed → never "done"
        vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => (init?.method === 'POST' ? Promise.resolve(json(200, { ok: true })) : fakeFetch(url, init))));
        const c = await getADTool('setGuestOn')!.run({ guest: 'Guest 2', on: false });
        expect(c).toMatchObject({ ok: false });
        expect(c.message).toBe('The server said yes, but Guest 2 still reads on.');
    });

    it('findGuest: name, number, e-mail, id; two matches ask which', () => {
        const gs = server.guests;
        expect(findGuest(gs, '2')).toMatchObject({ ok: true, guest: { userId: G2 } });
        expect(findGuest(gs, 'THREE@example.com')).toMatchObject({ ok: true, guest: { userId: G3 } });
        expect(findGuest(gs, G3)).toMatchObject({ ok: true, guest: { userId: G3 } });
        const twin = [...gs, { ...gs[0], userId: G3.replace('3333', '4444'), email: 'other@example.com' }];
        expect(findGuest(twin, 'Guest 2')).toMatchObject({ ok: false });
    });
});
