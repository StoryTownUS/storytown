/* ═══════════════════════════════════════════════════════════════
   Story Town — Beat Extractor (V2.0 — Three-Layer Directing Engine)
   
   Transforms raw screenplay lines into a three-layer directing model.
   No LLM. No hallucination. Pure rules.
   
   Pipeline (per scene):
     Layer 1 — Drama:    ScreenplayLine[] → ActionUnit[] → Beat[]
     Layer 2 — Physical:  Beat[] → BaseSetups → MappedCameraSetups
     Layer 3 — Editorial: CameraSetups → ExpandedShots[]
   
   Core principles:
     - Shots follow CHANGE, not dialogue
     - Camera setups are STABLE ANCHORS, generated before beats are mapped
     - New setups only on spatial change, POV shift, or power reversal
     - Every turn beat MUST include a mandatory reaction shot
     - Consecutive same-family beats within a setup = 1 shot (long take)
     - Total shots ≈ beats × densityFactor (default 2.5)
   
   Ground truth (Bury the Truth, 2:30 single-scene short):
     ~7 beats → ~5 setups → ~20 shots
   ═══════════════════════════════════════════════════════════════ */

import type { ScreenplayLine } from '@/lib/screenplay-model';
import { parseScreenplayTextToLines, segmentIntoScenes } from '@/lib/screenplay-model';
import type {
    Framing, FramingModifier, Composition, ViewType,
    Movement, ShotFunction, ShotRelation, DurationHint,
} from '@/lib/schema';
import type { Shot } from '@/lib/types';

/** Internal engine shot type — NOT the same as ShotRow.shotFraming.
 *  Mapped to parametric Framing at the boundary by ShotListPanel. */
type ShotType =
    | 'WIDE' | 'CU' | 'MCU' | 'OTS' | 'INSERT'
    | 'TRACKING' | '2-SHOT' | 'POV' | 'ESTABLISHING';

/* ─── Types ─── */

export interface ActionUnit {
    id: string;
    type: 'dialogue' | 'action' | 'reaction';
    actor: string;           // character who acts
    text: string;            // raw text
    want: string;            // inferred intention
    emotionalRegister: string;  // calm, angry, vulnerable, tense, etc.
    sourceLineIds: string[];
    /** 0-based sentence index within the source line (for sentence-level provenance) */
    sourceSentenceIndex?: number;
    /** Phase 2: set by signal-based segmentation when change score exceeds threshold */
    _segmentBoundary?: boolean;
}

export interface Beat {
    id: string;
    
    // Core logic
    subject: string;              // who drives the beat
    want: string;                 // what they want
    obstacle: string;             // what blocks them
    tactics: string[];            // how they try
    
    // Outcome
    result: 'success' | 'failure' | 'partial';
    turn: boolean;                // does it shift power/direction?
    intensity: 'low' | 'medium' | 'high';
    
    // Emotional layer
    emotionalValue: string;       // tension, intimacy, anger, etc.
    
    // Structure
    beatType: 'hook' | 'build' | 'turn' | 'payoff';
    
    // Source
    unitIds: string[];
    sourceLineIds: string[];
}

export interface ShotCluster {
    beatId: string;
    beatType: Beat['beatType'];
    shots: Array<{
        role: 'setup' | 'action' | 'reaction';
        action: string;
        shotType: ShotType;           // legacy compat
        movement: string;
        dramaticQuestion: string;
        emotion: string;
        beatType: string;
        beatLabel: string;
        sourceLineIds: string[];
        /** 0-based sentence index within the source line */
        sourceSentenceIndex?: number;
        // Parametric dimensions
        shotFraming?: Framing;
        framingModifier?: FramingModifier;
        shotComposition?: Composition;
        viewType?: ViewType;
        shotMovement?: Movement;
        cameraAngle?: import('@/lib/camera-vocabulary').CameraAngleId;
        shotFunction?: ShotFunction;
        relationToPrev?: ShotRelation;
        durationHint?: DurationHint;
        // Setup metadata
        setupId?: string;
        setupType?: string;
        setupSide?: 'A' | 'B';
    }>;
}

/* ─── ID Generator ─── */

// A6: random IDs — kill reset-counter / Date.now collision hazards
const rid = () => (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID().slice(0, 8)
    : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
function auId(): string { return `au-${rid()}`; }
function beatId(): string { return `beat-${rid()}`; }

/* ═══════════════════════════════════════════════════════════════
   DIRECTOR CONFIG — Controls pacing, cut density, framing choices
   
   This is what connects the UI style controls to the engine.
   Each directing style produces a different config that changes:
   - cutOnSameSetup: if true, always cut even within same setup
   - framingBase: default framing for low-intensity beats
   - framingDialogue: framing for dialogue beats
   - reactionShots: whether to add explicit reaction shots
   - cutDensity: multiplier for cut frequency
   
   NOTE: splitThreshold was removed in Phase 2. Segmentation is now
   driven directly by StyleVector.changeSensitivity via signal scoring.
   ═══════════════════════════════════════════════════════════════ */

export interface DirectorConfig {
    /** If true, always cut even on same setup + same framing. */
    cutOnSameSetup: boolean;
    /** Default framing for low-intensity / observational beats. */
    framingBase: Framing;
    /** Framing for dialogue beats. */
    framingDialogue: Framing;
    /** If true, add reaction shots on every turn. If false, skip. */
    reactionShots: boolean;
    /** Cut density multiplier. 1.0 = normal, 0.5 = half as many cuts, 2.0 = twice as many. */
    cutDensity: number;
}

/* ═══════════════════════════════════════════════════════════════
   STYLE VECTOR — Parametric Directing Grammar

   4 axes that control all structural coverage decisions.
   Presets are coordinates in this space, not special code.

   Axes:
     changeSensitivity  — how easily text splits into beats (segmentation)
     cutAggression      — how often we cut within a beat (editing density)
     subjectDistance     — how close the camera lives (framing bias)
     reactionBias       — whether reactions get their own shots (explicitness)
   ═══════════════════════════════════════════════════════════════ */

export interface StyleVector {
    changeSensitivity: number;  // 0 = coarse blocks, 1 = hyper-granular
    cutAggression: number;      // 0 = hold everything, 1 = cut constantly
    subjectDistance: number;     // 0 = wide/spatial, 1 = close/emotional
    reactionBias: number;       // 0 = implied drama, 1 = explicit reactions
}

/** Linear interpolation */
function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * Math.max(0, Math.min(1, t));
}

/** Derive engine-native DirectorConfig from a StyleVector */
function vectorToConfig(v: StyleVector): DirectorConfig {
    return {
        cutOnSameSetup: v.cutAggression > 0.6,
        framingBase:
            v.subjectDistance < 0.2  ? 'WS' :
            v.subjectDistance < 0.55 ? 'MS' :
            v.subjectDistance < 0.85 ? 'MCU' : 'CU',
        framingDialogue:
            v.subjectDistance < 0.3  ? 'MS' :
            v.subjectDistance < 0.55 ? 'MCU' :
            v.subjectDistance < 0.9  ? 'CU' : 'ECU',
        reactionShots: v.reactionBias > 0.5,
        cutDensity: lerp(0.5, 2.0, v.cutAggression),
    };
}

/**
 * Named presets as coordinates in the 4-axis style space.
 * Values are solved backwards from the original DirectorConfig presets
 * so that vectorToConfig(STYLE_VECTORS[x]) === old DIRECTOR_PRESETS[x].
 * Zero behavioral regression.
 */
const STYLE_VECTORS: Record<string, StyleVector> = {
    'classical': {
        changeSensitivity: 0.667,    // split=20
        cutAggression: 0.333,        // density=1.0, cutOnSame=false
        subjectDistance: 0.45,       // base=MS, dialogue=MCU
        reactionBias: 0.7,          // reactions=true
    },
    'french-new-wave': {
        changeSensitivity: 0.833,    // split=15, hyper-granular
        cutAggression: 0.667,        // density=1.5, cutOnSame=true (jump cuts)
        subjectDistance: 0.7,        // base=MCU, dialogue=CU
        reactionBias: 0.2,          // reactions=false, implied drama
    },
    'verite': {
        changeSensitivity: 0.0,      // split=40, coarsest blocks
        cutAggression: 0.067,        // density=0.6, minimal cutting
        subjectDistance: 0.25,       // base=MS, dialogue=MS (documentary feel)
        reactionBias: 0.2,          // reactions=false
    },
    'soviet-montage': {
        changeSensitivity: 1.0,      // split=10, every sentence a shot
        cutAggression: 1.0,          // density=2.0, cutOnSame=true, always cut
        subjectDistance: 0.95,       // base=CU, dialogue=ECU
        reactionBias: 1.0,          // reactions=true, maximum explicitness
    },
    'wong-kar-wai': {
        changeSensitivity: 0.333,    // split=30, lingering
        cutAggression: 0.2,          // density=0.8, slower pace
        subjectDistance: 0.75,       // base=MCU, dialogue=CU (intimate framing)
        reactionBias: 0.2,          // reactions=false (subjective, internalized)
    },
    'dogma95': {
        changeSensitivity: 0.167,    // split=35, long handheld takes
        cutAggression: 0.0,          // density=0.5, absolute minimum cutting
        subjectDistance: 0.4,        // base=MS, dialogue=MCU
        reactionBias: 0.1,          // reactions=false
    },
    // Card t_8dd0f370 (2026-10-30, "Dani" AD): comedy timing — the listener's
    // reaction IS the punchline, so reactionBias goes up; cutAggression nudges
    // up for a quicker back-and-forth. Derived from 'classical', not invented:
    // changeSensitivity/subjectDistance stay identical to classical on purpose.
    'classical-comedy': {
        changeSensitivity: 0.667,    // same as classical
        cutAggression: 0.45,         // a little higher than classical's 0.333 — quicker back-and-forth
        subjectDistance: 0.45,       // same as classical
        reactionBias: 0.85,          // higher than classical's 0.7 — the reaction is the punchline
    },
};

/** Every directing-style id the engine recognizes, in declaration order. Other
 *  code (pickers, validators) should read from here rather than re-listing ids —
 *  this is the one place a new style is born. */
export const DIRECTING_STYLE_IDS = Object.keys(STYLE_VECTORS);

/** Default config — derived from classical vector */
const DEFAULT_DIRECTOR_CONFIG: DirectorConfig = vectorToConfig(STYLE_VECTORS['classical']);

/** Derived presets for backward compat with code that reads DIRECTOR_PRESETS directly */
export const DIRECTOR_PRESETS: Record<string, DirectorConfig> = Object.fromEntries(
    Object.entries(STYLE_VECTORS).map(([key, vec]) => [key, vectorToConfig(vec)])
);

/* ═══════════════════════════════════════════════════════════════
   STEP 1: Parse Action Units
   ScreenplayLine[] → ActionUnit[]

   Phase 2: Signal-based segmentation.
   Action paragraphs are split by grammar (sentence boundaries),
   then ChangeSignal scoring determines which adjacent units
   should be grouped vs separated. StyleVector.changeSensitivity
   and .reactionBias drive signal weighting directly.

   Key rules:
   - No text-length thresholds (splitThreshold is dead)
   - Score resets after each boundary
   - Speaker signal capped at 1.0 to prevent dialogue over-fragmentation
   ═══════════════════════════════════════════════════════════════ */

/* ── Change Signal System ── */

type ChangeSignalType = 'speaker' | 'subject' | 'emotion' | 'space' | 'tactic';

interface ChangeSignal {
    type: ChangeSignalType;
    strength: number;  // 0–1
}

/** Base importance of each signal type */
const SIGNAL_BASE_SCORES: Record<ChangeSignalType, number> = {
    speaker: 1.0,
    tactic:  0.8,
    space:   0.7,
    subject: 0.6,
    emotion: 0.5,
};

/** Spatial verbs that indicate location/movement change */
const SPATIAL_CHANGE_RE = /\b(enters?|exits?|moves? to|walks? (into|out|toward)|crosses? to|arrives?|leaves?|steps? (into|out)|runs? (into|out)|drives? (to|away)|opens? the door)\b/i;

/**
 * Extract change signals between two adjacent ActionUnits.
 * Formalizes what we already detect: speaker turns, subject changes,
 * emotional shifts, spatial transitions, and tactic switches.
 */
function extractChangeSignals(prev: ActionUnit, curr: ActionUnit): ChangeSignal[] {
    const signals: ChangeSignal[] = [];

    // Speaker change
    let hasSpeakerChange = false;
    if (prev.actor !== curr.actor && prev.actor !== 'SCENE' && curr.actor !== 'SCENE') {
        signals.push({ type: 'speaker', strength: 1.0 });
        hasSpeakerChange = true;
    } else if (prev.actor !== curr.actor && (prev.actor === 'SCENE' || curr.actor === 'SCENE')) {
        // Transition between character action and scene description = weaker signal
        signals.push({ type: 'speaker', strength: 0.4 });
        hasSpeakerChange = true;
    }

    // Subject change (new named character appears)
    // Skip if speaker already fired — they measure the same event
    if (!hasSpeakerChange && curr.actor !== 'SCENE' && curr.actor !== prev.actor) {
        signals.push({ type: 'subject', strength: 0.8 });
    }

    // Emotional register shift
    if (prev.emotionalRegister !== curr.emotionalRegister &&
        prev.emotionalRegister !== 'neutral' && curr.emotionalRegister !== 'neutral') {
        signals.push({ type: 'emotion', strength: 1.0 });
    } else if (prev.emotionalRegister !== curr.emotionalRegister) {
        // Shift to/from neutral = weaker signal
        signals.push({ type: 'emotion', strength: 0.4 });
    }

    // Spatial change (movement verbs in current unit)
    if (SPATIAL_CHANGE_RE.test(curr.text)) {
        signals.push({ type: 'space', strength: 1.0 });
    }

    // Tactic change (intent shifted)
    if (prev.want !== curr.want && prev.want !== 'neutral' && curr.want !== 'neutral') {
        signals.push({ type: 'tactic', strength: 1.0 });
    } else if (prev.want !== curr.want) {
        signals.push({ type: 'tactic', strength: 0.3 });
    }

    return signals;
}

/**
 * Score accumulated change signals, weighted by style.
 * changeSensitivity amplifies speaker/tactic/subject/space signals.
 * reactionBias amplifies emotion signals.
 * Speaker signal is capped at 1.0 to prevent dialogue over-fragmentation.
 */
function scoreSignals(signals: ChangeSignal[], style: StyleVector): number {
    let total = 0;
    for (const s of signals) {
        const base = SIGNAL_BASE_SCORES[s.type] * s.strength;
        switch (s.type) {
            case 'speaker':
                // Cap at 1.0 to prevent dialogue exchanges from over-splitting
                total += Math.min(base * lerp(0.8, 1.2, style.changeSensitivity), 1.0);
                break;
            case 'tactic':
            case 'subject':
            case 'space':
                total += base * lerp(0.8, 1.5, style.changeSensitivity);
                break;
            case 'emotion':
                total += base * lerp(0.5, 1.4, style.reactionBias);
                break;
        }
    }
    return total;
}

// Import for local use + re-export for external consumers — single source of truth.
import { splitActionIntoSentences } from '@/lib/sentence-splitter';
export { splitActionIntoSentences } from '@/lib/sentence-splitter';

export function parseActionUnits(
    lines: ScreenplayLine[],
    knownChars: Set<string>,
    _config: DirectorConfig = DEFAULT_DIRECTOR_CONFIG,
    style: StyleVector = STYLE_VECTORS['classical'],
    claimedSentences?: Set<string>,
): ActionUnit[] {
    const units: ActionUnit[] = [];
    let lastSpeaker = '';

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const text = line.text.trim();
        if (!text) continue;

        switch (line.type) {
            case 'action': {
                // Pure grammar split — no threshold merging
                const sentences = splitActionIntoSentences(text);

                for (let sentenceIdx = 0; sentenceIdx < sentences.length; sentenceIdx++) {
                    // ── Claim/skip: skip sentences already owned by user shots ──
                    // Index counter stays stable (never re-number) so keys don't drift.
                    if (claimedSentences?.has(`${line.id}:${sentenceIdx}`)) {
                        continue;
                    }

                    const sentence = sentences[sentenceIdx];
                    let actor = '';
                    for (const charName of knownChars) {
                        const re = new RegExp(`\\b${charName}\\b`, 'i');
                        if (re.test(sentence)) {
                            actor = charName;
                            break;
                        }
                    }

                    const isReaction = actor !== '' && actor !== lastSpeaker && lastSpeaker !== '';

                    const unit: ActionUnit = {
                        id: auId(),
                        type: isReaction ? 'reaction' : 'action',
                        actor: actor || 'SCENE',
                        text: sentence,
                        want: detectIntent(sentence, 'action'),
                        emotionalRegister: detectEmotionalRegister(sentence),
                        sourceLineIds: [line.id],
                        sourceSentenceIndex: sentenceIdx,
                    };
                    units.push(unit);
                }
                break;
            }

            case 'character': {
                const charName = text.replace(/\s*\(.*?\)\s*$/, '').trim().toUpperCase();
                lastSpeaker = charName;

                // Collect following dialogue + parentheticals
                const dialogueTexts: string[] = [];
                const sourceIds = [line.id];

                for (let j = i + 1; j < lines.length; j++) {
                    const next = lines[j];
                    if (next.type === 'dialogue' || next.type === 'parenthetical') {
                        dialogueTexts.push(next.text.trim());
                        sourceIds.push(next.id);
                    } else {
                        break;
                    }
                }

                const fullDialogue = dialogueTexts.join(' ');

                const unit: ActionUnit = {
                    id: auId(),
                    type: 'dialogue',
                    actor: charName,
                    text: fullDialogue,
                    want: detectIntent(fullDialogue, 'dialogue'),
                    emotionalRegister: detectEmotionalRegister(fullDialogue),
                    sourceLineIds: sourceIds,
                };
                units.push(unit);
                break;
            }

            // dialogue/parenthetical handled above in character block
            case 'dialogue':
            case 'parenthetical':
                break;

            // skip transitions, sfx, narration, visual-description
            default:
                break;
        }
    }

    // ── Signal-based boundary marking ──
    // After all units are created, score change signals between adjacent
    // units and mark boundaries where score exceeds the style-derived threshold.
    // This replaces the old splitThreshold text-length proxy.
    if (units.length > 1) {
        const boundaryThreshold = lerp(1.2, 0.7, style.changeSensitivity);
        let accumulatedScore = 0;

        for (let i = 1; i < units.length; i++) {
            const signals = extractChangeSignals(units[i - 1], units[i]);
            // Decay: distant signals fade, local signals dominate
            accumulatedScore = accumulatedScore * 0.7 + scoreSignals(signals, style);

            if (accumulatedScore > boundaryThreshold) {
                // Mark this unit as a segment boundary (used by assembleBeats)
                units[i]._segmentBoundary = true;
                accumulatedScore = 0;  // Reset accumulator
            }
        }
    }

    return units;
}

/* ═══════════════════════════════════════════════════════════════
   STEP 2: Detect Intent (WANT)
   Deterministic verb/context → want mapping
   
   INTENT FAMILIES: Related intents that should NOT split beats.
   probe/assert/accuse/provoke = all 'pressure' (confrontational)
   avoid/deflect/dismiss = all 'resistance'
   communicate/claim/plead = all 'appeal'
   ═══════════════════════════════════════════════════════════════ */

const INTENT_PATTERNS: Array<{ want: string; patterns: RegExp }> = [
    { want: 'confront',   patterns: /\b(confronts?|demands?|accuses?|challenges?|faces?|turns? on)\b/i },
    { want: 'attack',     patterns: /\b(slams?|throws?|shoves?|kicks?|hits?|punches?|strikes?)\b/i },
    { want: 'avoid',      patterns: /\b(avoids?|ignores?|deflects?|turns? away|looks? away|backs? away)\b/i },
    { want: 'reconcile',  patterns: /\b(comforts?|apologiz|pleads?|reaches? out|forgive)\b/i },
    { want: 'reposition', patterns: /\b(moves?|walks?|enters?|exits?|steps?|crosses?|climbs?|approaches?)\b/i },
    { want: 'possess',    patterns: /\b(grabs?|holds?|takes?|clutches?|snatches?|picks? up)\b/i },
    { want: 'assess',     patterns: /\b(watches?|waits?|observes?|stares?|pauses?|gazes?|looks? to)\b/i },
    { want: 'reveal',     patterns: /\b(shows?|pulls? out|opens?|uncovers?|reveals?)\b/i },
    { want: 'dismiss',    patterns: /\b(scoffs?|rolls? .* eyes?|shrugs?|whatever|snorts?)\b/i },
];

// Dialogue-specific tone detection — ordered by priority (most specific first)
const DIALOGUE_INTENT_PATTERNS: Array<{ want: string; test: (text: string) => boolean }> = [
    { want: 'accuse',   test: (t) => /\b(you always|you never|your fault|you did|you made|this is your)\b/i.test(t) },
    { want: 'claim',    test: (t) => /\b(I was there|I did|I always|I helped|remember when|who was it)\b/i.test(t) },
    { want: 'provoke',  test: (t) => /\b(fuck|shit|damn|hell|bitch|ass)\b/i.test(t) },
    { want: 'deflect',  test: (t) => /\b(whatever|doesn't matter|not now|drop it|forget it)\b/i.test(t) },
    { want: 'plead',    test: (t) => /\b(please|just|I just|come on|look)\b/i.test(t) },
    { want: 'probe',    test: (t) => (t.match(/\?/g) || []).length >= 2 },
    { want: 'assert',   test: (t) => /[!]/.test(t) && t.length > 10 },
    { want: 'challenge', test: (t) => (t.match(/\?/g) || []).length === 1 && t.length > 15 },
];

/**
 * Intent families: related intents that belong to the same dramatic strategy.
 * Used to prevent over-fragmentation of beats.
 */
const INTENT_FAMILIES: Record<string, string> = {
    // Pressure family (confrontational)
    probe: 'pressure', assert: 'pressure', accuse: 'pressure',
    provoke: 'pressure', confront: 'pressure', challenge: 'pressure',
    attack: 'pressure',
    // Resistance family
    avoid: 'resistance', deflect: 'resistance', dismiss: 'resistance',
    // Appeal family
    communicate: 'appeal', claim: 'appeal', plead: 'appeal',
    reconcile: 'appeal',
    // Observation family
    assess: 'observation', reveal: 'observation',
    // Physical family
    reposition: 'physical', possess: 'physical',
    // Catch-all
    neutral: 'neutral',
};

function getIntentFamily(want: string): string {
    return INTENT_FAMILIES[want] || 'neutral';
}

function detectIntent(text: string, unitType: 'action' | 'dialogue'): string {
    // Action lines: match verb patterns
    if (unitType === 'action') {
        for (const { want, patterns } of INTENT_PATTERNS) {
            if (patterns.test(text)) return want;
        }
        // Fallback: if text mentions characters interacting, it's 'assess'
        if (text.length > 20) return 'assess';
        return 'neutral';
    }

    // Dialogue: match tone patterns (most specific first)
    if (unitType === 'dialogue') {
        for (const { want, test } of DIALOGUE_INTENT_PATTERNS) {
            if (test(text)) return want;
        }
        // Fallback: short dialogue = response, long = explanation
        if (text.length < 20) return 'assert';
        return 'claim';
    }

    return 'neutral';
}

/* ═══════════════════════════════════════════════════════════════
   STEP 2b: Detect Emotional Register
   ═══════════════════════════════════════════════════════════════ */

const EMOTION_PATTERNS: Array<{ register: string; pattern: RegExp }> = [
    { register: 'anger',         pattern: /\b(slams?|throws?|screams?|shouts?|yells?|furious|rage|fuck|shit|damn|angr)\b/i },
    { register: 'vulnerability', pattern: /\b(cries?|trembles?|whispers?|sobs?|tears?|please|softly|quietly)\b/i },
    { register: 'tension',       pattern: /\b(stares?|pauses?|silence|freezes?|waits?|breath|tense|beat)\b/i },
    { register: 'sarcasm',       pattern: /\b(sure|right|whatever|great|wonderful|oh really|of course|hilarious)\b/i },
    { register: 'control',       pattern: /\b(calm|steady|measured|quiet|slow|deliberate|cold)\b/i },
    { register: 'desperation',   pattern: /\b(pleads?|begs?|desperate|need|have to|must)\b/i },
    { register: 'disgust',       pattern: /\b(disgust|revuls|scoffs?|pathetic|rolls? .* eyes)\b/i },
    { register: 'resignation',   pattern: /\b(sighs?|shakes? .* head|drops?|gives? up|fine|whatever)\b/i },
];

function detectEmotionalRegister(text: string): string {
    for (const { register, pattern } of EMOTION_PATTERNS) {
        if (pattern.test(text)) return register;
    }
    return 'neutral';
}

/* ═══════════════════════════════════════════════════════════════
   STEP 3: Detect Result (SUCCESS / FAILURE / PARTIAL)
   This is what drives turns. Cinema = consequence.
   ═══════════════════════════════════════════════════════════════ */

/**
 * Given two adjacent action units from different actors,
 * determine whether the first actor's want succeeded.
 */
function detectResult(
    prevUnit: ActionUnit,
    currUnit: ActionUnit,
): 'success' | 'failure' | 'partial' {
    // If same actor, no opposition — partial by default
    if (prevUnit.actor === currUnit.actor) return 'partial';

    const prevWant = prevUnit.want;
    const currWant = currUnit.want;

    // Direct opposition patterns:
    // confront vs avoid → failure (confronter fails)
    // confront vs confront → partial (mutual escalation)
    // confront vs reconcile → partial (yielding but on own terms)
    // attack vs avoid → failure
    // probe vs deflect → failure
    // accuse vs deflect → failure
    // plead vs dismiss → failure
    // claim vs provoke → failure

    const OPPOSITION: Record<string, string[]> = {
        confront:  ['avoid', 'deflect', 'dismiss'],
        attack:    ['avoid', 'reposition'],
        probe:     ['deflect', 'avoid', 'dismiss'],
        accuse:    ['deflect', 'dismiss', 'avoid'],
        plead:     ['dismiss', 'avoid', 'provoke'],
        claim:     ['provoke', 'dismiss', 'accuse'],
        assert:    ['deflect', 'dismiss'],
    };

    const YIELD: Record<string, string[]> = {
        confront:  ['reconcile', 'plead', 'communicate'],
        probe:     ['communicate', 'reveal', 'claim'],
        accuse:    ['plead', 'reconcile'],
        plead:     ['reconcile', 'communicate'],
    };

    // Check if opposition blocks the want
    if (OPPOSITION[prevWant]?.includes(currWant)) return 'failure';

    // Check if response yields to the want
    if (YIELD[prevWant]?.includes(currWant)) return 'success';

    // Emotional register shifts indicate partial results
    if (prevUnit.emotionalRegister !== currUnit.emotionalRegister) return 'partial';

    return 'partial';
}

/* ═══════════════════════════════════════════════════════════════
   STEP 4: Assemble Beats
   Group ActionUnits by conflict progression.
   New beat starts only when intention OR power truly changes.
   ═══════════════════════════════════════════════════════════════ */

function isBeatBoundary(prev: ActionUnit, curr: ActionUnit): boolean {
    // Phase 2: Signal-based segmentation marks boundaries during parseActionUnits.
    // If the signal system flagged this unit, honor it unconditionally.
    if (curr._segmentBoundary) return true;

    // CORE RULE: Only split when the DRAMATIC STRATEGY changes,
    // not when individual words differ.
    
    const prevFamily = getIntentFamily(prev.want);
    const currFamily = getIntentFamily(curr.want);
    
    // Same intent family = same beat, regardless of actor
    if (prevFamily === currFamily) return false;
    
    // Neutral never causes a split
    if (currFamily === 'neutral' || prevFamily === 'neutral') return false;
    
    // Physical action interrupting dialogue = beat break
    if (prev.type === 'dialogue' && curr.type === 'action' && 
        currFamily === 'physical' && curr.actor !== 'SCENE') return true;
    
    // Strategy changed across family lines
    return prevFamily !== currFamily;
}

/**
 * Look-ahead confirmation: a family change only counts as a beat boundary
 * if the NEW family sustains for at least 2 units. Otherwise it's just
 * a momentary tactic switch within the same dramatic event.
 */
function confirmedBoundary(units: ActionUnit[], splitIdx: number): boolean {
    const curr = units[splitIdx];

    // Phase 2: signal-based boundaries are authoritative — never veto them
    if (curr._segmentBoundary) return true;

    const currFamily = getIntentFamily(curr.want);
    
    // Check: does at least one of the next 2 units share the same family?
    for (let j = splitIdx + 1; j < Math.min(splitIdx + 3, units.length); j++) {
        const nextFamily = getIntentFamily(units[j].want);
        if (nextFamily === currFamily) return true; // sustained — real shift
    }
    
    // Also confirm if emotional register shifted to a high-intensity emotion
    if (['anger', 'desperation', 'disgust'].includes(curr.emotionalRegister)) return true;
    
    // Not sustained — absorb into current beat
    return false;
}

export function assembleBeats(units: ActionUnit[]): Beat[] {
    if (units.length === 0) return [];

    const beats: Beat[] = [];
    let currentUnits: ActionUnit[] = [units[0]];

    for (let i = 1; i < units.length; i++) {
        const prev = units[i - 1];
        const curr = units[i];

        if (isBeatBoundary(prev, curr) && confirmedBoundary(units, i)) {
            // Finalize current beat
            beats.push(finalizeBeat(currentUnits, beats.length));
            currentUnits = [curr];
        } else {
            currentUnits.push(curr);
        }
    }

    // Finalize last beat
    if (currentUnits.length > 0) {
        beats.push(finalizeBeat(currentUnits, beats.length));
    }

    // POST-PROCESS: Merge tiny LOW-INTENSITY beats into their neighbors.
    // Phase 2: only merge weak beats — meaningful micro-beats (tension, montage)
    // must survive even at 1 unit. Count alone is not a valid merge criterion.
    const mergedBeats: Beat[] = [];
    for (let i = 0; i < beats.length; i++) {
        const beat = beats[i];
        if (beat.unitIds.length < 2 && beat.intensity === 'low' && mergedBeats.length > 0) {
            // Absorb into previous beat
            const prev = mergedBeats[mergedBeats.length - 1];
            prev.unitIds.push(...beat.unitIds);
            prev.sourceLineIds.push(...beat.sourceLineIds);
            prev.tactics = [...new Set([...prev.tactics, ...beat.tactics])];
            // Keep the more intense emotion
            const prevIntensity = EMOTION_INTENSITY_ORDER.indexOf(prev.emotionalValue);
            const currIntensity = EMOTION_INTENSITY_ORDER.indexOf(beat.emotionalValue);
            if (currIntensity > prevIntensity) {
                prev.emotionalValue = beat.emotionalValue;
            }
            // Recalculate turn and intensity
            if (beat.turn) prev.turn = true;
            prev.intensity = scoreIntensity(prev);
        } else {
            mergedBeats.push(beat);
        }
    }

    // POST-PROCESS 2: Split oversized beats.
    // Observational/narrative scenes often collapse into 1 giant beat
    // because all intents share the same family ("observation").
    // A beat with >4 action units is too much visual ground for 1-2 shots.
    // Split into sub-beats of ~3 units for proper coverage.
    const MAX_UNITS_PER_BEAT = 4;
    const splitBeats: Beat[] = [];
    for (const beat of mergedBeats) {
        if (beat.unitIds.length <= MAX_UNITS_PER_BEAT) {
            splitBeats.push(beat);
        } else {
            // Split into chunks of ~3 units
            const chunkSize = 3;
            for (let start = 0; start < beat.unitIds.length; start += chunkSize) {
                const chunkUnitIds = beat.unitIds.slice(start, start + chunkSize);
                const chunkSourceIds = beat.sourceLineIds.filter((_, idx) => {
                    // Map source line IDs proportionally
                    const unitStart = start;
                    const unitEnd = Math.min(start + chunkSize, beat.unitIds.length);
                    const srcStart = Math.floor((unitStart / beat.unitIds.length) * beat.sourceLineIds.length);
                    const srcEnd = Math.floor((unitEnd / beat.unitIds.length) * beat.sourceLineIds.length);
                    return idx >= srcStart && idx < srcEnd;
                });
                
                splitBeats.push({
                    ...beat,
                    id: beatId(),
                    unitIds: chunkUnitIds,
                    sourceLineIds: chunkSourceIds.length > 0 ? chunkSourceIds : beat.sourceLineIds.slice(start, start + chunkSize),
                    // Vary beat type for visual variety
                    beatType: start === 0 ? 'hook' : (start + chunkSize >= beat.unitIds.length ? 'payoff' : 'build'),
                });
            }
        }
    }

    // Assign beat types based on position + turns
    assignBeatTypes(splitBeats);

    return splitBeats;
}

function finalizeBeat(units: ActionUnit[], _index: number): Beat {
    // Subject = the actor who appears most / drives the beat
    const actorCounts = new Map<string, number>();
    for (const u of units) {
        if (u.actor !== 'SCENE') {
            actorCounts.set(u.actor, (actorCounts.get(u.actor) || 0) + 1);
        }
    }
    const subject = [...actorCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'SCENE';

    // Want = the dominant want
    const wantCounts = new Map<string, number>();
    for (const u of units) {
        wantCounts.set(u.want, (wantCounts.get(u.want) || 0) + 1);
    }
    const want = [...wantCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'neutral';

    // Obstacle = the opposing actor's dominant want
    const opposingUnits = units.filter(u => u.actor !== subject && u.actor !== 'SCENE');
    const obstacle = opposingUnits.length > 0
        ? opposingUnits[opposingUnits.length - 1].want
        : 'none';

    // Tactics = unique wants used in the beat
    const tactics = [...new Set(units.map(u => u.want).filter(w => w !== 'neutral'))];

    // Result: check the last two opposing action units
    let result: Beat['result'] = 'partial';
    if (units.length >= 2) {
        const lastTwo = units.slice(-2);
        if (lastTwo[0].actor !== lastTwo[1].actor) {
            result = detectResult(lastTwo[0], lastTwo[1]);
        }
    }

    // Emotional value: most intense register in the beat (must be computed before turn detection)
    const emotionalValue = getMostIntenseEmotion(units);

    // Turn: definitive result OR high emotional shift = power shift
    // Loosened: high intensity alone qualifies (the scene FEELS like it turned)
    const hasEmotionalShift = units.some(u => u.emotionalRegister !== units[0].emotionalRegister);
    const hasDefinitiveResult = result === 'success' || result === 'failure';
    const hasHighEmotion = ['anger', 'desperation', 'disgust'].includes(emotionalValue);
    const turn = hasDefinitiveResult || (hasEmotionalShift && hasHighEmotion);

    const beat: Beat = {
        id: beatId(),
        subject,
        want,
        obstacle,
        tactics,
        result,
        turn,
        intensity: 'low', // will be computed by scoreIntensity
        emotionalValue,
        beatType: 'build', // will be assigned in post-processing
        unitIds: units.map(u => u.id),
        sourceLineIds: units.flatMap(u => u.sourceLineIds),
    };

    // Score intensity
    beat.intensity = scoreIntensity(beat);

    return beat;
}

/* ═══════════════════════════════════════════════════════════════
   STEP 4b: Score Intensity
   Drives camera grammar. Without this, coverage is flat.
   ═══════════════════════════════════════════════════════════════ */

function scoreIntensity(beat: Beat): 'low' | 'medium' | 'high' {
    let score = 0;

    // Emotional signals
    if (['anger', 'desperation', 'disgust'].includes(beat.emotionalValue)) score += 2;
    if (['vulnerability', 'tension'].includes(beat.emotionalValue)) score += 1;

    // Physical action tactics
    if (beat.tactics.some(t => ['attack', 'possess', 'confront'].includes(t))) score += 2;

    // Turn = high drama
    if (beat.turn) score += 3;

    // Provocation / accusation
    if (beat.tactics.includes('provoke') || beat.tactics.includes('accuse')) score += 1;

    // Result clarity (definitive = more intense)
    if (beat.result === 'success' || beat.result === 'failure') score += 1;

    if (score >= 5) return 'high';
    if (score >= 2) return 'medium';
    return 'low';
}

const EMOTION_INTENSITY_ORDER = [
    'neutral', 'control', 'sarcasm', 'resignation',
    'tension', 'vulnerability', 'desperation', 'disgust', 'anger',
];

function getMostIntenseEmotion(units: ActionUnit[]): string {
    let maxIdx = 0;
    let maxEmotion = 'neutral';
    for (const u of units) {
        const idx = EMOTION_INTENSITY_ORDER.indexOf(u.emotionalRegister);
        if (idx > maxIdx) {
            maxIdx = idx;
            maxEmotion = u.emotionalRegister;
        }
    }
    return maxEmotion;
}

/* ═══════════════════════════════════════════════════════════════
   STEP 4c: Assign Beat Types
   Position-based + turn detection.
   ═══════════════════════════════════════════════════════════════ */

function assignBeatTypes(beats: Beat[]): void {
    if (beats.length === 0) return;

    // First beat = hook
    beats[0].beatType = 'hook';

    // Last beat = payoff
    if (beats.length > 1) {
        beats[beats.length - 1].beatType = 'payoff';
    }

    // Find the beat with the highest intensity + turn → that's the TURN
    // Allow multiple turns if the scene has enough beats
    let turnIdx = -1;
    let maxTurnScore = -1;
    for (let i = 1; i < beats.length - 1; i++) {
        if (beats[i].turn || beats[i].intensity === 'high') {
            const score = (beats[i].turn ? 3 : 0)
                        + (beats[i].intensity === 'high' ? 3 : beats[i].intensity === 'medium' ? 1 : 0);
            if (score > maxTurnScore) {
                maxTurnScore = score;
                turnIdx = i;
            }
        }
    }

    if (turnIdx >= 0) {
        beats[turnIdx].beatType = 'turn';
    }

    // Everything else = build
    for (let i = 1; i < beats.length - 1; i++) {
        if (i !== turnIdx) {
            beats[i].beatType = 'build';
        }
    }
}

/* ═══════════════════════════════════════════════════════════════
   STEP 5: Beat → Shot Cluster
   Each beat produces 1-3 shots. NEVER more.
   Turn beats MUST include a reaction shot.
   ═══════════════════════════════════════════════════════════════ */

/**
 * Build a readable action description from the beat's ACTUAL TEXT.
 * Shows what happens in the screenplay as a complete, readable sentence.
 * NO truncation with "(+N more)" — this text feeds prompts.
 */
function buildBeatActionDescription(beat: Beat, beatUnits: ActionUnit[], knownChars: Set<string>): string {
    if (beatUnits.length === 0) {
        return `@${beat.subject} — ${beat.want}`;
    }

    const parts: string[] = [];

    for (const u of beatUnits) {
        if (u.type === 'dialogue') {
            // Dialogue: show as quoted speech with character tag (full line — feeds prompts)
            parts.push(`@${u.actor}: "${u.text}"`);
        } else {
            // Action/reaction: show as stage direction with character tags
            parts.push(formatUnitText(u, knownChars));
        }
    }

    return parts.join(' · ') || `@${beat.subject} — ${beat.want}`;
}

function formatUnitText(unit: ActionUnit, knownChars: Set<string>): string {
    let text = unit.text;
    for (const charName of knownChars) {
        const re = new RegExp(`\\b${charName}\\b`, 'gi');
        text = text.replace(re, `@${charName}`);
    }
    // Full sentence — no truncation. This text is the shot's action and feeds prompts.
    return text;
}

// (truncateText removed — the screenplay is the source of truth; the shot/prompt
// chain must never mutate it. UI compactness is the display layer's job, via CSS.)

function findOpposingCharacter(beat: Beat, beatUnits: ActionUnit[]): string | null {
    for (const u of beatUnits) {
        if (u.actor !== beat.subject && u.actor !== 'SCENE') {
            return u.actor;
        }
    }
    return null;
}

/* ═══════════════════════════════════════════════════════════════
   LAYER 2: PHYSICAL CINEMA — Camera Setups
   
   The camera setup layer sits between drama (beats) and editorial (shots).
   
   Key principle: setups are STABLE ANCHORS generated from scene
   geometry BEFORE beats are applied. Beats map INTO existing setups.
   New setups are only created by spatial/POV triggers.
   
   Pre-pass: generateBaseSetups(characters)  → stable anchors
   Mapping:  mapBeatsToSetups(beats, setups)  → assignment
   Triggers: requiresNewSetup(prev, curr)     → tightened variants
   ═══════════════════════════════════════════════════════════════ */

export interface CameraSetup {
    id: string;
    type: 'wide' | 'single' | 'two-shot' | 'insert';
    side?: 'A' | 'B';                // axis relationship (for singles)
    subject: string;                  // who this camera covers
    composition: Composition;         // spatial arrangement — NOT framing
    coversBeatIds: string[];          // which beats this position services
    parentSetupId?: string;           // if this is a tightened variant, points to original
}

// A6: random setup IDs — no global counter reset collisions
function setupId(): string { return `setup-${rid()}`; }

/**
 * PRE-PASS: Generate base camera setups from scene geometry.
 * These are stable anchors — they don't change per beat.
 * 
 * For a 2-person dialogue scene:  [wide, single-A, single-B]
 * For a 3+ person scene:          [wide, single per key character, group]
 * For action/no-dialogue:         [wide, tracking/insert]
 */
function generateBaseSetups(characters: string[]): CameraSetup[] {
    const chars = characters.filter(c => c !== 'SCENE');
    const setups: CameraSetup[] = [];

    // ALWAYS: establishing wide
    setups.push({
        id: setupId(),
        type: 'wide',
        subject: 'SCENE',
        composition: 'group',
        coversBeatIds: [],
    });

    if (chars.length >= 2) {
        // 2-person scene: over-shoulder singles per character
        setups.push({
            id: setupId(),
            type: 'single',
            side: 'A',
            subject: chars[0],
            composition: 'over-shoulder',
            coversBeatIds: [],
        });
        setups.push({
            id: setupId(),
            type: 'single',
            side: 'B',
            subject: chars[1],
            composition: 'over-shoulder',
            coversBeatIds: [],
        });
    } else if (chars.length === 1) {
        // Solo scene: single
        setups.push({
            id: setupId(),
            type: 'single',
            side: 'A',
            subject: chars[0],
            composition: 'single',
            coversBeatIds: [],
        });
    }

    return setups;
}

/**
 * Detect if a beat transition requires a NEW setup (tightened variant).
 * Only fires on spatial change, POV shift, or power reversal.
 */
function requiresNewSetup(prevBeat: Beat, currBeat: Beat, units: ActionUnit[]): boolean {
    // Power reversal (turn) → need tighter coverage
    if (currBeat.turn) return true;

    // Spatial change: detected from 'reposition' tactic in action units
    const currUnits = units.filter(u => currBeat.unitIds.includes(u.id));
    const hasSpatialChange = currUnits.some(u => 
        u.want === 'reposition' || 
        /\b(walks? (to|over|away)|steps? (closer|over|back)|moves? (to|over)|crosses|retreats?|runs?)\b/i.test(u.text)
    );
    if (hasSpatialChange) return true;

    // POV shift: the driving character changed
    if (prevBeat.subject !== currBeat.subject && prevBeat.beatType !== 'hook') return false; // POV shifts are handled by existing singles, not new setups

    return false;
}

/**
 * Create a tightened variant of an existing setup.
 * E.g., OTS → MCU of the same character from the same position.
 */
/**
 * Create a tightened variant of an existing setup.
 * Now only changes composition context, not framing (framing resolved at shot time).
 */
function tightenSetup(original: CameraSetup): CameraSetup {
    return {
        id: setupId(),
        type: original.type,
        side: original.side,
        subject: original.subject,
        composition: original.composition,
        coversBeatIds: [],
        parentSetupId: original.id,
    };
}

/**
 * Map beats into camera setups.
 * Each beat gets assigned to one or more existing setups.
 * New setups (tightened variants) only created by triggers.
 */
function mapBeatsToSetups(
    beats: Beat[],
    setups: CameraSetup[],
    units: ActionUnit[],
): CameraSetup[] {
    const allSetups = [...setups];
    const MAX_SETUPS = 8;

    const findWide = () => allSetups.find(s => s.type === 'wide')!;
    const findSingle = (subject: string) => {
        return allSetups.find(s => s.type === 'single' && s.subject === subject)
            || allSetups.find(s => s.type === 'single');
    };
    const findTightenedSingle = (subject: string) => {
        return allSetups.find(s => 
            s.type === 'single' && 
            s.subject === subject && 
            s.parentSetupId !== undefined
        );
    };

    for (let i = 0; i < beats.length; i++) {
        const beat = beats[i];
        const prevBeat = i > 0 ? beats[i - 1] : null;

        // Check if we need a new tightened setup
        if (prevBeat && requiresNewSetup(prevBeat, beat, units)) {
            const existing = findSingle(beat.subject);
            if (existing && !findTightenedSingle(beat.subject) && allSetups.length < MAX_SETUPS) {
                const tightened = tightenSetup(existing);
                allSetups.push(tightened);
            }
        }

        switch (beat.beatType) {
            case 'hook': {
                const wide = findWide();
                wide.coversBeatIds.push(beat.id);
                const single = findSingle(beat.subject);
                if (single && single !== wide) {
                    single.coversBeatIds.push(beat.id);
                }
                break;
            }
            case 'turn': {
                const tightened = findTightenedSingle(beat.subject) || findSingle(beat.subject);
                if (tightened) tightened.coversBeatIds.push(beat.id);
                const beatUnits = units.filter(u => beat.unitIds.includes(u.id));
                const opponent = findOpposingCharacter(beat, beatUnits);
                if (opponent) {
                    const oppSetup = findSingle(opponent) || findTightenedSingle(opponent);
                    if (oppSetup) oppSetup.coversBeatIds.push(beat.id);
                }
                break;
            }
            case 'build': {
                const single = beat.intensity === 'high' 
                    ? (findTightenedSingle(beat.subject) || findSingle(beat.subject))
                    : findSingle(beat.subject);
                if (single) single.coversBeatIds.push(beat.id);
                const beatUnits = units.filter(u => beat.unitIds.includes(u.id));
                const opponent = findOpposingCharacter(beat, beatUnits);
                if (opponent && beatUnits.some(u => u.type === 'dialogue' && u.actor === opponent)) {
                    const oppSetup = findSingle(opponent);
                    if (oppSetup) oppSetup.coversBeatIds.push(beat.id);
                }
                break;
            }
            case 'payoff': {
                const single = findSingle(beat.subject);
                if (single) single.coversBeatIds.push(beat.id);
                const payoffUnits = units.filter(u => beat.unitIds.includes(u.id));
                const hasSpatialPayoff = payoffUnits.some(u =>
                    /\b(gone|vanish|disappear|empty|reveal|walks? (off|away|out)|leaves?|departs?|exits?)\b/i.test(u.text)
                    || u.type === 'action'
                );
                if (hasSpatialPayoff) {
                    const wide = findWide();
                    wide.coversBeatIds.push(beat.id);
                }
                break;
            }
        }

        // Action/observational fallback: any beat NOT covered by a dialogue single (i.e. an
        // action scene with only a wide setup) lands on the wide, so it still earns a shot
        // (visual coverage) instead of being dropped by expandSetupsToShots. Dialogue beats
        // are already covered by their singles, so this only affects no-dialogue scenes.
        if (!allSetups.some(s => s.coversBeatIds.includes(beat.id))) {
            findWide().coversBeatIds.push(beat.id);
        }
    }

    return allSetups.filter(s => s.coversBeatIds.length > 0);
}

/* ═══════════════════════════════════════════════════════════════
   LAYER 3: SHOT PROGRESSION ENGINE
   
   Replaces independent shot generation with a STATEFUL LOOP.
   Each shot is constructed from 5 dimensions, not selected from an enum.
   
   Key behaviors:
     - smoothTransition: max 1 framing step, except TURNs (intentional break)
     - shouldCut: same setup + same framing + no turn → HOLD (extend prev shot)
     - motivated alternation: don't ping-pong mechanically, hold on same speaker
     - PAYOFF widening: scenes release tension, don't stay tight
   ═══════════════════════════════════════════════════════════════ */

const FRAMING_ORDER: Framing[] = ['WS', 'MS', 'MCU', 'CU', 'ECU'];

interface ShotState {
    framing: Framing;
    setupId: string;
    subject: string;
}

interface ExpandedShot {
    action: string;
    // Legacy compat
    shotType: ShotType;
    movement: string;
    // Parametric (the real data)
    shotFraming: Framing;
    framingModifier?: FramingModifier;
    shotComposition: Composition;
    viewType: ViewType;
    shotMovement: Movement;
    cameraAngle?: import('@/lib/camera-vocabulary').CameraAngleId;
    shotFunction: ShotFunction;
    relationToPrev: ShotRelation;
    durationHint: DurationHint;
    // Metadata
    dramaticQuestion: string;
    emotion: string;
    beatType: string;
    beatLabel: string;
    sourceLineIds: string[];
    /** 0-based sentence index within the source line */
    sourceSentenceIndex?: number;
    setupId: string;
    setupType: CameraSetup['type'];
    setupSide?: 'A' | 'B';
}

/* ─── Progression Resolvers ─── */

/** Intensity → target framing. Low = wide, high = tight. */
function mapIntensityToFraming(intensity: Beat['intensity'], beat?: Beat, config: DirectorConfig = DEFAULT_DIRECTOR_CONFIG): Framing {
    // Use beat context for smarter framing assignment
    if (beat) {
        // Hook beats → WS (scene establishment is wide)
        if (beat.beatType === 'hook') return 'WS';
        // Payoff beats → MS (resolution, breathe room)
        if (beat.beatType === 'payoff') return 'MS';
        // Turn beats → CU (drama, the moment)
        if (beat.beatType === 'turn') return 'CU';
        // Dialogue-heavy → use config's dialogue framing
        if (beat.tactics.some(t => ['accuse', 'plead', 'claim', 'challenge', 'assert'].includes(t))) return config.framingDialogue;
        // Physical action → config's base framing
        if (beat.tactics.some(t => ['reposition', 'possess', 'attack'].includes(t))) return config.framingBase;
        // Observation/assessment → config's base framing
        if (beat.tactics.some(t => ['assess', 'reveal'].includes(t))) return config.framingBase;
    }

    // Fallback intensity-based (uses config.framingBase for low)
    switch (intensity) {
        case 'low':    return config.framingBase;
        case 'medium': return config.framingDialogue;
        case 'high':   return 'CU';
        default:       return config.framingBase;
    }
}

/**
 * Smooth transition: max 1 step on the framing scale.
 * TURN beats can jump to any framing (intentional break).
 * PAYOFF beats widen one step (tension release).
 */
function smoothTransition(
    prev: Framing,
    target: Framing,
    beat: Beat,
): { framing: Framing; modifier?: FramingModifier } {
    // TURN → allow jump (intentional break in continuity)
    if (beat.beatType === 'turn') {
        return { framing: target };
    }

    // PAYOFF → widen one step (tension release)
    if (beat.beatType === 'payoff') {
        const prevIdx = FRAMING_ORDER.indexOf(prev);
        if (prevIdx > 0) {
            return { framing: FRAMING_ORDER[prevIdx - 1] };
        }
        return { framing: prev };
    }

    const prevIdx = FRAMING_ORDER.indexOf(prev);
    const targetIdx = FRAMING_ORDER.indexOf(target);
    const delta = targetIdx - prevIdx;

    // Already at target or 1 step away → smooth
    if (Math.abs(delta) <= 1) return { framing: target };

    // More than 1 step → move 1 step + add modifier
    if (delta > 0) {
        return { framing: FRAMING_ORDER[prevIdx + 1], modifier: 'tight' };
    }
    return { framing: FRAMING_ORDER[prevIdx - 1], modifier: 'loose' };
}

/**
 * Action-scene framing variety. Dialogue scenes earn coverage from setup alternation
 * (shot/reverse between two singles); pure ACTION/visual scenes have only a wide setup,
 * so without this every beat resolves to the SAME framing and HOLDS into one shot
 * (the "1 scene = 1 establishing shot" collapse). This roves the framing per beat —
 * anchored to the director's framingBase (Wide↔Close slider) and beat intensity, paced by
 * cutDensity (Hold↔Cut slider): sparse styles (Verité/Dogma) hold every other beat for
 * long takes; busy styles (Soviet/FNW) cut every beat. Only called for action-only scenes,
 * so dialogue coverage and the manual shot path are never affected.
 */
function varyActionFraming(prev: Framing, beat: Beat, ordinal: number, config: DirectorConfig): Framing {
    const order = FRAMING_ORDER; // ['WS','MS','MCU','CU','ECU'] wide→tight
    const clampIdx = (i: number) => Math.max(0, Math.min(order.length - 1, i));
    const baseIdx = Math.max(0, order.indexOf(config.framingBase));
    // Push IN from a wide/mid base, OPEN UP from an already-tight base (CU/ECU). Without
    // this, a tight-base style (Soviet Montage) would just clamp at ECU and re-collapse.
    const dir = baseIdx >= 3 ? -1 : 1;
    // Turn beats jump the strongest step (the dramatic moment of the scene).
    if (beat.beatType === 'turn') return order[clampIdx(baseIdx + 2 * dir)];
    // Sparse styles (cutDensity < 0.8: Verité, Dogma, Wong Kar-Wai) hold on alternating
    // beats → longer observational takes, fewer shots. Busy styles cut every beat.
    if (config.cutDensity < 0.8 && ordinal % 2 === 1) return prev;
    const tighten = dir > 0 ? (beat.intensity === 'high' ? 2 : beat.intensity === 'medium' ? 1 : 0) : 0;
    // Breathing rhythm around the base so consecutive shots differ → a cut, not a hold.
    const cycle = [0, 1, 2, 1][ordinal % 4] * dir;
    return order[clampIdx(baseIdx + tighten + cycle)];
}

/** Movement resolver: TURN → push-in, late escalation → push-in, else static */
function resolveMovement(beat: Beat, prev: ShotState | null): Movement {
    if (beat.beatType === 'turn') return 'push-in';

    // Late escalation: high intensity after static
    if (beat.intensity === 'high' && prev) return 'push-in';

    return 'static';
}

/** Function resolver: beat type → narrative purpose */
function resolveFunction(beat: Beat): ShotFunction {
    if (beat.beatType === 'hook') return 'establishing';
    if (beat.beatType === 'turn') return 'reaction';
    return 'standard';
}

/** Relation resolver: drives cut logic */
function resolveRelation(prev: ShotState | null, setup: CameraSetup, setupSide?: 'A' | 'B', prevSide?: 'A' | 'B', prevFraming?: Framing, currFraming?: Framing): ShotRelation {
    if (!prev) return 'cut';

    // Same setup = match cut (continuity within same camera position)
    if (prev.setupId === setup.id) return 'match';

    // Alternating sides = reverse (ping-pong)
    if (prevSide && setupSide && prevSide !== setupSide) return 'reverse';

    // Same composition, different framing = push
    if (prevFraming && currFraming && prevFraming !== currFraming) return 'push';

    return 'cut';
}

/** Duration hint based on function + beat holding */
function resolveDuration(shotFn: ShotFunction, isHeld: boolean): DurationHint {
    if (shotFn === 'reaction') return 'short';
    if (isHeld) return 'long';
    return 'medium';
}

/**
 * Shot suppression: when NOT to cut.
 * Director config controls whether we always cut or hold.
 */
function shouldCut(prev: ShotState | null, setupId: string, framing: Framing, shotFn: ShotFunction, config: DirectorConfig = DEFAULT_DIRECTOR_CONFIG): boolean {
    if (!prev) return true;

    // Director says always cut on same setup (e.g. French New Wave jump cuts)
    if (config.cutOnSameSetup) return true;

    // Same setup + same framing + not a reaction = HOLD
    if (
        prev.setupId === setupId &&
        prev.framing === framing &&
        shotFn !== 'reaction'
    ) {
        return false;
    }

    return true;
}

/**
 * Motivated setup assignment: not blind ping-pong.
 * Hold on same speaker unless TURN or subject changed.
 */
function assignSetupForBeat(
    beat: Beat,
    setups: CameraSetup[],
    prevSetupId: string | null,
    prevSubject: string | null,
): CameraSetup {
    // Only alternate for 2-setup dialogue scenes
    if (setups.length < 2) return setups[0];

    const singles = setups.filter(s => s.type === 'single');
    if (singles.length !== 2) return setups[0];

    // HOLD on same speaker unless TURN or subject changed
    if (beat.beatType !== 'turn' && beat.subject === prevSubject) {
        const sameSubjectSetup = singles.find(s => s.subject === beat.subject);
        if (sameSubjectSetup) return sameSubjectSetup;
    }

    // Alternate: pick the setup not used last
    if (prevSetupId === singles[0].id) return singles[1];
    if (prevSetupId === singles[1].id) return singles[0];

    // Default: match by subject
    return singles.find(s => s.subject === beat.subject) || singles[0];
}

/** Convert parametric framing + composition → legacy ShotType for backward compat */
function toLegacyShotType(framing: Framing, comp: Composition, view: ViewType, fn?: ShotFunction): ShotType {
    if (view === 'pov') return 'POV';
    if (view === 'insert') return 'INSERT';
    if (fn === 'establishing') return 'ESTABLISHING';
    if (comp === 'over-shoulder') return 'OTS';
    if (comp === 'two-shot') return '2-SHOT';
    switch (framing) {
        case 'WS': return 'WIDE';
        case 'MS': return 'MCU'; // closest legacy equivalent
        case 'MCU': return 'MCU';
        case 'CU': return 'CU';
        case 'ECU': return 'CU';
        default: return 'MCU';
    }
}

/* ─── Shot Expansion via Progression Engine ─── */

/**
 * FILM RULE −1 (card film-rule-minus-one, 2026-10-30): "only what a camera can see can
 * be in a shot." A scene heading is prose for the reader, never a camera-visible moment —
 * so the establishing WIDE must cover the scene's own opening description lines, never
 * the heading text. TRAP: never synthesize `Establish ${sceneHeading}` again; that shot
 * had sourceLineIds: [] (no camera-visible line at all) and was special-cased to sort
 * first (removed below) because it had nothing real to sort by.
 *
 * Opening block = consecutive 'action' lines right after the heading, stopping at the
 * first character cue (a real scene has description before dialogue starts). If the
 * scene opens straight into dialogue with no leading description, fall back to the
 * scene's first action line anywhere. If the scene has no action line at all, there is
 * nothing to establish — return null (no establishing shot, per the rule).
 */
function buildEstablishingShot(lines: ScreenplayLine[], wideSetup: CameraSetup): ExpandedShot | null {
    let i = 0;
    while (i < lines.length && lines[i].type === 'scene-heading') i++;
    const opening: ScreenplayLine[] = [];
    while (i < lines.length && lines[i].type === 'action') {
        opening.push(lines[i]);
        i++;
    }
    let sourceLines = opening;
    if (sourceLines.length === 0) {
        const firstAction = lines.find(l => l.type === 'action');
        if (!firstAction) return null;
        sourceLines = [firstAction];
    }
    const actionText = sourceLines.map(l => l.text.trim()).filter(Boolean).join(' ');
    if (!actionText) return null;
    return {
        action: actionText,
        shotType: 'ESTABLISHING',
        movement: 'static',
        shotFraming: 'WS',
        shotComposition: 'group',
        viewType: 'standard',
        shotMovement: 'static',
        shotFunction: 'establishing',
        relationToPrev: 'cut',
        durationHint: 'medium',
        dramaticQuestion: 'Where are we?',
        emotion: 'neutral',
        beatType: 'hook',
        beatLabel: 'ESTABLISHING',
        sourceLineIds: sourceLines.map(l => l.id),
        setupId: wideSetup.id,
        setupType: 'wide',
    };
}

/** Film Rule −1 guard: a shot whose ONLY source lines are non-filmable element types
 *  (scene-heading, transition, character, parenthetical) covers nothing a camera can
 *  see — drop it rather than merge (simpler; these shots carry no unique content since
 *  their real substance, if any, already lives on the adjacent action/dialogue shot). */
export const NON_FILMABLE_LINE_TYPES: ReadonlySet<string> = new Set(['scene-heading', 'transition', 'character', 'parenthetical']);
function isFilmableShot(shot: ExpandedShot, lineTypeById: Map<string, ScreenplayLine['type']>): boolean {
    if (shot.sourceLineIds.length === 0) return false;
    return shot.sourceLineIds.some(id => {
        const t = lineTypeById.get(id);
        return t === undefined || !NON_FILMABLE_LINE_TYPES.has(t);
    });
}

function expandSetupsToShots(
    setups: CameraSetup[],
    beats: Beat[],
    units: ActionUnit[],
    knownChars: Set<string>,
    lines: ScreenplayLine[],
    config: DirectorConfig = DEFAULT_DIRECTOR_CONFIG,
): ExpandedShot[] {
    const allShots: ExpandedShot[] = [];
    let prevState: ShotState | null = null;
    let prevSide: ('A' | 'B') | undefined;

    // Shot/reverse dialogue coverage needs TWO speakers to alternate between. With 0 or 1
    // single setup there's nothing to reverse to, so the scene is visual — give it action
    // coverage (varied framing per beat, below) instead of collapsing onto one flat single.
    // (Fixes 1-speaker observational scenes — a character alone watching the street with a
    //  single line of dialogue.) Two-hander dialogue scenes (≥2 singles) take the untouched path.
    const singleSetupCount = setups.filter(s => s.type === 'single').length;
    const isActionScene = singleSetupCount < 2;
    let actionOrdinal = 0;

    // First: establishing shot from the wide setup — Film Rule −1: built from the scene's
    // own opening description lines, never the heading (see buildEstablishingShot above).
    const wideSetup = setups.find(s => s.type === 'wide');
    if (wideSetup) {
        const estShot = buildEstablishingShot(lines, wideSetup);
        if (estShot) {
            allShots.push(estShot);
            prevState = { framing: 'WS', setupId: wideSetup.id, subject: 'SCENE' };
        }
    }

    // Process each beat through the progression engine
    for (const beat of beats) {
        const beatUnits = units.filter(u => beat.unitIds.includes(u.id));
        const coveredSetups = setups.filter(s => s.coversBeatIds.includes(beat.id));
        if (coveredSetups.length === 0) continue;

        // Assign setup (motivated alternation, not blind ping-pong)
        const setup = assignSetupForBeat(
            beat, coveredSetups, prevState?.setupId || null, prevState?.subject || null,
        );

        // Resolve framing via progression
        const baseFraming = mapIntensityToFraming(beat.intensity, beat, config);
        let resolvedFraming: Framing;
        let modifier: FramingModifier | undefined;
        if (isActionScene && prevState) {
            // Visual/action scene: rove the framing per beat so it cuts instead of holding
            // the whole scene into one wide. Anchored to the director's base + intensity,
            // paced by the Hold↔Cut slider. (Dialogue scenes never reach this branch.)
            resolvedFraming = varyActionFraming(prevState.framing, beat, actionOrdinal++, config);
            modifier = undefined;
        } else {
            const t = prevState
                ? smoothTransition(prevState.framing, baseFraming, beat)
                : { framing: baseFraming, modifier: undefined as FramingModifier | undefined };
            resolvedFraming = t.framing;
            modifier = t.modifier;
        }

        // Resolve other dimensions
        const movement = resolveMovement(beat, prevState);
        const shotFn = resolveFunction(beat);
        const comp = setup.composition;
        const view: ViewType = 'standard'; // elevated later for POV/INSERT
        const side = setup.side;

        // Shot suppression: should we cut or hold?
        if (!shouldCut(prevState, setup.id, resolvedFraming, shotFn, config)) {
            // HOLD — extend previous shot instead of adding new one
            const lastShot = allShots[allShots.length - 1];
            if (lastShot) {
                const additionalText = buildBeatActionDescription(beat, beatUnits, knownChars);
                lastShot.action += ` · ${additionalText}`;
                lastShot.sourceLineIds.push(...beat.sourceLineIds);
                lastShot.durationHint = 'long'; // held shots are long takes
                // Keep the more intense emotion
                const prevEmoIdx = EMOTION_INTENSITY_ORDER.indexOf(lastShot.emotion);
                const currEmoIdx = EMOTION_INTENSITY_ORDER.indexOf(beat.emotionalValue);
                if (currEmoIdx > prevEmoIdx) {
                    lastShot.emotion = beat.emotionalValue;
                }
            }
            continue;
        }

        // Resolve relation
        const relation = resolveRelation(prevState, setup, side, prevSide, prevState?.framing, resolvedFraming);

        // Build the shot
        const legacyShotType = toLegacyShotType(resolvedFraming, comp, view, shotFn);
        const shot: ExpandedShot = {
            action: buildBeatActionDescription(beat, beatUnits, knownChars),
            shotType: legacyShotType,
            movement: movement,
            shotFraming: resolvedFraming,
            framingModifier: modifier,
            shotComposition: comp,
            viewType: view,
            shotMovement: movement,
            shotFunction: shotFn,
            relationToPrev: relation,
            durationHint: resolveDuration(shotFn, false),
            // TRAP (card t_8dd0f370, 2026-10-30): beat.subject is 'SCENE' when no real
            // character drives the beat (finalizeBeat's actor-count fallback) — NEVER
            // template that into "@SCENE want?"; only a real, known character name may
            // be addressed with @. Falls back to a subject-free question instead.
            dramaticQuestion: beat.turn
                ? `${beat.want} vs ${beat.obstacle} — who wins?`
                : (beat.subject !== 'SCENE' && knownChars.has(beat.subject))
                    ? `What does @${beat.subject} want? (${beat.want})`
                    : 'What changes here?',
            emotion: beat.emotionalValue,
            beatType: beat.beatType,
            beatLabel: `${beat.beatType.toUpperCase()} — ${beat.want}`,
            sourceLineIds: beat.sourceLineIds,
            sourceSentenceIndex: beatUnits[0]?.sourceSentenceIndex,
            setupId: setup.id,
            setupType: setup.type,
            setupSide: side,
        };

        allShots.push(shot);

        // TURN beat: mandatory reaction shot (gated by director config)
        if (beat.turn && config.reactionShots) {
            const opponent = findOpposingCharacter(beat, beatUnits);
            const reactionSetup = coveredSetups.find(s => s.subject === opponent) 
                || coveredSetups.find(s => s.subject !== beat.subject);
            const lastUnit = beatUnits[beatUnits.length - 1];
            
            // Reaction is always CU, always short
            const reactionShot: ExpandedShot = {
                // v1.9: always the script's own words (never a placeholder like
                // "The consequence — partial", which is in no screenplay).
                action: lastUnit
                    ? (lastUnit.type === 'dialogue'
                        ? `@${lastUnit.actor}: "${lastUnit.text}"`
                        : formatUnitText(lastUnit, knownChars))
                    : beatUnits.map(u => formatUnitText(u, knownChars)).join(' · '),
                shotType: 'CU',
                movement: 'static',
                shotFraming: 'CU',
                shotComposition: reactionSetup?.composition || 'single',
                viewType: 'standard',
                shotMovement: 'static',
                shotFunction: 'reaction',
                relationToPrev: 'reverse',
                durationHint: 'short',
                dramaticQuestion: opponent
                    ? `How does @${opponent} respond?`
                    : 'What is the emotional consequence?',
                emotion: beat.emotionalValue,
                beatType: beat.beatType,
                beatLabel: `REACTION — ${beat.result}`,
                sourceLineIds: lastUnit?.sourceLineIds || beat.sourceLineIds.slice(-1),
                sourceSentenceIndex: lastUnit?.sourceSentenceIndex,
                setupId: reactionSetup?.id || setup.id,
                setupType: reactionSetup?.type || 'single',
                setupSide: reactionSetup?.side,
            };
            allShots.push(reactionShot);

            // Update state to reaction shot
            prevState = { framing: 'CU', setupId: reactionShot.setupId, subject: opponent || beat.subject };
            prevSide = reactionShot.setupSide;
        } else {
            // Update state
            prevState = { framing: resolvedFraming, setupId: setup.id, subject: beat.subject };
            prevSide = side;
        }
    }

    // Film Rule −1 guard: drop any shot whose sourceLineIds are ONLY non-filmable line
    // types (or empty) — a camera cannot see a heading, a transition, a character cue
    // or a parenthetical, so a shot built from nothing else is not a shot.
    const lineTypeById = new Map(lines.map(l => [l.id, l.type]));
    const filmableShots = allShots.filter(s => isFilmableShot(s, lineTypeById));

    console.log(`[ProgressionEngine] ${filmableShots.length} shots generated (${beats.length} beats, ${setups.length} setups)`);

    return filmableShots;
}

/* ═══════════════════════════════════════════════════════════════
   ORCHESTRATOR — Three-Layer Pipeline
   
   ScreenplayLine[] → ActionUnit[] → Beat[]
                                       ↓
                              BaseSetups (pre-pass)
                                       ↓
                              MappedSetups (assignment)
                                       ↓
                              Progression Engine → ExpandedShot[]
   ═══════════════════════════════════════════════════════════════ */

export function extractBeats(
    lines: ScreenplayLine[],
    knownChars: Set<string>,
): Beat[] {
    const units = parseActionUnits(lines, knownChars);
    return assembleBeats(units);
}

/**
 * Main entry point: screenplay lines → shot list via three-layer pipeline.
 * Returns ShotCluster[] for backward compatibility with ShotListPanel.
 */
/* ═══════════════════════════════════════════════════════════════
   STYLE LOOK + CADENCE — the directing recipe layer.
   Each named style has a signature LOOK (camera angles + movement) and a CADENCE:
   montage styles SUBDIVIDE each beat into extra tighter inserts (more shots), sparse
   styles MERGE runs of beats into one long take (fewer shots). This is what makes the
   six styles produce genuinely different shot lists from the SAME beats — count + look.
   Runs as a post-pass over the expanded shots; dialogue/manual paths are unaffected
   structurally (it only re-frames/duplicates the auto shots the engine already built).
   ═══════════════════════════════════════════════════════════════ */
type StyleAngle = import('@/lib/camera-vocabulary').CameraAngleId;
interface StyleLook { angles: StyleAngle[]; moves: Movement[]; split: boolean; mergeEvery: number; }
const STYLE_LOOK: Record<string, StyleLook> = {
    // Balanced coverage, eye-level with the occasional low hero angle, mostly static.
    'classical':       { angles: ['eye-level', 'eye-level', 'low'], moves: ['static', 'static', 'push-in'], split: false, mergeEvery: 0 },
    // Jump-cut energy: handheld, canted; split each held beat into separate cuts.
    'french-new-wave': { angles: ['eye-level', 'dutch', 'eye-level'], moves: ['handheld', 'pan', 'handheld'], split: true, mergeEvery: 0 },
    // Documentary long takes: eye-level handheld, merge beats into fewer shots.
    'verite':          { angles: ['eye-level'], moves: ['handheld'], split: false, mergeEvery: 2 },
    // Montage: collide low/dutch/high angles, static frames; EVERY detail its own shot (Potemkin).
    'soviet-montage':  { angles: ['low', 'dutch', 'high', 'eye-level'], moves: ['static'], split: true, mergeEvery: 0 },
    // Intimate, lingering: tight-ish, slow push-ins, slight low angle.
    'wong-kar-wai':    { angles: ['eye-level', 'low'], moves: ['push-in', 'static'], split: false, mergeEvery: 0 },
    // Dogma 95: raw handheld, long takes, minimal cutting.
    'dogma95':         { angles: ['eye-level'], moves: ['handheld'], split: false, mergeEvery: 3 },
    // Card t_8dd0f370: classical's look, timed for comedy — quick back-and-forth,
    // hold on the reaction after the punchline. Same angles/moves as classical;
    // the timing itself lives in STYLE_VECTORS['classical-comedy'] (reactionBias/
    // cutAggression), not here — this entry only has to resolve and look right.
    'classical-comedy': { angles: ['eye-level', 'eye-level', 'low'], moves: ['static', 'static', 'push-in'], split: false, mergeEvery: 0 },
};

/** Normalize a style name/alias → a STYLE_LOOK key (canonical id). */
function resolveStyleId(input?: string): string {
    if (!input) return 'classical';
    const key = STYLE_ALIAS_MAP[input] ?? input;
    return STYLE_LOOK[key] ? key : 'classical';
}

/** Apply a style's look (angle + movement) and cadence (split / merge) to the shots. */
function applyStyleLook(shots: ExpandedShot[], styleId: string): ExpandedShot[] {
    const look = STYLE_LOOK[styleId] || STYLE_LOOK['classical'];

    // 1) Signature look — angle + movement per content shot. Establishing stays neutral.
    let content = 0;
    for (const s of shots) {
        if (s.shotFunction === 'establishing') { s.cameraAngle = 'eye-level'; s.shotMovement = 'static'; s.movement = 'static'; continue; }
        s.cameraAngle = look.angles[content % look.angles.length];
        if (s.shotFunction !== 'reaction') { s.shotMovement = look.moves[content % look.moves.length]; s.movement = s.shotMovement; }
        content++;
    }

    // 2) Montage SPLIT — break each held beat ("A · B · C") into separate shots, one per
    //    detail, each with its own (progressively tighter) framing + angle. NOT duplication —
    //    distinct content per cut (the Potemkin collision of details).
    if (look.split) {
        const order = FRAMING_ORDER;
        const out: ExpandedShot[] = [];
        for (const s of shots) {
            if (s.shotFunction === 'establishing') { out.push(s); continue; }
            const pieces = s.action.split(' · ').map(p => p.trim()).filter(Boolean);
            if (pieces.length <= 1) { out.push(s); continue; }
            const baseI = Math.max(0, order.indexOf(s.shotFraming));
            pieces.forEach((piece, k) => {
                out.push({
                    ...s,
                    action: piece,
                    shotFraming: order[Math.min(order.length - 1, baseI + Math.min(k, 2))], // first holds, rest punch in
                    cameraAngle: look.angles[k % look.angles.length],
                    shotMovement: look.moves[k % look.moves.length],
                    movement: look.moves[k % look.moves.length],
                    viewType: k === 0 ? s.viewType : 'insert',
                    shotFunction: k === 0 ? s.shotFunction : 'insert-detail',
                    relationToPrev: 'cut',
                    durationHint: 'short',
                    beatLabel: k === 0 ? s.beatLabel : 'INSERT',
                });
            });
        }
        shots = out;
    }

    // 3) Sparse merge — fold runs of content shots into one long take.
    if (look.mergeEvery > 1) {
        const out: ExpandedShot[] = [];
        let run: ExpandedShot[] = [];
        const flush = () => {
            if (run.length === 0) return;
            const first = run[0];
            first.action = run.map(r => r.action).join(' · ');
            first.sourceLineIds = run.flatMap(r => r.sourceLineIds);
            first.durationHint = 'long';
            out.push(first);
            run = [];
        };
        for (const s of shots) {
            if (s.shotFunction === 'establishing') { flush(); out.push(s); continue; }
            run.push(s);
            if (run.length >= look.mergeEvery) flush();
        }
        flush();
        shots = out;
    }

    return shots;
}

export function extractShotClusters(
    lines: ScreenplayLine[],
    knownChars: Set<string>,
    sceneHeading: string,
    directorConfig?: DirectorConfig,
    styleVector?: StyleVector,
    claimedSentences?: Set<string>,
    styleId?: string,
): ShotCluster[] {
    const config = directorConfig || DEFAULT_DIRECTOR_CONFIG;
    const style = styleVector || STYLE_VECTORS['classical'];

    // Layer 1: Drama — parse and assemble beats (signal-based segmentation)
    // Claimed sentences are skipped at the unit level — beats re-form naturally.
    const units = parseActionUnits(lines, knownChars, config, style, claimedSentences);
    const beats = assembleBeats(units);

    // Layer 2: Physical Cinema — generate and map camera setups.
    // Only characters who actually SPEAK (have a dialogue unit) get dialogue shot/reverse
    // singles. Names that merely appear in action are SUBJECTS, not speakers — so a scene
    // with no dialogue has only a wide setup and flows into visual/action coverage instead
    // of phantom shot/reverse. (Fixes the "named-but-silent BREWSTER tagged as dialogue" bug.)
    const speakingChars = [...new Set(units.filter(u => u.type === 'dialogue').map(u => u.actor))].filter(a => a !== 'SCENE');
    const baseSetups = generateBaseSetups(speakingChars);
    const mappedSetups = mapBeatsToSetups(beats, baseSetups, units);

    // Layer 3: Shot Progression Engine — stateful shot construction
    const expandedShots = expandSetupsToShots(mappedSetups, beats, units, knownChars, lines, config);

    // Layer 4: Chronological Sort — the progression engine groups by camera logic
    // (setup + framing + hold), which can produce non-chronological output when
    // the hold mechanism merges non-adjacent beats. This post-pass re-sorts into
    // strict screenplay order while preserving all camera metadata.
    const lineIdToIndex = new Map<string, number>();
    for (let i = 0; i < lines.length; i++) {
        lineIdToIndex.set(lines[i].id, i);
    }
    expandedShots.sort((a, b) => {
        // Earliest screenplay line position for each shot. Film Rule −1 removed the old
        // "empty sourceLineIds → always first" special case for the heading-only
        // establishing shot — every shot now carries real, filmable sourceLineIds (the
        // guard in expandSetupsToShots drops anything that doesn't), so plain first-line
        // ordering is correct with no carve-out.
        const aMin = a.sourceLineIds.length > 0
            ? Math.min(...a.sourceLineIds.map(id => lineIdToIndex.get(id) ?? Infinity))
            : Infinity;
        const bMin = b.sourceLineIds.length > 0
            ? Math.min(...b.sourceLineIds.map(id => lineIdToIndex.get(id) ?? Infinity))
            : Infinity;
        if (aMin !== bMin) return aMin - bMin;
        // Tiebreak: by sourceSentenceIndex within the same line
        return (a.sourceSentenceIndex ?? 0) - (b.sourceSentenceIndex ?? 0);
    });

    // Directing recipe — apply the style's look (angle + movement) and cadence
    // (montage subdivides into more shots; sparse merges into fewer long takes).
    const styledShots = applyStyleLook(expandedShots, resolveStyleId(styleId));

    console.log(`[BeatExtractor] Scene: "${sceneHeading}" → ${beats.length} beats, ${mappedSetups.length} setups, ${styledShots.length} shots (style: ${resolveStyleId(styleId)})`);

    // Convert to ShotCluster[] for backward compatibility
    return styledShots.map(shot => ({
        beatId: shot.setupId,
        beatType: shot.beatType as Beat['beatType'],
        shots: [{
            role: 'action' as const,
            action: shot.action,
            shotType: shot.shotType,
            movement: shot.movement,
            dramaticQuestion: shot.dramaticQuestion,
            emotion: shot.emotion,
            beatType: shot.beatType,
            beatLabel: shot.beatLabel,
            sourceLineIds: shot.sourceLineIds,
            sourceSentenceIndex: shot.sourceSentenceIndex,
            // Parametric dimensions
            shotFraming: shot.shotFraming,
            framingModifier: shot.framingModifier,
            shotComposition: shot.shotComposition,
            viewType: shot.viewType,
            shotMovement: shot.shotMovement,
            cameraAngle: shot.cameraAngle,
            shotFunction: shot.shotFunction,
            relationToPrev: shot.relationToPrev,
            durationHint: shot.durationHint,
            // Setup metadata
            setupId: shot.setupId,
            setupType: shot.setupType,
            setupSide: shot.setupSide,
        }],
    }));
}

/* ═══════════════════════════════════════════════════════════════
   STYLE RESOLVER — Single source of truth for director style mapping

   Accepts:
     - string preset name (including aliases)
     - Partial<StyleVector> for fine-tuning / blending
     - undefined → classical defaults

   Presets are coordinates in STYLE_VECTORS.
   Aliases map legacy/UI names to canonical preset keys.
   ═══════════════════════════════════════════════════════════════ */

export const STYLE_ALIAS_MAP: Record<string, string> = {
    // Canonical names (identity map)
    'classical': 'classical',
    'french-new-wave': 'french-new-wave',
    'verite': 'verite',
    'soviet-montage': 'soviet-montage',
    'wong-kar-wai': 'wong-kar-wai',
    'dogma95': 'dogma95',
    'classical-comedy': 'classical-comedy',

    // bayesian was identical to classical — aliased, not duplicated
    'bayesian': 'classical',

    // Aliases — simplified UI names, legacy keys, related styles
    'minimalist': 'dogma95',
    'dynamic': 'soviet-montage',
    'intimate': 'wong-kar-wai',
    'handheld': 'verite',
    'documentary': 'verite',
    'aggressive': 'soviet-montage',
    'contemplative': 'dogma95',
    'romantic': 'wong-kar-wai',
};

/**
 * Resolve any director style input → canonical StyleVector.
 * Used internally to thread the vector through the pipeline.
 */
export function resolveStyleVector(input?: string | Partial<StyleVector>): StyleVector {
    if (!input) {
        return STYLE_VECTORS['classical'];
    }

    if (typeof input === 'string') {
        const key = STYLE_ALIAS_MAP[input] ?? input;
        return STYLE_VECTORS[key] || STYLE_VECTORS['classical'];
    }

    // Partial vector → merge with classical defaults
    return {
        ...STYLE_VECTORS['classical'],
        ...input,
    };
}

/**
 * Resolve any director style input → canonical DirectorConfig.
 *
 * Accepts:
 *   - string: preset name or alias → resolves to STYLE_VECTORS coordinate
 *   - Partial<StyleVector>: merges with classical defaults → derives config
 *   - undefined: classical defaults
 */
export function resolveDirectorStyle(input?: string | Partial<StyleVector>): DirectorConfig {
    return vectorToConfig(resolveStyleVector(input));
}

/* ═══════════════════════════════════════════════════════════════
   PUBLIC COMPILER — buildShotListFromScreenplay()

   The SINGLE entry point for all shot generation.
   No caller should ever call extractShotClusters directly.

   Pipeline:
     1. parseScreenplayTextToLines(text) → ScreenplayLine[]
     2. segmentIntoScenes(lines) → ScreenplayScene[]
     3. Extract known character names
     4. For each scene: extractShotClusters(scene.lines, chars, heading, config)
     5. Return flat results with per-scene sceneId mapping
   ═══════════════════════════════════════════════════════════════ */

/** Result from the compiler — one entry per shot with scene routing info */
export interface CompiledShot {
    /** Scene heading from the screenplay (e.g., "INT. KITCHEN – NIGHT") */
    sceneHeading: string;
    /** Index of the scene in the screenplay (0-based) */
    sceneIndex: number;
    /** The shot cluster data from the beat-extractor engine */
    cluster: ShotCluster;
}

export interface CompilerResult {
    shots: CompiledShot[];
    sceneCount: number;
    characterNames: Set<string>;
}

/**
 * Screenplay-to-coverage compiler.
 *
 * Every entry point in the app — StoryDevelopment, Writer's Room,
 * ReviewPage rebuild, rebuildAndApply — calls this function.
 * extractShotClusters is the engine. This is the interface.
 */
export function buildShotListFromScreenplay(opts: {
    screenplayText: string;
    directorStyle?: string;
    // When provided (the normal narrative case), these are the editor's REAL lines
    // with their real ids. Shots then bind to ids the screenplay highlighter knows,
    // so screenplay↔shot highlighting works. Omitted (e.g. freeform A/V) → parse text.
    lines?: ScreenplayLine[];
}): CompilerResult | null {
    const { screenplayText, directorStyle, lines: realLines } = opts;

    // Step 1: Get typed lines — prefer the editor's real lines (real ids) over re-parsing.
    const lines = (realLines && realLines.length > 0)
        ? realLines
        : (screenplayText.trim() ? parseScreenplayTextToLines(screenplayText) : []);
    if (lines.length === 0) return null;

    // Step 2: Segment by scene
    const scenes = segmentIntoScenes(lines);
    if (scenes.length === 0) return null;

    // Step 3: Extract known character names
    const characterNames = new Set<string>();
    for (const line of lines) {
        if (line.type === 'character' && line.text.trim()) {
            const clean = line.text.trim().replace(/\s*\(.*?\)\s*$/, '').trim().toUpperCase();
            if (clean) characterNames.add(clean);
        }
    }

    // Step 4: Resolve director style → both config and vector
    const styleVec = resolveStyleVector(directorStyle);
    const config = vectorToConfig(styleVec);

    // Step 5: Run the three-layer engine per scene
    const compiledShots: CompiledShot[] = [];

    for (const scene of scenes) {
        // Scene lines as ScreenplayLine[] (the engine accepts this type)
        const sceneLines: ScreenplayLine[] = scene.lines.map((l, i) => ({
            // Real editor id when we have it (so highlighting matches); fabricated only as fallback.
            id: l.id ?? `compiled-${scene.sceneIndex}-${i}`,
            type: l.type as ScreenplayLine['type'],
            text: l.text,
        }));

        const clusters = extractShotClusters(
            sceneLines,
            characterNames,
            scene.heading,
            config,
            styleVec,
            undefined,
            directorStyle,
        );

        for (const cluster of clusters) {
            compiledShots.push({
                sceneHeading: scene.heading,
                sceneIndex: scene.sceneIndex,
                cluster,
            });
        }
    }

    console.log(`[ShotCompiler] ${scenes.length} scenes → ${compiledShots.length} shots (style: ${directorStyle || 'classical'})`);

    return {
        shots: compiledShots,
        sceneCount: scenes.length,
        characterNames,
    };
}

/* ═══════════════════════════════════════════════════════════════
   HEADING NORMALIZER — stable scene matching

   Prevents scene duplication from whitespace/casing differences.
   Used by all code that compares scene headings.
   ═══════════════════════════════════════════════════════════════ */

/** Normalize a scene heading for stable comparison. */
export function normalizeHeading(heading: string): string {
    return heading.trim().replace(/\s+/g, ' ').toUpperCase();
}

/* ═══════════════════════════════════════════════════════════════
   LEGACY MAPPER — compiledShotsToLegacy()

   The ONE place where CompiledShot[] → Shot[] mapping lives.
   Both generateShotsForConcept and rebuildShotsFromScreenplay
   call this. No duplication. No drift.
   ═══════════════════════════════════════════════════════════════ */

export interface LegacyMappingOpts {
    conceptId: number;
    avgDuration: number;
}

/**
 * Map compiler output → legacy Shot[] for pipeline consumers.
 * This is the ONLY function that performs this mapping.
 */
export function compiledShotsToLegacy(
    compiledShots: CompiledShot[],
    opts: LegacyMappingOpts,
): Shot[] {
    const { conceptId, avgDuration } = opts;
    let idx = 0;

    return compiledShots
        .filter(compiled => compiled.cluster.shots.length > 0)
        .map((compiled) => {
            const first = compiled.cluster.shots[0];
            idx++;

            // Duration varies by durationHint from Layer 3 (Editorial)
            // short (reactions, inserts) → 60% of avg
            // long (holds, establishing) → 160% of avg
            const hintedDuration =
                first.durationHint === 'short' ? avgDuration * 0.6 :
                first.durationHint === 'long'  ? avgDuration * 1.6 :
                avgDuration;

            return {
                shotNumber: idx,
                shotId: `shot-${conceptId}-${idx}`,
                // TODO: sceneId should use a stable hash (normalizeHeading)
                // instead of index. Acceptable for now; revisit when scene
                // editing causes index shifts.
                sceneId: String(compiled.sceneIndex),
                beatLabel: first.beatLabel || `Shot ${idx}`,
                beatType: first.beatType || 'action-beat',
                scriptText: first.action,
                voiceover: '',
                action: first.action,
                subjectDescription: first.action,
                setting: compiled.sceneHeading,
                emotion: first.emotion || '',
                visualPrompt: '',
                durationSeconds: Math.max(0.5, Math.round(hintedDuration * 10) / 10),
                grammarLock: {
                    framing: first.shotType?.toLowerCase() || 'medium',
                    angle: 'eye-level',
                    movement: first.movement || 'static',
                    locked: true,
                },
            } satisfies Shot;
        });
}
