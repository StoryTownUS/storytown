/* ─── LLM Gateway — Transport Layer ─── */
/* The ONLY place that talks to LLM providers. All agents call this. */
/* Multi-provider: OpenAI, Google Gemini, Anthropic Claude. */
/* MGP FINISH: Now records to Supabase via after() when request is provided. */

import type { GenerateTextOptions, NormalizedLLMResponse, LLMProvider, LLMKeyBag } from './llmTypes';
import { getModelCapabilities, TASK_TIERS } from './llmModels';
import { resolveModelForTask, TIER_PROVIDER_PREFERENCE, pickFalModelForTask, toFalModelId } from './model-tiers';
import { LLMError, extractJSON, isLengthCutOff, CUT_OFF_MESSAGE } from './llmNormalize';
import { recordCall, normalizeErrorCode } from './llmLogger';
import { buildLLMKeyBag } from './llm-resolver';
// Manifest-driven dispatch (generateText)
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { currentBrain } from '@/lib/studio-bridge/retired-models';
import { brainManifest } from './brain-name';
import type { ProviderManifest, LLMGenerationRequest } from '@/lib/studio-bridge/types';
import { after } from 'next/server';
import { recordUsageToSupabase } from '@/lib/usage-recorder';
import { meterGuestCostLater } from '@/lib/studio-bridge/guest-pass';
import { executeManifest, AllProvidersFailedError } from '@/lib/studio-bridge/routing';
import { routeWithCreditSwitch, OutOfCreditsError } from '@/lib/studio-bridge/credit-switch';
import { buildKeyBag } from '@/lib/ai/key-bag';

/**
 * Resolve API key: request body → throw.
 * #32 BYOK: Provider keys come ONLY from the user, per request.
 * No process.env fallback. Never logs the key.
 * 
 * Backward compat: still used by routes that pass a single openaiKey.
 * New routes should pass llmKeys instead.
 */
export function getLLMKey(bodyKey?: string): string {
    const key = bodyKey;
    if (!key) {
        throw new LLMError(
            'No writing key configured. Go to Settings → add an OpenAI, Google, or Anthropic key.',
            { code: 'MISSING_KEY' },
        );
    }
    return key;
}

// ════════════════════════════════════════════════
// ▸ PROVIDER ENDPOINT MAP (legacy — used by buildLLMParams compat)
// ════════════════════════════════════════════════

// ════════════════════════════════════════════════
// ▸ BUILD REQUEST PARAMS (legacy compat — still exported)
// ════════════════════════════════════════════════
/**
 * Build model-specific API params. Agents never know about
 * max_tokens vs max_completion_tokens or temperature support.
 */
export function buildLLMParams(opts: {
    model: string;
    maxTokens?: number;
    temperature?: number;
    jsonMode?: boolean;
}): Record<string, unknown> {
    const caps = getModelCapabilities(opts.model);
    const params: Record<string, unknown> = { model: opts.model };

    // Token limit — model-specific param name
    if (opts.maxTokens) {
        if (caps.usesMaxCompletionTokens) {
            params.max_completion_tokens = opts.maxTokens;
        } else {
            params.max_tokens = opts.maxTokens;
        }
    }

    // Temperature — only if model supports it
    if (opts.temperature != null && caps.supportsTemperature) {
        params.temperature = opts.temperature;
    }

    // JSON mode — centralized
    if (opts.jsonMode && caps.supportsJsonMode) {
        params.response_format = { type: 'json_object' };
    }

    return params;
}

// ════════════════════════════════════════════════
// ▸ DEBUG LOGGING
// ════════════════════════════════════════════════
function debugLog(label: string, data: Record<string, unknown>): void {
    if (process.env.LLM_DEBUG === 'true') {
        console.log(`[LLM:${label}]`, JSON.stringify(data));
    }
}

// ════════════════════════════════════════════════
// ▸ PROVIDER ERROR MESSAGE EXTRACTION (loud errors law)
// ════════════════════════════════════════════════
/**
 * Pull the provider's own error message out of a 4xx/5xx body so the user sees
 * WHY the call failed (e.g. "temperature does not support 0.2 with this model"),
 * not just a bare status code. NEVER includes the key or request headers — only
 * the body's own error.message / error.error.message field, capped at ~200 chars.
 * Falls back to the raw (truncated) body text if it isn't JSON or has no message.
 */
function extractProviderErrorMessage(body: string): string {
    if (!body) return '(no body)';
    try {
        const parsed = JSON.parse(body) as Record<string, unknown>;
        const err = parsed?.error as Record<string, unknown> | string | undefined;
        const message =
            (typeof err === 'object' && err?.message) ? String(err.message) :
            (typeof err === 'string') ? err :
            (typeof parsed?.message === 'string') ? parsed.message as string :
            null;
        if (message) return message.slice(0, 200);
    } catch {
        // not JSON — fall through to raw text
    }
    return body.slice(0, 200);
}

// ════════════════════════════════════════════════
// ▸ generateText() — MANIFEST-DRIVEN DISPATCH
// ════════════════════════════════════════════════
/**
 * The main entry point for all async LLM calls.
 * Routes to any LLM manifest (OpenAI, Google, Anthropic, OpenRouter, etc.)
 * via the Studio Bridge manifest registry.
 *
 * The old resolveLLM/llm-adapters path is kept for the streaming chat route
 * (/api/chat); this function no longer uses it.
 */
export async function generateText(opts: GenerateTextOptions): Promise<NormalizedLLMResponse> {
    // ── Resolve manifest, model, and key ──
    const keyBag = buildLLMKeyBag(opts);
    const resolved = resolveManifestLLM(keyBag, opts);

    const { manifest, apiKey } = resolved;
    let { model, provider } = resolved; // ai-switch-offer: Brain: Auto may answer on another door (re-set below)
    const timeoutMs = opts.timeoutMs ?? 120_000;
    const startTime = Date.now();
    const task = opts.task || 'general';
    const inputChars = typeof opts.prompt === 'string' ? opts.prompt.length : JSON.stringify(opts.prompt).length;

    // Build LLMGenerationRequest for the manifest transformer
    const messages: Array<{ role: string; content: unknown }> = [];
    if (opts.system) {
        // System message goes into the messages array — the manifest transformer
        // handles per-provider placement (top-level field for Anthropic/Google, etc.)
        messages.push({ role: 'system', content: opts.system });
    }
    messages.push({ role: 'user', content: opts.prompt });

    const genReq: LLMGenerationRequest = {
        type: 'llm',
        capability: 'llm-chat',
        prompt: typeof opts.prompt === 'string' ? opts.prompt : JSON.stringify(opts.prompt),
        messages,
        system: opts.system,
        maxTokens: opts.maxTokens,
        temperature: opts.temperature,
        jsonMode: opts.jsonMode,
        model,
    };

    debugLog('request', { model, task: opts.task, maxTokens: opts.maxTokens, provider });
    console.log(`[LLM] Model: ${model}, Provider: ${provider} (manifest: ${manifest.id}), Timeout: ${timeoutMs}ms`);

    // ONE door (Bridge S2, 2026-11-06): the wire call is the Studio Bridge's own executor —
    // the same executeManifest() route() runs — never a second fetch here. Only the ONE key
    // this manifest needs is handed over.
    // ai-switch-offer (owner GO 2026-11-29): the SAME out-of-credits switch as bridgeText / the AD (credit-switch.ts).
    // A brain/model/provider the caller names never switches (402 + offers); Auto moves on and says which ran.
    const extendedKeys = keyBag as Record<string, string | undefined>;
    const sendOn = async (door: string | undefined, r: LLMGenerationRequest) => {
        const m = !door || door === manifest.id ? manifest : PROVIDERS.find((x) => x.id === door);
        const key = m === manifest ? apiKey : m && extendedKeys[m.auth.clientField];
        if (!m || !key) throw new Error(`${door}: no key for this door`);
        try {
            return await executeManifest(m, r, { [m.auth.envVar]: key }, AbortSignal.timeout(timeoutMs));
        } catch (e) {
            // The switch reads the kind off AllProvidersFailedError (what route() throws); the message stays the maker's.
            const bag = (e ?? {}) as { category?: string; retryable?: boolean; retryAfterMs?: number };
            if (!bag.category || e instanceof AllProvidersFailedError) throw e;
            throw new AllProvidersFailedError(r.capability, [(e as Error).message], { category: bag.category, retryable: bag.retryable, retryAfterMs: bag.retryAfterMs });
        }
    };
    const named = !!(opts.brain || opts.model || opts.provider);
    let switched: string | undefined;

    // Retry logic — "fetch failed" in Next.js 16 is often transient
    const MAX_RETRIES = 2;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        if (attempt > 0) {
            const backoffMs = attempt * 2000;
            console.log(`[LLM] Retry ${attempt}/${MAX_RETRIES} after ${backoffMs}ms...`);
            await new Promise(r => setTimeout(r, backoffMs));
        }

        try {
            let genResult;
            try {
                const sw = await routeWithCreditSwitch({
                    req: genReq, keyBag: buildKeyBag(extendedKeys), firstDoor: manifest.id, named,
                    modelFor: (p) => pickWriter(keyBag, { task: opts.task, brain: p }).model,
                    send: (r, door) => sendOn(door, r),
                });
                genResult = sw.result;
                if (sw.switched) {
                    ({ model } = sw.switched);
                    provider = sw.switched.door.replace(/-llm$/, '');
                    switched = sw.switched.line;
                }
            } catch (bridgeErr) {
                if (isSaidAiError(bridgeErr)) throw bridgeErr; // out of credits / still busy: plain words + offers, as-is
                const bag = (bridgeErr ?? {}) as { category?: string; name?: string };
                const said = bridgeErr instanceof AllProvidersFailedError ? bridgeErr.errors.join('; ') : (bridgeErr as Error).message;
                if (bag.name === 'TimeoutError' || bag.name === 'AbortError') {
                    throw new Error(`timeout: ${(bridgeErr as Error).message}`);
                }
                if (bag.category === 'rate_limited') {
                    console.warn(`[LLM] Rate limited (attempt ${attempt + 1})`);
                    if (attempt < MAX_RETRIES) continue;
                    throw new LLMError(`Rate limited by ${provider}`, {
                        code: 'RATE_LIMIT', status: 429, details: said,
                    });
                }
                if (bag.category) {
                    // The maker answered with an error (manifest errorMapper already worded it).
                    throw new LLMError(`LLM request failed: ${said}`, {
                        code: 'UPSTREAM_FAILURE', details: said,
                    });
                }
                throw bridgeErr; // network-level → retry below
            }
            const data = genResult.metadata?.raw ?? genResult.metadata ?? {};

            const text = (genResult.metadata?.text as string) || null;
            const inputTokens = (genResult.metadata?.inputTokens as number) || 0;
            const outputTokens = (genResult.metadata?.outputTokens as number) || 0;
            const totalTokens = (genResult.metadata?.totalTokens as number) || (inputTokens + outputTokens);
            const finishReason = (genResult.metadata?.finishReason as string) || null;

            // Cost from the manifest's model spec rates
            const estCost = genResult.cost ?? 0;

            debugLog('response', {
                model,
                task,
                hasContent: !!text,
                finishReason,
            });

            // Log success
            recordCall({
                task,
                model,
                provider,
                latencyMs: Date.now() - startTime,
                inputTokens,
                outputTokens,
                totalTokens,
                inputChars,
                success: true,
                finishReason: finishReason || undefined,
            });

            const normalized: NormalizedLLMResponse = {
                text,
                raw: data,
                finishReason,
            };

            // ── Authoritative: Supabase usage_events (post-flush via after()) ──
            // USAGE-BRAIN: written as soon as the maker answered — an empty or cut-off answer (thrown below)
            // was paid for too, so it is a row (success:false) with its real cost, never missing.
            if (opts.request) {
                const request = opts.request;
                const projectId = request.headers.get('x-project-id') || undefined;
                const cutOff = isLengthCutOff(finishReason) && !opts.allowPartialOnCutoff;
                const ok = !!text && !cutOff;
                after(() => recordUsageToSupabase(request, {
                    channel: 'text',
                    task,
                    provider,
                    model,
                    latencyMs: Date.now() - startTime,
                    estimatedCost: estCost,
                    success: ok,
                    ...(ok ? {} : { error: text ? CUT_OFF_MESSAGE : 'No content returned from LLM' }),
                    projectId,
                }));
            }

            if (!normalized.text) {
                const hint = isLengthCutOff(normalized.finishReason)
                    ? ' (finish_reason=length — response was truncated, increase maxTokens)'
                    : '';
                throw new LLMError(`No content returned from LLM${hint}`, {
                    code: 'NO_CONTENT',
                    details: `finishReason=${normalized.finishReason}, keys=${Object.keys(data as object).join(',')}`,
                });
            }

            // ── Centralized loud cut-off (house rule, ai-reply-limits-audit.md) ──
            // The model returned SOME text but hit the length ceiling before finishing.
            // Every caller gets this for free unless it explicitly opts into partial
            // text via allowPartialOnCutoff — no route re-implements this check, and
            // no cut-off reply is allowed to silently reach a JSON.parse() as if it
            // were a complete, successful answer.
            if (isLengthCutOff(normalized.finishReason) && !opts.allowPartialOnCutoff) {
                recordCall({
                    task, model, provider,
                    latencyMs: Date.now() - startTime,
                    inputTokens, outputTokens, totalTokens,
                    inputChars, success: false,
                    error: CUT_OFF_MESSAGE,
                    normalizedErrorCode: normalizeErrorCode('CUT_OFF', CUT_OFF_MESSAGE),
                    finishReason: normalized.finishReason || undefined,
                });
                throw new LLMError(CUT_OFF_MESSAGE, {
                    code: 'CUT_OFF',
                    details: `finishReason=${normalized.finishReason}, textLength=${normalized.text.length}`,
                });
            }

            if (attempt > 0) {
                console.log(`[LLM] Succeeded on retry ${attempt}`);
            }

            // ── JSON mode: validate + strip fences (Anthropic safety) ──
            if (opts.jsonMode && normalized.text) {
                try {
                    const parsed = extractJSON(normalized.text);
                    normalized.text = JSON.stringify(parsed);
                } catch {
                    throw new LLMError('LLM returned invalid JSON', {
                        code: 'PARSE_ERROR',
                        details: normalized.text.slice(0, 500),
                    });
                }
            }

            // ── Attach _usage metadata for client-side recording ──
            normalized._usage = {
                channel: 'text',
                task,
                provider,
                model,
                latencyMs: Date.now() - startTime,
                estimatedCost: estCost,
                success: true,
            };
            if (switched) normalized.switched = switched;


            // KEY-G1b/G1c: meter guest spend here — ONE of the 4 places app-wide that does
            // this. No-op unless `keyBag` carries the GUEST_METER tag resolveLLMKeyBag set.
            // meterGuestCostLater (A3) wraps this in after() so it survives Vercel cutting
            // the function off right after the response is sent.
            meterGuestCostLater(keyBag, estCost);

            return normalized;
        } catch (err) {
            const errMsg = err instanceof Error ? err.message : String(err);
            const errCode = err instanceof LLMError ? err.code : undefined;

            // Non-retryable LLM errors (HTTP errors, no content, out of credits / still busy, etc.)
            if (err instanceof LLMError || isSaidAiError(err)) {
                recordCall({
                    task, model, provider,
                    latencyMs: Date.now() - startTime,
                    inputTokens: 0, outputTokens: 0, totalTokens: 0,
                    inputChars, success: false,
                    error: errMsg.slice(0, 200),
                    normalizedErrorCode: normalizeErrorCode(errCode, errMsg),
                });
                throw err;
            }

            // AbortController timeout — not retryable
            if (errMsg.includes('abort') || errMsg.includes('timeout')) {
                recordCall({
                    task, model, provider,
                    latencyMs: Date.now() - startTime,
                    inputTokens: 0, outputTokens: 0, totalTokens: 0,
                    inputChars, success: false,
                    error: errMsg.slice(0, 200),
                    normalizedErrorCode: normalizeErrorCode(errCode, errMsg),
                });
                throw new LLMError(`LLM request timed out after ${timeoutMs}ms`, {
                    code: 'TIMEOUT',
                    details: errMsg,
                });
            }

            // "fetch failed" or other network errors — RETRYABLE
            console.warn(`[LLM] Network error on attempt ${attempt + 1}/${MAX_RETRIES + 1}: ${errMsg}`);
            if (attempt < MAX_RETRIES) {
                continue; // retry
            }

            // Final attempt failed — log and throw
            recordCall({
                task, model, provider,
                latencyMs: Date.now() - startTime,
                inputTokens: 0, outputTokens: 0, totalTokens: 0,
                inputChars, success: false,
                error: errMsg.slice(0, 200),
                normalizedErrorCode: normalizeErrorCode(errCode, errMsg),
            });
            throw new LLMError(`LLM request error: ${errMsg}`, {
                code: 'LLM_ERROR',
                details: errMsg,
            });
        }
    }

    // TypeScript: unreachable but needed for type safety
    throw new LLMError('LLM request failed after all retries', { code: 'LLM_ERROR' });
}

/** The switch's own final answers (credit-switch.ts): out of credits / bad key / no access, or a maker still busy
 *  after its one retry. They carry the plain line (`said`) + offers — never retried, never re-worded. */
const isSaidAiError = (e: unknown) => e instanceof OutOfCreditsError || typeof (e as { said?: unknown } | null)?.said === 'string';

// ════════════════════════════════════════════════
// ▸ MANIFEST-BASED LLM RESOLVER
// ════════════════════════════════════════════════
/**
 * Pick the concrete model id for a resolved LLM manifest.
 * Precedence: explicit model (brain pick / opts.model) → task→tier resolution
 * (opts.task via TIER_MODELS) → manifest.models[0].
 *
 * SAFETY (loud-errors law): resolveModelForTask may return an id this manifest
 * does NOT serve (tier/manifest drift). Sending it would earn a provider 400, so
 * we verify the id is in manifest.models; if not, fall back to models[0] AND
 * console.warn loudly so the drift is visible instead of silent.
 */
function pickManifestModel(
    manifest: ProviderManifest,
    opts: GenerateTextOptions,
    explicitModel?: string,
): string {
    const fallback = manifest.models[0]?.id || '';
    if (explicitModel) return explicitModel;
    if (!opts.task) return fallback;

    const provider = manifest.id.replace(/-llm$/, '') as LLMProvider;
    const tierModel = resolveModelForTask(provider, opts.task, opts.tierOverrides);
    if (manifest.models.some(m => m.id === tierModel)) return tierModel;

    console.warn(
        `[llmClient] Tier/manifest drift: task '${opts.task}' → model '${tierModel}' for ` +
        `provider '${provider}', but manifest '${manifest.id}' does not serve that id. ` +
        `Falling back to manifest.models[0] '${fallback}'. Reconcile TIER_MODELS and the manifest.`,
    );
    return fallback;
}


/** Another door that sells the EXACT same writing model (Bridge S2, exact-model rule). */
function sameWriterDoor(
    maker: string,
    model: string,
    llmManifests: ProviderManifest[],
    keys: Record<string, string | undefined>,
): { manifest: ProviderManifest; model: string; apiKey: string; provider: string } | undefined {
    const makers = ['openai', 'anthropic', 'google'] as const;
    const routedId = (makers as readonly string[]).includes(maker)
        ? toFalModelId(maker as typeof makers[number], model)   // e.g. google/gemini-3.6-flash
        : maker === 'openrouter' ? model : undefined;          // an OpenRouter model id is already routed
    if (!routedId) return undefined;                            // e.g. local Ollama: no other door
    for (const id of ['fal-llm', 'openrouter-llm']) {
        if (id === `${maker}-llm`) continue;
        const m = llmManifests.find(x => x.id === id);
        const key = m && keys[m.auth.clientField];
        if (m && key) return { manifest: m, model: routedId, apiKey: key, provider: id.replace(/-llm$/, '') };
    }
    return undefined;
}

/**
 * Resolve which LLM manifest, model, and API key to use.
 * This subsumes the old resolveLLM() for the non-streaming path.
 *
 * Resolution algorithm:
 * 1. If brain is set (e.g. "openrouter:deepseek/deepseek-r1") → find manifest + model
 * 2. Walk LLM manifests by priority, pick first with a key in keyBag
 * 3. If no provider reachable → throw MISSING_KEY
 *
 * When no explicit model is given, the model comes from the task's tier
 * (opts.task → TIER_MODELS[provider][tier]) so the LIVE path matches getModelPlan().
 */
/** The writer a task runs on for these keys (the user's brain pick, else the tier's Auto pick; fal when it is the only
 *  key) — WHICH door + model only. Callers hand the job to the Studio Bridge route() with it (lib/llm/bridge-text.ts). */
export function pickWriter(keyBag: LLMKeyBag, opts: Pick<GenerateTextOptions, 'task' | 'brain'>): { providerId: string; model: string } {
    const r = resolveManifestLLM(keyBag, { ...opts, prompt: '' } as GenerateTextOptions);
    return { providerId: r.manifest.id, model: r.model };
}

function resolveManifestLLM(
    keyBag: LLMKeyBag,
    opts: GenerateTextOptions,
): { manifest: ProviderManifest; model: string; apiKey: string; provider: string } {
    // ONE lookup, driven by each manifest's own auth.clientField (Bridge S2, 2026-11-06).
    // There used to be a hand-written list of 5 fields here, so a new writing engine — and
    // local Ollama, even when the user picked it as the brain — could never be reached.
    const extendedKeys = keyBag as Record<string, string | undefined>;

    // Get all LLM manifests sorted by priority
    const llmManifests = PROVIDERS
        .filter(m => !m.comingSoon)
        .filter(m => m.capabilities.includes('llm-chat'))
        .sort((a, b) => a.priority - b.priority);

    // ── 1. Explicit brain pick: "provider:model" ──
    // RETIRED-MODELS-SWAP: a saved retired brain (google:gemini-3.5-flash) runs its maker's replacement (retired-models.ts).
    const pickedBrain = currentBrain(opts.brain).brain;
    if (pickedBrain) {
        const colonIdx = pickedBrain.indexOf(':');
        const brainProvider = colonIdx >= 0 ? pickedBrain.slice(0, colonIdx) : pickedBrain;
        const brainModel = colonIdx >= 0 ? pickedBrain.slice(colonIdx + 1) : undefined;

        // Find manifest by ID or by stripping '-llm' suffix
        const manifest = brainManifest(llmManifests, brainProvider); // G-31: the SAME lookup the brain picker names it by

        if (manifest) {
            const key = extendedKeys[manifest.auth.clientField];
            if (key) {
                const model = pickManifestModel(manifest, opts, brainModel);
                return { manifest, model, apiKey: key, provider: manifest.id.replace(/-llm$/, '') };
            }
            // Exact-model rule (owner, 2026-11-06): "we can't change it randomly". The picked
            // writer runs as THAT model — only the key door changes: the maker's own key, then
            // fal.ai, then OpenRouter (both sell the makers' models under the same name). No door
            // → a loud message naming the model. It used to fall through to Auto and quietly run
            // a different model (Gemini picked + OpenRouter key = Llama).
            if (brainModel) {
                const door = sameWriterDoor(manifest.id.replace(/-llm$/, ''), brainModel, llmManifests, extendedKeys);
                if (door) return door;
                const modelName = manifest.models.find(m => m.id === brainModel)?.name ?? brainModel;
                throw new LLMError(
                    `${modelName} needs a ${manifest.organization ?? manifest.name}, fal.ai or OpenRouter key. ` +
                    'Add one in Settings → Keys, or pick a different writer — StoryTown won\'t swap in a different model.',
                    { code: 'MISSING_KEY' },
                );
            }
        }
        // A provider-only pick ("Google", no model) with no key for it — Auto below.
    }

    // ── 2. Explicit provider override ──
    if (opts.provider) {
        const manifest = llmManifests.find(m =>
            m.id === opts.provider ||
            m.id === `${opts.provider}-llm` ||
            m.id.replace(/-llm$/, '') === opts.provider
        );
        if (manifest) {
            const key = extendedKeys[manifest.auth.clientField];
            if (key) {
                const model = pickManifestModel(manifest, opts, opts.model);
                return { manifest, model, apiKey: key, provider: manifest.id.replace(/-llm$/, '') };
            }
        }
    }

    // ── 3. Auto-resolve: highest-priority reachable manifest ──
    // Per-tier provider preference (the owner, 2026-10-12): when the task's tier has
    // a preference list AND the user holds MORE THAN ONE reachable key, walk that
    // list first instead of manifest.priority. A single-key user is unaffected —
    // they only ever have one reachable manifest regardless of ordering.
    const reachableManifests = llmManifests.filter(m => extendedKeys[m.auth.clientField]);
    // fal-llm is never a DIRECT manifest for this preference walk — it's a fallback
    // ROUTE for a maker, never a provider that out-competes a maker's own direct key.
    // Local Ollama is never an Auto pick over a cloud key (same rule as the old resolver:
    // cloud first, local last) — it is reached by an explicit brain pick or as the last resort.
    const reachableDirect = reachableManifests.filter(m => m.id !== 'fal-llm' && m.id !== 'ollama-llm');
    if (opts.task && reachableDirect.length > 1) {
        const tier = TASK_TIERS[opts.task];
        const preference = tier ? TIER_PROVIDER_PREFERENCE[tier] : undefined;
        if (preference) {
            for (const preferredProvider of preference) {
                const manifest = reachableDirect.find(
                    m => m.id.replace(/-llm$/, '') === preferredProvider,
                );
                if (manifest) {
                    const key = extendedKeys[manifest.auth.clientField]!;
                    const model = pickManifestModel(manifest, opts, opts.model);
                    return { manifest, model, apiKey: key, provider: manifest.id.replace(/-llm$/, '') };
                }
            }
        }
    }

    // ── 3b. fal-only fallback (t_18de244f step 3, owner amendment 2026-11-03) ──
    // "with a fal key, Claude AND GPT AND Gemini must all be available via
    // fal.ai ... Auto makes the SAME per-task choice it makes with direct keys
    // (any maker), routed through fal when that maker's direct key is missing;
    // a direct key for a maker still wins for that maker." So: only when NO
    // direct/OpenRouter manifest is reachable at all do we consult fal — and
    // even then we pick the SAME maker Auto would pick with a direct key
    // (pickFalModelForTask), never Claude-only.
    if (reachableDirect.length === 0) {
        const falManifest = llmManifests.find(m => m.id === 'fal-llm');
        const falKey = falManifest ? extendedKeys[falManifest.auth.clientField] : undefined;
        if (falManifest && falKey) {
            const model = opts.model || pickFalModelForTask(opts.task);
            return { manifest: falManifest, model, apiKey: falKey, provider: 'fal' };
        }
    }

    for (const manifest of llmManifests) {
        const key = extendedKeys[manifest.auth.clientField];
        if (key) {
            const model = pickManifestModel(manifest, opts, opts.model);
            return { manifest, model, apiKey: key, provider: manifest.id.replace(/-llm$/, '') };
        }
    }

    // ── 4. No provider reachable ──
    throw new LLMError(
        'No writing key configured. Go to Settings → add an OpenAI, Google, Anthropic, OpenRouter, or fal.ai key.',
        { code: 'MISSING_KEY' },
    );
}

// ════════════════════════════════════════════════
// ▸ TOKEN USAGE EXTRACTION (per-provider)
// ════════════════════════════════════════════════


// ════════════════════════════════════════════════
// ▸ generateTextStream() — RESERVED FOR FUTURE
// ════════════════════════════════════════════════
// export async function* generateTextStream(opts: GenerateTextOptions) { ... }
