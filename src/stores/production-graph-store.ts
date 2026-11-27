/* ═══════════════════════════════════════════════════════════════
   Production Graph Store — Live Dependency Tracking

   Auto-scans the project on every change and maintains a live
   dependency graph. Subscribed to project-store for reactivity.

   Usage:
     const { graph, nextAction, issueCount } = useProductionGraphStore();

   The graph updates automatically when:
     - Scenes are added/edited/removed
     - Shots are created/approved/deleted
     - Bible entities are modified
     - Screenplay is revised (scene.revision bumps)
   ═══════════════════════════════════════════════════════════════ */

import { create } from 'zustand';
import type { ProductionGraph, GraphSummary, ProductionIssue, IssueSeverity } from '@/lib/production-graph';
import { buildProductionGraph, getIssuesBySeverity, getWakeUpContext } from '@/lib/production-graph';

/* ─── Store Interface ─── */

interface ProductionGraphState {
    /** The computed graph (null until first scan) */
    graph: ProductionGraph | null;
    /** Whether a scan is in progress */
    scanning: boolean;
    /** Last scan duration in ms (for diagnostics) */
    lastScanMs: number;
}

interface ProductionGraphActions {
    /** Scan the project and rebuild the graph */
    scan: () => void;
    /** Get the compact wake-up context string (graph only, sync) */
    getWakeUpContext: () => string;
    /** Get full wake-up context: production graph summary (async) */
    getFullWakeUpContext: () => Promise<string>;
    /** Get issues filtered by severity */
    getIssuesBySeverity: () => Record<IssueSeverity, ProductionIssue[]>;
}

type ProductionGraphStore = ProductionGraphState & ProductionGraphActions;

/* ─── Store Implementation ─── */

export const useProductionGraphStore = create<ProductionGraphStore>((set, get) => ({
    // ── State ──
    graph: null,
    scanning: false,
    lastScanMs: 0,

    // ── Scan ──
    scan: () => {
        const start = performance.now();

        try {
            // Dynamic import to avoid circular dependency
            const { useProjectStore } = require('@/stores/project-store');
            const project = useProjectStore.getState().project;

            if (!project) {
                set({ graph: null, scanning: false });
                return;
            }

            set({ scanning: true });

            const graph = buildProductionGraph(project);
            const elapsed = performance.now() - start;

            set({
                graph,
                scanning: false,
                lastScanMs: Math.round(elapsed * 100) / 100,
            });

            // Log summary
            const s = graph.summary;
            const healthStr = [
                s.healthyCount > 0 ? `✅ ${s.healthyCount}` : '',
                s.staleCount > 0 ? `⚠️ ${s.staleCount} stale` : '',
                s.incompleteCount > 0 ? `📝 ${s.incompleteCount} incomplete` : '',
                s.blockedCount > 0 ? `🚫 ${s.blockedCount} blocked` : '',
                s.orphanedCount > 0 ? `👻 ${s.orphanedCount} orphaned` : '',
            ].filter(Boolean).join(', ');

            console.log(
                `[production-graph] Scanned in ${elapsed.toFixed(1)}ms: ${s.totalScenes} scenes, ${s.totalShots} shots | ${healthStr}`
            );

            if (s.nextAction) {
                console.log(`[production-graph] Next: ${s.nextAction}`);
            }
        } catch (err) {
            console.warn('[production-graph] Scan failed:', err);
            set({ scanning: false });
        }
    },

    // ── Wake-Up Context (sync — graph only) ──
    getWakeUpContext: () => {
        let g = get().graph;

        // Auto-scan if graph is null but a project exists.
        // This handles the race where chat sends before the
        // deferred initial scan (500ms setTimeout) completes.
        if (!g) {
            try {
                const { useProjectStore } = require('@/stores/project-store');
                if (useProjectStore.getState().project) {
                    get().scan(); // sync — populates graph immediately
                    g = get().graph;
                }
            } catch {}
        }

        if (!g) return 'No project loaded';
        try {
            const { useProjectStore } = require('@/stores/project-store');
            const name = useProjectStore.getState().project?.name || 'Untitled';
            return getWakeUpContext(g, name);
        } catch {
            return 'No project loaded';
        }
    },

    // ── Full Wake-Up Context (async kept for callers; graph only) ──
    getFullWakeUpContext: async () => {
        const graphContext = get().getWakeUpContext();
        return ['[Production State]', graphContext].join('\n');
    },

    // ── Issues by Severity ──
    getIssuesBySeverity: () => {
        const g = get().graph;
        if (!g) return { blocker: [], warning: [], info: [] };
        return getIssuesBySeverity(g);
    },
}));

/* ─── Selectors ─── */

/** Quick selector: total issue count */
export function useIssueCount(): number {
    return useProductionGraphStore(s => s.graph?.issues.length || 0);
}

/** Quick selector: next recommended action */
export function useNextAction(): string | null {
    return useProductionGraphStore(s => s.graph?.summary.nextAction || null);
}

/** Quick selector: graph summary */
export function useGraphSummary(): GraphSummary | null {
    return useProductionGraphStore(s => s.graph?.summary || null);
}

/** Quick selector: blocker count */
export function useBlockerCount(): number {
    return useProductionGraphStore(s =>
        s.graph?.issues.filter(i => i.severity === 'blocker').length || 0
    );
}

/* ─── Auto-subscription to project-store ─── */

let _unsubscribe: (() => void) | null = null;
let _scanTimer: ReturnType<typeof setTimeout> | null = null;

function initProjectSubscription() {
    if (_unsubscribe) return; // already subscribed

    try {
        const { useProjectStore } = require('@/stores/project-store');

        // Initial scan
        setTimeout(() => {
            useProductionGraphStore.getState().scan();
        }, 500);

        // Subscribe to changes (debounced)
        _unsubscribe = useProjectStore.subscribe((state: any, prevState: any) => {
            // Only rescan when structural data changes
            const changed =
                state.project?.scenes !== prevState.project?.scenes ||
                state.project?.shotRows !== prevState.project?.shotRows ||
                state.project?.bibleEntities !== prevState.project?.bibleEntities;

            if (changed) {
                // Debounce: don't rescan on every keystroke
                if (_scanTimer) clearTimeout(_scanTimer);
                _scanTimer = setTimeout(() => {
                    useProductionGraphStore.getState().scan();
                }, 300);
            }
        });

        console.log('[production-graph] Subscribed to project-store');
    } catch (err) {
        console.warn('[production-graph] Could not subscribe to project-store:', err);
    }
}

// Initialize subscription when module loads
initProjectSubscription();
