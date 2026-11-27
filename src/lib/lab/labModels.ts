/* ═══════════════════════════════════════════════════════════════
   LAB MODELS REGISTRY — Curated fal.ai model catalog
   ═══════════════════════════════════════════════════════════════
   Each model defines its input/output ports for the node canvas.
   Categorized by type with cost tiers for UI display.
   ═══════════════════════════════════════════════════════════════ */

export type ModelCategory = 'image' | 'video' | 'audio' | 'avatar' | '3d' | 'edit' | 'utility' | 'llm' | 'training';
export type CostTier = '$' | '$$' | '$$$';
export type ExecMode = 'sync' | 'queue';

export interface PortDef {
  name: string;
  label: string;
  type: 'string' | 'number' | 'boolean' | 'image_url' | 'video_url' | 'audio_url' | 'image_urls' | 'object' | 'json';
  required?: boolean;
  defaultValue?: any;
  options?: string[];     // For enum-like fields
  min?: number;
  max?: number;
}

export interface LabModel {
  id: string;               // fal-ai/endpoint-id
  name: string;             // Human-readable name
  category: ModelCategory;
  costTier: CostTier;
  execMode: ExecMode;
  description: string;
  icon: string;
  inputs: PortDef[];
  outputs: PortDef[];
}

// ═══════════════════════════════════════════════════════════════
// REGISTRY
// ═══════════════════════════════════════════════════════════════

export const LAB_MODELS: LabModel[] = [

  // ── IMAGE GENERATION ──

  {
    id: 'fal-ai/nano-banana-pro',
    name: 'Nano Banana Pro',
    category: 'image',
    costTier: '$',
    execMode: 'sync',
    description: 'Fast, high-quality text-to-image. Production model.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Prompt', type: 'string', required: true },
      { name: 'negative_prompt', label: 'Negative Prompt', type: 'string' },
      { name: 'aspect_ratio', label: 'Aspect Ratio', type: 'string', defaultValue: '16:9', options: ['1:1', '16:9', '9:16', '4:3', '3:4', '21:9'] },
      { name: 'num_images', label: 'Images', type: 'number', defaultValue: 1, min: 1, max: 4 },
    ],
    outputs: [
      { name: 'images', label: 'Images', type: 'image_urls' },
    ],
  },
  {
    id: 'fal-ai/flux-pro/kontext',
    name: 'FLUX Pro Kontext',
    category: 'image',
    costTier: '$$',
    execMode: 'sync',
    description: 'Image editing with FLUX. Modifies an existing image with text instructions.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Edit Prompt', type: 'string', required: true },
      { name: 'image_url', label: 'Source Image', type: 'image_url', required: true },
    ],
    outputs: [
      { name: 'images', label: 'Images', type: 'image_urls' },
    ],
  },
  {
    id: 'fal-ai/bytedance/seedream/v4/edit',
    name: 'Seedream V4 Edit',
    category: 'edit',
    costTier: '$$',
    execMode: 'sync',
    description: 'Advanced image editing by ByteDance. Supports multi-image input.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Edit Prompt', type: 'string', required: true },
      { name: 'image_urls', label: 'Source Images', type: 'image_urls', required: true },
      { name: 'image_size', label: 'Output Size', type: 'object' },
      { name: 'num_images', label: 'Images', type: 'number', defaultValue: 1, min: 1, max: 4 },
    ],
    outputs: [
      { name: 'images', label: 'Images', type: 'image_urls' },
    ],
  },
  {
    id: 'fal-ai/bytedance/dreamina/v3.1/text-to-image',
    name: 'Dreamina V3.1',
    category: 'image',
    costTier: '$$',
    execMode: 'sync',
    description: 'ByteDance text-to-image with optional prompt enhancement.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Prompt', type: 'string', required: true },
      { name: 'enhance_prompt', label: 'Enhance Prompt', type: 'boolean', defaultValue: true },
    ],
    outputs: [
      { name: 'images', label: 'Images', type: 'image_urls' },
    ],
  },
  {
    id: 'fal-ai/lora',
    name: 'SD + LoRA',
    category: 'image',
    costTier: '$',
    execMode: 'sync',
    description: 'Stable Diffusion with custom LoRA weights. Supports CivitAI models, IC-Light.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Prompt', type: 'string', required: true },
      { name: 'model_name', label: 'Model URL/Name', type: 'string', required: true },
      { name: 'loras', label: 'LoRA Weights', type: 'json' },
      { name: 'negative_prompt', label: 'Negative Prompt', type: 'string' },
      { name: 'num_images', label: 'Images', type: 'number', defaultValue: 1, min: 1, max: 4 },
      { name: 'guidance_scale', label: 'CFG Scale', type: 'number', defaultValue: 7.5, min: 0, max: 20 },
      { name: 'ic_light_model_url', label: 'IC-Light Model', type: 'string' },
      { name: 'ic_light_image_url', label: 'IC-Light Image', type: 'image_url' },
    ],
    outputs: [
      { name: 'images', label: 'Images', type: 'image_urls' },
    ],
  },
  {
    id: 'fal-ai/recraft/v4/pro/text-to-image',
    name: 'Recraft V4 Pro',
    category: 'image',
    costTier: '$$',
    execMode: 'sync',
    description: 'Recraft V4 Pro. Designer-grade realism, typography, and brand-consistent outputs.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Prompt', type: 'string', required: true },
      { name: 'image_size', label: 'Size', type: 'string', defaultValue: '1024x1024', options: ['1024x1024', '1365x1024', '1024x1365', '1536x1024', '1024x1536'] },
    ],
    outputs: [
      { name: 'images', label: 'Images', type: 'image_urls' },
    ],
  },
  {
    id: 'fal-ai/recraft/v3/text-to-image',
    name: 'Recraft V3',
    category: 'image',
    costTier: '$$',
    execMode: 'sync',
    description: 'Recraft V3. Excellent for long-form text rendering, vector art, brand design.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Prompt', type: 'string', required: true },
      { name: 'image_size', label: 'Size', type: 'string', defaultValue: '1024x1024', options: ['1024x1024', '1365x1024', '1024x1365'] },
    ],
    outputs: [
      { name: 'images', label: 'Images', type: 'image_urls' },
    ],
  },
  {
    id: 'fal-ai/imagineart/imagineart-1.5-preview/text-to-image',
    name: 'ImagineArt 1.5',
    category: 'image',
    costTier: '$$',
    execMode: 'sync',
    description: 'ImagineArt 1.5. High-fidelity photorealistic 4K with strong text rendering.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Prompt', type: 'string', required: true },
      { name: 'negative_prompt', label: 'Negative Prompt', type: 'string' },
    ],
    outputs: [
      { name: 'images', label: 'Images', type: 'image_urls' },
    ],
  },
  {
    id: 'fal-ai/bria/fibo/generate',
    name: 'Bria Fibo',
    category: 'image',
    costTier: '$$',
    execMode: 'sync',
    description: 'SOTA open-source model trained on licensed data. High prompt adherence.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Prompt', type: 'string', required: true },
      { name: 'negative_prompt', label: 'Negative Prompt', type: 'string' },
    ],
    outputs: [
      { name: 'images', label: 'Images', type: 'image_urls' },
    ],
  },
  {
    id: 'fal-ai/flux-krea-lora/stream',
    name: 'FLUX Krea LoRA',
    category: 'image',
    costTier: '$',
    execMode: 'sync',
    description: 'Super fast FLUX.1 [dev] with LoRA support. Personalization and style transfer.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Prompt', type: 'string', required: true },
      { name: 'lora_url', label: 'LoRA URL', type: 'string' },
      { name: 'image_size', label: 'Size', type: 'string', defaultValue: '1024x1024', options: ['512x512', '768x768', '1024x1024'] },
    ],
    outputs: [
      { name: 'images', label: 'Images', type: 'image_urls' },
    ],
  },

  // -- IMAGE EDITING --

  {
    id: 'fal-ai/nano-banana-pro/edit',
    name: 'Nano Banana Pro Edit',
    category: 'edit',
    costTier: '$',
    execMode: 'sync',
    description: 'Google Nano Banana Pro image editing. State-of-the-art edit model.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Edit Prompt', type: 'string', required: true },
      { name: 'image_url', label: 'Source Image', type: 'image_url', required: true },
    ],
    outputs: [
      { name: 'images', label: 'Images', type: 'image_urls' },
    ],
  },
  {
    id: 'fal-ai/nano-banana-2/edit',
    name: 'Nano Banana 2 Edit',
    category: 'edit',
    costTier: '$',
    execMode: 'sync',
    description: 'Nano Banana 2. New state-of-the-art image editing model.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Edit Prompt', type: 'string', required: true },
      { name: 'image_url', label: 'Source Image', type: 'image_url', required: true },
    ],
    outputs: [
      { name: 'images', label: 'Images', type: 'image_urls' },
    ],
  },
  {
    id: 'fal-ai/reve/edit',
    name: 'Reve Edit',
    category: 'edit',
    costTier: '$$',
    execMode: 'sync',
    description: 'Reve edit model. Upload an existing image and transform it with text.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Edit Prompt', type: 'string', required: true },
      { name: 'image_url', label: 'Source Image', type: 'image_url', required: true },
    ],
    outputs: [
      { name: 'images', label: 'Images', type: 'image_urls' },
    ],
  },
  {
    id: 'fal-ai/bria/fibo-edit/edit',
    name: 'Bria Fibo Edit',
    category: 'edit',
    costTier: '$$',
    execMode: 'sync',
    description: 'Bria Fibo edit model. Maximum controllability for image editing.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Edit Prompt', type: 'string', required: true },
      { name: 'image_url', label: 'Source Image', type: 'image_url', required: true },
    ],
    outputs: [
      { name: 'images', label: 'Images', type: 'image_urls' },
    ],
  },
  {
    id: 'fal-ai/flux-kontext-lora',
    name: 'FLUX Kontext LoRA',
    category: 'edit',
    costTier: '$$',
    execMode: 'sync',
    description: 'FLUX.1 Kontext [dev] with LoRA. Fast image editing with personalization.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Edit Prompt', type: 'string', required: true },
      { name: 'image_url', label: 'Source Image', type: 'image_url', required: true },
      { name: 'lora_url', label: 'LoRA URL', type: 'string' },
    ],
    outputs: [
      { name: 'images', label: 'Images', type: 'image_urls' },
    ],
  },
  {
    id: 'fal-ai/bytedance/seedream/v5/lite/edit',
    name: 'Seedream V5 Lite Edit',
    category: 'edit',
    costTier: '$',
    execMode: 'sync',
    description: 'ByteDance Seedream 5.0 Lite. Fast image editing endpoint.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Edit Prompt', type: 'string', required: true },
      { name: 'image_url', label: 'Source Image', type: 'image_url', required: true },
    ],
    outputs: [
      { name: 'images', label: 'Images', type: 'image_urls' },
    ],
  },
  {
    id: 'fal-ai/qwen-image',
    name: 'Qwen Image',
    category: 'image',
    costTier: '$$',
    execMode: 'sync',
    description: 'Qwen image generation foundation model.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Prompt', type: 'string', required: true },
    ],
    outputs: [
      { name: 'images', label: 'Images', type: 'image_urls' },
    ],
  },

  // -- VIDEO GENERATION --

  {
    id: 'fal-ai/bytedance/seedance/v1/pro/image-to-video',
    name: 'Seedance Pro I2V',
    category: 'video',
    costTier: '$$$',
    execMode: 'queue',
    description: 'Image-to-video with Seedance Pro. Supports first/last frame and 1080p.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'First Frame', type: 'image_url', required: true },
      { name: 'prompt', label: 'Motion Prompt', type: 'string', required: true },
      { name: 'end_image_url', label: 'Last Frame', type: 'image_url' },
      { name: 'duration', label: 'Duration (s)', type: 'string', defaultValue: '5', options: ['5', '8', '10'] },
      { name: 'resolution', label: 'Resolution', type: 'string', defaultValue: '720p', options: ['720p', '1080p'] },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/bytedance/seedance/v1/lite/image-to-video',
    name: 'Seedance Lite I2V',
    category: 'video',
    costTier: '$$',
    execMode: 'queue',
    description: 'Lighter/faster image-to-video variant. Good for batch workflows.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'First Frame', type: 'image_url', required: true },
      { name: 'prompt', label: 'Motion Prompt', type: 'string', required: true },
      { name: 'end_image_url', label: 'Last Frame', type: 'image_url' },
      { name: 'duration', label: 'Duration (s)', type: 'string', defaultValue: '5', options: ['5', '8'] },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/kling-video/v2.1/pro/image-to-video',
    name: 'Kling V2.1 Pro I2V',
    category: 'video',
    costTier: '$$$',
    execMode: 'queue',
    description: 'Kling video generation from image. Multi-shot support.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
      { name: 'prompt', label: 'Motion Prompt', type: 'string', required: true },
      { name: 'duration', label: 'Duration', type: 'string', defaultValue: '5', options: ['5', '10'] },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/veo3.1/image-to-video',
    name: 'Veo 3.1 I2V',
    category: 'video',
    costTier: '$$$',
    execMode: 'queue',
    description: 'Google Veo 3.1 image-to-video. State-of-the-art quality with audio support.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
      { name: 'prompt', label: 'Motion Prompt', type: 'string', required: true },
      { name: 'duration', label: 'Duration', type: 'string', defaultValue: '5', options: ['5', '8'] },
      { name: 'aspect_ratio', label: 'Aspect Ratio', type: 'string', defaultValue: '16:9', options: ['16:9', '9:16'] },
      { name: 'generate_audio', label: 'Generate Audio', type: 'boolean', defaultValue: false },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/veo3.1/fast/image-to-video',
    name: 'Veo 3.1 Fast I2V',
    category: 'video',
    costTier: '$$',
    execMode: 'queue',
    description: 'Google Veo 3.1 fast variant. Lower cost, good for iteration.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
      { name: 'prompt', label: 'Motion Prompt', type: 'string', required: true },
      { name: 'duration', label: 'Duration', type: 'string', defaultValue: '5', options: ['5', '8'] },
      { name: 'aspect_ratio', label: 'Aspect Ratio', type: 'string', defaultValue: '16:9', options: ['16:9', '9:16'] },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/ltx-2.5/image-to-video/fast',
    name: 'LTX 2.5 I2V',
    category: 'video',
    costTier: '$$',
    execMode: 'queue',
    description: 'LTX 2.5 Fast image-to-video. Production quality with native audio, up to 4K.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
      { name: 'prompt', label: 'Motion Prompt', type: 'string', required: true },
      { name: 'resolution', label: 'Resolution', type: 'string', defaultValue: '1080p', options: ['720p', '1080p', '1440p', '2160p'] },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/ltx-2.5/image-to-video/pro',
    name: 'LTX 2.5 Pro I2V',
    category: 'video',
    costTier: '$',
    execMode: 'queue',
    description: 'LTX 2.5 Pro image-to-video. Higher-fidelity, max 1080p.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
      { name: 'prompt', label: 'Motion Prompt', type: 'string', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/pixverse/v6/image-to-video',
    name: 'PixVerse V6 I2V',
    category: 'video',
    costTier: '$$',
    execMode: 'queue',
    description: 'PixVerse V6 image-to-video. Style presets, audio generation, up to 1080p 15s.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
      { name: 'prompt', label: 'Motion Prompt', type: 'string', required: true },
      { name: 'negative_prompt', label: 'Negative Prompt', type: 'string' },
      { name: 'duration', label: 'Duration (s)', type: 'number', defaultValue: 5, min: 1, max: 15 },
      { name: 'resolution', label: 'Resolution', type: 'string', defaultValue: '720p', options: ['360p', '540p', '720p', '1080p'] },
      { name: 'style', label: 'Style', type: 'string', options: ['anime', '3d_animation', 'clay', 'comic', 'cyberpunk'] },
      { name: 'generate_audio_switch', label: 'Generate Audio', type: 'boolean', defaultValue: false },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/pixverse/v6/transition',
    name: 'PixVerse V6 Transition',
    category: 'video',
    costTier: '$$',
    execMode: 'queue',
    description: 'Image-to-image video transition. Seamless morph between two frames, up to 1080p.',
    icon: '',
    inputs: [
      { name: 'first_image_url', label: 'Start Frame', type: 'image_url', required: true },
      { name: 'end_image_url', label: 'End Frame', type: 'image_url' },
      { name: 'prompt', label: 'Transition Prompt', type: 'string', required: true },
      { name: 'negative_prompt', label: 'Negative Prompt', type: 'string' },
      { name: 'duration', label: 'Duration (s)', type: 'number', defaultValue: 5, min: 1, max: 15 },
      { name: 'resolution', label: 'Resolution', type: 'string', defaultValue: '720p', options: ['360p', '540p', '720p', '1080p'] },
      { name: 'style', label: 'Style', type: 'string', options: ['anime', '3d_animation', 'clay', 'comic', 'cyberpunk'] },
      { name: 'generate_audio_switch', label: 'Generate Audio', type: 'boolean', defaultValue: false },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/kling-video/o3/standard/image-to-video',
    name: 'Kling O3 Standard I2V',
    category: 'video',
    costTier: '$$',
    execMode: 'queue',
    description: 'Kling O3 Standard. Start/end frame video generation with animations.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Start Frame', type: 'image_url', required: true },
      { name: 'end_image_url', label: 'End Frame', type: 'image_url' },
      { name: 'prompt', label: 'Motion Prompt', type: 'string', required: true },
      { name: 'duration', label: 'Duration', type: 'string', defaultValue: '5', options: ['5', '10'] },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/kling-video/v2.5-turbo/pro/image-to-video',
    name: 'Kling V2.5 Turbo I2V',
    category: 'video',
    costTier: '$$$',
    execMode: 'queue',
    description: 'Kling 2.5 Turbo Pro. Top-tier image-to-video with stylized transforms.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
      { name: 'prompt', label: 'Motion Prompt', type: 'string', required: true },
      { name: 'duration', label: 'Duration', type: 'string', defaultValue: '5', options: ['5', '10'] },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/kling-video/v2.5-turbo/pro/text-to-video',
    name: 'Kling V2.5 Turbo T2V',
    category: 'video',
    costTier: '$$$',
    execMode: 'queue',
    description: 'Kling 2.5 Turbo Pro. Top-tier text-to-video. Animation and stylized output.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Prompt', type: 'string', required: true },
      { name: 'duration', label: 'Duration', type: 'string', defaultValue: '5', options: ['5', '10'] },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/minimax/hailuo-02/standard/image-to-video',
    name: 'MiniMax Hailuo-02 I2V',
    category: 'video',
    costTier: '$$',
    execMode: 'queue',
    description: 'MiniMax Hailuo-02 Standard. 768p and 512p image-to-video.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
      { name: 'prompt', label: 'Motion Prompt', type: 'string', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/wan/v2.2-a14b/image-to-video',
    name: 'WAN v2.2 A14B I2V',
    category: 'video',
    costTier: '$$',
    execMode: 'queue',
    description: 'WAN v2.2 A14B image-to-video generation.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
      { name: 'prompt', label: 'Motion Prompt', type: 'string', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/bytedance/seedance-2.0/image-to-video',
    name: 'Seedance 2.0 I2V',
    category: 'video',
    costTier: '$$$',
    execMode: 'queue',
    description: 'ByteDance Seedance 2.0. SOTA cinematic video from image. Stylized, transform, lipsync.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
      { name: 'prompt', label: 'Motion Prompt', type: 'string', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/bytedance/seedance-2.0/text-to-video',
    name: 'Seedance 2.0 T2V',
    category: 'video',
    costTier: '$$$',
    execMode: 'queue',
    description: 'ByteDance Seedance 2.0. SOTA cinematic text-to-video generation.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Prompt', type: 'string', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/bytedance/seedance-2.0/fast/image-to-video',
    name: 'Seedance 2.0 Fast I2V',
    category: 'video',
    costTier: '$$',
    execMode: 'queue',
    description: 'ByteDance Seedance 2.0 Fast. Faster cinematic I2V variant.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
      { name: 'prompt', label: 'Motion Prompt', type: 'string', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/bytedance/seedance-2.0/fast/text-to-video',
    name: 'Seedance 2.0 Fast T2V',
    category: 'video',
    costTier: '$$',
    execMode: 'queue',
    description: 'ByteDance Seedance 2.0 Fast. Faster cinematic T2V variant.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Prompt', type: 'string', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/bytedance/seedance-2.0/reference-to-video',
    name: 'Seedance 2.0 Reference',
    category: 'video',
    costTier: '$$$',
    execMode: 'queue',
    description: 'ByteDance Seedance 2.0 Reference. Character-consistent video from reference image.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Reference Image', type: 'image_url', required: true },
      { name: 'prompt', label: 'Motion Prompt', type: 'string', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/kling-video/v3/pro/image-to-video',
    name: 'Kling V3 Pro I2V',
    category: 'video',
    costTier: '$$$',
    execMode: 'queue',
    description: 'Kling 3.0 Pro. Top-tier cinematic I2V with fluid motion.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
      { name: 'prompt', label: 'Motion Prompt', type: 'string', required: true },
      { name: 'duration', label: 'Duration', type: 'string', defaultValue: '5', options: ['5', '10'] },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/sora-2/characters',
    name: 'Sora 2 Characters',
    category: 'video',
    costTier: '$$$',
    execMode: 'queue',
    description: 'Generate character IDs for Sora 2 video generations.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Character Image', type: 'image_url', required: true },
      { name: 'prompt', label: 'Prompt', type: 'string', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/ltx-video-13b-distilled/image-to-video',
    name: 'LTX Video 13B I2V',
    category: 'video',
    costTier: '$$',
    execMode: 'queue',
    description: 'LTX Video 13B distilled. Open source I2V from images.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
      { name: 'prompt', label: 'Motion Prompt', type: 'string', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },

  // -- AUDIO --

  {
    id: 'fal-ai/minimax/speech-02-hd',
    name: 'MiniMax Speech HD',
    category: 'audio',
    costTier: '$$',
    execMode: 'sync',
    description: 'High-quality text-to-speech with voice selection.',
    icon: '',
    inputs: [
      { name: 'text', label: 'Text', type: 'string', required: true },
      { name: 'voice_setting', label: 'Voice Settings', type: 'json' },
    ],
    outputs: [
      { name: 'audio', label: 'Audio', type: 'audio_url' },
    ],
  },
  {
    id: 'fal-ai/elevenlabs/tts/eleven-v3',
    name: 'ElevenLabs V3 TTS',
    category: 'audio',
    costTier: '$$',
    execMode: 'sync',
    description: 'Premium text-to-speech by ElevenLabs. Multiple voice options.',
    icon: '',
    inputs: [
      { name: 'text', label: 'Text', type: 'string', required: true },
      { name: 'voice', label: 'Voice', type: 'string', defaultValue: 'George', options: ['George', 'Bella', 'Rachel', 'Drew', 'Clyde', 'Paul'] },
    ],
    outputs: [
      { name: 'audio', label: 'Audio', type: 'audio_url' },
    ],
  },
  {
    id: 'fal-ai/inworld-tts',
    name: 'Inworld TTS',
    category: 'audio',
    costTier: '$',
    execMode: 'sync',
    description: 'Inworld TTS-1.5 Max. Fast text-to-speech for games, memes, and AI agents.',
    icon: '',
    inputs: [
      { name: 'text', label: 'Text', type: 'string', required: true },
    ],
    outputs: [
      { name: 'audio', label: 'Audio', type: 'audio_url' },
    ],
  },
  {
    id: 'fal-ai/chatterbox/text-to-speech',
    name: 'Chatterbox TTS',
    category: 'audio',
    costTier: '$',
    execMode: 'sync',
    description: 'Versatile TTS for memes, videos, games, and AI agents.',
    icon: '',
    inputs: [
      { name: 'text', label: 'Text', type: 'string', required: true },
    ],
    outputs: [
      { name: 'audio', label: 'Audio', type: 'audio_url' },
    ],
  },
  {
    id: 'fal-ai/playai/tts/dialog',
    name: 'PlayAI Dialog',
    category: 'audio',
    costTier: '$$',
    execMode: 'sync',
    description: 'Natural multi-speaker dialogues and audio content generation.',
    icon: '',
    inputs: [
      { name: 'text', label: 'Dialog Text', type: 'string', required: true },
    ],
    outputs: [
      { name: 'audio', label: 'Audio', type: 'audio_url' },
    ],
  },
  {
    id: 'fal-ai/dia-tts/voice-clone',
    name: 'Dia TTS Voice Clone',
    category: 'audio',
    costTier: '$$',
    execMode: 'sync',
    description: 'Clone dialog voices from a sample audio and generate dialogs.',
    icon: '',
    inputs: [
      { name: 'text', label: 'Dialog Text', type: 'string', required: true },
      { name: 'audio_url', label: 'Voice Sample', type: 'audio_url' },
    ],
    outputs: [
      { name: 'audio', label: 'Audio', type: 'audio_url' },
    ],
  },
  {
    id: 'fal-ai/mirelo-ai/sfx-v1/video-to-audio',
    name: 'Mirelo SFX V2A',
    category: 'audio',
    costTier: '$$',
    execMode: 'sync',
    description: 'Generate synced sound effects for any video. Returns audio track.',
    icon: '',
    inputs: [
      { name: 'video_url', label: 'Video', type: 'video_url', required: true },
    ],
    outputs: [
      { name: 'audio', label: 'Audio', type: 'audio_url' },
    ],
  },
  {
    id: 'fal-ai/mirelo-ai/sfx-v1/video-to-video',
    name: 'Mirelo SFX V2V',
    category: 'audio',
    costTier: '$$',
    execMode: 'sync',
    description: 'Generate synced sound effects and return video with new audio baked in.',
    icon: '',
    inputs: [
      { name: 'video_url', label: 'Video', type: 'video_url', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/beatoven/music-generation',
    name: 'Beatoven Music',
    category: 'audio',
    costTier: '$$',
    execMode: 'sync',
    description: 'Generate royalty-free instrumental music. Electronic, hip hop, cinematic, and more.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Music Prompt', type: 'string', required: true },
      { name: 'duration', label: 'Duration (s)', type: 'number', defaultValue: 30, min: 5, max: 120 },
    ],
    outputs: [
      { name: 'audio', label: 'Audio', type: 'audio_url' },
    ],
  },
  {
    id: 'fal-ai/beatoven/sound-effect-generation',
    name: 'Beatoven SFX',
    category: 'audio',
    costTier: '$',
    execMode: 'sync',
    description: 'Professional-grade sound effects from text descriptions.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'SFX Prompt', type: 'string', required: true },
    ],
    outputs: [
      { name: 'audio', label: 'Audio', type: 'audio_url' },
    ],
  },

  // -- AVATAR / LIPSYNC --

  {
    id: 'fal-ai/bytedance/omnihuman',
    name: 'OmniHuman',
    category: 'avatar',
    costTier: '$$$',
    execMode: 'queue',
    description: 'Image + audio to talking-head video with lip sync.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Person Image', type: 'image_url', required: true },
      { name: 'audio_url', label: 'Audio', type: 'audio_url', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/bytedance/omnihuman/v1.5',
    name: 'OmniHuman v1.5',
    category: 'avatar',
    costTier: '$$$',
    execMode: 'queue',
    description: 'OmniHuman v1.5. Improved lip sync and talking-head generation.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Person Image', type: 'image_url', required: true },
      { name: 'audio_url', label: 'Audio', type: 'audio_url', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/creatify/aurora',
    name: 'Creatify Aurora',
    category: 'avatar',
    costTier: '$$$',
    execMode: 'queue',
    description: 'High-fidelity studio-quality avatar videos with lipsync.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Person Image', type: 'image_url', required: true },
      { name: 'audio_url', label: 'Audio', type: 'audio_url', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/veed/fabric-1.0',
    name: 'VEED Fabric 1.0',
    category: 'avatar',
    costTier: '$$',
    execMode: 'queue',
    description: 'VEED Fabric 1.0. Image-to-video API for avatar generation.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Person Image', type: 'image_url', required: true },
      { name: 'audio_url', label: 'Audio', type: 'audio_url', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/ai-avatar/single-text',
    name: 'AI Avatar Text',
    category: 'avatar',
    costTier: '$$',
    execMode: 'queue',
    description: 'Generate talking avatar from image with text input. Stylized transforms.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Person Image', type: 'image_url', required: true },
      { name: 'text', label: 'Speech Text', type: 'string', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/sync-lipsync/v2',
    name: 'Sync Lipsync V2',
    category: 'avatar',
    costTier: '$$',
    execMode: 'queue',
    description: 'Realistic lipsync animations from audio. Video-to-video.',
    icon: '',
    inputs: [
      { name: 'video_url', label: 'Source Video', type: 'video_url', required: true },
      { name: 'audio_url', label: 'Audio', type: 'audio_url', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/pixverse/lipsync',
    name: 'PixVerse Lipsync',
    category: 'avatar',
    costTier: '$$',
    execMode: 'queue',
    description: 'PixVerse lipsync animations from audio. Video-to-video lip sync.',
    icon: '',
    inputs: [
      { name: 'video_url', label: 'Source Video', type: 'video_url', required: true },
      { name: 'audio_url', label: 'Audio', type: 'audio_url', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/kling-video/v1/pro/ai-avatar',
    name: 'Kling AI Avatar Pro',
    category: 'avatar',
    costTier: '$$$',
    execMode: 'queue',
    description: 'Kling AI Avatar Pro. Premium avatar video with stylized transforms.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Person Image', type: 'image_url', required: true },
      { name: 'prompt', label: 'Prompt', type: 'string', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },

  // -- UTILITY --

  {
    id: 'fal-ai/topaz/upscale/image',
    name: 'Topaz Upscale Image',
    category: 'utility',
    costTier: '$',
    execMode: 'sync',
    description: 'Topaz AI image upscaler. Professional-grade enhancement.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
    ],
    outputs: [
      { name: 'image', label: 'Image', type: 'image_url' },
    ],
  },
  {
    id: 'fal-ai/topaz/upscale/video',
    name: 'Topaz Upscale Video',
    category: 'utility',
    costTier: '$$',
    execMode: 'queue',
    description: 'Professional-grade video upscaling using Topaz AI.',
    icon: '',
    inputs: [
      { name: 'video_url', label: 'Video', type: 'video_url', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/bria/video/background-removal',
    name: 'Bria Video BG Removal',
    category: 'utility',
    costTier: '$$',
    execMode: 'queue',
    description: 'Automatically remove backgrounds from videos. Clean compositing.',
    icon: '',
    inputs: [
      { name: 'video_url', label: 'Video', type: 'video_url', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Video', type: 'video_url' },
    ],
  },

  // -- 3D --

  {
    id: 'fal-ai/hyper3d/rodin/v2',
    name: 'Hyper3D Rodin V2',
    category: '3d',
    costTier: '$$$',
    execMode: 'queue',
    description: 'Multi-view images to 3D mesh reconstruction.',
    icon: '',
    inputs: [
      { name: 'input_image_urls', label: 'Multi-View Images', type: 'image_urls', required: true },
      { name: 'quality_mesh_option', label: 'Mesh Quality', type: 'string', defaultValue: '500K Triangle', options: ['100K Triangle', '300K Triangle', '500K Triangle'] },
      { name: 'material', label: 'Material', type: 'string', defaultValue: 'All' },
    ],
    outputs: [
      { name: 'model_mesh', label: '3D Mesh', type: 'object' },
    ],
  },

  // ── EDIT / UTILITY ──

  {
    id: 'fal-ai/imageutils/sam',
    name: 'SAM Segmentation',
    category: 'utility',
    costTier: '$',
    execMode: 'sync',
    description: 'Text-guided image segmentation. Outputs mask for inpainting.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
      { name: 'text_prompt', label: 'What to Select', type: 'string' },
      { name: 'black_white', label: 'B&W Mask', type: 'boolean', defaultValue: true },
    ],
    outputs: [
      { name: 'image', label: 'Mask', type: 'image_url' },
    ],
  },
  {
    id: 'fal-ai/inpaint',
    name: 'SDXL Inpainting',
    category: 'edit',
    costTier: '$',
    execMode: 'sync',
    description: 'Fill masked regions of an image using a text prompt.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Fill Prompt', type: 'string', required: true },
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
      { name: 'mask_url', label: 'Mask', type: 'image_url', required: true },
      { name: 'model_name', label: 'Model', type: 'string', defaultValue: 'diffusers/stable-diffusion-xl-1.0-inpainting-0.1' },
    ],
    outputs: [
      { name: 'image', label: 'Inpainted', type: 'image_url' },
    ],
  },
  {
    id: 'fal-ai/birefnet',
    name: 'BiRefNet BG Remove',
    category: 'utility',
    costTier: '$',
    execMode: 'sync',
    description: 'Remove background from images. Portrait-optimized mode.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
      { name: 'model', label: 'Model', type: 'string', defaultValue: 'General', options: ['General', 'Portrait'] },
    ],
    outputs: [
      { name: 'image', label: 'Cutout', type: 'image_url' },
    ],
  },
  {
    id: 'fal-ai/fashn/tryon/v1.6',
    name: 'FASHN Try-On',
    category: 'edit',
    costTier: '$$',
    execMode: 'sync',
    description: 'Virtual garment try-on. Person + garment to composite.',
    icon: '',
    inputs: [
      { name: 'model_image', label: 'Person Photo', type: 'image_url', required: true },
      { name: 'garment_image', label: 'Garment Photo', type: 'image_url', required: true },
    ],
    outputs: [
      { name: 'images', label: 'Try-On Result', type: 'image_urls' },
    ],
  },

  // ── FFmpeg UTILITIES ──

  {
    id: 'fal-ai/ffmpeg-api/extract-frame',
    name: 'Extract Frame',
    category: 'utility',
    costTier: '$',
    execMode: 'sync',
    description: 'Extract first or last frame from a video.',
    icon: '',
    inputs: [
      { name: 'video_url', label: 'Video', type: 'video_url', required: true },
      { name: 'frame_type', label: 'Frame', type: 'string', defaultValue: 'last', options: ['first', 'last'] },
    ],
    outputs: [
      { name: 'images', label: 'Frame', type: 'image_urls' },
    ],
  },
  {
    id: 'fal-ai/ffmpeg-api/merge-videos',
    name: 'Merge Videos',
    category: 'utility',
    costTier: '$',
    execMode: 'sync',
    description: 'Concatenate multiple video clips into one.',
    icon: '',
    inputs: [
      { name: 'video_urls', label: 'Videos', type: 'json', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Merged Video', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/ffmpeg-api/merge-audio-video',
    name: 'Merge Audio + Video',
    category: 'utility',
    costTier: '$',
    execMode: 'sync',
    description: 'Combine an audio track with a video file.',
    icon: '',
    inputs: [
      { name: 'video_url', label: 'Video', type: 'video_url', required: true },
      { name: 'audio_url', label: 'Audio', type: 'audio_url', required: true },
    ],
    outputs: [
      { name: 'video', label: 'Combined', type: 'video_url' },
    ],
  },
  {
    id: 'fal-ai/text-concat',
    name: 'Text Concat',
    category: 'utility',
    costTier: '$',
    execMode: 'sync',
    description: 'Concatenate two text strings with a separator.',
    icon: '',
    inputs: [
      { name: 'text1', label: 'Text 1', type: 'string', required: true },
      { name: 'text2', label: 'Text 2', type: 'string', required: true },
      { name: 'separator', label: 'Separator', type: 'string', defaultValue: ' ' },
    ],
    outputs: [
      { name: 'results', label: 'Result', type: 'string' },
    ],
  },

  // ── LLM ──

  {
    id: 'fal-ai/any-llm',
    name: 'Any LLM',
    category: 'llm',
    costTier: '$$',
    execMode: 'sync',
    description: 'Send prompts to any LLM (GPT, Claude, Gemini) via fal routing.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Prompt', type: 'string', required: true },
      { name: 'system_prompt', label: 'System Prompt', type: 'string' },
      { name: 'model', label: 'Model', type: 'string', defaultValue: 'openai/gpt-5-chat' },
      { name: 'reasoning', label: 'Reasoning', type: 'boolean', defaultValue: false },
    ],
    outputs: [
      { name: 'output', label: 'Response', type: 'string' },
    ],
  },
  {
    id: 'fal-ai/any-llm/vision',
    name: 'Vision LLM',
    category: 'llm',
    costTier: '$$',
    execMode: 'sync',
    description: 'LLM with image understanding. Analyze images and generate descriptions.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Prompt', type: 'string', required: true },
      { name: 'system_prompt', label: 'System Prompt', type: 'string' },
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
      { name: 'model', label: 'Model', type: 'string', defaultValue: 'anthropic/claude-3.7-sonnet' },
    ],
    outputs: [
      { name: 'output', label: 'Response', type: 'string' },
    ],
  },

  // ═══════════════════════════════════════════════════════════
  // VISUAL DNA — Training & Style Pipeline
  // ═══════════════════════════════════════════════════════════

  // ── LoRA TRAINING ──

  {
    id: 'fal-ai/flux-lora-fast-training',
    name: 'Train Style (~$0.50 • 5 min)',
    category: 'training' as ModelCategory,
    costTier: '$$$',
    execMode: 'queue',
    description: 'Train a LoRA from reference images. Creates a persistent visual identity for your project. 10-20 images recommended.',
    icon: '',
    inputs: [
      { name: 'images_data_url', label: 'Reference Images', type: 'image_urls', required: true },
      { name: 'trigger_word', label: 'Trigger Word', type: 'string', required: true, defaultValue: 'mystyle' },
      { name: 'steps', label: 'Training Steps', type: 'number', defaultValue: 1000, min: 500, max: 3000 },
      { name: 'rank', label: 'LoRA Rank', type: 'number', defaultValue: 16, min: 4, max: 64 },
      { name: 'learning_rate', label: 'Learning Rate', type: 'number', defaultValue: 0.0001 },
      { name: 'create_masks', label: 'Auto Mask Subjects', type: 'boolean', defaultValue: true },
    ],
    outputs: [
      { name: 'diffusers_lora_file', label: 'Trained LoRA', type: 'object' },
      { name: 'config_file', label: 'Training Config', type: 'object' },
    ],
  },

  // ── LoRA TEST / INFERENCE ──

  {
    id: 'fal-ai/flux/dev/lora',
    name: 'Test Style (LoRA Inference)',
    category: 'training',
    costTier: '$',
    execMode: 'sync',
    description: 'Generate images using a trained LoRA. Use this to validate your Visual DNA before saving to the project.',
    icon: '',
    inputs: [
      { name: 'prompt', label: 'Test Prompt', type: 'string', required: true },
      { name: 'loras', label: 'LoRA Weights', type: 'json', required: true },
      { name: 'num_images', label: 'Images', type: 'number', defaultValue: 4, min: 1, max: 4 },
      { name: 'guidance_scale', label: 'CFG Scale', type: 'number', defaultValue: 3.5, min: 1, max: 20 },
      { name: 'image_size', label: 'Size', type: 'string', defaultValue: 'landscape_16_9', options: ['square', 'landscape_16_9', 'portrait_9_16', 'landscape_4_3'] },
    ],
    outputs: [
      { name: 'images', label: 'Preview Images', type: 'image_urls' },
    ],
  },

  // ── AUTO-CAPTION (for training data enrichment) ──

  {
    id: 'fal-ai/florence-2-large/caption',
    name: 'Auto-Caption',
    category: 'utility',
    costTier: '$',
    execMode: 'sync',
    description: 'Generate descriptive captions for reference images. Feeds into LoRA training for better style transfer quality.',
    icon: '',
    inputs: [
      { name: 'image_url', label: 'Image', type: 'image_url', required: true },
      { name: 'task', label: 'Task', type: 'string', defaultValue: 'more_detailed_caption', options: ['caption', 'detailed_caption', 'more_detailed_caption'] },
    ],
    outputs: [
      { name: 'text', label: 'Caption', type: 'string' },
    ],
  },
];

// ── Helpers ──

export function getModelById(id: string): LabModel | undefined {
  return LAB_MODELS.find(m => m.id === id);
}

export function getModelsByCategory(category: ModelCategory): LabModel[] {
  return LAB_MODELS.filter(m => m.category === category);
}

export const MODEL_CATEGORIES: { key: ModelCategory; label: string; icon: string }[] = [
  { key: 'image',    label: 'Image',    icon: '' },
  { key: 'video',    label: 'Video',    icon: '' },
  { key: 'audio',    label: 'Audio',    icon: '' },
  { key: 'avatar',   label: 'Avatar',   icon: '' },
  { key: '3d',       label: '3D',       icon: '' },
  { key: 'edit',     label: 'Edit',     icon: '' },
  { key: 'training', label: 'Training', icon: '' },
  { key: 'utility',  label: 'Utility',  icon: '' },
  { key: 'llm',      label: 'LLM',      icon: '' },
];

