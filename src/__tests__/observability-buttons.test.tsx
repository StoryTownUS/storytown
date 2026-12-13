// @vitest-environment jsdom
/* obs-buttons (owner 2026-12-01: "check ALL buttons … do what they are supposed to do").
   Every clickable on /observability that the older tab tests did not click yet — clicked here, effect asserted:
   the request (method · URL · body), the visible change, the failure said in plain words, and "No" in the
   ask box doing nothing. Inventory: docs/observability-buttons.md. fetch is a stub (vi.stubGlobal): no network,
   no real data. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import type { ReactElement } from 'react';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({ asks: [] as { title?: string; message: string; okLabel?: string; danger?: boolean }[], answer: true }));
vi.mock('@/components/ui/confirm-host', () => ({
    askConfirm: vi.fn(async (o: { title?: string; message: string; okLabel?: string; danger?: boolean }) => { h.asks.push(o); return h.answer; }),
}));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json', Authorization: 'Bearer t' }) }));
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ falKey: 'fal-xxx' }) }));
/* Radix Select can't open in jsdom: the same stand-in as observability-guests-tab.test (same props). */
vi.mock('@/components/ui/select', async () => {
    const React = await import('react');
    const Pick = React.createContext<(v: string) => void>(() => {});
    type P = { children?: React.ReactNode; value?: string; onValueChange?: (v: string) => void; placeholder?: string; 'data-testid'?: string };
    return {
        Select: ({ value, onValueChange, children }: P) => React.createElement(Pick.Provider, { value: onValueChange ?? (() => {}) },
            React.createElement('div', { 'data-testid': 'fake-select', 'data-value': value }, children)),
        SelectTrigger: ({ children, ...p }: P) => React.createElement('div', { 'data-testid': p['data-testid'] }, children),
        SelectValue: ({ placeholder }: P) => React.createElement('span', null, placeholder),
        SelectContent: ({ children }: P) => React.createElement('div', null, children),
        SelectItem: function Item({ value, children }: P) {
            const pick = React.useContext(Pick);
            return React.createElement('button', { type: 'button', 'data-testid': 'fake-select-item', 'data-value': value, onClick: () => pick(value!) }, children);
        },
    };
});
/* The Langfuse map lays out in an ELK web worker (a real browser): a stand-in that only says it was given the steps.
   The timeline under it (RunTimeline, our JSX) is real. */
vi.mock('@/vendor/langfuse/trace-graph-view/components/TraceGraphView', () => ({ TraceGraphView: () => null }));

import ObservabilityClient from '@/app/observability/ObservabilityClient';
import { StrugglesView, type StrugglesState } from '@/app/observability/ADStruggles';
import { ConversationsTab } from '@/app/observability/ConversationsTab';
import { GuestsView } from '@/app/observability/GuestsView';
import { ModelsMatrix } from '@/app/observability/ModelsView';
import { RunMapView } from '@/app/observability/RunMapView';
import { aggregateADReport } from '@/lib/observability/ad-report';
import { buildModelMatrix } from '@/lib/observability/model-matrix';
import { GRID } from '@/lib/studio-bridge/grid';
import type { StruggleLine, StrugglesReport } from '@/lib/observability/ad-struggles-shape';
import type { GuestRow } from '@/lib/observability/guests-actions';
import type { ProAccount, ProGiftRow } from '@/lib/pro-gift';
import type { RunStep, RunTurn, RunTurnLine } from '@/lib/observability/run-map';
import { FILTER_STORE_KEY } from '@/lib/observability/model-page-filter';
// models-page-filters: the page remembers filters per tab in localStorage — every test starts clean.
beforeEach(() => { globalThis.localStorage?.removeItem?.(FILTER_STORE_KEY); });

const S1 = 'a1a1a1a1-2222-4333-8444-555555555555';
const S2 = 'a2a2a2a2-2222-4333-8444-555555555555';
const G2 = '22222222-2222-4222-8222-222222222222';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let host: HTMLDivElement;
let root: Root;
const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const q = (sel: string) => host.querySelector(sel) as HTMLElement | null;
const qa = (sel: string) => [...host.querySelectorAll(sel)] as HTMLElement[];
const button = (text: string | RegExp) => [...host.querySelectorAll('button')].find((b) => (typeof text === 'string' ? b.textContent === text : text.test(b.textContent ?? ''))) as HTMLElement | undefined;
const click = async (el: HTMLElement | null | undefined) => { expect(el).toBeTruthy(); await act(async () => { el!.click(); }); await flush(); };
/** Radix tabs switch on mousedown (left button), not click. */
const openTab = async (label: string) => {
    const t = [...host.querySelectorAll('[role="tab"]')].find((x) => x.textContent === label) as HTMLElement;
    expect(t).toBeTruthy();
    await act(async () => { t.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })); });
    await flush();
};
const key = async (el: HTMLElement, k: string) => { await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); }); await flush(); };
function type(el: HTMLElement | null, value: string) {
    const input = el as HTMLInputElement;
    const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
    act(() => { set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
}
async function mount(el: ReactElement) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root.render(el); });
    await flush();
}
beforeEach(() => { h.asks = []; h.answer = true; });
afterEach(() => {
    act(() => root?.unmount());
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
});

/* ─────────────── struggles fixture ─────────────── */
const line = (over: Partial<StruggleLine>): StruggleLine => ({ kind: 'tool-failed', at: '2026-11-08T10:00:00Z', person: 'You', project: 'The Long Night', text: 'x', sessionId: S1, anchor: 'turn-3', ...over });
const LONG = `Make a tool card failed — ${'the clip is missing on the timeline, '.repeat(6)}END`;
const REPORT: StrugglesReport = {
    lines: [
        line({ at: '2026-11-08T10:05:00Z', text: 'Make a tool card failed — needs a clip…', full: LONG, category: 'app-crash' }),
        line({ kind: 'garbled', at: '2026-11-08T10:04:00Z', text: 'Sent a tool call that could not be read: {', anchor: 'turn-5' }),
        line({ at: '2026-11-08T10:03:00Z', text: 'Paint failed — no key', category: 'honest-no', sessionId: null, anchor: null }),
        line({ kind: 'cant', at: '2026-11-08T10:02:00Z', text: 'Looks like it said it can’t: “I can’t…”', full: 'Looks like it said it can’t: “I can’t move the locked shot until you unlock it.”', sessionId: null, anchor: null }),
    ],
    totals: { 'tool-failed': 2, garbled: 1, cant: 1, 'asked-again': 0, stopped: 0 },
    buckets: { real: 3, 'honest-no': 1, quality: 0, test: 0 },
    topTools: [{ tool: 'makeToolCard', label: 'Make a tool card', failures: 1, lastReason: 'the clip is missing…', lastFull: 'the clip is missing on the timeline — put one there first, then ask again.', lastAt: '2026-11-08T10:05:00Z' }],
};
const STATE: StrugglesState = { loading: false, error: null, report: REPORT, notes: [] };
const kindsShown = () => qa('[data-testid="struggle-group"]').map((g) => g.dataset.kind);

describe('obs-buttons · Where the AD struggles (tiles, reason, More)', () => {
    it('a small per-kind tile filters to that kind; a second click shows everything again', async () => {
        await mount(<StrugglesView state={STATE} />);
        expect(kindsShown()).toEqual(['tool-failed', 'garbled', 'cant']);
        const tile = q('[data-testid="struggle-total"][data-kind="garbled"]')!;
        expect(tile.tagName).toBe('BUTTON');
        await click(tile);
        expect(tile.getAttribute('aria-pressed')).toBe('true');
        expect(kindsShown()).toEqual(['garbled']);
        expect(q('[data-testid="struggle-top-tools"]')).toBeNull(); // the tool table is about Tool failed only
        await click(tile);
        expect(tile.getAttribute('aria-pressed')).toBe('false');
        expect(kindsShown()).toEqual(['tool-failed', 'garbled', 'cant']);
    });
    it('a tile at 0 says so in words (never a blank card); one filter at a time', async () => {
        await mount(<StrugglesView state={STATE} />);
        await click(q('[data-testid="struggle-total"][data-kind="asked-again"]'));
        expect(q('[data-testid="struggles-none-kind"]')?.textContent).toContain('No asked again in this range.');
        expect(kindsShown()).toEqual([]);
        const quality = q('[data-testid="struggle-bucket"][data-bucket="quality"]')!;
        await click(quality);
        expect(q('[data-testid="struggle-total"][data-kind="asked-again"]')!.getAttribute('aria-pressed')).toBe('false');
        expect(q('[data-testid="struggles-none-kind"]')?.textContent).toContain('No quality catches in this range.');
        await click(quality);
        expect(q('[data-testid="struggles-none-kind"]')).toBeNull();
        expect(kindsShown()).toEqual(['tool-failed', 'garbled', 'cant']);
    });
    it('a bucket tile toggles back (Honest no’s → only that reason → all again)', async () => {
        await mount(<StrugglesView state={STATE} />);
        const b = q('[data-testid="struggle-bucket"][data-bucket="honest-no"]')!;
        await click(b);
        expect(qa('[data-testid="struggle-category"]').map((c) => c.dataset.category)).toEqual(['honest-no']);
        await click(b);
        expect(qa('[data-testid="struggle-category"]').map((c) => c.dataset.category)).toEqual(['app-crash', 'honest-no']);
    });
    it('the "Last reason" cell opens to the WHOLE reason (the server cut it at 120), and closes again', async () => {
        await mount(<StrugglesView state={STATE} />);
        const clip = q('[data-testid="struggle-top-tools"] .obs-clip')!;
        expect(clip.textContent).toBe('the clip is missing…');
        await click(clip);
        expect(clip.getAttribute('aria-expanded')).toBe('true');
        expect(clip.textContent).toBe('the clip is missing on the timeline — put one there first, then ask again.');
        await click(clip);
        expect(clip.textContent).toBe('the clip is missing…');
    });
    it('"More" on a line with no conversation (plain line) shows the uncut words; "Less" shortens', async () => {
        await mount(<StrugglesView state={STATE} />);
        const li = qa('[data-testid="struggle-line"]').find((l) => l.dataset.kind === 'cant')!;
        expect(li.querySelector('.obs-ev-row')!.tagName).toBe('DIV'); // nothing to open: not a button
        const more = li.querySelector('.obs-ev-more') as HTMLElement;
        await click(more);
        expect(li.textContent).toContain('until you unlock it');
        expect(more.textContent).toBe('Less');
        await click(more);
        expect(li.textContent).not.toContain('until you unlock it');
    });
    it('"More" is its own button: it never opens the conversation (no nested click)', async () => {
        const onOpen = vi.fn();
        await mount(<StrugglesView state={STATE} onOpen={onOpen} />);
        const li = qa('[data-testid="struggle-line"]')[0];
        await click(li.querySelector('.obs-ev-more') as HTMLElement);
        expect(onOpen).not.toHaveBeenCalled();
        await click(li.querySelector('button.obs-ev-row') as HTMLElement);
        expect(onOpen).toHaveBeenCalledWith(S1, 'turn-3');
    });
    it('"Show all N" shows every line, "Show fewer" goes back to 15', async () => {
        const many = Array.from({ length: 16 }, (_, i) => line({ kind: 'stopped', at: `2026-11-08T10:${String(10 + i).padStart(2, '0')}:00Z`, text: `Stopped ${i}` }));
        await mount(<StrugglesView state={{ ...STATE, report: { ...REPORT, lines: many, totals: { ...REPORT.totals, stopped: 16 } } }} />);
        expect(qa('[data-testid="struggle-line"]')).toHaveLength(15);
        await click(button('Show all 16'));
        expect(qa('[data-testid="struggle-line"]')).toHaveLength(16);
        await click(button('Show fewer'));
        expect(qa('[data-testid="struggle-line"]')).toHaveLength(15);
    });
});

/* ─────────────── the page: ranges, Page picker, Try again, tabs ─────────────── */
const GUEST: GuestRow = { userId: G2, label: 'Guest 2', email: 'two@example.com', active: true, budgetCents: 2000, spentCents: 1240, createdAt: '2026-11-05T10:00:00Z', lastUsedAt: null };
let urls: string[];
let adStatus: number;
function pageFetch(url: string): Promise<Response> {
    urls.push(url);
    if (url.startsWith('/api/observability/ad?')) {
        if (adStatus === 503) return Promise.resolve(json(503, { ok: false, error: "StoryTown can't reach sign-in right now." }));
        const u = new URL(url, 'http://x');
        const report = aggregateADReport([], { range: u.searchParams.get('range') as '7d', page: u.searchParams.get('page')!, now: Date.parse('2026-11-08T12:00:00Z') });
        return Promise.resolve(json(200, { ok: true, report: { ...report, pages: ['welcome', 'storyboard'] } }));
    }
    if (url.startsWith('/api/observability/ad-struggles')) return Promise.resolve(json(200, { ok: true, ...REPORT, notes: [] }));
    if (url.includes('session=')) {
        return Promise.resolve(json(200, { ok: true, notes: [], conversation: { sessionId: S1, who: 'Person 4821', projectId: null, projectName: null, startedAt: '2026-11-08T10:00:00Z', items: [], unmatchedCalls: [], cost: 0 } }));
    }
    if (url.startsWith('/api/observability/conversations')) {
        const people = url.includes('&user=') ? [{ key: 'k-g2', label: 'Guest 2', isYou: false, research: true, conversations: 0, jobs: 0, cost: 0, lastSeen: '', projects: [] }] : [];
        return Promise.resolve(json(200, { ok: true, sessions: [], jobs: [], people, notes: [] }));
    }
    if (url.startsWith('/api/observability/guests')) return Promise.resolve(json(200, { ok: true, guests: [GUEST], keys: [], gifts: [], giftsError: null }));
    return Promise.resolve(json(500, { ok: false, error: `unexpected ${url}` }));
}

describe('obs-buttons · the page (ranges, Page, Try again, tabs)', () => {
    beforeEach(() => { urls = []; adStatus = 200; vi.stubGlobal('fetch', vi.fn(pageFetch)); });

    it('"24 hours / 7 days / 30 days" re-load the report AND the struggles for that range; the picked one is pressed', async () => {
        await mount(<ObservabilityClient />);
        expect(urls).toContain('/api/observability/ad?range=7d&page=all');
        expect(button('7 days')!.getAttribute('aria-pressed')).toBe('true');
        for (const [label, id] of [['24 hours', '24h'], ['30 days', '30d']] as const) {
            urls = [];
            await click(button(label));
            expect(urls).toContain(`/api/observability/ad?range=${id}&page=all`);
            expect(urls).toContain(`/api/observability/ad-struggles?range=${id}`);
            expect(button(label)!.getAttribute('aria-pressed')).toBe('true');
            expect(button('7 days')!.getAttribute('aria-pressed')).toBe('false');
        }
    });
    it('the Page picker lists the report\'s pages and re-loads for the one picked (back to All pages too)', async () => {
        await mount(<ObservabilityClient />);
        const items = qa('[data-testid="fake-select-item"]').map((b) => b.dataset.value);
        expect(items).toEqual(['all', 'welcome', 'storyboard']);
        urls = [];
        await click(q('[data-testid="fake-select-item"][data-value="welcome"]'));
        expect(urls).toContain('/api/observability/ad?range=7d&page=welcome');
        urls = [];
        await click(q('[data-testid="fake-select-item"][data-value="all"]'));
        expect(urls).toContain('/api/observability/ad?range=7d&page=all');
    });
    it('sign-in unreachable (503): one plain line + "Try again", which really loads again', async () => {
        adStatus = 503;
        await mount(<ObservabilityClient />);
        expect(host.textContent).toContain("StoryTown can't reach sign-in right now.");
        adStatus = 200;
        await click(button('Try again'));
        expect(urls.filter((u) => u.startsWith('/api/observability/ad?'))).toHaveLength(2);
        expect(q('[data-testid="ad-struggles"]')).toBeTruthy();
    });
    it('a Guests name opens People for that guest only; a struggles line later opens ITS conversation with "← People" (not the old guest)', async () => {
        await mount(<ObservabilityClient />);
        await openTab('Guests');
        await click(button('Guest 2'));
        expect(urls.some((u) => u.includes(`&user=${G2}`))).toBe(true);
        expect(q('[data-testid="conv-person"]')?.textContent).toContain('Showing Guest 2');
        await openTab('AD');
        urls = [];
        await click(qa('[data-testid="struggle-line"] button.obs-ev-row')[0]);
        expect(urls).toContain(`/api/observability/conversations?session=${S1}`);
        const back = button(/^← /)!;
        expect(back.textContent).toBe('← People');
        await click(back);
        expect(q('[data-testid="conv-person"]')).toBeNull(); // everyone, not Guest 2
    });
    it('each tab button opens its tab', async () => {
        await mount(<ObservabilityClient />);
        await openTab('People');
        expect(q('[data-testid="people-empty"]')).toBeTruthy();
        await openTab('Guests');
        expect(q('[data-testid="guests"]')).toBeTruthy();
        await openTab('AD');
        expect(q('[data-testid="ad-struggles"]')).toBeTruthy();
    });
});

/* ─────────────── People: a part's text, the back button, recorded jobs ─────────────── */
describe('obs-buttons · a conversation (Show / Hide a part, back)', () => {
    let partOk: boolean;
    const conversation = {
        sessionId: S1, who: 'You', projectId: null, projectName: 'The Long Night', startedAt: '2026-11-08T10:00:00Z', unmatchedCalls: [], cost: 0,
        items: [{ seq: 1, at: '2026-11-08T10:00:00Z', kind: 'ad-reply', payload: { text: 'Hi' },
            calls: [{ id: 'c1', at: '2026-11-08T10:00:00Z', jobId: null, stepIndex: null, page: null, cost: 0, sent: { parts: { voice: { h: 'HV', n: 12 } }, messages: [] }, cameBack: null }] }],
    };
    beforeEach(() => {
        partOk = false;
        urls = [];
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            urls.push(url);
            if (url.includes('parts=')) return partOk ? json(200, { ok: true, parts: { HV: 'You are the AD.' }, missing: [] }) : json(502, { ok: false, error: 'Reading the parts failed: timeout' });
            if (url.includes('session=')) return json(200, { ok: true, notes: [], conversation });
            return json(200, { ok: true, sessions: [], jobs: [], people: [], notes: [] });
        }));
    });
    it('Show asks for that part; a failure is said IN PLACE (no endless loading); Hide + Show tries again and shows the text', async () => {
        const onOpen = vi.fn();
        await mount(<ConversationsTab range="7d" sessionId={S1} onOpen={onOpen} />);
        await click(q('[data-testid="part-toggle"]'));
        expect(urls).toContain('/api/observability/conversations?parts=HV');
        expect(q('[data-testid="part-failed"]')?.textContent).toBe('Reading the parts failed: timeout');
        await click(q('[data-testid="part-toggle"]')); // Hide
        expect(q('[data-testid="part-failed"]')).toBeNull();
        partOk = true;
        await click(q('[data-testid="part-toggle"]')); // Show again → asks again
        expect(urls.filter((u) => u.includes('parts=HV'))).toHaveLength(2);
        expect(q('[data-testid="part-text"]')?.textContent).toBe('You are the AD.');
        expect(q('[data-testid="part-toggle"]')?.textContent).toBe('Hide');
    });
    it('"← People" calls back with no conversation', async () => {
        const onOpen = vi.fn();
        await mount(<ConversationsTab range="7d" sessionId={S1} onOpen={onOpen} />);
        await click(button('← People'));
        expect(onOpen).toHaveBeenCalledWith(null);
    });
});

/* ─────────────── Guests: money, Enter, search, Give Pro, Change date, End Pro, Copy ─────────────── */
let guests: GuestRow[];
let posts: Record<string, unknown>[];
let gifts: ProGiftRow[];
const ACCT: ProAccount = { userId: 'u-ana', email: 'ana@x.com', plan: 'Free', studyOn: false, giftUntil: null, paying: false, handGiven: false };
function guestsFetch(_url: string, init?: RequestInit): Promise<Response> {
    if (!init?.method || init.method === 'GET') return Promise.resolve(json(200, { ok: true, guests: structuredClone(guests), keys: [], gifts: structuredClone(gifts), giftsError: null }));
    const b = JSON.parse(String(init.body)) as Record<string, unknown>;
    posts.push(b);
    const g = guests.find((x) => x.userId === b.userId);
    switch (b.action) {
        case 'addBudget': g!.budgetCents += Number(b.cents); return Promise.resolve(json(200, { ok: true }));
        case 'createGuest': return new Promise((r) => setTimeout(() => {
            guests.push({ ...GUEST, userId: 'g9', label: 'Guest 9', email: String(b.email) });
            r(json(200, { ok: true, userId: 'g9', label: 'Guest 9', existed: true }));
        }, 5));
        case 'searchAccounts': return Promise.resolve(json(200, { ok: true, accounts: [ACCT] }));
        case 'giveProGift': {
            const until = `${String(b.until)}T23:59:59.000Z`;
            gifts = [{ userId: String(b.userId), email: 'ana@x.com', until, active: true, givenAt: '2026-11-08T00:00:00Z', endedAt: null, endReason: null, studyOn: true }];
            return Promise.resolve(json(200, { ok: true, changedDate: false, account: { ...ACCT, plan: 'Pro', studyOn: true, giftUntil: until } }));
        }
        case 'endProGift': gifts = gifts.map((x) => ({ ...x, active: false, until: null })); return Promise.resolve(json(200, { ok: true, account: ACCT }));
    }
    return Promise.resolve(json(400, { ok: false, error: 'unknown action' }));
}
const guestLine = () => q('[data-testid="guests-line"]')?.textContent ?? '';

describe('obs-buttons · Guests', () => {
    beforeEach(() => {
        guests = [structuredClone(GUEST)];
        gifts = [];
        posts = [];
        vi.stubGlobal('fetch', vi.fn(guestsFetch));
    });
    const left = () => q('[data-testid="guest-row"] .obs-num.font-medium')!.textContent;

    it('+ $20 raises the budget by exactly $20 and Left updates from the re-read list', async () => {
        await mount(<GuestsView />);
        expect(left()).toBe('$7.60');
        await click(q('[data-testid="guest-add20"]'));
        expect(posts).toEqual([{ action: 'addBudget', userId: G2, cents: 2000 }]);
        expect(left()).toBe('$27.60');
        expect(guestLine()).toBe('Added $20 to Guest 2');
    });
    it('Add $ refuses 0, a negative and a non-number in plain words (nothing posted); 2.50 posts 250 cents', async () => {
        await mount(<GuestsView />);
        for (const bad of ['0', '-5', 'abc', '0.001']) {
            type(q('[data-testid="guest-add-field"]'), bad);
            await click(q('[data-testid="guest-add"]'));
            expect(guestLine()).toBe('Type an amount in dollars to add to Guest 2 (for example 10).');
        }
        expect(posts).toEqual([]);
        type(q('[data-testid="guest-add-field"]'), '2.50');
        await click(q('[data-testid="guest-add"]'));
        expect(posts).toEqual([{ action: 'addBudget', userId: G2, cents: 250 }]);
        expect(left()).toBe('$10.10');
    });
    it('Enter pressed twice while the first Add is still running sends ONE request', async () => {
        await mount(<GuestsView />);
        const email = q('[data-testid="new-guest-email"]')!;
        type(email, 'new@x.com');
        await act(async () => { email.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
        await act(async () => { email.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
        await flush();
        await flush();
        expect(posts.filter((p) => p.action === 'createGuest')).toHaveLength(1);
    });
    it('Search with nothing typed says what to type (nothing posted)', async () => {
        await mount(<GuestsView />);
        await click(q('[data-testid="gift-search-go"]'));
        expect(guestLine()).toBe('Type part of an email to search.');
        expect(posts).toEqual([]);
    });
    it('Give Pro with no date: plain words, no ask, nothing posted; with a date: "No" does nothing, "Yes" sends that date', async () => {
        await mount(<GuestsView />);
        type(q('[data-testid="gift-search"]'), 'ana');
        await click(q('[data-testid="gift-search-go"]'));
        expect(posts).toEqual([{ action: 'searchAccounts', query: 'ana' }]);
        posts = [];
        await click(q('[data-testid="gift-give"]'));
        expect(guestLine()).toBe('Pick the date ana@x.com Pro ends first.');
        expect(h.asks).toHaveLength(0);
        expect(posts).toEqual([]);
        type(q('[data-testid="gift-date"]'), '2027-02-12');
        h.answer = false;
        await click(q('[data-testid="gift-give"]'));
        expect(h.asks).toHaveLength(1);
        expect(posts).toEqual([]);
        h.answer = true;
        type(q('[data-testid="gift-date"]'), '2027-02-12');
        await click(q('[data-testid="gift-give"]'));
        expect(posts).toEqual([{ action: 'giveProGift', userId: 'u-ana', until: '2027-02-12' }]);
        expect(q('[data-testid="gift-row"]')?.textContent).toContain('Active');
    });
    it('gifts list: Change date asks, then sends the NEW date; End Pro asks (danger) — "No" does nothing, "Yes" ends it', async () => {
        gifts = [{ userId: 'u-ana', email: 'ana@x.com', until: '2027-01-01T04:59:59.000Z', active: true, givenAt: '2026-11-01T00:00:00Z', endedAt: null, endReason: null, studyOn: true }];
        await mount(<GuestsView />);
        type(q('[data-testid="gifts-list"] [data-testid="gift-date"]'), '2027-03-01');
        await click(q('[data-testid="gift-change-date"]'));
        expect(h.asks.at(-1)?.okLabel).toBe('Change date');
        expect(posts).toEqual([{ action: 'giveProGift', userId: 'u-ana', until: '2027-03-01' }]);
        posts = [];
        h.asks = [];
        h.answer = false;
        await click(q('[data-testid="gift-end"]'));
        expect(h.asks[0]).toMatchObject({ okLabel: 'End Pro', danger: true });
        expect(posts).toEqual([]);
        h.answer = true;
        await click(q('[data-testid="gift-end"]'));
        expect(posts).toEqual([{ action: 'endProGift', userId: 'u-ana' }]);
        expect(q('[data-testid="gift-status"]')?.textContent).toContain('Ended');
    });
    it('Copy puts the password on the clipboard ("copied"); a refused clipboard says so in plain words', async () => {
        guests = [structuredClone(GUEST)];
        const writeText = vi.fn(async () => {});
        Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
        vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
            if (init?.method === 'POST') { posts.push(JSON.parse(String(init.body))); return Promise.resolve(json(200, { ok: true, userId: G2, password: 'Kq7mT2vWx9pR4hNs' })); }
            return guestsFetch(url, init);
        }));
        await mount(<GuestsView />);
        await click(q('[data-testid="guest-new-password"]'));
        await click(q('[data-testid="guest-secret-copy"]'));
        expect(writeText).toHaveBeenCalledWith('Kq7mT2vWx9pR4hNs');
        expect(q('[data-testid="guest-secret-copy"]')?.textContent).toBe('copied');
        writeText.mockRejectedValueOnce(new Error('not allowed'));
        await click(q('[data-testid="guest-secret-copy"]'));
        expect(guestLine()).toBe('Could not copy the password (not allowed). Select it and copy it by hand.');
    });
});

/* ─────────────── Models: kind tabs, tool filter, name → detail, Older, score clear, study shelf ─────────────── */
describe('obs-buttons · Models matrix view clicks', () => {
    const MATRIX = buildModelMatrix(GRID, '2026-11-07');
    const data = { grid: [], matrix: MATRIX, grades: [{ tool: MATRIX.kinds[0].tools[0].gradeTool, modelKey: 'x', score: null, note: null, recommended: false }], gradesReady: true };
    const onScore = vi.fn();
    const mountM = () => mount(<ModelsMatrix data={data} held={{ falKey: true }} today="2026-11-07" onScore={onScore} onNote={() => {}} onRecommend={() => {}} study={{ toStudy: [] }} />);

    it('each kind tab switches the matrix and is pressed; To study shows the shelf open', async () => {
        await mountM();
        for (const k of MATRIX.kinds) {
            await click(q(`[data-kindtab="${k.kind}"]`));
            expect(q('.obs-mx')!.dataset.kind).toBe(k.kind);
            expect(q(`[data-kindtab="${k.kind}"]`)!.getAttribute('aria-selected')).toBe('true');
            expect(qa('tr.mx-row').length + qa('tr.mx-older').length).toBeGreaterThan(0);
        }
        await click(q('[data-kindtab="study"]'));
        expect(q('.mx-study-title')!.getAttribute('aria-expanded')).toBe('true');
    });
    it('a tool button filters (greys rows) and "All tools" takes it back', async () => {
        await mountM();
        const tool = qa('.mx-tool[data-tool]').find((b) => qa('tr.mx-row').some(() => true))!;
        await click(tool);
        expect(tool.getAttribute('aria-pressed')).toBe('true');
        expect(q('.mx-hint')).toBeTruthy();
        await click(button('All')); // models-page-filters: the Job row's "All" (was the old Tool row's "All tools")
        expect(tool.getAttribute('aria-pressed')).toBe('false');
        expect(qa('tr.mx-row--dim')).toHaveLength(0);
        expect(q('.mx-hint')).toBeNull();
    });
    it('a model name opens its detail row; the same name closes it', async () => {
        await mountM();
        const name = q('tr.mx-row .mx-mn')!;
        await click(name);
        expect(qa('tr.mx-det')).toHaveLength(1);
        await click(name);
        expect(qa('tr.mx-det')).toHaveLength(0);
    });
    it('"Older (n)" opens the older rows and closes them again', async () => {
        await mountM();
        const kind = MATRIX.kinds.find((k) => k.rows.some((r) => r.older))!;
        await click(q(`[data-kindtab="${kind.kind}"]`));
        const older = q('tr.mx-older .mx-link')!;
        const before = qa('tr.mx-row').length;
        await click(older);
        expect(older.getAttribute('aria-expanded')).toBe('true');
        expect(qa('tr.mx-row').length).toBeGreaterThan(before);
        await click(older);
        expect(qa('tr.mx-row')).toHaveLength(before);
    });
    it('the To study shelf title opens and closes', async () => {
        await mountM();
        const t = q('.mx-study-title')!;
        expect(t.getAttribute('aria-expanded')).toBe('false');
        await click(t);
        expect(t.getAttribute('aria-expanded')).toBe('true');
        await click(t);
        expect(t.getAttribute('aria-expanded')).toBe('false');
    });
});

/* ─────────────── Run map: turns, Failed only, a bar (mouse + keyboard), Show details, Code link ─────────────── */
describe('obs-buttons · Run map', () => {
    const T1: RunTurnLine = { sessionId: S1, turn: 1, at: new Date(Date.now() - 3_600_000).toISOString(), words: 'Make shot 1A move', level: 'ok', ended: true };
    const T2: RunTurnLine = { sessionId: S2, turn: 4, at: new Date(Date.now() - 7_200_000).toISOString(), words: 'Paint the sky', level: 'error', ended: true };
    const step = (id: string, over: Partial<RunStep> = {}): RunStep => ({ id, parentId: null, type: 'tool', name: `Step ${id}`, start: '2026-11-25T10:00:00.000Z', end: '2026-11-25T10:00:02.000Z', level: 'ok', message: null, details: { id }, code: null, ...over });
    const RUN = (s: string, turn: number): RunTurn => ({ sessionId: s, turn, turnId: 't', code: { repo: 'owner/repo', sha: 'abc123', note: null },
        steps: [step('a'), step('b', { start: '2026-11-25T10:00:02.000Z', end: '2026-11-25T10:00:05.000Z', level: 'error', message: 'Shot 1A is locked.', code: { file: 'src/x.ts', symbol: 'moveShot', line: 12 } })] });
    let turns: RunTurnLine[];
    beforeEach(() => {
        urls = [];
        turns = [T1, T2];
        vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            urls.push(url);
            const u = new URL(url, 'http://x');
            if (u.searchParams.get('session')) return json(200, { ok: true, ...RUN(u.searchParams.get('session')!, Number(u.searchParams.get('turn'))) });
            return json(200, { ok: true, turns, note: null });
        }));
    });
    it('a turn in the list loads THAT turn', async () => {
        await mount(<RunMapView days={7} />);
        expect(urls).toContain('/api/observability/run-map?days=7');
        expect(urls).toContain(`/api/observability/run-map?session=${S1}&turn=1`);
        const paint = qa('[data-testid="rm-turn"]').find((b) => b.textContent?.includes('Paint the sky') && !b.closest('[data-testid="rm-broke"]'))!;
        await click(paint);
        expect(urls).toContain(`/api/observability/run-map?session=${S2}&turn=4`);
        expect(paint.className).toContain('rm-turn--on');
    });
    it('"Failed only" shows only failed turns, opens one of THEM, and toggles back; none failed → says so', async () => {
        await mount(<RunMapView days={7} />);
        const chip = button('Failed only')!;
        await click(chip);
        expect(chip.getAttribute('aria-pressed')).toBe('true');
        expect(qa('[data-testid="rm-turn"]').map((b) => b.textContent)).toEqual([expect.stringContaining('Paint the sky')]);
        expect(q('.rm-words')?.textContent).toBe('Paint the sky');
        await click(chip);
        expect(qa('[data-testid="rm-turn"]').length).toBeGreaterThanOrEqual(2);
        act(() => root.unmount());
        turns = [T1];
        await mount(<RunMapView days={7} />);
        await click(button('Failed only'));
        expect(q('[data-testid="rm-none-failed"]')?.textContent).toBe('No failed turns in this range.');
    });
    it('a timeline bar opens its step by click AND by Enter / Space; Show details toggles; Code links to GitHub at the sha', async () => {
        await mount(<RunMapView days={7} />);
        const bars = qa('[data-testid="rm-bar-row"]');
        expect(bars).toHaveLength(2);
        expect(bars[0].getAttribute('role')).toBe('button');
        expect(bars[0].tabIndex).toBe(0);
        await click(bars[0]);
        expect(q('[data-testid="rm-panel"] h2')?.textContent).toBeTruthy();
        await key(bars[1], 'Enter');
        expect(q('[data-testid="rm-panel"]')?.textContent).toContain('Shot 1A is locked.');
        expect(q('[data-testid="rm-code"]')?.getAttribute('href')).toBe('https://github.com/owner/repo/blob/abc123/src/x.ts#L12');
        await key(bars[0], ' ');
        expect(q('[data-testid="rm-panel"]')?.textContent).not.toContain('Shot 1A is locked.');
        await click(button('Show details'));
        expect(q('[data-testid="rm-details"]')?.textContent).toContain('"id": "a"');
        await click(button('Hide details'));
        expect(q('[data-testid="rm-details"]')).toBeNull();
    });
});
