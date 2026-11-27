/* ─── API Route: /api/ad-chat-summary ───
   AD-M1 §5: the app's written summary of the older AD chat (≤ 500 words), with the CHEAPEST text model the
   user's own keys reach. THROUGH the Studio Bridge route() like every AI call: this route only picks which of
   the user's providers is cheapest for the economy-tier summary task, then hands the job to route().

   BYOK: keys come from the request body only — never env, never logged.
   Cost: one normal Usage record (Settings → Usage) + one numbers-only ad_metrics row kind 'memory'
   {event:'summary', words, inputTokens, cost} (signed out → neither).
   Errors: the real reason, never "an error occurred". */

import { NextRequest, NextResponse, after } from 'next/server';
import { routeWithCreditSwitch } from '@/lib/studio-bridge/credit-switch';
import { bridgeTextFailure } from '@/lib/llm/bridge-text';
import { resolveModelForTask } from '@/lib/llm/model-tiers';
import type { LLMGenerationRequest } from '@/lib/studio-bridge';
import { estimateCost } from '@/lib/llm/llmPricing';
import { recordTextUsage } from '@/lib/usage-recorder';
import { bearerOf, recordADMetricRow } from '@/lib/assistant-director/ad-metrics-server';
import { checkMetricPayload, ID_RE } from '@/lib/assistant-director/ad-metrics';
import { SUMMARY_SYSTEM, summaryRequestText, clampWords, wordCount, INPUT_MAX_CHARS, SUMMARY_MAX_WORDS } from '@/lib/assistant-director/ad-chat-summary';
import { SUMMARY_TASK as TASK, keyBagOf, cheapestSummaryModel, type SummaryBody as Body } from '@/lib/assistant-director/ad-chat-summary-server';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';

export async function POST(req: NextRequest) {
    try {
        const body = (await req.json()) as Body;
        const transcript = String(body.transcript ?? '').slice(0, INPUT_MAX_CHARS + 2000);
        if (!transcript.trim()) return NextResponse.json({ error: 'There are no older messages to summarise.' }, { status: 400 });
        const previous = typeof body.previous === 'string' ? body.previous.slice(0, 8000) : null;

        const keyBag = await resolveKeyBag(req, keyBagOf(body.llmKeys));
        const pick = cheapestSummaryModel(keyBag);
        if (!pick) return NextResponse.json({ error: 'no AI key is set up for writing text (add one in Settings → Keys)' }, { status: 400 });

        const prompt = summaryRequestText(previous, transcript);
        const llmReq: LLMGenerationRequest = {
            type: 'llm',
            capability: 'llm-chat',
            prompt,
            messages: [{ role: 'user', content: prompt }],
            system: SUMMARY_SYSTEM,
            // ~500 words ≈ 700 tokens; room for languages that take more tokens per word.
            maxTokens: 1400,
            model: pick.model,
        };
        const started = Date.now();
        // ai-fallback-honest follow-up (2026-11-23): the SAME out-of-credits switch as bridgeText + the AD chat. The summary
        // never names a brain (Auto): an empty first door moves to the next one, the summary task's model there.
        const { result } = await routeWithCreditSwitch({
            req: llmReq, keyBag, firstDoor: pick.providerId, named: false,
            modelFor: (p) => resolveModelForTask(p, TASK),
        });
        const raw = String((result.metadata?.text as string) ?? '').trim();
        const model = String((result.metadata?.model as string) ?? pick.model);
        const inputTokens = Number(result.metadata?.inputTokens) || 0;
        const outputTokens = Number(result.metadata?.outputTokens) || 0;
        const cost = typeof result.cost === 'number' ? result.cost : (inputTokens || outputTokens ? estimateCost(model, inputTokens, outputTokens) : null);
        const projectId = typeof body.projectId === 'string' && ID_RE.test(body.projectId) ? body.projectId : undefined;
        // Settings → Usage — written as soon as the maker answered (an empty answer was paid too).
        recordTextUsage(req, {
            task: TASK, provider: String(result.provider), model, cost, latencyMs: Date.now() - started,
            success: !!raw, ...(raw ? {} : { error: 'empty answer' }), projectId, units: inputTokens + outputTokens,
        });
        if (!raw) {
            return NextResponse.json({ error: `the summary came back empty from ${result.provider}` }, { status: 500 });
        }
        const text = clampWords(raw, SUMMARY_MAX_WORDS);
        const words = wordCount(text);

        // The AD numbers row — after the answer, never blocking it.
        const token = bearerOf(req);
        if (token) {
            const payload = { event: 'summary', words, inputTokens, outputTokens, cost, model: ID_RE.test(model) ? model : null, provider: String(result.provider) };
            const ok = checkMetricPayload('memory', payload);
            if (ok.ok) after(() => recordADMetricRow(token, { kind: 'memory', job_id: null, project_id: projectId ?? null, page: null, payload }));
            else console.error(`[ad-chat-summary] memory row not saved: ${ok.reason}`);
        }
        console.log(`[ad-chat-summary] via studio-bridge → ${result.provider} · ${model} · ${words} words (cost $${cost ?? 0})`);
        return NextResponse.json({ text, words, inputTokens, outputTokens, cost, model, provider: result.provider });
    } catch (err) {
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        return bridgeTextFailure(err, 'ad-chat-summary', 'the summary model gave no reason'); // plain words + kind, never a 502
    }
}
