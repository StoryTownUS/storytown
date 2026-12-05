// @vitest-environment jsdom
/* GIVE PRO (owner 2026-11-18) — the user's side and the owner's page:
 *  - LOCK "Study off ends the gift, asked first": a gifted user's research switch OFF asks first (danger,
 *    "Turn off and end Pro"); Cancel = nothing; yes = the switch write, THEN the tier is re-read.
 *  - Plan tab shows "Pro, given by Storytown until <date>".
 *  - The one-time notice: the owner's exact words, OK → mark_pro_gift_seen; a failed mark is a loud toast.
 *  - Guests page: search → Give Pro (date + ask) → the line from the read-back; End Pro asks (danger). */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
    order: [] as string[],
    asks: [] as { title?: string; message: string; okLabel?: string; danger?: boolean }[],
    answer: true,
    auth: { giftUntil: null as string | null, giftNoticeDue: false, tier: 'pro' },
    researchOn: true as boolean | null,
    rpcError: null as string | null,
    toasts: [] as string[],
}));
vi.mock('@/components/ui/confirm-host', () => ({
    askConfirm: vi.fn(async (o: { message: string }) => { h.asks.push(o); h.order.push('ask'); return h.answer; }),
}));
vi.mock('@/lib/auth', () => ({
    useAuth: () => ({ planKnown: true,
        user: { id: 'u1', email: 'ana@x.com', user_metadata: {} }, tier: h.auth.tier, proStorageGb: 10, proStorageError: null,
        giftUntil: h.auth.giftUntil, giftNoticeDue: h.auth.giftNoticeDue, giftError: null,
        refreshTier: vi.fn(async () => { h.order.push('refresh'); return 'free'; }),
    }),
}));
vi.mock('@/lib/research-consent', async (orig) => ({
    ...(await orig<typeof import('@/lib/research-consent')>()),
    useResearchConsent: () => ({ on: h.researchOn, busy: false, error: null, set: async (v: boolean) => { h.order.push(`set:${v}`); } }),
}));
vi.mock('@/components/settings/CloudStorageMeter', () => ({ default: () => null }));
vi.mock('@/lib/supabase', () => ({
    getSupabase: () => ({ rpc: async (name: string) => { h.order.push(`rpc:${name}`); return { data: 1, error: h.rpcError ? { message: h.rpcError } : null }; } }),
}));
vi.mock('sonner', () => ({ toast: { error: (m: string) => h.toasts.push(m), success: () => {} } }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));

import PlanTab from '@/components/settings/PlanTab';
import ProGiftNotice from '@/components/ProGiftNotice';
import { GuestsView } from '@/app/observability/GuestsView';
import { PRO_GIFT_NOTICE } from '@/lib/pro-gift';

let host: HTMLDivElement;
let root: Root;
const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const q = (sel: string) => (host.querySelector(sel) ?? document.querySelector(sel)) as HTMLElement | null;
const click = async (el: HTMLElement | null) => { expect(el).toBeTruthy(); await act(async () => { el!.click(); }); await flush(); };
function type(el: HTMLElement | null, value: string) {
    const input = el as HTMLInputElement;
    const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
    act(() => { set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
}
async function mount(node: React.ReactNode) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root.render(node); });
    await flush();
}

beforeEach(() => {
    h.order = []; h.asks = []; h.answer = true; h.toasts = []; h.rpcError = null; h.researchOn = true;
    h.auth = { giftUntil: '2027-02-13T04:59:59.000Z', giftNoticeDue: false, tier: 'pro' };
});
afterEach(() => {
    act(() => root?.unmount());
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
});

describe('LOCK: study off ends the gift, asked first (Plan tab)', () => {
    it('gifted: the Plan tab says "Pro, given by Storytown until 12 Feb 2027"', async () => {
        await mount(<PlanTab />);
        expect(q('[data-testid="plan-gift-line"]')?.textContent).toBe('Pro, given by Storytown until 12 Feb 2027');
    });
    it('gifted: "Switch to Free" and "Card & invoices" are hidden (no payment to cancel or manage) — owner 2026-11-18', async () => {
        await mount(<PlanTab />);
        expect(q('[data-testid="plan-switch-free"]')).toBeNull();
        expect(q('[data-testid="plan-manage"]')).toBeNull();
    });
    it('not gifted Pro: both buttons are there', async () => {
        h.auth.giftUntil = null;
        await mount(<PlanTab />);
        expect(q('[data-testid="plan-switch-free"]')).not.toBeNull();
        expect(q('[data-testid="plan-manage"]')).not.toBeNull();
    });
    it('gifted + Cancel → nothing changes', async () => {
        h.answer = false;
        await mount(<PlanTab />);
        await click(q('[data-testid="plan-research-toggle"]'));
        expect(h.asks[0]).toMatchObject({ okLabel: 'Turn off and end Pro', danger: true });
        expect(h.asks[0].message).toBe("Your free Pro is part of the research study. Turning the study off ends your Pro today. Nothing you made is deleted; over the Free limits you can't add more until you're under them.");
        expect(h.order).toEqual(['ask']);
    });
    it('gifted + yes → ask, THEN the switch write, THEN the tier re-read', async () => {
        await mount(<PlanTab />);
        await click(q('[data-testid="plan-research-toggle"]'));
        expect(h.order).toEqual(['ask', 'set:false', 'refresh']);
    });
    it('not gifted → no ask, the switch just flips', async () => {
        h.auth.giftUntil = null;
        await mount(<PlanTab />);
        await click(q('[data-testid="plan-research-toggle"]'));
        expect(h.order).toEqual(['set:false']);
        expect(q('[data-testid="plan-gift-line"]')).toBeNull();
    });
});

describe('the one-time notice', () => {
    it("shows the owner's exact words; OK marks it seen", async () => {
        h.auth.giftNoticeDue = true;
        await mount(<ProGiftNotice />);
        expect(q('[data-testid="pro-gift-notice"]')?.textContent).toContain(PRO_GIFT_NOTICE);
        await click(q('[data-testid="pro-gift-notice-ok"]'));
        expect(h.order).toEqual(['rpc:mark_pro_gift_seen']);
        expect(q('[data-testid="pro-gift-notice"]')).toBeNull();
        expect(h.toasts).toEqual([]);
    });
    it('a failed mark is loud (toast.error)', async () => {
        h.auth.giftNoticeDue = true;
        h.rpcError = 'function mark_pro_gift_seen does not exist';
        await mount(<ProGiftNotice />);
        await click(q('[data-testid="pro-gift-notice-ok"]'));
        expect(h.toasts[0]).toMatch(/show again next time.*does not exist/);
    });
    it('not due → nothing shown', async () => {
        await mount(<ProGiftNotice />);
        expect(q('[data-testid="pro-gift-notice"]')).toBeNull();
    });
});

describe('Guests page: Give Pro', () => {
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    const UNTIL = '2027-02-13T04:59:59.000Z';
    let gifts: unknown[];
    let posts: Record<string, unknown>[];
    const ana = { userId: 'u-ana', email: 'ana@x.com', plan: 'Free', studyOn: false, giftUntil: null, paying: false, handGiven: false };
    const mike = { userId: 'u-mike', email: 'mike@x.com', plan: 'Pro 100 GB, given by hand', studyOn: false, giftUntil: null, paying: false, handGiven: true };
    beforeEach(() => {
        gifts = []; posts = [];
        vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => {
            if (!init?.method) return json(200, { ok: true, guests: [], keys: [], gifts, giftsError: null });
            const b = JSON.parse(String(init.body));
            posts.push(b);
            if (b.action === 'searchAccounts') return json(200, { ok: true, accounts: [ana, mike] });
            if (b.action === 'giveProGift') {
                gifts = [{ userId: 'u-ana', email: 'ana@x.com', until: UNTIL, active: true, givenAt: 'now', endedAt: null, endReason: null, studyOn: true }];
                return json(200, { ok: true, changedDate: false, account: { ...ana, plan: 'Pro, given until 12 Feb 2027', studyOn: true, giftUntil: UNTIL } });
            }
            if (b.action === 'endProGift') {
                gifts = [{ userId: 'u-ana', email: 'ana@x.com', until: null, active: false, givenAt: 'now', endedAt: '2026-11-18T16:00:00Z', endReason: 'owner', studyOn: false }];
                return json(200, { ok: true, account: { ...ana, studyOn: false } });
            }
            return json(400, { ok: false, error: 'unknown' });
        }));
    });

    it('search → hand-given Pro is not offered (reason shown) → Give Pro asks with the study words → line from the read-back', async () => {
        await mount(<GuestsView />);
        type(q('[data-testid="gift-search"]'), 'x.com');
        await click(q('[data-testid="gift-search-go"]'));
        const rows = [...host.querySelectorAll('[data-testid="gift-account-row"]')] as HTMLElement[];
        expect(rows).toHaveLength(2);
        expect((rows[1].querySelector('[data-testid="gift-give"]') as HTMLButtonElement).disabled).toBe(true);
        expect(rows[1].textContent).toContain('Pro given by hand — left as is');

        await click(rows[0].querySelector('[data-testid="gift-give"]') as HTMLElement);
        expect(h.asks).toHaveLength(0); // no date → no ask, a plain line
        expect(q('[data-testid="guests-line"]')?.textContent).toMatch(/Pick the date/);

        type(rows[0].querySelector('[data-testid="gift-date"]') as HTMLElement, '2027-02-12');
        await click(rows[0].querySelector('[data-testid="gift-give"]') as HTMLElement);
        expect(h.asks[0]).toMatchObject({
            message: 'Give ana@x.com Pro 10 GB until 12 Feb 2027? This also turns on their research study: their AD conversations are recorded.',
            okLabel: 'Give Pro',
        });
        expect(posts.at(-1)).toEqual({ action: 'giveProGift', userId: 'u-ana', until: '2027-02-12' });
        expect(q('[data-testid="guests-line"]')?.textContent).toBe('Gave Pro to ana@x.com until 12 Feb 2027 — study on');
        expect(q('[data-testid="gift-status"]')?.textContent).toBe('Active');
    });

    it('End Pro asks first (danger, nothing deleted) and shows the ended gift', async () => {
        gifts = [{ userId: 'u-ana', email: 'ana@x.com', until: UNTIL, active: true, givenAt: 'now', endedAt: null, endReason: null, studyOn: true }];
        await mount(<GuestsView />);
        h.answer = false;
        await click(q('[data-testid="gift-end"]'));
        expect(posts).toEqual([]);
        h.answer = true;
        await click(q('[data-testid="gift-end"]'));
        expect(h.asks[1]).toMatchObject({
            message: "ana@x.com goes back to Free today and their research study turns off. Nothing they made is deleted; over the Free limits they can't add more until they're under them or buy Pro.",
            okLabel: 'End Pro', danger: true,
        });
        expect(posts).toEqual([{ action: 'endProGift', userId: 'u-ana' }]);
        expect(q('[data-testid="guests-line"]')?.textContent).toBe('ana@x.com is on Free now — Pro ended, study off, nothing they made deleted');
        expect(q('[data-testid="gift-status"]')?.textContent).toBe('Ended 18 Nov 2026 — by you');
    });
});
