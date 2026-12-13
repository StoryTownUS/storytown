/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifests: sound on a fal.ai key (Bridge step 4, Axon 2026-11-06)

   The fal sound engines the audio router used to call by hand (its own falRun queue
   helper), moved here UNCHANGED: same endpoints, same parameters, same prices. One
   factory, one fal queue lifecycle — never a second copy of the queue code.

     fal-elevenlabs-v3      text-to-speech    fal-ai/elevenlabs/tts/eleven-v3
     fal-elevenlabs-sfx     sound-effects     fal-ai/elevenlabs/sound-effects/v3   (v2 retired 2026-11-24 swap)
     fal-cassette-sfx       sound-effects     cassetteai/sound-effects-generator
     fal-elevenlabs-music   music-generation  fal-ai/elevenlabs/music
     fal-stable-audio-25    music-generation  fal-ai/stable-audio-25/text-to-audio

   Endpoints/params as checked against fal's own schema 2026-10-18 (audio-router history);
   prices = THE ONE audio price table (../audio-pricing.ts), never a copy.
   Sound-effect/music settings ride `providerOptions` (genre, instrumental); the length rides
   `duration` (seconds). NODE-SAFE: no Node-only imports (registry is in the client bundle).
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest, GenerationRequest, AudioGenerationRequest, GenerationResult,
    CostEstimate, MappedError, Capability,
} from '../types';
import { validateFalKey } from '../fal-key-check';
import { audioCostUsd } from '../audio-pricing';
import { ProviderJobFailedError } from '../provider-job-failed';

function mapFalError(label: string) {
    return (status: number, body?: string): MappedError => {
        const b = (body || '').toLowerCase();
        if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: 'fal.ai API key is invalid or expired. Check Settings.', retryable: false };
        if (status === 429) return { category: 'rate_limited', userMessage: 'fal.ai rate limit reached. Wait a moment and try again.', retryable: true };
        if (status === 402 || b.includes('insufficient') || b.includes('credit') || b.includes('balance')) return { category: 'insufficient_credits', userMessage: 'Insufficient fal.ai credits. Add funds at fal.ai/dashboard.', retryable: false };
        return { category: 'unknown', userMessage: `fal.ai ${label} error (${status}): ${(body || 'Unknown error').slice(0, 200)}`, retryable: status >= 500 };
    };
}

const opt = (req: GenerationRequest) => (req.providerOptions ?? {}) as Record<string, unknown>;
const textOf = (req: GenerationRequest) => (req as AudioGenerationRequest).text || req.prompt || '';
const lenOf = (req: GenerationRequest) => (req as AudioGenerationRequest).duration;

interface FalAudioSpec {
    id: string;
    name: string;              // the maker's official model name
    /** The maker's page the name was read on + date (ModelSpec.sourceUrl/checkedAt, model-names-docs). */
    sourceUrl: string;
    checkedAt: string;
    description: string;
    capability: Capability;
    priority: number;
    endpoint: string;
    modelId: string;
    unit: string;
    costPerUnit: number;
    body: (req: GenerationRequest) => Record<string, unknown>;
    /** Billed cost for this request (the ONE price table), or null when fal publishes no single rate. */
    cost: (req: GenerationRequest) => number | null;
    /** Seconds of audio this request asks for (for the result). */
    seconds: (req: GenerationRequest) => number | undefined;
}

function falAudioManifest(s: FalAudioSpec): ProviderManifest {
    const auth = (key: string) => ({ Authorization: `Key ${key}` });
    return {
        id: s.id,
        name: s.name,
        organization: 'fal.ai',
        falEndpoints: [s.endpoint],
        description: s.description,
        billingUrl: 'https://fal.ai/dashboard/billing',
        brandColor: 'hsl(150, 60%, 45%)',
        capabilities: [s.capability],
        priority: s.priority,
        resolutions: [],
        wireVerified: true, // PROVEN 2026-11-06 (Axon S4 + step 7): fal key only — Eleven v3, SFX v2, Stable Audio 2.5, ElevenLabs Music, CassetteAI all real
        aggregator: true,
        auth: {
            type: 'apiKey',
            envVar: 'FAL_KEY',
            clientField: 'falKey',
            signupUrl: 'https://fal.ai/dashboard/keys',
            validate: validateFalKey,
            injectAuth: (url, headers, key) => ({ url, headers: { ...headers, ...auth(key) } }),
        },
        models: [{ id: s.modelId, name: s.name, sourceUrl: s.sourceUrl, checkedAt: s.checkedAt, technicalName: s.endpoint, costPerUnit: s.costPerUnit, unit: s.unit as never }],

        requestTransformer: (req: GenerationRequest) => ({
            url: `https://queue.fal.run/${s.endpoint}`,
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: s.body(req),
        }),

        responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
            const r = raw as { audio?: { url?: string }; audio_file?: { url?: string }; output?: { url?: string } };
            const url = r?.audio?.url || r?.audio_file?.url || r?.output?.url || '';
            if (!url) throw new Error(`fal.ai ${s.name} returned no audio`);
            return {
                provider: s.id,
                capability: req.capability,
                outputUrl: url,
                cdnUrl: url,
                cost: s.cost(req) ?? 0,
                metadata: { model: s.modelId, estimatedDurationSec: s.seconds(req), priced: s.cost(req) !== null },
            };
        },
        responseType: 'json',

        asyncLifecycle: {
            submit: async (reqBody: Record<string, unknown>, key: string) => {
                const res = await fetch(`https://queue.fal.run/${s.endpoint}`, {
                    method: 'POST', headers: { ...auth(key), 'Content-Type': 'application/json' }, body: JSON.stringify(reqBody),
                });
                if (!res.ok) throw new Error(`fal.ai ${s.name} submit error (${res.status}): ${(await res.text()).slice(0, 300)}`);
                const d = await res.json() as { request_id: string; status_url?: string; response_url?: string };
                const base = s.endpoint.split('/').slice(0, 2).join('/');
                const statusUrl = d.status_url || `https://queue.fal.run/${base}/requests/${d.request_id}/status`;
                const responseUrl = d.response_url || `https://queue.fal.run/${base}/requests/${d.request_id}`;
                return { jobId: `${d.request_id}|${base}`, pollUrl: `${statusUrl}|||${responseUrl}` };
            },
            poll: async (pollUrl: string, key: string) => {
                const [statusUrl, responseUrl] = pollUrl.split('|||');
                const res = await fetch(statusUrl, { headers: auth(key) });
                if (!res.ok) { console.warn(`[${s.id}] poll HTTP ${res.status}`); return { done: false }; }
                const d = await res.json() as { status: string; error?: string; response_url?: string };
                if (d.status === 'FAILED') throw new ProviderJobFailedError(`fal.ai ${s.name} failed: ${d.error || 'no reason given'}`);
                if (d.status !== 'COMPLETED') return { done: false };
                const out = await fetch(d.response_url || responseUrl, { headers: auth(key) });
                if (!out.ok) throw new Error(`fal.ai ${s.name} result error (${out.status}): ${(await out.text()).slice(0, 200)}`);
                return { done: true, result: await out.json() };
            },
            cancel: async (jobId: string, key: string) => {
                const [requestId, base] = jobId.split('|');
                try {
                    await fetch(`https://queue.fal.run/${base}/requests/${requestId}/cancel`, { method: 'PUT', headers: auth(key) });
                } catch { /* best-effort cancel; the job itself already failed or finished */ }
            },
        },

        costEstimator: (req: GenerationRequest): CostEstimate => {
            const c = s.cost(req);
            return c === null
                ? { min: 0, max: 0, unit: `${s.name}: fal publishes no single rate — ask before running` }
                : { min: c, max: c, unit: `${s.name} (${s.unit})` };
        },
        errorMapper: mapFalError(s.name),
    };
}

// SFX v3: duration_seconds 0.5–30 (fal v3 schema + ElevenLabs API reference).
const sfxLen = (req: GenerationRequest) => { const d = lenOf(req); return d ? Math.max(0.5, Math.min(30, d)) : undefined; };
const musicLen = (req: GenerationRequest) => Math.max(3, Math.min(600, lenOf(req) || 30));
const stableLen = (req: GenerationRequest) => Math.max(1, Math.min(190, Math.round(lenOf(req) || 30)));
const genre = (req: GenerationRequest) => (opt(req).genre as string | undefined) || '';
const instrumental = (req: GenerationRequest) => (opt(req).instrumental as boolean | undefined) ?? true;

export const falElevenlabsV3Manifest = falAudioManifest({
    id: 'fal-elevenlabs-v3',
    name: 'Eleven v3',
    sourceUrl: 'https://elevenlabs.io/docs/models',
    checkedAt: '2026-11-24',
    description: 'ElevenLabs Eleven v3 text-to-speech on a fal.ai key.',
    capability: 'text-to-speech',
    priority: 2,
    endpoint: 'fal-ai/elevenlabs/tts/eleven-v3',
    modelId: 'eleven-v3',
    unit: 'per-1k-chars',
    costPerUnit: 0.10,
    body: (req) => {
        const a = req as AudioGenerationRequest;
        const o = opt(req);
        return {
            text: textOf(req),
            ...(a.voiceId && { voice: a.voiceId }),
            ...(typeof o.languageCode === 'string' && { language_code: o.languageCode }),
            ...(a.voiceSettings?.stability != null && { stability: Math.max(0, Math.min(1, a.voiceSettings.stability)) }),
        };
    },
    cost: (req) => audioCostUsd('elevenlabs-v3-fal', { characters: textOf(req).length }),
    seconds: (req) => Math.round(textOf(req).length / 12.5),
});

// RETIRED-MODELS-SWAP (owner GO 2026-11-24): fal-ai/elevenlabs/sound-effects/v2 → /v3. fal's v2 page: "This model will be
// removed on February 1, 2027. Migrate to ElevenLabs Sound Effects V3"; ElevenLabs: eleven_text_to_sound_v2 deprecated,
// removed Mar 1, 2027, replacement eleven_text_to_sound_v3 (heading "SFX v3", https://elevenlabs.io/docs/models).
// v3 schema (https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai/elevenlabs/sound-effects/v3): text (≤450),
// duration_seconds 0.5–30 | null, prompt_influence, loop, output_format. Price "$0.002 per second"
// (https://fal.ai/models/fal-ai/elevenlabs/sound-effects/v3). A saved v2 pick runs v3 and says so (../retired-models.ts).
export const falElevenlabsSfxManifest = falAudioManifest({
    id: 'fal-elevenlabs-sfx',
    name: 'SFX v3',
    sourceUrl: 'https://elevenlabs.io/docs/models',
    checkedAt: '2026-11-24',
    description: 'ElevenLabs SFX v3 sound effects on a fal.ai key.',
    capability: 'sound-effects',
    priority: 3,
    endpoint: 'fal-ai/elevenlabs/sound-effects/v3',
    modelId: 'sound-effects-v3',
    unit: 'per-second',
    costPerUnit: 0.002,
    body: (req) => { const d = sfxLen(req); return { text: req.prompt, ...(d && { duration_seconds: d }) }; },
    cost: (req) => audioCostUsd('elevenlabs-sfx-v3-fal', { seconds: sfxLen(req) ?? 5 }),
    seconds: (req) => sfxLen(req) ?? 5,
});

export const falCassetteSfxManifest = falAudioManifest({
    id: 'fal-cassette-sfx',
    name: 'CassetteAI Sound Effects',
    sourceUrl: 'https://fal.ai/models/cassetteai/sound-effects-generator/api',
    checkedAt: '2026-11-24',
    description: 'CassetteAI sound effects on a fal.ai key (fast, up to 30 s).',
    capability: 'sound-effects',
    priority: 4,
    endpoint: 'cassetteai/sound-effects-generator',
    modelId: 'sound-effects-generator',
    unit: 'per-generation',
    costPerUnit: 0.01, // verified 2026-11-07 https://fal.ai/models/cassetteai/sound-effects-generator ("$0.01 per generations")
    body: (req) => ({ prompt: req.prompt, duration: lenOf(req) || 5 }),
    cost: () => audioCostUsd('cassette-sfx-fal', { seconds: 5 }), // flat per-request; seconds arg unused for this basis
    seconds: (req) => lenOf(req) || 5,
});

export const falElevenlabsMusicManifest = falAudioManifest({
    id: 'fal-elevenlabs-music',
    name: 'Eleven Music',
    sourceUrl: 'https://elevenlabs.io/docs/models',
    checkedAt: '2026-11-24',
    description: 'ElevenLabs Music on a fal.ai key.',
    capability: 'music-generation',
    priority: 3,
    endpoint: 'fal-ai/elevenlabs/music',
    modelId: 'music',
    unit: 'per-minute',
    costPerUnit: 0.60,
    body: (req) => ({
        prompt: `${genre(req) ? genre(req) + ' — ' : ''}${req.prompt}`,
        music_length_ms: Math.round(musicLen(req) * 1000),
        force_instrumental: instrumental(req),
    }),
    cost: (req) => audioCostUsd('elevenlabs-music-fal', { seconds: musicLen(req) }),
    seconds: musicLen,
});

export const falStableAudio25Manifest = falAudioManifest({
    id: 'fal-stable-audio-25',
    name: 'Stable Audio 2.5',
    sourceUrl: 'https://docs.stability.ai/api-reference/stable-audio-2/text-to-audio.md',
    checkedAt: '2026-11-24',
    description: 'Stability AI Stable Audio 2.5 on a fal.ai key.',
    capability: 'music-generation',
    priority: 4,
    endpoint: 'fal-ai/stable-audio-25/text-to-audio',
    modelId: 'stable-audio-25',
    unit: 'per-generation',
    costPerUnit: 0.20,
    body: (req) => ({
        prompt: `${genre(req) ? genre(req) + ' ' : ''}${req.prompt}${instrumental(req) ? ', instrumental, no vocals' : ''}`,
        seconds_total: stableLen(req),
    }),
    cost: (req) => audioCostUsd('stable-audio-25-fal', { seconds: stableLen(req) }),
    seconds: stableLen,
});
