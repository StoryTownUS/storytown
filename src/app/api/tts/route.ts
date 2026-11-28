/* ════════════════════════════════════════════════════════════════
   /api/tts — Text-to-Speech via OpenAI
   
   Converts text to natural-sounding speech.
   Returns audio/mpeg stream.
   ════════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse, after } from 'next/server';
import { rateLimit, requestUserKey } from '@/lib/rate-limit';
import { recordUsageToSupabase } from '@/lib/usage-recorder';
import { resolveLLMKeyBag, guestErrorResponse, meterGuestCostLater } from '@/lib/studio-bridge/guest-pass';

const VOICES = ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'] as const;
type Voice = typeof VOICES[number];

export async function POST(req: NextRequest) {
    // Per-user speed limit (security hardening 2026-11-27; generous — rate-limit.ts ROUTE_LIMITS)
    if ((await rateLimit(req, 'tts', requestUserKey(req))).limited) {
        return NextResponse.json({ error: 'Too many requests at once — wait a minute and try again.' }, { status: 429 });
    }
    const t0 = Date.now();
    try {
        const body = await req.json();
        const { text, voice = 'nova', openaiKey } = body as { text: string; voice?: Voice; openaiKey?: string };

        if (!text || text.length > 4096) {
            return NextResponse.json(
                { error: 'Text required (max 4096 chars)' },
                { status: 400 },
            );
        }

        // KEY-G1d Part B: guest-pass gate before any provider call.
        const llmKeys = await resolveLLMKeyBag(req, { openaiKey });
        const apiKey = llmKeys.openaiKey;
        if (!apiKey) {
            return NextResponse.json(
                { error: 'TTS not configured — add your OpenAI key in the Control Center' },
                { status: 500 },
            );
        }

        const response = await fetch('https://api.openai.com/v1/audio/speech', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                model: 'tts-1',
                input: text,
                voice,
                response_format: 'mp3',
                speed: 1.0,
            }),
        });

        if (!response.ok) {
            const errText = await response.text();
            return NextResponse.json(
                { error: `TTS failed: ${response.status}`, details: errText },
                { status: response.status },
            );
        }

        // MGP FINISH: Authoritative Supabase recording
        const latencyMs = Date.now() - t0;
        const estimatedCost = (text.length / 1_000_000) * 15.00; // $15/M chars
        meterGuestCostLater(llmKeys, estimatedCost);
        after(() => recordUsageToSupabase(req, {
            channel: 'audio',
            task: 'general',
            provider: 'openai',
            model: 'tts-1',
            latencyMs,
            estimatedCost,
            success: true,
            projectId: req.headers.get('x-project-id') || undefined,
        }));

        // Stream audio directly to client — no server-side buffering
        return new Response(response.body, {
            headers: {
                'Content-Type': 'audio/mpeg',
                'Cache-Control': 'no-cache',
                'Transfer-Encoding': 'chunked',
            },
        });
    } catch (err: unknown) {
        const g = guestErrorResponse(err);
        if (g) return g;
        const message = err instanceof Error ? err.message : 'Unknown error';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
