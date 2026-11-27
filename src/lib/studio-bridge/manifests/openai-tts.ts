/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: openai-tts

   Provider: OpenAI (Text-to-Speech)
   Capabilities: text-to-speech
   Auth: API key (OPENAI_API_KEY) — Bearer header (same key as `openai` /
   `openai-llm`, different manifest id so verification is per-capability).

   ── WHY THIS MANIFEST EXISTS (t_4d00c360) ──
   TTS used to live inside the `openai` (GPT Image 2) manifest, sharing its
   single `wireVerified: false` flag (gpt-image-2 not live-tested yet). Because
   getVerifiedProvidersForCapability() filters the WHOLE manifest on that one
   flag, an unverified IMAGE model silently blocked verified-grade SPEECH for
   any user holding only an OpenAI key — a MissingKeyError fired even though
   the key was present and the TTS wire is unrelated to gpt-image-2.
   Splitting into its own manifest makes verification per-capability without
   adding a capability-level field to ProviderManifest.

   Endpoint: POST https://api.openai.com/v1/audio/speech
     https://developers.openai.com/api/reference/resources/audio/subresources/speech/methods/create
     https://platform.openai.com/docs/guides/text-to-speech
   Request: { model, input, voice, response_format?, speed? } → JSON body.
   Response: raw audio bytes (mp3 by default) — binary responseType, same
   decode pattern as `elevenlabs.ts` (response.arrayBuffer() → base64 data URI).

   wireVerified: TRUE — verified against OpenAI's official API reference
   (request/response shape, Bearer auth, binary audio/mpeg body) using the
   same confidence bar as other docs-verified manifests in this registry
   (e.g. openrouter-llm.ts "verified against docs"). This is NOT yet a live
   generation through a real account — the owner has not yet approved + run
   the ~$0.001 live check (item 4 of t_4d00c360). Flip nothing further here;
   if the live check surfaces a wire mismatch, fix forward and keep the flag
   accurate.

   MODEL (owner 2026-11-24, model-names-docs): GPT-4o mini TTS (`gpt-4o-mini-tts`).
     OpenAI deprecated tts-1 / tts-1-hd on Oct 1, 2026 (shutdown Jan 6, 2027) and lists
     `gpt-realtime-2.1-mini` as the replacement — but that model runs only on the Realtime API
     ("isn't a supported model for /v1/audio/speech"). The text-to-speech guide's /v1/audio/speech
     model is gpt-4o-mini-tts, so that is what this door runs. ⚠ It is ALSO deprecated with the same
     Jan 6, 2027 shutdown: a Realtime-API door is needed before then (no /audio/speech model remains).
       https://developers.openai.com/api/docs/deprecations#2026-10-01-text-to-speech-models
       https://developers.openai.com/api/docs/guides/text-to-speech
       https://developers.openai.com/api/docs/models/gpt-4o-mini-tts
     Request (API reference): input ≤ 4096 chars, 13 voices, `instructions` (not sent yet), speed 0.25–4.0,
     response_format mp3|opus|aac|flac|wav|pcm.

   Pricing: OpenAI bills it by TOKENS — $0.60 / 1M text input tokens + $12.00 / 1M audio output
   tokens (developers.openai.com/api/docs/pricing, read 2026-11-24). OpenAI publishes NO per-character
   or per-minute rate for it, so this door states no $ before the run (sound-cell `priceNote`, same rule
   as Hedra) — never a guessed number.

   Extracted from: src/lib/ai/audio-router.ts VOICE_PROVIDERS['openai-tts']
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

const OPENAI_BASE_URL = 'https://api.openai.com';
const DEFAULT_VOICE = 'alloy';
const DEFAULT_MODEL = 'gpt-4o-mini-tts';
/** The two deprecated ids a saved project may still name — they run the current model (sound-cell says so). */
const DEPRECATED_MODELS = new Set(['tts-1', 'tts-1-hd']);
const modelOf = (req: GenerationRequest) => {
    const m = (req.providerOptions?.model as string) || DEFAULT_MODEL;
    return DEPRECATED_MODELS.has(m) ? DEFAULT_MODEL : m;
};

// ─── Key Validation ───
// Same validation as `openai`/`openai-llm` — one key, multiple manifests.
async function validateOpenAIKey(key: string): Promise<ValidationResult> {
    if (!key || key.length < 10) {
        return { ok: false, reason: 'Key too short' };
    }
    try {
        const res = await fetch(`${OPENAI_BASE_URL}/v1/models`, {
            headers: { 'Authorization': `Bearer ${key}` },
        });
        if (res.status === 401) {
            return { ok: false, reason: 'Invalid API key' };
        }
        if (res.status === 403) {
            return { ok: false, reason: 'API key lacks permissions' };
        }
        return { ok: true };
    } catch {
        if (key.startsWith('sk-') || key.length > 30) {
            return { ok: true, reason: 'Network error, accepted by format' };
        }
        return { ok: false, reason: 'Network error during validation' };
    }
}

// ─── Error Mapping ───
function mapOpenAITTSError(status: number, body?: string): MappedError {
    const bodyLower = (body || '').toLowerCase();

    if (status === 401) {
        return {
            category: 'auth_failed',
            userMessage: 'OpenAI API key is invalid. Check Settings.',
            retryable: false,
        };
    }
    // H-RUN-100 (copied from openai-llm.ts errorMapper): OpenAI answers an EMPTY account with 429 too
    // ("insufficient_quota" / "You have no credits remaining") — that is not busy and never comes back on a retry.
    if (status === 429 && /insufficient_quota|no credits|exceeded your current quota/i.test(body || '')) {
        return {
            category: 'insufficient_credits',
            userMessage: 'Your OpenAI account has no credit left. Add credit at OpenAI, then try again.',
            retryable: false,
        };
    }
    if (status === 429) {
        return {
            category: 'rate_limited',
            userMessage: 'OpenAI rate limit reached. Wait and retry.',
            retryable: true,
        };
    }
    if (status === 402 || bodyLower.includes('billing') || bodyLower.includes('quota')) {
        return {
            category: 'insufficient_credits',
            userMessage: 'OpenAI billing issue. Check your account at platform.openai.com.',
            retryable: false,
        };
    }
    if (bodyLower.includes('safety') || bodyLower.includes('content_policy') || bodyLower.includes('rejected')) {
        return {
            category: 'content_filtered',
            userMessage: 'OpenAI content policy triggered. Revise the text.',
            retryable: false,
        };
    }
    return {
        category: 'unknown',
        userMessage: `OpenAI TTS error (${status}): ${(body || 'Unknown error').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

// ─── The Manifest ───

export const openaiTTSManifest: ProviderManifest = {
    id: 'openai-tts',
    name: 'OpenAI Voice',
    organization: 'OpenAI',
    description: 'OpenAI text-to-speech (GPT-4o mini TTS) via the Audio API.',

    billingUrl: 'https://platform.openai.com/usage',
    brandColor: 'hsl(170, 55%, 42%)',

    // Surface 1: Capabilities — TTS ONLY. Image lives in the separate `openai`
    // manifest so one provider's unverified model can never gate the other.
    capabilities: ['text-to-speech'],
    priority: 2, // Behind ElevenLabs (priority 1) — ElevenLabs remains the default voice.

    // M3.3: Resolution + Wire Verification (N/A for audio)
    resolutions: [],
    wireVerified: true, // Verified against official docs — see header comment.

    // Surface 2: Auth — same key as `openai` / `openai-llm` (OPENAI_API_KEY / openaiKey).
    auth: {
        type: 'apiKey',
        envVar: 'OPENAI_API_KEY',
        clientField: 'openaiKey',
        signupUrl: 'https://platform.openai.com/api-keys',
        validate: validateOpenAIKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, 'Authorization': `Bearer ${key}` },
        }),
    },

    // Surface 3: Models
    models: [
        {
            id: 'gpt-4o-mini-tts',
            name: 'GPT-4o mini TTS',
            technicalName: 'gpt-4o-mini-tts',
            sourceUrl: 'https://developers.openai.com/api/docs/models/gpt-4o-mini-tts',
            checkedAt: '2026-11-24',
            // Token-billed (see header): no per-character rate is published → 0 here, never shown as a price.
            costPerUnit: 0,
            unit: 'per-1k-chars',
            supportedFeatures: ['high-quality'],
        },
    ],

    // Surface 4: Request Transformer
    // POST /v1/audio/speech — { model, input, voice, response_format, speed }
    requestTransformer: (req: GenerationRequest) => {
        const audioReq = req as AudioGenerationRequest;
        const modelId = modelOf(req);
        const voice = audioReq.voiceId || DEFAULT_VOICE;
        const speed = audioReq.voiceSettings?.speed;

        const body: Record<string, unknown> = {
            model: modelId,
            input: audioReq.text || req.prompt,
            voice,
            response_format: 'mp3',
        };
        if (speed != null) {
            body.speed = speed;
        }

        return {
            url: `${OPENAI_BASE_URL}/v1/audio/speech`,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body,
        };
    },

    // Surface 5: Response Transformer
    // The dispatcher calls response.arrayBuffer() for responseType: 'binary'
    // and passes the ArrayBuffer as `raw` (same pattern as elevenlabs.ts).
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const audioReq = req as AudioGenerationRequest;
        const modelId = modelOf(req);
        const buffer = raw as ArrayBuffer;

        const b64 = Buffer.from(buffer).toString('base64');
        const dataUri = `data:audio/mpeg;base64,${b64}`;

        const textLength = (audioReq.text || req.prompt || '').length;

        // Estimate duration: ~150 words/min ≈ 5 chars/word ≈ 12.5 chars/sec
        const estimatedDuration = Math.round(textLength / 12.5);

        return {
            provider: 'openai-tts',
            capability: req.capability,
            outputUrl: dataUri,
            outputBase64: b64,
            cost: null, // token-billed; OpenAI's binary reply carries no token count (see header)
            metadata: {
                model: modelId,
                voiceId: audioReq.voiceId || DEFAULT_VOICE,
                textLength,
                estimatedDurationSec: estimatedDuration,
                audioSizeBytes: buffer.byteLength,
                responseMode: 'binary',
            },
        };
    },

    // Surface 5b: Response Type — raw audio bytes (mp3), same as elevenlabs.ts.
    responseType: 'binary',

    // Surface 6: Async Lifecycle — omitted (OpenAI TTS is sync).

    // Surface 7: Cost Estimator
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const audioReq = req as AudioGenerationRequest;
        const textLength = (audioReq.text || req.prompt || '').length;
        return {
            min: 0,
            max: 0,
            unit: `${textLength} chars — ${modelOf(req)} bills by tokens; OpenAI publishes no per-character price`,
        };
    },

    // Surface 8: Error Mapper
    errorMapper: mapOpenAITTSError,
};
