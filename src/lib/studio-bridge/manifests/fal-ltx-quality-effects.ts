/* ═══════════════════════════════════════════════════════════════
   fal-ltx-quality-effects.ts — LTX 2.3 Quality one-job effects on the Change it cards
   (LTX-LATEST, owner 2026-12-10: "LTX stays — bring it to the latest on fal"). Status: NOT TESTED.

   COPIED from fal-ltx-colorization.ts (same family, same fal queue door, same $/MP rule) — one manifest, four
   fal endpoints, each its own model (identity by id):
     day-to-night      → the Relight card      (Day to Night row)     ability relight-video
     clean-plate       → the Edit Video card   (Clean Plate row)      ability region-edit-video
     water-simulation  → the VFX card          (Water row)            ability vfx-video
     render-to-real    → the Restyle card      (Layout to Render row) ability restyle-video
   Schemas (no key): https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/ltx-2.3-quality/<job>
   (saved ~/StoryTown/research/change-cards-mockup/fal-schemas/, read 2026-12-10). fal titles every one of these
   pages "Ltx 2.3 Quality" (api.fal.ai/v1/models display_name) — the job word is fal's own endpoint name.

   PRICING (fal llms.txt "## Pricing", read 2026-12-10, all four): "$0.0024075 per megapixel of generated video data
   (width × height × frames), rounded up" — rounded to a whole megapixel. Render to Real's detail refine doubles both
   sides (its page: 2560 × 1440 → 447 MP).
   Size: `resolution` 480p|720p = the SHORT side, the source's shape kept (schema). Frames: the clip's length × the
   door's 24 fps (fal default), 9–481; the family's budget caps ~6 s at 720p (maker 422 → plain words).
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    VideoGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    CardSetting,
    ModelSpec,
} from '../types';
import { validateFalKey } from '../fal-key-check';
import { falQueue, takeEndpointMarker } from '../fal-queue';
import { falContentBlockMapping } from '../fal-content-block';
import { ProviderJobFailedError } from '../provider-job-failed';
import { applyCardSettings } from '../card-settings';

/** $0.0024075 / megapixel of generated video data, rounded up (fal llms.txt, read 2026-12-10). */
export const LTX_QUALITY_USD_PER_MP = 0.0024075;
const FPS = 24; // fal's own default frames_per_second
const MAX_FRAMES = 481;

/** model id → fal endpoint + the card job it does. */
export const LTX_QUALITY_EFFECTS = {
    'ltx-2-3-quality-day-to-night': { endpoint: 'fal-ai/ltx-2.3-quality/day-to-night', name: 'LTX 2.3 Quality Day to Night', ability: 'relight-video' },
    'ltx-2-3-quality-clean-plate': { endpoint: 'fal-ai/ltx-2.3-quality/clean-plate', name: 'LTX 2.3 Quality Clean Plate', ability: 'region-edit-video' },
    'ltx-2-3-quality-water-simulation': { endpoint: 'fal-ai/ltx-2.3-quality/water-simulation', name: 'LTX 2.3 Quality Water Simulation', ability: 'vfx-video' },
    'ltx-2-3-quality-render-to-real': { endpoint: 'fal-ai/ltx-2.3-quality/render-to-real', name: 'LTX 2.3 Quality Render to Real', ability: 'restyle-video' },
} as const;
type EffectId = keyof typeof LTX_QUALITY_EFFECTS;
const DEFAULT_EFFECT: EffectId = 'ltx-2-3-quality-day-to-night';
const effectOf = (req: GenerationRequest): EffectId => {
    const m = String(req.providerOptions?.model ?? '');
    return (m in LTX_QUALITY_EFFECTS ? m : DEFAULT_EFFECT) as EffectId;
};

/** Every request field of the schema the door doesn't own (prompt / video_url / resolution / num_frames /
 *  frames_per_second / sync_mode = the door: the card's words, the clip, its Size row and its length). */
function effectSettings(renderToReal: boolean): CardSetting[] {
    return [
        ...(renderToReal ? [
            { kind: 'choice', key: 'intensity', label: 'How far to push', sendAs: 'intensity', def: 'light',
                choices: [{ value: 'light', label: 'Light' }, { value: 'strong', label: 'Strong' }, { value: 'strong-v2', label: 'Strong v2' }] },
            { kind: 'media', key: 'image_url', label: 'First frame look picture', sendAs: 'image_url', media: 'image', max: 1, wire: 'one' },
            { kind: 'switch', key: 'enable_detail_refine', label: 'Detail refine (twice the size)', sendAs: 'enable_detail_refine', def: false, advanced: true },
            { kind: 'slider', key: 'detail_refine_strength', label: 'Detail refine strength', sendAs: 'detail_refine_strength', min: 0.3, max: 0.95, step: 0.05, def: 0.75, advanced: true },
            { kind: 'switch', key: 'enable_prompt_expansion', label: 'Expand my words', sendAs: 'enable_prompt_expansion', def: false, advanced: true },
        ] as CardSetting[] : []),
        { kind: 'switch', key: 'generate_audio', label: 'Keep sound', sendAs: 'generate_audio', def: true },
        { kind: 'slider', key: 'num_inference_steps', label: 'Steps', sendAs: 'num_inference_steps', min: 8, max: 30, step: 1, def: 15, advanced: true },
        { kind: 'slider', key: 'guidance_scale', label: 'Guidance', sendAs: 'guidance_scale', min: 1, max: 20, step: 0.1, def: 1, advanced: true },
        { kind: 'text', key: 'negative_prompt', label: 'Avoid', sendAs: 'negative_prompt', placeholder: "fal's own list (color distortion, overexposure, …)", advanced: true },
        { kind: 'number', key: 'seed', label: 'Seed', sendAs: 'seed', integer: true, advanced: true },
        { kind: 'choice', key: 'video_quality', label: 'File quality', sendAs: 'video_quality', def: 'high', advanced: true,
            choices: ['low', 'medium', 'high', 'maximum'].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })) },
        { kind: 'choice', key: 'video_write_mode', label: 'File write', sendAs: 'video_write_mode', def: 'balanced', advanced: true,
            choices: [{ value: 'fast', label: 'Fast' }, { value: 'balanced', label: 'Balanced' }, { value: 'small', label: 'Small' }] },
        { kind: 'switch', key: 'enable_safety_checker', label: 'Safety check', sendAs: 'enable_safety_checker', def: true, advanced: true },
    ];
}
const SETTINGS = effectSettings(false);
const RENDER_SETTINGS = effectSettings(true);
const settingsOf = (id: EffectId) => (id === 'ltx-2-3-quality-render-to-real' ? RENDER_SETTINGS : SETTINGS);

/** THE send: size (short side 480/720, the source's shape), frames, MP and price — wire, card and ledger read it. */
export function ltxQualitySend(req: GenerationRequest): { resolution: '480p' | '720p'; w: number; h: number; frames: number; seconds: number; mp: number; usd: number } {
    const vid = req as VideoGenerationRequest;
    const o = (req.providerOptions ?? {}) as { sourceWidth?: unknown; sourceHeight?: unknown; sourceSeconds?: unknown; cardSettings?: Record<string, unknown> };
    const resolution = vid.resolution === '480p' ? '480p' : '720p';
    const short = resolution === '720p' ? 720 : 480;
    const sw = Number(o.sourceWidth), sh = Number(o.sourceHeight);
    const aspect = sw > 0 && sh > 0 ? sw / sh : vid.aspectRatio === '9:16' ? 9 / 16 : vid.aspectRatio === '1:1' ? 1 : 16 / 9;
    let [w, h] = aspect >= 1 ? [Math.round(short * aspect), short] : [short, Math.round(short / aspect)];
    if (o.cardSettings?.enable_detail_refine === true) { w *= 2; h *= 2; } // fal: "Detail refinement doubles both dimensions"
    const seconds = Number(o.sourceSeconds) > 0 ? Number(o.sourceSeconds) : (vid.duration || 5);
    const frames = Math.max(9, Math.ceil(seconds * FPS - 1e-9));
    const mp = Math.ceil((w * h * frames) / 1e6);
    return { resolution, w, h, frames, seconds, mp, usd: +(mp * LTX_QUALITY_USD_PER_MP).toFixed(4) };
}

function mapEffectError(status: number, body?: string): MappedError {
    const blocked = falContentBlockMapping(status, body, 'LTX 2.3 Quality');
    if (blocked) return blocked;
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    if (status === 422 || b.includes('budget')) return { category: 'invalid_request', userMessage: `fal refused it: ${(body || '').slice(0, 200)} (LTX 2.3 Quality caps a clip at about 6 s at 720p — pick 480p or a shorter clip).`, retryable: false };
    return { category: 'unknown', userMessage: `LTX 2.3 Quality error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

const model = (id: EffectId): ModelSpec => ({
    id,
    name: LTX_QUALITY_EFFECTS[id].name,
    sourceUrl: `https://fal.ai/models/${LTX_QUALITY_EFFECTS[id].endpoint}/llms.txt`,
    checkedAt: '2026-12-10',
    technicalName: `${LTX_QUALITY_EFFECTS[id].endpoint} (via fal.ai)`,
    capabilities: ['video-to-video', LTX_QUALITY_EFFECTS[id].ability],
    costPerUnit: LTX_QUALITY_USD_PER_MP,
    unit: 'per-generation',
    priceNote: '$0.0024075 per megapixel of generated video (width × height × frames), rounded up',
    supportedFeatures: ['video-to-video', 'ic-lora'],
    resolutions: ['720p'],
    cardSettings: settingsOf(id),
});

export const falLtxQualityEffectsManifest: ProviderManifest = {
    id: 'fal-ltx-quality-effects',
    name: 'LTX 2.3 Quality effects',
    organization: 'fal.ai',
    falEndpoints: Object.values(LTX_QUALITY_EFFECTS).map((e) => e.endpoint),
    description: 'LTX-2.3 Quality one-job effects (Day to Night, Clean Plate, Water Simulation, Render to Real) via fal.ai. $0.0024075/MP. Day to Night proven 2026-12-10.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(280, 55%, 55%)',

    capabilities: ['video-to-video'],
    priority: 4,

    resolutions: ['720p'],
    wireVerified: true, // PROVEN 2026-12-10: Day to Night, live paid runs (proofs.ts); the other effects not run
    aggregator: true,

    auth: {
        type: 'apiKey',
        envVar: 'FAL_KEY',
        clientField: 'falKey',
        signupUrl: 'https://fal.ai/dashboard/keys',
        validate: validateFalKey,
        injectAuth: (url, headers, key) => ({ url, headers: { ...headers, 'Authorization': `Key ${key}` } }),
    },

    models: (Object.keys(LTX_QUALITY_EFFECTS) as EffectId[]).map(model),

    requestTransformer: (req: GenerationRequest) => {
        const vid = req as VideoGenerationRequest;
        const id = effectOf(req);
        const fx = LTX_QUALITY_EFFECTS[id];
        if (!vid.sourceVideo) throw new Error(`${fx.name} needs the clip to change (no source video was sent). Nothing was spent.`);
        const s = ltxQualitySend(req);
        if (s.frames > MAX_FRAMES) throw new Error(`${fx.name} makes at most ${MAX_FRAMES} frames (${(MAX_FRAMES / FPS).toFixed(1)} s at ${FPS} fps) — this clip is ${s.seconds.toFixed(1)} s. Trim it first. Nothing was sent or spent.`);
        const prompt = (req.prompt || '').trim();
        const body: Record<string, unknown> = {
            video_url: vid.sourceVideo,
            // Render to Real: fal pre-fills "3DREAL." and always keeps the trigger.
            prompt: id === 'ltx-2-3-quality-render-to-real' ? `3DREAL. ${prompt}`.trim() : prompt,
            resolution: s.resolution,
            num_frames: s.frames,
            frames_per_second: FPS,
        };
        const card = vid.providerOptions?.cardSettings;
        if (card !== undefined) applyCardSettings(body, fx.name, settingsOf(id), card);
        body._endpoint = fx.endpoint;
        return { url: `https://queue.fal.run/${fx.endpoint}`, method: 'POST' as const, headers: { 'Content-Type': 'application/json' }, body };
    },

    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as { video?: { url?: string; content_type?: string } };
        const id = effectOf(req);
        const url = data?.video?.url;
        if (!url) throw new Error(`${LTX_QUALITY_EFFECTS[id].name} returned no video URL.`);
        const s = ltxQualitySend(req);
        return {
            provider: 'fal-ltx-quality-effects', capability: req.capability, outputUrl: url, cdnUrl: url,
            cost: s.usd, // the SAME number the card showed (ltxQualitySend)
            metadata: { model: id, durationSec: s.seconds, resolution: `${s.w}×${s.h}`, responseMode: 'async-queue', contentType: data.video?.content_type },
        };
    },

    responseType: 'json',

    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const endpoint = takeEndpointMarker(reqBody);
            if (!endpoint) throw new Error('LTX 2.3 Quality: request is missing its endpoint marker.');
            if (typeof reqBody.video_url === 'string' && reqBody.video_url.startsWith('data:')) {
                const { hostMedia } = await import('@/lib/ai/host-frame');
                reqBody.video_url = await hostMedia(reqBody.video_url);
            }
            // LTX-RUN-FIX-2 (live 2026-12-10: Day to Night ran 5 min with NO line in the dev log — "nothing was submitted"):
            // the same submit / poll lines the fal-ltx door writes (fal-ltx.ts), so every run is visible.
            console.log(`[fal-ltx-quality-effects] Submitting to ${endpoint} — keys: [${Object.keys(reqBody).join(', ')}]`);
            const handle = await falQueue(key, endpoint).submit(reqBody);
            console.log(`[fal-ltx-quality-effects] Submit OK — request_id=${handle.requestId}`);
            return {
                jobId: `${handle.requestId}|${handle.registeredEndpoint}`,
                pollUrl: `${handle.requestId}|||${handle.registeredEndpoint}|||${handle.statusUrl}|||${handle.responseUrl}`,
            };
        },
        poll: async (pollUrl: string, key: string) => {
            const [requestId, endpoint] = pollUrl.split('|||');
            const queue = falQueue(key, endpoint);
            let data: Awaited<ReturnType<typeof queue.status>>;
            try {
                data = await queue.status(requestId);
            } catch (e) {
                console.warn(`[fal-ltx-quality-effects] Poll status failed: ${(e as Error).message}`);
                return { done: false };
            }
            console.log(`[fal-ltx-quality-effects] Poll ${endpoint}: status=${data.status} queue_position=${data.queuePosition ?? '?'}`);
            if (data.status === 'FAILED') throw new ProviderJobFailedError(`LTX 2.3 Quality (${endpoint}) failed: ${data.errorDetail || 'Unknown'}`);
            if (data.status === 'COMPLETED') return { done: true, result: await queue.result(requestId) };
            return { done: false };
        },
        cancel: async (jobId: string, key: string) => {
            const [requestId, endpoint] = jobId.split('|');
            if (!requestId || !endpoint) return;
            await falQueue(key, endpoint).cancel(requestId);
        },
    },

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const s = ltxQualitySend(req);
        return { min: s.usd, max: s.usd, unit: `${s.w}×${s.h} × ${s.frames} frames (${s.seconds.toFixed(1)} s at ${FPS} fps) = ${s.mp} MP × $${LTX_QUALITY_USD_PER_MP} per megapixel (fal, rounded up)` };
    },

    errorMapper: mapEffectError,
};

export default falLtxQualityEffectsManifest;
