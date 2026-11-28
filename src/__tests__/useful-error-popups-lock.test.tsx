// @vitest-environment jsdom
/* USEFUL ERROR POP-UPS (owner 2026-11-27, the script read's "answered 502" pop-up stayed a minute with only "Try again"):
   "I need to be able to close it ... add a close X. And a quick explanation of how to solve the problem ... a little
   click here to either change the model or add money." Pins:
   1. Every pop-up has a ✕ (aria-label "Close", a real button); it closes the pop-up and the Bell keeps its line.
   2. Each kind (out of credits / bad key / no access / busy / unknown) = WHAT · WHY · HOW + its own fix buttons.
   3. [Use X] comes ONLY from the server's offers = the brains the user's keys reach (the real credit switch).
   4. [Add credits at <maker> ↗] opens the maker's page from its manifest (`billingUrl`) — never a URL in feature code. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const h = vi.hoisted(() => ({ brain: '' }));
vi.mock('@/lib/llm/llm-keys-client', () => ({ setSelectedBrain: (b: string) => { h.brain = b; } }));

import { Toaster } from '@/components/ui/sonner';
import { offerBrains, aiFailurePopup, type AiFix, type BrainOffer } from '@/lib/llm/brain-offer';
import { routeWithCreditSwitch, OutOfCreditsError, _forgetDeadDoorsForTests } from '@/lib/studio-bridge/credit-switch';
import { AllProvidersFailedError, getProviderById } from '@/lib/studio-bridge';
import { bell, useErrorLogStore } from '@/stores/error-log-store';

const claude: BrainOffer = { brain: 'anthropic:claude-opus-5-5', label: 'Claude Opus 5.5', maker: 'Anthropic' };
const openaiBilling = getProviderById('openai-llm')!.billingUrl!;
const fix = (reason: AiFix['reason'], why: string): AiFix => ({ reason, why, maker: 'OpenAI', billingUrl: openaiBilling });
const labels = (o: { fix?: AiFix; offers?: BrainOffer[]; retry?: () => void }) => aiFailurePopup({
    what: 'The script read failed', message: 'The script read failed: something odd.', offers: o.offers ?? [], fix: o.fix, retry: o.retry,
    useBrain: () => undefined, openSettings: () => undefined, openUrl: () => undefined,
});
const wait = async (ok: () => boolean) => { for (let i = 0; i < 50 && !ok(); i++) await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); };

describe('1. the close ✕ closes the pop-up, the Bell keeps the line', () => {
    let root: Root; let host: HTMLElement;
    beforeEach(() => {
        window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia;
        host = document.createElement('div'); document.body.appendChild(host);
        act(() => { root = createRoot(host); root.render(<Toaster />); });
    });
    afterEach(() => { act(() => root.unmount()); host.remove(); });

    it('shows WHAT · WHY · HOW with ✕ "Close"; clicking it removes the pop-up only', async () => {
        const line = 'The script read failed: OpenAI says your credits ran out.';
        bell(line, 'error', undefined, 'Script read');
        await act(async () => { await offerBrains({ what: 'The script read failed', message: line, offers: [claude], fix: fix('credits', 'OpenAI says your account has no credits left') }); });
        await wait(() => !!document.querySelector('[data-sonner-toast]'));
        const t = document.querySelector('[data-sonner-toast]')!;
        expect(t.textContent).toContain('The script read failed.');
        expect(t.textContent).toContain('OpenAI says your account has no credits left. Switch to Claude Opus 5.5, or add credits at OpenAI.');
        expect(t.querySelector('[data-action]')?.textContent).toBe('Use Claude Opus 5.5 instead'); // the main fix = the primary button
        expect(t.querySelector('[data-cancel]')?.textContent).toBe('Add credits at OpenAI ↗');
        const x = t.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!;
        expect(x).toBeTruthy();
        await act(async () => { x.click(); });
        await wait(() => !document.querySelector('[data-sonner-toast]'));
        expect(document.querySelector('[data-sonner-toast]')).toBeNull();
        expect(useErrorLogStore.getState().entries.some((e) => e.message === line)).toBe(true);
    });
    it('the ✕ is on for EVERY pop-up (the one Toaster), top-right', () => {
        const src = readFileSync('src/components/ui/sonner.tsx', 'utf8');
        expect(src).toMatch(/^\s*closeButton\s*$/m);
        expect(src).toMatch(/closeButtonAriaLabel: 'Close'/);
        expect(src).toMatch(/'--toast-close-button-end': '0'/);
    });
});

describe('2. each kind renders its own fix buttons', () => {
    it('out of credits → [Use X instead] + [Add credits at OpenAI ↗]; no other brain → [Add credits] + [Settings]', () => {
        expect(labels({ fix: fix('credits', 'x'), offers: [claude] }).buttons.map((b) => b.label)).toEqual(['Use Claude Opus 5.5 instead', 'Add credits at OpenAI ↗']);
        expect(labels({ fix: fix('credits', 'x') }).buttons.map((b) => b.label)).toEqual(['Add credits at OpenAI ↗', 'Settings']);
    });
    it('bad key → [Fix key in Settings]', () => {
        const p = labels({ fix: fix('key', "OpenAI says this key isn't valid") });
        expect(p.description).toBe("OpenAI says this key isn't valid. Paste a working OpenAI key in Settings → AI keys.");
        expect(p.buttons.map((b) => b.label)).toEqual(['Fix key in Settings']);
    });
    it('no access → [Use X instead] + [Settings]', () => {
        const p = labels({ fix: fix('access', "Your OpenAI account can't use GPT-5.5"), offers: [claude] });
        expect(p.description).toMatch(/^Your OpenAI account can't use GPT-5\.5\. /);
        expect(p.buttons.map((b) => b.label)).toEqual(['Use Claude Opus 5.5 instead', 'Settings']);
    });
    it('busy → [Try again]; unknown → the real message + [Try again] + [Settings]', () => {
        const retry = vi.fn();
        expect(labels({ fix: fix('busy', 'OpenAI is busy right now'), retry }).buttons.map((b) => b.label)).toEqual(['Try again']);
        const u = labels({ retry });
        expect(u.description).toBe('The script read failed: something odd.');
        expect(u.buttons.map((b) => b.label)).toEqual(['Try again', 'Settings']);
    });
    it('[Use X] sets the brain with the Settings setter and retries; [Add credits ↗] opens the manifest page', () => {
        const retry = vi.fn(); const used: string[] = []; const opened: string[] = [];
        const p = aiFailurePopup({ what: 'w', message: 'm', fix: fix('credits', 'x'), offers: [claude], retry, useBrain: (b) => used.push(b), openSettings: () => undefined, openUrl: (u) => opened.push(u) });
        p.buttons[0].onClick(); p.buttons[1].onClick();
        expect(used).toEqual(['anthropic:claude-opus-5-5']);
        expect(retry).toHaveBeenCalledTimes(1);
        expect(opened).toEqual([openaiBilling]);
    });
    it('no status numbers or code names in the words', () => {
        for (const r of ['credits', 'key', 'access', 'busy'] as const) expect(labels({ fix: fix(r, 'OpenAI says no'), offers: [claude] }).description).not.toMatch(/\b\d{3}\b|_|llm/);
    });
});

describe('3–4. the real switch: offers = reachable brains only; billing link = the manifest', () => {
    const job = (keyBag: Record<string, string>) => routeWithCreditSwitch({
        req: { capability: 'llm-chat', model: 'gpt-5.5', messages: [] } as never, keyBag: keyBag as never,
        firstDoor: 'openai-llm', named: true, modelFor: (p) => (p === 'anthropic' ? 'claude-opus-5-5' : 'x'), doing: 'read scripts',
        send: async () => { throw new AllProvidersFailedError('llm-chat', ['openai-llm: OpenAI error (429): You have no credits remaining'], { category: 'rate_limited' } as never); },
    }).catch((e) => e as OutOfCreditsError);
    beforeEach(() => _forgetDeadDoorsForTests());

    it('OpenAI + Anthropic keys → [Use <Anthropic brain>] (no Google: no key) + OpenAI\'s own billing page', async () => {
        const e = await job({ OPENAI_API_KEY: 'sk-test-not-real', ANTHROPIC_API_KEY: 'sk-ant-test-not-real' });
        expect(e).toBeInstanceOf(OutOfCreditsError);
        expect(e.offers.map((o) => o.brain.split(':')[0])).toEqual(['anthropic']);
        expect(e.fix).toEqual({ reason: 'credits', why: 'OpenAI says your account has no credits left', maker: 'OpenAI', billingUrl: openaiBilling });
        const p = labels({ fix: e.fix, offers: e.offers });
        expect(p.buttons.map((b) => b.label)).toEqual([`Use ${e.offers[0].label} instead`, 'Add credits at OpenAI ↗']);
    });
    it('only an OpenAI key → no [Use …] at all', async () => {
        const e = await job({ OPENAI_API_KEY: 'sk-test-not-real' });
        expect(e.offers).toEqual([]);
        expect(labels({ fix: e.fix, offers: e.offers }).buttons.some((b) => b.label.startsWith('Use '))).toBe(false);
    });
    it('every text maker\'s manifest has a billing page; no billing URL is typed in feature code', () => {
        for (const id of ['openai-llm', 'anthropic-llm', 'google-llm', 'openrouter-llm', 'fal-llm']) expect(getProviderById(id)?.billingUrl).toMatch(/^https:\/\//);
        for (const f of ['src/lib/llm/brain-offer.ts', 'src/lib/studio-bridge/credit-switch.ts']) expect(readFileSync(f, 'utf8')).not.toMatch(/https:\/\/[a-z]/);
    });
});
