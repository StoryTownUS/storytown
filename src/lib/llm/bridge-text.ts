/* ═══════════════════════════════════════════════════════════════
   bridgeText — ONE writing call THROUGH the Studio Bridge route(). SERVER ONLY.
   Step 4 (owner 2026-11-16, Silvana S2/S21): the Prompt Composer and Film Check used generateText (the Bridge's
   executor, but not route()), and the Composer skipped the guest key bag → "OpenRouter not authenticated" on a
   fal-only guest. Now: the request's keys (resolveLLMKeyBag — guest pass included) → the writer for this task
   (`pickWriter`: the user's brain, else the tier's Auto pick, fal when it is the only key) → route() → one Usage row.
   Same shape as /api/technical-script and /api/ad-chat-summary.
   BYOK: keys from the request body only — never env, never logged. Errors: the maker's real reason, thrown.
   ═══════════════════════════════════════════════════════════════ */

import type { NextRequest } from 'next/server';
import { route } from '@/lib/studio-bridge';
import { buildKeyBag } from '@/lib/ai/key-bag';
import { estimateCost } from '@/lib/llm/llmPricing';
import { recordTextUsage } from '@/lib/usage-recorder';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';
import { resolveLLMKeyBag } from '@/lib/studio-bridge/guest-pass';
import { withGuestTag } from '@/lib/technical-script/server';
import { pickWriter } from '@/lib/llm/llmClient';
import { isLengthCutOff, CUT_OFF_MESSAGE } from '@/lib/llm/llmNormalize';
import type { AITask } from '@/lib/llm/llmTypes';

export interface BridgeTextJob {
    task: AITask;
    system: string;
    prompt: string;
    maxTokens: number;
    temperature?: number;
    jsonMode?: boolean;
    /** The user message as content parts (text + a clip as a data: URL part) instead of `prompt` alone. */
    content?: unknown;
    /** The brain the USER picked in Settings ("provider:model") — it runs, like every writing call (H-RT-22). */
    brain?: unknown;
}

export interface BridgeTextResult {
    text: string;
    provider: string;
    model: string;
    cost: number | null;
    /** For fetchAI's local Usage cache (the authoritative row is recordTextUsage, server side). */
    _usage: { channel: 'text'; task: string; provider: string; model: string; latencyMs: number; estimatedCost: number; success: true };
}

export async function bridgeText(req: NextRequest, body: Record<string, unknown>, job: BridgeTextJob): Promise<BridgeTextResult> {
    const llmKeys = await resolveLLMKeyBag(req, llmKeysFromBody(body));
    const brain = typeof job.brain === 'string' && job.brain ? job.brain : undefined;
    const pick = pickWriter(llmKeys, { task: job.task, brain });
    const keyBag = withGuestTag(buildKeyBag(llmKeys as Record<string, string | undefined>), llmKeys);
    const started = Date.now();
    const result = await route({
        type: 'llm', capability: 'llm-chat', prompt: job.prompt, system: job.system,
        messages: [{ role: 'user', content: job.content ?? job.prompt }],
        maxTokens: job.maxTokens, model: pick.model,
        ...(job.temperature !== undefined ? { temperature: job.temperature } : {}),
        ...(job.jsonMode ? { jsonMode: true } : {}),
    }, keyBag, { preferredProvider: pick.providerId });
    const text = String((result.metadata?.text as string) ?? '').trim();
    const model = String((result.metadata?.model as string) ?? pick.model);
    const inputTokens = Number(result.metadata?.inputTokens) || 0;
    const outputTokens = Number(result.metadata?.outputTokens) || 0;
    const cost = typeof result.cost === 'number' ? result.cost : (inputTokens || outputTokens ? estimateCost(model, inputTokens, outputTokens) : null);
    const latencyMs = Date.now() - started;
    const projectId = req.headers.get('x-project-id') || undefined;
    // Settings → Usage — as soon as the maker answered (an empty answer was paid too).
    recordTextUsage(req, {
        task: job.task, provider: String(result.provider), model, cost, latencyMs,
        success: !!text, ...(text ? {} : { error: 'empty answer' }), projectId, units: inputTokens + outputTokens,
    });
    if (!text) throw new Error(`the writing model (${model}) came back empty`);
    if (isLengthCutOff((result.metadata?.finishReason as string) ?? null)) throw new Error(CUT_OFF_MESSAGE);
    return {
        text, provider: String(result.provider), model, cost,
        _usage: { channel: 'text', task: job.task, provider: String(result.provider), model, latencyMs, estimatedCost: cost ?? 0, success: true },
    };
}
