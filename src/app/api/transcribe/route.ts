/* ════════════════════════════════════════════════════════════════
   /api/transcribe — speech → text with OpenAI Whisper (BYOK)

   The AD's "Listening: Whisper" setting. The browser records a short
   clip and posts it here with the USER's OpenAI key (from their key
   bag — never process.env, never logged). Returns { text }.
   Loud errors: every failure returns a plain reason + HTTP status.
   ════════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import { rateLimit, requestUserKey } from '@/lib/rate-limit';
import { resolveLLMKeyBag, guestErrorResponse, meterGuestCostLater } from '@/lib/studio-bridge/guest-pass';
import { recordTextUsage } from '@/lib/usage-recorder';

/** OpenAI's documented upload limit for transcription. */
const MAX_BYTES = 25 * 1024 * 1024;

export async function POST(req: NextRequest) {
    // Per-user speed limit (security hardening 2026-11-27; generous — rate-limit.ts ROUTE_LIMITS)
    if ((await rateLimit(req, 'transcribe', requestUserKey(req))).limited) {
        return NextResponse.json({ error: 'Too many requests at once — wait a minute and try again.' }, { status: 429 });
    }
    try {
        const form = await req.formData();
        const audio = form.get('audio');
        const bodyKey = String(form.get('openaiKey') ?? '').trim();
        const language = String(form.get('language') ?? '').trim();

        // KEY-G1d Part B: guest-pass gate before any provider call.
        const llmKeys = await resolveLLMKeyBag(req, { openaiKey: bodyKey || undefined });
        const apiKey = llmKeys.openaiKey;
        if (!apiKey) {
            return NextResponse.json({ error: 'Whisper needs your OpenAI key — add it in Settings → Access.' }, { status: 400 });
        }
        if (!(audio instanceof Blob) || audio.size === 0) {
            return NextResponse.json({ error: "Didn't get any audio — try again." }, { status: 400 });
        }
        if (audio.size > MAX_BYTES) {
            return NextResponse.json({ error: 'That recording is too long for Whisper (25 MB max). Try a shorter take.' }, { status: 413 });
        }

        const upstream = new FormData();
        upstream.append('file', audio, (audio as File).name || 'speech.webm');
        upstream.append('model', 'whisper-1');
        if (language) upstream.append('language', language.slice(0, 2));

        const started = Date.now();
        const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}` },
            body: upstream,
        });
        if (!res.ok) {
            const detail = (await res.text().catch(() => '')).slice(0, 200);
            const msg = res.status === 401
                ? 'OpenAI rejected the key — check it in Settings → Access.'
                : `Whisper couldn't transcribe that (HTTP ${res.status}).`;
            console.warn('[transcribe] upstream error', res.status, detail);
            return NextResponse.json({ error: msg }, { status: res.status });
        }
        const data = await res.json() as { text?: string };
        // Whisper is billed per-minute ($0.006/min); we don't have exact audio
        // duration here without decoding it, so meter a conservative flat
        // per-call estimate (30s clip) rather than skip metering entirely.
        meterGuestCostLater(llmKeys, 0.003);
        // USAGE-BRAIN: the same flat estimate is the Settings → Usage row (OpenAI bills it; it must show).
        recordTextUsage(req, { channel: 'audio', task: 'transcribe', provider: 'openai', model: 'whisper-1', cost: 0.003,
            latencyMs: Date.now() - started, success: true });
        return NextResponse.json({ text: (data.text ?? '').trim(), model: 'whisper-1' });
    } catch (err) {
        const g = guestErrorResponse(err);
        if (g) return g;
        console.error('[transcribe] failed', err instanceof Error ? err.message : err);
        return NextResponse.json({ error: 'Transcription failed — try again.' }, { status: 500 });
    }
}
