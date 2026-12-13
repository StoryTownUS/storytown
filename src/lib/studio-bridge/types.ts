/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Type Definitions
   The ProviderManifest interface and all supporting types.
   
   Internal codename: Studio Bridge
   Future spec name:  MGP — Media Generation Protocol
   See docs/STUDIO_BRIDGE_SCOPE.md for architecture context.
   ═══════════════════════════════════════════════════════════════ */

import type { KeyBag } from '@/lib/ai/key-bag';

// ─── Capability System ───

/** Image-specific capabilities */
export type ImageCapability =
    | 'text-to-image'
    | 'image-edit'
    | 'character-composite'
    | 'character-angle'
    | 'inpaint'
    | 'upscale'         // image up-res (Real-ESRGAN class) — provider picked by key
    | 'remove-background'  // subject cut-out / transparent-PNG (BiRefNet class) — provider picked by key
    | 'outpaint'        // canvas extend / Expand (FLUX.1 Fill class, mask-based) — provider picked by key
    | 'relight'         // change light direction/color, keep the scene (nano-banana class)
    | 'instruct-edit'   // text-instruction edit of an existing image (Kontext/Seedream class)
    | 'color-correction'; // TOOLS-C3: adjust temperature/brightness/contrast/saturation/gamma — PICTURES ONLY (fal post-processing/color-correction). Job 'grade'.

/** Video-specific capabilities */
export type VideoCapability =
    | 'text-to-video'
    | 'image-to-video'
    | 'video-to-video'
    | 'video-conditioning'   // WO-004: gray-box MP4 → styled video (3D blocking → Seedance)
    | 'extend-video'
    | 'motion-control'
    | 'keyframed-start-end'   // M3.3: first + last frame → transition video
    | 'keyframed-multi'      // M3.3: first + mid + last frames (ComfyUI only)
    | 'audio-to-video'       // Segments: audio clip → video synced to it (LTX a2v, fal a2v)
    | 'video-matte'          // TOOLS-C1: clip in → clip out, background removed (Bria Video BG / VEED)
    // TOOLS-C4 (2026-11-08): the fal catalog's own job name for a clip-in/clip-out upscaler
    // (SeedVR2, FlashVSR, Bria Video Upscaling) — distinct from the IMAGE-only 'upscale'
    // Capability above. Job 'upscale-video'. Set ONLY on the model (ModelSpec.capabilities),
    // never the manifest's top-level list, same as every other ability tag (TOOLS-G2a rule).
    | 'upscale-video'
    // TOOLS-C2 (2026-11-07): the 3 finishing jobs that had names only (capability-map.ts) now
    // have real fal doors — clip in → clip out, no new sender (falQueue.ts, same as video-matte).
    | 'refine'               // detail-adding/creative video enhance (Topaz Starlight generative upscale)
    | 'decompress'           // compression-artifact removal / restoration (LTX 2.3 Quality Decompression)
    | 'clean-plate'          // mask-based object/person removal from a clip (Bria Video Eraser)
    // TOOLS-C3 (2026-11-07): the Grade tool. 'hdr-look' is its own real engine (LTX-2.3 HDR);
    // the prompt-driven video-edit models (Runway Aleph 2.0, Luma Ray 3.2 Modify, Kling O3 Edit)
    // ALSO carry job 'grade' via this ability tag ON TOP OF their real 'video-to-video' capability
    // (ability-tag-only, never itself sent on the wire — same pattern as 'performance-transfer',
    // TOOLS-G2a). 'colorize' is a separate job (black-and-white footage only).
    | 'hdr-look'             // LTX-2.3 Quality HDR grade (fal-ai/ltx-2.3-quality/hdr)
    | 'color-grade'          // ability tag only — added to existing video-to-video edit models
    | 'colorize'             // black-and-white → color (LTX-2.3 Quality Colorization, Topaz Colorize Video)
    // UPRES LADDER (owner 2026-12-08): the maker's own "finish a draft" door (Seedance 2.5 draft/complete, FLUX 3
    // draft-enhance) — re-renders THE SAME take bigger from the draft's kept id/cache. Ability tag on the MODEL only
    // (manifest-level stays 'video-to-video'); job 'finish-draft'. Never an Upscale-card or Restyle engine.
    | 'finish-draft'
    // CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): which Change it card a video-edit model belongs on — ability TAGS
    // only (never sent on the wire; job 'video-to-video'), set on the MODEL from the maker's own docs
    // (research/change-cards-mockup). Each card's `gridAbility` (tool-manifest.ts) reads exactly one.
    | 'restyle-video'          // Restyle / Layout to Render: a whole new look on the same shot
    | 'relight-video'          // Relight / Day to Night
    | 'background-video'       // Replace Background
    | 'region-edit-video'      // Edit Video / Clean Plate: add, remove or swap things by words
    | 'vfx-video'              // VFX / Water
    | 'reimagine-performance'; // Reimagine: keep the whole performance, change the world (performance-transfer minus face-only)


/** Audio-specific capabilities */
export type AudioCapability =
    | 'text-to-speech'
    | 'voice-clone'
    | 'sound-effects'
    | 'music-generation';

/**
 * Granular capability identifiers.
 * Each capability describes a specific generation action a provider can perform.
 */
export type Capability =
    | ImageCapability
    | VideoCapability
    | AudioCapability
    // Lipsync & Performance
    | 'lipsync'
    | 'performance-transfer'
    // 3D
    | '3d-world'
    // Prompt-control (owner rule 2026-10-22): the maker-side knob that rewrites/expands our prompt
    // before rendering (Wan 3.0 `enable_prompt_expansion`, FLUX 3 Max `reasoning_level`). Always sent
    // explicitly — we feed the model exactly what we wrote; rewrite is a visible choice, default OFF.
    | 'prompt-rewrite'
    // LLM (for prompt compilation, AD parsing)
    | 'llm-chat'
    | 'llm-vision'
    // Reference libraries (search external stills/photos — never a generator)
    | 'reference-search';

/**
 * High-level capability categories for UI grouping.
 */
export type CapabilityCategory =
    | 'image'
    | 'video'
    | 'audio'
    | 'lipsync'
    | '3d'
    | 'llm'
    | 'reference';

/**
 * Maps a capability to its category.
 */
export const CAPABILITY_CATEGORY: Record<Capability, CapabilityCategory> = {
    'text-to-image':        'image',
    'image-edit':           'image',
    'character-composite':  'image',
    'character-angle':      'image',
    'inpaint':              'image',
    'upscale':              'image',
    'remove-background':    'image',
    'outpaint':              'image',
    'relight':               'image',
    'instruct-edit':         'image',
    'color-correction':     'image',   // TOOLS-C3: fal post-processing/color-correction, pictures only
    'text-to-video':        'video',
    'image-to-video':       'video',
    'video-to-video':       'video',
    'video-conditioning':   'video',   // WO-004: 3D blocking gray-box → styled video
    'extend-video':         'video',
    'motion-control':       'video',
    'keyframed-start-end':  'video',
    'keyframed-multi':      'video',
    'audio-to-video':       'video',
    'video-matte':          'video',
    'upscale-video':        'video',   // TOOLS-C4: clip-in/clip-out upscale (SeedVR2, FlashVSR, Bria Video Upscaling)
    'refine':               'video',   // TOOLS-C2: Topaz Starlight generative upscale (detail-adding)
    'decompress':           'video',   // TOOLS-C2: LTX 2.3 Quality Decompression (de-artifact)
    'clean-plate':          'video',   // TOOLS-C2: Bria Video Eraser (mask-based object removal)
    'hdr-look':             'video',   // TOOLS-C3: LTX-2.3 Quality HDR grade
    'color-grade':          'video',   // TOOLS-C3: ability tag only, added to existing video-to-video edit models
    'colorize':              'video',
    'restyle-video':        'video',   // CHANGE-CARDS-SETTINGS ability tags (Change it cards)
    'relight-video':        'video',
    'background-video':     'video',
    'region-edit-video':    'video',
    'vfx-video':            'video',
    'reimagine-performance': 'video',
    'finish-draft':          'video',   // UPRES LADDER: Seedance 2.5 draft/complete, FLUX 3 draft-enhance   // TOOLS-C3: LTX-2.3 Quality Colorization / Topaz Colorize Video
    'prompt-rewrite':       'video',   // maker-side prompt rewrite knob — only video makers expose it today
    'text-to-speech':       'audio',
    'voice-clone':          'audio',
    'sound-effects':        'audio',
    'music-generation':     'audio',
    'lipsync':              'lipsync',
    'performance-transfer': 'lipsync',
    '3d-world':             '3d',
    'llm-chat':             'llm',
    'llm-vision':           'llm',
    'reference-search':     'reference',
};

// ─── Auth ───

/**
 * Describes how a provider receives and validates credentials.
 */
export interface AuthSpec {
    /** Authentication mechanism */
    type: 'apiKey' | 'oauth' | 'jwt' | 'none';

    /** Server-side env var name (e.g. 'FAL_KEY') */
    envVar: string;

    /** Client-side providerStore field (e.g. 'falKey') */
    clientField: string;

    /** URL where users sign up and get their key */
    signupUrl: string;

    /** Validate a key against the provider's API. */
    validate: (key: string) => Promise<ValidationResult>;

    /**
     * Inject credentials into a request.
     * Each provider defines how auth is attached:
     * - fal.ai: `Authorization: Key <key>` header
     * - OpenAI: `Authorization: Bearer <key>` header
     * - Google AI: `x-goog-api-key: <key>` header (NEVER `?key=` in the URL — a
     *   query-param key leaks into any logged/echoed request URL)
     * Returns modified URL and headers.
     */
    injectAuth: (url: string, headers: Record<string, string>, key: string) => {
        url: string;
        headers: Record<string, string>;
    };
}

export interface ValidationResult {
    ok: boolean;
    reason?: string;
    modelsAvailable?: number;
}

// ─── Resolution ───

/** M3.3: User-selectable output resolution.
 *  '1440p' added 2026-09 for LTX-2.5 FAST (fal) which offers a 1440p tier;
 *  ltx-direct pricing + ltx-editor already deal in 1440p.
 *  '480p' added 2026-10 for Seedance 2.5 a2v (fal) which accepts 480p|720p|1080p. */
export type Resolution = '480p' | '720p' | '1080p' | '1440p' | '4k';

// ─── Models ───

/**
 * A specific model offered by a provider.
 */
export interface ModelSpec {
    /** Model identifier (e.g. 'nano-banana-pro') */
    id: string;

    /** Commercial display name, shown as the primary label (e.g. 'Nano Banana 2') */
    name: string;

    /** Technical model name, shown as the secondary line (e.g. 'Gemini 3.1 Flash'). */
    technicalName?: string;

    /** MODEL-NAMES-DOCS (owner 2026-11-24: "use the names by their docs"): the MAKER's own page where
     *  `name` is written exactly so (same pattern as OutputOptions.sourceUrl/checkedAt). Table + status:
     *  docs/model-names.md. Lock: model-names-docs-lock.test.ts. */
    sourceUrl?: string;
    /** YYYY-MM-DD `name` was read on `sourceUrl`. */
    checkedAt?: string;

    /** Cost per unit (blended rate for media; ignored when input/output split is present) */
    costPerUnit: number;

    /**
     * Input cost per unit (LLM only — per 1M input tokens).
     * When present, cost = inputTokens × inputCostPerUnit + outputTokens × outputCostPerUnit.
     * Output tokens run 3–5× input across all three providers.
     */
    inputCostPerUnit?: number;

    /**
     * Output cost per unit (LLM only — per 1M output tokens).
     */
    outputCostPerUnit?: number;

    /**
     * Cached-input cost per unit (LLM only — per 1M CACHED input tokens, e.g. a
     * prompt-cache read). When absent, callers fall back to 10% of inputCostPerUnit
     * (the common maker discount) rather than billing cached tokens at full price.
     * Honest-cost rule (t_73bf5ade): never price a cache hit as a cache miss.
     */
    cachedInputCostPerUnit?: number;

    /** What the cost unit represents */
    unit: 'per-image' | 'per-second' | 'per-generation' | 'per-1k-chars' | 'per-1k-tokens' | 'free';

    /**
     * TOOLS-G2a review fix (2026-11-07): set when this model is NOT actually sent by its own
     * manifest's `requestTransformer`/`asyncLifecycle` — another module owns the real wire and
     * calls the maker's API directly (e.g. 'perf-transfer-router' for Recast's engines). The
     * manifest's own `wireVerified`/proof NEVER covers a model like this: `menu-models-builder.ts`
     * and `grid.ts` require an EXACT `MODEL_PROOFS` row for THIS manifestId+modelId before calling
     * it proven (no door-wide `wireVerified` fallback), and the Bridge executor
     * (`executeManifest`) refuses to send it at all — it only exists through the owning module.
     */
    wireOwner?: string;

    /** VIDEO-GRID (2026-11-11): the maker publishes NO money price for this model (e.g. Akool bills plan
     *  credits) — the card says these words ("price not published by Akool") instead of a $, the run needs the
     *  director's click, and the ledger never records a guessed number. `costPerUnit` stays 0 alongside it. */
    priceNote?: string;

    /** The size / settings the listed `costPerUnit` is quoted at, when the maker publishes ONE example and no per-size
     *  table (fal GPT Image: "1024×1024 · high quality · low reasoning"). The Models page shows it beside the price. */
    priceAt?: string;

    /** VIDEO-GRID (2026-11-11): this model's wire is new on its door and was never run — the door's
     *  `wireVerified` (earned by OTHER models, e.g. Runway Gen-4.5 / LTX-2.5) never marks it proven; only an
     *  EXACT MODEL_PROOFS row does (same rule `wireOwner` had, menu-models-builder.ts). */
    ownProofOnly?: boolean;

    /** Marey (2026-11-29): the maker bills ONE flat price per video whatever its length (fal: "$2.00 per video") — the
     *  grid / AD shelf say it per run (cell-price.ts), never a per-second share of an 8 s example. */
    pricedPerRun?: boolean;

    /** S25 size truth (2026-11-16): video models only — true = this model's image-to-video endpoint has NO
     *  aspect_ratio input (read from its real fal openapi schema): the made video takes the FIRST FRAME's shape, so the
     *  card says "shape follows the first frame" and no shape is sent. false = the schema takes aspect_ratio with a
     *  first frame (it is sent). Absent = not checked → the door's `videoControls.pictureSetsShape`. Read: grid.ts
     *  `i2vShapeFromImage`. */
    i2vShapeFromImage?: boolean;

    /** Model-specific features beyond the base capability */
    supportedFeatures?: string[];

    /** LLM brains only (OR-4, owner 2026-11-13): false = this model can't use the app's tools, so it is offered as
     *  chat only — greyed in the AD brain menu, never a default. From the provider's own model data (OpenRouter
     *  `supported_parameters` must list "tools") plus field proof. Absent = it can. */
    toolCalling?: boolean;

    /** This model's OWN jobs, from the maker's docs, when they are narrower than the manifest's
     *  door-wide `capabilities` (Runway: Gen-4 Turbo is picture→video only, Aleph 2.0 edit only).
     *  Absent = the model can do everything the manifest lists. Menus (menu-models.ts) read it. */
    capabilities?: Capability[];

    /** Aspect ratios this model supports (e.g. ['1:1', '16:9', '9:16']). Feeds the A1 aspect selector. */
    supportedAspectRatios?: string[];

    /** Supported resolution sizes (e.g. ['1024x1024', '1792x1024']). Feeds the A1 size selector. */
    supportedSizes?: string[];

    /** UPRES LADDER (owner 2026-12-08, "draft to 8K"): the MAKER's own draft mode for this video model — the run sends
     *  the maker's draft switch (Seedance 2.5 `draft: true`; FLUX 3 its `/draft` endpoints) and the take keeps what the
     *  finish needs (`keeps`). Absent = no maker draft; the ladder's draft is then the model's smallest real size.
     *  Read ONLY through `upres-ladder.ts`. */
    draft?: {
        /** The size the maker's draft makes (Seedance: 480p, FLUX 3: 720p) — a pixel-table setting. */
        resolution: Resolution;
        /** The take fact the finish door needs (kept in the take's settings — durable, never memory only). */
        keeps: 'draft_id' | 'draft_cache_url';
        /** How long the maker keeps a draft finishable (Seedance: 14 days, same account). Absent = not documented. */
        validDays?: number;
        sourceUrl: string;
        checkedAt: string;
    };
    /** UPRES LADDER: "finish natively" — re-render THE SAME take bigger on the maker's own finish door.
     *  `door` = the GRID menu id (`manifestId|modelId`) of the finish model; `resolutions` = the sizes it makes. */
    finish?: { door: string; resolutions: Resolution[]; sourceUrl: string; checkedAt: string };
    /** UPRES LADDER: upscale-video engines only — the biggest SHORT edge the maker's own docs allow for the output
     *  (2160 = 3840 × 2160, 4320 = 7680 × 4320). The Upscale card shows a size only up to this; absent = 2160. */
    upscaleMaxShortEdge?: number;
    /** SOURCE-SIZE TRUTH (owner 2026-12-08: "allow whatever combination the model allows"): HOW this upscale engine
     *  turns a clip into its output, copied from the maker's doc (field + enum verbatim). `upscale-outputs.ts`
     *  `upscaleOutputs` reads it to list EVERY output the engine can make from a measured source:
     *    factors — a fixed factor enum (Bria desired_increase 2|4, Kandinsky 2|2.25|4) → source × factor;
     *    range   — a free factor (min–max) → width-match + height-match + whole factors, all in the source's shape;
     *    enum    — a named size (resolution "1080p" | "4k" …) whose pixels for a non-16:9 clip the doc doesn't give →
     *              rows marked "size confirmed after first run". `biggerOnBothSides` = the maker refuses a target that
     *              isn't bigger than the source (Gemini: "Must be higher than the source video's resolution").
     *  `round` = how the engine really rounds source × factor (pixel-table `upscaledPx`, measured 2026-12-08).
     *  `snaps` = the maker may pick its own size (Topaz Astra 2) → every row unconfirmed. The box = upscaleMaxShortEdge
     *  on the short side and × 16/9 on the long side (4K = 3840 × 2160). */
    upscaleRule?:
        | { kind: 'factors'; field: string; factors: readonly number[]; snaps?: boolean }
        | { kind: 'range'; field: string; min: number; max: number; snaps?: boolean; round?: import('./pixel-table').UpscaleRound }
        | { kind: 'enum'; field: string; values: ReadonlyArray<{ wire: string; short: number }>; biggerOnBothSides?: boolean };

    /** Video: this model's OWN size settings when narrower than its door's (pixelOffers → videoCell clamps to them). */
    resolutions?: Resolution[];

    /**
     * Hard per-side pixel cap the maker enforces on image-edit input/output (e.g. a mask-based
     * outpaint model that silently downsizes an oversized canvas before generating — BRIDGE
     * hole #43: Expand sent a 1798×875 source inside an 1808×1017 canvas to FLUX.1 Fill and got
     * back 1408×792, SMALLER than the original). Declare it here so callers can refuse loudly
     * BEFORE paying for a call that would shrink the picture, instead of discovering it in the
     * answer. Undeclared = no known cap (frame-geometry engines like Bria Expand have none).
     */
    maxDimension?: number;

    /**
     * Whether the model accepts a temperature parameter.
     * Defaults to true when omitted. Set to false for reasoning models
     * (e.g. o1, o3, DeepSeek R1) that reject the parameter with a 400.
     */
    supportsTemperature?: boolean;
    /** false = the provider has no live endpoint for this model that accepts response_format
     *  (OpenRouter then refuses the WHOLE request). JSON is still asked in the prompt and
     *  llmClient extracts it from the reply. */
    supportsJsonMode?: boolean;

    /** VIDEO REFS (owner 2026-11-09): the model takes REFERENCE PICTURES (a character's picture,
     *  then its wardrobe) on these jobs, in the maker's real field, up to its real count — read from
     *  the maker's own schema (`sourceUrl`). Absent = it takes none: the shot's words carry the entry. */
    referenceImages?: ReferenceImageSpec;
    /** VIDEO REFS: this model takes reference pictures only through ANOTHER door of the same model —
     *  its GRID menu id (`manifestId|modelId`, e.g. MiniMax H3 Max → its Reference door). The plan reads
     *  that cell (proven/wired/price) from the GRID; nothing is hard-coded in the router. */
    referenceDoor?: string;
    /** AD-FIX I1 (KR5-1, owner 2026-11-17): this model has NO image-to-video endpoint — a "first frame" it takes is one more
     *  reference picture on its reference endpoint, so the video does not open on it (Higgsfield Cinema Studio's
     *  image_urls; MiniMax H3 Max Reference). A shot that starts from a first frame is refused on it (plain stop). */
    firstFrameIsReference?: boolean;
    /** GUIDE FRAMES (owner GO 2026-12-09): how this model takes guide frames on a video edit, exactly as its manifest's
     *  wire sends them — the card's strip, Expand, Make it and the AD all read this ONE description (`guideFramesOf`,
     *  grid.ts). Absent = it takes none (no strip). */
    guideFrames?: GuideFramesSpec;

    /** LTX-LATEST (owner 2026-12-10): ONE model of a door retired by its maker (the door's other models still run) —
     *  same meaning as the manifest-wide `retiringAt` / `retiringNote`, read by the grid cell. The row STAYS (marked
     *  closed); `replacedBy` = the `manifestId|modelId` a saved card on it gets pre-picked (never run by itself). */
    retiringAt?: string;
    retiringNote?: string;
    replacedBy?: string;

    /** GRID-OUT (owner, 2026-11-07): every real output/deliverable option the maker's OWN
     *  schema/docs publish for THIS model — see OutputOptions below. Absent = the maker's
     *  docs were not checked for this yet (never invented; UI shows nothing, not a guess). */
    outputOptions?: OutputOptions;

    /** TOPAZ-TRIO (owner GO 2026-11-23): the engine's OWN number/text settings a tool card draws (and the AD
     *  sets through setToolCard `settings`) on top of the card's own rows — ranges/defaults verbatim from the
     *  maker's page. Untouched = nothing sent (the maker's own default runs). Read via `cardSettingsFor`
     *  (output-options.ts); wire + range check = `card-settings.ts`. */
    cardSettings?: CardSetting[];

    /** TOPAZ-TRIO: the plain words the card shows when this engine can't make the exact picked pixels
     *  (a maker that scales by a factor, or picks its own size). null = it makes exactly what was asked.
     *  `opts` = the providerOptions the run sends (width/height + sourceWidth/sourceHeight). */
    sizeNote?: (opts: Record<string, unknown>) => string | null;
}

/** VIDEO REFS: how one model takes reference pictures (see ModelSpec.referenceImages). */
export interface ReferenceImageSpec {
    /** The maker's real request field (shown in docs/tests, e.g. 'elements', 'image_urls'). */
    field: string;
    /** Most pictures one request takes, per the maker's schema. Undefined = the maker publishes no cap. */
    max?: number;
    /** true = the start/end frames count toward `max` (one shared picture list). */
    framesCount?: boolean;
    /** The shot capabilities the pictures go along on (e.g. Kling: picture → video only). */
    jobs: Capability[];
    /** Where the field + limits were read (maker's schema / docs). */
    sourceUrl: string;
}

/** VIDEO REFS: one reference picture on a video request — a hosted URL (or data URI), in send
 *  order (each character's picture first, then its wardrobe picture). */
export interface VideoReferenceImage {
    url: string;
    /** Plain name the prompt uses ("Sal", "Sal — wardrobe"). */
    label: string;
    /** The Story Bible entry it belongs to (identity by id). */
    entityId: string;
    role: 'picture' | 'wardrobe';
}

// ─── Output options (GRID-OUT) ───

/**
 * GRID-OUT (owner, 2026-11-07): "the user must SEE every output option a maker offers."
 * One model's real, maker-documented DELIVERABLE options — distinct from
 * VideoControlsDescriptor (which describes GENERATION-request controls like duration/
 * resolution/camera). This describes the OUTPUT file itself: container/codec, quality dial,
 * encode-speed tradeoff, named quality/speed tiers, bit depth/HDR, and real pixel sizes.
 *
 * Every field is read verbatim from the maker's OWN schema (llms.txt / OpenAPI / API docs) —
 * never invented, never guessed from a sibling model. `sourceUrl`/`checkedAt` are REQUIRED so
 * a reader can tell exactly where this came from and how stale it might be. A tier that bills
 * at a different rate than another tier must get its OWN dated price rule in
 * `video-pricing.ts`/`audio-pricing.ts` — never folded into one blended number.
 *
 * Availability (can THIS browser use this cell at all) is still decided ONLY by `cellTruth`
 * (cell-truth.ts) — this type never grades/greys an option itself; a caller that lists these
 * words next to a cell whose `cellTruth(...).usable` is false must still show the cell as
 * unusable via the existing cellTruth rule, not invent a second gate here.
 */
export interface OutputOptions {
    /** The ProviderManifest.id and ModelSpec.id that OWN this block — set by the SAME
     *  manifest declaring the options (never derived/guessed), so `outputOptionsWords()` can
     *  resolve this model's REAL pixel sizes via `pixel-table.ts` without the caller having to
     *  carry a GridCell/manifest lookup through to the render site (GRID-OUT review fix,
     *  2026-11-07 — the AD's `ad-model-catalog.ts` calls `outputOptionsWords(o)` with ONLY the
     *  OutputOptions block, no cell). */
    manifestId: string;
    modelId: string;
    /** Container+codec choices the maker's own output field offers, in the maker's own words
     *  (e.g. 'X264 (.mp4)', 'VP9 (.webm)', 'PRORES4444 (.mov)', 'GIF (.gif)'). */
    formats?: string[];
    /** Output-quality dial words, in the maker's own enum (e.g. 'low'|'medium'|'high'|'maximum'). */
    quality?: string[];
    /** Encode-speed/size tradeoff dial, in the maker's own enum (e.g. 'fast'|'balanced'|'small'). */
    writeMode?: string[];
    /** Named quality/speed TIERS that are really different endpoints/models (e.g.
     *  'Starlight Precise 2.6'|'Starlight Fast 2', or 'fast'|'pro'|'standard', 'Turbo'|'Quality').
     *  A tier priced differently from its siblings needs its own dated price rule elsewhere —
     *  this field only names the words the UI offers, never a price. */
    tiers?: string[];
    /** Bit depth / HDR words the maker's docs publish ('8-bit', '10-bit HDR'), when offered.
     *  Absent = the maker's docs don't offer a choice here (never assumed 8-bit by default). */
    bitDepth?: string[];
    /** The maker's own output-size WIRE words (e.g. '720p'|'1080p'|'1440p'|'2160p') — INTERNAL
     *  ONLY, never shown to the user directly (GRID-OUT review fix, 2026-11-07: a maker's
     *  "720p" is not a real pixel count — LTX's own "720p" is 1280×720 only at 16:9, Grok's
     *  "480p" is 848×480, MiniMax's "768P" is 1344×768; a label-to-pixels guess is forbidden,
     *  see pixel-table.ts's header). `outputOptionsWords()` prints EACH of these through
     *  `sizeText()`/`pixelSize()` (pixel-table.ts) for THIS block's `manifestId`/`modelId` —
     *  the real width×height when a maker/measured entry exists there, else
     *  "<word> (exact size shown after the first take)". Distinct from ModelSpec.supportedSizes (image
     *  generation sizes). */
    wireSizes?: string[];
    /** The exact maker page / llms.txt / OpenAPI doc this was read from. */
    sourceUrl: string;
    /** YYYY-MM-DD this was checked against the maker's OWN page — never carried forward blind
     *  from an older card's notes; re-verify before trusting a stale date. */
    checkedAt: string;
}

// ─── Cost ───

/**
 * Pre-flight cost estimate returned by a manifest's cost estimator.
 */
export interface CostEstimate {
    /** Minimum estimated cost in USD */
    min: number;

    /** Maximum estimated cost in USD */
    max: number;

    /** Unit description for display */
    unit: string;

    /** The real pixels this send makes when the estimator knows them better than the size table (a clip made at
     *  its source's own size, e.g. LTX-2 19B restyle) — the pay card shows this. */
    sizeText?: string;

    /** previs-5-true-price: the input-video seconds this price INCLUDES (a video riding as the input, billed by the maker).
     *  Absent = the estimator did not price a riding video — a movement quote then refuses loudly (never the normal price). */
    videoInputSeconds?: number;
}

// ─── Errors ───

/**
 * Standardized error categories for consistent user messaging.
 */
export type ErrorCategory =
    | 'auth_failed'
    | 'billing_required'
    | 'rate_limited'
    | 'content_filtered'
    | 'model_unavailable'
    | 'insufficient_credits'
    | 'payload_too_large'
    | 'invalid_request'
    | 'timeout'
    /**
     * AD-R1: a connection-level failure (DNS/TCP reset/fetch rejected) — never
     * reached the provider's HTTP response, so no status code exists at all.
     * Distinct from 'timeout' (request sent, no answer in time) so a caller
     * (the AD) can tell "the wire never connected" from "it connected but was
     * slow" — both are safe to retry, but they are different kinds of busy.
     */
    | 'network'
    | 'unknown';

export interface MappedError {
    category: ErrorCategory;
    userMessage: string;
    retryable: boolean;

    /**
     * Machine-readable sub-kind for callers (the AD) that must tell one
     * failure apart from another within the same `category`. Set by the fal
     * content-check refusal to `'content-blocked'` (card AD-13) so the AD can
     * react to "the maker's filter refused this shot" differently from "the
     * key is broken" or "the engine is down" — both of which also arrive as
     * plain Errors. Absent on every other mapping (unchanged).
     */
    kind?: string;

    /**
     * Verbatim upstream detail backing the (plain) `userMessage`. Kept
     * SEPARATE so the UI shows the plain sentence as the headline and this
     * raw detail only in the Bell's detail line — loud, never hidden, never
     * the headline. Absent when the upstream body carries nothing useful.
     */
    detail?: string;

    /**
     * How long the caller should wait before retrying, in ms (AD-R1). Set ONLY
     * when the provider sent a `Retry-After` header — never guessed/defaulted.
     * Read off the raw HTTP response in routing.ts (executeManifest), not by
     * manifests themselves (they only see status + body text, not headers).
     */
    retryAfterMs?: number;
}

// ─── Generation I/O ───

/**
 * Common fields shared by all generation request types.
 */
interface BaseGenerationRequest {
    prompt: string;
    aspectRatio?: string;

    /** Provider-specific overrides (passthrough) */
    providerOptions?: Record<string, unknown>;
}

/**
 * Image generation request.
 * Covers text-to-image, composite, angle, inpaint, and image-edit.
 */
export interface ImageGenerationRequest extends BaseGenerationRequest {
    type: 'image';
    capability: ImageCapability;

    /** Reference image (base64 data URI or URL) */
    image?: string;
    /** Public URL for providers that fetch server-side */
    imageUrl?: string;
    /**
     * Mask for mask-based edits (inpaint / outpaint / Expand).
     * Base64 data URI or URL. Convention (FLUX.1 Fill): WHITE = edit/fill region,
     * BLACK = preserve. For outpaint/Expand the mask marks the new canvas border.
     * Only mask-capable providers read this (see ModelSpec.supportedFeatures 'mask').
     */
    mask?: string;
    /** Public mask URL for providers that fetch the mask server-side (e.g. fal mask_url) */
    maskUrl?: string;
    /** Location/background reference for composites */
    locationImage?: string;
    /** All available reference images */
    allReferenceImages?: Array<{ type: string; label: string; dataUrl: string; filename?: string }>;

    /** Character description for composites */
    characterDescription?: string;

    resolution?: string;
}

/**
 * Video generation request.
 * Covers text-to-video, image-to-video, video-to-video, extend, motion-control.
 */
export interface VideoGenerationRequest extends BaseGenerationRequest {
    type: 'video';
    capability: VideoCapability;

    /** Duration in seconds */
    duration?: number;
    /** First frame reference image (base64 data URI or URL) */
    firstFrame?: string;
    /** Last frame reference image (base64 data URI or URL) */
    lastFrame?: string;
    /** Camera motion directive (e.g. 'pan-left', 'zoom-in') */
    cameraMotion?: string;
    /** Frames per second */
    fps?: number;
    /** Source video for video-to-video / extend */
    sourceVideo?: string;
    /** M3.3: User-selected output resolution — manifests map via resolutionFormat() */
    resolution?: Resolution;
    /**
     * Audio clip for audio-to-video (Segments: "make a shot for this sound").
     * Base64 data URI or already-public URL. Output video length is set BY the
     * audio's length (provider-side) — never independently requested.
     */
    audio?: string;
    /** Public URL for providers that fetch the audio server-side */
    audioUrl?: string;
    /** Duration of the audio clip in seconds — used for client-side max-length
     *  checks (manifests reject rather than silently truncate/clamp). */
    audioDurationSec?: number;
    /** Raw base64 audio data (no data: prefix). Manifests construct the full
     *  data URI as `data:${audioMimeType};base64,${audioBase64}`. */
    audioBase64?: string;
    /** MIME type of the audio (e.g. 'audio/wav', 'audio/mpeg'). Pairs with audioBase64. */
    audioMimeType?: string;
    /** VIDEO REFS: Story Bible reference pictures, in send order. Only manifests whose model declares
     *  `referenceImages` read this; `videoReferencePlan` decides before anything is sent. */
    referenceImages?: VideoReferenceImage[];
}

/**
 * Audio generation request.
 * Covers text-to-speech, voice-clone, sound-effects, and music-generation.
 */
export interface AudioGenerationRequest extends BaseGenerationRequest {
    type: 'audio';
    capability: AudioCapability;

    /** Text to synthesize (TTS / voice-clone) */
    text?: string;
    /** Voice ID or name (provider-specific) */
    voiceId?: string;
    /** Output format */
    outputFormat?: 'mp3_44100_128' | 'mp3_22050_32' | 'pcm_16000' | 'pcm_44100';
    /** Voice tuning parameters */
    voiceSettings?: {
        stability?: number;
        similarityBoost?: number;
        style?: number;
        speed?: number;
    };
    /** Duration hint for sound effects / music (seconds) */
    duration?: number;
}

/**
 * LLM generation request.
 * Covers llm-chat and llm-vision capabilities.
 */
export interface LLMGenerationRequest extends BaseGenerationRequest {
    type: 'llm';
    capability: 'llm-chat' | 'llm-vision';

    /** Chat messages (role + content pairs) */
    messages: Array<{ role: string; content: unknown }>;
    /** System instruction (handled per-provider by the manifest) */
    system?: string;
    /** Max output tokens */
    maxTokens?: number;
    /** Temperature (0-2) */
    temperature?: number;
    /** Request JSON output */
    jsonMode?: boolean;
    /** Model override (provider-specific model ID) */
    model?: string;
    /** API key (resolved by the router, not by the caller) */
    apiKey?: string;
}

/**
 * Discriminated union of all generation request types.
 *
 * Manifests accept the full union and branch on `req.type` internally.
 * This preserves the "one manifest, multiple capabilities" pattern:
 * a manifest serving both image and video capabilities receives
 * the union type and narrows via `req.type`.
 */
export type GenerationRequest = ImageGenerationRequest | VideoGenerationRequest | AudioGenerationRequest | LLMGenerationRequest;

/**
 * Honest "Also sent" record — EXACTLY what left the server for this generation,
 * extracted from the manifest's already-transformed request body/URL (never from
 * manifest constants or UI guesses). Attached as `GenerationResult.metadata.sent`.
 *
 * House laws baked into every producer of this type:
 *  - NEVER includes the API key, Authorization header, or any auth query param
 *    (e.g. Google's `?key=...`) — only body-derived prompt fields + counts.
 *  - NEVER includes image/mask bytes (base64 or data: URLs) — counts + a `mask`
 *    boolean only; payloads are huge and this is a UI disclosure box, not a log.
 *  - `null` fields mean "couldn't find it" — never a guess.
 */
export interface SentPayloadInfo {
    /** Final prompt string actually in the transformed request body, or null if none found. */
    prompt: string | null;
    /** Negative prompt actually sent (negative_prompt / negativePrompt), or null. */
    negative: string | null;
    /** How many images were attached (image_url, image_urls[], reference arrays, Gemini inline_data parts, etc). Counts only. */
    imageCount: number;
    /** Whether a mask was attached (mask_url / mask present) — boolean only, never the mask itself. */
    mask: boolean;
    /** The model id actually in the body/URL that ran (fallback models matter — this is the one that really ran), or null. */
    model: string | null;
    /** Manifest id that executed the request. */
    provider: string;
}

/**
 * Normalized generation result returned by the routing layer.
 */
export interface GenerationResult {
    provider: string;
    capability: Capability;

    /** URL to the generated asset (CDN URL, data URI, or blob URL) */
    outputUrl: string;
    /** Base64-encoded output (when available) */
    outputBase64?: string;

    /**
     * Original public CDN URL from the provider (e.g. https://v3b.fal.media/...).
     * Preserved separately because the client converts outputUrl to a local blob:
     * for instant display. Downstream consumers (LTX-direct image_uri, Muybridge)
     * need a publicly-accessible HTTP URL — not a blob: or data: URI.
     *
     * Only set when the provider returns an HTTP URL. Providers that return
     * inline base64 (e.g. Gemini) leave this undefined.
     */
    cdnUrl?: string;

    /** Estimated cost in USD */
    cost: number | null;

    /**
     * The MAKER's own id for this job (proof-of-authorship, authorship-ledger-v1 §3).
     * fal: the queue `requestId`. Sync providers: the response body's own `id`
     * field when present. Undefined when the provider gave us nothing to point
     * at — NEVER invented.
     */
    generationId?: string;

    /** Additional provider-specific metadata */
    metadata?: Record<string, unknown>;
}

/**
 * Lost-clip fix (#49/#53, t_3f253758): what an async job returns when OUR poll
 * loop/deadline gives up before the provider is done. This is NOT an error —
 * the provider is still making the (already-paid-for) asset. Carries everything
 * a caller needs to resume via jobStatus()/pollAsyncJob() later (reload, retry,
 * background sweep) instead of the job being silently abandoned/lost.
 * Never cancel the provider job when this is returned — it already bills.
 */
export interface PendingJob {
    pending: true;
    jobId: string;
    manifestId: string;
    pollUrl: string;
    sent: SentPayloadInfo | null;
    generationId?: string;
    /** Plain sentence for the UI — never "check your dashboard". */
    message: string;
}

// ─── Async Lifecycle ───

/**
 * Defines the async job lifecycle for providers that use
 * submit → poll → result patterns (e.g. Runway Gen-3).
 * "Slow-sync" providers (e.g. LTX-direct) use the normal sync
 * fetch path with longer timeout — they do NOT use asyncLifecycle.
 * Sync providers (e.g. fal.ai `fal.run`) omit this entirely.
 */
export interface AsyncLifecycle {
    /**
     * Optional wall-clock ceiling override for the poll loop (ms).
     * Default is the dispatcher's shared 10-minute ceiling. Local providers
     * (ComfyUI) use 15 min — one GPU runs jobs serially and waiting is free.
     */
    pollTimeoutMs?: number;

    /** Submit a generation job, get back a job ID and poll URL */
    submit: (req: Record<string, unknown>, key: string) => Promise<{ jobId: string; pollUrl: string }>;

    /** Poll for job completion */
    poll: (pollUrl: string, key: string) => Promise<{ done: boolean; result?: unknown }>;

    /** Cancel a running job (optional — not all providers support cancellation) */
    cancel?: (jobId: string, key: string) => Promise<void>;
}

// ─── Video Controls Descriptor ───

/** A selectable duration option — a fixed number of seconds, or 'auto'
 *  (provider picks length, e.g. LTX-2.5). */
export type DurationOption = number | 'auto';

/** How a provider handles output audio.
 *  - 'forced-on': always generates synced audio, cannot disable (Veo). The UI
 *    must NOT show an off-switch.
 *  - 'optional':  audio available and toggleable (LTX-2.x generate_audio).
 *  - 'none':      no native audio. */
export type VideoAudioMode = 'forced-on' | 'optional' | 'none';

/**
 * A resolution×duration×fps constraint the UI must SURFACE (never silently
 * clamp — house law: no silent clamp that lies about what will render).
 * Two directions are expressed:
 *  - "if a resolution is chosen, a specific duration is required"
 *    (Veo: 1080p/4k → requiresDurationSec 8), and
 *  - "if a duration exceeds a threshold, resolution/fps are restricted"
 *    (LTX-2.5 Fast: >10s → 720p/1080p at 24/25fps).
 */
export interface VideoControlConstraint {
    /** If the selected resolution is one of these… */
    ifResolutionIn?: Resolution[];
    /** …the duration must be exactly this many seconds. */
    requiresDurationSec?: number;
    /** If the selected duration (in seconds) exceeds this threshold… */
    ifDurationSecOver?: number;
    /** …only these resolutions are allowed. */
    requiresResolutionIn?: Resolution[];
    /** …and only these fps values are allowed. */
    requiresFpsIn?: number[];
    /** Short UI hint explaining the rule (e.g. '4K needs 8s'). */
    hint?: string;
}

/**
 * A quality/speed tier that SWAPS the option matrix when selected.
 * LTX-2.5 exposes Fast/Pro where each tier has its OWN durations/resolutions/fps
 * (NOTE the 2.5 reversal: Fast is the high-end variant). Fields left undefined
 * fall back to the descriptor's top-level values.
 */
export interface VideoControlsTier {
    id: string;
    label: string;
    durationsSec?: DurationOption[];
    resolutions?: Resolution[];
    fps?: number[];
    constraints?: VideoControlConstraint[];
    notes?: string;
}

/**
 * A UI-facing, DECLARATIVE summary of a video provider's controllable options.
 *
 * This is a read-only projection of a provider's REAL current capabilities so
 * the MuyBridge Output node can reshape its controls (duration/resolution/
 * camera/audio/tiers) to match the SELECTED provider instead of always showing
 * LTX-local controls.
 *
 * SOURCE OF TRUTH: normally this mirrors what the manifest's requestTransformer
 * already enforces. When a manifest is mid-migration (its transformer still
 * targets an older model version) this descriptor may LEAD the transformer with
 * Axon-verified specs for the current model — such divergences are called out in
 * the manifest's constant-block comments and tracked as a follow-up wire update.
 * This descriptor itself changes NO wire behaviour.
 */
export interface VideoControlsDescriptor {
    /** SHIP R-2 (2026-11-13): a shot that STARTS ON A PICTURE (image-to-video / first+last frame) is made in that
     *  picture's own shape — the maker's picture endpoint takes no aspect_ratio (maker docs). `aspectRatios` then
     *  apply to text-to-video only; the card says so before the run (videoCell). */
    pictureSetsShape?: boolean;
    /** Selectable durations the UI should offer (seconds or 'auto'). */
    durationsSec: DurationOption[];

    /** Selectable output resolutions (reuses the shared Resolution type). */
    resolutions: Resolution[];

    /** Selectable aspect ratios (e.g. ['16:9','9:16'] or ['auto','16:9','9:16']). */
    aspectRatios: string[];

    /** Selectable frame rates, if the provider exposes them. */
    fps?: number[];

    /** Whether a last-frame (keyframed-start-end) input is supported. */
    supportsLastFrame: boolean;

    /** Whether camera-motion is supported (LTX true; Veo false → hide the row). */
    supportsCameraMotion: boolean;

    /** Explicit camera-motion enum when the provider exposes one (fal LTX). The
     *  app may keep a prompt-token subset; presence still means "camera supported". */
    cameraMotionValues?: string[];

    /** How output audio is handled — drives whether the UI shows an off-switch. */
    audioMode: VideoAudioMode;

    /** Quality/speed tiers that swap the option matrix (LTX Fast/Pro; Veo none). */
    tiers?: VideoControlsTier[];

    /** Cross-field constraints the UI must surface (never silently clamp). */
    constraints?: VideoControlConstraint[];

    /** Selectable bitrate modes (e.g. ['standard', 'high'] for Seedance 2.5). UI-facing. */
    bitrateModes?: readonly ('standard' | 'high')[];

    /** Optional short UI hint. */
    notes?: string;
}

// ─── The Manifest ───

/**
 * A ProviderManifest is a self-describing module covering 8 surfaces.
 * Each surface answers a specific question about the provider.
 *
 * This interface is the internal seed of MGP (Media Generation Protocol).
 * Design it as if it will be published — clean, versioned, documented.
 */
export interface ProviderManifest {
    // ── Identity ──

    /** Stable ID, used as registry key (e.g. 'fal-nano-banana') */
    id: string;

    /** User-facing display name (e.g. 'fal.ai · Nano Banana Pro') */
    name: string;

    /** Organization name for grouping (e.g. 'fal.ai') */
    organization: string;

    /** fal doors only (grid-locks 2026-12-08): EVERY fal endpoint id this manifest can send, for the weekly fal
     *  check (`catalog/fal-drift.ts`). Absent = the model ids that look like endpoint ids (contain '/').
     *  Lock: `fal-endpoints-lock.test.ts` (whatever requestTransformer / the file's literals can send must be here). */
    falEndpoints?: readonly string[];

    /** URL to provider icon/logo */
    iconUrl?: string;

    /** Short description for UI hints */
    description?: string;

    // ── UI Metadata ──

    /** Billing/usage dashboard URL — feeds the statement's per-provider link */
    billingUrl?: string;

    /** UI brand color for grouping headers (e.g. BrainPicker, provider pills) */
    brandColor?: string;

    // ── Surface 1: Capability Advertisement ──

    /** What this provider can do */
    capabilities: Capability[];

    /** Priority within its capability set. Lower = preferred. */
    priority: number;

    /**
     * Audio MIME types this provider's API accepts for audio-to-video jobs.
     * When the incoming audio is PCM WAV (the runner's standard slice format),
     * the bridge transcodes to one of these before calling requestTransformer.
     * Providers that accept PCM WAV as-is (e.g. Seedance via fal) omit this
     * field entirely. Providers that reject PCM WAV (e.g. ltx-direct) declare
     * their supported types here (e.g. ['audio/mpeg', 'audio/aac', 'audio/opus',
     * 'audio/flac']). Only relevant when the capability is 'audio-to-video'.
     */
    acceptedAudioMimes?: string[];

    /**
     * AISDK-2 (owner 2026-11-08): which of this manifest's doorModelIds are CURRENTLY sent
     * through the Vercel AI SDK sender (senders/aisdk-*.ts) rather than this manifest's own
     * fetch requestTransformer. Live — a manifest whose AI SDK lane is gated by a flag (e.g.
     * fal-minimax-h3-max's AISDK_T2V_ENABLED) must read that SAME flag here, never a frozen
     * copy, so the grid's `sender` fact never drifts from what a real call will do. Absent =
     * every cell on this manifest sends native (the default — only declare this when a real
     * aisdk-*.ts sender exists for at least one modelId).
     */
    aisdkSenderModelIds?: () => string[];

    /**
     * Model ID to fall back to when the preferred model returns a billing/tier 403.
     * - string: the free-tier model to retry with (e.g. 'gemini-2.5-flash')
     * - null: no free alternative exists (e.g. Veo) → guide, don't downgrade
     * - undefined: no tier-aware fallback (non-Google providers, or already free)
     */
    freeTierFallback?: string | null;

    // ── M3.3: Resolution + Wire Verification ──

    /** What resolutions this provider can output */
    resolutions: Resolution[];

    /** A1: Aspect ratios this provider supports natively (e.g. ['1:1', '16:9', '9:16']).
     *  Feeds the storyboard format selector. When absent, UI falls back to model-level supportedAspectRatios. */
    aspectRatios?: string[];

    /**
     * Map a user-facing Resolution to the provider's actual parameter value.
     * e.g. '4k' → '3840x2160' (LTX-direct) or '2160p' (fal LTX) or undefined (Veo caps at 1080p)
     */
    resolutionFormat?: (r: Resolution) => string;

    /**
     * DECLARATIVE, UI-facing descriptor of this provider's video controls.
     * Optional — only video providers populate it. A read-only summary of what
     * requestTransformer/capabilities already enforce; it changes NO behaviour.
     * The MuyBridge Output node reads this to reshape controls per provider.
     */
    videoControls?: VideoControlsDescriptor;
    /** S3-17 (owner ship bar 2026-11-13): the smallest HEIGHT, in pixels, of a SOURCE clip the maker accepts (Kling O3
     *  Edit: 720 — fal 422 "Minimum height is 720 pixels. Found 624 pixels height."). `sourceRefusal` (video-cell) refuses a
     *  smaller take on the shot, the Change it card and its run, before anything is paid. */
    sourceMinPx?: number;

    /**
     * M3.3: Has this manifest been proven by a live generation?
     * - true: The wire block matches reality — run via the generic executor.
     * - false: Hypothetical — keep on legacy execute() until live-tested.
     * Rule of three: only Veo, LTX-direct, LTX-fal are verified.
     */
    wireVerified: boolean;

    /**
     * True for providers that aggregate many models behind a single API key
     * (e.g. fal.ai, Replicate, OpenRouter). The Access tab sorts these first.
     */
    aggregator?: boolean;

    /**
     * ISO date (YYYY-MM-DD) the MAKER has announced this endpoint will stop
     * working on — the door is still LIVE today, unlike RETIRED_NO_DOOR
     * (registry.ts) which is for endpoints already fully dead. Added
     * 2026-11-07 (door fault t_9c98794d) for fal's veo3.1* endpoints
     * (retiring 2026-11-17). Surface this date in the UI/menu note; when the
     * date passes, move the manifest to RETIRED_NO_DOOR or swap the endpoint
     * — never let the date pass silently.
     */
    retiringAt?: string;

    /** Human-readable reason/replacement note shown alongside retiringAt. */
    retiringNote?: string;


    /**
     * True for planned providers that are not yet integrated.
     * Display-only: visible in the Access tab for breadth, renders as a muted
     * "Coming Soon" entry with no key input, never selectable or routable.
     */
    comingSoon?: boolean;

    /**
     * Directive #68: True for providers running on the user's own hardware
     * (e.g. ComfyUI). No API key — auth.envVar carries the server URL instead.
     * Display: Access-tab capability pills render a LOCAL badge.
     */
    local?: boolean;

    // ── Surface 2: Auth ──

    /** How this provider receives and validates credentials */
    auth: AuthSpec;

    // ── Surface 3: Models ──

    /** Models offered by this provider */
    models: ModelSpec[];

    // ── Surface 4: Request Transformer ──

    /**
     * Transform a normalized GenerationRequest into a provider-specific
     * request payload ready for fetch().
     */
    requestTransformer: (req: GenerationRequest) => {
        url: string;
        method: string;
        headers: Record<string, string>;
        body: Record<string, unknown>;
    };

    /**
     * Optional ASYNC pre-step, run by `executeManifest` BEFORE `requestTransformer`.
     * For providers whose inputs must be *uploaded* (a data:/blob:/MediaKey source
     * that has to become a reachable public URL) — e.g. Higgsfield, which rejects
     * anything but an HTTPS URL. It receives the API key + the user's key bag and
     * returns a (possibly rewritten) request whose media fields are public URLs.
     * Must be self-contained and loud on failure; it never sees the wire body.
     */
    prepareRequest?: (
        req: GenerationRequest,
        ctx: { apiKey: string; keyBag: KeyBag },
    ) => Promise<GenerationRequest>;

    // ── Surface 5: Response Transformer ──

    /**
     * Transform a provider-specific response into a normalized GenerationResult.
     */
    responseTransformer: (
        raw: unknown,
        req: GenerationRequest,
    ) => GenerationResult;

    // ── Surface 5b: Response Type ──

    /**
     * How the provider's HTTP response should be decoded.
     * - 'json' (default): `response.json()` → parsed object passed to responseTransformer
     * - 'binary': `response.arrayBuffer()` → ArrayBuffer passed to responseTransformer
     * - 'auto': raw `Response` object passed to responseTransformer — the manifest
     *   handles its own decoding (for providers that return different content types
     *   depending on generation speed, e.g. LTX-direct returns binary MP4 for fast
     *   generations or JSON { generation_id } for async polling)
     *
     * When omitted, defaults to 'json'.
     */
    responseType?: 'json' | 'binary' | 'auto';

    /** How the sync path sends `requestTransformer().body`. Default 'json' (JSON.stringify).
     *  'multipart' = a multipart/form-data form, one field per body key (Stability's audio API takes only this);
     *  the transformer must NOT set Content-Type then (fetch writes the boundary). */
    bodyEncoding?: 'json' | 'multipart';

    // ── Surface 6: Async Lifecycle (optional — sync providers omit) ──

    /**
     * Defines submit/poll/cancel for async providers.
     * Sync providers (e.g. fal.ai fal.run) omit this field entirely.
     * The routing dispatcher branches on `if (manifest.asyncLifecycle)`.
     */
    asyncLifecycle?: AsyncLifecycle;

    // ── Surface 7: Cost Reporting ──

    /** Estimate cost before generation */
    costEstimator: (req: GenerationRequest) => CostEstimate;

    // ── Surface 8: Error Taxonomy ──

    /**
     * Map an HTTP error from this provider to a consistent error category.
     * Enables uniform user messaging across all providers.
     */
    errorMapper: (status: number, body?: string) => MappedError;
}

// ─── Coverage ───

/**
 * Result of computing capability coverage against the user's keys.
 */
export interface CapabilityCoverage {
    category: CapabilityCategory;
    label: string;
    available: boolean;
    providers: string[];
    /** Directive #68: providers in this category running on the user's own hardware */
    localProviders?: string[];
    recommendation?: string;
}

/** GUIDE FRAMES (owner GO 2026-12-09) — one description per model:
 *  - `pinned`: pictures pinned at exact source frames, up to `max` (Luma Ray 3.2: `keyframes` + `keyframe_indexes`, the
 *    index = the pin's time × the source's real fps). `excludes` = the card setting the maker says can't go with them
 *    (Ray 3.2's single start frame: "mutually exclusive with keyframes").
 *  - `start-end`: two fixed spots, Start and End — sent in the model's own card settings `start` / `end` (LTX-2 19B
 *    `image_url` / `end_image_url`), their strength settings `startStrength` / `endStrength` drawn beside them. */
export type GuideFramesSpec =
    /** `min` (LTX-FIX 2026-12-10): the maker REQUIRES that many pinned looks (LTX 2.5 Shot Edit: `keyframes` is required). */
    | { kind: 'pinned'; max: number; min?: number; excludes?: string }
    | { kind: 'start-end'; start: string; end: string; startStrength?: string; endStrength?: string };

/** TOPAZ-TRIO (2026-11-23): one engine-own tool-card setting (ModelSpec.cardSettings). A slider with no
 *  `def` = the maker says "default varies by model": it sits on the range's middle and sends nothing
 *  until moved. */
export type CardSetting = CardSettingBase & (
    | { kind: 'slider'; min: number; max: number; step: number; def?: number }
    | { kind: 'text'; placeholder?: string }
    /** CHANGE-CARDS-SETTINGS: the maker's own enum. `value` = sent verbatim; `label` = plain words (a maker "auto"
     *  value shows as "Model decides"). `def` = the maker's default value (absent = the maker states none). */
    | { kind: 'choice'; choices: ReadonlyArray<{ value: string | number | boolean; label: string }>; def?: string | number | boolean;
        /** This choice IS the card's Size row: the maker's own size words, because the maker publishes no pixel size for
         *  them (Ray 3.2 540p/720p/1080p, Wan 580p) — drawn in the Size slot, never as a second size. */
        size?: true }
    | { kind: 'switch'; def: boolean }
    /** A number the maker gives NO range for (seed, a crop ratio) — typed, never a slider (a slider needs the maker's range). */
    | { kind: 'number'; def?: number; integer?: boolean }
    /** Bin media (picture / clip / sound) the maker takes in this field, up to `max`. `wire`: 'one' = a single URL string,
     *  'list' = an array of URLs, 'kling-elements' = Kling's `[{ frontal_image_url }]`, 'url-object' = `{ url }` (Luma's ImageRef). `required` = the plain reason
     *  Make it is blocked until one is given. */
    | { kind: 'media'; media: 'image' | 'video' | 'audio'; max: number; wire: 'one' | 'list' | 'kling-elements' | 'url-object'; required?: string }
);

/** CHANGE-CARDS-SETTINGS: what every card setting carries. `sendAs` = the maker's own field name (a dotted path for a
 *  nested body, e.g. Luma direct `video.edit.strength`). `advanced` = drawn in the card's "More settings" fold. */
export interface CardSettingBase { key: string; label: string; sendAs: string; advanced?: true }
