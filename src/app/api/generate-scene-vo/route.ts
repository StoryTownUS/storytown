/* ════════════════════════════════════════════════════════════════
   /api/generate-scene-vo — Scene-level Narrator TTS

   Receives concatenated voiceover text for one scene,
   routes through audio-router → Studio Bridge registry
   (ElevenLabs / OpenAI / MiniMax / ComfyUI), returns audio
   as data URL.

   ONE call per scene. Not per-shot.

   Sprint 4.8: Structured error handling (422/502) and
   STUDIO-BRIDGE-MONITOR telemetry — architectural parity
   with generate-image and generate-video routes.
   ════════════════════════════════════════════════════════════════ */

import { aiErrorKind } from '@/lib/llm/bridge-text';
import { NextRequest, NextResponse, after } from 'next/server';
import { routeVoice } from '@/lib/ai/audio-router';
import { keyBagFromRequest } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { recordAICall, normalizeErrorCode } from '@/lib/llm/llmLogger';
import { recordUsageToSupabase } from '@/lib/usage-recorder';

/** Simple punctuation normalization for cleaner TTS delivery */
function normalizeForTTS(text: string): string {
    let t = text.trim();

    // Ensure sentences end with punctuation (period if missing)
    t = t.replace(/([a-zA-Z0-9])\s*\n/g, '$1.\n');

    // Collapse triple+ newlines to double (pacing pauses)
    t = t.replace(/\n{3,}/g, '\n\n');

    // Remove orphan ellipsis without surrounding text
    t = t.replace(/^\.\.\.\s*$/gm, '');

    // Ensure final sentence ends with punctuation
    if (t.length > 0 && !/[.!?]$/.test(t)) {
        t += '.';
    }

    return t;
}

export async function POST(req: NextRequest) {
    const startTime = Date.now();

    try {
        const body = await req.json();
        const {
            voiceoverText,
            voice = 'nova',
            toneHint,
        } = body as {
            voiceoverText: string;
            voice?: string;
            toneHint?: 'calm' | 'tense' | 'urgent' | 'warm' | 'neutral';
        };

        if (!voiceoverText?.trim()) {
            return NextResponse.json(
                { error: 'No voiceover text provided' },
                { status: 400 },
            );
        }

        // Normalize for clean TTS delivery
        const normalizedText = normalizeForTTS(voiceoverText);

        if (normalizedText.length > 8000) {
            return NextResponse.json(
                { error: `Text too long (${normalizedText.length} chars, max 8000). Split into multiple scenes.` },
                { status: 400 },
            );
        }

        // Build key bag from provider keys + env
        const keyBag = await resolveKeyBag(req, keyBagFromRequest(body as Record<string, unknown>)); // KEY-G1 guest pass

        const result = await routeVoice({
            capability: 'text-to-speech',
            text: normalizedText,
            voiceId: voice,
            speed: toneHint === 'urgent' ? 1.1 : toneHint === 'calm' ? 0.9 : 1.0,
        }, keyBag);

        // Log success
        recordAICall({
            channel: 'voice',
            task: 'vo-writer',
            source: 'generate-scene-vo-route',
            provider: result.providerId ?? result.provider,
            model: result.model ?? result.provider,
            latencyMs: Date.now() - startTime,
            estimatedCost: result.cost ?? 0,
            success: true,
            usage: {
                inputChars: normalizedText.length,
            },
            metadata: {
                videoDuration: result.durationSec,
            },
        });

        // MGP FINISH: Authoritative Supabase recording
        after(() => recordUsageToSupabase(req, {
            channel: 'audio',
            task: 'vo-writer',
            provider: result.providerId ?? result.provider,
            model: result.model ?? result.provider,
            latencyMs: Date.now() - startTime,
            estimatedCost: result.cost ?? 0,
            success: true,
            projectId: req.headers.get('x-project-id') || undefined,
        }));
        // KEY-G1b: guest metering happens inside routeVoice -> studio-bridge route(),
        // not here — never duplicate it in this route.

        return NextResponse.json({
            audioUrl: result.audioUrl,
            durationSec: result.durationSec,
            provider: result.provider,
            textLength: normalizedText.length,
        });
    } catch (error: unknown) {
        const guestResp = guestErrorResponse(error);
        if (guestResp) return guestResp;
        // ── Studio Bridge structured errors (Sprint 4.8) ──
        // Import lazily to avoid circular deps and keep backward-compatible
        try {
            const { MissingKeyError, AllProvidersFailedError } = await import('@/lib/studio-bridge/routing');

            if (error instanceof MissingKeyError) {
                console.log(JSON.stringify({
                    tag: 'STUDIO-BRIDGE-MONITOR',
                    path: 'api-error',
                    capability: 'voice',
                    errorType: 'missing_key',
                }));

                recordAICall({
                    channel: 'voice',
                    task: 'vo-writer',
                    source: 'generate-scene-vo-route',
                    provider: 'unknown',
                    latencyMs: Date.now() - startTime,
                    estimatedCost: 0,
                    success: false,
                    error: error.message.slice(0, 200),
                    errorCode: 'auth_error',
                });

                return NextResponse.json(
                    {
                        error: error.message,
                        errorType: 'missing_key',
                        requiredEnvVars: error.requiredEnvVars,
                    },
                    { status: 422 },
                );
            }

            if (error instanceof AllProvidersFailedError) {
                const summary = error.errors.join('\n');
                console.error(`[generate-scene-vo] All Studio Bridge providers failed:\n${summary}`);
                console.log(JSON.stringify({
                    tag: 'STUDIO-BRIDGE-MONITOR',
                    path: 'api-error',
                    capability: 'voice',
                    errorType: 'all_providers_failed',
                    providerCount: error.errors.length,
                }));

                recordAICall({
                    channel: 'voice',
                    task: 'vo-writer',
                    source: 'generate-scene-vo-route',
                    provider: 'unknown',
                    latencyMs: Date.now() - startTime,
                    estimatedCost: 0,
                    success: false,
                    error: summary.slice(0, 200),
                    errorCode: 'provider_error',
                });

                return NextResponse.json(
                    {
                        error: error.message,
                        errorType: 'all_providers_failed',
                        providerErrors: error.errors,
                        ...aiErrorKind(error),
                    },
                    { status: 500 },
                );
            }
        } catch {
            // Studio Bridge import failed — fall through to generic handler
        }

        // ── Generic error handler ──
        const requestId = crypto.randomUUID();
        const message = error instanceof Error ? error.message : String(error);
        const cause = (error as any)?.cause;
        const causeDetail = cause instanceof Error ? cause.message : cause ? String(cause) : undefined;
        const fullMsg = causeDetail ? `${message} [cause: ${causeDetail}]` : message;

        console.error(`[generate-scene-vo] FAILED (requestId=${requestId}):`, fullMsg);
        if (error instanceof Error && error.stack) {
            console.error('[generate-scene-vo] Stack:', error.stack.split('\n').slice(0, 5).join('\n'));
        }

        // Log failure
        recordAICall({
            channel: 'voice',
            task: 'vo-writer',
            source: 'generate-scene-vo-route',
            provider: 'unknown',
            latencyMs: Date.now() - startTime,
            estimatedCost: 0,
            success: false,
            error: fullMsg.slice(0, 200),
            errorCode: normalizeErrorCode(undefined, fullMsg),
        });

        return NextResponse.json(
            { error: fullMsg, requestId, ...aiErrorKind(error) },
            { status: 500 },  // never 502: Cloudflare swaps a 502 body for its own HTML page
        );
    }
}
