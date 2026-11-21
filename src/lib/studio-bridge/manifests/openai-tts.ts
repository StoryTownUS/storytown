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
   generation through a real account — Alejandro has not yet approved + run
   the ~$0.001 live check (item 4 of t_4d00c360). Flip nothing further here;
   if the live check surfaces a wire mismatch, fix forward and keep the flag
   accurate.

   Pricing (verified 2026-10-17 against platform.openai.com/docs/guides/text-to-speech):
     - tts-1:     $15.00 / 1M characters  → $0.015 / 1k chars
     - tts-1-hd:  $30.00 / 1M characters  → $0.03  / 1k chars  (DEFAULT — matches
       the retired legacy VOICE_PROVIDERS['openai-tts'] default in audio-router.ts)
   gpt-4o-mini-tts is deliberately NOT modeled here — it is billed per input/output
   TOKEN (not characters), which doesn't fit this manifest's per-1k-chars cost unit
   without a token-estimation layer. Add it as a follow-up if/when needed.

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
const DEFAULT_MODEL = 'tts-1-hd';

// ─── Pricing ───
// Per-1000-characters, USD. Verified 2026-10-17 against OpenAI's published
// text-to-speech pricing page (platform.openai.com/docs/guides/text-to-speech).
const TTS_COST_PER_1K_CHARS: Record<string, number> = {
    'tts-1': 0.015,
    'tts-1-hd': 0.03,
};

function costPer1kChars(modelId: string): number {
    return TTS_COST_PER_1K_CHARS[modelId] ?? TTS_COST_PER_1K_CHARS[DEFAULT_MODEL];
}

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
    description: 'OpenAI text-to-speech (tts-1 / tts-1-hd) via the Audio API.',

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
            id: 'tts-1-hd',
            name: 'TTS-1 HD',
            technicalName: 'tts-1-hd',
            costPerUnit: 0.03,
            unit: 'per-1k-chars',
            supportedFeatures: ['high-quality'],
        },
        {
            id: 'tts-1',
            name: 'TTS-1',
            technicalName: 'tts-1',
            costPerUnit: 0.015,
            unit: 'per-1k-chars',
            supportedFeatures: ['low-latency'],
        },
    ],

    // Surface 4: Request Transformer
    // POST /v1/audio/speech — { model, input, voice, response_format, speed }
    requestTransformer: (req: GenerationRequest) => {
        const audioReq = req as AudioGenerationRequest;
        const modelId = (req.providerOptions?.model as string) || DEFAULT_MODEL;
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
        const modelId = (req.providerOptions?.model as string) || DEFAULT_MODEL;
        const buffer = raw as ArrayBuffer;

        const b64 = Buffer.from(buffer).toString('base64');
        const dataUri = `data:audio/mpeg;base64,${b64}`;

        const textLength = (audioReq.text || req.prompt || '').length;
        const cost = (textLength / 1000) * costPer1kChars(modelId);

        // Estimate duration: ~150 words/min ≈ 5 chars/word ≈ 12.5 chars/sec
        const estimatedDuration = Math.round(textLength / 12.5);

        return {
            provider: 'openai-tts',
            capability: req.capability,
            outputUrl: dataUri,
            outputBase64: b64,
            cost,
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
        const modelId = (req.providerOptions?.model as string) || DEFAULT_MODEL;
        const rate = costPer1kChars(modelId);
        const cost = (textLength / 1000) * rate;

        return {
            min: cost,
            max: cost,
            unit: `${textLength} chars × $${rate.toFixed(3)}/1k chars (${modelId})`,
        };
    },

    // Surface 8: Error Mapper
    errorMapper: mapOpenAITTSError,
};
