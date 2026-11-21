/* ─── /api/chat — Brainstorming AI endpoint ─── */
/* Multi-provider: routes to OpenAI, Google Gemini, or Anthropic Claude */
/* via the resolver + adapter. Stream format is provider-specific. */

import { NextRequest, NextResponse } from 'next/server';
import { resolveLLM } from '@/lib/llm/llm-resolver';
import type { LLMKeyBag } from '@/lib/llm/llmTypes';
import { isLengthCutOff } from '@/lib/llm/llmNormalize';
import { rateLimit } from '@/lib/rate-limit';
import { resolveLLMKeyBag, guestErrorResponse, meterGuestCost } from '@/lib/studio-bridge/guest-pass';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { recordTextUsage } from '@/lib/usage-recorder';
import { PROVIDER_FALLBACKS } from './fallbacks';

/** KEY-G1b: this route calls provider adapters directly (not route()/generateText),
 *  so it has to estimate its own cost for guest metering. Reuses the SAME per-model
 *  rates each manifest already publishes (models[].inputCostPerUnit/outputCostPerUnit,
 *  $ per 1M tokens) — never a second, hand-picked rate. ~4 chars/token estimate (no
 *  token-accurate count is available for a raw SSE stream here). Non-guest callers
 *  never see this number — meterGuestCost no-ops without a GUEST_METER tag.*/
function estimateChatCostUsd(provider: string, model: string, inputChars: number, outputChars: number): number {
    const manifest = PROVIDERS.find((p) => p.id === `${provider}-llm`);
    const spec = manifest?.models.find((m) => m.id === model) ?? manifest?.models[0];
    const inRate = spec?.inputCostPerUnit ?? 0;
    const outRate = (spec as { outputCostPerUnit?: number } | undefined)?.outputCostPerUnit ?? inRate;
    const inputTokens = inputChars / 4;
    const outputTokens = outputChars / 4;
    return (inputTokens / 1_000_000) * inRate + (outputTokens / 1_000_000) * outRate;
}

export async function POST(req: NextRequest) {
    try {
        // ── Rate limit (IP-keyed — unauthenticated route) ──
        const rl = await rateLimit(req, 'chat');
        if (rl.limited) {
            return NextResponse.json({ error: 'Slow down.' }, { status: 429 });
        }

        const body = await req.json();
        const { messages, scriptContext, openaiKey, fileContext, imageUrls, systemPromptOverride, task } = body;

        // ── Resolve provider via multi-key bag ──
        const rawLlmKeys: LLMKeyBag = {
            openaiKey: openaiKey || body.llmKeys?.openaiKey,
            googleKey: body.googleKey || body.llmKeys?.googleKey,
            anthropicKey: body.anthropicKey || body.llmKeys?.anthropicKey,
            openrouterKey: body.openrouterKey || body.llmKeys?.openrouterKey,
            falKey: body.falKey || body.llmKeys?.falKey,
        };
        // KEY-G1b: guest pass — BYOK untouched for everyone without an active pass.
        const llmKeys = await resolveLLMKeyBag(req, rawLlmKeys);

        const resolved = resolveLLM(llmKeys, {
            brain: body.brain,
            task: task || 'general',
        });

        const { provider, model, key: apiKey, adapter } = resolved;

        // Build the system prompt — use override if provided (e.g. Muybridge shot chat)
        const systemPrompt = systemPromptOverride || [
            'You are a creative writing collaborator inside Story Town, a screenplay editor.',
            'Help the user develop their screenplay, narrative, pacing, and visuals.',
            'Be concise and practical. Use screenplay and filmmaking terminology naturally.',
            '',
            'The screenplay is provided as typed lines in this format:',
            '  [lineIndex][ELEMENT-TYPE] text',
            'Element types: SCENE-HEADING, ACTION, CHARACTER, DIALOGUE, PARENTHETICAL, TRANSITION, NARRATION, VISUAL-DESCRIPTION',
            '',
            'When the user asks you to make changes to the screenplay, respond with structured edit blocks:',
            '<!-- EDIT:INSERT_AFTER:line:INDEX -->',
            '[element-type] New line text',
            '<!-- /EDIT -->',
            '',
            'Supported operations:',
            '- INSERT_AFTER:line:INDEX — insert new line(s) after the given line index',
            '- INSERT_BEFORE:line:INDEX — insert new line(s) before the given line index',
            '- REPLACE:line:INDEX — replace the line at the given index',
            '- DELETE:line:INDEX — delete the line at the given index (no content needed)',
            '',
            'Each line inside an edit block should start with [element-type], e.g.:',
            '[action] The door swings open.',
            '[dialogue] I never said that.',
            '[scene-heading] INT. HOSPITAL - NIGHT',
            '',
            'Only use edit blocks when the user explicitly asks for changes. For discussion, just respond normally.',
            scriptContext ? `\nFull screenplay:\n${scriptContext}` : '',
            fileContext ? `\nAttached file content:${fileContext}` : '',
        ].filter(Boolean).join('\n');

        // ── Build messages for the adapter ──
        const adapterMessages: Array<{ role: string; content: string | unknown[] }> = [
            ...messages,
        ];

        // If images are attached, convert the last user message to multimodal content
        if (imageUrls && imageUrls.length > 0) {
            const lastIdx = adapterMessages.length - 1;
            if (adapterMessages[lastIdx]?.role === 'user') {
                const textContent = adapterMessages[lastIdx].content as string;
                const contentBlocks: unknown[] = [
                    { type: 'text', text: textContent || 'What do you see in this image? How could it inspire a scene?' },
                ];
                for (const url of imageUrls) {
                    contentBlocks.push({
                        type: 'image_url',
                        image_url: { url, detail: 'low' },
                    });
                }
                adapterMessages[lastIdx] = { role: 'user', content: contentBlocks };
            }
        }

        // ── Fallback model map (per-provider) — see module-level PROVIDER_FALLBACKS ──
        const fallbackModel = PROVIDER_FALLBACKS[provider];

        // ── Tier-aware shortcut: skip detection probe for known-free keys ──
        // Client sends cachedTier from providerStore. When 'free', we go
        // straight to the free model — no wasted premium call.
        let effectiveModel = model;
        const cachedTier = body.cachedTier as string | undefined;
        if (cachedTier === 'free' && fallbackModel && provider === 'google') {
            effectiveModel = fallbackModel;
        }

        // ── Build a callFn for the tier-fallback helper ──
        // Encapsulates adapter request building + fetch so the helper
        // only controls WHICH model to try.
        const callWithModel = async (m: string): Promise<Response> => {
            const built = adapter.buildRequest({
                model: m,
                messages: adapterMessages,
                system: systemPrompt,
                // 2048 was the brainstorm-chat case from the audit (#2): a scene-by-scene
                // pass stops mid-sentence with ZERO error — the stream just ends. Bumped to
                // match the AD's open-thought cap (16k leaves headroom for reasoning models'
                // hidden thinking tokens too); brainstorm chat can run just as long.
                maxTokens: 16_000,
                temperature: 0.7,
                apiKey,
                stream: true,
            });
            return fetch(built.url, {
                method: 'POST',
                headers: built.headers,
                body: JSON.stringify(built.body),
            });
        };
        // ── Transient-retry wrapper (503/429 "UNAVAILABLE") ──
        // Google free-tier models get 503 "model is overloaded" during spikes.
        // Auto-retry up to 3 times with exponential backoff (1s, 2s, 4s)
        // before surfacing anything to the user.
        const TRANSIENT_RETRIES = 3;
        const TRANSIENT_BACKOFF_MS = [1000, 2000, 4000];

        const callWithRetry = async (m: string): Promise<Response> => {
            for (let attempt = 0; attempt <= TRANSIENT_RETRIES; attempt++) {
                const resp = await callWithModel(m);

                // Only retry on transient errors (503 overloaded, 429 rate limit)
                if ((resp.status === 503 || resp.status === 429) && attempt < TRANSIENT_RETRIES) {
                    const backoff = TRANSIENT_BACKOFF_MS[attempt] || 4000;
                    console.warn(
                        `[Chat] Transient ${resp.status} from ${provider}/${m} — ` +
                        `retry ${attempt + 1}/${TRANSIENT_RETRIES} in ${backoff}ms`,
                    );
                    await new Promise(r => setTimeout(r, backoff));
                    continue;
                }
                return resp;
            }
            // Should never reach here, but TypeScript needs it
            return callWithModel(m);
        };

        console.log(`[Chat] Streaming via ${provider} (${effectiveModel})`);
        const started = Date.now();

        // ── Stream from provider (with tier-aware fallback) ──
        const { withTierFallback, BillingRequiredError } = await import('@/lib/tier-fallback');
        let streamResponse: Response;
        const tierHeaders: Record<string, string> = {};

        try {
            const result = await withTierFallback(callWithRetry, {
                provider,
                preferredModel: effectiveModel,
                fallbackModel: fallbackModel ?? null,
            });
            streamResponse = result.response;
            if (result.model) effectiveModel = result.model; // the model that really ran (free-tier fallback) is the one priced

            if (result.tier === 'free') {
                tierHeaders['X-Provider-Tier'] = 'free';
                tierHeaders['X-Fallback-Model'] = result.model;
            }
        } catch (err) {
            if (err instanceof BillingRequiredError) {
                return NextResponse.json(
                    { error: err.message, details: err.originalBody },
                    { status: err.originalStatus },
                );
            }
            throw err;
        }

        if (!streamResponse.ok) {
            const errText = await streamResponse.text();
            return NextResponse.json(
                { error: `LLM error: ${streamResponse.status}`, details: errText },
                { status: streamResponse.status },
            );
        }

        // Pipe the SSE stream to the client as plain text chunks
        const encoder = new TextEncoder();
        const decoder = new TextDecoder();

        // Loud cut-off (house rule, ai-reply-limits-audit.md #2 / cross-cutting
        // finding): this streaming route never inspected finish_reason at all —
        // a cut-off was 100% silent, the bubble just stopped mid-sentence. Track
        // it across chunks and, on a length cut-off, append a visible notice
        // instead of silently closing the stream as if the answer were complete.
        let sawLengthCutOff = false;
        let outputChars = 0;
        const inputChars = systemPrompt.length + adapterMessages.reduce((a, m) => a + (typeof m.content === 'string' ? m.content.length : JSON.stringify(m.content).length), 0);

        const stream = new ReadableStream({
            async start(controller) {
                const reader = streamResponse.body?.getReader();
                if (!reader) { controller.close(); return; }

                let buffer = '';
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;

                    buffer += decoder.decode(value, { stream: true });
                    const lines = buffer.split('\n');
                    buffer = lines.pop() || '';

                    for (const line of lines) {
                        // OpenAI/Gemini/Anthropic all use SSE format: "data: ..."
                        if (!line.startsWith('data: ') && !line.startsWith('data:')) continue;
                        const data = line.replace(/^data:\s*/, '').trim();
                        if (data === '[DONE]' || !data) continue;

                        // Use adapter's stream parser for provider-specific extraction
                        const text = adapter.parseStreamChunk(data);
                        if (text) {
                            outputChars += text.length;
                            controller.enqueue(encoder.encode(text));
                        }

                        const finishReason = adapter.parseStreamFinishReason(data);
                        if (isLengthCutOff(finishReason)) {
                            sawLengthCutOff = true;
                        }
                    }
                }
                if (sawLengthCutOff) {
                    controller.enqueue(encoder.encode(
                        '\n\n⚠️ The AI ran out of room before finishing — try again, or ask for a smaller piece.',
                    ));
                }
                // KEY-G1b/G1c (A3): await the spend write BEFORE controller.close() — a
                // bare fire-and-forget after close() can be cut off on Vercel before it
                // lands. No-op unless `llmKeys` carries the GUEST_METER tag.
                const costUsd = estimateChatCostUsd(provider, effectiveModel, inputChars, outputChars);
                await meterGuestCost(llmKeys, costUsd);
                // USAGE-BRAIN: the chat's Settings → Usage row (the stream was paid, cut off or not).
                await recordTextUsage(req, { task: task || 'chat', provider: `${provider}-llm`, model: effectiveModel, cost: costUsd,
                    latencyMs: Date.now() - started, success: outputChars > 0, ...(outputChars > 0 ? {} : { error: 'empty answer' }) });
                controller.close();
            },
        });

        return new Response(stream, {
            headers: { 'Content-Type': 'text/plain; charset=utf-8', ...tierHeaders },
        });
    } catch (err: unknown) {
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        const message = err instanceof Error ? err.message : 'Unknown error';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
