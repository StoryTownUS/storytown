/* ─── Story Town — API Route: /api/generate-identity ─────────────
   Reads an imported screenplay and uses an LLM to generate:
     - logline: one punchy sentence (≤ 50 words)
     - narrative: a 3–5 sentence prose summary of the story
   ──────────────────────────────────────────────────────────────── */

import { NextRequest, NextResponse } from 'next/server';
import { generateText } from '@/lib/llm';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';

const SYSTEM_PROMPT = `You are a Hollywood story analyst and logline writer.
You will receive a screenplay and must return ONLY valid JSON with two fields.

Rules:
- "logline": One punchy sentence, max 50 words. Must state protagonist, goal, and stakes.
- "narrative": 3–5 sentences of prose summarizing the story arc, tone, and themes.
- Do NOT include markdown, prose outside the JSON, or any explanation.
- Return exactly: { "logline": "...", "narrative": "..." }`;

export async function POST(request: NextRequest) {
    let body: { screenplay?: string; title?: string; llmKeys?: Record<string, string | undefined>; providerKeys?: Record<string, string | undefined> };
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
    }

    const { screenplay, title } = body;
    if (!screenplay?.trim()) {
        return NextResponse.json({ error: 'No screenplay provided' }, { status: 400 });
    }

    // BUG (BRIDGE-S1a item 3): this route called generateText with NO keys at all →
    // always MISSING_KEY. BYOK — from the request body's key bag only, never env.
    const llmKeys = await resolveLLMKeyBag(request, llmKeysFromBody(body as Record<string, unknown>));

    // Truncate very long screenplays — 12k chars is ~10–15 min of cinema
    const trimmed = screenplay.slice(0, 12_000);
    const titleLine = title ? `Title: "${title}"\n\n` : '';

    const prompt = `${titleLine}Screenplay:\n\n${trimmed}\n\nGenerate the logline and narrative summary as JSON.`;

    try {
        const result = await generateText({
            task: 'import-summary',
            llmKeys,
            system: SYSTEM_PROMPT,
            prompt,
            maxTokens: 400,
            temperature: 0.5,
            jsonMode: true,
            timeoutMs: 30_000,
            request, // MGP FINISH: enables Supabase usage recording
        });

        if (!result.text) throw new Error('Empty response from LLM');

        let parsed: { logline?: string; narrative?: string };
        try {
            parsed = JSON.parse(result.text.replace(/^```json?\s*/i, '').replace(/\s*```$/i, '').trim());
        } catch {
            throw new Error('LLM returned non-JSON response');
        }

        if (!parsed.logline && !parsed.narrative) {
            throw new Error('LLM returned empty fields');
        }

        return NextResponse.json({
            logline: parsed.logline?.trim() || '',
            narrative: parsed.narrative?.trim() || '',
        });
    } catch (err) {
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        const msg = err instanceof Error ? err.message : 'Generation failed';
        console.error('[generate-identity]', msg);
        return NextResponse.json({ error: msg }, { status: 500 });
    }
}
