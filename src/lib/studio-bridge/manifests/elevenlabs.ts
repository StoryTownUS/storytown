/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: elevenlabs

   Provider: ElevenLabs
   Capabilities: text-to-speech (Phase 1), voice-clone & sound-effects (registered, future)
   Auth: xi-api-key header (NOT Bearer)
   Pricing (character-based, verified 2026-04-29 against elevenlabs.io/pricing):
     - eleven_multilingual_v2:  ~$0.30 / 1000 chars (Creator tier overage)
     - eleven_turbo_v2_5:      deprecated by ElevenLabs → runs eleven_flash_v2_5 (retired-models.ts, 2026-11-24)
     - eleven_flash_v2_5:      ~$0.06 / 1000 chars (dedicated API rate)

   First manifest with:
   - Character-based cost unit (non-time-based)
   - Streaming binary response (audio/mpeg) via responseType: 'binary'
   - xi-api-key auth injection (not Bearer or query param)

   Phase 2 flag: Cross-capability cost comparison (image $/gen vs. video $/sec
   vs. audio $/1000-chars) needs a normalization layer. Not solved here —
   ElevenLabs reports cost honestly in its native unit.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    AudioGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
    ValidationResult,
} from '../types';
import { soundShotCostUsd } from '../audio-pricing';
import { currentModelId } from '../retired-models';

// ─── Constants ───

const ELEVENLABS_BASE_URL = 'https://api.elevenlabs.io';
const DEFAULT_VOICE_ID = '21m00Tcm4TlvDq8ikWAM'; // "Rachel" — ElevenLabs default demo voice
const DEFAULT_MODEL = 'eleven_multilingual_v2';

// ─── Model Pricing ───
// SOUND-GRID (2026-11-11): ONE price path — the audio price table (../audio-pricing.ts, keyed by the grid
// cell "elevenlabs|<model>", rates read off elevenlabs.io/pricing/api on 2026-11-11). This file used to keep
// its own per-model table with a $0.30 fallback for any model it didn't list (Eleven v3/v4 were billed at a
// guessed $0.30/1k). A model with no row now prices null → 0 here, and the sound decider refuses to run it.
function ttsCost(modelId: string, characters: number): number | null {
    return soundShotCostUsd({ modelPick: `elevenlabs|${modelId}`, characters });
}
// RETIRED-MODELS-SWAP (2026-11-24): sound effects run SFX v3 (eleven_text_to_sound_v3) — ElevenLabs deprecated
// eleven_text_to_sound_v2 (removed Mar 1, 2027) and it is still the API's DEFAULT, so model_id is always sent.
// https://elevenlabs.io/docs/models · https://elevenlabs.io/docs/api-reference/text-to-sound-effects/convert
const SFX_MODEL = 'eleven_text_to_sound_v3';
const sfxCost = (seconds: number): number | null => soundShotCostUsd({ modelPick: `elevenlabs|${SFX_MODEL}`, seconds });

// ─── Key Validation ───
async function validateElevenLabsKey(key: string): Promise<ValidationResult> {
    if (!key || key.length < 8) {
        return { ok: false, reason: 'Key too short' };
    }
    try {
        // GET /v1/voices — lightweight, returns 401 on bad key
        const res = await fetch(`${ELEVENLABS_BASE_URL}/v1/voices`, {
            headers: { 'xi-api-key': key },
        });
        if (res.status === 401 || res.status === 403) {
            return { ok: false, reason: 'Invalid or expired ElevenLabs API key' };
        }
        if (res.ok) {
            const data = await res.json() as { voices?: unknown[] };
            return {
                ok: true,
                modelsAvailable: data.voices?.length ?? 0,
            };
        }
        return { ok: true, reason: 'Accepted by status code' };
    } catch {
        // Network error — accept by format if key looks reasonable
        if (key.length > 20) {
            return { ok: true, reason: 'Network error during validation, accepted by format' };
        }
        return { ok: false, reason: 'Network error during validation' };
    }
}

// ─── Error Mapping ───
function mapElevenLabsError(status: number, body?: string): MappedError {
    const bodyLower = (body || '').toLowerCase();

    if (status === 401 || status === 403) {
        return {
            category: 'auth_failed',
            userMessage: 'ElevenLabs API key is invalid or expired. Check Settings.',
            retryable: false,
        };
    }
    if (status === 429) {
        return {
            category: 'rate_limited',
            userMessage: 'ElevenLabs rate limit reached. Wait and retry, or upgrade your plan.',
            retryable: true,
        };
    }
    if (status === 402 || bodyLower.includes('quota') || bodyLower.includes('limit') || bodyLower.includes('insufficient')) {
        return {
            category: 'insufficient_credits',
            userMessage: 'ElevenLabs character quota exceeded. Upgrade your plan or wait for monthly reset.',
            retryable: false,
        };
    }
    if (bodyLower.includes('content') && (bodyLower.includes('policy') || bodyLower.includes('safety'))) {
        return {
            category: 'content_filtered',
            userMessage: 'ElevenLabs content moderation triggered. Revise the text.',
            retryable: false,
        };
    }
    if (status === 422 || bodyLower.includes('invalid') || bodyLower.includes('validation')) {
        return {
            category: 'invalid_request',
            userMessage: `ElevenLabs rejected the request: ${(body || 'validation error').slice(0, 150)}`,
            retryable: false,
        };
    }
    if (bodyLower.includes('voice') && bodyLower.includes('not found')) {
        return {
            category: 'invalid_request',
            userMessage: 'Voice ID not found. Check the voice exists in your ElevenLabs account.',
            retryable: false,
        };
    }
    return {
        category: 'unknown',
        userMessage: `ElevenLabs error (${status}): ${(body || 'Unknown error').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── The Manifest ───

export const elevenlabsManifest: ProviderManifest = {
    id: 'elevenlabs',
    name: 'ElevenLabs',
    organization: 'ElevenLabs',
    description: 'ElevenLabs text-to-speech. Streaming audio response via xi-api-key auth.',

    billingUrl: 'https://elevenlabs.io/subscription',
    brandColor: 'hsl(150, 60%, 45%)',

    // Surface 1: Capabilities
    capabilities: ['text-to-speech', 'voice-clone', 'sound-effects'],
    priority: 1, // Primary audio provider

    // M3.3: Resolution + Wire Verification (N/A for audio)
    resolutions: [],
    wireVerified: true,

    // Surface 2: Auth
    // ElevenLabs uses xi-api-key header (NOT Bearer)
    auth: {
        type: 'apiKey',
        envVar: 'ELEVENLABS_API_KEY',
        clientField: 'elevenlabsKey',
        signupUrl: 'https://elevenlabs.io',
        validate: validateElevenLabsKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: {
                ...headers,
                'xi-api-key': key,
            },
        }),
    },

    // Surface 3: Models
    // Pricing: elevenlabs.io/pricing (verified 2026-04-29)
    // Character-based — first non-time-based unit in the registry
    models: [
        {
            id: 'eleven_multilingual_v2',
            name: 'Eleven Multilingual v2',
            sourceUrl: 'https://elevenlabs.io/docs/models',
            checkedAt: '2026-11-24',
            costPerUnit: 0.08,        // $0.08 / 1000 chars (elevenlabs.io/pricing/api, 2026-11-11)
            unit: 'per-1k-chars',
            supportedFeatures: ['high-quality', 'multilingual', '29-languages'],
        },
        // RETIRED-MODELS-SWAP (owner GO 2026-11-24): eleven_turbo_v2_5 left the list — ElevenLabs deprecated it (no removal
        // date; replacement eleven_flash_v2_5, "functionally equivalent", https://elevenlabs.io/docs/models). A saved
        // Turbo pick runs Flash v2.5 and the card says so (../retired-models.ts).
        {
            id: 'eleven_flash_v2_5',
            name: 'Eleven Flash v2.5',
            sourceUrl: 'https://elevenlabs.io/docs/models',
            checkedAt: '2026-11-24',
            costPerUnit: 0.04,        // $0.04 / 1000 chars (Flash / Turbo, 2026-11-11)
            unit: 'per-1k-chars',
            supportedFeatures: ['lowest-latency', 'real-time'],
        },
    ],

    // Surface 4: Request Transformer
    // POST /v1/text-to-speech/{voice_id}
    requestTransformer: (req: GenerationRequest) => {
        const audioReq = req as AudioGenerationRequest;
        // Bridge S4 (Axon): this manifest lists 'sound-effects' — it used to send the effect
        // description to the VOICE endpoint (a voice reading the description aloud). Sound effects
        // go to ElevenLabs' own sound-generation endpoint.
        if (req.capability === 'sound-effects') {
            return {
                url: `${ELEVENLABS_BASE_URL}/v1/sound-generation`,
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Accept': 'audio/mpeg' },
                body: { text: req.prompt, duration_seconds: audioReq.duration || 5, model_id: SFX_MODEL },
            };
        }
        const voiceId = audioReq.voiceId || DEFAULT_VOICE_ID;
        const modelId = currentModelId('elevenlabs', req.providerOptions?.model as string || DEFAULT_MODEL);

        // Determine output format — ElevenLabs accepts format as query param
        const format = audioReq.outputFormat || 'mp3_44100_128';

        const body: Record<string, unknown> = {
            text: audioReq.text || req.prompt,
            model_id: modelId,
        };

        // Voice settings (optional tuning)
        if (audioReq.voiceSettings) {
            body.voice_settings = {
                stability: audioReq.voiceSettings.stability ?? 0.5,
                similarity_boost: audioReq.voiceSettings.similarityBoost ?? 0.75,
                style: audioReq.voiceSettings.style ?? 0,
                use_speaker_boost: true,
            };
        }

        return {
            url: `${ELEVENLABS_BASE_URL}/v1/text-to-speech/${voiceId}?output_format=${format}`,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'audio/mpeg',
            },
            body,
        };
    },

    // Surface 5: Response Transformer
    // The dispatcher calls response.arrayBuffer() for responseType: 'binary'
    // and passes the ArrayBuffer as `raw`. Convert to base64 data URI.
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const audioReq = req as AudioGenerationRequest;
        const modelId = req.capability === 'sound-effects' ? SFX_MODEL : currentModelId('elevenlabs', req.providerOptions?.model as string || DEFAULT_MODEL);
        const buffer = raw as ArrayBuffer;

        // Convert ArrayBuffer → base64 data URI (matches legacy elevenlabs-tts pattern)
        const b64 = Buffer.from(buffer).toString('base64');
        const format = audioReq.outputFormat || 'mp3_44100_128';
        const mimeType = format.startsWith('pcm') ? 'audio/pcm' : 'audio/mpeg';
        const dataUri = `data:${mimeType};base64,${b64}`;

        const textLength = (audioReq.text || req.prompt || '').length;
        const isSfx = req.capability === 'sound-effects';
        const cost = (isSfx ? sfxCost(audioReq.duration || 5) : ttsCost(modelId, textLength)) ?? 0;

        // Estimate duration: ~150 words/min ≈ 5 chars/word ≈ 750 chars/min ≈ 12.5 chars/sec
        const estimatedDuration = isSfx ? (audioReq.duration || 5) : Math.round(textLength / 12.5);

        return {
            provider: 'elevenlabs',
            capability: req.capability,
            outputUrl: dataUri,
            outputBase64: b64,
            cost,
            metadata: {
                model: modelId,
                voiceId: audioReq.voiceId || DEFAULT_VOICE_ID,
                textLength,
                outputFormat: format,
                estimatedDurationSec: estimatedDuration,
                audioSizeBytes: buffer.byteLength,
                responseMode: 'binary',
            },
        };
    },

    // Surface 5b: Response Type
    // ElevenLabs returns raw audio bytes (audio/mpeg or audio/wav).
    // 'binary' tells the dispatcher to call response.arrayBuffer()
    // and pass the ArrayBuffer to responseTransformer.
    responseType: 'binary',

    // Surface 6: Async Lifecycle
    // ElevenLabs TTS is sync (streaming response). No async lifecycle.
    // Omitted — the routing dispatcher takes the sync path.

    // Surface 7: Cost Estimator
    // Character-based pricing (first non-time-based unit in the registry)
    // Phase 2 flag: cross-capability cost comparison needs normalization
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const audioReq = req as AudioGenerationRequest;
        if (req.capability === 'sound-effects') {
            const c = sfxCost(audioReq.duration || 5);
            return c == null ? { min: 0, max: 0, unit: 'no published price' } : { min: c, max: c, unit: '$0.002 / second (SFX v3, ElevenLabs direct)' };
        }
        const textLength = (audioReq.text || req.prompt || '').length;
        const modelId = currentModelId('elevenlabs', req.providerOptions?.model as string || DEFAULT_MODEL);
        const c = ttsCost(modelId, textLength);
        return c == null ? { min: 0, max: 0, unit: `${modelId}: no published price for this length` } : { min: c, max: c, unit: `${textLength} chars (${modelId})` };
    },

    // Surface 8: Error Mapper
    errorMapper: mapElevenLabsError,
};
