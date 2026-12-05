/**
 * Plan tab render smoke test without a browser (react-dom/server). Jobs 50/53/54, layout Job 55:
 * top line = just the plan name; the Pro block has slider + prices + motto/no-fees on the LEFT and the
 * ONE action button on the RIGHT of the same row; no "What each plan includes"; research switch, then
 * Cloud storage LAST. Pro: "Switch to Free" is a real visible button. Quotas/prices from plans.ts.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
// Payments switch ON for these layout tests (PAYMENTS_OPEN is read at import time).
vi.hoisted(() => { process.env.NEXT_PUBLIC_PAYMENTS_OPEN = '1'; });
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NO_FEES_LINE, PLAN_MOTTO, PRO_STORAGE_STOPS, proOffer, yearlySavingPercent } from '@/lib/plans';
import { SWITCH_TO_FREE_NOTE } from '@/lib/billing/plan-change';

let mockTier = 'free';
let mockGb: number | null = null;
let mockGbError: string | null = null;
let mockSignedOut = false;
vi.mock('@/lib/auth', () => ({
    useAuth: () => ({ planKnown: true,
        user: mockSignedOut ? null : { id: 'u1', email: 'a@b.c', user_metadata: {} },
        tier: mockTier, proStorageGb: mockGb, proStorageError: mockGbError,
        refreshTier: async () => mockTier,
    }),
}));

import PlanTab from '@/components/settings/PlanTab';

const render = () => renderToStaticMarkup(React.createElement(PlanTab));
const text = (html: string) => html.replace(/<[^>]+>/g, '');
const esc = (s: string) => renderToStaticMarkup(React.createElement(React.Fragment, null, s));

describe('Plan tab (Job 55 layout)', () => {
    beforeEach(() => { mockTier = 'free'; mockGb = null; mockGbError = null; mockSignedOut = false; });

    it('top = the pitch (motto + support line), no repeated plan-name lines (owner 2026-11-02)', () => {
        const html = render();
        const start = html.indexOf('data-testid="plan-overview"');
        const ov = html.slice(start, html.indexOf('</div>', start));
        expect(ov).toContain('data-testid="plan-motto"');
        expect(ov).toContain('data-testid="plan-no-fees"');
        expect(html).not.toContain('data-testid="plan-name"');
        expect(html.indexOf('data-testid="plan-overview"')).toBeLessThan(html.indexOf('data-testid="plan-pro-row"'));
    });

    it('Free: yearly first + picked, Choose button in the ONE top row (before the slider), pitch above', () => {
        const html = render();
        const row = html.indexOf('data-testid="plan-pro-row"');
        const order = [
            html.indexOf('data-testid="plan-motto"'),
            html.indexOf('data-testid="plan-no-fees"'),
            row,
            html.indexOf('data-testid="plan-prices"'),
            html.indexOf('stw-pro-left', row),
            html.indexOf('data-testid="plan-big-price"', row),
            html.indexOf('stw-pro-right', row),
            html.indexOf('data-testid="plan-upgrade"'),
            html.indexOf('data-testid="plan-upgrade-note"'),
            html.indexOf('data-testid="plan-storage"'),
        ];
        expect(row).toBeGreaterThan(-1);
        expect(order.every((v, i, a) => v > -1 && (i === 0 || v > a[i - 1]))).toBe(true);
        // The buy button sits INSIDE the top row (owner 2026-11-06), not under the slider.
        expect(html.slice(row, html.indexOf('stw-pro-under', row))).toContain('data-testid="plan-upgrade"');
        expect(html).toContain(esc(PLAN_MOTTO));
        expect(html).toContain(esc(NO_FEES_LINE));
        expect(html).toMatch(/<button[^>]*data-testid="plan-upgrade"[^>]*>Choose 10 GB<\/button>/);
        expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*data-testid="plan-upgrade"/);
        expect(html).toMatch(/role="radio" aria-checked="true"[^>]*data-testid="plan-price-yearly"/);
        expect(html).toMatch(/role="radio" aria-checked="false"[^>]*data-testid="plan-price-monthly"/);
        expect(text(html)).toContain('10 GB · $48 a year + tax');
        expect(html).not.toContain('plan-switch-free');
        // Savings (owner 2026-11-02): "Save up to 50%" by the toggle, a badge per stop (biggest one lit), the big one by the price.
        expect(text(html)).toContain('Save up to 50% yearly');
        expect(html).toContain('data-testid="plan-stop-save-10">Save 33%');
        expect(html).toMatch(/stw-stop-save top" data-testid="plan-stop-save-100">Save 50%/);
        expect(html).toContain('data-testid="plan-big-save">Save 33%');
        // 'Best value' sits on the stop that saves the most (computed), once.
        expect(html.match(/data-testid="plan-best-value"/g)).toHaveLength(1);
        expect(html).toMatch(/data-testid="plan-storage-stop-100"[^>]*>100 GB<span[^>]*>Save 50%<\/span><span class="stw-best" data-testid="plan-best-value">Best value<\/span>/);
        expect(html).not.toMatch(/Billing|Solo|Studio/);
    });

    it('no "What each plan includes"; research switch next, Cloud storage LAST', () => {
        const html = render();
        expect(html).not.toContain('What each plan includes');
        expect(html).not.toContain('plan-includes');
        const pro = html.indexOf('data-testid="plan-pro-offer"');
        const research = html.indexOf('data-testid="plan-research"');
        const cloud = html.indexOf('data-testid="plan-cloud-storage"');
        expect(pro).toBeGreaterThan(-1);
        expect(research).toBeGreaterThan(pro);
        expect(cloud).toBeGreaterThan(research);
        // AD-O1c (owner 2026-11-05): the SAME switch now also covers the Assistant Director, and says so.
        expect(text(html)).toContain('Contribute my directing decisions and Assistant Director interactions to research (anonymized). Off by default.');
        expect(text(html)).toContain('Turning this off deletes what you already contributed. Your own record stays yours.');
        expect(html.match(/data-testid="plan-research"/g)).toHaveLength(1);
    });

    it('Free: the slider has exactly the three stops and sits on 10 GB', () => {
        const html = render();
        expect(html).toMatch(/<input[^>]*type="range"[^>]*min="0"[^>]*max="2"[^>]*step="1"[^>]*value="0"/);
        const ticks = [...html.matchAll(/data-testid="plan-storage-stop-\d+"[^>]*>([^<]+)</g)].map(m => m[1]);
        expect(ticks).toEqual(PRO_STORAGE_STOPS.map(s => `${s.gb} GB`));
        expect(html).not.toContain('plan-storage-yours');
    });

    it.each(PRO_STORAGE_STOPS.map(s => s.gb))('Pro on %s GB: "Your plan" on their stop, button waits for Stripe, Switch to Free visible', (gb) => {
        mockTier = 'pro';
        mockGb = gb;
        const html = render();
        expect(html).toContain(`<b data-testid="plan-storage-value">${gb} GB</b><span data-testid="plan-storage-yours"> · Your plan</span>`);
        expect(html).toContain(`data-testid="plan-big-save">Save ${yearlySavingPercent(gb)}%</span>`); // follows the slider
        expect(html).not.toContain('plan-upgrade');
        // Before Stripe says the interval, never offer a maybe-no-op change.
        expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-testid="plan-change"[^>]*>Checking your plan…<\/button>/);
        // Owner rule: cancelling as easy as buying — a real button (stw-btn), live, with the plain words.
        expect(html).toMatch(/<button type="button" class="stw-btn" data-testid="plan-switch-free">Switch to Free<\/button>/);
        expect(text(html)).toContain(SWITCH_TO_FREE_NOTE);
        expect(SWITCH_TO_FREE_NOTE).toBe('Your work stays; cloud uploads above 500 MB pause.');
        expect(html).toContain('data-testid="plan-manage"');
    });

    it.each(['solo', 'studio'])("legacy '%s' is treated as Pro", (t) => {
        mockTier = t;
        const html = render();
        expect(html).toContain('plan-switch-free');
    });

    it('signed out: Upgrade is off and says to sign in', () => {
        mockSignedOut = true;
        const html = render();
        expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-testid="plan-upgrade"/);
        expect(text(html)).toContain('Sign in to upgrade');
    });

    it('Pro: a failed stop read is said on the tab (loud)', () => {
        mockTier = 'pro';
        mockGbError = 'column user_tiers.pro_storage_gb does not exist';
        const html = render();
        expect(html).toContain('data-testid="plan-storage-error"');
        expect(text(html)).toContain('column user_tiers.pro_storage_gb does not exist');
    });

    it('Free never shows the stop-read error', () => {
        mockGbError = 'boom';
        expect(render()).not.toContain('plan-storage-error');
    });
});
