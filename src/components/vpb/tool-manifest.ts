/**
 * tool-manifest.ts
 *
 * Roster Swap — the single source of truth for every tool in the Modifier
 * dropdown. One row = one tool = one manifest entry. Adding a tool is adding
 * a row here, never a new node type.
 *
 * Seeded from `MODIFIER_ENGINE_MAP.md` (2026-06-19, owner).
 *
 * Rules:
 *   - runState 'client'  → runs on the client, zero credits (e.g. Crop).
 *   - runState 'byok'    → needs a user-supplied API key for the engine.
 *   - runState 'soon'    → stub; the engine exists but the call isn't wired yet.
 *   - iconKey            → maps into modifier-icons.tsx TOOL_ICONS.
 *   - params             → drives the body UI; each tool renders its params
 *                          from this schema (Step 4).
 */

/* ─── Types ─── */

export type ToolRunState =
    | 'client'   // runs on the client, zero credits (e.g. Crop)
    | 'byok'     // needs a user-supplied API key for the engine
    | 'soon'     // stub; engine exists but the call isn't wired yet
    | 'shaper';  // no standalone Run — it SHAPES the prompt fed to the Output
                 // node's generation (Prompt, Emotion). See DIRECTIVE_PROMPT_RECIPE.md.

export interface ToolParam {
    id: string;
    /** 'size' = a Change it card's Size row: the real pixels the picked engine makes from THIS clip (run-modifier
     *  changeCardSizes — never a 720p word). 'picture' = a Bin picture slot (pick / drop) stored as its MediaKey. */
    type: 'text' | 'select' | 'number' | 'slider' | 'size' | 'picture';
    label: string;
    options?: string[];
    default?: string | number;
    min?: number;
    max?: number;
    step?: number;
    /** Only drawn / sent when the PICKED engine's door (manifest id) reads it — e.g. Luma Ray's own edit settings.
     *  Unset = every engine. */
    onlyFor?: string;
}

/** Media category this tool operates on. */
export type ToolCategory = 'image' | 'video' | 'audio';

/**
 * Lifecycle: does the tool's CARD stay on the canvas, or poof away after it runs?
 * (Per DIRECTIVE_MODIFIER_LIFECYCLE.md — this drives the poof animation. NOT "does it make an asset".)
 *   - ephemeral:  one-shot transform → card POOFS after Run; its settings are saved into the
 *                 result's metadata so nothing is lost. (Crop, Skin, Upscale, Expand, most clip transforms.)
 *   - persistent: the card STAYS — because it's a shaper (Prompt, Emotion), a cluster that shows its
 *                 outputs (Coverage), something iterative you re-run (Variation, Edit), or anchored audio (SFX/VO/Music).
 */
export type ToolLifecycle = 'ephemeral' | 'persistent';

export interface ToolDef {
    /** Stable ID — never rename once shipped (used in saved node data). */
    key: string;
    /** Human-readable label for the dropdown. */
    label: string;
    /** Key into TOOL_ICONS in modifier-icons.tsx. */
    iconKey: string;
    /** Which card types this tool appears for. */
    cardTypes: ('still' | 'clip')[];
    /** How this tool runs. */
    runState: ToolRunState;
    /** Media domain: image, video, or audio. */
    category: ToolCategory;
    /**
     * What the tool CONSUMES from the wired-in card. Default 'image' (the still).
     * 'video' means run it against the clip's motion video instead — that choice used
     * to be hard-coded to performance-reimagine in MuybridgeNodeGraph.
     */
    inputMedia?: 'image' | 'video';
    /** What the tool PRODUCES — decides the node type its result lands on. Default 'image'. */
    outputMedia?: 'image' | 'video' | 'audio';
    /** Does the card stay (persistent) or poof after Run (ephemeral)? See ToolLifecycle. */
    lifecycle: ToolLifecycle;
    /** Human-readable engine name from MODIFIER_ENGINE_MAP.md. */
    engine?: string;
    /** Description shown under the tool label. */
    description?: string;
    /** Parameter schema that drives the body UI. */
    params?: ToolParam[];
    /**
     * When true, this tool is NOT shown as its own dial entry — it lives only as a
     * MODE inside a consolidated Lab node (e.g. Recreate/Upscale inside the Edit Image
     * lab). The def still exists in TOOL_BY_KEY so the Lab + run-modifier can use it.
     */
    labOnly?: boolean;
    /** Parked by the owner — kept so old cards still open, but never offered in the card's tool dial. */
    parked?: string;
    /**
     * BRIDGE-S5b: the Studio Bridge capability (or capabilities — ANY-of) this tool runs
     * through. Lock state is now `!canReach(capability, bag)` (or `canRunCategory` for
     * `capabilityCategory`) — never a hand key list. Empty/undefined = no key needed
     * (client-side or prompt-shaper tools), same as before.
     */
    capability?: import('@/lib/studio-bridge/types').Capability | import('@/lib/studio-bridge/types').Capability[];
    /**
     * Looser alternative to `capability` for a tool whose engine isn't pinned to one
     * capability (e.g. "any image engine will do"). ANY key that runs anything in this
     * category counts as available.
     */
    capabilityCategory?: import('@/lib/studio-bridge/types').CapabilityCategory;
    /**
     * TOOLS-M2 (owner, 2026-11-08): the Studio Bridge GRID job (grid.ts) this tool's
     * Engine row reads via `toolEngines(gridJob, ctx, gridAbility && {ability: gridAbility})`
     * — NEVER a hand-typed engine list/label. Set this (instead of, or alongside, `engine`)
     * for a tool whose engine picker must stay in lockstep with the grid. `engine` (the
     * human-readable string above) becomes dead/legacy text once a tool carries `gridJob` —
     * leave it for tools without a picker yet (TOOLS-GRID.md inventory).
     */
    gridJob?: import('@/lib/studio-bridge/grid').GridJob;
    /** Narrows `gridJob` to cells whose model declares this exact ability (TOOLS-G2a rule) —
     *  same `ToolEnginesOptions.ability` `toolEngines()` itself takes. */
    gridAbility?: import('@/lib/studio-bridge/types').Capability;
}

/* ─── Back-compat map: old modifierKind → new tool key ─── */

export const LEGACY_KIND_TO_TOOL: Record<string, string> = {
    prompt:     'prompt',     // PRESERVED — Prompt is its own tool (the recipe). Do NOT fold into Edit.
    emotion:    'emotion',    // PRESERVED — Emotion stays its own prompt-shaper tool.
    fx:         'variation',  // old FX preset grid is gone → nearest is Variation
    reframe:    'crop',       // old reframe → Crop (identical)
    transition: 'motion',     // old transition → Motion / Transition
};

/* ═══════════════════════════════════════════════════════════════════════
   STILL card tools (image → image)
   ═══════════════════════════════════════════════════════════════════════ */

const STILL_TOOLS: ToolDef[] = [
    {
        // Story Town: animate a single still into a clip. Clicking it brings up an Output
        // node already wired to this still's first frame, ready to Run — it does NOT fire a
        // render (no silent spend). The provider picker on that node chooses the engine
        // (LTX-2.5 local, Veo, etc.); LTX-2.5 runs on the user's GPU, $0.
        key: 'to-video',
        label: 'Animate \u2192 Video',
        iconKey: 'motion',
        cardTypes: ['still'],
        runState: 'client',
        category: 'video',
        lifecycle: 'persistent',
        description: 'Turn this frame into a moving clip. Opens a video node wired to it — pick a provider, describe the motion, Run.',
    },
    {
        key: 'prompt',
        label: 'Prompt',
        iconKey: 'prompt',
        cardTypes: ['still', 'clip'],
        runState: 'shaper',
        category: 'image',
        lifecycle: 'persistent',
        description: 'The recipe — see & edit the full prompt being sent to the model.',
    },
    {
        key: 'emotion',
        label: 'Emotion',
        iconKey: 'emotion',
        cardTypes: ['still'],
        runState: 'shaper',
        category: 'image',
        lifecycle: 'persistent',
        description: 'Inject a facial expression into the prompt (emotion + intensity).',
        params: [
            { id: 'emotion', type: 'select', label: 'Emotion',
              options: ['Joy', 'Sadness', 'Anger', 'Fear', 'Surprise', 'Disgust', 'Contempt', 'Tenderness'],
              default: 'Joy' },
            { id: 'intensity', type: 'slider', label: 'Intensity', min: 0, max: 2, step: 1, default: 1 },
        ],
    },
    {
        key: 'crop',
        label: 'Crop',
        iconKey: 'crop',
        cardTypes: ['still'],
        runState: 'client',
        category: 'image',
        lifecycle: 'ephemeral',
        description: 'Freeform or aspect-ratio crop — zero credits.',
        params: [
            { id: 'aspect', type: 'select', label: 'Aspect Ratio',
              options: ['Freeform', '16:9', '9:16', '4:3', '3:4', '1:1', '2.39:1', '4:5'],
              default: 'Freeform' },
        ],
    },
    {
        key: 'coverage',
        label: 'Coverage',
        iconKey: 'coverage',
        cardTypes: ['still'],
        runState: 'byok',
        category: 'image',
        lifecycle: 'persistent',
        engine: 'Nano Banana multi-angle (image edit per camera setup)',
        description: 'Multi-cam — one image → many angles/POVs fanned to the Bin.',
        capability: ['character-angle', 'inpaint'],
        params: [
            { id: 'viewCount', type: 'slider', label: 'Views', min: 2, max: 9, step: 1, default: 4 },
            { id: 'anglePreset', type: 'select', label: 'Angle Preset',
              options: ['Auto', 'Front-Back', 'Orbit 360°', 'Top-Down + Eye-Level'],
              default: 'Auto' },
        ],
    },
    {
        key: 'skin',
        label: 'Skin / Face detail',
        iconKey: 'skin',
        cardTypes: ['still'],
        runState: 'byok',
        category: 'image',
        lifecycle: 'persistent', // stays so you can switch engine + re-run to compare
        engine: 'fal: Recraft Crisp / Clarity / Face Enhancement',
        description: 'Sharpen skin & facial detail — realism enhancer.',
        capability: 'image-edit',
        params: [],
    },
    {
        key: 'upscale',
        label: 'Upscale',
        iconKey: 'upscale',
        cardTypes: ['still'],
        runState: 'byok',
        category: 'image',
        lifecycle: 'ephemeral',
        engine: 'fal/Replicate upscalers (Clarity, ESRGAN-class)',
        description: 'Resolution up-res — 2× or 4× with detail preservation.',
        labOnly: true,
        capability: 'upscale',
        // TOOLS-M2: the Engine row reads toolEngines('upscale-image', ctx) — never this
        // hand-written `engine` string above (kept only as legacy/unused text).
        gridJob: 'upscale-image',
        params: [
            { id: 'scale', type: 'select', label: 'Scale', options: ['2×', '4×'], default: '2×' },
        ],
    },
    {
        key: 'edit',
        label: 'Edit',
        iconKey: 'edit',
        cardTypes: ['still'],
        runState: 'byok',
        category: 'image',
        lifecycle: 'persistent',
        engine: 'Gemini Flash Image (Nano Banana)',
        description: 'Inpaint, area-edit, or describe changes in natural language.',
        capability: ['inpaint', 'instruct-edit'],
        params: [
            { id: 'prompt', type: 'text', label: 'Describe the edit', default: '' },
        ],
    },
    // ── #71: Step Into the Image — the Muybridge spatial Edit ──
    {
        key: 'step-inside',
        label: 'Step Inside',
        iconKey: 'step-inside',
        cardTypes: ['still'],
        runState: 'byok',
        category: 'image',
        lifecycle: 'persistent',
        engine: 'WorldLabs Marble (image → 3D world) · Spark splat viewer',
        description: 'Rebuild the image as a navigable 3D set — reframe and reshoot from a new POV. Parallax, push-in, reframe (not a full orbit).',
        capability: '3d-world',
        params: [],
    },
    {
        key: 'recreate',
        label: 'Recreate',
        iconKey: 'recreate',
        cardTypes: ['still'],
        runState: 'byok',
        category: 'image',
        lifecycle: 'persistent',
        engine: 'Gemini Flash Image (Nano Banana)',
        description: 'Recreate from this image as a visual reference + an instruction (no mask).',
        labOnly: true,
        capability: 'character-composite',
        params: [
            { id: 'prompt', type: 'text', label: 'How to recreate it', default: '' },
        ],
    },
    {
        key: 'expand',
        label: 'Expand',
        iconKey: 'expand',
        cardTypes: ['still'],
        runState: 'byok',
        category: 'image',
        lifecycle: 'ephemeral',
        engine: 'Gemini / Flux outpaint',
        description: 'Outpaint — extend the frame beyond its edges.',
        capability: 'outpaint',
        params: [
            { id: 'direction', type: 'select', label: 'Direction',
              options: ['All sides', 'Left', 'Right', 'Top', 'Bottom'],
              default: 'All sides' },
            { id: 'amount', type: 'slider', label: 'Expand %', min: 10, max: 100, step: 10, default: 30 },
        ],
    },
    {
        key: 'variation',
        label: 'Variation',
        iconKey: 'variation',
        parked: 'Folded into Recreate (owner 2026-11-08) — same job: a new take of the same picture.',
        cardTypes: ['still'],
        runState: 'byok',
        category: 'image',
        lifecycle: 'persistent',
        engine: 'GPT-Image-2.6 / Grok / Flux / SDXL',
        description: 'Image-to-image re-roll — generate variations of the current shot.',
        capability: ['instruct-edit', 'text-to-image'],
        params: [
            { id: 'strength', type: 'slider', label: 'Variation strength', min: 10, max: 100, step: 5, default: 50 },
            { id: 'prompt', type: 'text', label: 'Optional guidance', default: '' },
        ],
    },
    // ── Image tools — unwired (soon) ──
    {
        key: 'remove-bg',
        label: 'Remove Background',
        iconKey: 'removeBg',
        cardTypes: ['still'],
        runState: 'soon',
        category: 'image',
        lifecycle: 'ephemeral',
        engine: 'BiRefNet / Rembg (fal)',
        description: 'Isolate subject — remove or replace background.',
        capability: 'remove-background',
    },
    {
        key: 'inpaint',
        label: 'Inpaint (Mask)',
        iconKey: 'inpaint',
        cardTypes: ['still'],
        runState: 'soon',
        category: 'image',
        lifecycle: 'persistent',
        engine: 'Flux Fill / SDXL Inpaint',
        description: 'Paint a mask, fill with AI-generated content.',
        capability: 'inpaint',
    },
    {
        key: 'restyle-image',
        label: 'Restyle Image',
        iconKey: 'restyleImage',
        cardTypes: ['still'],
        runState: 'soon',
        category: 'image',
        lifecycle: 'ephemeral',
        engine: 'Flux Redux / IP-Adapter',
        description: 'Apply a new visual style to a still image.',
        capability: 'instruct-edit',
    },
    {
        key: 'depth-map',
        label: 'Depth Map',
        iconKey: 'depthMap',
        cardTypes: ['still'],
        runState: 'soon',
        category: 'image',
        lifecycle: 'ephemeral',
        engine: 'DepthAnything V2',
        description: 'Extract a depth map for 3D composition or parallax.',
        // No Bridge capability covers depth extraction yet — unlocked purely by runState
        // (soon tools never key-gate; see getToolAvailability).
    },
    {
        key: 'color-grade',
        label: 'Color Grade',
        iconKey: 'colorGrade',
        cardTypes: ['still'],
        runState: 'soon',
        category: 'image',
        lifecycle: 'ephemeral',
        description: 'Apply a LUT or AI color grade to the image.',
        // No Bridge capability for color grading yet — see depth-map note above.
    },
];

/* ═══════════════════════════════════════════════════════════════════════
   CLIP card tools (video → video, or image → video)
   All marked 'soon' until the BYOK video pipeline is wired.
   ═══════════════════════════════════════════════════════════════════════ */

const CLIP_TOOLS: ToolDef[] = [
    {
        key: 'motion',
        label: 'Motion / Transition',
        iconKey: 'motion',
        cardTypes: ['still', 'clip'],
        runState: 'soon',
        category: 'video',
        lifecycle: 'persistent',
        engine: 'Luma Ray3.2 (keyframes)',
        description: 'Generate motion from keyframe stills — up to 16 keyframes.',
        capability: 'keyframed-multi',
    },
    {
        key: 'edit-video',
        label: 'Edit Video',
        iconKey: 'editVideo',
        cardTypes: ['clip'],
        // CHANGE-IT CARDS (owner GO 2026-12-08): the timeline clip menu's "Change it" rows land this card wired to the shot.
        // Engine row = the GRID's whole video-to-video list (+ its your-GPU recipes, clip-tools cardGpuEngines); Make it =
        // the SAME video-to-video door Restyle uses (run-modifier BRIDGE_HANDLERS) — a new take on the shot.
        runState: 'byok',
        category: 'video',
        inputMedia: 'video',
        outputMedia: 'video',
        gridJob: 'video-to-video',
        gridAbility: 'region-edit-video', // CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): only engines whose maker docs say they do this card's job
        capabilityCategory: 'video',
        params: [
            { id: 'prompt', type: 'text', label: 'What to change…', default: '' },
            { id: 'resolution', type: 'size', label: 'Size', default: '' },
        ],
        lifecycle: 'persistent',
        description: 'Edit a clip with natural-language instructions.',
    },
    {
        key: 'replace-bg-video',
        label: 'Replace Background',
        iconKey: 'replaceBg',
        cardTypes: ['clip'],
        // CHANGE-IT CARDS (owner GO 2026-12-08): the timeline clip menu's "Change it" rows land this card wired to the shot.
        // Engine row = the GRID's whole video-to-video list (+ its your-GPU recipes, clip-tools cardGpuEngines); Make it =
        // the SAME video-to-video door Restyle uses (run-modifier BRIDGE_HANDLERS) — a new take on the shot.
        runState: 'byok',
        category: 'video',
        inputMedia: 'video',
        outputMedia: 'video',
        gridJob: 'video-to-video',
        gridAbility: 'background-video', // CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): only engines whose maker docs say they do this card's job
        capabilityCategory: 'video',
        params: [
            { id: 'prompt', type: 'text', label: 'New background…', default: '' },
            { id: 'resolution', type: 'size', label: 'Size', default: '' },
        ],
        lifecycle: 'persistent' /* CHANGE-CARDS-ONE-FACE 2026-12-09: keeps its results as versions */,
        description: 'Swap the background of a clip.',
    },
    {
        key: 'relight',
        label: 'Relight',
        iconKey: 'relight',
        cardTypes: ['clip'],
        // CHANGE-IT CARDS (owner GO 2026-12-08): the timeline clip menu's "Change it" rows land this card wired to the shot.
        // Engine row = the GRID's whole video-to-video list (+ its your-GPU recipes, clip-tools cardGpuEngines); Make it =
        // the SAME video-to-video door Restyle uses (run-modifier BRIDGE_HANDLERS) — a new take on the shot.
        runState: 'byok',
        category: 'video',
        inputMedia: 'video',
        outputMedia: 'video',
        gridJob: 'video-to-video',
        gridAbility: 'relight-video', // CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): only engines whose maker docs say they do this card's job
        capabilityCategory: 'video',
        params: [
            { id: 'prompt', type: 'text', label: 'The new light…', default: '' },
            { id: 'resolution', type: 'size', label: 'Size', default: '' },
        ],
        lifecycle: 'persistent' /* CHANGE-CARDS-ONE-FACE 2026-12-09: keeps its results as versions */,
        description: 'Change the lighting of a clip.',
    },
    {
        key: 'vfx',
        label: 'VFX',
        iconKey: 'vfx',
        cardTypes: ['clip'],
        // CHANGE-IT CARDS (owner GO 2026-12-08): the timeline clip menu's "Change it" rows land this card wired to the shot.
        // Engine row = the GRID's whole video-to-video list (+ its your-GPU recipes, clip-tools cardGpuEngines); Make it =
        // the SAME video-to-video door Restyle uses (run-modifier BRIDGE_HANDLERS) — a new take on the shot.
        runState: 'byok',
        category: 'video',
        inputMedia: 'video',
        outputMedia: 'video',
        gridJob: 'video-to-video',
        gridAbility: 'vfx-video', // CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): only engines whose maker docs say they do this card's job
        capabilityCategory: 'video',
        params: [
            { id: 'prompt', type: 'text', label: 'The effect…', default: '' },
            { id: 'resolution', type: 'size', label: 'Size', default: '' },
        ],
        lifecycle: 'persistent' /* CHANGE-CARDS-ONE-FACE 2026-12-09: keeps its results as versions */,
        description: 'Add visual effects to a clip.',
    },
    {
        key: 'motion-sync',
        label: 'Motion Sync',
        iconKey: 'motionSync',
        cardTypes: ['clip'],
        runState: 'soon',
        category: 'video',
        lifecycle: 'ephemeral',
        description: 'Synchronize character motion to a reference.',
        capability: 'motion-control',
    },
    {
        key: 'replace-char',
        label: 'Replace Character',
        iconKey: 'replaceChar',
        cardTypes: ['clip'],
        runState: 'byok',
        category: 'video',
        inputMedia: 'video',
        outputMedia: 'video',
        lifecycle: 'persistent' /* CHANGE-CARDS-ONE-FACE 2026-12-09: keeps its results as versions */,
        engine: 'LTX-2.3 Reimagine (local ComfyUI) / Akool / Runway',
        description: 'Swap a character in a clip, keeping the original performance.',
        // No single Bridge capability covers every one of Akool/Runway/local-ComfyUI;
        // 'video' category (ANY wired video key) + the local-GPU override below (comfyUrl
        // is never key-gated, same as LOCAL_TOOLS) keeps today's three real entry points.
        capabilityCategory: 'video',
        // VIDEO-GRID (2026-11-11): the Engine row + the card line read the grid's performance-transfer cells
        // (THE video decider) — the same cells the AD's Replace Character card names.
        gridJob: 'video-to-video',
        gridAbility: 'performance-transfer',
        params: [
            { id: 'prompt', type: 'text', label: 'Replace with…', default: '' },
            { id: 'characterImageKey', type: 'picture', label: 'Character', default: '' },
            // '720p' stays the stored default: the AD's runPictureToolCard checks it against its own 480p/720p/1080p list
            // (assistant-director, not this card's file). The card SHOWS the real pixels the decider makes for it.
            { id: 'resolution', type: 'size', label: 'Size', default: '720p' },
        ],
    },
    {
        key: 'extend-video',
        label: 'Extend Video',
        iconKey: 'extendVideo',
        cardTypes: ['clip'],
        runState: 'soon',
        category: 'video',
        lifecycle: 'ephemeral',
        engine: 'Luma Ray3.2',
        description: 'Extend a clip forward or backward in time.',
        capability: 'extend-video',
        // TOOLS-M2: the Engine row reads toolEngines('extend', ctx) — never this hand-written
        // `engine` string above. Still `runState: 'soon'` (no execution wired) — the grid list
        // is shown so the picker is honest about what WOULD be offered the day Make it ships.
        gridJob: 'extend',
    },
    {
        key: 'restyle',
        label: 'Restyle',
        iconKey: 'restyle',
        cardTypes: ['clip'],
        runState: 'byok',
        category: 'video',
        inputMedia: 'video',
        outputMedia: 'video',
        lifecycle: 'persistent' /* CHANGE-CARDS-ONE-FACE 2026-12-09: keeps its results as versions */,
        engine: 'LTX-2.3 Reimagine (local ComfyUI) / Luma / Runway',
        description: 'Apply a new visual style to a clip.',
        // Same mixed-coverage reasoning as replace-char above.
        capabilityCategory: 'video',
        // TOOLS-M2: the Engine row reads toolEngines('video-to-video', ctx) — never this
        // hand-written `engine` string above. 'video-to-video' is the closest real GRID job
        // for a plain restyle (TOOLS-GRID.md). CHANGE-CARDS-SETTINGS (2026-12-09): no longer the WHOLE list — only the
        // models whose own `capabilities` carry 'restyle-video' (their maker docs say restyle).
        gridJob: 'video-to-video',
        gridAbility: 'restyle-video', // CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): only engines whose maker docs say they do this card's job
        params: [
            { id: 'prompt', type: 'text', label: 'Restyle into…', default: '' },
            { id: 'resolution', type: 'size', label: 'Size', default: '' },
        ],
    },
    {
        key: 'performance-reimagine',
        label: 'Performance Reimagination',
        iconKey: 'perfReimagine',
        cardTypes: ['clip'],
        // HELD at 'soon' — not testable until it opens as a POP-UP power window (not the
        // current inline node body). Flip to 'byok' only after the pop-up + the paid GATE.
        runState: 'byok',
        category: 'video',
        inputMedia: 'video',
        outputMedia: 'video',
        lifecycle: 'persistent' /* CHANGE-CARDS-ONE-FACE 2026-12-09: keeps its results as versions */,
        engine: 'Luma Ray 3.2 (video_edit)',
        description: 'Reimagine a performance clip — new world, wardrobe, and look, while preserving the original performance.',
        // The sole proven Bridge entry is luma-ray ('performance-transfer'); the legacy
        // perf-transfer-router also reaches Runway/Kling/fal engines directly. Gate on the
        // 'video' category so holders of any of those keys aren't newly locked out — the
        // specific-engine pill picker (PerfReimagineBody) still grays per-engine via the Bridge.
        capabilityCategory: 'video',
        // TOOLS-M2 (documentation/test parity only — PerfReimagineBody.tsx already reads the
        // grid directly via its own recastPills(toolEngines('video-to-video', ctx, {ability:
        // 'performance-transfer'})), not through ToolParamBody's generic GridEngineRow, because
        // Recast needs the two-step character-slot UI). Kept here so this card's documented
        // job/ability matches what it actually calls — never two different hand-kept truths.
        gridJob: 'video-to-video',
        gridAbility: 'reimagine-performance', // CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): only engines whose maker docs say they do this card's job (never LivePortrait — face only)
        params: [
            { id: 'prompt', type: 'text', label: 'Reimagine into…', default: '' },
            // CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): Luma Ray 3.2's Preservation / Pose / Depth / Normals / Trajectory /
            // Face / HDR / EXR rows (were `onlyFor: 'luma-ray'` here) now live ONCE on Luma's manifest (luma-ray.ts
            // cardSettings, its own video.edit.* names) — the card draws the PICKED engine's own list.
            { id: 'resolution', type: 'size', label: 'Size', default: '' },
        ],
    },
    {
        key: 'speed-ramp',
        label: 'Speed Ramp',
        iconKey: 'speedRamp',
        cardTypes: ['clip'],
        runState: 'soon',
        category: 'video',
        lifecycle: 'ephemeral',
        description: 'Smooth slow-mo or speed-up with optical flow interpolation.',
        // No Bridge capability for this yet; soon anyway.
    },
    {
        key: 'stabilize',
        label: 'Stabilize',
        iconKey: 'stabilize',
        cardTypes: ['clip'],
        runState: 'soon',
        category: 'video',
        lifecycle: 'ephemeral',
        description: 'Remove camera shake — warp stabilization for handheld clips.',
        // No Bridge capability for this yet; soon anyway.
    },
    // ── 3D Blocking (WO-004) ──
    {
        key: 'blocking',
        label: '3D Blocking',
        iconKey: 'blocking',
        parked: 'Parked (owner 2026-11-08): our gray-box version was not good enough; a market camera-path tool replaces it later.',
        cardTypes: ['still', 'clip'],
        runState: 'byok',
        category: 'video',
        lifecycle: 'persistent',
        engine: 'Seedance 2.0 (video-conditioning via fal)',
        description: 'Block actors + set the camera in 3D → export a gray-box conditioning video → Seedance renders the final shot.',
        capability: 'video-conditioning',
        params: [],
    },
];

/* ═══════════════════════════════════════════════════════════════════════
   AUDIO tools (audio → audio, or generate audio)
   All marked 'soon' until the audio pipeline is wired.
   ═══════════════════════════════════════════════════════════════════════ */

const AUDIO_TOOLS: ToolDef[] = [
    {
        key: 'lip-sync',
        label: 'Lip-Sync',
        iconKey: 'lipSync',
        cardTypes: ['clip'],
        runState: 'soon',
        category: 'audio',
        lifecycle: 'ephemeral',
        description: 'Sync lip movement to audio or text.',
        capability: 'lipsync',
    },
    {
        key: 'tts',
        label: 'Text to Speech',
        iconKey: 'tts',
        cardTypes: ['still', 'clip'],
        runState: 'soon',
        category: 'audio',
        lifecycle: 'persistent',
        engine: 'ElevenLabs / Google TTS',
        description: 'Generate narration or dialogue from text.',
        capability: 'text-to-speech',
    },
    {
        key: 'voice-clone',
        label: 'Voice Clone',
        iconKey: 'voiceClone',
        cardTypes: ['still', 'clip'],
        runState: 'soon',
        category: 'audio',
        lifecycle: 'persistent',
        engine: 'ElevenLabs Voice Lab',
        description: 'Clone a voice from a reference sample for consistent VO.',
        capability: 'voice-clone',
    },
    {
        key: 'sfx-gen',
        label: 'SFX Generate',
        iconKey: 'addSfx',
        cardTypes: ['still', 'clip'],
        runState: 'byok',
        category: 'audio',
        outputMedia: 'audio',
        lifecycle: 'persistent',
        engine: 'LTX-2.3 text→audio (local ComfyUI) / ElevenLabs SFX',
        description: 'Generate sound effects from a text description.',
        capability: 'sound-effects',
        params: [
            { id: 'prompt', type: 'text', label: 'Sound of…', default: '' },
            { id: 'durationSec', type: 'slider', label: 'Seconds', min: 1, max: 22, step: 1, default: 5 },
        ],
    },
    {
        key: 'music-gen',
        label: 'Music Generate',
        iconKey: 'musicGen',
        cardTypes: ['still', 'clip'],
        runState: 'byok',
        category: 'audio',
        outputMedia: 'audio',
        lifecycle: 'persistent',
        engine: 'LTX-2.3 text→audio (local ComfyUI) / Suno',
        description: 'Generate background music or score from a description.',
        capability: 'music-generation',
        params: [
            { id: 'prompt', type: 'text', label: 'Music like…', default: '' },
            { id: 'genre', type: 'text', label: 'Genre', default: '' },
            { id: 'durationSec', type: 'slider', label: 'Seconds', min: 5, max: 60, step: 5, default: 15 },
        ],
    },
    {
        key: 'audio-clean',
        label: 'Audio Clean',
        iconKey: 'audioClean',
        cardTypes: ['clip'],
        runState: 'soon',
        category: 'audio',
        lifecycle: 'ephemeral',
        description: 'Remove noise, hum, or wind — dialogue isolation.',
        // No Bridge capability for audio cleanup yet; soon anyway.
    },
];

/* ═══════════════════════════════════════════════════════════════════════
   Exports
   ═══════════════════════════════════════════════════════════════════════ */

/** The full tool catalog — every row the dropdown can show. */
export const TOOLS: ToolDef[] = [...STILL_TOOLS, ...CLIP_TOOLS, ...AUDIO_TOOLS];

/* ── Story Town: menu buckets — group the tool dropdown by verb (add-tools menu) ── */
export type ToolBucket = 'New take' | 'Fix' | 'Frame' | 'Motion' | 'Change' | 'Direct' | 'Sound';
/** Per-card-type grouping: a still card sees New take/Fix/Frame/Direct, a clip sees
 *  Fix/Motion/Change. Empty groups render nothing, so each card type gets a balanced
 *  menu instead of one lopsided slice of a shared bucket set.
 *  `to-video` and `step-inside` are PINNED in the palette — deliberately unbucketed. */
export const TOOL_BUCKET: Record<string, ToolBucket> = {
    // New take — start over from this frame
    'recreate': 'New take', 'variation': 'New take', 'restyle-image': 'New take',
    // Fix — clean up what's there (stills + clips)
    'skin': 'Fix', 'upscale': 'Fix', 'edit': 'Fix', 'color-grade': 'Fix', 'inpaint': 'Fix',
    'stabilize': 'Fix', 'speed-ramp': 'Fix', 'edit-video': 'Fix',
    // Frame — reshape the frame itself
    'crop': 'Frame', 'expand': 'Frame', 'coverage': 'Frame', 'remove-bg': 'Frame', 'depth-map': 'Frame',
    // Motion — how it moves
    'motion': 'Motion', 'motion-sync': 'Motion', 'performance-reimagine': 'Motion',
    'blocking': 'Motion', 'extend-video': 'Motion',
    // Change — swap what's in the shot
    'replace-char': 'Change', 'replace-bg-video': 'Change', 'relight': 'Change', 'vfx': 'Change', 'restyle': 'Change',
    // Direct — steer the generation
    'prompt': 'Direct', 'emotion': 'Direct',
    // Sound
    'lip-sync': 'Sound', 'tts': 'Sound', 'voice-clone': 'Sound', 'sfx-gen': 'Sound',
    'music-gen': 'Sound', 'audio-clean': 'Sound',
};
/**
 * Tools pinned above the groups in BOTH menus — they open a workspace rather than
 * applying an operation, so they are not bucketed. Every menu that renders buckets
 * MUST exclude these, or bucketForTool's fallback files them under 'Fix'.
 */
export const PINNED_TOOL_KEYS = ['to-video', 'step-inside'];

export const BUCKET_ORDER: ToolBucket[] = ['New take', 'Fix', 'Frame', 'Motion', 'Change', 'Direct', 'Sound'];
/** Bucket for a tool key; unmapped tools fall into Fix. */
export function bucketForTool(key: string): ToolBucket { return TOOL_BUCKET[key] ?? 'Fix'; }


/** Lookup by key for quick access. */
export const TOOL_BY_KEY: Record<string, ToolDef> = Object.fromEntries(
    TOOLS.map(t => [t.key, t]),
);

/* ── Story Town: tool key → node kind. ONE map, derived from the manifest. ──
 * ponytail: this used to be three hand-written copies (MuybridgeNodeGraph,
 * muybridge-node-factory, MuybridgeModifierNode). They drifted: 'replace-bg' was
 * renamed 'replace-bg-video' in the manifest and only the copies kept the old key,
 * so Replace Background — and every tool added since (performance-reimagine,
 * blocking, the audio generators, remove-bg, inpaint, depth-map, colour-grade) —
 * fell through the `|| 'reframe'` default and spawned an IMAGE node with
 * image-in / reframed-out handles. Category already says which kind a tool is;
 * read it instead of restating it. */
export type ToolNodeKind = 'prompt' | 'emotion' | 'fx' | 'transition' | 'reframe';
/** Keys that don't follow "category decides": the two prompt shapers and the two
 *  tools that carry a whole shot forward on sequence-in / sequence-out. */
const KIND_OVERRIDES: Record<string, ToolNodeKind> = {
    prompt: 'prompt',
    emotion: 'emotion',
    motion: 'transition',
    'extend-video': 'transition',
    'replace-bg': 'fx',   // legacy key: persisted nodes predate the -video rename
};
export function nodeKindForTool(key: string): ToolNodeKind {
    const override = KIND_OVERRIDES[key];
    if (override) return override;
    const tool = TOOL_BY_KEY[key];
    if (!tool) return 'reframe';
    // image tools take an image and hand one back; video and audio tools run on a clip.
    return tool.category === 'image' ? 'reframe' : 'fx';
}

/** Filter tools for a card type. No type (disconnected) → all tools.
 *  labOnly tools never appear in the dial — they live as modes in a Lab node. */
export function toolsForCardType(cardType?: 'still' | 'clip' | null): ToolDef[] {
    const visible = TOOLS.filter(t => !t.labOnly && !t.parked);
    if (!cardType) return visible;
    return visible.filter(t => t.cardTypes.includes(cardType));
}

/** Filter tools by category. */
export function toolsForCategory(cat: ToolCategory): ToolDef[] {
    return TOOLS.filter(t => t.category === cat);
}

/* ═══════════════════════════════════════════════════════════════════════
   BRIDGE-S5b: key-awareness via the Studio Bridge — the ONE answer to
   "what can my keys run" lives in key-access.ts, derived from the
   manifests. Never a hand key list here.
   ═══════════════════════════════════════════════════════════════════════ */

import type { UserProviderConfig } from '@/lib/providerStore';
import { buildKeyBag, type KeyBag } from '@/lib/ai/key-bag';
import { canReach, canRunCategory, missingKeyMessage } from '@/lib/studio-bridge/key-access';
import { encodeComfyKey } from '@/lib/studio-bridge/comfy-auth';
import { getCachedComfyReachable, kickoffComfyReachabilityProbe } from '@/lib/studio-bridge/comfy-reachability';

/** Tool availability — three UI states. */
export type ToolAvailability = 'available' | 'needs-key' | 'soon';

/** Tools whose local-GPU (ComfyUI) path is a real, free entry point that the Bridge
 *  can't statically see yet (comfyUIManifest only advertises 'text-to-image' in-code;
 *  its real capability set is discovered async — see comfyui.ts). Same spirit as
 *  LOCAL_TOOLS: a local engine is never key-gated. */
const COMFY_LOCAL_TOOL_KEYS = new Set(['replace-char', 'restyle', 'sfx-gen', 'music-gen', 'edit-video', 'replace-bg-video', 'relight', 'vfx']);

function keysToBag(keys: UserProviderConfig): KeyBag {
    return buildKeyBag(keys as unknown as Record<string, string | undefined>);
}

/**
 * Check if a tool has the key(s) it needs, via the Studio Bridge.
 * No capability/capabilityCategory = always available (client/shaper tools, or
 * tools whose engine isn't wired into the Bridge yet — those stay 'soon').
 */
export function isToolKeyAvailable(
    tool: ToolDef,
    keys: UserProviderConfig,
): boolean {
    // GPU-APP-FIXES: open only when the GPU really ANSWERED /system_stats (with its token) — never because an
    // address is typed. The probe is cached + debounced; the first look says "not yet" (no false green).
    if (keys.comfyUrl && keys.comfyUrl.trim().length > 0 && COMFY_LOCAL_TOOL_KEYS.has(tool.key)) {
        const comfyKey = encodeComfyKey(keys.comfyUrl, keys.comfyToken);
        kickoffComfyReachabilityProbe(comfyKey);
        if (getCachedComfyReachable(comfyKey)) return true;
    }
    if (!tool.capability && !tool.capabilityCategory) return true;
    const bag = keysToBag(keys);
    if (tool.capabilityCategory && canRunCategory(tool.capabilityCategory, bag)) return true;
    const caps = Array.isArray(tool.capability) ? tool.capability : tool.capability ? [tool.capability] : [];
    // Picked = runs: a tool whose keyed engines are only not-yet-test-run stays open (its card's picker says so).
    return caps.some(c => canReach(c, bag));
}

/**
 * Resolve a tool's availability state given the user's keys.
 * soon → 'soon' (engine not wired, regardless of keys)
 * client/shaper → 'available' (no key needed)
 * byok + key present → 'available'
 * byok + key missing → 'needs-key'
 */
export function getToolAvailability(
    tool: ToolDef,
    keys: UserProviderConfig,
): ToolAvailability {
    if (tool.runState === 'soon') return 'soon';
    if (tool.runState === 'client' || tool.runState === 'shaper') return 'available';
    // byok
    return isToolKeyAvailable(tool, keys) ? 'available' : 'needs-key';
}

/**
 * Human hint for a locked tool, sourced from the Bridge's missingKeyMessage —
 * never a hand key list. Local-GPU tools (COMFY_LOCAL_TOOL_KEYS) are available
 * without a key so this is only ever called when the Bridge genuinely has
 * nothing that runs for this tool's capability(ies).
 */
export function needsKeyHint(tool: ToolDef, keys: UserProviderConfig): string {
    const bag = keysToBag(keys);
    const caps = Array.isArray(tool.capability) ? tool.capability : tool.capability ? [tool.capability] : [];
    if (caps.length > 0) {
        const msg = caps.map(c => missingKeyMessage(c, bag)).find(m => m.length > 0);
        if (msg) return `${msg} — click to open Settings`;
    }
    return 'Needs an API key — click to open Settings';
}
