// @vitest-environment jsdom
/* AD BRAIN DAILY ALARM (owner 2026-11-11): Settings → Usage holds a "Daily alarm" (default $5/day, user can change it,
   stored with the spending cap). When TODAY's assistant-director rows pass it, a loud banner shows in Usage: "The AD
   has used $X today (alarm $Y) — mostly <model>." and (AD-FIX L1, owner 2026-11-17) ONE Bell line per crossing with
   no amount — the red bar left the AD panel. Never blocks work. Bell half: ad-fix-l1.test.tsx. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { UsageEvent } from '@/lib/usageStore';

const ledger = vi.hoisted(() => ({ events: [] as UsageEvent[], fail: false }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/lib/supabase', () => ({ supabase: {} }));
vi.mock('@/hooks/usage-events', async (orig) => ({
    ...(await orig<typeof import('@/hooks/usage-events')>()),
    loadUsageEvents: async () => { if (ledger.fail) throw new Error('usage read failed: down'); return ledger.events; },
}));

import { brainAlarm, AD_BRAIN_TASK } from '@/hooks/usage-events';
import { useADBudgetStore, DEFAULT_DAILY_ALARM_USD } from '@/stores/ad-budget-store';
import { BrainAlarmBanner, BrainAlarmField } from '@/components/settings/BrainAlarm';
import { useErrorLogStore } from '@/stores/error-log-store';

const NOW = new Date(2026, 10, 11, 15, 0).getTime();
const row = (cost: number, model: string, at = NOW - 60_000, task = AD_BRAIN_TASK): UsageEvent => ({
    id: Math.random().toString(36), timestamp: at, channel: 'text', task, provider: 'openai', model,
    latencyMs: 1, estimatedCost: cost, success: true,
});

describe('brainAlarm — the rule', () => {
    it('stays quiet at or under the alarm, and when the alarm is off', () => {
        expect(brainAlarm([row(5, 'gpt-5')], 5, NOW)).toBeNull();
        expect(brainAlarm([row(50, 'gpt-5')], 0, NOW)).toBeNull();
    });
    it('passes → the plain line, naming the model that spent most', () => {
        const a = brainAlarm([row(3, 'gpt-5'), row(2.5, 'claude-sonnet-5-5'), row(1, 'claude-sonnet-5-5')], 5, NOW);
        expect(a?.line).toBe('The AD has used $6.50 today (alarm $5.00) — mostly Claude Sonnet 5.5.'); // AD-FIX M1 (KC8-5): plain names, never raw ids
    });
    it('counts Brain: Auto rows that carry their level (assistant-director:working / :creative)', () => {
        const a = brainAlarm([row(3, 'gpt-5.6-terra', NOW - 60_000, `${AD_BRAIN_TASK}:working`),
            row(3, 'gpt-5.6-sol', NOW - 60_000, `${AD_BRAIN_TASK}:creative`)], 5, NOW);
        expect(a).not.toBeNull();
    });
    it('counts only TODAY and only the AD brain', () => {
        const yesterday = new Date(2026, 10, 10, 23, 59).getTime();
        expect(brainAlarm([row(9, 'gpt-5', yesterday), row(9, 'gpt-5', NOW, 'logline'), row(1, 'gpt-5')], 5, NOW)).toBeNull();
    });
});

let root: Root; let box: HTMLElement;
async function render(ui: React.ReactElement) {
    box = document.createElement('div'); document.body.appendChild(box); root = createRoot(box);
    await act(async () => { root.render(ui); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
async function type(input: HTMLInputElement, value: string) {
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
}
const byTest = (id: string) => box.querySelector(`[data-testid="${id}"]`);

describe('the alarm setting + banners', () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    beforeEach(() => {
        ledger.events = []; ledger.fail = false;
        useADBudgetStore.setState({ dailyAlarmUsd: DEFAULT_DAILY_ALARM_USD });
    });
    afterEach(() => { act(() => root.unmount()); box.remove(); });

    it('defaults to $5/day and the user can change it in Usage', async () => {
        expect(DEFAULT_DAILY_ALARM_USD).toBe(5);
        await render(<BrainAlarmField />);
        const input = box.querySelector('#brain-alarm') as HTMLInputElement;
        expect(input.value).toBe('5');
        await type(input, '12');
        expect(useADBudgetStore.getState().dailyAlarmUsd).toBe(12);
        await type(input, '-3');
        expect(box.textContent).toContain('Enter a number of dollars');
        expect(useADBudgetStore.getState().dailyAlarmUsd).toBe(12);
    });

    it('shows the loud line in Usage once today passes the alarm (the AD panel has no bar — AD-FIX L1: the Bell)', async () => {
        ledger.events = [row(4, 'gpt-5', Date.now()), row(2, 'gpt-5', Date.now())];
        await render(<BrainAlarmBanner />);
        const el = byTest('brain-alarm-usage')!;
        expect(el.getAttribute('role')).toBe('alert');
        expect(el.textContent).toBe('The AD has used $6.00 today (alarm $5.00) — mostly GPT-5.');
        expect(byTest('brain-alarm-ad')).toBeNull();
    });

    it('under the alarm → no banner (and nothing blocks)', async () => {
        ledger.events = [row(1, 'gpt-5', Date.now())];
        await render(<BrainAlarmBanner />);
        expect(box.textContent).toBe('');
    });

    it('a failed ledger read is loud (bell), never a quiet all-clear', async () => {
        ledger.fail = true;
        await render(<BrainAlarmBanner />);
        expect(JSON.stringify(useErrorLogStore.getState())).toContain('AD daily alarm: could not read your usage ledger');
    });
});
