/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: fal-elevenlabs-v4 (text-to-speech via fal.ai)

   Provider: fal.ai · ElevenLabs Eleven V4
   Capability: text-to-speech — a SECOND route into the same capability the
   direct `elevenlabs.ts` manifest already serves, for users who hold a fal
   key (not a direct ElevenLabs key). priority 2, behind the direct manifest.
   Auth: API key (FAL_KEY) — BYOK, house law 1 (reuses the fal key).

   Endpoint verified against fal's official schema (2026-11-06):
     https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/elevenlabs/tts/eleven-v4
     POST https://queue.fal.run/fal-ai/elevenlabs/tts/eleven-v4   (async queue)
     https://fal.ai/models/fal-ai/elevenlabs/tts/eleven-v4/api
   Input:  { text (required, <=5000 chars), voice? (default "Rachel"), stability?
             (0-1, default 0.5), similarity_boost? (0-1, default 0.75), seed?,
             language_code?, output_format? (default "mp3_44100_128"),
             apply_text_normalization? ("auto"|"on"|"off"), timestamps? (bool) }
   Output: { audio: { url, content_type, file_name, file_size }, timestamps? }

   Price verified (2026-11-06) against https://fal.ai/models/elevenlabs/tts/eleven-v4 —
   "Your request will cost $0.08 per 1000 character."

   ASYNC QUEUE (fal.ai submit → poll status → fetch result), mirrors fal-iclight's
   asyncLifecycle exactly (same raw-HTTP queue API conventions).
   wireVerified: false — not yet live-tested by a real fal generation.

   NODE-SAFE: no sharp/fs/child_process import (registry.ts is imported by the client
   bundle via SettingsPanel). Any Node-only work stays in the API route.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    AudioGenerationRequest,
    GenerationResult,
    CostEstimate,
    MappedError,
} from '../types';
import { validateFalKey } from '../fal-key-check';
import { ProviderJobFailedError } from '../provider-job-failed';

function mapFalError(status: number, body?: string): MappedError {
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('credit')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
    return { category: 'unknown', userMessage: `fal.ai Eleven v4 error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
}

const FAL_ELEVEN_V4_ENDPOINT = 'fal-ai/elevenlabs/tts/eleven-v4';
const COST_PER_1K_CHARS = 0.08; // fal's own rate, verified 2026-11-06

function costForText(text: string): number {
    return (text.length / 1000) * COST_PER_1K_CHARS;
}

export const falElevenlabsV4Manifest: ProviderManifest = {
    id: 'fal-elevenlabs-v4',
    name: 'Eleven V4 (via fal.ai)',
    organization: 'fal.ai',
    falEndpoints: ['fal-ai/elevenlabs/tts/eleven-v4'],
    description: 'ElevenLabs Eleven V4 text-to-speech, routed through fal.ai — for users with a fal key but no direct ElevenLabs key.',

    billingUrl: 'https://fal.ai/dashboard/billing',
    brandColor: 'hsl(150, 60%, 45%)',

    // Same surface as the direct ElevenLabs manifest; priority 2 keeps that one
    // (direct account, dedicated rates) the default when the user holds both keys.
    capabilities: ['text-to-speech'],
    priority: 2,

    resolutions: [],
    wireVerified: true, // PROVEN 2026-11-06 (Axon step 7): fal key only, picked Eleven v4 → real speech, 5s
    aggregator: true,

    auth: {
        type: 'apiKey',
        envVar: 'FAL_KEY',
        clientField: 'falKey',
        signupUrl: 'https://fal.ai/dashboard/keys',
        validate: validateFalKey,
        injectAuth: (url, headers, key) => ({
            url,
            headers: { ...headers, 'Authorization': `Key ${key}` },
        }),
    },

    models: [
        {
            id: 'eleven-v4',
            name: 'Eleven v4',
            sourceUrl: 'https://elevenlabs.io/docs/models',
            checkedAt: '2026-11-24',
            technicalName: FAL_ELEVEN_V4_ENDPOINT,
            costPerUnit: COST_PER_1K_CHARS,
            unit: 'per-1k-chars',
            supportedFeatures: ['audio-tags', 'ipa-pronunciation', 'character-timestamps'],
        },
    ],

    // Request: fal-ai/elevenlabs/tts/eleven-v4 { text, voice, stability, similarity_boost, ... }
    requestTransformer: (req: GenerationRequest) => {
        const audioReq = req as AudioGenerationRequest;
        const opts = (req.providerOptions ?? {}) as Record<string, unknown>;
        const text = audioReq.text || req.prompt || '';
        if (!text) throw new Error('fal-elevenlabs-v4 requires text (req.text / req.prompt).');
        return {
            url: `https://queue.fal.run/${FAL_ELEVEN_V4_ENDPOINT}`,
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: {
                text,
                voice: audioReq.voiceId || (opts.voice as string) || 'Rachel',
                stability: audioReq.voiceSettings?.stability ?? 0.5,
                similarity_boost: audioReq.voiceSettings?.similarityBoost ?? 0.75,
                output_format: audioReq.outputFormat || 'mp3_44100_128',
                apply_text_normalization: 'auto',
                ...(typeof opts.seed === 'number' ? { seed: opts.seed } : {}),
                ...(typeof opts.languageCode === 'string' ? { language_code: opts.languageCode } : {}),
            },
        };
    },

    // Response: { audio: { url }, timestamps? }
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const audioReq = req as AudioGenerationRequest;
        const data = raw as { audio?: { url?: string; file_size?: number }; timestamps?: unknown };
        const url = data?.audio?.url || '';
        if (!url) throw new Error('fal.ai Eleven v4 returned no audio URL');
        const text = audioReq.text || req.prompt || '';
        return {
            provider: 'fal-elevenlabs-v4',
            capability: req.capability,
            outputUrl: url,
            cdnUrl: url,
            cost: costForText(text),
            metadata: {
                model: 'eleven-v4',
                textLength: text.length,
                audioSizeBytes: data?.audio?.file_size,
                timestamps: data?.timestamps ?? undefined,
            },
        };
    },

    responseType: 'json',

    // Async queue — identical conventions to fal-iclight's asyncLifecycle.
    asyncLifecycle: {
        submit: async (reqBody: Record<string, unknown>, key: string) => {
            const submitRes = await fetch(`https://queue.fal.run/${FAL_ELEVEN_V4_ENDPOINT}`, {
                method: 'POST',
                headers: { 'Authorization': `Key ${key}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(reqBody),
            });
            if (!submitRes.ok) {
                const err = await submitRes.text();
                throw new Error(`fal.ai Eleven v4 submit error (${submitRes.status}): ${err.slice(0, 300)}`);
            }
            const submitData = await submitRes.json() as { request_id: string; status_url?: string; response_url?: string };
            const requestId = submitData.request_id;
            const statusUrl = submitData.status_url || `https://queue.fal.run/${FAL_ELEVEN_V4_ENDPOINT}/requests/${requestId}/status`;
            const responseUrl = submitData.response_url || `https://queue.fal.run/${FAL_ELEVEN_V4_ENDPOINT}/requests/${requestId}/response`;
            return { jobId: `${requestId}|${responseUrl}`, pollUrl: `${statusUrl}|||${responseUrl}` };
        },

        poll: async (pollUrl: string, key: string) => {
            const [statusUrl, responseUrl] = pollUrl.split('|||');
            const res = await fetch(statusUrl, { headers: { 'Authorization': `Key ${key}` } });
            if (!res.ok) {
                console.warn(`[fal-elevenlabs-v4] Poll non-ok: HTTP ${res.status}`);
                return { done: false };
            }
            const data = await res.json() as { status: string; error?: string; response_url?: string };
            if (data.status === 'FAILED') {
                throw new ProviderJobFailedError(`fal.ai Eleven v4 generation failed: ${data.error || 'Unknown error'}`);
            }
            if (data.status === 'COMPLETED') {
                const resultUrl = data.response_url || responseUrl;
                let resultRes: Response | null = null;
                let lastErr = '';
                for (let attempt = 0; attempt < 3; attempt++) {
                    if (attempt > 0) await new Promise(r => setTimeout(r, attempt * 2000));
                    resultRes = await fetch(resultUrl, { headers: { 'Authorization': `Key ${key}` } });
                    if (resultRes.ok) break;
                    const errBody = await resultRes.text().catch(() => '(unreadable)');
                    lastErr = `HTTP ${resultRes.status}: ${errBody.slice(0, 300)}`;
                }
                if (!resultRes?.ok) throw new Error(`fal.ai Eleven v4 result fetch failed: ${lastErr}`);
                const result = await resultRes.json();
                return { done: true, result };
            }
            return { done: false };
        },

        cancel: async (jobId: string, key: string) => {
            const requestId = jobId.split('|')[0];
            try {
                await fetch(`https://queue.fal.run/${FAL_ELEVEN_V4_ENDPOINT}/requests/${requestId}/cancel`, {
                    method: 'PUT',
                    headers: { 'Authorization': `Key ${key}` },
                });
            } catch { /* best-effort */ }
        },
    },

    costEstimator: (req: GenerationRequest): CostEstimate => {
        const audioReq = req as AudioGenerationRequest;
        const text = audioReq.text || req.prompt || '';
        const cost = costForText(text);
        return { min: cost, max: cost, unit: `${text.length} chars × $${COST_PER_1K_CHARS}/1k chars (eleven-v4)` };
    },

    errorMapper: mapFalError,
};
