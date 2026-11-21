/* ═══════════════════════════════════════════════════════════════
   Signal Engine — Extracts Directing Signals from DecisionEvents

   NOT a pattern matcher. Extracts:
     - Preferences (what they choose)
     - Rejections  (what they refuse)
     - Corrections (what they override)
     - Contradictions (what conflicts)

   All aggregation. No LLM. Pure computation.
   ═══════════════════════════════════════════════════════════════ */

import type { DecisionEvent, CreativeIntent } from '@/lib/decision-event';
import { eventTypeToSignalCategory } from '@/lib/decision-event';
import type { Framing, Movement } from '@/lib/schema';

/* ─── Signal Types ─── */

export type SignalCategory = 'preference' | 'rejection' | 'correction' | 'contradiction';

export interface DirectingSignal {
    category: SignalCategory;
    /** What dimension: "framing", "movement", "lighting", "tone" */
    dimension: string;
    /** The value: "CU", "push-in", "warm tones" */
    value: string;
    /** 0-1, based on frequency and recency */
    confidence: number;
    /** How many events this is based on */
    sampleSize: number;
    /** Most recent occurrence */
    lastSeen: number;
}

/**
 * Actionable constraints derived from signals + active creative intent.
 * These get injected into generation prompts and routing decisions.
 *
 * Key behavior: when a CreativeIntent says "lonely and distant"
 * but signals show tight framing, intent OVERRIDES signals.
 */
export interface DirectingConstraints {
    // From accumulated signals
    preferredFraming: Framing[];
    preferredMovement: Movement[];
    avoidList: string[];
    styleSignals: Record<string, string>;

    // From active CreativeIntent (overrides signals when present)
    activeGoal?: string;
    emotionalTarget?: string;
    intentConstraints?: string[];

    // Meta
    signalCount: number;
    confidenceLevel: 'low' | 'medium' | 'high';
}

/* ─── Signal Extraction ─── */

/**
 * Extract directing signals from a corpus of DecisionEvents.
 * Pure aggregation — counts frequencies, detects rejections, finds contradictions.
 */
export function extractSignals(events: DecisionEvent[]): DirectingSignal[] {
    const signals: DirectingSignal[] = [];
    const framingCounts = new Map<string, { accept: number; reject: number; latest: number }>();
    const movementCounts = new Map<string, { accept: number; reject: number; latest: number }>();
    const rejectedValues = new Map<string, { count: number; latest: number }>();

    for (const event of events) {
        const cat = eventTypeToSignalCategory(event.eventType);
        const props = event.shotProperties;

        // Framing signals
        if (props?.framing) {
            const key = props.framing;
            const entry = framingCounts.get(key) || { accept: 0, reject: 0, latest: 0 };
            if (cat === 'preference') entry.accept++;
            if (cat === 'rejection') entry.reject++;
            entry.latest = Math.max(entry.latest, event.timestamp);
            framingCounts.set(key, entry);
        }

        // Movement signals
        if (props?.movement) {
            const key = props.movement;
            const entry = movementCounts.get(key) || { accept: 0, reject: 0, latest: 0 };
            if (cat === 'preference') entry.accept++;
            if (cat === 'rejection') entry.reject++;
            entry.latest = Math.max(entry.latest, event.timestamp);
            movementCounts.set(key, entry);
        }

        // Track rejections (for avoid list)
        if (cat === 'rejection') {
            const desc = describeEvent(event);
            if (desc) {
                const entry = rejectedValues.get(desc) || { count: 0, latest: 0 };
                entry.count++;
                entry.latest = Math.max(entry.latest, event.timestamp);
                rejectedValues.set(desc, entry);
            }
        }

        // Track corrections (overrides — the most valuable signal)
        if (event.eventType === 'shot_override' && event.userResponse.delta) {
            const delta = event.userResponse.delta;
            for (const [key, value] of Object.entries(delta)) {
                signals.push({
                    category: 'correction',
                    dimension: key,
                    value: String(value),
                    confidence: 0.8, // overrides are high-confidence signals
                    sampleSize: 1,
                    lastSeen: event.timestamp,
                });
            }
        }
    }

    // Convert framing counts to signals
    const totalFraming = Array.from(framingCounts.values()).reduce((s, v) => s + v.accept, 0) || 1;
    for (const [framing, counts] of framingCounts) {
        if (counts.accept > 0) {
            signals.push({
                category: 'preference',
                dimension: 'framing',
                value: framing,
                confidence: counts.accept / totalFraming,
                sampleSize: counts.accept,
                lastSeen: counts.latest,
            });
        }
        if (counts.reject > 0) {
            signals.push({
                category: 'rejection',
                dimension: 'framing',
                value: framing,
                confidence: counts.reject / (counts.accept + counts.reject),
                sampleSize: counts.reject,
                lastSeen: counts.latest,
            });
        }
    }

    // Convert movement counts to signals
    const totalMovement = Array.from(movementCounts.values()).reduce((s, v) => s + v.accept, 0) || 1;
    for (const [movement, counts] of movementCounts) {
        if (counts.accept > 0) {
            signals.push({
                category: 'preference',
                dimension: 'movement',
                value: movement,
                confidence: counts.accept / totalMovement,
                sampleSize: counts.accept,
                lastSeen: counts.latest,
            });
        }
    }

    // Convert rejections to signals (3+ rejections = strong avoid signal)
    for (const [desc, entry] of rejectedValues) {
        if (entry.count >= 2) {
            signals.push({
                category: 'rejection',
                dimension: 'general',
                value: desc,
                confidence: Math.min(1, entry.count / 5),
                sampleSize: entry.count,
                lastSeen: entry.latest,
            });
        }
    }

    // Detect contradictions (same dimension, conflicting preference and rejection)
    const preferenceMap = new Map<string, string[]>();
    const rejectionMap = new Map<string, string[]>();
    for (const sig of signals) {
        if (sig.category === 'preference') {
            const arr = preferenceMap.get(sig.dimension) || [];
            arr.push(sig.value);
            preferenceMap.set(sig.dimension, arr);
        }
        if (sig.category === 'rejection') {
            const arr = rejectionMap.get(sig.dimension) || [];
            arr.push(sig.value);
            rejectionMap.set(sig.dimension, arr);
        }
    }
    for (const [dim, prefValues] of preferenceMap) {
        const rejValues = rejectionMap.get(dim) || [];
        const overlaps = prefValues.filter(v => rejValues.includes(v));
        for (const overlap of overlaps) {
            signals.push({
                category: 'contradiction',
                dimension: dim,
                value: `${overlap} is both preferred and rejected`,
                confidence: 0.5,
                sampleSize: 0,
                lastSeen: Date.now(),
            });
        }
    }

    return signals;
}

/* ─── Constraint Builder ─── */

/**
 * Build actionable DirectingConstraints from signals + active creative intent.
 *
 * CRITICAL: when a CreativeIntent exists, it OVERRIDES signal-derived preferences.
 * Example: signals say "tight framing" but intent says "lonely and distant" → wide shot.
 */
export function buildConstraints(
    signals: DirectingSignal[],
    activeIntent?: CreativeIntent
): DirectingConstraints {
    // Extract preferred framing (sorted by confidence)
    const framingPrefs = signals
        .filter(s => s.category === 'preference' && s.dimension === 'framing')
        .sort((a, b) => b.confidence - a.confidence)
        .map(s => s.value as Framing);

    // Extract preferred movement
    const movementPrefs = signals
        .filter(s => s.category === 'preference' && s.dimension === 'movement')
        .sort((a, b) => b.confidence - a.confidence)
        .map(s => s.value as Movement);

    // Build avoid list from strong rejections
    const avoidList = signals
        .filter(s => s.category === 'rejection' && s.confidence >= 0.5)
        .map(s => `${s.dimension}:${s.value}`);

    // Style signals from corrections
    const styleSignals: Record<string, string> = {};
    for (const sig of signals.filter(s => s.category === 'correction')) {
        styleSignals[sig.dimension] = sig.value;
    }

    // Determine confidence level
    const totalSamples = signals.reduce((s, sig) => s + sig.sampleSize, 0);
    const confidenceLevel: 'low' | 'medium' | 'high' =
        totalSamples < 5 ? 'low' : totalSamples < 20 ? 'medium' : 'high';

    return {
        preferredFraming: framingPrefs,
        preferredMovement: movementPrefs,
        avoidList,
        styleSignals,
        activeGoal: activeIntent?.goal,
        emotionalTarget: activeIntent?.emotionalTarget,
        intentConstraints: activeIntent?.constraints,
        signalCount: signals.length,
        confidenceLevel,
    };
}

/* ─── Helpers ─── */

/** Human-readable description of what was rejected */
function describeEvent(event: DecisionEvent): string | null {
    const props = event.shotProperties;
    if (!props) return null;

    const parts: string[] = [];
    if (props.framing) parts.push(props.framing);
    if (props.movement) parts.push(props.movement);
    if (props.composition) parts.push(props.composition);
    return parts.length > 0 ? parts.join(' + ') : null;
}

/**
 * Get signals relevant to a specific scope (scene or shot).
 * Filters events before extraction to get scoped signals.
 */
export function extractScopedSignals(
    events: DecisionEvent[],
    scope: { sceneId?: string; shotId?: string }
): DirectingSignal[] {
    const filtered = events.filter(e => {
        if (scope.shotId && e.context.shotId === scope.shotId) return true;
        if (scope.sceneId && e.context.sceneId === scope.sceneId) return true;
        return false;
    });
    return extractSignals(filtered);
}
