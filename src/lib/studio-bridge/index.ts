/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Barrel Export
   
   Clean imports for consumers:
     import { PROVIDERS, route, computeCoverage } from '@/lib/studio-bridge';
   ═══════════════════════════════════════════════════════════════ */

// ── Types ──
export type {
    Capability,
    ImageCapability,
    VideoCapability,
    AudioCapability,
    CapabilityCategory,
    ProviderManifest,
    AuthSpec,
    ModelSpec,
    CostEstimate,
    ErrorCategory,
    MappedError,
    GenerationRequest,
    ImageGenerationRequest,
    VideoGenerationRequest,
    AudioGenerationRequest,
    LLMGenerationRequest,
    GenerationResult,
    PendingJob,
    AsyncLifecycle,
    ValidationResult,
    CapabilityCoverage,
    Resolution,
    VideoControlsDescriptor,
    VideoControlsTier,
    VideoControlConstraint,
    DurationOption,
    VideoAudioMode,
} from './types';

export { CAPABILITY_CATEGORY } from './types';

// ── Registry ──
export {
    PROVIDERS,
    PROVIDER_ALIASES,
    getProviderById,
    getProvidersForCapability,
    getAllCapabilities,
    computeCoverage,
} from './registry';

// ── Routing ──
export {
    route,
    StudioBridgeError,
    MissingKeyError,
    AllProvidersFailedError,
    JobStillRunningError,
    submitAsyncJob,
    pollAsyncJob,
    resolveManifestForCapability,
    startJob,
    jobStatus,
} from './routing';
export type { RouteOptions, AsyncJobSubmission, AsyncJobPollResult, StartJobResult, JobStatusResult } from './routing';

// ── Provider-reported terminal failure (server-side; see provider-job-failed.ts) ──
export { ProviderJobFailedError, PaidJobUnusableError } from './provider-job-failed';

// ── Validation ──
export { validateKey, validateAllKeys } from './validation';

// ── Friendly Errors ──
export { toFriendlyError } from './friendly-error';
export type { FriendlyError, FriendlyErrorCode } from './friendly-error';

// ── fal content-check refusal (card AD-13) — the ONE shared helper ──
// All fal manifests route a 422 content_policy_violation through this, so a
// refused shot reads as a plain sentence (+ kind:'content-blocked'), never raw JSON.
export {
    parseFalContentBlock,
    contentBlockMessage,
    falContentBlockMapping,
    extractHttpFromMessage,
} from './fal-content-block';
export type { FalContentBlock } from './fal-content-block';

// ── Cost ──
export { estimateCost, formatCost, formatCostEstimate } from './cost';

// ── Client job runner (submit+poll for async manifests, plain call otherwise) ──
export { runBridgeJob, pollBridgeJobOnce, BridgeJobFailedError } from './run-bridge-job';
export type { RunBridgeJobOptions, RunBridgeJobPending } from './run-bridge-job';

// ── Audio Transcode (server-side PCM WAV → provider format) ──
export { isPcmWav, transcodeWavToAccepted } from './audio-transcode';

// ── TOOLS-G1: every tool's engine list comes from the grid, never a hand-kept list ──
export { toolEngines, jobHasGridCell, engineMenu, engineMenuEntry } from './tool-engines';
export type { ToolEngine, EngineMenuEntry } from './tool-engines';

// ── World Labs Marble (3d-world) — manifest + wire helpers (t_90080b0e) ──
// The route (/api/worldlabs-generate) is the long-run server leg (submit → poll →
// resume); it imports these SAME helpers so the body/parse rules live in one place.
export { worldLabsManifest } from './manifests/world-labs';
export {
    WORLDLABS_BASE,
    WORLDLABS_MODEL,
    WORLDLABS_USD_PER_WORLD,
    buildWorldLabsPrompt,
    worldLabsContent,
    worldLabsExtension,
    parseWorldLabsWorld,
    pickWorldLabsSpzUrl,
    worldLabsPageUrl,
    checkWorldLabsKey,
    mapWorldLabsError,
} from './manifests/world-labs';
export type { WorldLabsImage, WorldLabsWorld, WorldLabsKeyCheck, WorldLabsImageContent } from './manifests/world-labs';

// ── GRID-OUT: every engine's maker-documented output/deliverable options ──
// THE one reader (UI + AD); never hand-list a format/quality/tier elsewhere.
export { outputOptions, outputOptionsFor, cellsWithOutputOptions, outputOptionsWords } from './output-options';
export type { OutputOptions } from './types';
