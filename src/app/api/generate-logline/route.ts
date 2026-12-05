/* ─── Story Town — API Route: /api/generate-logline ─── */
import { aiSwitchFailure } from '@/lib/llm/bridge-text';
import { canRun } from '@/lib/studio-bridge/key-access';
import { buildKeyBag } from '@/lib/ai/key-bag';
/* Writes a single-sentence logline FROM the user's screenplay (faithful — no
   invention). BYOK: keys from the request body only, never env. */

import { NextRequest, NextResponse } from 'next/server';
import { generateText } from '@/lib/llm/llmClient';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';

export async function POST(request: NextRequest) {
    try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const body: any = await request.json();
        const screenplay: string = (body.screenplay || '').toString();

        if (!screenplay.trim()) {
            return NextResponse.json({ error: 'No screenplay text provided' }, { status: 400 });
        }

        const llmKeys = await resolveLLMKeyBag(request, llmKeysFromBody(body));
        const brain = body.brain;

        if (!canRun('llm-chat', buildKeyBag(llmKeys as Record<string, string | undefined>))) { // Bridge S2: key-access decides (OpenRouter-only users were refused here)
            return NextResponse.json(
                { error: 'No writing key configured. Add an API key in Settings.' },
                { status: 400 },
            );
        }

        // A logline needs the WHOLE story (the central conflict and the turn usually
        // live past page 12). The old 12,000-char head was ~7 pages of a feature.
        // 400,000 chars ≈ 240 pages ≈ 100k tokens: past any real feature, inside every
        // standard-tier context window. Longer = a plain error, never a silent cut.
        const MAX_SCRIPT_CHARS = 400_000;
        if (screenplay.length > MAX_SCRIPT_CHARS) {
            return NextResponse.json(
                { error: `This script is too long to write a logline from in one go (about ${Math.round(screenplay.length / 1700)} pages; the limit is about 240).` },
                { status: 413 },
            );
        }
        const excerpt = screenplay;

        const system = 'You are a script analyst. Write a single-sentence logline that '
            + 'faithfully captures the protagonist, their goal, and the central conflict of '
            + 'the screenplay provided. Do NOT invent characters or events not in the text. '
            + '25-40 words, present tense, no title, no preamble — return ONLY the logline sentence.';

        const { text, _usage, switched } = await generateText({
            task: 'logline-writer',
            llmKeys,
            brain,
            system,
            prompt: `SCREENPLAY:\n\n${excerpt}\n\nLogline:`,
            // The answer is ~50 tokens, but models THINK first and the thinking comes
            // out of this same budget. Measured 2026-10-18 on the 58-page test script
            // (~20.5k tokens in): Gemini 3.5 Flash thought 1,682-2,631 tokens (4 runs),
            // GPT-5.6 Terra 159-189. At 120 it was cut to "Determ…". 16k = ~6x the worst
            // run, room for longer scripts or a user-picked flagship brain. It's a ceiling:
            // only tokens actually used are billed. A cut-off still throws loudly (CUT_OFF).
            maxTokens: 16_000,
            temperature: 0.4,
            request,
        });

        const logline = (text || '').trim().replace(/^["']|["']$/g, '');
        if (!logline) {
            // Loud failure — never a silent empty success.
            return NextResponse.json({ error: 'Model returned no logline' }, { status: 500 });
        }

        // A complete reply that still isn't a logline (a fragment like "No preamble.")
        // is shown as an error, never written into the LOGLINE bar.
        if (logline.split(/\s+/).length < 8) {
            return NextResponse.json(
                { error: `The AI didn't send back a full logline (got "${logline}") — try again.`, _usage },
                { status: 500 },
            );
        }

        return NextResponse.json({ logline, _usage, ...(switched ? { switched } : {}) });
    } catch (err) {
        const ai = aiSwitchFailure(err, 'generate-logline');
        if (ai) return ai;
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        const message = err instanceof Error ? err.message : 'Logline generation failed';
        // detail = the technical reason (e.g. finishReason=MAX_TOKENS) for the error log,
        // so a reported error says what happened. Never contains keys.
        const detail = (err as { details?: string })?.details;
        return NextResponse.json({ error: message, ...(detail ? { detail } : {}) }, { status: 500 });
    }
}
