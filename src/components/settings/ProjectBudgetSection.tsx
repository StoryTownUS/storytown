'use client';

/* Settings → Usage — the PROJECT BUDGET line (cap + spent + left).
   ───────────────────────────────────────────────────────────────
   Money lives ONLY here (the owner, 2026-10-24). The spending cap
   used to hide in the AD tab; he never saw it. It is the SAME store
   the AD's setProjectBudget tool drives (`useADBudgetStore.setCap`) —
   the field and the AD can never disagree about the cap or the spend.

   ⚠️ THIS IS THE FIELD'S COPY. The AD's own tools live in
   `@/lib/assistant-director/ad-budget-tools` and point at the SAME
   place (`BUDGET_SETTINGS_PLACE`). One string, one place.

   Spend is READ from the ONE usage door (`loadUsageEvents` +
   `sumProjectSpend` in `@/hooks/usage-events`), the SAME ledger this
   Usage tab shows — never a second tally. A failed read is LOUD (a
   Bell entry + "couldn't read Usage"), never a silent "$0 spent".

   BYOK: no keys here. Plain text + numbers, no boxes. */

import React, { useCallback, useEffect, useState } from 'react';
import { useADBudgetStore, formatUsd, EMPTY_BUDGET } from '@/stores/ad-budget-store';
import { useProjectStore } from '@/stores/project-store';
import { loadUsageEvents, sumProjectSpend } from '@/hooks/usage-events';
import { bell } from '@/stores/error-log-store';

export default function ProjectBudgetSection() {
    // SUBSCRIBE to the project id and this project's cap line, so a cap change
    // (here or from the AD) or a project switch re-renders this section. Reading
    // them once (currentProjectId()/budgetFor()) would leave the UI stale.
    const projectId = useProjectStore((st) => st.project?.id ?? null);
    const budget = useADBudgetStore((st) => (projectId ? st.byProject[projectId] : undefined)) ?? EMPTY_BUDGET;
    const [capInput, setCapInput] = useState<string>(budget.capUsd !== null ? String(budget.capUsd) : '');
    const [capError, setCapError] = useState<string | null>(null);
    const [spendData, setSpendData] = useState<{ spent: number; loading: boolean; error: boolean }>({
        spent: 0, loading: true, error: false,
    });

    // Keep the field in step when the cap changes elsewhere (e.g. the AD sets it).
    useEffect(() => {
        setCapInput(budget.capUsd !== null ? String(budget.capUsd) : '');
    }, [budget.capUsd]);

    // Load spend whenever the project or capSince changes. An EFFECT with a
    // cancellation flag — a late resolve must never overwrite newer state.
    useEffect(() => {
        let cancelled = false;
        if (!projectId) {
            setSpendData({ spent: 0, loading: false, error: false });
            return;
        }
        setSpendData((prev) => ({ ...prev, loading: true, error: false }));
        (async () => {
            try {
                const events = await loadUsageEvents({ userId: undefined, channel: 'all', throwOnError: true });
                const spent = sumProjectSpend(events, projectId, budget.capSince);
                if (!cancelled) setSpendData({ spent, loading: false, error: false });
            } catch (err) {
                // LOUD: a failed read must NOT show "$0 spent" — that is the exact
                // way a cap gets blown. Say we couldn't read Usage and bell() it.
                if (cancelled) return;
                console.warn('[project budget] could not read the usage ledger for the budget line', err);
                bell(
                    'Project budget: could not read your usage ledger',
                    'warning',
                    `project=${projectId} · ${err instanceof Error ? err.message : String(err)}`,
                    'project-budget',
                );
                setSpendData({ spent: 0, loading: false, error: true });
            }
        })();
        return () => { cancelled = true; };
    }, [projectId, budget.capSince]);

    const saveCap = useCallback((value: string) => {
        if (!projectId) return;
        const trimmed = value.trim();
        if (trimmed === '') {
            setCapError(null);
            useADBudgetStore.getState().setCap(projectId, null, budget.capSince);
            return;
        }
        const capUsd = Number(trimmed);
        if (!Number.isFinite(capUsd) || capUsd < 0) {
            // LOUD: an invalid cap is not silently dropped — say so under the field.
            setCapError('Enter a number of dollars, or leave it blank for no cap.');
            return;
        }
        setCapError(null);
        useADBudgetStore.getState().setCap(projectId, capUsd, budget.capSince);
    }, [projectId, budget.capSince]);

    const resetSpend = useCallback(() => {
        if (!projectId) return;
        const now = new Date().toISOString();
        useADBudgetStore.getState().setCap(projectId, budget.capUsd, now);
    }, [projectId, budget.capUsd]);

    // Job 48 (approved mockup): ONE line at the very top of Usage —
    // "Spending cap [  ] This project · spent $10.91 · blank = ask every time".
    const spentText = spendData.error
        ? "spent: couldn't read Usage"
        : spendData.loading
            ? 'spent: loading…'
            : budget.capUsd !== null
                ? `spent ${formatUsd(spendData.spent)} of ${formatUsd(budget.capUsd)}`
                : `spent ${formatUsd(spendData.spent)}`;

    return (
        <div data-testid="project-budget">
            <div className="stw-cap">
                <label htmlFor="budget-cap" style={{ fontWeight: 600 }}>Spending cap</label>
                <input
                    id="budget-cap"
                    type="number"
                    min={0}
                    step="1"
                    placeholder="No cap"
                    disabled={!projectId}
                    className={capError ? 'bad' : undefined}
                    value={capInput}
                    onChange={(e) => setCapInput(e.target.value)}
                    onBlur={() => saveCap(capInput)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { (e.target as HTMLInputElement).blur(); } }}
                />
                <span className="stw-note" style={spendData.error ? { color: 'var(--stw-bad)' } : undefined}>
                    {projectId ? `This project · ${spentText} · blank = ask every time` : 'Open a project to set its cap'}
                </span>
                {budget.capUsd !== null && (
                    <button type="button" className="stw-link" onClick={resetSpend} title="Start counting from now">Reset spent</button>
                )}
            </div>
            {capError && <p className="stw-err">{capError}</p>}
        </div>
    );
}
