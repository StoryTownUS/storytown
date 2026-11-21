/* ═══════════════════════════════════════════════════════════════
   Decision Engine — THE SINGLE GATE

   Every action in the system passes through decide().
   No exceptions. No silent decisions.

   decide(intent, state, signals, history, creativeIntent)

   Outputs:
     route   → execute with accumulated constraints
     ask     → intent unclear, request clarification
     block   → dependency not met, cannot proceed
     surface → tension detected (conflict or drift)
     defer   → could act, but creator hasn't established enough intent

   "defer" is the defining behavior.
   It means: "I know what to do, but the creator hasn't
   established enough intent yet for me to act responsibly."
   ═══════════════════════════════════════════════════════════════ */

import type { DecisionEvent, CreativeIntent, DecisionEventType } from '@/lib/decision-event';
import type { DirectingSignal, DirectingConstraints } from '@/lib/signal-engine';
import { buildConstraints } from '@/lib/signal-engine';
import type { ProductionGraph, ProductionIssue } from '@/lib/production-graph';

/* ─── Input / Output Types ─── */

/** What the user (or system) wants to do */
export interface UserIntent {
    /** What action is being requested */
    action: 'generate_shot' | 'edit_shot' | 'commit_beat' | 'commit_treatment'
        | 'commit_character' | 'commit_location' | 'attach_performance'
        | 'regenerate' | 'change_framing' | 'change_movement';
    /** Target entity ID (shot, scene, character, etc.) */
    targetId?: string;
    /** Free text from user */
    text?: string;
    /** Media reference (for performance captures) */
    mediaRef?: string;
}

/** Minimal production state needed for dependency checking */
export interface ProductionState {
    /** Does the target scene exist? */
    sceneExists: boolean;
    /** Are characters referenced in the shot defined in the Bible? */
    charactersDefined: boolean;
    /** Is the location for the scene defined? */
    locationDefined: boolean;
    /** Current pipeline phase */
    phase: string;
    /** How many events have been captured for this project */
    totalEvents: number;
}

/** The output of decide(). One of five actions. */
export type EngineOutput =
    | { action: 'route';   constraints: DirectingConstraints }
    | { action: 'ask';     question: string }
    | { action: 'block';   reason: string; issues?: ProductionIssue[] }
    | { action: 'surface'; tension: string; severity: 'info' | 'warning' }
    | { action: 'defer';   reason: string };

/* ─── The Gate ─── */

/**
 * THE SINGLE DECISION FUNCTION.
 *
 * All creative actions route through here. No exceptions.
 *
 * Phase 1: rules-based (deterministic, no LLM).
 * Phase 2: now uses ProductionGraph for richer dependency checks.
 * Phase 3: will add LLM-powered reasoning for ambiguous cases.
 */
export function decide(
    intent: UserIntent,
    state: ProductionState,
    signals: DirectingSignal[],
    history: DecisionEvent[],
    creativeIntent?: CreativeIntent,
    productionGraph?: ProductionGraph
): EngineOutput {
    // ── 0. Production Graph checks (Phase 2 — richest dependency data) ──

    if (productionGraph && intent.targetId) {
        const node = productionGraph.nodes.get(intent.targetId);

        // If the target node is blocked, hard block
        if (node?.health === 'blocked' && isGenerationAction(intent.action)) {
            const blockerIssues = node.issues.filter(i => i.severity === 'blocker');
            return {
                action: 'block',
                reason: blockerIssues.map(i => i.message).join('; ') || 'Production dependency not met',
                issues: blockerIssues,
            };
        }

        // If the target node is stale, surface it (don't block — creator may know)
        if (node?.health === 'stale' && isGenerationAction(intent.action)) {
            const staleIssues = node.issues.filter(i => i.code === 'shot_stale');
            if (staleIssues.length > 0) {
                return {
                    action: 'surface',
                    tension: `This shot may be out of sync: ${staleIssues[0].message}`,
                    severity: 'warning',
                };
            }
        }

        // If generating and there are character issues, surface them
        if (isGenerationAction(intent.action)) {
            const charIssues = (node?.issues || []).filter(i => i.code === 'character_no_image');
            if (charIssues.length > 0) {
                return {
                    action: 'surface',
                    tension: `${charIssues.length} character${charIssues.length > 1 ? 's' : ''} in this shot have no reference image — generation quality may be lower`,
                    severity: 'info',
                };
            }
        }
    }

    // ── 1. Dependency checks (hard blocks — fallback for when no graph) ──

    if (intent.action === 'generate_shot' && !state.sceneExists) {
        return {
            action: 'block',
            reason: 'No scene defined. Create a scene first.',
        };
    }

    // ── 2. Conflict detection (surface tensions) ──

    const contradictions = signals.filter(s => s.category === 'contradiction');
    if (contradictions.length > 0 && isGenerationAction(intent.action)) {
        return {
            action: 'surface',
            tension: `Conflicting signals detected: ${contradictions.map(c => c.value).join('; ')}`,
            severity: 'warning',
        };
    }

    // ── 3. Drift detection ──
    // If recent events diverge from established patterns

    const driftTension = detectDrift(signals, history);
    if (driftTension && isGenerationAction(intent.action)) {
        return {
            action: 'surface',
            tension: driftTension,
            severity: 'info',
        };
    }

    // ── 4. Intent override check ──
    // If creative intent is set, validate that the action aligns

    if (creativeIntent && isGenerationAction(intent.action)) {
        const constraints = buildConstraints(signals, creativeIntent);
        return {
            action: 'route',
            constraints,
        };
    }

    // ── 5. Confidence check ──
    // Not enough history to establish patterns? Defer on complex actions.

    if (state.totalEvents < 3 && intent.action === 'generate_shot') {
        // Not enough data to build meaningful constraints yet
        // Route anyway, but with empty constraints
        const constraints = buildConstraints(signals);
        return {
            action: 'route',
            constraints,
        };
    }

    // ── 6. Default: route with accumulated constraints ──

    const constraints = buildConstraints(signals, creativeIntent);
    return {
        action: 'route',
        constraints,
    };
}

/* ─── Helpers ─── */

/** Is this an action that produces visual output? */
function isGenerationAction(action: UserIntent['action']): boolean {
    return action === 'generate_shot' || action === 'regenerate';
}

/**
 * Detect style drift: recent events diverge from established patterns.
 *
 * If the last 3 framing choices differ from the overall preferred framing,
 * surface it (don't block — the creator may be doing it intentionally).
 */
function detectDrift(
    signals: DirectingSignal[],
    history: DecisionEvent[]
): string | null {
    if (history.length < 5) return null;

    // Get overall preferred framing
    const framingPrefs = signals
        .filter(s => s.category === 'preference' && s.dimension === 'framing')
        .sort((a, b) => b.confidence - a.confidence);

    if (framingPrefs.length === 0) return null;

    const topFraming = framingPrefs[0].value;

    // Check last 3 framing choices
    const recentFraming = history
        .filter(e => e.shotProperties?.framing && e.eventType === 'shot_accept')
        .slice(-3)
        .map(e => e.shotProperties!.framing);

    if (recentFraming.length < 3) return null;

    // If all 3 recent choices differ from established preference
    const allDifferent = recentFraming.every(f => f !== topFraming);
    if (allDifferent) {
        return `Style shift: you've been choosing ${recentFraming[0]} recently, but your established preference is ${topFraming}. Intentional?`;
    }

    return null;
}

/* ─── Event Classification Helper ─── */

/**
 * Convenience: classify a user action into an event type.
 * Used by surfaces that emit events.
 */
export function classifyAction(
    action: string,
    responseType: 'accept' | 'modify' | 'reject'
): DecisionEventType {
    if (action === 'shot' && responseType === 'accept') return 'shot_accept';
    if (action === 'shot' && responseType === 'reject') return 'shot_reject';
    if (action === 'shot' && responseType === 'modify') return 'shot_override';
    if (action === 'framing') return 'framing_choice';
    if (action === 'movement') return 'movement_choice';
    if (action === 'character') return 'character_edit';
    if (action === 'location') return 'location_edit';
    if (action === 'beat') return 'beat_commit';
    if (action === 'treatment') return 'treatment_commit';
    if (action === 'performance' && responseType === 'accept') return 'performance_attach';
    if (action === 'performance' && responseType === 'reject') return 'performance_reject';
    return 'style_change';
}
