/**
 * Job 50 — Free / Pro plan model. src/lib/plans.ts is the ONE source:
 * quotas, prices (yearly first), tier → plan mapping, the meter line, and the
 * source-level shape of the Plan tab + header (Free/Pro, never Solo/Studio).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    FREE, PRO, PLANS, PRO_PRICES, PRO_OFFER, NO_FEES_LINE, MB, GB,
    planFor, formatBytes, storageLine, cloudProjectsWords, historyWords, priceWords,
    PRO_STORAGE_STOPS, PRO_DEFAULT_STOP, ALL_PLANS, proStorageStop, proOffer, proStopLabel,
} from '@/lib/plans';

const src = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

describe('plans — the numbers', () => {
    it('Free: 3 cloud projects, 500 MB, 30 days of history', () => {
        expect(FREE).toMatchObject({ id: 'free', name: 'Free', cloudProjects: 3, bytes: 500 * MB, historyDays: 30 });
    });
    it('Pro: unlimited cloud projects, 10 GB, unlimited history', () => {
        expect(PRO).toMatchObject({ id: 'pro', name: 'Pro', cloudProjects: Infinity, bytes: 10 * GB, historyDays: Infinity });
    });
    it('PLANS is keyed by id', () => {
        expect(PLANS.free).toBe(FREE);
        expect(PLANS.pro).toBe(PRO);
    });
    it('Pro is $48 a year ($4/mo) or $6 month-to-month', () => {
        expect(PRO_PRICES.yearly.perYear).toBe(48);
        expect(PRO_PRICES.yearly.perMonth).toBe(4);
        expect(PRO_PRICES.monthly.perMonth).toBe(6);
    });
    it('the offer shows yearly FIRST, monthly second, in the owner\'s words', () => {
        expect(PRO_OFFER.map(o => o.id)).toEqual(['yearly', 'monthly']);
        expect(PRO_OFFER[0].label).toBe('$4/mo, billed $48 a year');
        expect(PRO_OFFER[1].label).toBe('$6 month-to-month');
    });
    it('the no-fees line', () => {
        expect(NO_FEES_LINE).toMatch(/own keys/); expect(NO_FEES_LINE).not.toMatch(/every tool free/i); // owner 2026-11-02: not 'free' — users pay providers
    });
});

describe('planFor(tier)', () => {
    it("'free' → Free", () => expect(planFor('free')).toBe(FREE));
    it("'pro' → Pro", () => expect(planFor('pro')).toBe(PRO));
    it("legacy 'solo' and 'studio' → Pro", () => {
        expect(planFor('solo')).toBe(PRO);
        expect(planFor('studio')).toBe(PRO);
    });
    it('unknown / missing → Free (never Pro by accident)', () => {
        expect(planFor(undefined)).toBe(FREE);
        expect(planFor(null)).toBe(FREE);
        expect(planFor('')).toBe(FREE);
        expect(planFor('enterprise')).toBe(FREE);
    });
});

describe('Pro storage stops (Job 53)', () => {
    it('exactly three stops, 10 GB first (minimum + default), owner prices', () => {
        expect(PRO_STORAGE_STOPS).toEqual([
            { gb: 10, yearlyPerMonth: 4, yearlyTotal: 48, monthly: 6 },
            { gb: 50, yearlyPerMonth: 6, yearlyTotal: 72, monthly: 10 },
            { gb: 100, yearlyPerMonth: 7, yearlyTotal: 84, monthly: 14 },
        ]);
        expect(PRO_DEFAULT_STOP.gb).toBe(10);
    });
    it('yearly is 12× the yearly per-month price at every stop, and cheaper than monthly', () => {
        for (const s of PRO_STORAGE_STOPS) {
            expect(s.yearlyPerMonth * 12).toBe(s.yearlyTotal);
            expect(s.yearlyPerMonth).toBeLessThan(s.monthly);
        }
    });
    it.each([
        [10, '$4/mo, billed $48 a year', '$6 month-to-month', '$4/mo, billed $48 a year or $6 month-to-month'],
        [50, '$6/mo, billed $72 a year', '$10 month-to-month', '$6/mo, billed $72 a year or $10 month-to-month'],
        [100, '$7/mo, billed $84 a year', '$14 month-to-month', '$7/mo, billed $84 a year or $14 month-to-month'],
    ])('%s GB: Pro bytes, label, offer yearly first, price words, meter', (gb, yearly, monthly, words) => {
        const p = planFor('pro', gb);
        expect(p).toMatchObject({ id: 'pro', name: 'Pro', bytes: gb * GB, cloudProjects: Infinity, historyDays: Infinity });
        expect(planFor('pro', gb)).toBe(p); // identity-stable
        expect(planFor('solo', gb)).toBe(p);
        expect(planFor('studio', gb)).toBe(p);
        expect(proStorageStop(gb).gb).toBe(gb);
        expect(proStopLabel(proStorageStop(gb))).toBe(`${gb} GB`);
        expect(proOffer(gb).map(o => o.id)).toEqual(['yearly', 'monthly']);
        expect(proOffer(gb)[0].label).toBe(yearly);
        expect(proOffer(gb)[1].label).toBe(monthly);
        expect(priceWords(p)).toBe(words);
        expect(storageLine(1 * GB, p).text).toBe(`1 GB of ${gb} GB · ${Math.round(100 / gb)}% full`);
        expect(storageLine(0, p, false).text).toBe(`Nothing in the cloud yet · ${gb} GB free`);
        expect(ALL_PLANS).toContain(p);
    });
    it('missing / unknown stop → 10 GB (never more by accident)', () => {
        for (const g of [undefined, null, 0, 20, 99, 1000, -10, NaN]) {
            expect(planFor('pro', g)).toBe(PRO);
            expect(proStorageStop(g)).toBe(PRO_DEFAULT_STOP);
            expect(proOffer(g)).toEqual(PRO_OFFER);
        }
        expect(planFor('pro')).toBe(PRO);
    });
    it('Free ignores the stop: still 500 MB · 3 cloud projects · 30 days', () => {
        for (const g of [10, 50, 100, null]) {
            expect(planFor('free', g)).toBe(FREE);
            expect(planFor(undefined, g)).toBe(FREE);
        }
        expect(FREE).toMatchObject({ bytes: 500 * MB, cloudProjects: 3, historyDays: 30 });
    });
    it('ONE plan named Pro — no other paid plan names anywhere in plans.ts or the Plan tab', () => {
        expect(new Set(ALL_PLANS.filter(p => p.id === 'pro').map(p => p.name))).toEqual(new Set(['Pro']));
        for (const s of [src('lib/plans.ts'), src('components/settings/PlanTab.tsx'), src('components/settings/ProStorageSlider.tsx')]) {
            expect(s).not.toMatch(/Pro Plus|Pro\+|Studio plan|Premium|Business|Enterprise|Team plan/i);
        }
        expect(PRO.includes.join(' ')).toContain('10 GB, 50 GB or 100 GB');
    });
});

describe('meter words', () => {
    it('formatBytes: whole sizes stay whole', () => {
        expect(formatBytes(100 * MB)).toBe('100 MB');
        expect(formatBytes(50 * GB)).toBe('50 GB');
        expect(formatBytes(1.25 * GB)).toBe('1.25 GB');
        expect(formatBytes(10)).toBe('1 MB');
    });
    it('Free line reads "of 500 MB" (not 1 GB)', () => {
        const l = storageLine(200 * MB, FREE);
        expect(l.text).toBe('200 MB of 500 MB · 40% full');
        expect(l.over).toBe(false);
        expect(l.text).not.toMatch(/1 GB/);
    });
    it('Pro line reads "of 10 GB"', () => {
        expect(storageLine(5 * GB, PRO).text).toBe('5 GB of 10 GB · 50% full');
    });
    it('over quota is said and the bar caps at 100%', () => {
        const l = storageLine(600 * MB, FREE);
        expect(l.over).toBe(true);
        expect(l.pct).toBe(100);
        expect(l.text).toMatch(/— over$/);
    });
    it('empty cloud shows the plan\'s free space', () => {
        expect(storageLine(0, FREE, false).text).toBe('Nothing in the cloud yet · 500 MB free');
    });
    it('plain words for projects and history', () => {
        expect(priceWords(FREE)).toBe('$0');
        expect(priceWords(PRO)).toBe('$4/mo, billed $48 a year or $6 month-to-month');
        expect(cloudProjectsWords(FREE)).toBe('3 cloud projects at a time');
        expect(cloudProjectsWords(PRO)).toBe('Unlimited cloud projects');
        expect(historyWords(FREE)).toBe('30 days of version history');
        expect(historyWords(PRO)).toBe('Full version history');
    });
});

describe('wiring (source shape)', () => {
    const meter = src('components/settings/CloudStorageMeter.tsx');
    const tab = src('components/settings/PlanTab.tsx');
    const panel = src('components/SettingsPanel.tsx');
    const auth = src('lib/auth.tsx');
    const mig = readFileSync(join(__dirname, '..', '..', 'supabase/migrations/008_plans.sql'), 'utf8');

    it('meter reads the quota from planFor(tier, proStorageGb) — no hardcoded 1 GB', () => {
        expect(meter).toMatch(/planFor\(tier, proStorageGb\)/);
        expect(meter).not.toMatch(/QUOTA_BYTES|1024 \*\* 3/);
    });
    it('Plan tab: Upgrade is LIVE (Job 54) → checkout; Pro → Manage subscription; no-fees line, prices from plans.ts', () => {
        expect(tab).toMatch(/'plan-upgrade'/);
        expect(tab).not.toMatch(/className="stw-btn g" disabled\b(?!=)/);
        expect(tab).not.toMatch(/Payments coming soon/);
        expect(tab).toMatch(/startCheckout\(shownStop\.gb, interval\)/);
        expect(tab).toMatch(/openBillingPortal\(\)/);
        expect(tab).toMatch(/NO_FEES_LINE/);
        expect(tab).toMatch(/maxYearlySavingPercent\(\)/);
        expect(tab).toMatch(/<ProStorageSlider /);
        expect(tab).not.toMatch(/\$\d/); // no prices typed in the component
        expect(src('components/settings/ProStorageSlider.tsx')).not.toMatch(/\$\d|\b(10|50|100)\s*GB/);
        // The Plan tab never touches a Stripe secret or the SDK — only our own /api/billing routes.
        expect(tab).not.toMatch(/STRIPE_|from 'stripe'|sk_(test|live)/);
        expect(src('lib/billing/billing-client.ts')).not.toMatch(/STRIPE_|from 'stripe'|sk_(test|live)/);
    });
    it('Settings renders the Plan tab; header shows the plan name', () => {
        expect(panel).toMatch(/<PlanTab \/>/);
        expect(panel).toMatch(/planFor\(tier\)\.name/);
        expect(panel).not.toMatch(/'Solo'|'Studio'/);
    });
    it("UserTier includes 'pro' and the migration widens the check", () => {
        expect(auth).toMatch(/export type UserTier = 'free' \| 'pro' \| 'solo' \| 'studio'/);
        expect(mig).toMatch(/CHECK \(tier IN \('free', 'pro', 'solo', 'studio'\)\)/);
        expect(mig).not.toMatch(/storage\.objects|POLICY/i);
    });
});
