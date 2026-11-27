"use client";

/* ═══════════════════════════════════════════════════════════════
   AD Budget — the director's per-project spending CAP
   ───────────────────────────────────────────────────────────────
   The Assistant Director asks before any 'costly' tool (money on the
   user's own key). A project can carry a cap: under it, costly tools
   that fit run without asking; when one would cross it, the AD asks.

   Keyed by projectId — identity by id, never array position. The same
   projectId the app already uses (x-project-id: useProjectStore's
   project.id), so a cap always belongs to the film it was set on.

   ⚠️ THIS STORE HOLDS NO SPEND. It is the cap and nothing else.
   "Spent" is NOT tallied here — it is READ from the ONE usage door
   (`loadUsageEvents` + `sumProjectSpend` in @/hooks/useUsageData), the
   SAME data Settings → Usage shows. Two tallies would drift; one door
   cannot. So there is no addSpend/resetSpent on purpose: the real bill
   (usage_events.est_cost) is the only source of spend.

   BYOK: no keys live here — this is a tally limit, not a credential store.
   ═══════════════════════════════════════════════════════════════ */

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useProjectStore } from "./project-store";

/** One project's budget line. capUsd null = no cap (today's behavior). */
export interface ADBudgetEntry {
    /** The cap in USD, or null when none is set. */
    capUsd: number | null;
    /**
     * ISO timestamp the cap's window starts at — spend before it does not
     * count against the cap (a director can raise a cap "from now").
     * null = count from the beginning of the usage ledger.
     */
    capSince: string | null;
}

/** What a project with no budget line reads as. */
export const EMPTY_BUDGET: ADBudgetEntry = { capUsd: null, capSince: null };

/** The $X the prompts show — plain dollars, two places; a price under a cent shows its real digits ($0.0034), never
 *  "$0.00" (H-RUN-91: a 34-character voice line's card said $0.00). */
export function formatUsd(usd: number): string {
    if (usd > 0 && usd < 0.01) return `$${usd.toFixed(4)}`;
    return `$${usd.toFixed(2)}`;
}

export interface ADBudgetState {
    /** projectId → its cap line. Absent = no cap. */
    byProject: Record<string, ADBudgetEntry>;

    /**
     * Set (or clear, with null) the cap for a project. Never negative.
     * `since` (ISO) optionally starts the cap's window "from now";
     * omitted → null (count from the beginning of the ledger).
     */
    setCap: (projectId: string, usd: number | null, since?: string | null) => void;

    /** AD brain DAILY ALARM in USD (owner 2026-11-11, default $5). Only a warning banner — it never blocks work. 0 = off. */
    dailyAlarmUsd: number;
    setDailyAlarm: (usd: number) => void;
}

/** Default AD brain daily alarm (owner 2026-11-11). */
export const DEFAULT_DAILY_ALARM_USD = 5;

function clean(usd: number): number {
    return Number.isFinite(usd) && usd > 0 ? usd : 0;
}

export const useADBudgetStore = create<ADBudgetState>()(
    persist(
        (set) => ({
            byProject: {},
            // ponytail: persist v1 kept — zustand merges this default into older saved state.
            dailyAlarmUsd: DEFAULT_DAILY_ALARM_USD,
            setDailyAlarm: (usd) => set({ dailyAlarmUsd: clean(usd) }),

            setCap: (projectId, usd, since = null) =>
                set((s) => {
                    const id = String(projectId || "").trim();
                    if (!id) return s;
                    const capUsd = usd == null ? null : clean(usd);
                    // Clearing the cap drops the line entirely (no cap, no window).
                    if (capUsd === null) {
                        const next = { ...s.byProject };
                        delete next[id];
                        return { byProject: next };
                    }
                    const capSince =
                        typeof since === "string" && since.trim() ? since.trim() : null;
                    return { byProject: { ...s.byProject, [id]: { capUsd, capSince } } };
                }),
        }),
        { name: "storytown-ad-budget", version: 1 },
    ),
);

/** Read one project's line (never undefined; a missing project reads as no cap). */
export function budgetFor(projectId: string | null | undefined): ADBudgetEntry {
    const id = String(projectId || "").trim();
    if (!id) return EMPTY_BUDGET;
    return useADBudgetStore.getState().byProject[id] ?? EMPTY_BUDGET;
}

/**
 * The current project id — the SAME identity the rest of the app uses
 * (apiFetch injects it as x-project-id; respondWithUsage reads it back).
 * Reused, never reinvented: read straight off the project store.
 */
export function currentProjectId(): string | null {
    const id = useProjectStore.getState().project?.id;
    return id ? String(id) : null;
}
