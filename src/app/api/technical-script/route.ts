/* ─── API Route: /api/technical-script ───
   Step 2 (owner 2026-11-16): ONE AI read of the screenplay → the Story Bible descriptions + the TECHNICAL SCRIPT
   (one idea per numbered line, the writer's own words) + who is present on each line. THROUGH the Studio Bridge
   route(), like every AI call (shape of /api/ad-chat-summary). Model = the task's tier (flagship) on the first maker in the Auto order the keys reach
   (lib/technical-script/server techModelPick; never picked by price), never the AD's light brain. repairTechScript fixes what is safe, then the
   lock (checkTechScript): one retry only if problems remain, then 422 with the problems. Repairs are logged + returned.

   BYOK: keys come from the request body only — never env, never logged.
   Cost: one normal Usage record per model call (Settings → Usage, task 'technical-script'; the automatic read = 'technical-script-auto', middle tier).
   Errors: the real reason, never "an error occurred", never a 502 (bridgeTextFailure — a proxy swaps a 502 body).
   ai-out-of-credits (owner 2026-11-27): the call goes through the ONE switch (studio-bridge/credit-switch.ts): Brain:
   Auto moves to the next brain the keys reach (flagship there) and `switched` says which; a named brain that is out of
   credits / has a bad key / no access answers 402 with the plain line + `offers` (the brains the keys reach). */

import { NextRequest, NextResponse } from 'next/server';
import { routeWithCreditSwitch } from '@/lib/studio-bridge/credit-switch';
import { bridgeTextFailure } from '@/lib/llm/bridge-text';
import { resolveTierModel } from '@/lib/llm/model-tiers';
import { TASK_TIERS } from '@/lib/llm/llmModels';
import { estimateCost } from '@/lib/llm/llmPricing';
import { recordTextUsage } from '@/lib/usage-recorder';
import { buildKeyBag } from '@/lib/ai/key-bag';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { techTaskOf, techModelPick, linesOfBody, readWithLock, techLLMRequest, withGuestTag, TechReadRefused, type TechBody } from '@/lib/technical-script/server';

export async function POST(req: NextRequest) {
    try {
        const body = (await req.json()) as TechBody;
        let lines;
        try { lines = linesOfBody(body); } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 400 }); }

        const llmKeys = await resolveLLMKeyBag(req, llmKeysFromBody(body as unknown as Record<string, unknown>));
        const task = techTaskOf(body); // script-read-on-need: the app's automatic read = middle tier; the director's = top
        const pick = techModelPick(llmKeys, body.brain, task);
        if (!pick) return NextResponse.json({ error: 'no AI key is set up for writing text (add one in Settings → Keys)' }, { status: 400 });
        const keyBag = withGuestTag(buildKeyBag(llmKeys as Record<string, string | undefined>), llmKeys);
        const projectId = typeof body.projectId === 'string' ? body.projectId : undefined;

        let switched: string | undefined;
        const out = await readWithLock(lines, body.entities, async (system, user) => {
            const started = Date.now();
            const sw = await routeWithCreditSwitch({
                req: techLLMRequest(system, user, pick.model), keyBag, firstDoor: pick.providerId, named: !!body.brain,
                modelFor: (p) => resolveTierModel(p, TASK_TIERS[task]), doing: 'read scripts',
            });
            const result = sw.result;
            if (sw.switched) switched = sw.switched.line;
            const text = String((result.metadata?.text as string) ?? '').trim();
            const model = String((result.metadata?.model as string) ?? sw.switched?.model ?? pick.model);
            const inputTokens = Number(result.metadata?.inputTokens) || 0;
            const outputTokens = Number(result.metadata?.outputTokens) || 0;
            const cost = typeof result.cost === 'number' ? result.cost : (inputTokens || outputTokens ? estimateCost(model, inputTokens, outputTokens) : null);
            // Settings → Usage — every try, as soon as the maker answered (an empty or broken answer was paid too).
            recordTextUsage(req, {
                task, provider: String(result.provider), model, cost, latencyMs: Date.now() - started,
                success: !!text, ...(text ? {} : { error: 'empty answer' }), projectId, units: inputTokens + outputTokens,
            });
            if (!text) throw new Error(`the script read came back empty from ${result.provider}`);
            return { text, provider: String(result.provider), model, inputTokens, outputTokens, cost, finishReason: result.metadata?.finishReason as string | undefined };
        }, body.context); // shot-box-tie: only the changed lines are cut; the scene around them is context
        console.log(`[technical-script] via studio-bridge → ${out.provider} · ${out.model} · ${out.answer.scenes.reduce((n, s) => n + s.lines.length, 0)} lines (try ${out.tries}) · the check repaired ${out.repairs.length}`);
        for (const r of out.repairs) console.log(`[technical-script] repaired: ${r}`);
        return NextResponse.json(switched ? { ...out, switched } : out);
    } catch (err) {
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        if (err instanceof TechReadRefused) {
            console.error('[technical-script]', err.message);
            return NextResponse.json({ error: err.message }, { status: 422 });
        }
        return bridgeTextFailure(err, 'technical-script', 'the script-reading model gave no reason');
    }
}
