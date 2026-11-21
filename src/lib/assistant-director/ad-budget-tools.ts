/* ═══════════════════════════════════════════════════════════════
   Assistant Director — the project BUDGET doors (Hole 15, 2026-10-23)
   ───────────────────────────────────────────────────────────────
   ONE ACTION, TWO DOORS. The director can set and read the project's
   spending cap from Settings → Usage (money lives ONLY there —
   Alejandro, 2026-10-24; it used to hide in the AD tab, where he never
   saw it). The AD must be able to do the SAME two things, through the
   SAME store, or the AD answers "I can't do that" and points at the
   wrong place.

     setProjectBudget({ capUsd })  → useADBudgetStore.setCap  (the field's own setter)
     readProjectBudget()           → budgetFor + readProjectSpend (the field's own reader)

   Neither tool re-implements the cap: the setter IS the store action the
   Settings field calls, and the spend reader IS the ONE usage door
   (`readProjectSpend` → `loadUsageEvents` + `sumProjectSpend`), so the AD
   and the panel can never disagree about the cap or about what is spent.

   House laws:
     - Loud errors: an unreadable ledger or no open project is a plain
       refusal naming what is wrong — never a silent "$0 spent".
     - Identity by id: the cap is keyed by the open project's id
       (`currentProjectId()`), never a position.
     - BYOK: nothing here reads a key; this is a tally limit.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool } from './ad-types';
import { useADBudgetStore, budgetFor, formatUsd, currentProjectId } from '@/stores/ad-budget-store';

/**
 * The AD's wording for where this lives — ONE string, also used by the
 * Settings panel's own copy so the AD can never name a different place.
 */
export const BUDGET_SETTINGS_PLACE = 'Settings → Usage';

/** Where the AD of a costly call checks the project's cap line — the SAME reader. */
export async function readProjectBudgetLine(projectId: string | null): Promise<
    | { ok: true; capUsd: number | null; capSince: string | null; spentUsd: number; leftUsd: number | null }
    | { ok: false; error: string }
> {
    const id = String(projectId || '').trim();
    if (!id) return { ok: false, error: 'No project is open, so there is no budget to read.' };
    const entry = budgetFor(id);
    // No cap → nothing spent against it; report plainly (never a phantom $0 spent line).
    if (entry.capUsd == null) {
        return { ok: true, capUsd: null, capSince: null, spentUsd: 0, leftUsd: null };
    }
    const { readProjectSpend } = await import('./ad-budget');
    const spent = await readProjectSpend(id, entry);
    if (spent == null) {
        // Loud: the ledger could not be read — say so, never "$0 spent".
        return { ok: false, error: 'I could not read your usage ledger, so I can\'t say how much of the budget is spent.' };
    }
    return {
        ok: true,
        capUsd: entry.capUsd,
        capSince: entry.capSince,
        spentUsd: spent,
        leftUsd: Math.max(0, entry.capUsd - spent),
    };
}

/* ─── setProjectBudget — the Settings field's own setter, from the AD ─── */

export const setProjectBudget: ADTool = {
    key: 'setProjectBudget',
    area: 'project',
    label: 'Set the project spending budget',
    description:
        'Set (or clear) this project\'s spending budget — the SAME cap as Settings → Usage, ' +
        'and the SAME number the AD checks before any costly call. Give capUsd (e.g. 1 for $1, 0.50 for fifty cents); ' +
        'pass capUsd:null (or omit it) to REMOVE the cap. Reversible and free — it only sets a limit, it never spends. ' +
        'Below the cap the AD runs costly calls without asking; when one would cross it, the AD asks first. ' +
        'Use readProjectBudget first to see the current cap and what is already spent.',
    classification: 'reversible',
    params: [
        {
            id: 'capUsd',
            type: 'number',
            required: false,
            description: 'The cap in dollars (e.g. 1 for $1). Omit or pass null to clear the cap.',
        },
    ],
    run: (args) => {
        const projectId = currentProjectId();
        if (!projectId) {
            return { ok: false, message: 'No project is open, so there is no budget to set. Open or create a project first.' };
        }
        const raw = args.capUsd;
        const clearing = raw === undefined || raw === null || raw === '';
        if (!clearing) {
            const capUsd = Number(raw);
            if (!Number.isFinite(capUsd) || capUsd < 0) {
                return { ok: false, message: `A budget is a number of dollars (e.g. 1 for $1) — got "${String(raw)}". Pass nothing to remove the cap.` };
            }
            // The SAME setter the Settings field calls — never a second place the cap lives.
            useADBudgetStore.getState().setCap(projectId, capUsd);
            return {
                ok: true,
                message: `This project's spending budget is now ${formatUsd(capUsd)}. Under it I won't stop to ask before a costly call; I'll ask when one would go over. You can change it in ${BUDGET_SETTINGS_PLACE}.`,
                data: { projectId, capUsd },
            };
        }
        useADBudgetStore.getState().setCap(projectId, null);
        return {
            ok: true,
            message: `Cleared this project's spending budget — I'll ask before every costly call again. Set a new one any time in ${BUDGET_SETTINGS_PLACE}.`,
            data: { projectId, capUsd: null },
        };
    },
};

/* ─── readProjectBudget — cap, spent, left through the ONE usage door ─── */

export const readProjectBudget: ADTool = {
    key: 'readProjectBudget',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'project',
    label: 'Read the project spending budget',
    description:
        'Read this project\'s spending budget: the cap, what is already spent against it, and what is left — the SAME numbers ' +
        'Settings → Usage shows. Read-only and free. Use it before telling the director what is ' +
        'left, or before setting a new cap with setProjectBudget. Never invent a number — if the cap is unset this says so.',
    classification: 'reversible',
    params: [],
    run: async () => {
        const projectId = currentProjectId();
        const line = await readProjectBudgetLine(projectId);
        if (!line.ok) return { ok: false, message: line.error };
        if (line.capUsd == null) {
            return {
                ok: true,
                message: `This project has no spending budget set — I'll ask before every costly call. You can set one in ${BUDGET_SETTINGS_PLACE}.`,
                data: { projectId, capUsd: null, spentUsd: 0, leftUsd: null },
            };
        }
        return {
            ok: true,
            message: `This project's budget: ${formatUsd(line.capUsd)} cap, ${formatUsd(line.spentUsd)} spent, ${formatUsd(line.leftUsd ?? 0)} left. You can change it in ${BUDGET_SETTINGS_PLACE}.`,
            data: { projectId, capUsd: line.capUsd, capSince: line.capSince, spentUsd: line.spentUsd, leftUsd: line.leftUsd },
        };
    },
};
