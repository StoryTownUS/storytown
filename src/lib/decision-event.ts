/* ═══════════════════════════════════════════════════════════════
   Decision Event — The Atomic Unit of Directing Intelligence

   Every meaningful action in Story Town becomes a structured event.
   Events capture WHAT happened. Intents capture WHY.

   System rule:
     Capture intent → capture decisions → extract signals → decide next action
   ═══════════════════════════════════════════════════════════════ */

import type { Framing, Movement, Composition, ViewType } from '@/lib/schema';

/* ─── CreativeIntent — WHY ─── */

/**
 * A stated creative goal from the director.
 * "I want this to feel lonely and distant."
 * "This act should build claustrophobic tension."
 *
 * Intent can OVERRIDE accumulated signals when the creator's
 * goal diverges from their past patterns. That's intelligence.
 */
export interface CreativeIntent {
    id: string;
    projectId: string;
    timestamp: number;

    /** The creative goal: "build tension", "hide identity" */
    goal: string;
    /** Target emotion: "uneasy", "romantic", "claustrophobic" */
    emotionalTarget?: string;
    /** Hard constraints: "no dialogue", "handheld only" */
    constraints?: string[];
    /** Reference films, styles, ideas */
    references?: string[];

    // Scope
    sceneId?: string;     // scene-level intent
    shotId?: string;      // shot-level intent
    global?: boolean;     // project-wide intent

    // Source
    source: 'open_thought' | 'director_note' | 'voice';
    sourceMessageId?: string;

    // Lifecycle
    active: boolean;
}

/* ─── DecisionEvent — WHAT ─── */

/** All the things that can happen in the system */
export type DecisionEventType =
    | 'shot_accept' | 'shot_reject' | 'shot_override'
    | 'character_edit' | 'location_edit'
    | 'beat_commit' | 'treatment_commit'
    | 'performance_attach' | 'performance_reject'
    | 'style_change' | 'regenerate'
    | 'framing_choice' | 'movement_choice'
    | 'intent_set' | 'intent_clear'
    | 'chat_topic_discussed';

/** The phase the user is currently working in */
export type WorkPhase = 'write' | 'design' | 'produce' | 'review' | 'finish';

/** How fast the user is making decisions (affects signal weighting) */
export type SessionMode = 'flow' | 'deliberate' | 'review';

/**
 * A structured record of a creative decision.
 * NOT a log. NOT telemetry. A decision with context.
 *
 * The Override (systemProposal vs userResponse) is the most valuable signal:
 *   "This is what good looks like vs. what AI did."
 */
export interface DecisionEvent {
    id: string;
    timestamp: number;
    projectId: string;

    // What was happening
    context: {
        sceneId?: string;
        shotId?: string;
        characterId?: string;
        locationId?: string;
        phase: WorkPhase;
        pageContext: string;   // from OT's PageContext system
    };

    // What triggered this
    intent: {
        source: 'open_thought' | 'manual' | 'system' | 'performance';
        text?: string;
        mediaRef?: string;     // for video/performance captures
    };

    // What the system proposed (if AI was involved)
    systemProposal?: {
        model?: string;
        prompt?: string;
        output?: Record<string, unknown>;
    };

    // What the user did
    userResponse: {
        type: 'accept' | 'modify' | 'reject' | 'defer';
        delta?: Record<string, unknown>;  // diff between AI output and user modification
        reasoning?: string;
    };

    // Classification
    eventType: DecisionEventType;

    // What shot properties were involved (for signal extraction)
    shotProperties?: {
        framing?: Framing;
        movement?: Movement;
        composition?: Composition;
        viewType?: ViewType;
    };

    // Linked creative intent (if this decision was influenced by a stated goal)
    creativeIntentId?: string;

    // Timing metadata
    timing: {
        decisionLatencyMs?: number;
        sessionMode: SessionMode;
    };
}

/* ─── Factories ─── */

let _eventCounter = 0;

function generateEventId(): string {
    return `de-${Date.now()}-${(++_eventCounter).toString(36)}`;
}

function generateIntentId(): string {
    return `ci-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Create a DecisionEvent with sensible defaults.
 * Only `eventType`, `projectId`, and `userResponse.type` are required.
 */
export function createDecisionEvent(
    partial: Pick<DecisionEvent, 'eventType' | 'projectId'> &
        Partial<Omit<DecisionEvent, 'id' | 'timestamp'>> &
        { userResponseType: DecisionEvent['userResponse']['type'] }
): DecisionEvent {
    const { userResponseType, ...rest } = partial;
    return {
        id: generateEventId(),
        timestamp: Date.now(),
        context: {
            phase: 'design',
            pageContext: 'unknown',
        },
        intent: {
            source: 'manual',
        },
        userResponse: {
            type: userResponseType,
        },
        timing: {
            sessionMode: 'flow',
        },
        ...rest,
    };
}

/**
 * Create a CreativeIntent with sensible defaults.
 * Only `goal` and `projectId` are required.
 */
export function createCreativeIntent(
    partial: Pick<CreativeIntent, 'goal' | 'projectId'> &
        Partial<Omit<CreativeIntent, 'id' | 'timestamp' | 'active'>>
): CreativeIntent {
    return {
        id: generateIntentId(),
        timestamp: Date.now(),
        source: 'open_thought',
        active: true,
        ...partial,
    };
}

/* ─── Signal Category Mapping ─── */

type SignalCategory = 'preference' | 'rejection' | 'correction' | 'style';

/** Maps event types to signal categories for the Signal Engine */
export function eventTypeToSignalCategory(type: DecisionEventType): SignalCategory {
    switch (type) {
        case 'shot_accept':
        case 'framing_choice':
        case 'movement_choice':
            return 'preference';

        case 'shot_reject':
        case 'performance_reject':
            return 'rejection';

        case 'shot_override':
        case 'character_edit':
        case 'location_edit':
            return 'correction';

        case 'style_change':
        case 'intent_set':
        case 'intent_clear':
            return 'style';

        case 'chat_topic_discussed':
        case 'beat_commit':
        case 'treatment_commit':
            return 'preference';

        default:
            return 'preference';
    }
}
