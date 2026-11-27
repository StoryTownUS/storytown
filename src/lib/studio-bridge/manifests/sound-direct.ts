/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifests: sound on the maker's OWN key (GRID-GAPS, owner 2026-11-11)

   Two sound makers the old audio router called by hand stopped running when sound moved onto the
   grid (SOUND-GRID: the grid is the list). They are grid doors again, through route() + runGate:

     stability-audio  stable-audio-2.5   music + sound effects   Stability key
       POST https://api.stability.ai/v2beta/audio/stable-audio-2/text-to-audio  (multipart/form-data;
       prompt, duration 1–190 s, model 'stable-audio-2.5', output_format mp3; accept application/json →
       { audio: base64 }). Read off Stability's own OpenAPI (api.stability.ai/v2alpha/openapi, 2026-11-11).
       The old router posted JSON to /v2beta/audio/generate — a path that is not in that spec.
     minimax-tts      speech-2.8-hd / speech-2.8-turbo   voice   MiniMax key
       POST https://api.minimax.io/v1/t2a_v2  { model, text, voice_setting{voice_id,speed}, audio_setting{format},
       output_format 'hex' } → data.audio = HEX audio (platform.minimax.io/docs/api-reference/speech-t2a-http,
       2026-11-11). The old router read data.audio as base64 — wrong encoding — and called the China host.

   Prices = THE ONE audio price table (../audio-pricing.ts, keyed by grid cell); sources there + money-doors.md.
   wireVerified false: no real run is logged yet — a NAMED pick runs on its key, best available reaches it only
   after the proven engines (sound-cell.ts). NODE-SAFE (no node imports; Buffer only inside transformers that run
   on the server).
   ═══════════════════════════════════════════════════════════════ */

import type { ProviderManifest, GenerationRequest, AudioGenerationRequest, GenerationResult, CostEstimate, MappedError, ValidationResult } from '../types';
import { soundShotCostUsd } from '../audio-pricing';

const keyShape = (min: number) => async (key: string): Promise<ValidationResult> =>
    key && key.trim().length >= min ? { ok: true, reason: 'Format looks right (not checked against the maker — no free check call).' } : { ok: false, reason: 'Key too short' };

const httpError = (maker: string, billing: string) => (status: number, body?: string): MappedError => {
    const b = (body || '').toLowerCase();
    if (status === 401 || status === 403) return { category: 'auth_failed', userMessage: `${maker} key is invalid. Check Settings → Keys.`, retryable: false };
    if (status === 429) return { category: 'rate_limited', userMessage: `${maker} rate limit — wait a moment and try again.`, retryable: true };
    if (status === 402 || b.includes('insufficient') || b.includes('balance') || b.includes('credit')) {
        return { category: 'insufficient_credits', userMessage: `Not enough ${maker} credit. Add some at ${billing}.`, retryable: false };
    }
    return { category: 'unknown', userMessage: `${maker} error (${status}): ${(body || 'no details').slice(0, 200)}`, retryable: status >= 500 };
};

// ─── Stability AI — Stable Audio 2.5 ───
const STABILITY_MODEL = 'stable-audio-2.5';
const STABILITY_CELL = `stability-audio|${STABILITY_MODEL}`;
const stabilitySeconds = (req: GenerationRequest) => Math.max(1, Math.min(190, Math.round(Number((req as AudioGenerationRequest).duration) || 30)));

export const stabilityAudioManifest: ProviderManifest = {
    id: 'stability-audio',
    name: 'Stable Audio 2.5',
    organization: 'Stability AI',
    description: 'Stable Audio 2.5 on your own Stability key — music and sound effects up to 190 s.',
    billingUrl: 'https://platform.stability.ai/account/credits',
    brandColor: 'hsl(265, 55%, 55%)',
    capabilities: ['music-generation', 'sound-effects'],
    priority: 6,
    resolutions: [],
    wireVerified: false,
    auth: {
        type: 'apiKey', envVar: 'STABILITY_API_KEY', clientField: 'stabilityKey', signupUrl: 'https://platform.stability.ai/account/keys',
        validate: keyShape(20),
        injectAuth: (url, headers, key) => ({ url, headers: { ...headers, Authorization: `Bearer ${key}` } }),
    },
    models: [{ id: STABILITY_MODEL, name: 'Stable Audio 2.5', technicalName: STABILITY_MODEL, sourceUrl: 'https://docs.stability.ai/api-reference/stable-audio-2/text-to-audio.md', checkedAt: '2026-11-24', costPerUnit: soundShotCostUsd({ modelPick: STABILITY_CELL, seconds: 1 }) ?? 0, unit: 'per-generation', capabilities: ['music-generation', 'sound-effects'] }],
    bodyEncoding: 'multipart',
    requestTransformer: (req: GenerationRequest) => {
        const o = (req.providerOptions ?? {}) as Record<string, unknown>;
        const prompt = `${o.genre ? `${String(o.genre)} ` : ''}${req.prompt}${o.instrumental && req.capability === 'music-generation' ? ', instrumental, no vocals' : ''}`;
        if (!prompt.trim()) throw new Error('Stable Audio needs a description of the sound.');
        return {
            url: 'https://api.stability.ai/v2beta/audio/stable-audio-2/text-to-audio',
            method: 'POST' as const,
            headers: { Accept: 'application/json' },
            body: { prompt: prompt.slice(0, 10000), duration: stabilitySeconds(req), model: STABILITY_MODEL, output_format: 'mp3' },
        };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const audio = (raw as { audio?: string })?.audio;
        if (!audio) throw new Error('Stable Audio answered with no audio.');
        const cost = soundShotCostUsd({ modelPick: STABILITY_CELL, seconds: stabilitySeconds(req) });
        return {
            provider: 'stability-audio', capability: req.capability, outputUrl: `data:audio/mpeg;base64,${audio}`, outputBase64: audio,
            cost: cost ?? 0, metadata: { model: STABILITY_MODEL, durationSec: stabilitySeconds(req), priced: cost !== null },
        };
    },
    responseType: 'json',
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const c = soundShotCostUsd({ modelPick: STABILITY_CELL, seconds: stabilitySeconds(req) }) ?? 0;
        return { min: c, max: c, unit: 'per generation (any length up to 190 s)' };
    },
    errorMapper: httpError('Stability AI', 'platform.stability.ai/account/credits'),
};

// ─── MiniMax — speech 2.8 (HD / Turbo) ───
const MINIMAX_MODELS = ['speech-2.8-hd', 'speech-2.8-turbo'] as const;
const minimaxModel = (req: GenerationRequest) => {
    const m = String(req.providerOptions?.model ?? MINIMAX_MODELS[0]);
    if (!(MINIMAX_MODELS as readonly string[]).includes(m)) throw new Error(`MiniMax has no voice model "${m}" here (it has: ${MINIMAX_MODELS.join(', ')}). Nothing was made.`);
    return m;
};
const minimaxText = (req: GenerationRequest) => (req as AudioGenerationRequest).text || req.prompt || '';
const minimaxCost = (req: GenerationRequest) => soundShotCostUsd({ modelPick: `minimax-tts|${minimaxModel(req)}`, characters: minimaxText(req).length });

export const minimaxTtsManifest: ProviderManifest = {
    id: 'minimax-tts',
    name: 'MiniMax Voice',
    organization: 'MiniMax',
    description: 'MiniMax speech 2.8 (HD / Turbo) text-to-speech on your own MiniMax key.',
    billingUrl: 'https://platform.minimax.io/user-center/payment/balance',
    brandColor: 'hsl(350, 65%, 55%)',
    capabilities: ['text-to-speech'],
    priority: 6,
    resolutions: [],
    wireVerified: false,
    auth: {
        type: 'apiKey', envVar: 'MINIMAX_API_KEY', clientField: 'minimaxKey', signupUrl: 'https://platform.minimax.io/user-center/basic-information/interface-key',
        validate: keyShape(20),
        injectAuth: (url, headers, key) => ({ url, headers: { ...headers, Authorization: `Bearer ${key}` } }),
    },
    models: MINIMAX_MODELS.map((id) => ({
        id, name: id === 'speech-2.8-hd' ? 'MiniMax Speech 2.8 HD' : 'MiniMax Speech 2.8 Turbo', technicalName: id, sourceUrl: 'https://platform.minimax.io/docs/faq/models', checkedAt: '2026-11-24',
        costPerUnit: soundShotCostUsd({ modelPick: `minimax-tts|${id}`, characters: 1000 }) ?? 0, unit: 'per-1k-chars' as const, capabilities: ['text-to-speech' as const],
    })),
    requestTransformer: (req: GenerationRequest) => {
        const a = req as AudioGenerationRequest;
        const text = minimaxText(req);
        if (!text.trim()) throw new Error('MiniMax needs the words to speak.');
        if (text.length >= 10000) throw new Error(`MiniMax takes under 10,000 characters per call (this is ${text.length}). Nothing was sent.`);
        return {
            url: 'https://api.minimax.io/v1/t2a_v2',
            method: 'POST' as const,
            headers: { 'Content-Type': 'application/json' },
            body: {
                model: minimaxModel(req), text, stream: false, output_format: 'hex',
                voice_setting: { voice_id: a.voiceId || 'English_expressive_narrator', speed: a.voiceSettings?.speed ?? 1 },
                audio_setting: { format: 'mp3', sample_rate: 32000 },
            },
        };
    },
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const d = raw as { data?: { audio?: string }; base_resp?: { status_code?: number; status_msg?: string }; extra_info?: { audio_length?: number } };
        if (d?.base_resp?.status_code !== 0) throw new Error(`MiniMax voice error: ${d?.base_resp?.status_msg || 'no reason given'}`);
        const hex = d.data?.audio;
        if (!hex) throw new Error('MiniMax answered with no audio.');
        const b64 = Buffer.from(hex, 'hex').toString('base64');
        const cost = minimaxCost(req);
        return {
            provider: 'minimax-tts', capability: req.capability, outputUrl: `data:audio/mpeg;base64,${b64}`, outputBase64: b64, cost: cost ?? 0,
            metadata: { model: minimaxModel(req), textLength: minimaxText(req).length, durationSec: d.extra_info?.audio_length ? d.extra_info.audio_length / 1000 : undefined, priced: cost !== null },
        };
    },
    responseType: 'json',
    costEstimator: (req: GenerationRequest): CostEstimate => {
        const c = minimaxCost(req) ?? 0;
        return { min: c, max: c, unit: `${minimaxText(req).length} characters (${minimaxModel(req)})` };
    },
    errorMapper: httpError('MiniMax', 'platform.minimax.io'),
};
