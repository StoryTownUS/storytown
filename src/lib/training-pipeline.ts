/* ═══════════════════════════════════════════════════════════════
   Training Pair Pipeline — Phase 3

   Transforms raw DecisionEvents into clean training pairs for
   the future directing model.

   Input:  DecisionEvent[]  (captured in Phase 1)
   +       ProductionGraph  (computed in Phase 2)
   Output: TrainingPair[]   (structured for fine-tuning)

   Training pairs are structured as:
     Input  → production state + intent + history
     Output → decision type + parameters
     Signal → user response (accept/modify/reject)

   The model will learn: when to act, when to ask, when to defer.

   Critical threshold: 10,000 clean pairs minimum.
   Below that → noise. Above that → patterns.
   ═══════════════════════════════════════════════════════════════ */

import type { DecisionEvent, CreativeIntent, DecisionEventType, WorkPhase } from '@/lib/decision-event';
import type { ProductionGraph, GraphSummary, NodeHealth } from '@/lib/production-graph';
import type { DirectingSignal } from '@/lib/signal-engine';

/* ─── Training Pair Schema ─── */

/**
 * One training example for the directing model.
 *
 * The model sees `input` and must produce `expectedOutput`.
 * `signal` tells us how good the output was (RLHF).
 */
export interface TrainingPair {
    id: string;
    timestamp: number;
    projectId: string;

    /** Structured input — what the model sees */
    input: TrainingInput;

    /** Expected output — what the model should produce */
    expectedOutput: TrainingOutput;

    /** RLHF signal — how the user responded */
    signal: TrainingSignal;

    /** Quality metadata for filtering */
    quality: PairQuality;
}

/** What the model sees when making a decision */
export interface TrainingInput {
    /** Current production state summary */
    productionState: {
        phase: WorkPhase;
        totalScenes: number;
        totalShots: number;
        totalCharacters: number;
        totalLocations: number;
        healthySummary: string;     // "3 stale, 1 blocked, 12 healthy"
    };

    /** What node is being acted on */
    currentNode: {
        type: 'shot' | 'scene' | 'character' | 'location';
        id: string;
        health: NodeHealth;
        issueCount: number;
    } | null;

    /** What the user wants to do */
    userIntent: {
        action: string;
        text?: string;
        source: string;
    };

    /** Recent decision history (last N, compressed) */
    recentHistory: HistoryEntry[];

    /** Active creative intents */
    activeIntents: CompressedIntent[];

    /** Current directing signals (top 5 by confidence) */
    topSignals: CompressedSignal[];
}

/** What the model should output */
export interface TrainingOutput {
    /** The decision type */
    action: 'route' | 'ask' | 'block' | 'surface' | 'defer';
    /** Why this action was chosen */
    reason: string;
    /** Parameters for the action */
    params: Record<string, unknown>;
}

/** RLHF signal — how the user responded to the decision */
export interface TrainingSignal {
    /** User's response to the decision */
    userResponse: 'accept' | 'modify' | 'reject' | 'defer';
    /** If modified, what changed (compressed) */
    delta?: string;
    /** Decision latency — fast = confident, slow = uncertain */
    latencyMs?: number;
    /** Session mode affects signal weight */
    sessionMode: 'flow' | 'deliberate' | 'review';
}

/** Quality metadata for filtering noisy pairs */
export interface PairQuality {
    /** Is context complete enough? */
    contextComplete: boolean;
    /** Does this have a clear user response? */
    hasResponse: boolean;
    /** Is the override meaningful (not just trivial edit)? */
    overrideMeaningful: boolean;
    /** Composite quality score: 0–1 */
    score: number;
}

/* ─── Compressed sub-types (for token efficiency) ─── */

export interface HistoryEntry {
    eventType: DecisionEventType;
    response: string;
    /** Time since previous event (ms) */
    timeDelta: number;
    /** Brief context (first 60 chars of intent text) */
    context?: string;
}

export interface CompressedIntent {
    goal: string;
    scope: 'global' | 'scene' | 'shot';
    emotionalTarget?: string;
}

export interface CompressedSignal {
    category: string;
    dimension: string;
    value: string;
    confidence: number;
}

/* ─── Pair Builder ─── */

/**
 * Transform a sequence of DecisionEvents into TrainingPairs.
 *
 * Each event becomes one pair. Context window = last 10 events.
 * Graph state and signals provide the production context.
 *
 * Pure function — no side effects.
 */
export function buildTrainingPairs(
    events: DecisionEvent[],
    signals: DirectingSignal[],
    intents: CreativeIntent[],
    graph: ProductionGraph | null,
    /** How many events of context to include */
    historyWindow: number = 10
): TrainingPair[] {
    const sorted = [...events].sort((a, b) => a.timestamp - b.timestamp);
    const pairs: TrainingPair[] = [];

    for (let i = 0; i < sorted.length; i++) {
        const event = sorted[i];
        const history = sorted.slice(Math.max(0, i - historyWindow), i);
        const pair = eventToPair(event, history, signals, intents, graph);
        if (pair) pairs.push(pair);
    }

    return pairs;
}

/**
 * Transform a single DecisionEvent into a TrainingPair.
 * Returns null if the event is too noisy to be useful.
 */
function eventToPair(
    event: DecisionEvent,
    history: DecisionEvent[],
    signals: DirectingSignal[],
    intents: CreativeIntent[],
    graph: ProductionGraph | null
): TrainingPair | null {
    // ── Build input ──

    const node = graph?.nodes.get(event.context.shotId || event.context.sceneId || '');

    const input: TrainingInput = {
        productionState: {
            phase: event.context.phase,
            totalScenes: graph?.summary.totalScenes || 0,
            totalShots: graph?.summary.totalShots || 0,
            totalCharacters: graph?.summary.totalCharacters || 0,
            totalLocations: graph?.summary.totalLocations || 0,
            healthySummary: graph
                ? formatHealthSummary(graph.summary)
                : 'unknown',
        },
        currentNode: node ? {
            type: node.type as 'shot' | 'scene' | 'character' | 'location',
            id: node.id,
            health: node.health,
            issueCount: node.issues.length,
        } : null,
        userIntent: {
            action: event.eventType,
            text: event.intent.text?.slice(0, 200),
            source: event.intent.source,
        },
        recentHistory: compressHistory(history),
        activeIntents: compressIntents(intents, event),
        topSignals: compressSignals(signals),
    };

    // ── Build expected output ──

    const expectedOutput = deriveExpectedOutput(event);

    // ── Build signal ──

    const signal: TrainingSignal = {
        userResponse: event.userResponse.type,
        delta: event.userResponse.delta
            ? JSON.stringify(event.userResponse.delta).slice(0, 200)
            : undefined,
        latencyMs: event.timing.decisionLatencyMs,
        sessionMode: event.timing.sessionMode,
    };

    // ── Assess quality ──

    const quality = assessQuality(event, input);

    // Skip very low quality pairs
    if (quality.score < 0.2) return null;

    return {
        id: `tp-${event.id}`,
        timestamp: event.timestamp,
        projectId: event.projectId,
        input,
        expectedOutput,
        signal,
        quality,
    };
}

/* ─── Output Derivation ─── */

/**
 * From a DecisionEvent, derive what the model's expected output should be.
 *
 * The key insight: we know what ACTUALLY happened,
 * so we reverse-engineer what the model should have predicted.
 */
function deriveExpectedOutput(event: DecisionEvent): TrainingOutput {
    switch (event.userResponse.type) {
        case 'accept':
            return {
                action: 'route',
                reason: `User accepted ${event.eventType}`,
                params: event.shotProperties
                    ? { shotProperties: event.shotProperties }
                    : {},
            };

        case 'modify':
            return {
                action: 'route',
                reason: `User modified — delta captured`,
                params: {
                    delta: event.userResponse.delta,
                    reasoning: event.userResponse.reasoning,
                },
            };

        case 'reject':
            // Rejections teach the model what NOT to do
            return {
                action: 'defer',
                reason: `User rejected ${event.eventType}. System should have deferred or asked.`,
                params: {},
            };

        case 'defer':
            return {
                action: 'defer',
                reason: 'Not enough context to act responsibly',
                params: {},
            };

        default:
            return {
                action: 'route',
                reason: 'Default routing',
                params: {},
            };
    }
}

/* ─── Compression Helpers ─── */

function compressHistory(history: DecisionEvent[]): HistoryEntry[] {
    return history.map((e, i) => ({
        eventType: e.eventType,
        response: e.userResponse.type,
        timeDelta: i > 0 ? e.timestamp - history[i - 1].timestamp : 0,
        context: e.intent.text?.slice(0, 60),
    }));
}

function compressIntents(intents: CreativeIntent[], event: DecisionEvent): CompressedIntent[] {
    return intents
        .filter(i =>
            i.active &&
            i.projectId === event.projectId &&
            (i.global || i.sceneId === event.context.sceneId)
        )
        .slice(0, 5)
        .map(i => ({
            goal: i.goal,
            scope: i.global ? 'global' : i.shotId ? 'shot' : 'scene',
            emotionalTarget: i.emotionalTarget,
        }));
}

function compressSignals(signals: DirectingSignal[]): CompressedSignal[] {
    return signals
        .sort((a, b) => b.confidence - a.confidence)
        .slice(0, 5)
        .map(s => ({
            category: s.category,
            dimension: s.dimension,
            value: s.value,
            confidence: Math.round(s.confidence * 100) / 100,
        }));
}

function formatHealthSummary(summary: GraphSummary): string {
    const parts: string[] = [];
    if (summary.healthyCount > 0) parts.push(`${summary.healthyCount} healthy`);
    if (summary.staleCount > 0) parts.push(`${summary.staleCount} stale`);
    if (summary.incompleteCount > 0) parts.push(`${summary.incompleteCount} incomplete`);
    if (summary.blockedCount > 0) parts.push(`${summary.blockedCount} blocked`);
    if (summary.orphanedCount > 0) parts.push(`${summary.orphanedCount} orphaned`);
    return parts.join(', ') || 'empty';
}

/* ─── Quality Assessment ─── */

/**
 * Assess how useful a training pair is.
 *
 * High quality: full context, clear response, meaningful override
 * Low quality: missing context, trivial action, no user response
 */
function assessQuality(event: DecisionEvent, input: TrainingInput): PairQuality {
    let score = 0;

    // Context completeness (0.3)
    const contextComplete =
        !!event.context.sceneId &&
        !!event.context.phase &&
        event.context.pageContext !== 'unknown';
    if (contextComplete) score += 0.3;

    // Clear user response (0.3)
    const hasResponse = event.userResponse.type !== 'defer';
    if (hasResponse) score += 0.3;

    // Override meaningfulness (0.2)
    const overrideMeaningful =
        event.userResponse.type === 'modify' &&
        !!event.userResponse.delta &&
        Object.keys(event.userResponse.delta).length > 0;
    if (overrideMeaningful) score += 0.2;
    else if (event.userResponse.type === 'reject') score += 0.15; // rejections are valuable too

    // History context (0.1)
    if (input.recentHistory.length >= 3) score += 0.1;

    // Intent context (0.1)
    if (input.activeIntents.length > 0) score += 0.1;

    return {
        contextComplete,
        hasResponse,
        overrideMeaningful,
        score: Math.min(1, score),
    };
}

/* ─── Export Utilities ─── */

/**
 * Export training pairs as JSONL (one JSON object per line).
 * This is the standard format for fine-tuning datasets.
 */
export function exportAsJSONL(pairs: TrainingPair[]): string {
    return pairs
        .filter(p => p.quality.score >= 0.4) // Only export decent quality
        .map(p => JSON.stringify(p))
        .join('\n');
}

/**
 * Get statistics about the training dataset.
 * Reports readiness for fine-tuning (10K threshold).
 */
export function getDatasetStats(pairs: TrainingPair[]): DatasetStats {
    const total = pairs.length;
    const highQuality = pairs.filter(p => p.quality.score >= 0.7).length;
    const mediumQuality = pairs.filter(p => p.quality.score >= 0.4 && p.quality.score < 0.7).length;
    const lowQuality = pairs.filter(p => p.quality.score < 0.4).length;

    const byResponse = {
        accept: pairs.filter(p => p.signal.userResponse === 'accept').length,
        modify: pairs.filter(p => p.signal.userResponse === 'modify').length,
        reject: pairs.filter(p => p.signal.userResponse === 'reject').length,
        defer: pairs.filter(p => p.signal.userResponse === 'defer').length,
    };

    const byEventType = new Map<string, number>();
    for (const p of pairs) {
        const type = p.input.userIntent.action;
        byEventType.set(type, (byEventType.get(type) || 0) + 1);
    }

    const usableCount = highQuality + mediumQuality;
    const readiness = usableCount >= 10000 ? 'ready'
        : usableCount >= 5000 ? 'approaching'
        : usableCount >= 1000 ? 'collecting'
        : 'early';

    return {
        total,
        highQuality,
        mediumQuality,
        lowQuality,
        usableCount,
        byResponse,
        byEventType: Object.fromEntries(byEventType),
        readiness,
        readinessMessage: getReadinessMessage(usableCount, readiness),
    };
}

export interface DatasetStats {
    total: number;
    highQuality: number;
    mediumQuality: number;
    lowQuality: number;
    /** Pairs with quality >= 0.4 (usable for training) */
    usableCount: number;
    byResponse: Record<string, number>;
    byEventType: Record<string, number>;
    /** Training readiness level */
    readiness: 'early' | 'collecting' | 'approaching' | 'ready';
    /** Human-readable readiness message */
    readinessMessage: string;
}

function getReadinessMessage(count: number, readiness: string): string {
    switch (readiness) {
        case 'ready':
            return `✅ ${count.toLocaleString()} usable pairs. Ready for fine-tuning.`;
        case 'approaching':
            return `📈 ${count.toLocaleString()} usable pairs. ${(10000 - count).toLocaleString()} more needed for fine-tuning threshold.`;
        case 'collecting':
            return `📊 ${count.toLocaleString()} usable pairs. Keep creating — patterns will emerge at 5K+.`;
        case 'early':
            return `🌱 ${count.toLocaleString()} usable pairs. Early stage — every creative decision counts.`;
        default:
            return `${count} pairs collected.`;
    }
}

/* ─── Batch Processing ─── */

/**
 * Process all events from IDB into training pairs.
 * Call this periodically or on-demand, not on every event.
 */
export async function processAllEvents(
    getEvents: () => DecisionEvent[],
    getSignals: () => DirectingSignal[],
    getIntents: () => CreativeIntent[],
    getGraph: () => ProductionGraph | null
): Promise<{ pairs: TrainingPair[]; stats: DatasetStats }> {
    const events = getEvents();
    const signals = getSignals();
    const intents = getIntents();
    const graph = getGraph();

    const pairs = buildTrainingPairs(events, signals, intents, graph);
    const stats = getDatasetStats(pairs);

    console.log(
        `[training-pipeline] Processed ${events.length} events → ${pairs.length} pairs | ${stats.readinessMessage}`
    );

    return { pairs, stats };
}
