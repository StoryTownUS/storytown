/* ═══════════════════════════════════════════════════════════════
   Hole 15 proof — setProjectBudget / readProjectBudget (2026-10-23)

   ONE ACTION, TWO DOORS: the director can set and read the project's
   budget in Settings → Usage (money lives ONLY there — Alejandro,
   2026-10-24); the AD can
   now do the SAME through these tools, backed by the SAME store
   (`useADBudgetStore.setCap` — the field's own setter) and the SAME
   spend reader (`readProjectSpend` → the ONE usage ledger). No second
   source of truth anywhere.

   Also proves:
     - setProjectBudget is REVERSIBLE — it runs WITHOUT the cost/spend
       gate's approval (the executor gates only `costly` tools).
     - It registers in the AD registry AND the headless MCP listing
       (internalTools derives from AD_TOOLS — never a second copy).
     - Loud errors: an unreadable ledger is a refusal, never "$0 spent".
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach } from 'vitest';

/** Swap the ledger the reader sees — a stand-in, never a private tally. */
const ledger = vi.hoisted(() => ({ events: [] as unknown[], broken: false }));

vi.mock('@/hooks/usage-events', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/hooks/usage-events')>();
    return {
        ...actual,
        loadUsageEvents: async () => {
            if (ledger.broken) throw new Error('ledger down');
            return ledger.events as Awaited<ReturnType<typeof actual.loadUsageEvents>>;
        },
    };
});

import { setProjectBudget, readProjectBudget, BUDGET_SETTINGS_PLACE } from '@/lib/assistant-director/ad-budget-tools';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { getADTool, AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { internalTools } from '@/lib/assistant-director/ad-outside';
import { useADBudgetStore, budgetFor } from '@/stores/ad-budget-store';
import { useProjectStore } from '@/stores/project-store';

const PROJECT_ID = 'd7c5dec3-hole15';
const evt = (cost: number) =>
    ({ projectId: PROJECT_ID, timestamp: Date.now(), estimatedCost: cost, model: 'proof' }) as never;

beforeEach(() => {
    ledger.events = [];
    ledger.broken = false;
    useADBudgetStore.setState({ byProject: {} });
    useProjectStore.setState({ project: { id: PROJECT_ID, name: 'Hole 15' } } as never);
});

describe('setProjectBudget + readProjectBudget (Hole 15)', () => {
    it('set 1 → read: cap 1, spent from the ONE ledger, left = cap − spent — no approval needed', async () => {
        ledger.events = [evt(0.25)];

        // Reversible → the executor must NOT demand approval (no gate for a cap set).
        const set = await executeADTool({ tool: 'setProjectBudget', args: { capUsd: 1 } });
        expect(set.status).toBe('done');

        // The SAME store the Settings → Usage budget field binds to.
        expect(budgetFor(PROJECT_ID).capUsd).toBe(1);

        const read = await executeADTool({ tool: 'readProjectBudget' });
        expect(read.status).toBe('done');
        expect(read.result).toMatchObject({ ok: true, data: { capUsd: 1, spentUsd: 0.25, leftUsd: 0.75 } });
        // Points at the RIGHT place — money lives ONLY in Settings → Usage.
        expect(BUDGET_SETTINGS_PLACE).toBe('Settings → Usage');
        expect(String(read.result.message)).toContain(BUDGET_SETTINGS_PLACE);
    });

    it('setProjectBudget(null) clears the cap entirely (drops the line, like the field does)', async () => {
        useADBudgetStore.getState().setCap(PROJECT_ID, 1);
        expect(budgetFor(PROJECT_ID).capUsd).toBe(1);

        const clear = await executeADTool({ tool: 'setProjectBudget', args: { capUsd: null } });
        expect(clear.status).toBe('done');
        expect(budgetFor(PROJECT_ID).capUsd).toBeNull();

        const read = await executeADTool({ tool: 'readProjectBudget' });
        expect(read.status).toBe('done');
        expect(read.result.data).toMatchObject({ capUsd: null });
        expect(String(read.result.message)).toContain('no spending budget');
    });

    it('both tools are registered in the AD registry AND the MCP listing, ungated (reversible)', () => {
        expect(getADTool('setProjectBudget')).toBe(setProjectBudget);
        expect(getADTool('readProjectBudget')).toBe(readProjectBudget);
        expect(AD_TOOLS).toContain(setProjectBudget);
        expect(AD_TOOLS).toContain(readProjectBudget);

        const names = internalTools().map((t) => t.name);
        expect(names).toContain('setProjectBudget');
        expect(names).toContain('readProjectBudget');
        // Reversible levers never ask-first in the MCP either.
        for (const t of internalTools()) {
            if (t.name === 'setProjectBudget' || t.name === 'readProjectBudget') {
                expect(t.asksFirst).toBe(false);
            }
        }
    });

    it('loud refusals: bad amounts refuse; an unreadable ledger is never a silent "$0 spent"', async () => {
        for (const bad of [-1, Number.NaN]) {
            const res = await setProjectBudget.run({ capUsd: bad });
            expect(res.ok).toBe(false);
        }
        ledger.broken = true;
        // With no cap the reader never touches the ledger — set one first.
        useADBudgetStore.getState().setCap(PROJECT_ID, 1);
        const read = await readProjectBudget.run({});
        expect(read.ok).toBe(false);
        expect(String(read.message)).toMatch(/could not read/i);
    });

    it('with no open project the tools refuse plainly (identity by id, never by position)', async () => {
        useProjectStore.setState({ project: null } as never);
        expect((await setProjectBudget.run({ capUsd: 1 })).ok).toBe(false);
        expect((await readProjectBudget.run({})).ok).toBe(false);
    });
});
