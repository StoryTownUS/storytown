/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Manifest: fal-llm (NEW, t_18de244f)

   Provider: Thinking models via fal.ai (OpenRouter's LLM router, proxied)
   Capabilities: llm-chat, llm-vision
   Auth: FAL_KEY — Authorization: Key <key> (NOT Bearer, no HTTP-Referer)
   Billing: https://fal.ai/dashboard/billing

   Owner (2026-11-03): "the user can just use the fal.ai key — easiest way
   for anybody to use the app." This is a TWIN of openrouter-llm.ts — same
   OpenAI-compatible wire shape — pointed at fal's OpenRouter proxy instead
   of openrouter.ai directly, so a user with ONLY a fal key can still make
   the Assistant Director + every writing tool think.

   Proven by Axon (2026-11-03, owner's real fal key, from the browser — CORS ok):
     POST https://fal.run/openrouter/router/openai/v1/chat/completions
     headers: Authorization: Key *** Content-Type: application/json
     body: standard OpenAI chat-completions (model, messages, max_tokens, …)
     → 200 with a normal chat.completion. Model ids = OpenRouter ids.
   Docs: https://fal.ai/models/openrouter/router/llms.txt

   t_a61d3891 (2026-11-03, Axon live AD test): the model LIST below used to be
   hand-copied quick-test ids (claude-sonnet-4.6, gpt-4.1, gemini-2.5-flash) that
   went stale and broke the AD's honesty check (the model never emitted the
   ad-action block). Fixed to DERIVE the list from TIER_MODELS (model-tiers.ts) —
   the SAME ids the direct manifests offer today — so this list can never drift
   from the direct manifests again. See buildFalModels() below.

   NOT covered by this manifest (tell the AD plainly, don't hide it):
   streaming and tool/function calls were NOT part of Axon's proof — the
   endpoint is OpenAI-compatible so both are LIKELY supported (fal's own
   llms.txt advertises "reasoning, structured output, and streaming"), but
   until someone live-tests them through this route, treat them as
   UNVERIFIED. generateText()/generateTextSync() here are non-streaming
   single-shot calls, same as every other manifest-driven LLM call — this
   route never streams regardless of what the upstream model supports.

   wireVerified: true — the exact URL/header/body shape above was verified
   live by Axon with a real key and real responses for all three models.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    GenerationRequest,
    GenerationResult,
    LLMGenerationRequest,
    CostEstimate,
    MappedError,
} from '../types';
import { currentModelId } from '../retired-models';
import { validateFalKey } from '../fal-key-check';
import { falContentBlockMapping } from '../fal-content-block';
import { openaiLLMManifest } from './openai-llm';
import { anthropicLLMManifest } from './anthropic-llm';
import { googleLLMManifest } from './google-llm';
import { TIER_MODELS, toFalModelId } from '@/lib/llm/model-tiers';
import type { ModelTier } from '@/lib/llm/llmTypes';

const FAL_LLM_URL = 'https://fal.run/openrouter/router/openai/v1/chat/completions';

// fal does not publish a per-token rate table for openrouter/router (checked
// fal.ai/pricing.md 2026-11-03 — no LLM router rates listed), so fal prices are
// ESTIMATES: the underlying maker's own list price (pulled straight from that
// maker's manifest below — never hand-copied) + fal's small markup (card: "a bit
// above direct prices"). Flip to exact numbers once fal publishes/echoes a real
// per-call cost for this endpoint.
const FAL_MARKUP = 1.05;

const MAKER_MANIFESTS = {
    openai: openaiLLMManifest,
    anthropic: anthropicLLMManifest,
    google: googleLLMManifest,
} as const;

type Maker = keyof typeof MAKER_MANIFESTS;
const MAKERS: Maker[] = ['openai', 'anthropic', 'google'];
const TIERS: ModelTier[] = ['flagship', 'standard', 'economy'];

// ─── Curated Model List — DERIVED, never hand-copied ───
// fal-llm models = the SAME list the direct manifests offer today (one model per
// maker × tier, via TIER_MODELS — the single source of truth also used by the
// direct manifests). Ids are OpenRouter ids (fal proxies OpenRouter's router):
// `<maker>/<id>` — see toFalModelId() in model-tiers.ts. (t_a61d3891, 2026-11-03:
// replaces the stale hand-copied trio claude-sonnet-4.6 / gpt-4.1 / gemini-2.5-flash
// that broke the AD's honesty check in Axon's live test.)
function buildFalModels(): ProviderManifest['models'] {
    const models: ProviderManifest['models'] = [];
    const seen = new Set<string>();
    for (const maker of MAKERS) {
        const manifest = MAKER_MANIFESTS[maker];
        for (const tier of TIERS) {
            const directId = TIER_MODELS[maker][tier];
            const falId = toFalModelId(maker, directId);
            if (seen.has(falId)) continue;
            seen.add(falId);
            const directSpec = manifest.models.find(m => m.id === directId);
            models.push({
                id: falId,
                name: directSpec?.name ?? directId,
                technicalName: 'via fal.ai',
                // The maker's own page for the name (model-names-docs) — the direct manifest's.
                sourceUrl: directSpec?.sourceUrl,
                checkedAt: directSpec?.checkedAt,
                costPerUnit: (directSpec?.costPerUnit ?? 0) * FAL_MARKUP,
                inputCostPerUnit: directSpec?.inputCostPerUnit != null ? directSpec.inputCostPerUnit * FAL_MARKUP : undefined,
                outputCostPerUnit: directSpec?.outputCostPerUnit != null ? directSpec.outputCostPerUnit * FAL_MARKUP : undefined,
                unit: directSpec?.unit ?? 'per-1k-tokens',
                supportedFeatures: ['vision'],
            });
        }
    }
    return models;
}

// Default model when the caller passes none — Claude Sonnet first (owner: "Claude
// Sonnet first" for the fal-only Auto brain pick), at today's current id (standard
// tier — Sonnet is Anthropic's workhorse, not the flagship Opus).
const DEFAULT_FAL_MODEL = toFalModelId('anthropic', TIER_MODELS.anthropic.standard);

export const falLLMManifest: ProviderManifest = {
    id: 'fal-llm',
    name: 'Thinking models via fal.ai',
    organization: 'fal.ai',
    falEndpoints: ['openrouter/router'],
    // useful-error-popups: the maker's own add-credits page — per fal.ai/docs/documentation/model-apis/faq.md (billing dashboard)
    billingUrl: 'https://fal.ai/dashboard/billing',
    description: 'Claude, GPT, and Gemini through your fal.ai key — one key for everything.',

    brandColor: 'hsl(265, 60%, 55%)',

    capabilities: ['llm-chat', 'llm-vision'],
    // Behind every direct LLM key (Anthropic 1, OpenAI 2, Google 3, OpenRouter 4) —
    // Auto only reaches fal-llm when the user has NO direct/OpenRouter key. A
    // direct key keeps today's choice unchanged (card step 3).
    priority: 5,

    resolutions: [],
    wireVerified: true, // live-verified by Axon 2026-11-03, real key, real 200s
    aggregator: true,

    auth: {
        type: 'apiKey',
        envVar: 'FAL_KEY',
        clientField: 'falKey',
        signupUrl: 'https://fal.ai/dashboard/keys',
        validate: validateFalKey, // shared free key check — never re-implement (fal-key-check.ts)
        injectAuth: (url, headers, key) => ({
            url,
            // fal's OWN auth scheme is "Key <key>" — NOT "Bearer <key>" (OpenRouter's scheme).
            headers: { ...headers, 'Authorization': `Key ${key}` },
        }),
    },

    // ─── Curated Model List ───
    // DERIVED from the direct manifests via TIER_MODELS — never a hand copy (see
    // buildFalModels() above). Ids are OpenRouter ids (fal proxies OpenRouter's
    // router) — always the SAME current ids the direct manifests offer today.
    models: buildFalModels(),

    // ─── Request Transformer ───
    // OpenAI-compatible: identical shape to openrouter-llm, different base URL,
    // no HTTP-Referer/X-Title (fal doesn't ask for them).
    requestTransformer: (req: GenerationRequest) => {
        const llmReq = req as LLMGenerationRequest;
        const model = currentModelId('fal-llm', llmReq.model || DEFAULT_FAL_MODEL); // a retired id runs its replacement (retired-models.ts)

        const modelSpec = falLLMManifest.models.find(m => model.startsWith(m.id));

        const params: Record<string, unknown> = { model };

        if (llmReq.maxTokens) {
            params.max_tokens = llmReq.maxTokens;
        }
        if (llmReq.temperature != null && (modelSpec?.supportsTemperature !== false)) {
            params.temperature = llmReq.temperature;
        }
        if (llmReq.jsonMode) {
            params.response_format = { type: 'json_object' };
        }

        const messages: Array<{ role: string; content: unknown }> = [];
        if (llmReq.system) {
            // Prompt caching (t_73bf5ade): same OpenRouter-documented cache_control
            // shape as openrouter-llm.ts, since fal proxies OpenRouter's router —
            // only anthropic/* models need it; OpenAI/Gemini via this route cache
            // their stable prefix automatically.
            if (model.startsWith('anthropic/')) {
                messages.push({
                    role: 'system',
                    content: [{ type: 'text', text: llmReq.system, cache_control: { type: 'ephemeral' } }],
                });
            } else {
                messages.push({ role: 'system', content: llmReq.system });
            }
        }
        messages.push(...llmReq.messages);

        return {
            url: FAL_LLM_URL,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: { ...params, messages },
        };
    },

    // ─── Response Transformer ───
    // OpenAI-compatible chat.completion response shape (same as openrouter-llm).
    responseTransformer: (raw: unknown, req: GenerationRequest): GenerationResult => {
        const data = raw as Record<string, unknown>;

        const text =
            (data?.choices as Array<{ message?: { content?: string } }>)?.[0]?.message?.content
            || null;

        const finishReason =
            (data?.choices as Array<{ finish_reason?: string }>)?.[0]?.finish_reason || null;

        const usage = data?.usage as {
            prompt_tokens?: number;
            completion_tokens?: number;
            total_tokens?: number;
            prompt_tokens_details?: { cached_tokens?: number };
            cost?: number;
        } | undefined;

        const inputTokens = usage?.prompt_tokens || 0;
        const outputTokens = usage?.completion_tokens || 0;
        const cachedInputTokens = usage?.prompt_tokens_details?.cached_tokens || 0;

        const llmReq = req as LLMGenerationRequest;
        const dispatchedModel = currentModelId('fal-llm', llmReq.model || DEFAULT_FAL_MODEL);
        const modelSpec = falLLMManifest.models.find(m => dispatchedModel.startsWith(m.id))
                       || falLLMManifest.models[0];
        // fal/OpenRouter can echo the REAL billed cost on usage.cost — prefer it.
        let cost: number;
        if (typeof usage?.cost === 'number') {
            cost = usage.cost;
        } else {
            const inputPrice = modelSpec.inputCostPerUnit ?? 3.3;
            const outputPrice = modelSpec.outputCostPerUnit ?? 16.5;
            const nonCachedInputTokens = Math.max(0, inputTokens - cachedInputTokens);
            cost = (nonCachedInputTokens / 1_000_000) * inputPrice
                 + (cachedInputTokens / 1_000_000) * (modelSpec.cachedInputCostPerUnit ?? inputPrice * 0.10)
                 + (outputTokens / 1_000_000) * outputPrice;
        }

        return {
            provider: 'fal-llm',
            capability: req.capability,
            outputUrl: '',
            cost,
            metadata: {
                text,
                finishReason,
                inputTokens,
                outputTokens,
                cachedInputTokens,
                totalTokens: usage?.total_tokens || (inputTokens + outputTokens),
            },
        };
    },

    costEstimator: (): CostEstimate => ({ min: 0, max: 0.03, unit: 'per call (via fal.ai, varies by model)' }),

    // Every fal manifest's errorMapper calls falContentBlockMapping FIRST
    // (fal-content-block.ts, MAP.md trap) so a 422 content-policy refusal reads
    // plainly instead of as a raw upstream JSON blob. Any other status keeps a
    // loud, provider-attributed message — never a silent/ambiguous failure.
    errorMapper: (status: number, body?: string): MappedError => {
        const blocked = falContentBlockMapping(status, body, 'the model (via fal.ai)');
        if (blocked) return blocked;
        return {
            // AD-R1: >= 500 (fal passes through the underlying maker's overloaded/5xx,
            // e.g. Anthropic's 529) is the provider being busy — tag 'model_unavailable'.
            category: status === 401 ? 'auth_failed' : status === 429 ? 'rate_limited' : status === 402 ? 'insufficient_credits' : status >= 500 ? 'model_unavailable' : 'unknown',
            userMessage: `fal.ai says (${status}): ${(body || '').slice(0, 200)}`,
            retryable: status >= 500 || status === 429,
        };
    },
};
