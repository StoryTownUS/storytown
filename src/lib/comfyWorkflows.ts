/* ─── Story Town — ComfyUI Workflow Templates ─── */
/* Locked workflow JSONs that define the image generation pipeline.
   Users never see or edit these — they're the "cinematographer" of the system. */

// ─── Types ───

export interface ComfyWorkflowTemplate {
    id: string;
    name: string;
    description: string;
    /** The ComfyUI workflow in API format (node graph as JSON) */
    workflow: Record<string, ComfyNode>;
    /** Which node ID receives the positive prompt */
    positivePromptNodeId: string;
    /** Which node ID receives the negative prompt */
    negativePromptNodeId: string;
    /** Which node ID controls the image dimensions */
    latentImageNodeId: string;
}

export interface ComfyNode {
    class_type: string;
    inputs: Record<string, unknown>;
}

// ─── Locked Prompt Components ───

const STYLE_PREFIX = 'masterpiece, best quality, RAW photo,';
const QUALITY_SUFFIX = '8k uhd, high resolution, sharp focus, intricate details, realistic lighting, natural skin texture, cinematic composition, depth of field';
const LOCKED_NEGATIVE = 'text, watermark, signature, logo, blurry, out of focus, low quality, lowres, jpeg artifacts, distorted, deformed, ugly, disfigured, extra fingers, mutated hands, poorly drawn face, bad anatomy, bad proportions, cartoon, illustration, painting, drawing, anime, sketch, 3d render, cgi, stock photo watermark, oversaturated, underexposed';

// ─── Platform → Resolution Mapping ───

// SDXL-class models are trained at ~1 megapixel — generating below native
// resolution produces soft, error-prone images. These are the SDXL-native
// sizes per aspect ratio (≈1MP, multiples of 64).
const PLATFORM_SIZES: Record<string, { width: number; height: number }> = {
    '9:16': { width: 768, height: 1344 },   // IG Reels, TikTok, Shorts
    '16:9': { width: 1344, height: 768 },   // YouTube, TV
    '1:1': { width: 1024, height: 1024 },   // Instagram feed, Facebook
    '4:3': { width: 1152, height: 896 },    // Presentations
    '2.39:1': { width: 1536, height: 640 }, // Anamorphic cinema
};

// ─── Workflow Templates ───

/**
 * Default built-in ComfyUI workflow.
 * Base model: RealVisXL V5.0 Lightning (realvisxlV50_v50LightningBakedvae.safetensors) —
 * a photoreal SDXL checkpoint run at low steps/CFG for Lightning-speed sampling.
 * No LoRA is loaded; the checkpoint is used as-is.
 *
 * This is a simplified API-format workflow. In production,
 * you'd export the full workflow from ComfyUI's Save (API Format).
 */
const CIVIC_STANDARD: ComfyWorkflowTemplate = {
    id: 'civic-standard-v1',
    name: 'ComfyUI · Default',
    description: 'Built-in starter workflow (RealVisXL V5.0 Lightning, photoreal, up to 1K). Runs on your own ComfyUI.',
    positivePromptNodeId: '6',
    negativePromptNodeId: '7',
    latentImageNodeId: '5',
    workflow: {
        // KSampler — the diffusion engine
        '3': {
            class_type: 'KSampler',
            inputs: {
                seed: Math.floor(Math.random() * 2 ** 32),  // random seed each time
                steps: 6,               // Lightning: 4-6 steps
                cfg: 1.5,               // Lightning: low CFG (1-2)
                sampler_name: 'dpmpp_sde',  // RealVisXL Lightning recommended
                scheduler: 'karras',
                denoise: 1.0,
                model: ['4', 0],        // from CheckpointLoader
                positive: ['6', 0],     // from positive CLIP encode
                negative: ['7', 0],     // from negative CLIP encode
                latent_image: ['5', 0], // from EmptyLatentImage
            },
        },
        // Checkpoint Loader — loads base model
        '4': {
            class_type: 'CheckpointLoaderSimple',
            inputs: {
                ckpt_name: 'realvisxlV50_v50LightningBakedvae.safetensors',
            },
        },
        // Empty Latent Image — dimensions set per platform
        '5': {
            class_type: 'EmptyLatentImage',
            inputs: {
                width: 1024,
                height: 576,
                batch_size: 1,
            },
        },
        // Positive Prompt — injected by Story Town
        '6': {
            class_type: 'CLIPTextEncode',
            inputs: {
                text: '',               // injected at runtime
                clip: ['4', 1],         // from CheckpointLoader
            },
        },
        // Negative Prompt — locked
        '7': {
            class_type: 'CLIPTextEncode',
            inputs: {
                text: LOCKED_NEGATIVE,
                clip: ['4', 1],
            },
        },
        // VAE Decode — latent → image
        '8': {
            class_type: 'VAEDecode',
            inputs: {
                samples: ['3', 0],      // from KSampler
                vae: ['4', 2],          // from CheckpointLoader
            },
        },
        // Save Image — ComfyUI saves to output/
        '9': {
            class_type: 'SaveImage',
            inputs: {
                filename_prefix: 'storytown',
                images: ['8', 0],       // from VAEDecode
            },
        },
    },
};

// ─── Workflow Registry ───

const WORKFLOW_REGISTRY: Record<string, ComfyWorkflowTemplate> = {
    'civic-standard-v1': CIVIC_STANDARD,
};

/**
 * Get a workflow template by ID.
 */
export function getComfyWorkflow(id: string): ComfyWorkflowTemplate | null {
    return WORKFLOW_REGISTRY[id] || null;
}

/**
 * Get all available workflow templates.
 */
export function getAllWorkflows(): ComfyWorkflowTemplate[] {
    return Object.values(WORKFLOW_REGISTRY);
}

/**
 * Inject a shot description into a workflow template.
 * This is the core of the "locked prompt architecture" — 
 * the user's shot description is sandwiched between our style prefix and quality suffix.
 */
export function injectPromptIntoWorkflow(
    template: ComfyWorkflowTemplate,
    shotDescription: string,
    size: string,
    negativeOverride?: string,
    resolution?: string,
): Record<string, ComfyNode> {
    // Deep clone the workflow so we don't mutate the template
    const workflow = JSON.parse(JSON.stringify(template.workflow)) as Record<string, ComfyNode>;

    // Build the locked prompt: STYLE + shot description + QUALITY
    const fullPrompt = `${STYLE_PREFIX} ${shotDescription}, ${QUALITY_SUFFIX}`;
    workflow[template.positivePromptNodeId].inputs.text = fullPrompt;

    // Negative prompt (use override or locked default)
    if (negativeOverride) {
        workflow[template.negativePromptNodeId].inputs.text =
            `${LOCKED_NEGATIVE}, ${negativeOverride}`;
    }

    // Set image dimensions based on aspect ratio
    const dimensions = PLATFORM_SIZES[size] || PLATFORM_SIZES['16:9'];
    workflow[template.latentImageNodeId].inputs.width = dimensions.width;
    workflow[template.latentImageNodeId].inputs.height = dimensions.height;

    // 2K/4K: diffusion can't render 4K in one pass (SDXL degrades past ~1.5MP),
    // so honor the resolution selector the way everyone does — generate at
    // native, then a 4x upscale model stage (1344×768 → 5376×3072 ≈ 4K).
    if (resolution === '2K' || resolution === '4K') {
        const saveId = Object.keys(workflow).find(k => workflow[k].class_type === 'SaveImage');
        const sourceImage = saveId ? workflow[saveId].inputs.images : undefined;
        if (saveId && sourceImage) {
            workflow['upscale-loader'] = {
                class_type: 'UpscaleModelLoader',
                // ponytail: hardcoded to the model on the user's box; make it a
                // template field when a second machine shows up.
                inputs: { model_name: '4x_NMKD-Siax_200k.pth' },
            };
            workflow['upscale-apply'] = {
                class_type: 'ImageUpscaleWithModel',
                inputs: { upscale_model: ['upscale-loader', 0], image: sourceImage },
            };
            workflow[saveId].inputs.images = ['upscale-apply', 0];
        }
    }

    return workflow;
}
