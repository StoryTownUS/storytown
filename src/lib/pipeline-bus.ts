/* ═══════════════════════════════════════════════════════════════
   Story Town — Pipeline Event Bus

   Thin event emitter for agent lifecycle telemetry.
   Agents call emit() at entry/exit. The debugger UI
   connects via SSE to stream these events in real time.

   Zero dependencies. In-memory ring buffer.
   ═══════════════════════════════════════════════════════════════ */

// ── Event Types ──

export type PipelineEventType =
    | 'node:start'      // agent/module began processing
    | 'node:output'     // agent produced output (mid-step)
    | 'node:done'       // agent finished successfully
    | 'node:error'      // agent errored
    | 'wire:data';      // data flowing between two nodes

export interface PipelineEvent {
    id: string;
    timestamp: number;
    type: PipelineEventType;

    /** Which node (agent/module) emitted this */
    nodeId: string;

    /** Human-readable node name */
    nodeName: string;

    /** Optional: which shot index is being processed */
    shotIndex?: number;

    /** Snapshot of the INPUT received by this node */
    input?: Record<string, unknown>;

    /** Snapshot of the OUTPUT produced by this node */
    output?: Record<string, unknown>;

    /** Fields/tokens ADDED at this step (compared to input) */
    added?: string[];

    /** Fields/tokens DROPPED at this step */
    dropped?: string[];

    /** Duration in ms (set on node:done) */
    durationMs?: number;

    /** Estimated cost (set on node:done) */
    estimatedCost?: number;

    /** Error message (set on node:error) */
    error?: string;

    /** Wire: source → target node connection */
    wireFrom?: string;
    wireTo?: string;

    /** The prompt at this stage (for prompt diff tracking) */
    promptSnapshot?: string;
}

// ── Ring Buffer (globalThis to survive Next.js HMR) ──

const MAX_EVENTS = 500;

interface PipelineBusGlobal {
    __pipelineEvents: PipelineEvent[];
    __pipelineSubscribers: Set<(event: PipelineEvent) => void>;
}

// In Next.js dev mode, each API route may get a separate module instance.
// globalThis ensures the SSE endpoint and the emitting routes share state.
const g = globalThis as unknown as PipelineBusGlobal;
if (!g.__pipelineEvents) g.__pipelineEvents = [];
if (!g.__pipelineSubscribers) g.__pipelineSubscribers = new Set();

function getEvents(): PipelineEvent[] { return g.__pipelineEvents; }
function setEvents(e: PipelineEvent[]) { g.__pipelineEvents = e; }
function getSubscribers() { return g.__pipelineSubscribers; }


// ── ID generator ──

function makeId(): string {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// ── Public API ──

/**
 * Emit a pipeline event. Called by agents at start/done/error.
 * Broadcasts to all SSE subscribers in real time.
 */
export function emitPipelineEvent(
    partial: Omit<PipelineEvent, 'id' | 'timestamp'>
): void {
    const event: PipelineEvent = {
        ...partial,
        id: makeId(),
        timestamp: Date.now(),
    };

    const evts = getEvents();
    evts.push(event);
    if (evts.length > MAX_EVENTS) {
        setEvents(evts.slice(evts.length - MAX_EVENTS));
    }

    const subs = getSubscribers();
    console.log(`[Pipeline Bus] 📡 ${event.type} → ${event.nodeId} (${subs.size} subscribers, ${evts.length} total events)`);

    // Broadcast to all SSE connections
    for (const sub of subs) {
        try { sub(event); } catch { /* subscriber disconnected */ }
    }
}

/**
 * Convenience: emit a node:start event.
 */
export function pipelineStart(
    nodeId: string,
    nodeName: string,
    input?: Record<string, unknown>,
    shotIndex?: number,
    promptSnapshot?: string,
): void {
    emitPipelineEvent({
        type: 'node:start',
        nodeId,
        nodeName,
        input,
        shotIndex,
        promptSnapshot,
    });
}

/**
 * Convenience: emit a node:done event with diffs.
 */
export function pipelineDone(
    nodeId: string,
    nodeName: string,
    opts: {
        output?: Record<string, unknown>;
        added?: string[];
        dropped?: string[];
        durationMs?: number;
        estimatedCost?: number;
        shotIndex?: number;
        promptSnapshot?: string;
    } = {},
): void {
    emitPipelineEvent({
        type: 'node:done',
        nodeId,
        nodeName,
        ...opts,
    });
}

/**
 * Convenience: emit a node:error event.
 */
export function pipelineError(
    nodeId: string,
    nodeName: string,
    error: string,
    shotIndex?: number,
): void {
    emitPipelineEvent({
        type: 'node:error',
        nodeId,
        nodeName,
        error,
        shotIndex,
    });
}

/**
 * Convenience: emit a wire:data event showing data flowing between nodes.
 */
export function pipelineWire(
    fromNodeId: string,
    toNodeId: string,
    data: Record<string, unknown>,
    promptSnapshot?: string,
): void {
    emitPipelineEvent({
        type: 'wire:data',
        nodeId: `${fromNodeId}→${toNodeId}`,
        nodeName: `Wire: ${fromNodeId} → ${toNodeId}`,
        wireFrom: fromNodeId,
        wireTo: toNodeId,
        output: data,
        promptSnapshot,
    });
}

/** Get all events (for initial load when debugger connects) */
export function getPipelineEvents(): PipelineEvent[] {
    return [...getEvents()];
}

/** Clear all events */
export function clearPipelineEvents(): void {
    setEvents([]);
}

type Subscriber = (event: PipelineEvent) => void;

/** Subscribe to live events (used by SSE endpoint) */
export function subscribePipeline(fn: Subscriber): () => void {
    const subs = getSubscribers();
    subs.add(fn);
    console.log(`[Pipeline Bus] 🔌 New SSE subscriber (now ${subs.size} total)`);
    return () => {
        subs.delete(fn);
        console.log(`[Pipeline Bus] 🔌 SSE subscriber disconnected (now ${subs.size} total)`);
    };
}

// ── Node Registry (static definitions) ──

export interface SubNode {
    name: string;
    description: string;
    file: string;
}

export interface NodeDefinition {
    id: string;
    name: string;
    description: string;
    category: 'agent' | 'engine' | 'provider' | 'store';
    inputs: string[];
    outputs: string[];
    /** Visual position on the canvas (col, row) */
    position: { x: number; y: number };
    /** Internal sub-functions inside this node */
    subNodes?: SubNode[];
    /** If true, this node generates or carries AI prompts / text signals */
    hasPrompt?: boolean;
    /** If true, this node is stubbed/removed in V0.2 — shown dimmed in debugger */
    frozen?: boolean;
}

/** All nodes in the Story Town pipeline */
export const NODE_REGISTRY: NodeDefinition[] = [
    // ── Entry Point ──
    {
        id: 'user-input',
        name: 'User Input',
        description: 'Where the user provides their content: a text prompt, an imported screenplay, wizard output, or uploaded photos',
        category: 'store',
        inputs: ['(User interaction — wizard, import, or prompt)'],
        outputs: ['ConsoleFormState (prompt + settings + sliders + photos)'],
        position: { x: 300, y: 0 },
    },

    // ── Phase 1: Story Intelligence ──
    {
        id: 'story-planner',
        name: 'Story Planner',
        description: 'THE SINGLE GATEWAY — receives ALL user input. Selects story template, calibrates tone/style/pacing, builds emotional arcs, calculates word budgets, sets risk mode. Assembles the final prompt for the LLM',
        category: 'engine',
        inputs: ['ConsoleFormState (prompt + settings + sliders + photos)'],
        outputs: ['NarrativeConfig (template, tone, style, pacing, budgets, arc, risk)', 'System Prompt (text)', 'User Prompt (text)'],
        position: { x: 300, y: 120 },
        hasPrompt: true,
        subNodes: [
            { name: 'selectTemplate', description: 'Auto-picks story structure: mini-story, myth-vs-fact, urgency-bulletin, FAQ-burst, checklist, problem-fix-action', file: 'engine/story-planner.ts' },
            { name: 'buildToneDirectives', description: 'Converts slider → tone directives: warm↔authoritative, calm↔urgent, serious↔playful', file: 'engine/story-planner.ts' },
            { name: 'buildStyleDirectives', description: 'Converts slider → style: matter-of-fact ↔ cinematic language, detail level', file: 'engine/story-planner.ts' },
            { name: 'buildEmotionalArcDirectives', description: 'Builds emotional arc: hope, pride, urgency, curiosity, empathy + genre arcs (drama, action, comedy, horror, documentary, sci-fi, romance)', file: 'engine/story-planner.ts' },
            { name: 'buildPacingDirectives', description: 'Slow/fast/mixed pacing with shot count + rhythm calculation', file: 'engine/story-planner.ts' },
            { name: 'buildRiskDirectives', description: 'Creative risk: safe (play it straight) vs bold (stop the scroll)', file: 'engine/story-planner.ts' },
            { name: 'autoSelectTemplate', description: 'Maps messageType + storyVision keywords → best template', file: 'engine/story-planner.ts' },
            { name: 'interpolateBudget', description: 'Linearly interpolates per-beat word budgets for any duration', file: 'engine/story-planner.ts' },
            { name: '📷 buildPhotoBeats', description: 'PHOTO ONLY — Analyzes uploaded photos, scores visual weight + narrative importance', file: 'engine/story-planner.ts' },
            { name: '📷 composeNarrative', description: 'PHOTO ONLY — Assigns narrative roles (hook, setup, build, payoff) to photo beats', file: 'engine/beat-composer.ts' },
            { name: '✍️ buildPrompt', description: 'Assembles NarrativeConfig into the final System Prompt + User Prompt text strings that go to the LLM', file: 'engine/prompt-builder.ts' },
        ],
    },
    {
        id: 'enrich-story',
        name: 'Story Enricher',
        description: 'AI agent — receives NarrativeConfig, calls LLM, returns StoryScene[] (Scene Graph) with characters, beats, dialogue, props, continuity',
        category: 'agent',
        inputs: ['NarrativeConfig (includes prompt + all creative directives)'],
        outputs: ['StoryScene[] (Scene Graph)', 'BeatSheet[]', 'Screenplay text'],
        position: { x: 300, y: 240 },
        hasPrompt: true,
        subNodes: [
            { name: 'enrichStory', description: 'Main AI call — sends prompt + NarrativeConfig to LLM, receives StoryScene[] + beatSheet[]', file: 'lib/agents/enrich-story.ts' },
        ],
    },
    {
        id: 'beat-classifier',
        name: 'Beat Classifier',
        description: 'AI step — classifies each StoryScene beat into a formal beat type (arrival, decision, revelation, confrontation, escalation, …) via the classifyBeats service. Annotates beats before shot compilation',
        category: 'agent',
        inputs: ['StoryScene[] (normalized)'],
        outputs: ['BeatClassification[] (beatId → beatType)'],
        position: { x: 600, y: 240 },
        hasPrompt: true,
        subNodes: [
            { name: 'classifyBeats', description: 'Sends normalized scenes to the beat-classification service, returns a beatType per beat', file: 'services/classifyBeats.ts' },
        ],
    },

    // ── Layer 2: Shot Grammar (the live engine) ──
    {
        id: 'beat-extractor',
        name: 'Beat Extractor (Shot Grammar)',
        description: 'LAYER 2 ★ CORE IP — the live deterministic Shot Grammar Engine. Three-layer pipeline (Drama → Physical Cinema → Editorial): segments scenes into beats via change-signal boundary detection, applies parametric directing-style vectors, and constructs the shot list. This replaces the frozen shot-grammar-engine stub',
        category: 'engine',
        inputs: ['Screenplay text (Fountain) + directing style'],
        outputs: ['CompiledShot[] (shot clusters: framing, angle, movement, beatType, dramaticQuestion)', 'Shot[] (legacy, via compiledShotsToLegacy)'],
        position: { x: 350, y: 360 },
        subNodes: [
            { name: 'buildShotListFromScreenplay', description: 'Main entry — parses the whole screenplay → action units → beats → shot clusters', file: 'lib/beat-extractor.ts' },
            { name: 'parseActionUnits', description: 'Splits screenplay action into addressable units carrying source line IDs', file: 'lib/beat-extractor.ts' },
            { name: 'assembleBeats', description: 'Groups action units into Narrative Beats via change-signal boundary detection', file: 'lib/beat-extractor.ts' },
            { name: 'extractShotClusters', description: 'Builds shot clusters per beat with the framing lattice + transition scoring', file: 'lib/beat-extractor.ts' },
            { name: 'resolveStyleVector / resolveDirectorStyle', description: 'Maps a director style to a 4-axis parametric vector (changeSensitivity, cutAggression, subjectDistance, reactionBias)', file: 'lib/beat-extractor.ts' },
            { name: 'compiledShotsToLegacy', description: 'Maps CompiledShot[] → legacy Shot[] for the project store', file: 'lib/beat-extractor.ts' },
        ],
    },

    // ── Phase 2: World Building ──
    {
        id: 'extract-bibles',
        name: 'Bible Collector',
        description: 'Deterministic — collects characters, locations, objects from StoryScene[] data (no LLM call)',
        category: 'engine',
        inputs: ['StoryScene[]'],
        outputs: ['ProductionBibles (characters, locations, objects, worldContext)'],
        position: { x: 100, y: 400 },
        subNodes: [
            { name: 'collectBiblesFromScenes', description: 'Deterministic — parses scene beats for character appearances, collects locations/props/wardrobe, infers world context', file: 'engine/bible-collector.ts' },
        ],
    },
    {
        id: 'bible-auto-roll',
        name: 'Bible Auto-Roll',
        description: 'Generates reference images for each character/location/object from bibles',
        category: 'agent',
        inputs: ['CharacterBible[]', 'LocationBible[]', 'WorldContext', 'VisualStyle'],
        outputs: ['Character portraits', 'Location angles', 'Object images'],
        position: { x: 400, y: 400 },
        hasPrompt: true,
    },
    {
        id: 'gen-location-angles',
        name: 'Location Angle Generator',
        description: 'Generates multiple camera perspective variants of a location hero image using fal.ai perspective transform or fallback providers.',
        category: 'provider',
        inputs: ['Hero Image + LocationBible'],
        outputs: ['LocationAngle[] (angles array for bible)'],
        position: { x: 500, y: 960 },
    },

    // ── Phase 3: Storyboard — the critical path ──
    {
        id: 'shot-grammar-engine',
        name: 'Shot Grammar Engine (legacy)',
        description: '❄️ FROZEN v0.2 — Legacy stub returns empty. The live Shot Grammar Engine moved to beat-extractor.ts — see the Beat Extractor node (Layer 2)',
        category: 'engine',
        inputs: ['StoryScene[]'],
        outputs: ['ShotSkeleton[]', 'Scene type classification', 'Duration estimates'],
        position: { x: 100, y: 600 },
        frozen: true,
    },
    {
        id: 'slvd',
        name: 'Visual Decomposer',
        description: '❄️ FROZEN v0.2 — Stub returns empty. Was: SLVD sentence-level visual decomposition',
        category: 'agent',
        inputs: ['StoryScene[]'],
        outputs: ['Shot[]'],
        position: { x: -100, y: 600 },
        frozen: true,
    },
    {
        id: 'cinematographer-agent',
        name: 'Cinematographer',
        description: '❄️ FROZEN v0.2 — Was: AI agent for camera/composition per shot',
        category: 'agent',
        inputs: ['ShotSkeleton[]', 'ProductionBibles'],
        outputs: ['CinematographyPlan'],
        position: { x: 300, y: 600 },
        frozen: true,
    },
    {
        id: 'visual-layer-builder',
        name: 'Visual Layer Builder',
        description: '❄️ FROZEN v0.2 — Inline stub. Was: cinematic state machine',
        category: 'engine',
        inputs: ['Shot[]', 'CinematographyPlan'],
        outputs: ['VisualIntent'],
        position: { x: 500, y: 600 },
        frozen: true,
    },
    {
        id: 'camera-trajectory-planner',
        name: 'Camera Trajectory',
        description: '❄️ FROZEN v0.2 — Deleted. Was: camera motion paths and Catmull-Rom waypoints. Spatial continuity is now handled by the Zone Graph Engine (Layer 3)',
        category: 'engine',
        inputs: ['Shot', 'CinematographyPlan'],
        outputs: ['CameraPath'],
        position: { x: 500, y: 720 },
        frozen: true,
    },
    {
        id: 'prompt-compiler',
        name: 'Prompt Compiler',
        description: 'THE CRITICAL NODE — Assembles all inputs into the final image generation prompt. Resolves characters from bibles, camera from cinematographer, adds style/continuity anchors',
        category: 'engine',
        inputs: ['CompileContext (subject, action, scene, camera, emotion, style, continuity, provider, constraints)'],
        outputs: ['CompiledPrompt (final prompt string, sections breakdown, applied/dropped rules, warnings)'],
        position: { x: 350, y: 840 },
        hasPrompt: true,
        subNodes: [
            { name: 'buildCompileContext', description: 'Assembles shot + bibles + cinematography + style into one compile context', file: 'engine/prompt-compiler.ts' },
            { name: 'compilePrompt', description: 'Main compilation — takes context, builds sections, produces final prompt string', file: 'engine/prompt-compiler.ts' },
            { name: 'buildCharacterAnchor', description: 'Character bible → prompt anchor text with appearance details', file: 'engine/prompt-compiler.ts' },
            { name: 'resolveLocationAngle', description: 'Location + camera → angle-specific environment description', file: 'engine/prompt-compiler.ts' },
            { name: 'resolveCharacterRefs', description: 'Matches shot characters against bibles, finds best match', file: 'engine/prompt-compiler.ts' },
            { name: 'resolveLocationRefs', description: 'Matches shot locations against bibles, selects angle', file: 'engine/prompt-compiler.ts' },
            { name: 'resolveMedium', description: 'Determines medium: film-still, photograph, digital-cinema, editorial', file: 'engine/prompt-compiler.ts' },
            { name: 'detectMotionLevel', description: 'Analyzes action text for motion: still / subtle / active / chaotic', file: 'engine/prompt-compiler.ts' },
        ],
    },
    {
        id: 'prompt-router',
        name: 'Prompt Router',
        description: 'Decides image generation workflow: text-only, multi-image fusion, or img2img based on refs and provider capabilities',
        category: 'engine',
        inputs: ['CompiledPrompt', 'Reference images', 'Provider ID'],
        outputs: ['RoutedRequest (workflow, refs, hints)'],
        position: { x: 350, y: 900 },
        hasPrompt: true,
        subNodes: [
            { name: 'classifyShot', description: 'Checks what reference images are available for this shot', file: 'engine/prompt-router.ts' },
            { name: 'selectWorkflow', description: 'Picks optimal workflow: generate, fusion, or img2img based on provider caps', file: 'engine/prompt-router.ts' },
            { name: 'routePrompt', description: 'Main entry — orchestrates classification, selection, and ref prioritization', file: 'engine/prompt-router.ts' },
            { name: 'buildFusionInstruction', description: 'Generates specific instructions for multi-image fusion workflows', file: 'engine/prompt-router.ts' },
        ],
    },
    {
        id: 'gen-text-to-image',
        name: '✏️ Text → Image',
        description: 'Pure text-to-image generation — sends only the compiled prompt to the provider. Used when no reference images are available',
        category: 'provider',
        inputs: ['CompiledPrompt', 'Provider config', 'Visual style'],
        outputs: ['Generated image (data URL)', 'Provider metadata'],
        position: { x: 200, y: 1020 },
        hasPrompt: true,
    },
    {
        id: 'gen-fusion',
        name: '🔀 Fusion',
        description: 'Multi-image fusion — sends prompt + character/location reference images to the provider. Used for character consistency when bible refs exist',
        category: 'provider',
        inputs: ['CompiledPrompt', 'Reference images[]', 'Fusion instruction'],
        outputs: ['Generated image (data URL)', 'Provider metadata'],
        position: { x: 350, y: 1020 },
        hasPrompt: true,
    },
    {
        id: 'gen-img2img',
        name: '🖼️ Img→Img',
        description: 'Image-to-image transformation — takes an existing frame and modifies it based on the prompt. Used for style transfer, corrections, variations',
        category: 'provider',
        inputs: ['Source image', 'CompiledPrompt', 'Strength param'],
        outputs: ['Modified image (data URL)', 'Provider metadata'],
        position: { x: 500, y: 1020 },
        hasPrompt: true,
    },
    {
        id: 'gen-composite',
        name: '🎭 Composite',
        description: 'Multi-image composite generation — sends prompt + face/location masks to preserve exact identity',
        category: 'provider',
        inputs: ['Source image', 'Location image', 'CompiledPrompt', 'Face masks'],
        outputs: ['Composited image (data URL)', 'Provider metadata'],
        position: { x: 650, y: 1020 },
        hasPrompt: true,
    },

    // ── Phase 4: Quality ──
    {
        id: 'continuity-agent',
        name: 'Continuity Agent',
        description: '❄️ FROZEN v0.2 — Was: AI continuity checker against bibles',
        category: 'agent',
        inputs: ['Shot images', 'ProductionBibles'],
        outputs: ['AgentReport'],
        position: { x: 700, y: 600 },
        frozen: true,
    },
    {
        id: 'continuity-resolver',
        name: 'Continuity Resolver',
        description: '❄️ FROZEN v0.2 — Was: auto-fix continuity issues',
        category: 'agent',
        inputs: ['AgentReport', 'Shot[]'],
        outputs: ['Patched prompts'],
        position: { x: 700, y: 720 },
        frozen: true,
    },
    {
        id: 'story-vision-agent',
        name: 'Story Vision Agent',
        description: 'AI agent — validates story coherence and visual narrative arc across all shots',
        category: 'agent',
        inputs: ['GeneratedConcept', 'Shot images'],
        outputs: ['Vision report', 'Scene analysis'],
        position: { x: 700, y: 400 },
        hasPrompt: true,
        subNodes: [
            { name: 'storyVisionAgent.execute', description: 'AI call — validates cinematic quality, pacing, and story coherence', file: 'lib/agents/story-vision-agent.ts' },
        ],
    },
    {
        id: 'storyboard-narrative',
        name: 'Storyboard Narrative',
        description: 'Manages narrative arc and pacing across the full storyboard, decomposes into sub-shot montages',
        category: 'agent',
        inputs: ['Shot[]', 'Camera decisions'],
        outputs: ['SubShot[] Montage', 'Pacing analysis'],
        position: { x: 700, y: 500 },
        subNodes: [
            { name: 'splitIntoSequence', description: 'Splits complex shots into sub-shot sequences for montage effects', file: 'app/api/split-sequence/route.ts' },
        ],
    },

    // ── Phase 3b: Deterministic Analysis Layer ──
    {
        id: 'quality-scorer',
        name: 'Quality Scorer §2',
        description: 'Deterministic — 4-dimension quality gate (structural, pacing, completeness, tension arc). Score 0–10, gates image generation',
        category: 'engine',
        inputs: ['StoryScene[]'],
        outputs: ['QualityScore (overall, structural, pacing, completeness, tensionArc, issues[])'],
        position: { x: -100, y: 720 },
        subNodes: [
            { name: 'checkStructural', description: 'Validates beats, characters, emotion, dialogue, dramatic purpose per scene', file: 'engine/quality-scorer.ts' },
            { name: 'checkPacing', description: 'Detects overlong scenes (>3× median) and 3+ repeated emotions', file: 'engine/quality-scorer.ts' },
            { name: 'checkCompleteness', description: 'Single-scene characters, missing locations', file: 'engine/quality-scorer.ts' },
            { name: 'checkTensionArc', description: 'Uses §1 tension curve to detect flat/monotonic/spike anomalies', file: 'engine/quality-scorer.ts' },
        ],
    },
    {
        id: 'continuity-rules',
        name: 'Continuity Rules §3',
        description: 'Deterministic — WorldState tracking: character teleports, unintroduced props (Chekhov), time jumps, INT/EXT logic. ⚠️ DORMANT v0.2 — checkContinuity() exists in engine/continuity-rules.ts (Layer 4) but has no live caller yet',
        category: 'engine',
        inputs: ['StoryScene[]'],
        outputs: ['ContinuityRuleReport (issues[], worldState snapshots)'],
        position: { x: -100, y: 840 },
        subNodes: [
            { name: 'trackCharacterLocations', description: 'Detects teleports — character in Scene A location then Scene B without transition', file: 'engine/continuity-rules.ts' },
            { name: 'trackProps', description: 'Chekhov\'s Gun — flag introduced props never referenced again', file: 'engine/continuity-rules.ts' },
            { name: 'trackTimeOfDay', description: 'Flags day→night jumps without transition', file: 'engine/continuity-rules.ts' },
            { name: 'trackIntExt', description: 'INT/EXT location consistency', file: 'engine/continuity-rules.ts' },
        ],
    },
    {
        id: 'turning-points',
        name: 'Turning Points §8',
        description: 'Detects 5 canonical TRIPOD turning points: Opportunity (12%), Change of Plans (25%), Point of No Return (50%), Major Setback (75%), Climax (90%)',
        category: 'engine',
        inputs: ['StoryScene[]'],
        outputs: ['TurningPointAnalysis (5 TPs with confidence, quality, positions)'],
        position: { x: -100, y: 960 },
        subNodes: [
            { name: 'findTurningPoint', description: 'Scores each TP by position distance + beat type + purpose keyword match', file: 'engine/turning-points.ts' },
            { name: 'generateSuggestions', description: 'Generates actionable suggestions for missing/weak turning points', file: 'engine/turning-points.ts' },
        ],
    },
    {
        id: 'audience-persona',
        name: 'Audience Persona',
        description: 'Scores audience alignment for 5 archetypes: Gen-Z Social, Corporate, Documentary, Cinephile, Family',
        category: 'engine',
        inputs: ['StoryScene[]', 'Shot[]'],
        outputs: ['AudienceAlignment (persona scores, best fit)'],
        position: { x: 100, y: 960 },
    },
    {
        id: 'critic-agent',
        name: 'Critic Agent §6',
        description: 'Central aggregator — 5-dimension hybrid scoring: Tension, Structure, Continuity, Transitions, Audience. Prioritizes top issues with actionable fixes',
        category: 'engine',
        inputs: ['TensionScore', 'QualityScore', 'ContinuityRuleReport', 'TurningPointAnalysis', 'AudienceAlignment'],
        outputs: ['CriticReport (overall 0–10, dimensions{}, topIssues[])'],
        position: { x: 100, y: 1080 },
        subNodes: [
            { name: 'scoreDimension', description: 'Calculates 0–10 score per dimension from engine signals', file: 'engine/critic-agent.ts' },
            { name: 'prioritizeIssues', description: 'Ranks all issues by severity × impact, returns top N', file: 'engine/critic-agent.ts' },
        ],
    },
    {
        id: 'engine-snapshot',
        name: 'Engine Snapshot',
        description: '⚠️ DORMANT v0.2 — Orchestrator (buildEngineSnapshot / build-snapshot.ts) is not currently wired into a live flow. Was: calls §3→§8→§1→§2→§6 in sequence, enriched with StoryEmb reference films',
        category: 'engine',
        inputs: ['StoryScene[]', 'Shot[]', 'ReferenceFilm[] (from StoryEmb Library)'],
        outputs: ['EngineSnapshot (all engine results + reference comparison + confidence + timestamp)'],
        position: { x: -100, y: 1080 },
        subNodes: [
            { name: 'buildEngineSnapshot', description: 'Pure function — runs all deterministic engines + reference comparison, returns unified snapshot (~5ms)', file: 'engine/build-snapshot.ts' },
        ],
    },
    {
        id: 'scene-library',
        name: 'Scene Library',
        description: 'IndexedDB — fingerprints scenes, embeds via StoryEmb sidecar, stores for future similarity search (KGFLM pattern)',
        category: 'store',
        inputs: ['StoryScene[]', 'BeatSheet[]'],
        outputs: ['LibraryScene[] (fingerprint, embedding, confidence)'],
        position: { x: -100, y: 1200 },
        subNodes: [
            { name: 'buildFingerprint', description: 'Scene → text fingerprint: dramaticPurpose | summary | Beat: type wants X, does Y, gets Z | Emotion', file: 'stores/scene-library.ts' },
            { name: 'embedScenesBatch', description: 'Sends fingerprints to StoryEmb sidecar (:8200) for narrative embedding', file: 'lib/storyemb-client.ts' },
            { name: 'saveScenesToLibrary', description: 'Upserts LibraryScene entries to IndexedDB', file: 'stores/scene-library.ts' },
            { name: 'findSimilarScenes', description: 'Cosine similarity × recency decay × verification boost', file: 'stores/scene-library.ts' },
        ],
    },

    // ── Phase 2b: Beat Processing ──
    {
        id: 'beat-validator',
        name: 'Beat Validator',
        description: '❄️ FROZEN v0.2 — Was: Mamet dramatic chain enforcement',
        category: 'engine',
        inputs: ['NormalizedBeatSheetEntry[]'],
        outputs: ['BeatValidationResult'],
        position: { x: 100, y: 300 },
        frozen: true,
    },
    {
        id: 'scene-intent-engine',
        name: 'Scene Intent Engine',
        description: '❄️ FROZEN v0.2 — Was: beat intent classification',
        category: 'engine',
        inputs: ['NarrativeBeat[]'],
        outputs: ['BeatIntent[]'],
        position: { x: 300, y: 480 },
        frozen: true,
    },

    // ── V0.2 Writer's Room ──
    {
        id: 'entity-extractor',
        name: 'Entity Extractor',
        description: 'Deterministic — parses Fountain ScreenplayLine[] into characters, locations, props, action verbs, scene graph with dramatic questions',
        category: 'engine',
        inputs: ['ScreenplayLine[] (from Fountain parser)'],
        outputs: ['ExtractedEntities (characters, locations, props, sceneGraph)'],
        position: { x: -100, y: 400 },
        subNodes: [
            { name: 'extractEntities', description: 'Main function — 6-pass extraction: scenes → characters → locations → actions → props → protagonist', file: 'lib/entity-extractor.ts' },
            { name: 'extractActionsFromLine', description: 'Parses action lines for character-verb-object triples with intent classification', file: 'lib/entity-extractor.ts' },
            { name: 'inferDramaticQuestion', description: 'Auto-infers dramatic question from first significant action in each scene', file: 'lib/entity-extractor.ts' },
        ],
    },
    {
        id: 'shot-suggestions',
        name: 'Shot Suggestions',
        description: 'Deterministic — generates establishing, action, and reaction shot suggestions from scene graph dramatic DNA. User accepts/dismisses each',
        category: 'engine',
        inputs: ['SceneNode[] (from entity extractor)'],
        outputs: ['ShotSuggestion[] (description, dramaticQuestion, shotType)'],
        position: { x: -100, y: 520 },
        subNodes: [
            { name: 'generateSuggestions', description: 'Creates establishing + action-verb + reaction shots per scene', file: 'components/ShotListPanel.tsx' },
        ],
    },
    {
        id: 'fountain-io',
        name: 'Fountain I/O',
        description: 'Import/export Fountain screenplay files using fountain-js parser. Converts between .fountain files and ScreenplayLine[]',
        category: 'engine',
        inputs: ['Fountain file (text)', 'ScreenplayLine[] (for export)'],
        outputs: ['ScreenplayLine[] (for import)', 'Fountain text (for export)'],
        position: { x: -300, y: 300 },
        subNodes: [
            { name: 'importFountain', description: 'Parses .fountain file → ScreenplayLine[] via fountain-js', file: 'hooks/use-fountain-io.ts' },
            { name: 'exportFountain', description: 'Converts ScreenplayLine[] → .fountain text for download', file: 'hooks/use-fountain-io.ts' },
        ],
    },

    // ── Phase 3c: Spatial ──
    {
        id: 'zone-graph-engine',
        name: 'Zone Graph Engine',
        description: 'Topological location maps for spatial prompt consistency — builds zone graphs from LocationBibles, matches shots to zones, provides neighbor context',
        category: 'engine',
        inputs: ['LocationBible'],
        outputs: ['LocationZoneGraph (zones[], edges[])', 'Neighbor context for prompt'],
        position: { x: 700, y: 840 },
        subNodes: [
            { name: 'buildZoneGraph', description: 'Auto-infers zones from angles + keyFeatures, builds edge topology', file: 'engine/zone-graph-engine.ts' },
            { name: 'matchShotToZone', description: 'Keyword overlap matching shot text → best zone', file: 'engine/zone-graph-engine.ts' },
            { name: 'getNeighborContext', description: 'Returns prompt-ready string of what\'s visible from active zone', file: 'engine/zone-graph-engine.ts' },
        ],
    },

    // ── Phase 5: Muybridge ──
    {
        id: 'muybridge-quality',
        name: 'Muybridge Quality Gate',
        description: 'Client-side HSV histogram coherence scoring between consecutive video clips. 🟢 ≥ 0.75 | 🟡 0.60–0.74 | 🔴 < 0.60',
        category: 'engine',
        inputs: ['Previous frame (data URL)', 'Current frame (data URL)', 'Shot pair'],
        outputs: ['ClipQualityReport (coherenceScore, framingVariety, flags[], pass)'],
        position: { x: 700, y: 1200 },
        subNodes: [
            { name: 'scoreCoherence', description: 'Compares HSV histograms (192 bins) between frames', file: 'engine/muybridge-quality.ts' },
            { name: 'buildHsvHistogram', description: 'Quantized H:12 S:4 V:4 histogram from ImageData', file: 'engine/muybridge-quality.ts' },
        ],
    },

    // ── External Services ──
    {
        id: 'storyemb-sidecar',
        name: 'StoryEmb Sidecar',
        description: 'Local Python FastAPI server (:8200) — narrative embedding via story-emb (e5-mistral). Hosts persistent library of 99 TRIPOD films for reference search',
        category: 'provider',
        inputs: ['Text (fingerprints, scene summaries, search queries)'],
        outputs: ['Embedding vectors (float[])', 'Library search results (ReferenceFilm[])'],
        position: { x: -300, y: 1200 },
        subNodes: [
            { name: 'embed_text', description: 'Single text → normalized embedding via e5-mistral last-token pooling', file: 'sidecar/storyemb/server.py' },
            { name: 'embed_batch', description: 'Multiple texts → embeddings (sequential to avoid OOM)', file: 'sidecar/storyemb/server.py' },
            { name: 'search', description: 'Cosine similarity top-K search over candidate vectors', file: 'sidecar/storyemb/server.py' },
            { name: 'library/search', description: 'Searches 99 TRIPOD films by narrative similarity, returns ReferenceFilm[] with TPs + genres', file: 'sidecar/storyemb/server.py' },
            { name: 'library/stats', description: 'Returns library count, embedding dim, last ingestion timestamp', file: 'sidecar/storyemb/server.py' },
        ],
    },
    {
        id: 'storyemb-library',
        name: 'StoryEmb Library',
        description: '99 TRIPOD reference films — searches by narrative similarity, returns genre alignment, turning point positions, and pacing comparison data',
        category: 'store',
        inputs: ['Story synopsis (from scene summaries)'],
        outputs: ['ReferenceFilm[] (title, year, genres, turning_points_normalized, similarity score)'],
        position: { x: -300, y: 1080 },
        subNodes: [
            { name: 'searchLibrary', description: 'Embeds story synopsis → cosine search across 99 TRIPOD films → top-5 matches', file: 'lib/storyemb-client.ts' },
            { name: 'referenceComparison', description: 'Compares user TP positions against reference film averages', file: 'engine/critic-agent.ts' },
            { name: 'narrativeSimilarity', description: 'Scores how similar user story is to known film structures', file: 'engine/quality-scorer.ts' },
        ],
    },

    // ── Media Generation Providers ──
    {
        id: 'gen-video',
        name: '🎥 Video Generator',
        description: 'Generates video clips from shot prompts using external providers (Runway, Kling, Minimax, Hailuo)',
        category: 'provider',
        inputs: ['Shot prompt', 'Source image (optional)', 'Duration'],
        outputs: ['Video clip (URL)', 'Provider metadata'],
        position: { x: 200, y: 1140 },
        hasPrompt: true,
    },
    {
        id: 'gen-voiceover',
        name: '🎙️ Voiceover Generator',
        description: 'Scene-level TTS voiceover — collects all shot VO text for a scene, generates one continuous narration track via ElevenLabs, OpenAI, MiniMax, or ComfyUI',
        category: 'provider',
        inputs: ['Narration text', 'Voice config'],
        outputs: ['Audio file (URL)', 'Duration'],
        position: { x: 350, y: 1140 },
        hasPrompt: true,
    },
    {
        id: 'gen-sfx',
        name: '🔊 SFX Generator',
        description: 'AI sound effects generation from scene descriptions',
        category: 'provider',
        inputs: ['Scene description', 'Duration'],
        outputs: ['Audio file (URL)'],
        position: { x: 500, y: 1140 },
        hasPrompt: true,
    },
    {
        id: 'gen-talking-head',
        name: '🗣️ Talking Head',
        description: 'Lip-sync video generation — animates a portrait with audio for dialogue-driven shots',
        category: 'provider',
        inputs: ['Portrait image', 'Audio file', 'Expression hints'],
        outputs: ['Lip-synced video (URL)'],
        position: { x: 650, y: 1140 },
        hasPrompt: true,
    },

    // ── Review & Critique ──
    {
        id: 'critique-sequence',
        name: 'LLM Critique',
        description: 'On-demand deep critique — sends EngineSnapshot + scenes to LLM for structured feedback when confidence < 60%',
        category: 'agent',
        inputs: ['EngineSnapshot', 'StoryScene[]'],
        outputs: ['CritiqueReport (structured LLM feedback)'],
        position: { x: 300, y: 1200 },
        hasPrompt: true,
    },
    {
        id: 'review-sequence',
        name: 'Sequence Reviewer',
        description: 'Reviews the full shot sequence for narrative coherence, pacing, and visual flow',
        category: 'agent',
        inputs: ['Shot[]', 'Shot images'],
        outputs: ['ReviewReport (issues[], suggestions[])'],
        position: { x: 500, y: 1200 },
        hasPrompt: true,
    },
];

/** Wire definitions — which nodes connect to which */
export interface WireDefinition {
    from: string;
    to: string;
    label: string;
}

export const WIRE_REGISTRY: WireDefinition[] = [
    // ══════════════════════════════════════════════════════════
    // V0.2 LIVE WIRES — these represent the actual data flow
    // ══════════════════════════════════════════════════════════

    // ── Phase 1: Single Gateway ──
    { from: 'user-input', to: 'story-planner', label: '★ All User Data' },
    { from: 'story-planner', to: 'enrich-story', label: '★ NarrativeConfig + Prompt' },
    { from: 'enrich-story', to: 'extract-bibles', label: 'StoryScene[] → Bible Collector' },

    // ── Layer 2: Shot Grammar (live) ──
    { from: 'enrich-story', to: 'beat-classifier', label: 'StoryScene[] → classify beats' },
    { from: 'beat-classifier', to: 'beat-extractor', label: 'Classified beats' },
    { from: 'enrich-story', to: 'beat-extractor', label: '★ Screenplay → Shot Grammar' },
    { from: 'beat-extractor', to: 'prompt-compiler', label: 'CompiledShot[] → per-shot compile' },

    // ── V0.2 Writer's Room ──
    { from: 'user-input', to: 'fountain-io', label: 'Fountain file import' },
    { from: 'fountain-io', to: 'entity-extractor', label: 'ScreenplayLine[] → extraction' },
    { from: 'entity-extractor', to: 'extract-bibles', label: 'Auto-populate bible store' },
    { from: 'entity-extractor', to: 'shot-suggestions', label: 'SceneGraph → dramatic suggestions' },

    // ── Phase 2: Bible Building ──
    { from: 'extract-bibles', to: 'bible-auto-roll', label: 'ProductionBibles' },
    { from: 'extract-bibles', to: 'prompt-compiler', label: 'Character + Location Refs' },
    { from: 'bible-auto-roll', to: 'gen-text-to-image', label: 'Reference Image Prompts' },
    { from: 'bible-auto-roll', to: 'gen-location-angles', label: 'Hero Image + Angle Templates' },
    { from: 'gen-location-angles', to: 'extract-bibles', label: 'Generated Angles → Bible' },

    // ── Phase 3: Prompt Pipeline (still live) ──
    { from: 'prompt-compiler', to: 'prompt-router', label: '★ Compiled Prompt' },
    { from: 'extract-bibles', to: 'prompt-router', label: 'Character + Location Refs' },

    // ── Prompt Router → Workflow Lanes ──
    { from: 'prompt-router', to: 'gen-text-to-image', label: '★ Text-Only Prompt' },
    { from: 'prompt-router', to: 'gen-fusion', label: '★ Prompt + Refs' },
    { from: 'prompt-router', to: 'gen-img2img', label: '★ Source + Prompt' },
    { from: 'prompt-router', to: 'gen-composite', label: '★ Prompt + Masks' },

    // ── Phase 3b: Analysis Layer (still live) ──
    { from: 'engine-snapshot', to: 'quality-scorer', label: 'StoryScene[]' },
    { from: 'engine-snapshot', to: 'continuity-rules', label: 'StoryScene[]' },
    { from: 'engine-snapshot', to: 'turning-points', label: 'StoryScene[]' },
    { from: 'engine-snapshot', to: 'audience-persona', label: 'StoryScene[] + Shot[]' },
    { from: 'quality-scorer', to: 'critic-agent', label: 'QualityScore' },
    { from: 'continuity-rules', to: 'critic-agent', label: 'ContinuityRuleReport' },
    { from: 'turning-points', to: 'critic-agent', label: 'TurningPointAnalysis' },
    { from: 'audience-persona', to: 'critic-agent', label: 'AudienceAlignment' },
    { from: 'engine-snapshot', to: 'scene-library', label: 'Fingerprints → StoryEmb' },

    // ── Spatial (still live) ──
    { from: 'extract-bibles', to: 'zone-graph-engine', label: 'LocationBible[]' },
    { from: 'zone-graph-engine', to: 'prompt-compiler', label: 'Neighbor context' },

    // ── Muybridge Quality ──
    { from: 'gen-video', to: 'muybridge-quality', label: 'Video frames' },

    // ── StoryEmb ──
    { from: 'scene-library', to: 'storyemb-sidecar', label: 'Fingerprint texts' },
    { from: 'storyemb-sidecar', to: 'scene-library', label: 'Embedding vectors' },
    { from: 'storyemb-library', to: 'storyemb-sidecar', label: 'Synopsis → embed → search' },
    { from: 'storyemb-library', to: 'engine-snapshot', label: 'ReferenceFilm[] (top-5 similar films)' },

    // ── Media Generation ──
    { from: 'prompt-router', to: 'gen-video', label: 'Shot prompt → Video' },
    { from: 'prompt-router', to: 'gen-voiceover', label: 'Narration text → TTS' },
    { from: 'prompt-router', to: 'gen-sfx', label: 'Scene desc → SFX' },
    { from: 'gen-voiceover', to: 'gen-talking-head', label: 'Audio + Portrait → Lip-sync' },

    // ══════════════════════════════════════════════════════════
    // FROZEN WIRES — kept for reference, connect frozen nodes
    // ══════════════════════════════════════════════════════════
    { from: 'enrich-story', to: 'shot-grammar-engine', label: '❄️ StoryScene[]' },
    { from: 'shot-grammar-engine', to: 'slvd', label: '❄️ Sentences' },
    { from: 'shot-grammar-engine', to: 'cinematographer-agent', label: '❄️ ShotSkeleton[]' },
    { from: 'cinematographer-agent', to: 'visual-layer-builder', label: '❄️ CinematographyPlan' },
    { from: 'cinematographer-agent', to: 'camera-trajectory-planner', label: '❄️ Camera Decisions' },
    { from: 'enrich-story', to: 'beat-validator', label: '❄️ BeatSheet' },
    { from: 'beat-validator', to: 'shot-grammar-engine', label: '❄️ Validated Beats' },
    { from: 'shot-grammar-engine', to: 'scene-intent-engine', label: '❄️ NarrativeBeat[]' },
    { from: 'scene-intent-engine', to: 'cinematographer-agent', label: '❄️ BeatIntent[]' },

    // ── Critique & Review ──
    { from: 'critic-agent', to: 'critique-sequence', label: 'Low confidence → LLM' },
    { from: 'gen-text-to-image', to: 'review-sequence', label: 'Shot images for review' },
    { from: 'gen-fusion', to: 'review-sequence', label: 'Shot images for review' },
];
