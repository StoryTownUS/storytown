/* -- Lab Google Direct -- Routes Google video calls through the user's own Google API key */
/* Uses the Gemini Interactions API (generativelanguage.googleapis.com) instead of fal.ai.
   2026-10-22: retargeted from the Veo preview models (:predictLongRunning), which Google
   shut down that day, to gemini-omni-1.1-flash — the Interactions API (background + poll),
   video returned inline as base64. Ref: ai.google.dev/gemini-api/docs/omni + /deprecations. */

import { NextResponse } from 'next/server';
import { verifyLabAccess } from '@/lib/lab/labAuth';
import { resolveLLMKeyBag, guestErrorResponse, meterGuestCostLater } from '@/lib/studio-bridge/guest-pass';

export const maxDuration = 300; // Gemini Omni Flash can take a few minutes
export const dynamic = 'force-dynamic';

const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const INTERACTIONS_URL = `${BASE_URL}/interactions`;
const API_REVISION = '2026-05-20';

// The one live Google video model (GA, no shutdown date announced). Every fal
// Veo endpoint the Lab can pick now routes here.
const GOOGLE_VIDEO_MODEL = 'gemini-omni-1.2-flash'; // 1.1 retires 2026-12-03

// Map fal endpoint IDs → the Google model id. All collapse to Omni now.
const FAL_TO_GOOGLE: Record<string, string> = {
    'fal-ai/veo3.1/image-to-video': GOOGLE_VIDEO_MODEL,
    'fal-ai/veo3.1/fast/image-to-video': GOOGLE_VIDEO_MODEL,
    'fal-ai/veo3/image-to-video': GOOGLE_VIDEO_MODEL,
    'fal-ai/veo3/fast/image-to-video': GOOGLE_VIDEO_MODEL,
};

/** Extract the first inline video part from an interaction's steps. */
function extractVideo(interaction: unknown): { b64: string; mime: string } | null {
    const steps = (interaction as { steps?: Array<{ content?: Array<{ type?: string; mime_type?: string; data?: string }> }> })?.steps;
    if (!Array.isArray(steps)) return null;
    for (const step of steps) {
        if (!Array.isArray(step.content)) continue;
        for (const part of step.content) {
            if (part?.type === 'video' && typeof part.data === 'string' && part.data.length > 0) {
                return { b64: part.data, mime: part.mime_type || 'video/mp4' };
            }
        }
    }
    return null;
}

export async function POST(request: Request) {
    try {
        const labUser = await verifyLabAccess(request);
        if (!labUser) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
        }

        const { endpoint, params, googleKey } = await request.json();

        if (!endpoint) {
            return NextResponse.json({ error: 'Missing endpoint' }, { status: 400 });
        }

        // KEY-G1d Part B: guest-pass gate before any provider call.
        const llmKeys = await resolveLLMKeyBag(request, { googleKey });
        const apiKey = llmKeys.googleKey;
        if (!apiKey) {
            return NextResponse.json(
                { error: 'No Google API key. Add one in Settings or switch to fal.ai routing.' },
                { status: 400 },
            );
        }

        const modelId = FAL_TO_GOOGLE[endpoint];
        if (!modelId) {
            return NextResponse.json(
                { error: `Google Direct routing not supported for ${endpoint}. Use fal.ai instead.` },
                { status: 400 },
            );
        }

        console.log(`[LAB/GOOGLE] Starting ${modelId} via Google Direct (Interactions API)`);

        const imageUrl = params.image_url;
        const prompt = params.prompt || '';
        const aspectRatio = params.aspect_ratio === '9:16' ? '9:16' : '16:9';
        const resolution = params.resolution || '720p';

        // Build the Interactions `input` (images first, then text).
        const input: Array<Record<string, unknown>> = [];
        if (imageUrl) {
            let imageBase64: string;
            let imageMimeType: string;
            if (imageUrl.startsWith('data:')) {
                const match = imageUrl.match(/^data:([^;]+);base64,(.+)$/);
                if (!match) {
                    return NextResponse.json({ error: 'Invalid base64 data URI' }, { status: 400 });
                }
                imageMimeType = match[1];
                imageBase64 = match[2];
            } else {
                const imgRes = await fetch(imageUrl);
                if (!imgRes.ok) {
                    return NextResponse.json(
                        { error: `Failed to fetch image: ${imgRes.status}` },
                        { status: 400 },
                    );
                }
                const buf = await imgRes.arrayBuffer();
                imageBase64 = Buffer.from(buf).toString('base64');
                imageMimeType = imgRes.headers.get('content-type') || 'image/jpeg';
            }
            input.push({ type: 'image', data: imageBase64, mime_type: imageMimeType });
        }
        input.push({ type: 'text', text: prompt });

        // Step 1: Start a background interaction.
        const startRes = await fetch(INTERACTIONS_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey,
                'Api-Revision': API_REVISION,
            },
            body: JSON.stringify({
                model: modelId,
                input: input.length === 1 && input[0].type === 'text' ? prompt : input,
                background: true,
                response_format: { type: 'video', aspect_ratio: aspectRatio, resolution },
            }),
        });

        if (!startRes.ok) {
            const err = await startRes.json().catch(() => ({}));
            const msg = (err as { error?: { message?: string } })?.error?.message || startRes.statusText;
            console.error(`[LAB/GOOGLE] Start error: ${msg}`);
            return NextResponse.json(
                { error: `Google Gemini Omni Flash error: ${msg}` },
                { status: startRes.status },
            );
        }

        const startData = await startRes.json() as { id?: string };
        const interactionId = startData.id;

        if (!interactionId) {
            return NextResponse.json(
                { error: 'Gemini Omni Flash returned no interaction id' },
                { status: 500 },
            );
        }

        console.log(`[LAB/GOOGLE] Interaction started: ${interactionId}`);

        // Step 2: Poll until terminal (up to 5 min).
        const MAX_POLL = 5 * 60 * 1000;
        const POLL_INTERVAL = 8_000;
        const startTime = Date.now();

        while (Date.now() - startTime < MAX_POLL) {
            await new Promise(r => setTimeout(r, POLL_INTERVAL));

            const pollRes = await fetch(`${INTERACTIONS_URL}/${interactionId}`, {
                headers: { 'x-goog-api-key': apiKey, 'Api-Revision': API_REVISION },
            });

            if (!pollRes.ok) {
                console.warn(`[LAB/GOOGLE] Poll error: ${pollRes.status}`);
                continue;
            }

            const pollData = await pollRes.json() as { status?: string; error?: { message?: string } };

            if (pollData.status === 'failed' || pollData.status === 'cancelled') {
                return NextResponse.json(
                    { error: `Gemini Omni Flash ${pollData.status}: ${pollData.error?.message || 'unknown error'}` },
                    { status: 500 },
                );
            }

            if (pollData.status === 'completed') {
                const video = extractVideo(pollData);
                if (!video) {
                    return NextResponse.json(
                        { error: 'Gemini Omni Flash completed but returned no video data' },
                        { status: 500 },
                    );
                }

                const buffer = Buffer.from(video.b64, 'base64');
                // #45: Upload to Supabase → return signed URL (Vercel-safe)
                const { hostVideo } = await import('@/lib/ai/host-frame');
                const signedUrl = await hostVideo(buffer, video.mime);
                const elapsed = Date.now() - startTime;

                console.log(`[LAB/GOOGLE] Complete in ${(elapsed / 1000).toFixed(1)}s → Supabase (${Math.round(buffer.length / 1024)}KB)`);

                // Gemini Omni Flash video gen — no per-call published rate found;
                // meter a stated conservative estimate per video (named as such).
                meterGuestCostLater(llmKeys, 0.10);
                return NextResponse.json({
                    success: true,
                    data: {
                        video: {
                            url: signedUrl,
                        },
                    },
                    meta: {
                        endpoint,
                        model: modelId,
                        elapsed,
                        timestamp: Date.now(),
                        mode: 'google-direct',
                    },
                });
            }
            // in_progress / requires_action → keep polling.
        }

        return NextResponse.json(
            { error: 'Gemini Omni Flash generation timed out after 5 minutes' },
            { status: 504 },
        );
    } catch (err) {
        const g = guestErrorResponse(err);
        if (g) return g;
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`[LAB/GOOGLE] Error:`, msg);
        return NextResponse.json({ error: msg }, { status: 500 });
    }
}
