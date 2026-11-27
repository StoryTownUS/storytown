/* ─── Story Town — Prompt Router ─── */
/* Decides HOW to generate each image based on available references  */
/* and provider capabilities. Sits between Prompt Compiler and       */
/* Image Generator.                                                  */

import { pipelineStart, pipelineDone, pipelineError } from '@/lib/pipeline-bus';

// ── Workflow Types ──

/** The image generation workflow to use */
export type ImageWorkflow =
    | 'generate'      // Text-only (bible hero images — first generation)
    | 'fusion'        // Multi-ref + text (FALLBACK — keep for backwards compat)
    | 'img2img'       // Single ref transform (angle variants, style transfer)
    | 'inpaint'       // Mask-based edit of existing image (fix face, change prop)
    | 'composite'     // Place character INTO location (storyboard default)
    | 'subject-ref'   // Identity-preserving generation (new angle from hero)
    | 'outpaint';     // Extend image borders (wider establishing shots)

/** What the router returns — everything the Image Generator needs */
export interface RoutedRequest {
    workflow: ImageWorkflow;

    /** The text prompt (may be modified for the workflow) */
    prompt: string;

    /** Reference images to include (for fusion/img2img) */
    referenceImages: ReferenceImagePayload[];

    /** Why this workflow was chosen (for debugger inspection) */
    reasoning: string;

    /** Provider-specific hints */
    hints: {
        /** For fusion: instruction prefix to prepend */
        fusionInstruction?: string;
        /** For img2img: strength/influence of the ref (0-1) */
        img2imgStrength?: number;
        /** For inpaint/composite: the base image to edit */
        baseImage?: string;
        /** For inpaint/composite: the mask (white = edit region) */
        maskDataUrl?: string;
        /** For outpaint: direction(s) to extend */
        outpaintDirection?: ('left' | 'right' | 'up' | 'down')[];
        /** For subject-ref: the identity reference image */
        identityRef?: string;
        /** For composite: where to place each character (drives auto-mask) */
        characterPlacements?: import('@/lib/agents/types').CharacterPlacement[];
    };
}

export interface ReferenceImagePayload {
    type: 'character' | 'location' | 'object' | 'scene';
    label: string;
    dataUrl: string;
}

// ── Provider Capabilities ──

export interface ProviderCapability {
    generate: boolean;      // Text-to-image
    fusion: boolean;        // Multi-ref + text
    img2img: boolean;       // Single ref transform
    inpaint: boolean;       // Mask-based editing
    outpaint: boolean;      // Border extension
    composite: boolean;     // Character-into-location (mask + ref + base image)
    subjectRef: boolean;    // Identity-preserving generation
    maxRefs: number;
}

/**
 * What each provider can actually do.
 * This is the source of truth for routing decisions.
 */
const PROVIDER_CAPABILITIES: Record<string, ProviderCapability> = {
    'nano-banana': {
        generate: true,
        fusion: true,        // Gemini generateContent with inline_data
        img2img: false,
        inpaint: true,       // Gemini Edit already supports mask + image + prompt
        outpaint: true,      // Gemini supports generative expand
        composite: true,     // mask location + inpaint character = compositing
        subjectRef: true,    // ref image → new scene via generateContent
        maxRefs: 4,
    },
    'google': {
        generate: true,
        fusion: false,
        img2img: false,
        inpaint: false,
        outpaint: false,
        composite: false,
        subjectRef: false,
        maxRefs: 0,
    },
    'openai': {
        generate: true,
        fusion: false,
        img2img: false,
        inpaint: true,       // GPT Image supports mask-based editing
        outpaint: true,      // GPT Image supports canvas expand
        composite: true,     // mask + ref + base image
        subjectRef: true,    // multi-image input preserves identity
        maxRefs: 4,
    },
    'replicate': {
        generate: true,
        fusion: false,
        img2img: true,
        inpaint: false,      // Depends on model — keep false for now
        outpaint: false,
        composite: false,
        subjectRef: false,
        maxRefs: 1,
    },
    'kling': {
        generate: true,
        fusion: false,
        img2img: true,
        inpaint: false,
        outpaint: false,
        composite: false,
        subjectRef: true,    // Kling has face reference for identity
        maxRefs: 1,
    },
    'siliconflow': {
        generate: true,
        fusion: false,
        img2img: false,
        inpaint: false,
        outpaint: false,
        composite: false,
        subjectRef: false,
        maxRefs: 0,
    },
    'comfyui': {
        generate: true,
        fusion: true,
        img2img: true,
        inpaint: true,       // ComfyUI can do anything with workflows
        outpaint: true,
        composite: true,
        subjectRef: true,
        maxRefs: 8,
    },
    'flux-kontext': {
        generate: true,
        fusion: false,
        img2img: false,
        inpaint: false,
        outpaint: false,
        composite: true,     // Dual-image endpoint — character + location = composite
        subjectRef: true,    // Identity-preserving via input_image reference
        maxRefs: 8,          // FLUX.2 Pro supports up to 8 input images via API
    },
    'fal-nano-banana': {
        generate: true,
        fusion: false,
        img2img: false,
        inpaint: false,
        outpaint: false,
        composite: true,     // fal-ai/gemini-3-pro-image-preview/edit — image_urls
        subjectRef: true,    // Identity-preserving via image_urls reference
        maxRefs: 4,          // Gemini edit supports multiple image_urls
    },
};

// ── Shot Classification ──

export interface ShotContext {
    /** The compiled prompt text */
    prompt: string;
    /** Selected provider ID */
    provider: string;
    /** Available reference images (from bibles + user uploads) */
    availableRefs: ReferenceImagePayload[];
    /** Does this shot feature a named character from the bibles? */
    hasNamedCharacter: boolean;
    /** Does this shot use a specific location from the bibles? */
    hasNamedLocation: boolean;
    /** For inpaint/composite: existing image to edit */
    existingImage?: string;
    /** For inpaint: user-drawn mask (white = edit region) */
    mask?: string;
    /** Pipeline stage hint for routing decisions */
    stage?: 'bible-hero' | 'bible-angle' | 'storyboard-shot' | 'storyboard-edit' | 'establishing';
    /** Resolved character placements for auto-mask generation */
    characterPlacements?: import('@/lib/agents/types').CharacterPlacement[];
}

/**
 * Classify what kind of generation this shot needs.
 */
function classifyShot(ctx: ShotContext): {
    needsRefs: boolean;
    refTypes: string[];
    reason: string;
} {
    const refTypes: string[] = [];
    const reasons: string[] = [];

    // Character consistency is the #1 priority
    if (ctx.hasNamedCharacter) {
        const charRefs = ctx.availableRefs.filter(r => r.type === 'character');
        if (charRefs.length > 0) {
            refTypes.push('character');
            reasons.push(`Named character with ${charRefs.length} ref(s)`);
        }
    }

    // Location consistency
    if (ctx.hasNamedLocation) {
        const locRefs = ctx.availableRefs.filter(r => r.type === 'location');
        if (locRefs.length > 0) {
            refTypes.push('location');
            reasons.push(`Named location with ${locRefs.length} ref(s)`);
        }
    }

    // Scene refs (from previous shots for continuity)
    const sceneRefs = ctx.availableRefs.filter(r => r.type === 'scene');
    if (sceneRefs.length > 0) {
        refTypes.push('scene');
        reasons.push(`Scene continuity ref`);
    }

    // Object refs
    const objRefs = ctx.availableRefs.filter(r => r.type === 'object');
    if (objRefs.length > 0) {
        refTypes.push('object');
        reasons.push(`Object ref(s)`);
    }

    return {
        needsRefs: refTypes.length > 0,
        refTypes,
        reason: reasons.length > 0
            ? reasons.join('; ')
            : 'No reference images available — text-only generation',
    };
}

/**
 * Select the best workflow for this provider + shot combination.
 * Priority-based routing: mask → composite → subject-ref → outpaint → generate → fusion → img2img
 */
function selectWorkflow(
    provider: string,
    classification: ReturnType<typeof classifyShot>,
    refCount: number,
    ctx: ShotContext,
): { workflow: ImageWorkflow; reasoning: string } {
    const caps = PROVIDER_CAPABILITIES[provider];

    // Unknown provider → fallback to text-only
    if (!caps) {
        return {
            workflow: 'generate',
            reasoning: `Unknown provider "${provider}" — falling back to text-only`,
        };
    }

    // ── Priority 1: User provided a mask → inpaint ──
    if (ctx.mask && ctx.existingImage && caps.inpaint) {
        return {
            workflow: 'inpaint',
            reasoning: `User provided mask + existing image → inpaint edit via "${provider}"`,
        };
    }

    // ── Priority 2: Storyboard shot with character ref → ALWAYS composite ──
    // TEXT-TO-IMAGE ALWAYS REIMAGINES FACES. Composite is the only way to
    // preserve character identity. Location ref is bonus context when available.
    if (
        ctx.stage === 'storyboard-shot' &&
        classification.refTypes.includes('character') &&
        caps.composite
    ) {
        const hasLoc = classification.refTypes.includes('location');
        return {
            workflow: 'composite',
            reasoning: `Storyboard shot with character ref${hasLoc ? ' + location ref' : ' (no location ref — char-only composite)'} → composite to preserve identity via "${provider}"`,
        };
    }

    // ── Priority 3: Bible angle variant → subject-ref ──
    if (ctx.stage === 'bible-angle' && caps.subjectRef) {
        return {
            workflow: 'subject-ref',
            reasoning: `Bible angle variant → subject-ref (preserve identity, change angle) via "${provider}"`,
        };
    }

    // ── Priority 4: Establishing shot needing wider frame → outpaint ──
    if (ctx.stage === 'establishing' && ctx.existingImage && caps.outpaint) {
        return {
            workflow: 'outpaint',
            reasoning: `Establishing shot with existing image → outpaint (extend borders) via "${provider}"`,
        };
    }

    // ── Priority 5: Storyboard edit with existing image but no mask → inpaint suggestion ──
    if (ctx.stage === 'storyboard-edit' && ctx.existingImage && caps.inpaint) {
        return {
            workflow: 'inpaint',
            reasoning: `Storyboard edit with existing image → inpaint (targeted fix) via "${provider}". Consider prompting user for mask.`,
        };
    }

    // ── Priority 6: No refs needed → text-to-image ──
    if (!classification.needsRefs || refCount === 0) {
        return {
            workflow: 'generate',
            reasoning: `No reference images needed: ${classification.reason}`,
        };
    }

    // ── Priority 7: Has refs, provider supports fusion → fusion (legacy fallback) ──
    if (caps.fusion && refCount <= caps.maxRefs) {
        return {
            workflow: 'fusion',
            reasoning: `Using multi-image fusion: ${classification.reason}. Provider "${provider}" supports fusion with up to ${caps.maxRefs} refs.`,
        };
    }

    // ── Priority 8: Has refs, provider supports img2img → img2img ──
    if (caps.img2img && refCount >= 1) {
        return {
            workflow: 'img2img',
            reasoning: `Using img2img: ${classification.reason}. Provider "${provider}" supports img2img (using primary ref).`,
        };
    }

    // ── Priority 9: Nothing works → text-only with enriched prompt ──
    return {
        workflow: 'generate',
        reasoning: `Provider "${provider}" doesn't support ref images — enriching text prompt with descriptions instead. ${classification.reason}`,
    };
}

// ── Main Router ──

/**
 * Route a prompt to the correct image generation workflow.
 *
 * Call this BEFORE calling generateImage(). It decides:
 *   1. Whether to include reference images
 *   2. Which workflow to use (generate/fusion/img2img/inpaint/composite/subject-ref/outpaint)
 *   3. How to structure the request for the selected provider
 */
export function routePrompt(ctx: ShotContext): RoutedRequest {
    const t0 = performance.now();

    pipelineStart('prompt-router', 'Prompt Router', {
        provider: ctx.provider,
        refCount: ctx.availableRefs.length,
        hasNamedCharacter: ctx.hasNamedCharacter,
        hasNamedLocation: ctx.hasNamedLocation,
        stage: ctx.stage,
    });

    try {
        // Step 1: Classify what this shot needs
        const classification = classifyShot(ctx);

        // Step 2: Filter refs to only the types we need
        const relevantRefs = ctx.availableRefs.filter(r =>
            classification.refTypes.includes(r.type)
        );

        // Step 3: Select the workflow
        const { workflow, reasoning } = selectWorkflow(
            ctx.provider,
            classification,
            relevantRefs.length,
            ctx,
        );

        // Step 4: Build the routed request
        const caps = PROVIDER_CAPABILITIES[ctx.provider];
        const maxRefs = caps?.maxRefs || 0;

        // Trim refs to provider limit (prioritize characters > scenes > locations > objects)
        const prioritizedRefs = prioritizeRefs(relevantRefs, maxRefs);

        const result: RoutedRequest = {
            workflow,
            prompt: ctx.prompt,
            referenceImages: workflow === 'generate' ? [] : prioritizedRefs,
            reasoning,
            hints: {},
        };

        // Add workflow-specific hints
        if (workflow === 'fusion') {
            result.hints.fusionInstruction = buildFusionInstruction(prioritizedRefs);
        } else if (workflow === 'img2img') {
            result.hints.img2imgStrength = 0.65; // Moderate influence — preserve ref but allow creativity
        } else if (workflow === 'inpaint' || workflow === 'composite') {
            result.hints.baseImage = ctx.existingImage;
            result.hints.maskDataUrl = ctx.mask;
            // For composite: pass placements so image generator can auto-mask
            if (workflow === 'composite' && ctx.characterPlacements?.length) {
                result.hints.characterPlacements = ctx.characterPlacements;
            }
        } else if (workflow === 'outpaint') {
            result.hints.baseImage = ctx.existingImage;
            result.hints.outpaintDirection = ['left', 'right']; // default: extend horizontally
        } else if (workflow === 'subject-ref') {
            const charRef = prioritizedRefs.find(r => r.type === 'character');
            result.hints.identityRef = charRef?.dataUrl;
            result.hints.img2imgStrength = 0.7; // Higher — preserve identity strongly
        }

        const durationMs = Math.round(performance.now() - t0);

        pipelineDone('prompt-router', 'Prompt Router', {
            output: {
                workflow,
                refsSent: prioritizedRefs.length,
                refTypes: prioritizedRefs.map(r => r.type),
                reasoning,
            },
            durationMs,
            promptSnapshot: ctx.prompt,
        });

        return result;
    } catch (err) {
        const msg = err instanceof Error ? err.message : 'Prompt routing failed';
        pipelineError('prompt-router', 'Prompt Router', msg);
        throw err;
    }
}

// ── Helpers ──

/**
 * Prioritize reference images: characters first (consistency is king),
 * then scenes, then locations, then objects.
 */
function prioritizeRefs(
    refs: ReferenceImagePayload[],
    maxRefs: number,
): ReferenceImagePayload[] {
    if (refs.length <= maxRefs) return refs;

    const priority: Record<string, number> = {
        character: 0,
        scene: 1,
        location: 2,
        object: 3,
    };

    const sorted = [...refs].sort(
        (a, b) => (priority[a.type] ?? 99) - (priority[b.type] ?? 99)
    );

    return sorted.slice(0, maxRefs);
}

/**
 * Build fusion instruction text that tells the model how to use the reference images.
 * This gets prepended to the prompt for fusion workflows.
 */
function buildFusionInstruction(refs: ReferenceImagePayload[]): string {
    const parts: string[] = [];

    const charRefs = refs.filter(r => r.type === 'character');
    const locRefs = refs.filter(r => r.type === 'location');
    const sceneRefs = refs.filter(r => r.type === 'scene');
    const objRefs = refs.filter(r => r.type === 'object');

    if (charRefs.length > 0) {
        parts.push(
            `CRITICAL — CHARACTER REFERENCE: You MUST reproduce the EXACT same person shown in the reference photo(s). ` +
            `Match their face, skin tone, age, hairstyle, hair color, body type, and clothing EXACTLY. ` +
            `Do NOT change, reinterpret, or "improve" any aspect of their appearance.`
        );
    }

    if (locRefs.length > 0) {
        parts.push(
            `LOCATION REFERENCE: Match the real-world architecture, setting, colors, and environmental details shown in the reference photo EXACTLY.`
        );
    }

    if (sceneRefs.length > 0) {
        parts.push(
            `SCENE CONTINUITY REFERENCE: Preserve all characters' appearance, positions, clothing, and the background from the reference. Only the camera angle changes.`
        );
    }

    if (objRefs.length > 0) {
        parts.push(
            `OBJECT REFERENCE: Match the featured object's design, colors, shape, and details shown in the reference photo EXACTLY.`
        );
    }

    return parts.join(' ');
}

/**
 * Get the capabilities of a provider (for external inspection).
 */
export function getProviderCapabilities(provider: string): ProviderCapability | null {
    return PROVIDER_CAPABILITIES[provider] || null;
}

/**
 * Check if a provider supports a specific workflow.
 */
export function providerSupports(provider: string, workflow: ImageWorkflow): boolean {
    const caps = PROVIDER_CAPABILITIES[provider];
    if (!caps) return workflow === 'generate';

    const workflowToCapKey: Record<ImageWorkflow, keyof ProviderCapability> = {
        'generate': 'generate',
        'fusion': 'fusion',
        'img2img': 'img2img',
        'inpaint': 'inpaint',
        'composite': 'composite',
        'subject-ref': 'subjectRef',
        'outpaint': 'outpaint',
    };

    const key = workflowToCapKey[workflow];
    return key === 'maxRefs' ? false : Boolean(caps[key]);
}
