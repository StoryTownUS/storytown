'use client';

/* AD brain DAILY ALARM (owner 2026-11-11, "go").
   ─────────────────────────────────────────────
   `BrainAlarmField` — Settings → Usage: "Daily alarm $[5] · AD brain spend today". Stored in
   `useADBudgetStore.dailyAlarmUsd` (with the spending cap). 0/blank = off.
   `BrainAlarmBanner` — the loud line with the amount, shown ONLY in Settings → Usage once today's
   assistant-director rows pass the alarm. The rule is `brainAlarm` (@/hooks/usage-events), read from
   the ONE usage door. It NEVER blocks work.
   `BrainAlarmBell` (AD-FIX L1, owner 2026-11-17: "i dont really like that alarm bar there maybe in the notification
   bell will be nicer") — no bar in the AD panel any more: ONE Bell line per crossing (`bellBrainAlarm`), with NO
   amount (NO-PRICES: prices only in Settings → Usage) — "The AD has passed your daily alarm — see Settings → Usage";
   the line's button opens Settings → Usage.
   A failed ledger read is LOUD (bell), never a silent "all fine". */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { useADBudgetStore } from '@/stores/ad-budget-store';
import { loadUsageEvents, brainAlarm, type BrainAlarm } from '@/hooks/usage-events';
import { bell } from '@/stores/error-log-store';

const REFRESH_MS = 60_000;

/** The Bell's words for a crossing — no amount (prices live in Settings → Usage). */
export const BRAIN_ALARM_BELL_LINE = 'The AD has passed your daily alarm — see Settings → Usage';
const BELLED_KEY = 'st:brain-alarm-belled';
/** ONE Bell line per crossing: per local day and alarm setting (a raised alarm passed again is a new crossing).
 *  Remembered across reloads. Returns true when it rang. */
export function bellBrainAlarm(alarm: BrainAlarm | null, now = Date.now()): boolean {
    if (!alarm) return false;
    const d = new Date(now);
    const key = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}|${alarm.alarm}`;
    let last: string | null = null;
    try { last = localStorage.getItem(BELLED_KEY); } catch { /* private mode: rings once per session */ }
    if (last === key || rangThisSession === key) return false;
    rangThisSession = key;
    try { localStorage.setItem(BELLED_KEY, key); } catch { /* private mode */ }
    bell(BRAIN_ALARM_BELL_LINE, 'warning', `Mostly ${alarm.model}. A warning only — nothing is stopped.`, 'brain-alarm', undefined, 'cost');
    return true;
}
let rangThisSession: string | null = null;

/** Today's AD brain alarm, re-read every minute, after each AI result and on focus. */
function useBrainAlarm(): BrainAlarm | null {
    const { user } = useAuth();
    const alarmUsd = useADBudgetStore((s) => s.dailyAlarmUsd);
    const [alarm, setAlarm] = useState<BrainAlarm | null>(null);
    const belled = useRef(false);

    const check = useCallback(async () => {
        try {
            const events = await loadUsageEvents({ userId: user?.id, channel: 'text', throwOnError: true });
            setAlarm(brainAlarm(events, alarmUsd));
            belled.current = false;
        } catch (err) {
            if (!belled.current) {
                belled.current = true;
                bell('AD daily alarm: could not read your usage ledger', 'warning',
                    err instanceof Error ? err.message : String(err), 'brain-alarm');
            }
        }
    }, [user?.id, alarmUsd]);

    useEffect(() => {
        void check();
        const id = window.setInterval(check, REFRESH_MS);
        const again = () => { void check(); };
        window.addEventListener('st:ai-result', again);
        window.addEventListener('focus', again);
        return () => {
            window.clearInterval(id);
            window.removeEventListener('st:ai-result', again);
            window.removeEventListener('focus', again);
        };
    }, [check]);
    return alarm;
}

/** The loud line WITH the amount — Settings → Usage only. */
export function BrainAlarmBanner() {
    const alarm = useBrainAlarm();
    if (!alarm) return null;
    return (
        <div role="alert" data-testid="brain-alarm-usage" style={{
            margin: '6px 8px', padding: '8px 10px', borderRadius: 4, fontWeight: 600, fontSize: 13,
            background: 'rgba(220, 38, 38, 0.15)', border: '1px solid rgba(220, 38, 38, 0.7)', color: '#fca5a5',
        }}>
            {alarm.line}
        </div>
    );
}

/** No UI: watches the alarm and rings the Bell once per crossing (mounted with the AD, which is always in the workspace). */
export function BrainAlarmBell() {
    const alarm = useBrainAlarm();
    useEffect(() => { bellBrainAlarm(alarm); }, [alarm]);
    return null;
}

export function BrainAlarmField() {
    const alarmUsd = useADBudgetStore((s) => s.dailyAlarmUsd);
    const [input, setInput] = useState(String(alarmUsd));
    const [error, setError] = useState<string | null>(null);
    useEffect(() => { setInput(String(alarmUsd)); }, [alarmUsd]);

    const save = (value: string) => {
        const n = value.trim() === '' ? 0 : Number(value);
        if (!Number.isFinite(n) || n < 0) {
            setError('Enter a number of dollars, or 0 to turn the alarm off.');
            return;
        }
        setError(null);
        useADBudgetStore.getState().setDailyAlarm(n);
    };

    return (
        <div data-testid="brain-alarm-field">
            <div className="stw-cap">
                <label htmlFor="brain-alarm" style={{ fontWeight: 600 }}>Daily alarm</label>
                <input
                    id="brain-alarm"
                    type="number"
                    min={0}
                    step="1"
                    className={error ? 'bad' : undefined}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onBlur={() => save(input)}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                />
                <span className="stw-note">AD brain spend per day · a warning only, never stops work · 0 = off</span>
            </div>
            {error && <p className="stw-err">{error}</p>}
        </div>
    );
}
