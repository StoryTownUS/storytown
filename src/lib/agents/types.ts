/* ─── Story Town — Creative Agents: Core Types ─── */

import type { GeneratedConcept, Shot } from '@/lib/types';
import type { LLMKeyBag } from '@/lib/llm/llmTypes';

// ══════════════════════════════════════════════════════════════
//  PRODUCTION BIBLES — structured ground truth
// ══════════════════════════════════════════════════════════════

/** Canonical appearance record for a recurring character */
export interface CharacterBible {
    id: string;                      // stable UUID
    name: string;                    // "Elena", "The Narrator", "Old Man"
    imageUrl?: string;               // Primary selected image
    imageVariants?: string[];        // All image variants (mood board)
    role?: 'principal' | 'supporting' | 'extra';  // Character importance tier
    appearance: {
        raceOrSpecies: string;       // "Human (Latina)", "Dog (Golden Retriever)", "Alien"
        gender: string;              // "Female", "Male", "Non-binary", "Unspecified"
        hair: string;                // "long dark curly hair", "golden fur"
        clothing: string;            // "red leather jacket, white sneakers", "blue collar"
        age: string;                 // "mid-30s", "3 years old"
        distinguishing: string;      // "scar on left cheek", "one white paw"
    };
    currentWardrobe?: {              // Scene-specific wardrobe (defaults to appearance.clothing)
        summary: string;             // "green apron over white shirt"
        sceneId?: string;            // optional: which scene this wardrobe applies to
    };
    wardrobeImageUrl?: string;       // Reference photo for costume/uniform
    psychologicalProfile?: string;   // Deeper motivation / backstory / inner conflict
    /** One Story Bible: the entry's look paragraph (BibleEntity.profile.text) — what the writer types in
     *  Characters & Places and the Story Bible shows. The picture maker sends it as the person's identity. */
    profileText?: string;
    personality: string;             // 1-line summary: "determined, anxious, quick-witted"
    firstAppearanceShotId: string;   // shotId where character first appears
    shotIds: string[];               // all shots this character appears in
    /** Approved alternate looks — each individually @-callable (e.g. @Ethan · school). */
    looks?: Array<{ id: string; name: string; imageUrl?: string; imageRef?: string; description?: string; sceneId?: string; wardrobe?: string; makeup?: string; hair?: string; emotional?: string }>;
    /** Continuity strip — attribute-over-time keyframe timeline (additive; supersedes flat looks). */
    continuity?: ContinuityStrip;
}

/** A single camera angle / zone within a location — spatial anchor for shot routing */
export interface LocationAngle {
    id: string;                      // e.g. "angle-wide-interior"
    label: string;                   // "Wide Interior", "Bar Counter CU", "Window Booth"
    imageUrl?: string;               // generated/uploaded image
    imageVariants?: string[];        // mood board variants
    cameraPosition: string;          // "wide establishing", "counter-level", "booth POV"
    framingType: 'wide' | 'medium' | 'detail' | 'exterior'; // structured match key

    // Zone routing — used by cinematographer for deterministic shot assignment
    spatialKeywords: string[];       // ["path", "riding", "lane"] — keyword scorer matches these
    uploadedByUser?: boolean;        // true = user upload, false = auto-generated

    // Spatial continuity — teammate review additions
    canonicalView?: boolean;         // primary anchor — used as fallback when no keyword match
    cameraVector?: {                 // prevents reverse-angle flip across cuts
        direction: 'N' | 'S' | 'E' | 'W' | 'NE' | 'NW' | 'SE' | 'SW';
        height: 'low' | 'eye' | 'high';
    };
    connectsTo?: string[];           // neighboring zone IDs — enables continuity across cuts
}

/** Canonical description of a recurring location */
export interface LocationBible {
    id: string;                      // stable UUID
    name: string;                    // "Apartment Kitchen", "City Bridge at Night"
    imageUrl?: string;               // Primary selected image (legacy / wide default)
    imageVariants?: string[];        // All image variants (mood board)
    angles: LocationAngle[];         // 3-4 angle images per location
    environment: 'interior' | 'exterior' | 'mixed';
    timeOfDay: string;               // "golden hour", "night", "overcast afternoon"
    keyFeatures: string[];           // ["exposed brick", "hanging plants", "dim warm light"]
    weather?: string;                // "rainy", "clear", "foggy"
    extras?: string;                 // Background crowd/extras description for this location
    shotIds: string[];               // all shots set in this location
    /** Zone Graph — topological map of location areas (auto-inferred or manual) */
    zones?: Array<{ id: string; label: string; description: string; objects: string[]; lightingHint?: string }>;
    /** Zone Graph — spatial relationships between zones */
    zoneEdges?: Array<{ from: string; to: string; relationship: 'adjacent' | 'visible-from' | 'behind' | 'across' }>;
    /** WorldLabs 3D world — Phase 1 integration */
    referenceImageUrl?: string;      // Uploaded reference photo (legacy single — kept for backward compat)
    referenceImageUrls?: string[];   // Multiple reference photos (up to 5) — all used as image guides
    worldId?: string;                // WorldLabs world ID (returned after generation request)
    worldUrl?: string;              // WorldLabs navigable world embed URL
    worldStatus?: 'pending' | 'ready' | 'failed'; // Generation status
    /** Approved alternate looks (lighting/time/state), each individually @-callable. */
    looks?: Array<{ id: string; name: string; imageUrl?: string; imageRef?: string; description?: string; sceneId?: string; wardrobe?: string; makeup?: string; hair?: string; emotional?: string }>;
    /** Continuity strip — location state-over-time (lighting/time/damage). Additive. */
    continuity?: ContinuityStrip;
}

/** Canonical description of a key prop / object */
export interface ObjectBible {
    id: string;                      // stable UUID
    name: string;                    // "Old Family Recipe Book", "Police Badge"
    imageUrl?: string;
    imageVariants?: string[];
    description: string;             // "A worn leather-bound book with handwritten recipes"
    significance: string;            // "Symbolizes the family tradition being lost"
    visualDetails: string;           // "faded brown cover, yellowed pages, coffee stains"
    shotIds: string[];               // all shots this object appears in
    currentState?: string;           // "clean", "broken", "open", "muddy" — carries forward
    referenceImageUrl?: string;      // Reference photo of the actual prop
    /** 2026-10-15 location first: the place this prop lives in (its table/counter/floor). When set,
     *  the prop is pictured ON that place's surface so shots don't inherit a mismatched set. */
    settingName?: string;
    settingImageUrl?: string;        // the location's picture (data: URL) — sent as a reference
    /** Approved alternate looks — each individually @-callable (e.g. @Badge · tarnished). */
    looks?: Array<{ id: string; name: string; imageUrl?: string; imageRef?: string; description?: string; sceneId?: string; wardrobe?: string; makeup?: string; hair?: string; emotional?: string }>;
}

/** Shared world-building context for spatial/temporal coherence */
export interface WorldContext {
    era: string;                     // "contemporary", "1950s", "medieval"
    region: string;                  // "small-town America", "coastal Mediterranean"
    architecturalStyle: string;      // "art deco", "modern minimalist", "Victorian"
    colorPalette: string;            // "warm earthy tones", "neon and chrome"
    atmosphere: string;              // "cozy and nostalgic", "gritty and urban"
    season: string;                  // "autumn", "summer", "unspecified"
}

// ══════════════════════════════════════════════════════════════
//  CONTINUITY STRIP — attribute-over-time model (keyframe timeline)
//  Additive + OPTIONAL. Old bibles load unchanged (fields undefined).
//  A character/location's change history is modeled as LANES, each a
//  track of KEYFRAMES. A value spans the scenes from its keyframe until
//  the next keyframe on the same lane — so nothing is duplicated; a new
//  block == a real change. Derived from `looks[]` today; authored here next.
// ══════════════════════════════════════════════════════════════

/** One attribute tracked across the film. 'prop' lane references a TrackedProp. */
export type ContinuityLaneKind =
    | 'form'       // e.g. 2D illustration -> physical human (unique to stylized pieces)
    | 'wardrobe'   // costume / clothing
    | 'makeup'     // makeup / FX / dirt / wounds
    | 'hair'       // hairstyle / color
    | 'state'      // emotional state / mood
    | 'prop';      // a prop the character holds — see TrackedProp (Model B)

/**
 * A keyframe = the point where a lane's value CHANGES, pinned to a scene.
 * The value persists (holds) until the next keyframe on the same lane.
 * Every generated image is a durable MediaKey; variants are never auto-deleted.
 */
export interface ContinuityKeyframe {
    id: string;                      // stable id (identity by id, never index)
    laneKind: ContinuityLaneKind;
    startSceneId: string;            // scene id where this value begins
    label: string;                   // short chip text, e.g. "Headphones · clean"
    description?: string;            // seed prompt / longer continuity note
    imageKey?: string;               // durable MediaKey of the SELECTED look image
    variantKeys?: string[];          // durable MediaKeys of ALL generations (kept until user deletes)
    propId?: string;                 // laneKind 'prop' only: which TrackedProp this cell references
}

/**
 * Model B — a prop is a tracked object with its OWN keyframe timeline
 * (pristine -> glowing -> cracked) and is REFERENCED onto whichever character
 * holds it per scene. One source of truth; can travel between characters
 * (e.g. the Earth/orb passed between Nous and Hermes).
 */
export interface TrackedProp {
    id: string;                      // stable UUID
    name: string;                    // "The Earth / orb"
    imageKey?: string;               // durable MediaKey (canonical prop image)
    stateKeyframes?: ContinuityKeyframe[]; // the prop's own state timeline (laneKind:'state')
}

/** The continuity strip attached to a character or location. */
export interface ContinuityStrip {
    /** All lane keyframes flattened; group by laneKind in the UI. */
    keyframes: ContinuityKeyframe[];
}

/** Shared world-building context for spatial/temporal coherence */
export interface WorldContext {
    era: string;                     // "contemporary", "1950s", "medieval"
    region: string;                  // "small-town America", "coastal Mediterranean"
    architecturalStyle: string;      // "art deco", "modern minimalist", "Victorian"
    colorPalette: string;            // "warm earthy tones", "neon and chrome"
    atmosphere: string;              // "cozy and nostalgic", "gritty and urban"
    season: string;                  // "autumn", "summer", "unspecified"
}

/**
 * @deprecated Use BibleEntity[] from '@/lib/schema' instead.
 * Migration: legacyBibleToEntities() in schema-adapters.ts
 * Delete target: once BibleStudio reads from project-store.bibleEntities.
 */
export interface ProductionBibles {
    characters: CharacterBible[];
    locations: LocationBible[];
    objects: ObjectBible[];           // key props and objects
    /** Model B tracked props — props with their own state timeline, referenced onto characters. Additive. */
    trackedProps?: TrackedProp[];
    worldContext: WorldContext;       // shared world-building for coherence
    extractedAt: number;             // Date.now() — when extraction ran
    sourceConceptId: number;         // which GeneratedConcept this came from
}


// ══════════════════════════════════════════════════════════════
//  AGENT SYSTEM — interface contract
// ══════════════════════════════════════════════════════════════

/** What the agent receives */
export interface AgentInput {
    concept: GeneratedConcept;       // full story output (script, shots, screenplay)
    shots: Shot[];                   // all shots (may include edits)
    bibles: ProductionBibles;        // extracted ground truth
    /** @deprecated — use llmKeys (BRIDGE-S1a: single-key OpenAI-only input was a live bug). */
    openaiKey?: string;
    /** BYOK: the user's whole key bag — openai/google/anthropic/openrouter/fal/ollama. */
    llmKeys?: LLMKeyBag;
    /** Server only: the incoming request, so the agent's AI call writes its Settings → Usage row. */
    request?: import('next/server').NextRequest;
}

/** A single piece of evidence backing an issue */
export interface Evidence {
    shotId: string;                  // which shot this evidence comes from
    shotNumber: number;              // human-readable shot number
    field: string;                   // e.g. "subjectDescription", "setting"
    observedValue: string;           // what the agent found
    expectedValue?: string;          // what the bible says it should be
}

/** A proposed fix operation */
export interface Operation {
    type: 'patch_prompt' | 'regenerate_image' | 'update_bible' | 'add_shot';
    targetId: string;                // shot/character/location ID
    description: string;             // human-readable: "Add 'red jacket' to Shot 5 prompt"
    payload: Record<string, unknown>; // type-specific data
    reversible: boolean;
}

/** Issue severity levels */
export type IssueSeverity = 'critical' | 'warning' | 'info';

/** Issue categories — maps to production departments and story mode gap types */
export type IssueCategory =
    // Shared / continuity
    | 'character' | 'wardrobe' | 'location' | 'timeline' | 'coverage' | 'pacing'
    // Dramatic narrative (scene mode)
    | 'conflict' | 'tone' | 'ending' | 'purpose'
    // Visual essay / montage mode
    | 'visual-concept'  // central image/motif
    | 'emotional-arc'   // open→complicate→resonate journey
    | 'voiceover'       // VO/audio concept
    | 'thematic-tension'; // the core question or tension the film explores

/** A single continuity issue found by the agent */
export interface Issue {
    id: string;                      // unique issue ID
    severity: IssueSeverity;
    category: IssueCategory;
    description: string;             // 1-line human-readable
    evidence: Evidence[];            // what the agent observed
    targetIds: string[];             // affected shot/asset IDs
    suggestedOps: Operation[];       // proposed fixes
    confidence: number;              // 0–1: how sure the agent is
}

/** The structured report returned by any agent */
export interface AgentReport {
    agentName: string;               // which agent produced this
    agentVersion: string;
    issues: Issue[];
    summary: string;                 // 1-line summary: "Found 3 critical, 5 warning issues"
    runDurationMs: number;           // how long the check took
    tokenCost: number;               // estimated tokens used
}


// ══════════════════════════════════════════════════════════════
//  AGENT DEFINITION — the interface contract
// ══════════════════════════════════════════════════════════════

/** Cost and resource budget for a single agent run */
export interface AgentBudget {
    maxTokens: number;               // hard cap on LLM output tokens
    maxCostUSD: number;              // e.g. 0.10 per run
    maxDurationMs: number;           // timeout
}

/** Stop conditions to prevent noise */
export interface AgentStopConditions {
    maxIssues: number;               // stop after N issues found
    confidenceThreshold: number;     // 0–1, ignore below this
}

/** The full agent definition — every agent conforms to this */
export interface AgentDefinition {
    name: string;                    // "continuity", "coverage", "prompt-compiler"
    version: string;                 // semver
    description: string;             // human-readable purpose

    budget: AgentBudget;
    stopConditions: AgentStopConditions;

    /** The core function — this is what you swap */
    run: (input: AgentInput) => Promise<AgentReport>;
}


// ══════════════════════════════════════════════════════════════
//  CINEMATOGRAPHER — composition & camera decisions
// ══════════════════════════════════════════════════════════════

/** Emotional state classification for a moment */
export type EmotionalState =
    | 'stability'
    | 'tension'
    | 'isolation'
    | 'intimacy'
    | 'dominance'
    | 'vulnerability'
    | 'anticipation'
    | 'chaos'
    | 'reflection';

/** Per-shot composition and camera decisions from the Cinematographer */
export interface ShotCinematography {
    shotIndex: number;

    // Step 1–3: Analysis
    emotionalState: EmotionalState;
    powerDynamic: string;            // "Liz dominant", "equal", "protagonist vulnerable"
    spatialRelationship: string;     // "characters close", "vast empty room", "separated by barrier"

    // Step 4: Composition strategy
    compositionTools: string[];      // ["imbalance", "negative space", "foreground obstruction"]

    // Step 5: Camera decisions (maps to ShotGrammarLock)
    framing: string;                 // wide | medium | close-up | extreme-cu
    angle: string;                   // eye-level | low-angle | high-angle | overhead | dutch
    movement: string;                // static | slow-push | dolly-in | pan-left | tracking | handheld
    subjectScale: string;            // full-body | waist-up | shoulders-up | face | detail
    composition: string;             // rule-of-thirds | off-center-left | off-center-right | centered | symmetrical

    // Directorial intent
    directorialIntent: string;       // Human-readable explanation of WHY these choices were made

    // Zone routing — which spatial zone this shot is placed in
    zoneId?: string;                 // matches LocationAngle.id — set by hybrid keyword+LLM routing
    locationName?: string;           // human-readable bible location name (e.g. "Doral Park") — for display + ref matching
}

/** The complete output of the Cinematographer Agent */
export interface CinematographyPlan {
    shots: ShotCinematography[];
    overallNotes: string;            // Notes about the visual arc across the whole story
    runDurationMs: number;
    tokenCost: number;
}


// ══════════════════════════════════════════════════════════════
//  PROMPT COMPILER — enums & interfaces
// ══════════════════════════════════════════════════════════════

// ── Camera enums ──

export type ShotSize =
    | 'extreme-wide' | 'wide' | 'medium-wide' | 'medium'
    | 'medium-close' | 'close-up' | 'extreme-close';

export type CameraAngle =
    | 'eye-level' | 'high-angle' | 'low-angle'
    | 'overhead' | 'birds-eye' | 'worms-eye' | 'dutch';

export type CameraMovement =
    | 'static' | 'handheld' | 'drift'
    | 'push-in' | 'pull-back' | 'pan-feel'
    | 'tracking' | 'crane-up';

export type SubjectScale =
    | 'full-body' | 'three-quarter' | 'waist-up'
    | 'chest-up' | 'head-and-shoulders' | 'detail';

export type CompositionRule =
    | 'centered' | 'rule-of-thirds'
    | 'off-center-left' | 'off-center-right'
    | 'symmetrical' | 'asymmetrical' | 'golden-spiral';

export type CompositionTool =
    | 'imbalance' | 'negative-space' | 'symmetry'
    | 'leading-lines' | 'frame-within-frame'
    | 'foreground-obstruction' | 'crowding' | 'layering'
    | 'balance' | 'depth-layers';

// ── Style enums ──

export type ProviderDialect = 'openai' | 'siliconflow' | 'google' | 'nano-banana' | 'replicate' | 'kling' | 'comfyui' | 'ltx-video';

export type StyleMedium = 'film-still' | 'photograph' | 'digital-cinema-frame' | 'editorial-photo';

export type RealismLevel = 'grounded' | 'cinematic-real' | 'stylized';

export type MotionLevel = 'still' | 'subtle' | 'active' | 'chaotic';

export type InteractionType = 'solo' | 'pair' | 'group' | 'subject-object';

export type CameraSource = 'grammarLock' | 'cinematographer' | 'pattern' | 'default';

// ── Reference types for pre-resolved bible data ──

export interface CharacterRef {
    name: string;
    appearanceSummary: string;   // "Maria, 34, dark curly hair, blue scrubs, silver ring"
    hasImage: boolean;
}

export interface LocationRef {
    name: string;
    environmentSummary: string;  // "small kitchen, yellow tile backsplash, copper kettle"
    hasImage: boolean;
}

export interface PropRef {
    id: string;
    name: string;
    visualSummary: string;       // from visualDetails or description
    state?: string;              // from currentState: "broken", "open", etc.
}

// ── Spatial Placement — tracks where characters are in frame and location ──

/** Normalized 2D position within the frame (0–1 range) */
export interface FramePosition {
    /** Horizontal position: 0 = left edge, 0.5 = center, 1 = right edge */
    x: number;
    /** Vertical position: 0 = top edge, 0.5 = center, 1 = bottom edge */
    y: number;
}

/** How a character appears in a specific shot — spatial + facing + scale */
export interface CharacterPlacement {
    /** Matches CharacterBible.id */
    characterId: string;
    /** Character name (denormalized for readability) */
    characterName: string;
    /** Which zone of the location they're physically in (matches LocationZone.id) */
    zoneId?: string;
    /** Where in the frame the character's center point falls */
    framePosition: FramePosition;
    /** Approximate bounding box as fraction of frame (for mask generation) */
    frameBounds: {
        x: number;      // left edge (0–1)
        y: number;      // top edge (0–1)
        width: number;  // fraction of frame width (0–1)
        height: number; // fraction of frame height (0–1)
    };
    /** How much of the character is visible */
    scale: 'full-body' | 'three-quarter' | 'waist-up' | 'shoulders-up' | 'face' | 'detail';
    /** Which direction the character faces */
    facing: 'camera' | 'left' | 'right' | 'away' | 'three-quarter-left' | 'three-quarter-right';
    /** Placement source — how this was determined */
    source: 'cinematographer' | 'carried-forward' | 'action-inferred' | 'manual';
}

// ── Compile Context: the normalized input the compiler expects ──

export interface CompileContext {
    subject: {
        description: string;
        characters: CharacterRef[];
    };

    action: {
        primary: string;
        motionLevel?: MotionLevel;
        interactionType?: InteractionType;
    };

    scene: {
        locationSummary: string;
        location?: LocationRef;
        timeOfDay: string;
        lighting?: string;
        atmosphere?: string[];
        keyProps?: string[];
    };

    camera: {
        shotSize: ShotSize;
        /** C15/C18: the size's own prompt words (proven sentence, blanks filled) — replaces the per-engine size phrase, goes first. */
        sizeWords?: string;
        /** C18 (Macro): the prompt is the object only — no people, no action, no room. */
        sizeObjectOnly?: boolean;
        angle: CameraAngle;
        movement: CameraMovement;
        subjectScale?: SubjectScale;
        composition: CompositionRule;
        source: CameraSource;
        /** Per-shot focal length (from ShotRow) */
        focalLength?: import('@/lib/camera-vocabulary').FocalLengthId;
        /** Per-shot aperture (from ShotRow) */
        aperture?: import('@/lib/camera-vocabulary').ApertureId;
    };

    emotion: {
        state: EmotionalState;
        mood?: string;
        compositionTools: CompositionTool[];
        directorialIntent?: string;   // debug only — never in prompt
    };

    /** Visual Intent — Director layer guidance (from visualLayerBuilder) */
    visualIntent?: {
        focus: string;       // what the camera should emphasize
        tone: string;        // emotional atmosphere
        energy: 'quiet' | 'building' | 'peak' | 'release';
    };

    style: {
        visualTone?: string;
        medium?: StyleMedium;
        realismLevel?: RealismLevel;
        textureHints?: string[];
        /** Mood Board Visual DNA — extracted style description from user's reference images */
        visualDnaStyle?: string;
        /** Camera body — project-level DNA from Bible (e.g. 'arri-alexa-65') */
        cameraBody?: import('@/lib/camera-vocabulary').CameraBodyId;
        /** Lens type — project-level DNA from Bible (e.g. 'anamorphic') */
        lensType?: import('@/lib/camera-vocabulary').LensTypeId;
    };

    continuity: {
        characterAnchors: string[];
        locationAnchors: string[];
    };

    provider: {
        id: ProviderDialect;
        model?: string;
        hasReferenceImages: boolean;
        referenceCount: number;
    };

    constraints: {
        aspectMode?: 'vertical' | 'landscape' | 'square';
        promptLength?: 'short' | 'medium' | 'long';
        mustInclude?: string[];
        mustAvoid?: string[];
    };

    meta: {
        shotIndex: number;
        beatType: string;
        legacyPrompt?: string;
    };
}

// ── Compiled Prompt: the output object (not just a string) ──

export interface CompiledPrompt {
    prompt: string;
    provider: ProviderDialect;
    model?: string;
    sections: {
        camera: string[];
        composition: string[];
        subject: string[];
        action: string[];
        environment: string[];
        emotion: string[];
        technical: string[];
    };
    appliedRules: string[];
    droppedRules: string[];
    warnings: string[];
    /** For ltx-video dialect: the camera control LoRA filename to inject into ComfyUI workflow */
    cameraLoRA?: string;
}
